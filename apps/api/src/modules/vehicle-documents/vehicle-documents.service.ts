import { Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AuditResourceType } from '@prisma/client';
import {
  CreateVehicleDocumentSchema,
  UpdateVehicleDocumentSchema,
  type CreateVehicleDocumentInput,
  type UpdateVehicleDocumentInput,
  type VehicleDocument,
  type VehicleDocumentKind,
} from '@vehicle-vault/shared';

import { PrismaService } from '../../common/prisma/prisma.service';
import { SupabaseStorageService } from '../../common/storage/supabase-storage.service';
import { AuditService } from '../audit/audit.service';
import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { NotificationsService } from '../notifications/notifications.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { VehicleAccessService } from '../vehicles/vehicle-access.service';
import { isRenewalKind, syncRenewals } from '../reminders/renewal-link';
import { pickLatestDocument } from './document-recency';
import { VEHICLE_DOCUMENT_ADAPTERS, type VehicleDocumentAdapter } from './types';

const KIND_TO_RESOURCE_TYPE: Record<VehicleDocumentKind, AuditResourceType> = {
  insurance: AuditResourceType.insurance_policy,
  warranty: AuditResourceType.warranty,
  registration: AuditResourceType.compliance_document,
  puc: AuditResourceType.compliance_document,
  road_tax: AuditResourceType.compliance_document,
};

const KIND_TO_AUDIT_NAMESPACE: Record<
  VehicleDocumentKind,
  { created: string; updated: string; deleted: string }
> = {
  insurance: AUDIT_ACTIONS.insurance,
  warranty: AUDIT_ACTIONS.warranty,
  registration: AUDIT_ACTIONS.registration,
  puc: AUDIT_ACTIONS.puc,
  road_tax: AUDIT_ACTIONS.roadTax,
};

const NOT_FOUND_MESSAGE = 'Vehicle document not found';

@Injectable()
export class VehicleDocumentsService {
  private readonly logger = new Logger(VehicleDocumentsService.name);
  private readonly adapterByKind: Map<VehicleDocumentKind, VehicleDocumentAdapter>;

  constructor(
    private readonly vehiclesService: VehiclesService,
    @Inject(VEHICLE_DOCUMENT_ADAPTERS)
    private readonly adapters: VehicleDocumentAdapter[],
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly access: VehicleAccessService,
    private readonly notificationsService: NotificationsService,
    private readonly storageService: SupabaseStorageService,
  ) {
    this.adapterByKind = new Map(adapters.map((a) => [a.kind, a]));
  }

  async listForVehicle(
    userId: string,
    vehicleId: string,
    kind?: VehicleDocumentKind,
  ): Promise<VehicleDocument[]> {
    await this.vehiclesService.ensureVehicleExists(userId, vehicleId);
    const targets = kind ? [this.requireAdapter(kind)] : this.adapters;
    const lists = await Promise.all(targets.map((a) => a.listForVehicle(vehicleId)));
    return lists.flat();
  }

  /**
   * Every document of every kind across every vehicle the user can see, with
   * no date filter. One query per adapter, regardless of how many vehicles
   * the user has — callers that need per-vehicle rollups (the dashboard)
   * group the flat list themselves instead of looping `listForVehicle`.
   */
  async listForUser(userId: string): Promise<VehicleDocument[]> {
    const lists = await Promise.all(this.adapters.map((a) => a.listForUser(userId)));
    return lists.flat();
  }

  /** For the sync feed, which has already checked that the user may open them. */
  async getDocumentsByIds(ids: string[]): Promise<VehicleDocument[]> {
    if (ids.length === 0) return [];
    const lists = await Promise.all(this.adapters.map((a) => a.findByIds(ids)));
    return lists.flat();
  }

  async create(
    userId: string,
    vehicleId: string,
    payload: CreateVehicleDocumentInput,
  ): Promise<VehicleDocument> {
    await this.access.assertEditor(userId, vehicleId);
    const input = CreateVehicleDocumentSchema.parse(payload);
    const adapter = this.requireAdapter(input.kind);
    // Adapter signatures are typed per-kind; the discriminated union runtime guarantees
    // the payload matches the adapter resolved by its `kind` literal.
    const created = await adapter.create(vehicleId, input as never);
    await this.auditService.track(this.prisma, {
      actorUserId: userId,
      ownerUserId: userId,
      action: KIND_TO_AUDIT_NAMESPACE[input.kind].created,
      resourceType: KIND_TO_RESOURCE_TYPE[input.kind],
      resourceId: created.id,
      after: created as unknown as Record<string, unknown>,
    });
    await this.markSupersededNotificationsRead(userId, vehicleId, adapter);
    await this.syncRenewalReminders(userId, vehicleId, input.kind);
    return created;
  }

