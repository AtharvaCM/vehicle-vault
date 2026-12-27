import {
  getLineItemBreakdown,
  type MaintenanceCategory,
  type MaintenanceLineItemCreateSchema,
  type MaintenanceRecord,
  MaintenanceRecordStatus,
  MaintenanceSource,
} from '@vehicle-vault/shared';
import type { z } from 'zod';

import { HAS_UNSENT_FILE } from './files';
import type { LocalRecord, ServerRecord, SyncColumns, TableShape } from './syncedTable';

/** One line of the bill. */
export type ServiceItem = {
  name: string;
  quantity: number | null;
  unit: string | null;
  total: number | null;
};

/** One line of a bill read here, as the API takes it. */
export type BillLine = z.infer<typeof MaintenanceLineItemCreateSchema>;

/** What this app shows but has no fields for. It goes out only with a create, never with an edit. */
export type ServiceDetails = {
  /** Read from a bill, and not yet confirmed. */
  isDraft: boolean;
  /** Was a draft until it was confirmed here. The server has yet to hear of it. */
  isConfirming?: boolean;
  invoiceNumber: string | null;
  items: ServiceItem[];
  /** Of a new service filled in from its bill: the lines in full, until the server has them. */
  readLines?: BillLine[];
};

export type ServiceEntry = {
  category: MaintenanceCategory;
  date: string;
  odometer: number;
  totalCost: number;
  workshop: string | null;
  notes: string | null;
  /** When the workshop said to come back. The server makes a reminder of it. */
  nextDueDate: string | null;
  nextDueOdometer: number | null;
  details: ServiceDetails;
  /** The open reminder this was logged for. Sent with the create, which completes it there. */
  reminderId: string | null;
};

export type ServerService = ServerRecord<ServiceEntry>;
export type LocalService = LocalRecord<ServiceEntry>;

export type ServiceRow = SyncColumns & {
  category: string;
  date: string;
  odometer: number;
  total_cost: number;
  workshop: string | null;
  notes: string | null;
  next_due_date: string | null;
  next_due_odometer: number | null;
  details: string;
  reminder_id: string | null;
};

export const NO_DETAILS: ServiceDetails = { isDraft: false, invoiceNumber: null, items: [] };

export function serviceFromApi(record: MaintenanceRecord): ServerService {
  return {
    id: record.id,
    vehicleId: record.vehicleId,
    revision: record.revision ?? 0,
    category: record.category,
    date: record.serviceDate,
    odometer: record.odometer,
    totalCost: record.totalCost,
    workshop: record.workshopName ?? null,
    notes: record.notes ?? null,
    nextDueDate: record.nextDueDate ?? null,
    nextDueOdometer: record.nextDueOdometer ?? null,
    details: {
      isDraft: record.status === MaintenanceRecordStatus.Draft,
      invoiceNumber: record.invoiceNumber ?? null,
      items: (record.lineItems ?? []).map((item) => ({
        name: item.name,
        quantity: item.quantity ?? null,
        unit: item.unit ?? null,
        total: item.lineTotal ?? null,
      })),
    },
    reminderId: null,
  };
}

/** Nulls and all, so that what is cleared here is cleared there. The bill's lines stay as they are. */
export function serviceBody({
  date,
  workshop,
  details,
  reminderId: _reminderId,
  ...entry
}: ServiceEntry) {
  return {
    ...entry,
    serviceDate: date,
    workshopName: workshop,
    ...(details.isConfirming ? { status: MaintenanceRecordStatus.Confirmed } : {}),
  };
}

/** With the bill it was filled in from, if it was. */
export function newServiceBody(entry: ServiceEntry) {
  const { reminderId, details } = entry;
  const body = { ...serviceBody(entry), reminderId };
  if (!details.readLines) return body;
  const { totalCost: _total, ...costs } = getLineItemBreakdown(details.readLines);
  return {
    ...body,
    source: MaintenanceSource.Ocr,
    invoiceNumber: details.invoiceNumber,
    ...(details.readLines.length ? { ...costs, lineItems: details.readLines } : {}),
  };
}

const sameTime = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : Date.parse(a) === Date.parse(b);
const sameText = (a: string | null, b: string | null) =>
  (a?.trim() || null) === (b?.trim() || null);

export const serviceShape: TableShape<ServiceEntry, ServiceRow> = {
  table: 'services',
  columns: [
    'category',
    'date',
    'odometer',
    'total_cost',
    'workshop',
    'notes',
    'next_due_date',
    'next_due_odometer',
    'details',
    'reminder_id',
  ],
  params: (entry) => [
    entry.category,
    entry.date,
    entry.odometer,
    entry.totalCost,
    entry.workshop,
    entry.notes,
    entry.nextDueDate,
    entry.nextDueOdometer,
    JSON.stringify(entry.details),
    entry.reminderId,
  ],
  entryOf: (row) => ({
    category: row.category as MaintenanceCategory,
    date: row.date,
    odometer: row.odometer,
    totalCost: row.total_cost,
    workshop: row.workshop,
    notes: row.notes,
    nextDueDate: row.next_due_date,
    nextDueOdometer: row.next_due_odometer,
    details: JSON.parse(row.details) as ServiceDetails,
    reminderId: row.reminder_id,
  }),
  // Of what can be changed here; the rest is the server's to say.
  isSame: (a, b) =>
    a.details.isDraft === b.details.isDraft &&
    a.category === b.category &&
    sameTime(a.date, b.date) &&
    a.odometer === b.odometer &&
    a.totalCost === b.totalCost &&
    sameText(a.workshop, b.workshop) &&
    sameText(a.notes, b.notes) &&
    sameTime(a.nextDueDate, b.nextDueDate) &&
    a.nextDueOdometer === b.nextDueOdometer,
  keepWhenLost: HAS_UNSENT_FILE,
};
