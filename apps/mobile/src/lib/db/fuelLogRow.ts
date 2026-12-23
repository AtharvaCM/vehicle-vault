import type { FuelLog } from '@vehicle-vault/shared';

/** What the user enters for one fill, in the shape the API takes. */
export type FuelEntry = {
  date: string;
  odometer: number;
  quantity: number;
  price: number;
  totalCost: number;
  isFullTank: boolean | null;
  paymentMethod: string | null;
  location: string | null;
  notes: string | null;
};

export type ServerFuelLog = FuelEntry & { id: string; vehicleId: string; revision: number };

export type LocalFuelLog = FuelEntry & {
  id: string;
  vehicleId: string;
  revision: number | null;
  /** Saved here, not yet on the server. */
  isUnsent: boolean;
  /** Why the server refused it, if it did. */
  error: string | null;
  /** The server's version, when it changed there and here. */
  serverCopy: ServerFuelLog | null;
  /** There is an earlier version, one the server has, to go back to. */
  canUndo: boolean;
};

export type FuelLogRow = {
  id: string;
  vehicle_id: string;
  date: string;
  odometer: number;
  quantity: number;
  price: number;
  total_cost: number;
  is_full_tank: number | null;
  payment_method: string | null;
  location: string | null;
  notes: string | null;
  revision: number | null;
  dirty: number;
  deleted: number;
  sent: number;
  edits: number;
  error: string | null;
  base: string | null;
  server_copy: string | null;
};

export function entryOf(row: FuelLogRow): FuelEntry {
  return {
    date: row.date,
    odometer: row.odometer,
    quantity: row.quantity,
    price: row.price,
    totalCost: row.total_cost,
    isFullTank: row.is_full_tank === null ? null : row.is_full_tank === 1,
    paymentMethod: row.payment_method,
    location: row.location,
    notes: row.notes,
  };
}

export function parseCopy(json: string | null): ServerFuelLog | null {
  return json ? (JSON.parse(json) as ServerFuelLog) : null;
}

export function toLocalFuelLog(row: FuelLogRow): LocalFuelLog {
  return {
    ...entryOf(row),
    id: row.id,
    vehicleId: row.vehicle_id,
    revision: row.revision,
    isUnsent: row.dirty === 1,
    error: row.error,
    serverCopy: parseCopy(row.server_copy),
    canUndo: row.dirty === 1 && (row.server_copy ?? row.base) !== null,
  };
}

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
export function isSameEntry(a: FuelEntry, b: FuelEntry): boolean {
  return (
    Date.parse(a.date) === Date.parse(b.date) &&
    a.odometer === b.odometer &&
    Math.abs(a.quantity - b.quantity) < 0.0005 &&
    near(a.price, b.price) &&
    near(a.totalCost, b.totalCost) &&
    (a.isFullTank ?? true) === (b.isFullTank ?? true) &&
    sameText(a.paymentMethod, b.paymentMethod) &&
    sameText(a.location, b.location) &&
    sameText(a.notes, b.notes)
  );
}
