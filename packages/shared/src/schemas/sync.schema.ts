import { z } from 'zod';

import { VehicleRole } from '../enums';
import { VehicleDocumentSchema } from '../types/vehicle-document';
import { AttachmentSchema } from './attachment.schema';
import { FuelLogSchema } from './fuel-log.schema';
import { MaintenanceRecordSchema } from './maintenance-record.schema';
import { ReminderSchema } from './reminder.schema';
import { VehicleSchema } from './vehicle.schema';

const revision = z.number().int().nonnegative();

export const SyncRecordTypeSchema = z.enum([
  'vehicle',
  'fuel_log',
  'document',
  'attachment',
  'reminder',
  'service_record',
]);

/** A record that is gone, for a client that may still hold it. */
export const SyncTombstoneSchema = z.object({
  type: SyncRecordTypeSchema,
  id: z.string().uuid(),
});

/**
 * One page of `GET /sync/changes`: what changed, for this user, since the
 * cursor they sent. Applying a page twice is harmless, which is what lets a
 * client store the cursor in the same transaction as the rows.
 */
export const SyncChangesSchema = z.object({
  vehicles: z.array(VehicleSchema.extend({ revision, currentUserRole: z.nativeEnum(VehicleRole) })),
  fuelLogs: z.array(FuelLogSchema.extend({ revision })),
  reminders: z.array(ReminderSchema.extend({ revision })),
  serviceRecords: z.array(MaintenanceRecordSchema.extend({ revision })),
  documents: z.array(VehicleDocumentSchema.extend({ revision })),
  attachments: z.array(AttachmentSchema.extend({ revision })),
  deleted: z.array(SyncTombstoneSchema),
  /**
   * Every vehicle the user can open now. One a client holds that is not listed
   * was deleted or is no longer shared with them, and goes with all it holds.
   */
  vehicleIds: z.array(z.string().uuid()),
  /** Opaque. Send it back to continue from here. */
  cursor: z.string().min(1),
  hasMore: z.boolean(),
});

export type SyncRecordType = z.infer<typeof SyncRecordTypeSchema>;
export type SyncTombstone = z.infer<typeof SyncTombstoneSchema>;
export type SyncChanges = z.infer<typeof SyncChangesSchema>;
