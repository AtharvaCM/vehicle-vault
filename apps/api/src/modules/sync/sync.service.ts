import { GoneException, Injectable } from '@nestjs/common';
import type { SyncChanges, SyncRecordType, VehicleDocument } from '@vehicle-vault/shared';

import { PrismaService } from '../../common/prisma/prisma.service';
import { AttachmentsService } from '../attachments/attachments.service';
import { FuelLogsService } from '../fuel-logs/fuel-logs.service';
import { MaintenanceService } from '../maintenance/maintenance.service';
import { RemindersService } from '../reminders/reminders.service';
import { VehicleDocumentsService } from '../vehicle-documents/vehicle-documents.service';
import { VehicleAccessService } from '../vehicles/vehicle-access.service';
import { VehiclesService } from '../vehicles/vehicles.service';
import { decodeCursor, encodeCursor, endOfRevision, type SyncPosition } from './sync-cursor';
import { readSettledRevision } from './sync-revision';

const DEFAULT_LIMIT = 200;

/** The tables behind the feed, by the numbers the query and the cursor use. */
const SOURCES: Record<number, SyncRecordType> = {
  1: 'vehicle',
  2: 'fuel_log',
  3: 'document', // insurance policies
  4: 'document', // warranties
  5: 'document', // registration, PUC and road tax
  6: 'attachment',
  7: 'reminder',
  8: 'service_record',
};

type ChangeRow = { source: number; id: string; revision: number; deleted: boolean };

/** What the service returns: dates in a document are still Date until it is serialised. */
type SyncPage = Omit<
  SyncChanges,
  'vehicles' | 'fuelLogs' | 'reminders' | 'serviceRecords' | 'documents' | 'attachments'
> & {
  vehicles: Awaited<ReturnType<VehiclesService['getVehiclesByIds']>>;
  fuelLogs: Awaited<ReturnType<FuelLogsService['getFuelLogsByIds']>>;
  reminders: Awaited<ReturnType<RemindersService['getRemindersByIds']>>;
  serviceRecords: Awaited<ReturnType<MaintenanceService['getRecordsByIds']>>;
  documents: VehicleDocument[];
  attachments: Awaited<ReturnType<AttachmentsService['getAttachmentsByIds']>>;
};

/**
 * The feed an offline client keeps its copy fresh from: vehicles, fuel logs,
 * reminders, service records, vehicle documents, and the files of those two, for
 * every vehicle the user can open. Loans are not in it yet.
 */