  /**
   * Papers drive their own renewal reminders (`reminders/renewal-link.ts`):
   * after a paper is added or edited, its reminder is rolled to a renewal,
   * re-dated to a changed expiry, or adopted. A reminder completed by a
   * renewal is moot on the bell too.
   */
  private async syncRenewalReminders(
    userId: string,
    vehicleId: string,
    kind: VehicleDocumentKind,
  ): Promise<void> {
    if (!isRenewalKind(kind)) return;
    const { completedReminderIds } = await this.prisma.$transaction((tx) =>
      syncRenewals({ tx, auditService: this.auditService, actorUserId: userId }, vehicleId, kind),
    );
    await Promise.all(
      completedReminderIds.map((reminderId) =>
        this.notificationsService.markReadForReminder(userId, reminderId),
      ),
    );
  }

  /**
   * After adding a document, whichever one of this (vehicle, kind) is no
   * longer the record of truth — the row(s) this create just superseded, per
   * the same recency rule the dashboard uses to pick what to show — stop
   * being alertable: their expiry notifications, if any, are moot. Keeps the
   * bell from nagging about a policy the user just renewed.
   */
  private async markSupersededNotificationsRead(
    userId: string,
    vehicleId: string,
    adapter: VehicleDocumentAdapter,
  ): Promise<void> {
    const documents = await adapter.listForVehicle(vehicleId);
    const current = pickLatestDocument(documents);
    if (!current) return;

    const superseded = documents.filter((document) => document.id !== current.id);
    await Promise.all(
      superseded.map((document) =>
        this.notificationsService.markReadForDocument(userId, document.id),
      ),
    );
  }

  async update(
    userId: string,
    id: string,
    payload: UpdateVehicleDocumentInput,
    expectedRevision?: number,
  ): Promise<VehicleDocument> {
    const input = UpdateVehicleDocumentSchema.parse(payload);
    const owned = await this.findOwned(userId, id, input.kind, 'editor');
    const adapter = this.requireAdapter(input.kind);
    const updated = await adapter.update(owned.id, input as never, expectedRevision);
    await this.auditService.track(this.prisma, {
      actorUserId: userId,
      ownerUserId: userId,
      action: KIND_TO_AUDIT_NAMESPACE[input.kind].updated,
      resourceType: KIND_TO_RESOURCE_TYPE[input.kind],
      resourceId: owned.id,
      before: owned as unknown as Record<string, unknown>,
      after: updated as unknown as Record<string, unknown>,
    });
    await this.syncRenewalReminders(userId, owned.vehicleId, input.kind);
    return updated;
  }

  async remove(
    userId: string,
    kind: VehicleDocumentKind,
    id: string,
    expectedRevision?: number,
  ): Promise<void> {
    const owned = await this.findOwned(userId, id, kind, 'editor');
    const adapter = this.requireAdapter(kind);
    // Read before the delete, which hides the attachment rows, and with them
    // the only record of where their files are stored.
    const storedFiles = await this.storedFilesOf(kind, owned.id);
    await adapter.remove(owned.id, expectedRevision);
    await this.auditService.track(this.prisma, {
      actorUserId: userId,
      ownerUserId: userId,
      action: KIND_TO_AUDIT_NAMESPACE[kind].deleted,
      resourceType: KIND_TO_RESOURCE_TYPE[kind],
      resourceId: owned.id,
      before: owned as unknown as Record<string, unknown>,
    });
    await this.removeStoredFiles(storedFiles);
  }

  /** Paths of the files a document holds, whichever table it lives in. */
  private async storedFilesOf(kind: VehicleDocumentKind, documentId: string): Promise<string[]> {
    const owner =
      kind === 'insurance'
        ? // A policy's claims go with it, and so do their files.
          { OR: [{ insurancePolicyId: documentId }, { claim: { insurancePolicyId: documentId } }] }
        : kind === 'warranty'
          ? { warrantyId: documentId }
          : { complianceDocumentId: documentId };
    const attachments = await this.prisma.attachment.findMany({
      where: owner,
      select: { fileName: true },
    });
    return attachments.map((attachment) => attachment.fileName);
  }

