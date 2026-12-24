import { Injectable } from '@nestjs/common';
import { SchemaType } from '@google/generative-ai';
import type { FuelReceiptExtractionDraft } from '@vehicle-vault/shared';

import type { ExtractionContext, ExtractionFile, ExtractionSpec } from '../../extraction/types';

type RawFuelReceipt = {
  confidence?: number;
  date?: string;
  quantity?: number;
  price?: number;
  totalCost?: number;
  density?: number;
  location?: string;
};

const PROMPT = `This photo shows a fill-up in India: either the display of a fuel dispenser or a printed receipt. Read the numbers of that one sale.

On a dispenser display:
- The sale or amount in rupees is totalCost. The volume in litres (kg for CNG, kWh for charging) is quantity. The rate, or unit price, is price. The density in kg/m³ is density.
- The rows may have no labels. The amount is usually the first and largest number, the volume the second, and the rate the third, about 70 to 130 rupees for a litre.
- The digits are often seven-segment. Look closely at 0, 6 and 8, at 1 and 7, and at small or faint decimal points. Volume, rate and amount have two or three decimals.
- Quantity times price equals totalCost. Use that to place a decimal point you cannot see, never to replace digits you can.
- Ignore pump and nozzle numbers, running totals and preset amounts. If the photo shows several displays, read the one in focus.

On a receipt, also read the date of the sale and the name of the station.

Leave out every field you cannot read, and every field that is not in the photo. Never guess. If the photo shows no fill-up, return only a confidence of 0.`;

/** Reads a fill-up from a photo of the pump's display or of its receipt. */
@Injectable()
export class FuelReceiptExtractionSpec implements ExtractionSpec<FuelReceiptExtractionDraft> {
  readonly kind = 'fuel_receipt' as const;

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  readonly responseSchema: any = {
    description: 'One fill-up, from a fuel dispenser display or a receipt',
    type: SchemaType.OBJECT,
    properties: {
      confidence: {
        type: SchemaType.NUMBER,
        description: 'Confidence score between 0 and 1',
      },
      date: {
        type: SchemaType.STRING,
        description: 'Date of the sale as YYYY-MM-DD, only if it is printed',
      },
      quantity: {
        type: SchemaType.NUMBER,
        description: 'Quantity filled: litres, or kg for CNG',
      },
      price: {
        type: SchemaType.NUMBER,
        description: 'Rate: rupees for one litre or kg',
      },
      totalCost: {
        type: SchemaType.NUMBER,
        description: 'Amount of the sale in rupees',
      },
      density: {
        type: SchemaType.NUMBER,
        description: 'Density of the fuel in kg/m³, about 700 to 900',
      },
      location: {
        type: SchemaType.STRING,
        description: 'Name of the station, only if it is written',
      },
    },
    // Not the amount either: a field that must be there is one the model makes up.
    required: ['confidence'],
  };

  buildPrompt(_files: ExtractionFile[], _context?: ExtractionContext): string {
    return PROMPT;
  }

  normalize(raw: unknown): FuelReceiptExtractionDraft {
    const r = (raw ?? {}) as RawFuelReceipt;
    return {
      date: normalizeString(r.date),
      ...withMissingOne({
        quantity: normalizePositiveNumber(r.quantity),
        price: normalizePositiveNumber(r.price),
        totalCost: normalizePositiveNumber(r.totalCost),
      }),
      density: normalizeDensity(r.density),
      location: normalizeString(r.location),
    };
  }
}

type Sale = Pick<FuelReceiptExtractionDraft, 'quantity' | 'price' | 'totalCost'>;

/** Any two of the three give the third, which glare on the display may have hidden. */
function withMissingOne({ quantity, price, totalCost }: Sale): Sale {
  return {
    quantity: quantity ?? (totalCost && price ? round(totalCost / price, 2) : undefined),
    price: price ?? (totalCost && quantity ? round(totalCost / quantity, 2) : undefined),
    totalCost: totalCost ?? (quantity && price ? round(quantity * price, 2) : undefined),
  };
}

const round = (value: number, places: number) => Number(value.toFixed(places));

/** In kg/m³, also when the pump shows it in g/cc; nothing if no road fuel is that dense. */
function normalizeDensity(value: number | undefined): number | undefined {
  const given = normalizePositiveNumber(value);
  if (given === undefined) return undefined;
  const density = round(given < 2 ? given * 1000 : given, 2);
  return density >= 500 && density <= 1000 ? density : undefined;
}

function normalizeString(value: string | undefined): string | undefined {
  const trimmed = typeof value === 'string' ? value.trim() : '';
  return trimmed ? trimmed : undefined;
}

/** Zero too is nothing read: a pump shows it before a sale, not after one. */
function normalizePositiveNumber(value: number | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : undefined;
}
