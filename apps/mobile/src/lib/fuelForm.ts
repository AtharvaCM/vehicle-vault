import { FuelType } from '@vehicle-vault/shared';
import { z } from 'zod';

import type { FuelEntry } from './db/fuelLogRow';

/** The form as typed. `price` is null while it follows the amount and the quantity. */
export type FuelFormValues = {
  totalCost: string;
  quantity: string;
  odometer: string;
  price: string | null;
  /** In kg/m³, as the pump shows it. */
  density: string;
  isFullTank: boolean;
  date: string;
  location: string;
  paymentMethod: string;
  notes: string;
};

export type FuelFormErrors = Partial<Record<keyof FuelFormValues, string>>;

/** "1,250.50" as a number; NaN for anything else, an empty field included. */
export function parseNumber(typed: string): number {
  const plain = typed.replace(/[,\s]/g, '');
  return /^\d*\.?\d+$|^\d+\.$/.test(plain) ? Number(plain) : NaN;
}

/** The price per unit the amount and quantity give, to the paisa; NaN until both are there. */
export function computedPrice(values: Pick<FuelFormValues, 'totalCost' | 'quantity'>): number {
  const price = parseNumber(values.totalCost) / parseNumber(values.quantity);
  return Number.isFinite(price) ? Math.round(price * 100) / 100 : NaN;
}

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .transform((text) => text || null);

/** The same rules and messages as the web form (fuel-log-form.schema.ts). */
const schema = z.object({
  totalCost: z
    .number({ error: 'Enter the amount you paid' })
    .positive('Amount paid must be more than 0'),
  quantity: z.number({ error: 'Enter the quantity' }).positive('Quantity must be more than 0'),
  odometer: z
    .number({ error: 'Enter the odometer reading' })
    .int('Enter the reading in whole kilometres')
    .max(2_147_483_647, 'Check the odometer reading'),
  price: z
    .number({ error: 'Enter the price per unit' })
    .positive('Price per unit must be more than 0'),
  density: z
    .number({ error: 'Enter the density in kg/m³' })
    .positive('Density must be more than 0')
    .max(2000, 'Enter the density in kg/m³, about 750 for petrol')
    .nullable(),
  location: optionalText(120, 'Keep the station under 120 characters'),
  paymentMethod: optionalText(40, 'Keep the payment under 40 characters'),
  notes: optionalText(10_000, 'Keep the notes shorter'),
});

export function readFuelForm(
  values: FuelFormValues,
  fuelType: FuelType,
): { entry: FuelEntry } | { errors: FuelFormErrors } {
  const price = values.price === null ? computedPrice(values) : parseNumber(values.price);
  const result = schema.safeParse({
    ...values,
    totalCost: parseNumber(values.totalCost),
    quantity: parseNumber(values.quantity),
    odometer: parseNumber(values.odometer),
    price,
    density: values.density.trim() ? parseNumber(values.density) : null,
  });

  if (!result.success) {
    const errors: FuelFormErrors = {};
    for (const { path, message } of result.error.issues) {
      errors[path[0] as keyof FuelFormValues] ??= message;
    }
    // A computed price is only missing because one of the two above it is.
    if (values.price === null && (errors.totalCost || errors.quantity)) delete errors.price;
    return { errors };
  }

  return {
    entry: {
      ...result.data,
      date: values.date,
      isFullTank: fuelType === FuelType.Electric ? null : values.isFullTank,
    },
  };
}

export function formFrom(entry: FuelEntry): FuelFormValues {
  const typed = { totalCost: String(entry.totalCost), quantity: String(entry.quantity) };
  return {
    ...typed,
    odometer: String(entry.odometer),
    price: computedPrice(typed) === entry.price ? null : String(entry.price),
    density: entry.density === null ? '' : String(entry.density),
    isFullTank: entry.isFullTank ?? true,
    date: entry.date,
    location: entry.location ?? '',
    paymentMethod: entry.paymentMethod ?? '',
    notes: entry.notes ?? '',
  };
}

export const emptyForm = (date: string): FuelFormValues => ({
  totalCost: '',
  quantity: '',
  odometer: '',
  price: null,
  density: '',
  isFullTank: true,
  date,
  location: '',
  paymentMethod: '',
  notes: '',
});
