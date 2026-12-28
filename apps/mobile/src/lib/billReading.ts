import {
  getLineItemBreakdown,
  MaintenanceCategory,
  MaintenanceInvoiceExtractionDraftSchema,
  MaintenanceLineItemCreateSchema,
  roundMoney,
} from '@vehicle-vault/shared';
import { z } from 'zod';

import { type BillLine, NO_DETAILS, type ServiceDetails } from './db/serviceRow';
import type { ServiceFormValues } from './serviceForm';

/** What the form has no field for, to go with the service. */
export type ServiceBill = { invoiceNumber: string | null; lines: BillLine[] };

/** What a photo or PDF of a bill fills in, and what else was on it. */
export type BillReading = { fields: Partial<ServiceFormValues>; bill: ServiceBill };

// The lines are read one by one, so that an odd one does not lose the rest of the bill.
const AnswerSchema = z.object({
  data: MaintenanceInvoiceExtractionDraftSchema.extend({
    lineItems: z.array(z.looseObject({ name: z.string() })).optional(),
  }),
});

const dayOf = (date: string | undefined) => date && `${date.slice(0, 10)}T00:00:00.000Z`;
const typed = (value: number | undefined) => (value ? String(value) : undefined);

/** The API's answer as form fields; null if there was no service to be read. */
export function billReadingFrom(answer: unknown, today: string): BillReading | null {
  const { data } = AnswerSchema.parse(answer);
  const lines = (data.lineItems ?? []).flatMap((item, position) => {
    const line = MaintenanceLineItemCreateSchema.safeParse({
      ...item,
      name: item.name.slice(0, 160),
      position,
    });
    return line.success ? [line.data] : [];
  });
  const date = dayOf(data.serviceDate ?? data.documentDate);
  const isPast = date !== undefined && Date.parse(date) <= Date.parse(today);
  const serviceDay = isPast ? date : today;
  // A next visit at or before this one is this one, misread.
  const nextDate = dayOf(data.nextDueDate);
  const isLater = nextDate !== undefined && Date.parse(nextDate) > Date.parse(serviceDay);
  const isFurther = (data.nextDueOdometer ?? 0) > (data.odometer ?? 0);

  const fields: Partial<ServiceFormValues> = {
    category: lines.find(
      ({ normalizedCategory }) =>
        normalizedCategory && normalizedCategory !== MaintenanceCategory.Other,
    )?.normalizedCategory,
    date: isPast ? date : undefined,
    odometer: typed(data.odometer),
    totalCost: typed(data.totalCost ?? getLineItemBreakdown(lines).totalCost),
    workshop: (data.workshopName ?? data.vendorName)?.slice(0, 120),
    nextDueDate: isLater ? nextDate : undefined,
    nextDueOdometer: isFurther ? typed(data.nextDueOdometer) : undefined,
  };
  const found = Object.entries(fields).filter(([, value]) => value !== undefined);
  if (!found.length) return null;
  return {
    // Notes alone tell nothing about a service, so they do not count as having read one.
    fields: {
      ...Object.fromEntries(found),
      ...(data.notes ? { notes: data.notes.slice(0, 1000) } : {}),
    },
    bill: { invoiceNumber: data.invoiceNumber?.slice(0, 120) ?? null, lines },
  };
}

/** What to look at before saving: what a service needs and the bill did not say. */
export function billAdvice({ date, odometer, totalCost }: BillReading['fields']): string {
  const missing = [
    date ? null : 'date',
    odometer ? null : 'odometer reading',
    totalCost ? null : 'total',
  ].filter((name) => name !== null);
  return missing.length
    ? `Filled in from the bill, but no ${missing.join(' or ')} was found. Check it before you save.`
    : 'Filled in from the bill. Check it before you save.';
}

/**
 * What the lines come to, if that is not the total. Such lines are not kept: the web
 * works a service's cost out from its lines, and would replace the total with theirs.
 */
export function linesOff(lines: BillLine[], totalCost: number): number | null {
  if (!lines.length || Number.isNaN(totalCost)) return null;
  const sum = getLineItemBreakdown(lines).totalCost;
  return sum === roundMoney(totalCost) ? null : sum;
}

export function detailsFrom({ invoiceNumber, lines }: ServiceBill, total: number): ServiceDetails {
  const kept = linesOff(lines, total) === null ? lines : [];
  return { ...NO_DETAILS, invoiceNumber, items: kept.map(itemOf), readLines: kept };
}

export const itemOf = ({ name, quantity, unit, lineTotal }: BillLine) => ({
  name,
  quantity: quantity ?? null,
  unit: unit ?? null,
  total: lineTotal ?? null,
});
