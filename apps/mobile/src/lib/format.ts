import { FuelType, parseRegistration } from '@vehicle-vault/shared';

export const EMPTY = '—';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

const grouped = (value: number, digits: number) =>
  value.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: digits });

/** "₹2,090", or "₹104.50" when there are paise. */
export function money(value: number) {
  const hasPaise = Math.round(value * 100) % 100 !== 0;
  return `₹${value.toLocaleString('en-IN', {
    minimumFractionDigits: hasPaise ? 2 : 0,
    maximumFractionDigits: 2,
  })}`;
}

export const kilometres = (value: number) => `${grouped(value, 0)} km`;

export const quantityUnit = (fuel: FuelType) =>
  fuel === FuelType.Electric ? 'kWh' : fuel === FuelType.CNG ? 'kg' : 'L';

export const quantity = (value: number, fuel: FuelType) =>
  `${grouped(value, 2)} ${quantityUnit(fuel)}`;

/** Counts days in India, so that two instants can be compared by their calendar day. */
export const dayNumber = (time: number) => Math.floor((time + IST_OFFSET_MS) / 86_400_000);

/** "23 Sep 2026", as the day in India whatever the phone's time zone, like the web app. */
export function shortDate(iso: string) {
  const date = new Date(Date.parse(iso) + IST_OFFSET_MS);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** "Dec 2026", from the UTC start of the month. */
export function monthOf(time: number) {
  const date = new Date(time);
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** The calendar day of `date` on this phone, as the API stores a fill's date: its UTC midnight. */
export function dayAsUtc(date: Date) {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate())).toISOString();
}

/** A stored fill date as local midnight of the same calendar day, which the date picker works in. */
export function dayAsLocal(iso: string) {
  const date = new Date(Date.parse(iso) + IST_OFFSET_MS);
  return new Date(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function ago(iso: string, now = Date.now()) {
  const minutes = Math.floor((now - Date.parse(iso)) / 60_000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return shortDate(iso);
}

export const plate = (registration: string) => parseRegistration(registration).groups.join(' ');

export function vehicleName(vehicle: { nickname?: string; make: string; model: string }) {
  return vehicle.nickname?.trim() || `${vehicle.make} ${vehicle.model}`;
}
