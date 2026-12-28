import { MaintenanceCategory } from '@vehicle-vault/shared';
import { z } from 'zod';

import { detailsFrom, type ServiceBill } from './billReading';
import { NO_DETAILS, type ServiceDetails, type ServiceEntry } from './db/serviceRow';
import { parseNumber } from './fuelForm';

export type ServiceFormValues = {
  category: MaintenanceCategory;
  date: string;
  odometer: string;
  totalCost: string;
  workshop: string;
  notes: string;
  nextDueDate: string | null;
  nextDueOdometer: string;
};

export type ServiceFormErrors = Partial<Record<keyof ServiceFormValues, string>>;

export const emptyService = (
  today: string,
  category?: MaintenanceCategory | null,
): ServiceFormValues => ({
  category: category ?? MaintenanceCategory.PeriodicService,
  date: today,
  odometer: '',
  totalCost: '',
  workshop: '',
  notes: '',
  nextDueDate: null,
  nextDueOdometer: '',
});

export const serviceFormFrom = (entry: ServiceEntry): ServiceFormValues => ({
  category: entry.category,
  date: entry.date,
  odometer: String(entry.odometer),
  totalCost: String(entry.totalCost),
  workshop: entry.workshop ?? '',
  notes: entry.notes ?? '',
  nextDueDate: entry.nextDueDate,
  nextDueOdometer: entry.nextDueOdometer === null ? '' : String(entry.nextDueOdometer),
});

const reading = (message: string) =>
  z
    .number({ error: message })
    .int('Enter the reading in whole kilometres')
    .positive(message)
    .max(2_147_483_647, 'Check the reading');

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((text) => text || null);

/** The same limits as the web form (maintenance-form.schema.ts). */
const schema = z.object({
  odometer: reading('Enter the odometer reading at the service'),
  totalCost: z
    .number({ error: 'Enter the total on the bill, or 0 if it was free' })
    .max(9_999_999_999, 'Check the total')
    .transform((amount) => Math.round(amount * 100) / 100),
  workshop: optionalText(120, 'Keep the workshop under 120 characters'),
  notes: optionalText(1000, 'Keep the notes under 1,000 characters'),
  nextDueOdometer: reading('Enter the next reading in kilometres').nullable(),
});

/** Saving a draft confirms it. */
function detailsAfter({ details }: ServiceEntry, totalCost: number): ServiceDetails {
  if (details.isDraft) return { ...details, isDraft: false, isConfirming: true };
  const { readLines: lines, invoiceNumber } = details;
  return lines ? detailsFrom({ invoiceNumber, lines }, totalCost) : details;
}

export function readServiceForm(
  values: ServiceFormValues,
  before?: ServiceEntry,
  /** What a new one was filled in from. */
  bill?: ServiceBill | null,
): { entry: ServiceEntry } | { errors: ServiceFormErrors } {
  const result = schema.safeParse({
    ...values,
    odometer: parseNumber(values.odometer),
    totalCost: parseNumber(values.totalCost),
    nextDueOdometer: values.nextDueOdometer.trim() ? parseNumber(values.nextDueOdometer) : null,
  });
  if (!result.success) {
    const errors: ServiceFormErrors = {};
    for (const { path, message } of result.error.issues) {
      errors[path[0] as keyof ServiceFormValues] ??= message;
    }
    return { errors };
  }
  return {
    entry: {
      ...result.data,
      category: values.category,
      date: values.date,
      nextDueDate: values.nextDueDate,
      details: before
        ? detailsAfter(before, result.data.totalCost)
        : bill
          ? detailsFrom(bill, result.data.totalCost)
          : NO_DETAILS,
      reminderId: before?.reminderId ?? null,
    },
  };
}
