import { AuditResourceType, Prisma } from '@prisma/client';
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  MaintenanceCategory,
  MaintenanceLineItemKind,
  MaintenanceRecordCreateSchema,
  MaintenanceRecordStatus,
  MaintenanceRecordUpdateSchema,
  MaintenanceSource,
  type CreateMaintenanceRecordInput,
  type MaintenanceLineItem,
  type MaintenanceRecord,
  type UpdateMaintenanceRecordInput,
} from '@vehicle-vault/shared';

import type { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { SupabaseStorageService } from '../../common/storage/supabase-storage.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { createOnce } from '../../common/sync/create-once';
import { atRevision, checkingRevision } from '../../common/sync/expected-revision';
import { roundMoney } from '../../common/transforms/round-money.transform';
import { AuditService } from '../audit/audit.service';
import { ProductEventsService } from '../product-events/product-events.service';
import { AUDIT_ACTIONS } from '../audit/audit.actions';
import { MaintenancePartsService } from '../maintenance-parts/maintenance-parts.service';
import { RemindersService } from '../reminders/reminders.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { VehicleAccessService } from '../vehicles/vehicle-access.service';
import type { CreateMaintenanceRecordDto } from './dto/create-maintenance-record.dto';
import type { UpdateMaintenanceRecordDto } from './dto/update-maintenance-record.dto';
import { syncNextDueReminder } from './next-due-reminder';

const maintenanceRecordInclude = {
  lineItems: {
    orderBy: [{ position: 'asc' }, { createdAt: 'asc' }],
  },
} satisfies Prisma.MaintenanceRecordInclude;

type MaintenanceRecordWithLineItems = Prisma.MaintenanceRecordGetPayload<{
  include: typeof maintenanceRecordInclude;
}>;

/** How many recent records are read for workshop names, and how many names come back. */
const WORKSHOP_SCAN_LIMIT = 500;
const WORKSHOP_NAME_LIMIT = 12;

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly vehiclesService: VehiclesService,
    private readonly storageService: SupabaseStorageService,
    private readonly auditService: AuditService,
    private readonly access: VehicleAccessService,
    private readonly parts: MaintenancePartsService,
    private readonly productEvents: ProductEventsService,
    private readonly reminders: RemindersService,
  ) {}

  async getAllRecords(userId: string) {
    const records = await this.prisma.maintenanceRecord.findMany({
      where: {
        vehicle: { members: { some: { userId } } },
      },
      include: maintenanceRecordInclude,
      orderBy: [{ serviceDate: 'desc' }, { createdAt: 'desc' }],
    });

    return records.map((record) => this.toMaintenanceRecord(record));
  }

  /**
   * The workshops named on the user's confirmed service records, across every
   * vehicle they can see, most recently used first, each once (compared without
   * case or surrounding space, keeping the latest spelling). The log-service
   * form offers them so the same garage is not typed out again.
   */
  async getWorkshopNames(userId: string): Promise<string[]> {
    const rows = await this.prisma.maintenanceRecord.findMany({
      where: {
        vehicle: { members: { some: { userId } } },
        status: MaintenanceRecordStatus.Confirmed,
        workshopName: { not: null },
      },
      select: { workshopName: true },
      orderBy: [{ serviceDate: 'desc' }, { createdAt: 'desc' }],
      take: WORKSHOP_SCAN_LIMIT,
    });

    const seen = new Set<string>();
    const names: string[] = [];
    for (const { workshopName } of rows) {
      const name = workshopName?.trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      names.push(name);
      if (names.length === WORKSHOP_NAME_LIMIT) break;
    }

    return names;
  }

  async listForVehicle(userId: string, vehicleId: string, query: PaginationQueryDto) {
    await this.vehiclesService.ensureVehicleExists(userId, vehicleId);

    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const start = (page - 1) * limit;
    const [records, total] = await this.prisma.$transaction([
      this.prisma.maintenanceRecord.findMany({
        where: {
          vehicleId,
        },
        include: maintenanceRecordInclude,
        skip: start,
        take: limit,
        orderBy: [{ serviceDate: 'desc' }, { createdAt: 'desc' }],
      }),
      this.prisma.maintenanceRecord.count({
        where: {
          vehicleId,
        },
      }),
    ]);

    return {
      data: records.map((record) => this.toMaintenanceRecord(record)),
      meta: {
        page,
        limit,
        total,
        vehicleId,
      },
    };
  }

  /** For the sync feed, which has already checked that the user may open them. */
  async getRecordsByIds(ids: string[]) {
    if (ids.length === 0) return [];
    const records = await this.prisma.maintenanceRecord.findMany({
      where: { id: { in: ids } },
      include: maintenanceRecordInclude,
    });
    return records.map((record) => this.toMaintenanceRecord(record));
  }

  async getRecordById(userId: string, recordId: string) {
    return this.toMaintenanceRecord(await this.getOwnedMaintenanceRecord(userId, recordId));
  }

  async createForVehicle(userId: string, vehicleId: string, payload: CreateMaintenanceRecordDto) {
    await this.access.assertEditor(userId, vehicleId);
    await this.vehiclesService.ensureVehicleExists(userId, vehicleId);

    const input = this.validateCreateMaintenanceInput({
      ...payload,
      vehicleId,
    });
    const record = await createOnce({
      id: input.id,
      find: async (id) => {
        const row = await this.prisma.withDeleted.maintenanceRecord.findUnique({
          where: { id },
          include: maintenanceRecordInclude,
        });
        return row && { row, deletedAt: row.deletedAt, isSameRecord: row.vehicleId === vehicleId };
      },
      create: () => this.insertRecord(userId, input),
    });
    return this.toMaintenanceRecord(record);
  }

  private async insertRecord(userId: string, input: CreateMaintenanceRecordInput) {
    const { vehicleId } = input;
    await this.enrichLineItemsFromCatalog(input.lineItems);
    // Saving a confirmed record from a reminder's "Log the service now" completes that reminder.
    const handoff =
      input.reminderId &&
      (input.status ?? MaintenanceRecordStatus.Confirmed) === MaintenanceRecordStatus.Confirmed
        ? await this.reminders.prepareCompletionByRecord(userId, vehicleId, input.reminderId, {
            serviceDate: new Date(input.serviceDate),
            odometer: input.odometer,
          })
        : null;
    const record = await this.prisma.$transaction(async (tx) => {
      const created = await tx.maintenanceRecord.create({
        data: { ...(input.id ? { id: input.id } : {}), ...this.toCreateMaintenanceData(input) },
        include: maintenanceRecordInclude,
      });
      await this.auditService.track(tx, {
        actorUserId: userId,
        ownerUserId: userId,
        action: AUDIT_ACTIONS.maintenance.created,
        resourceType: AuditResourceType.maintenance_record,
        resourceId: created.id,
        after: created as unknown as Record<string, unknown>,
      });
      // Only a confirmed record is a service someone logged; a draft is not yet.
      if (created.status === MaintenanceRecordStatus.Confirmed) {
        await this.productEvents.recordFirst(tx, {
          name: 'first_maintenance_logged',
          userId,
          vehicleId,
        });
      }
      await syncNextDueReminder(tx, this.auditService, userId, created);
      if (handoff) {
        await this.reminders.completeByRecord(tx, userId, handoff, created);
      }
      return created;
    });
    if (handoff) {
      await this.reminders.clearAlertsFor(userId, handoff.before.id);
    }

    await this.recordPartObservations(record.lineItems);
    return record;
  }

  async createDraftForVehicle(userId: string, vehicleId: string) {
    await this.access.assertEditor(userId, vehicleId);
    const vehicle = await this.vehiclesService.ensureVehicleExists(userId, vehicleId);
    const record = await this.prisma.$transaction(async (tx) => {
      const created = await tx.maintenanceRecord.create({
        data: {
          vehicleId,
          category: MaintenanceCategory.Other,
          serviceDate: new Date(),
          odometer: vehicle.odometer,
          currencyCode: 'INR',
          source: MaintenanceSource.Ocr,
          status: MaintenanceRecordStatus.Draft,
          totalCost: 0,
        },
        include: maintenanceRecordInclude,
      });
      await this.auditService.track(tx, {
        actorUserId: userId,
        ownerUserId: userId,
        action: AUDIT_ACTIONS.maintenance.created,
        resourceType: AuditResourceType.maintenance_record,
        resourceId: created.id,
        after: { ...created, draft: true } as unknown as Record<string, unknown>,
      });
      return created;
    });

    return this.toMaintenanceRecord(record);
  }

  async createBulkForVehicle(
    userId: string,
    vehicleId: string,
    payloads: CreateMaintenanceRecordDto[],
  ) {
    await this.access.assertEditor(userId, vehicleId);

    if (!payloads.length) {
      throw new BadRequestException('Add at least one maintenance record to import.');
    }

    const inputs = payloads.map((payload) =>
      this.validateCreateMaintenanceInput({
        ...payload,
        vehicleId,
      }),
    );

    for (const input of inputs) {
      await this.enrichLineItemsFromCatalog(input.lineItems);
    }

    // A missing status is the column default, confirmed; only drafts do not count.
    const logsAService = inputs.some(
      (input) =>
        (input.status ?? MaintenanceRecordStatus.Confirmed) === MaintenanceRecordStatus.Confirmed,
    );
    const creates = inputs.map((input) =>
      this.prisma.maintenanceRecord.create({
        data: this.toCreateMaintenanceData(input),
        include: maintenanceRecordInclude,
      }),
    );
    // Joined to the same batch, so the event commits or rolls back with the rows.
    const results = await this.prisma.$transaction([
      ...creates,
      ...(logsAService
        ? [
            this.productEvents.recordFirst(this.prisma, {
              name: 'first_maintenance_logged',
              userId,
              vehicleId,
            }),
          ]
        : []),
    ]);
    const created = results.slice(0, creates.length) as Awaited<(typeof creates)[number]>[];

    for (const record of created) {
      await this.recordPartObservations(record.lineItems);
    }

    // An import is history. Only the newest record of each kind speaks for when
    // to come back; reminders from every older row would all be long overdue.
    const newestPerCategory = new Map<string, (typeof created)[number]>();
    for (const record of created) {
      if (!record.nextDueDate && record.nextDueOdometer == null) continue;
      const newest = newestPerCategory.get(record.category);
      if (!newest || record.serviceDate > newest.serviceDate) {
        newestPerCategory.set(record.category, record);
      }
    }
    for (const record of newestPerCategory.values()) {
      await this.prisma.$transaction((tx) =>
        syncNextDueReminder(tx, this.auditService, userId, record),
      );
    }

    return {
      count: inputs.length,
    };
  }

  async updateRecord(
    userId: string,
    recordId: string,
    payload: UpdateMaintenanceRecordDto,
    expectedRevision?: number,
  ) {
    const before = await this.getOwnedMaintenanceRecord(userId, recordId);
    await this.access.assertEditor(userId, before.vehicleId);
    const input = this.validateUpdateMaintenanceInput(payload);
    await this.enrichLineItemsFromCatalog(input.lineItems);
    // Confirming a draft (or saving a confirmed record) the reminder handed off to completes it.
    const handoff =
      input.reminderId && (input.status ?? before.status) === MaintenanceRecordStatus.Confirmed
        ? await this.reminders.prepareCompletionByRecord(
            userId,
            before.vehicleId,
            input.reminderId,
            {
              serviceDate: input.serviceDate ? new Date(input.serviceDate) : before.serviceDate,
              odometer: input.odometer ?? before.odometer,
            },
          )
        : null;
    const record = await checkingRevision(expectedRevision, () =>
      this.prisma.$transaction(async (tx) => {
        const updated = await tx.maintenanceRecord.update({
          where: atRevision(recordId, expectedRevision),
          data: this.toUpdateMaintenanceData(input),
          include: maintenanceRecordInclude,
        });
        await this.auditService.track(tx, {
          actorUserId: userId,
          ownerUserId: userId,
          action: AUDIT_ACTIONS.maintenance.updated,
          resourceType: AuditResourceType.maintenance_record,
          resourceId: recordId,
          before: before as unknown as Record<string, unknown>,
          after: updated as unknown as Record<string, unknown>,
        });
        // Confirming a draft is the moment it becomes a logged service.
        if (
          updated.status === MaintenanceRecordStatus.Confirmed &&
          before.status !== MaintenanceRecordStatus.Confirmed
        ) {
          await this.productEvents.recordFirst(tx, {
            name: 'first_maintenance_logged',
            userId,
            vehicleId: updated.vehicleId,
          });
        }
        // Confirming, or editing a confirmed record, refreshes its next-due reminder.
        await syncNextDueReminder(tx, this.auditService, userId, updated);
        if (handoff) {
          await this.reminders.completeByRecord(tx, userId, handoff, updated);
        }
        return updated;
      }),
    );
    if (handoff) {
      await this.reminders.clearAlertsFor(userId, handoff.before.id);
    }

    await this.recordPartObservations(record.lineItems);
    return this.toMaintenanceRecord(record);
  }

  async deleteRecord(userId: string, recordId: string, expectedRevision?: number) {
    const record = await this.prisma.maintenanceRecord.findFirst({
      where: {
        id: recordId,
        vehicle: { members: { some: { userId } } },
      },
      // Note: editor-level assertion applied after lookup below.
      include: {
        attachments: {
          select: {
            fileName: true,
          },
        },
      },
    });

    if (!record) {
      throw new NotFoundException(`Maintenance record ${recordId} was not found`);
    }

    await this.access.assertEditor(userId, record.vehicleId);

    const deletedAt = new Date();
    await checkingRevision(expectedRevision, () =>
      this.prisma.$transaction(async (tx) => {
        // The files first: they are found through a record that is still live.
        await tx.attachment.updateMany({
          where: { maintenanceRecordId: recordId },
          data: { deletedAt },
        });
        // Both outlive it, and each link is unique: a deleted record must not hold one.
        await tx.reminder.updateMany({
          where: { sourceMaintenanceRecordId: recordId },
          data: { sourceMaintenanceRecordId: null },
        });
        await tx.claim.updateMany({
          where: { maintenanceRecordId: recordId },
          data: { maintenanceRecordId: null },
        });
        await tx.maintenanceRecord.update({
          where: atRevision(recordId, expectedRevision),
          data: { deletedAt },
        });
        await this.auditService.track(tx, {
          actorUserId: userId,
          ownerUserId: userId,
          action: AUDIT_ACTIONS.maintenance.deleted,
          resourceType: AuditResourceType.maintenance_record,
          resourceId: recordId,
          before: record as unknown as Record<string, unknown>,
        });
      }),
    );

    await Promise.all(
      record.attachments.map((attachment) => this.storageService.deleteObject(attachment.fileName)),
    );

    return {
      id: record.id,
      deleted: true,
    };
  }

  private async getOwnedMaintenanceRecord(userId: string, recordId: string) {
    const record = await this.prisma.maintenanceRecord.findFirst({
      where: {
        id: recordId,
        vehicle: { members: { some: { userId } } },
      },
      include: maintenanceRecordInclude,
    });

    if (!record) {
      throw new NotFoundException(`Maintenance record ${recordId} was not found`);
    }

    return record;
  }

  private validateCreateMaintenanceInput(
    payload: CreateMaintenanceRecordDto & { vehicleId: string },
  ): CreateMaintenanceRecordInput {
    const result = MaintenanceRecordCreateSchema.safeParse(payload);

    if (!result.success) {
      throw new BadRequestException({
        message: 'Maintenance payload failed schema validation',
        details: result.error.flatten(),
      });
    }

    return result.data;
  }

  private validateUpdateMaintenanceInput(
    payload: UpdateMaintenanceRecordDto,
  ): UpdateMaintenanceRecordInput {
    const result = MaintenanceRecordUpdateSchema.safeParse(payload);

    if (!result.success) {
      throw new BadRequestException({
        message: 'Maintenance update payload failed schema validation',
        details: result.error.flatten(),
      });
    }

    return result.data;
  }

  /**
   * Fill in `normalizedCategory` for part line items the caller left blank or
   * tagged as `other`, using suggestions from the part catalog. Mutates in
   * place — cheaper than rebuilding the structure and the inputs are local.
   */
  private async enrichLineItemsFromCatalog(
    lineItems:
      | CreateMaintenanceRecordInput['lineItems']
      | UpdateMaintenanceRecordInput['lineItems'],
  ) {
    if (!lineItems?.length) return;
    for (const item of lineItems) {
      if (item.kind !== MaintenanceLineItemKind.Part) continue;
      if (item.normalizedCategory && item.normalizedCategory !== MaintenanceCategory.Other) {
        continue;
      }
      const suggestion = await this.parts.suggestCategory(item.name, item.partNumber);
      if (suggestion && suggestion.suggestedCategory !== MaintenanceCategory.Other) {
        item.normalizedCategory = suggestion.suggestedCategory as MaintenanceCategory;
      }
    }
  }

  /**
   * After a record is persisted, record each part observation back into the
   * catalog so future entries inherit the user's classification. Fire-and-forget
   * per item — failures are logged via console (no observability layer here yet)
   * but never block the request.
   */
  private async recordPartObservations(
    lineItems: MaintenanceRecordWithLineItems['lineItems'] | undefined,
  ) {
    if (!lineItems?.length) return;
    await Promise.allSettled(
      lineItems
        .filter((item) => item.kind === 'part' && item.name?.trim())
        .map((item) =>
          this.parts.recordObservation({
            name: item.name,
            partNumber: item.partNumber,
            brand: item.brand,
            category: (item.normalizedCategory ?? null) as MaintenanceCategory | null,
          }),
        ),
    );
  }

  private toCreateMaintenanceData(input: CreateMaintenanceRecordInput) {
    return {
      vehicleId: input.vehicleId,
      category: input.category,
      serviceDate: new Date(input.serviceDate),
      odometer: input.odometer,
      workshopName: input.workshopName,
      invoiceNumber: input.invoiceNumber,
      currencyCode: input.currencyCode,
      source: input.source,
      status: input.status,
      totalCost: input.totalCost,
      laborCost: input.laborCost,
      partsCost: input.partsCost,
      fluidsCost: input.fluidsCost,
      taxCost: input.taxCost,
      discountAmount: input.discountAmount,
      notes: input.notes,
      metadata: input.metadata ? this.toJsonValue(input.metadata) : undefined,
      nextDueDate: input.nextDueDate ? new Date(input.nextDueDate) : undefined,
      nextDueOdometer: input.nextDueOdometer,
      lineItems:
        input.lineItems !== undefined
          ? {
              create: input.lineItems.map((lineItem, index) =>
                this.toLineItemCreateData(lineItem, lineItem.position ?? index),
              ),
            }
          : undefined,
    };
  }

  private toUpdateMaintenanceData(input: UpdateMaintenanceRecordInput) {
    return {
      // Said outright: with only line items to change, Prisma would not write the
      // record's own row, and its revision would stay where it was.
      updatedAt: new Date(),
      category: input.category,
      serviceDate: input.serviceDate ? new Date(input.serviceDate) : undefined,
      odometer: input.odometer,
      workshopName: input.workshopName,
      invoiceNumber: input.invoiceNumber,
      currencyCode: input.currencyCode,
      source: input.source,
      status: input.status,
      totalCost: input.totalCost,
      laborCost: input.laborCost,
      partsCost: input.partsCost,
      fluidsCost: input.fluidsCost,
      taxCost: input.taxCost,
      discountAmount: input.discountAmount,
      notes: input.notes,
      metadata: input.metadata !== undefined ? this.toJsonValue(input.metadata) : undefined,
      // Null clears it; undefined leaves it.
      nextDueDate: input.nextDueDate ? new Date(input.nextDueDate) : input.nextDueDate,
      nextDueOdometer: input.nextDueOdometer,
      lineItems:
        input.lineItems !== undefined
          ? {
              deleteMany: {},
              ...(input.lineItems.length
                ? {
                    create: input.lineItems.map((lineItem, index) =>
                      this.toLineItemCreateData(lineItem, lineItem.position ?? index),
                    ),
                  }
                : {}),
            }
          : undefined,
    };
  }

  private toLineItemCreateData(
    input: NonNullable<CreateMaintenanceRecordInput['lineItems']>[number],
    position: number,
  ) {
    return {
      kind: input.kind,
      name: input.name,
      normalizedCategory: input.normalizedCategory,
      quantity: input.quantity,
      unit: input.unit,
      unitPrice: input.unitPrice,
      lineTotal: this.resolveLineItemTotal(input),
      brand: input.brand,
      partNumber: input.partNumber,
      notes: input.notes,
      position,
      metadata: input.metadata ? this.toJsonValue(input.metadata) : undefined,
    };
  }

  /**
   * The web form already resolves qty x unit price into `lineTotal` before
   * sending it, but any other client (bulk import, a future API consumer)
   * could still send a null total alongside quantity and unit price. Resolve
   * it here too so the record's line items never silently store an amount
   * that reads as zero on the record page. Shared by create and update, since
   * update also builds its line items through this method.
   */
  private resolveLineItemTotal(
    input: Pick<
      NonNullable<CreateMaintenanceRecordInput['lineItems']>[number],
      'lineTotal' | 'quantity' | 'unitPrice'
    >,
  ): number | undefined {
    if (typeof input.lineTotal === 'number') {
      return roundMoney(input.lineTotal) as number;
    }

    if (typeof input.quantity === 'number' && typeof input.unitPrice === 'number') {
      return roundMoney(input.quantity * input.unitPrice) as number;
    }

    return input.lineTotal;
  }

  private toMaintenanceRecord(record: MaintenanceRecordWithLineItems) {
    return {
      id: record.id,
      vehicleId: record.vehicleId,
      category: record.category as MaintenanceCategory,
      serviceDate: record.serviceDate.toISOString(),
      odometer: record.odometer,
      workshopName: record.workshopName ?? undefined,
      invoiceNumber: record.invoiceNumber ?? undefined,
      currencyCode: record.currencyCode,
      source: record.source as MaintenanceSource,
      status: record.status as MaintenanceRecordStatus,
      totalCost: Number(record.totalCost),
      laborCost: record.laborCost !== null ? Number(record.laborCost) : undefined,
      partsCost: record.partsCost !== null ? Number(record.partsCost) : undefined,
      fluidsCost: record.fluidsCost !== null ? Number(record.fluidsCost) : undefined,
      taxCost: record.taxCost !== null ? Number(record.taxCost) : undefined,
      discountAmount: record.discountAmount !== null ? Number(record.discountAmount) : undefined,
      notes: record.notes ?? undefined,
      metadata: this.fromJsonValue(record.metadata),
      nextDueDate: record.nextDueDate?.toISOString(),
      nextDueOdometer: record.nextDueOdometer ?? undefined,
      lineItems: record.lineItems.map((lineItem) => this.toMaintenanceLineItem(lineItem)),
      createdAt: record.createdAt.toISOString(),
      updatedAt: record.updatedAt.toISOString(),
      revision: record.revision,
    } satisfies MaintenanceRecord;
  }

  private toMaintenanceLineItem(
    lineItem: MaintenanceRecordWithLineItems['lineItems'][number],
  ): MaintenanceLineItem {
    return {
      id: lineItem.id,
      maintenanceRecordId: lineItem.maintenanceRecordId,
      kind: lineItem.kind as MaintenanceLineItemKind,
      name: lineItem.name,
      normalizedCategory: (lineItem.normalizedCategory as MaintenanceCategory | null) ?? undefined,
      quantity: lineItem.quantity !== null ? Number(lineItem.quantity) : undefined,
      unit: lineItem.unit ?? undefined,
      unitPrice: lineItem.unitPrice !== null ? Number(lineItem.unitPrice) : undefined,
      lineTotal: lineItem.lineTotal !== null ? Number(lineItem.lineTotal) : undefined,
      brand: lineItem.brand ?? undefined,
      partNumber: lineItem.partNumber ?? undefined,
      notes: lineItem.notes ?? undefined,
      position: lineItem.position,
      metadata: this.fromJsonValue(lineItem.metadata),
      createdAt: lineItem.createdAt.toISOString(),
      updatedAt: lineItem.updatedAt.toISOString(),
    };
  }

  private toJsonValue(value: Record<string, unknown>) {
    return value as Prisma.InputJsonValue;
  }

  private fromJsonValue(value: Prisma.JsonValue | null | undefined) {
    if (!value || Array.isArray(value) || typeof value !== 'object') {
      return undefined;
    }

    return value as Record<string, unknown>;
  }
}
