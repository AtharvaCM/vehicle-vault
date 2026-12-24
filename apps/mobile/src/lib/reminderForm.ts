import {
  REMINDER_REPEAT_MAX_KM,
  REMINDER_REPEAT_MAX_MONTHS,
  ReminderType,
} from '@vehicle-vault/shared';
import { z } from 'zod';

import type { ReminderEntry } from './db/reminderRow';
import { kilometres } from './format';
import { parseNumber } from './fuelForm';

/** As the web app calls them. */
export const REMINDER_TYPES: Record<ReminderType, string> = {
  [ReminderType.Service]: 'Service',
  [ReminderType.TyreRotation]: 'Tyre rotation',
  [ReminderType.Battery]: 'Battery',
  [ReminderType.Inspection]: 'Inspection',
  [ReminderType.Custom]: 'Custom',
  [ReminderType.Insurance]: 'Insurance',
  [ReminderType.Puc]: 'PUC',
  [ReminderType.Tax]: 'Road tax',
  [ReminderType.Registration]: 'Registration',
  [ReminderType.Emission]: 'Emission test',
};

/** Renewals are not here: adding the paper, with its end date, is what reminds of those. */
const TYPES_TO_ADD = [
  ReminderType.Service,
  ReminderType.TyreRotation,
  ReminderType.Battery,
  ReminderType.Inspection,
  ReminderType.Custom,
];

export const typeOptions = (current: ReminderType) =>
  (TYPES_TO_ADD.includes(current) ? TYPES_TO_ADD : [...TYPES_TO_ADD, current]).map((value) => ({
    value,
    label: REMINDER_TYPES[value],
  }));

export type ReminderFormValues = {
  title: string;
  type: ReminderType;
  dueDate: string | null;
  dueOdometer: string;
  repeatEveryMonths: string;
  repeatEveryKm: string;
  notes: string;
};
export type ReminderFormErrors = Partial<Record<keyof ReminderFormValues, string>>;

export const emptyReminder: ReminderFormValues = {
  title: '',
  type: ReminderType.Service,
  dueDate: null,
  dueOdometer: '',
  repeatEveryMonths: '',
  repeatEveryKm: '',
  notes: '',
};

const typed = (value: number | null) => (value === null ? '' : String(value));

export const reminderFormFrom = (entry: ReminderEntry): ReminderFormValues => ({
  title: entry.title,
  type: entry.type,
  dueDate: entry.dueDate,
  dueOdometer: typed(entry.dueOdometer),
  repeatEveryMonths: typed(entry.repeatEveryMonths),
  repeatEveryKm: typed(entry.repeatEveryKm),
  notes: entry.notes ?? '',
});

const whole = (message: string) => z.number({ error: message }).int(message);

/** The same limits as the web form (reminder-form.schema.ts). */
const schema = z.object({
  title: z.string().trim().min(1, 'Say what it is for').max(120, 'Keep it under 120 characters'),
  dueOdometer: whole('Enter whole kilometres').max(2_147_483_647, 'Check the reading').nullable(),
  repeatEveryMonths: whole('Enter whole months')
    .min(1, 'Repeat at least every month')
    .max(REMINDER_REPEAT_MAX_MONTHS, `At most every ${REMINDER_REPEAT_MAX_MONTHS} months`)
    .nullable(),
  repeatEveryKm: whole('Enter whole kilometres')
    .min(1, 'Repeat at least every kilometre')
    .max(REMINDER_REPEAT_MAX_KM, `At most every ${kilometres(REMINDER_REPEAT_MAX_KM)}`)
    .nullable(),
  notes: z
    .string()
    .trim()
    .max(1000, 'Keep the notes under 1,000 characters')
    .transform((text) => text || null),
});

const optionalNumber = (text: string) => (text.trim() ? parseNumber(text) : null);

export function readReminderForm(
  values: ReminderFormValues,
  before?: ReminderEntry,
): { entry: ReminderEntry } | { errors: ReminderFormErrors } {
  const result = schema.safeParse({
    ...values,
    dueOdometer: optionalNumber(values.dueOdometer),
    repeatEveryMonths: optionalNumber(values.repeatEveryMonths),
    repeatEveryKm: optionalNumber(values.repeatEveryKm),
  });
  const errors: ReminderFormErrors = {};
  for (const { path, message } of result.error?.issues ?? []) {
    errors[path[0] as keyof ReminderFormValues] ??= message;
  }
  if (!values.dueDate && !values.dueOdometer.trim()) errors.dueDate = 'Add a due date or a reading';
  if (!result.success || errors.dueDate) return { errors };
  return {
    entry: {
      ...result.data,
      type: values.type,
      dueDate: values.dueDate,
      completedAt: before?.completedAt ?? null,
      followsPaperId: before?.followsPaperId ?? null,
    },
  };
}

/** "Repeats every 12 months or 10,000 km, whichever comes first", or null when it does not. */
export function repeatWords({
  repeatEveryMonths: months,
  repeatEveryKm: km,
}: Pick<ReminderEntry, 'repeatEveryMonths' | 'repeatEveryKm'>) {
  const time = months === null ? null : months === 1 ? 'month' : `${months} months`;
  const distance = km === null ? null : kilometres(km);
  if (time && distance) return `Repeats every ${time} or ${distance}, whichever comes first`;
  return time || distance ? `Repeats every ${time ?? distance}` : null;
}
