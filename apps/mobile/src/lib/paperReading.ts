import {
  ComplianceExtractionDraftSchema,
  InsurancePolicyExtractionDraftSchema,
  type VehicleDocumentKind,
  WarrantyExtractionDraftSchema,
} from '@vehicle-vault/shared';
import { z } from 'zod';

import type { PaperFormValues } from './paperForm';

/** What a photo or PDF of a paper fills in. */
export type PaperReading = Partial<PaperFormValues>;

const AnswerSchema = z.object({
  data: InsurancePolicyExtractionDraftSchema.extend(WarrantyExtractionDraftSchema.shape).extend(
    ComplianceExtractionDraftSchema.shape,
  ),
});

const day = (date: string | undefined) => date && `${date.slice(0, 10)}T00:00:00.000Z`;
const typed = (value: number | undefined) => (value === undefined ? undefined : String(value));

/** The API's answer as form fields; null if there was no paper of this kind to be read. */
export function paperReadingFrom(kind: VehicleDocumentKind, answer: unknown): PaperReading | null {
  const { data } = AnswerSchema.parse(answer);
  const fields: PaperReading = {
    provider: data.provider,
    startDate: day(data.startDate),
    endDate: day(data.endDate),
    ...(kind === 'insurance'
      ? {
          number: data.policyNumber,
          premiumAmount: typed(data.premiumAmount),
          insuredValue: typed(data.insuredValue),
        }
      : kind === 'warranty'
        ? { number: data.warrantyNumber, type: data.type, endOdometer: typed(data.endOdometer) }
        : { number: data.number, amount: typed(data.amount) }),
  };
  const found = Object.entries(fields).filter(([, value]) => value);
  if (!found.length) return null;
  // Notes alone tell nothing about the paper, so they do not count as having read it.
  return { ...Object.fromEntries(found), ...(data.notes ? { notes: data.notes } : {}) };
}

/** What to look at before saving. A date that was not found is easily taken for one that was. */
export function readingAdvice({ startDate, endDate }: PaperReading): string {
  const missing = [startDate ? null : 'start date', endDate ? null : 'end date'].filter(Boolean);
  return missing.length
    ? `Filled in from the file, but no ${missing.join(' or ')} was found. Check it before you save.`
    : 'Filled in from the file. Check it before you save.';
}
