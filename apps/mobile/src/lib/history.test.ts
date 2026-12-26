import { FuelType, MaintenanceCategory } from '@vehicle-vault/shared';

import type { LocalFuelLog } from './db/fuelLogRow';
import type { LocalPaper } from './db/paperRow';
import type { LocalService } from './db/serviceRow';
import { byMonth, historyOf, searchHistory } from './history';

const synced = { vehicleId: 'v', serverCopy: null, error: null, isUnsent: false };
const fuelLogs = [
  {
    ...synced,
    id: 'fill',
    date: '2026-12-01T00:00:00.000Z',
    odometer: 12_100,
    quantity: 30,
    price: 104,
    totalCost: 3120,
    location: 'HP Baner',
    paymentMethod: 'UPI',
    notes: null,
  },
] as unknown as LocalFuelLog[];
const services = [
  {
    ...synced,
    id: 'job',
    category: MaintenanceCategory.PeriodicService,
    date: '2026-12-20T00:00:00.000Z',
    odometer: 12_400,
    totalCost: 6450,
    workshop: 'Hyundai Motor Plaza',
    notes: 'Left wiper squeaks',
    details: { isDraft: false, invoiceNumber: 'HMP/2291', items: [{ name: 'Cabin filter' }] },
  },
] as unknown as LocalService[];
const paper = (id: string, startDate: string | null) => ({
  ...synced,
  id,
  kind: 'insurance',
  provider: 'HDFC ERGO',
  number: '2314/5678/9012',
  startDate,
  endDate: '2027-03-31T00:00:00.000Z',
  notes: null,
});
const papers = [
  paper('undated', null),
  paper('policy', '2026-04-01T00:00:00.000Z'),
] as unknown as LocalPaper[];

const entries = historyOf({ fuelLogs, services, papers }, FuelType.Petrol);
const found = (typed: string, kind: Parameters<typeof searchHistory>[2] = 'all') =>
  searchHistory(entries, typed, kind).map(({ id }) => id);

it('puts everything in one order, latest first, under its month', () => {
  expect(byMonth(entries).map(({ title, data }) => [title, data.map(({ id }) => id)])).toEqual([
    ['Dec 2026', ['job', 'fill']],
    ['Apr 2026', ['policy']],
    ['No date', ['undated']],
  ]);
});

it.each([
  ['', ['job', 'fill', 'policy', 'undated']],
  ['hyundai', ['job']],
  ['CABIN filter', ['job']],
  ['wiper', ['job']],
  ['hmp2291', ['job']],
  ['23145678', ['policy', 'undated']],
  ['3120', ['fill']],
  ['3,120', ['fill']],
  ['12100', ['fill']],
  ['baner upi', ['fill']],
  ['baner hyundai', []],
  ['dec 2026', ['job', 'fill']],
])('finds %p', (typed, ids) => expect(found(typed)).toEqual(ids));

it('keeps to one kind', () => {
  expect(found('', 'paper')).toEqual(['policy', 'undated']);
  expect(found('dec', 'fuel')).toEqual(['fill']);
});

it('calls it a charge for an electric vehicle', () => {
  const [entry] = historyOf({ fuelLogs, services: [], papers: [] }, FuelType.Electric);
  expect(entry).toMatchObject({ title: 'Charge', details: '30 kWh · 12,100 km · ₹3,120' });
});
