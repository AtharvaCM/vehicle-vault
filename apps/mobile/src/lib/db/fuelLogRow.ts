import type { FuelLog } from '@vehicle-vault/shared';

import type { LocalRecord, ServerRecord, SyncColumns, TableShape } from './syncedTable';

/** What the user enters for one fill, in the shape the API takes. */
export type FuelEntry = {
  date: string;
  odometer: number;
  quantity: number;
  price: number;
  totalCost: number;
  isFullTank: boolean | null;
  /** Of the fuel, as the pump shows it, in kg/m³. */
  density: number | null;
  paymentMethod: string | null;
  location: string | null;
  notes: string | null;
};

export type ServerFuelLog = ServerRecord<FuelEntry>;
export type LocalFuelLog = LocalRecord<FuelEntry>;

export type FuelLogRow = SyncColumns & {
  date: string;
  odometer: number;
  quantity: number;
  price: number;
  total_cost: number;
  is_full_tank: number | null;
  density: number | null;
  payment_method: string | null;
  location: string | null;
  notes: string | null;
};

/** A fuel log as the API sends it, with "not given" always written as null. */
export function fromApi(log: FuelLog): ServerFuelLog {
  return {
    id: log.id,
    vehicleId: log.vehicleId,
    revision: log.revision ?? 0,
    date: log.date,
    odometer: log.odometer,
    quantity: log.quantity,
    price: log.price,
    totalCost: log.totalCost,
    isFullTank: log.isFullTank ?? null,
    density: log.density ?? null,
    paymentMethod: log.paymentMethod ?? null,
    location: log.location ?? null,
    notes: log.notes ?? null,
  };
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.005;
const sameText = (a: string | null, b: string | null) =>
  (a?.trim() || null) === (b?.trim() || null);

/**
 * Whether two versions say the same thing. Money is compared to the paisa, as
 * the server stores it, and an unset full tank equals the server's default.
 */
function isSameEntry(a: FuelEntry, b: FuelEntry): boolean {
  return (
    Date.parse(a.date) === Date.parse(b.date) &&
    a.odometer === b.odometer &&
    Math.abs(a.quantity - b.quantity) < 0.0005 &&
    near(a.price, b.price) &&
    near(a.totalCost, b.totalCost) &&
    (a.isFullTank ?? true) === (b.isFullTank ?? true) &&
    (a.density === null || b.density === null
      ? a.density === b.density
      : near(a.density, b.density)) &&
    sameText(a.paymentMethod, b.paymentMethod) &&
    sameText(a.location, b.location) &&
    sameText(a.notes, b.notes)
  );
}

export const fuelLogShape: TableShape<FuelEntry, FuelLogRow> = {
  table: 'fuel_logs',
  columns: [
    'date',
    'odometer',
    'quantity',
    'price',
    'total_cost',
    'is_full_tank',
    'density',
    'payment_method',
    'location',
    'notes',
  ],
  params: (entry) => [
    entry.date,
    entry.odometer,
    entry.quantity,
    entry.price,
    entry.totalCost,
    entry.isFullTank === null ? null : Number(entry.isFullTank),
    entry.density,
    entry.paymentMethod,
    entry.location,
    entry.notes,
  ],
  entryOf: (row) => ({
    date: row.date,
    odometer: row.odometer,
    quantity: row.quantity,
    price: row.price,
    totalCost: row.total_cost,
    isFullTank: row.is_full_tank === null ? null : row.is_full_tank === 1,
    density: row.density,
    paymentMethod: row.payment_method,
    location: row.location,
    notes: row.notes,
  }),
  isSame: isSameEntry,
};