  /**
   * Best effort, after the rows are gone: the document is deleted either way,
   * and a file storage refuses to remove is logged rather than resurrecting a
   * document the user asked to delete. Account deletion's sweep catches strays.
   */
  private async removeStoredFiles(paths: string[]) {
    const results = await Promise.allSettled(
      paths.map((path) => this.storageService.deleteObject(path)),
    );
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        this.logger.warn(`Could not remove stored file ${paths[index]}: ${String(result.reason)}`);
      }
    });
  }

  /**
   * Resolves a (kind, id) pair to its document and confirms the user has at
   * least viewer access to the owning vehicle. Throws NotFound for an
   * unknown document (or a non-member probing an id) and never requires
   * editor access — callers that only read or record a per-user preference
   * against the document, rather than mutate it, use this instead of the
   * `editor`-gated path `update`/`remove` take.
   */
  async assertViewable(
    userId: string,
    kind: VehicleDocumentKind,
    id: string,
  ): Promise<VehicleDocument> {
    return this.findOwned(userId, id, kind, 'viewer');
  }

  /**
   * Return every document of record owned by the user whose validity window
   * ends within the next `withinDays`; a superseded one never alerts (see
   * stillOfRecord). The range starts at the current
   * day's midnight (caller-local) so a cron that fires at 06:00 produces
   * the same set of rows as one that fires at 23:59.
   *
   * Replaces the buggy single-day slice that previously lived inside
   * `MaintenanceAlertService.checkInsurancePolicies` — that query only
   * matched `endDate` on exactly one specific day, so a cron miss
   * silently dropped the alert. The range query is robust to cron drift.
   */
  async findExpiring(
    userId: string,
    withinDays: number,
    kind?: VehicleDocumentKind,
  ): Promise<VehicleDocument[]> {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    const until = new Date(from);
    until.setDate(until.getDate() + withinDays);
    until.setHours(23, 59, 59, 999);

    const targets = kind ? [this.requireAdapter(kind)] : this.adapters;
    const lists = await Promise.all(
      targets.map(async (adapter) =>
        this.stillOfRecord(adapter, await adapter.findExpiringBetween(userId, from, until)),
      ),
    );
    return lists.flat();
  }

  /**
   * The expiring documents that are still the vehicle's document of record for
   * their kind. A renewed policy is superseded by its renewal, which usually
   * expires far outside the window, so each is weighed against every document
   * of its vehicle and kind, by the recency rule the dashboard uses. Without
   * this the daily alert run kept raising fresh expiry alerts for the policy
   * that had just been renewed, whenever it crossed into a tighter window.
   */
  private async stillOfRecord(
    adapter: VehicleDocumentAdapter,
    expiring: VehicleDocument[],
  ): Promise<VehicleDocument[]> {
    const vehicleIds = [...new Set(expiring.map((document) => document.vehicleId))];
    const currentIds = new Set<string>();
    await Promise.all(
      vehicleIds.map(async (vehicleId) => {
        const current = pickLatestDocument(await adapter.listForVehicle(vehicleId));
        if (current) currentIds.add(current.id);
      }),
    );
    return expiring.filter((document) => currentIds.has(document.id));
  }

  async activeCoverageAt(
    userId: string,
    vehicleId: string,
    date: Date,
    kind?: VehicleDocumentKind,
  ): Promise<VehicleDocument[]> {
    await this.vehiclesService.ensureVehicleExists(userId, vehicleId);
    const targets = kind ? [this.requireAdapter(kind)] : this.adapters;
    const lists = await Promise.all(targets.map((a) => a.activeAt(vehicleId, date)));
    return lists.flat();
  }

  private requireAdapter(kind: VehicleDocumentKind): VehicleDocumentAdapter {
    const adapter = this.adapterByKind.get(kind);
    if (!adapter) {
      throw new Error(`No VehicleDocumentAdapter registered for kind "${kind}"`);
    }
    return adapter;
  }

  private async findOwned(
    userId: string,
    id: string,
    kind: VehicleDocumentKind,
    minRole: 'viewer' | 'editor' = 'viewer',
  ): Promise<VehicleDocument> {
    const adapter = this.requireAdapter(kind);
    const found = await adapter.findForOwnerCheck(id);
    if (!found) {
      throw new NotFoundException(NOT_FOUND_MESSAGE);
    }
    // Throws NotFound if user has no membership, Forbidden if below minRole.
    if (minRole === 'editor') {
      await this.access.assertEditor(userId, found.document.vehicleId);
    } else {
      await this.access.assert(userId, found.document.vehicleId);
    }
    return found.document;
  }
}
