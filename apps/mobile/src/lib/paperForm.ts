import {
  CreateVehicleDocumentSchema,
  FuelType,
  requiresPuc,
  type VehicleDocumentKind,
} from '@vehicle-vault/shared';

import { type PaperEntry, paperBody } from './db/paperRow';
import { parseNumber } from './fuelForm';
import { PAPER_KINDS } from './papers';

/** The form as typed, for every kind; a kind reads only the fields it has. */
export type PaperFormValues = {
  provider: string;
  number: string;
  startDate: string | null;
  endDate: string | null;
  notes: string;
  type: string;
  premiumAmount: string;
  insuredValue: string;
  endOdometer: string;
  amount: string;
};

export type PaperFormErrors = Partial<Record<keyof PaperFormValues, string>>;

/** The web form's choices, by the value it stores. */
export const WARRANTY_TYPES = [
  { value: 'Manufacturer', label: 'Manufacturer' },
  { value: 'Extended', label: 'Extended' },
  { value: 'Parts', label: 'Parts only' },
  { value: 'Service', label: 'Service plan' },
];

/** The kinds a new paper can be. An electric vehicle needs no PUC. */
export const kindsToAdd = (fuelType: FuelType) =>
  PAPER_KINDS.filter((kind) => kind !== 'puc' || requiresPuc(fuelType));

export const emptyPaper = (today: string): PaperFormValues => ({
  provider: '',
  number: '',
  // The newest start is what makes a paper the current one, so a new one has a start.
  startDate: today,
  endDate: null,
  notes: '',
  type: 'Manufacturer',
  premiumAmount: '',
  insuredValue: '',
  endOdometer: '',
  amount: '',
});

const typed = (value: number | null | undefined) => (value == null ? '' : String(value));

export const paperFormFrom = (entry: PaperEntry): PaperFormValues => ({
  provider: entry.provider ?? '',
  number: entry.number ?? '',
  startDate: entry.startDate,
  endDate: entry.endDate,
  notes: entry.notes ?? '',
  type: entry.details.type ?? 'Manufacturer',
  premiumAmount: typed(entry.details.premiumAmount),
  insuredValue: typed(entry.details.insuredValue),
  endOdometer: typed(entry.details.endOdometer),
  amount: typed(entry.details.amount),
});

const optional = (text: string) => text.trim() || null;
const optionalNumber = (text: string) => (text.trim() ? parseNumber(text) : null);

function detailsOf(kind: VehicleDocumentKind, values: PaperFormValues): PaperEntry['details'] {
  if (kind === 'insurance') {
    return {
      premiumAmount: optionalNumber(values.premiumAmount),
      insuredValue: optionalNumber(values.insuredValue),
    };
  }
  if (kind === 'warranty') {
    return { type: values.type, endOdometer: optionalNumber(values.endOdometer) };
  }
  return { amount: optionalNumber(values.amount) };
}

const MESSAGES: Record<keyof PaperFormValues, string> = {
  provider: 'Keep it under 120 characters',
  number: 'Keep the number under 80 characters',
  startDate: 'Add the start date',
  endDate: 'Add the end date',
  notes: 'Keep the notes under 500 characters',
  type: 'Choose a type',
  premiumAmount: 'Enter an amount in numbers',
  insuredValue: 'Enter an amount in numbers',
  endOdometer: 'Enter whole kilometres',
  amount: 'Enter an amount in numbers',
};

/**
 * Checked by the API's own schema, so that nothing saved offline is refused
 * days later for a reason that could have been said here.
 */
export function readPaperForm(
  kind: VehicleDocumentKind,
  values: PaperFormValues,
): { entry: PaperEntry } | { errors: PaperFormErrors } {
  const entry: PaperEntry = {
    kind,
    provider: optional(values.provider),
    number: optional(values.number),
    startDate: values.startDate,
    endDate: values.endDate,
    notes: optional(values.notes),
    details: detailsOf(kind, values),
  };

  const errors: PaperFormErrors = {};
  // Said first: the schema would take a missing date for the start of 1970.
  if (kind === 'insurance' && !entry.endDate) errors.endDate = MESSAGES.endDate;
  if (kind === 'warranty' && !entry.startDate) errors.startDate = MESSAGES.startDate;
  if (kind === 'warranty' && !entry.provider) errors.provider = 'Enter who gives the warranty';
  if (entry.startDate && entry.endDate && Date.parse(entry.endDate) < Date.parse(entry.startDate)) {
    errors.endDate = 'The end date is before the start date';
  }

  const result = CreateVehicleDocumentSchema.safeParse(paperBody(entry));
  for (const { path, message, code } of result.error?.issues ?? []) {
    const name = String(path[0]);
    const field = (name.endsWith('Number') ? 'number' : name) as keyof PaperFormValues;
    errors[field] ??= code === 'custom' ? message : MESSAGES[field];
  }
  return Object.keys(errors).length ? { errors } : { entry };
}