@Injectable()
export class SyncService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: VehicleAccessService,
    private readonly vehicles: VehiclesService,
    private readonly fuelLogs: FuelLogsService,
    private readonly reminders: RemindersService,
    private readonly serviceRecords: MaintenanceService,
    private readonly documents: VehicleDocumentsService,
    private readonly attachments: AttachmentsService,
  ) {}

  async changesSince(
    userId: string,
    cursor: string | undefined,
    limit = DEFAULT_LIMIT,
  ): Promise<SyncPage> {
    const from = decodeCursor(cursor);
    const settled = await readSettledRevision(this.prisma);
    if (from.revision > settled) {
      // Only a database restored from a backup can be behind a cursor it gave.
      throw new GoneException('The sync cursor is no longer valid. Start again without one.');
    }

    const rows = await this.findChanges(userId, from, settled, limit + 1);
    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const last = page[page.length - 1];
    const next: SyncPosition = hasMore && last ? last : endOfRevision(settled);

    const live = (type: SyncRecordType) =>
      page.filter((row) => !row.deleted && SOURCES[row.source] === type).map((row) => row.id);

    const [vehicleIds, vehicles, fuelLogs, reminders, serviceRecords, documents, attachments] =
      await Promise.all([
        this.access.listAccessibleVehicleIds(userId),
        this.vehicles.getVehiclesByIds(userId, live('vehicle')),
        this.fuelLogs.getFuelLogsByIds(live('fuel_log')),
        this.reminders.getRemindersByIds(live('reminder')),
        this.serviceRecords.getRecordsByIds(live('service_record')),
        this.documents.getDocumentsByIds(live('document')),
        this.attachments.getAttachmentsByIds(live('attachment')),
      ]);

    return {
      vehicles,
      fuelLogs,
      reminders,
      serviceRecords,
      documents,
      attachments,
      deleted: page
        .filter((row) => row.deleted)
        .map((row) => ({ type: SOURCES[row.source]!, id: row.id })),
      vehicleIds,
      cursor: encodeCursor(next),
      hasMore,
    };
  }

  /**
   * Every changed row between the cursor and the settled revision, oldest first.
   *
   * A row counts as changed when it was written or when the user's membership
   * began, whichever is later, so a vehicle shared with them today arrives whole
   * although its fuel logs are years old. Rows under a deleted vehicle are left
   * out: the vehicle's own tombstone takes them with it.
   */
  private findChanges(userId: string, from: SyncPosition, until: number, take: number) {
    return this.prisma.$queryRaw<ChangeRow[]>`
      WITH "membership" AS (
        SELECT m."vehicleId", m."revision", v."deletedAt", v."revision" AS "vehicleRevision"
        FROM "VehicleMember" m
        JOIN "Vehicle" v ON v."id" = m."vehicleId"
        WHERE m."userId" = ${userId}::uuid
      ),
      "open" AS (SELECT * FROM "membership" WHERE "deletedAt" IS NULL),
      "paper" AS (
        SELECT 3 AS "source", p."id", p."vehicleId", p."revision", p."deletedAt"
        FROM "InsurancePolicy" p JOIN "open" o ON o."vehicleId" = p."vehicleId"
        UNION ALL
        SELECT 4, w."id", w."vehicleId", w."revision", w."deletedAt"
        FROM "Warranty" w JOIN "open" o ON o."vehicleId" = w."vehicleId"
        UNION ALL
        SELECT 5, c."id", c."vehicleId", c."revision", c."deletedAt"
        FROM "ComplianceDocument" c JOIN "open" o ON o."vehicleId" = c."vehicleId"
      ),
      "changed" AS (
        SELECT 1 AS "source", m."vehicleId" AS "id",
               GREATEST(m."vehicleRevision", m."revision") AS "revision",
               m."deletedAt" IS NOT NULL AS "deleted"
        FROM "membership" m
        UNION ALL
        SELECT 2, f."id", GREATEST(f."revision", o."revision"), f."deletedAt" IS NOT NULL
        FROM "FuelLog" f JOIN "open" o ON o."vehicleId" = f."vehicleId"
        UNION ALL
        SELECT p."source", p."id", GREATEST(p."revision", o."revision"), p."deletedAt" IS NOT NULL
        FROM "paper" p JOIN "open" o ON o."vehicleId" = p."vehicleId"
        UNION ALL
        SELECT 6, a."id", GREATEST(a."revision", o."revision"), a."deletedAt" IS NOT NULL
        FROM "Attachment" a
        JOIN "paper" p
          ON (p."source" = 3 AND a."insurancePolicyId" = p."id")
          OR (p."source" = 4 AND a."warrantyId" = p."id")
          OR (p."source" = 5 AND a."complianceDocumentId" = p."id")
        JOIN "open" o ON o."vehicleId" = p."vehicleId"
        UNION ALL
        SELECT 6, a."id", GREATEST(a."revision", o."revision"), a."deletedAt" IS NOT NULL
        FROM "Attachment" a
        JOIN "MaintenanceRecord" s ON s."id" = a."maintenanceRecordId"
        JOIN "open" o ON o."vehicleId" = s."vehicleId"
        UNION ALL
        SELECT 7, r."id", GREATEST(r."revision", o."revision"), r."deletedAt" IS NOT NULL
        FROM "Reminder" r JOIN "open" o ON o."vehicleId" = r."vehicleId"

        UNION ALL
        SELECT 8, s."id", GREATEST(s."revision", o."revision"), s."deletedAt" IS NOT NULL
        FROM "MaintenanceRecord" s JOIN "open" o ON o."vehicleId" = s."vehicleId"
      )
      SELECT "source", "id", "revision", "deleted"
      FROM "changed"
      WHERE ("revision", "source", "id")
              > (${from.revision}::int, ${from.source}::int, ${from.id}::uuid)
        AND "revision" <= ${until}::int
      ORDER BY "revision", "source", "id"
      LIMIT ${take}::int`;
  }
}
