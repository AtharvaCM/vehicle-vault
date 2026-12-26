import type { FuelType } from '@vehicle-vault/shared';

import type { LocalFuelLog } from './db/fuelLogRow';
import { quantityUnit } from './format';

type Fill = Pick<LocalFuelLog, 'id' | 'date' | 'odometer' | 'quantity' | 'isFullTank'>;

const perUnit = (distance: number, quantity: number) => Math.round((distance / quantity) * 10) / 10;

/** Fills with fuel in them and a reading past the one before; any other is a typo or a repeat. */
function usable(fills: Fill[]) {
  const ordered = fills
    .filter(({ quantity, odometer }) => quantity > 0 && odometer > 0)
    .sort((a, b) => a.odometer - b.odometer || Date.parse(a.date) - Date.parse(b.date));
  const kept: Fill[] = [];
  for (const fill of ordered) {
    if (fill.odometer > (kept.at(-1)?.odometer ?? 0)) kept.push(fill);
  }
  return kept;
}

/**
 * Economy from full tank to full tank, by the API's rules (vehicles/fuel-economy.ts)
 * and the web's (fill-economy.ts): a top-up earns no figure, and its fuel counts at
 * the next full tank. A fill that does not say is taken as full. With fewer than
 * two full tanks the overall figure is over the whole run instead.
 */
export function economyOf(logs: Fill[]): { overall: number | null; byLog: Map<string, number> } {
  const fills = usable(logs);
  const byLog = new Map<string, number>();
  let firstFull: Fill | undefined;
  let lastFull: Fill | undefined;
  let measured = 0;
  let sinceFull = 0;

  for (const fill of fills) {
    sinceFull += fill.quantity;
    if (fill.isFullTank === false) continue;
    if (lastFull) {
      byLog.set(fill.id, perUnit(fill.odometer - lastFull.odometer, sinceFull));
      measured += sinceFull;
    }
    firstFull ??= fill;
    lastFull = fill;
    sinceFull = 0;
  }
  if (firstFull && lastFull && measured > 0) {
    return { overall: perUnit(lastFull.odometer - firstFull.odometer, measured), byLog };
  }

  const first = fills[0];
  const last = fills.at(-1);
  if (!first || !last || first === last) return { overall: null, byLog };
  const burned = fills.slice(1).reduce((sum, { quantity }) => sum + quantity, 0);
  return { overall: perUnit(last.odometer - first.odometer, burned), byLog };
}

/** "18.4 km/L" */
export const economyWords = (value: number, fuel: FuelType) => `${value} km/${quantityUnit(fuel)}`;
