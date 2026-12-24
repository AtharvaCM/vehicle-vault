import {
  type FuelReceiptExtractionDraft,
  FuelReceiptExtractionDraftSchema,
} from '@vehicle-vault/shared';
import { z } from 'zod';

import { computedPrice, type FuelFormValues, parseNumber } from './fuelForm';

/** What a photo of the pump, or of its receipt, fills in. */
export type PumpReading = Partial<
  Pick<FuelFormValues, 'totalCost' | 'quantity' | 'price' | 'density' | 'date' | 'location'>
>;

const AnswerSchema = z.object({ data: FuelReceiptExtractionDraftSchema });
const YEAR_MS = 366 * 86_400_000;

/** The API's answer as form fields; null if there was no amount or quantity to be read. */
export function readingFrom(answer: unknown, today: string): PumpReading | null {
  const { totalCost, quantity, price, density, date, location } = AnswerSchema.parse(answer).data;
  if (!totalCost && !quantity) return null;

  const reading: PumpReading = {};
  if (totalCost) reading.totalCost = String(totalCost);
  if (quantity) reading.quantity = String(quantity);
  // Null is a price that follows the other two, which is what most pumps' rates do.
  const follows =
    computedPrice({ totalCost: String(totalCost), quantity: String(quantity) }) === price;
  reading.price = price && !follows ? String(price) : null;
  if (density) reading.density = String(density);
  if (location) reading.location = location.slice(0, 120);
  const day = dayOf(date, today);
  if (day) reading.date = day;
  return reading;
}

/** The day a receipt says, unless it is one that cannot be right. */
function dayOf(date: FuelReceiptExtractionDraft['date'], today: string) {
  const time = Date.parse(`${date?.slice(0, 10)}T00:00:00.000Z`);
  const age = Date.parse(today) - time;
  return age >= 0 && age < YEAR_MS ? new Date(time).toISOString() : null;
}

/** Fills the reading in, but not over what was typed while the photo was being read. */
export function withReading(
  current: FuelFormValues,
  before: FuelFormValues,
  reading: PumpReading,
): FuelFormValues {
  const untouched = Object.entries(reading).filter(
    ([field]) => current[field as keyof PumpReading] === before[field as keyof PumpReading],
  );
  return { ...current, ...Object.fromEntries(untouched) };
}

/** Whether quantity times price is not the amount, so one of them was misread. */
export function doesNotAddUp({ totalCost, quantity, price }: PumpReading): boolean {
  if (!totalCost || !quantity || !price) return false;
  const amount = parseNumber(totalCost);
  return Math.abs(parseNumber(quantity) * parseNumber(price) - amount) > Math.max(1, amount / 200);
}
