import type { Reminder, ReminderType } from '@vehicle-vault/shared';

import type { LocalRecord, ServerRecord, SyncColumns, TableShape } from './syncedTable';

export type ReminderEntry = {
  title: string;
  type: ReminderType;
  /** It is due on a day, at a reading, or at whichever comes first. */
  dueDate: string | null;
  dueOdometer: number | null;
  notes: string | null;
  repeatEveryMonths: number | null;
  repeatEveryKm: number | null;
  completedAt: string | null;
  /**
   * The paper a renewal follows, as the server linked them: the reminder is due
   * when the paper ends, and done when a newer one is added.
   */
  followsPaperId: string | null;
};

export type ServerReminder = ServerRecord<ReminderEntry>;
export type LocalReminder = LocalRecord<ReminderEntry>;

export type ReminderRow = SyncColumns & {
  title: string;
  type: string;
  due_date: string | null;
  due_odometer: number | null;
  notes: string | null;
  repeat_months: number | null;
  repeat_km: number | null;
  completed_at: string | null;
  follows_paper_id: string | null;
};

export function reminderFromApi(reminder: Reminder): ServerReminder {
  return {
    id: reminder.id,
    vehicleId: reminder.vehicleId,
    revision: reminder.revision ?? 0,
    title: reminder.title,
    type: reminder.type,
    dueDate: reminder.dueDate ?? null,
    dueOdometer: reminder.dueOdometer ?? null,
    notes: reminder.notes ?? null,
    repeatEveryMonths: reminder.repeatEveryMonths ?? null,
    repeatEveryKm: reminder.repeatEveryKm ?? null,
    completedAt: reminder.completedAt ?? null,
    followsPaperId: reminder.renewsDocument?.id ?? null,
  };
}

/** What a new reminder is made from. One done before it was ever sent is completed after. */
export function reminderBody({
  completedAt: _completedAt,
  followsPaperId: _followsPaperId,
  ...entry
}: ReminderEntry) {
  return entry;
}

/** An update, with nulls, so that what is cleared here is cleared there. */
export function reminderUpdate(entry: ReminderEntry) {
  const { dueDate, ...body } = reminderBody(entry);
  return {
    ...body,
    // The date of one that follows a paper is the paper's, and not this phone's to send.
    ...(entry.followsPaperId === null ? { dueDate } : {}),
    ...(entry.completedAt === null ? {} : { completedAt: entry.completedAt }),
  };
}

const sameTime = (a: string | null, b: string | null) =>
  a === null || b === null ? a === b : Date.parse(a) === Date.parse(b);

export const reminderShape: TableShape<ReminderEntry, ReminderRow> = {
  table: 'reminders',
  columns: [
    'title',
    'type',
    'due_date',
    'due_odometer',
    'notes',
    'repeat_months',
    'repeat_km',
    'completed_at',
    'follows_paper_id',
  ],
  params: (entry) => [
    entry.title,
    entry.type,
    entry.dueDate,
    entry.dueOdometer,
    entry.notes,
    entry.repeatEveryMonths,
    entry.repeatEveryKm,
    entry.completedAt,
    entry.followsPaperId,
  ],
  entryOf: (row) => ({
    title: row.title,
    type: row.type as ReminderType,
    dueDate: row.due_date,
    dueOdometer: row.due_odometer,
    notes: row.notes,
    repeatEveryMonths: row.repeat_months,
    repeatEveryKm: row.repeat_km,
    completedAt: row.completed_at,
    followsPaperId: row.follows_paper_id,
  }),
  isSame: (a, b) =>
    a.title.trim() === b.title.trim() &&
    a.type === b.type &&
    a.dueOdometer === b.dueOdometer &&
    (a.notes?.trim() || null) === (b.notes?.trim() || null) &&
    a.repeatEveryMonths === b.repeatEveryMonths &&
    a.repeatEveryKm === b.repeatEveryKm &&
    // Done is done, whichever device's clock said so.
    (a.completedAt === null) === (b.completedAt === null) &&
    // A new renewal takes its paper's date as soon as the server links them.
    (a.followsPaperId !== null || b.followsPaperId !== null || sameTime(a.dueDate, b.dueDate)),
};
