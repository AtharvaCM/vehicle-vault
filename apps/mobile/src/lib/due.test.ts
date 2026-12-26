import { FuelType, ReminderType, VehicleRole, VehicleType } from '@vehicle-vault/shared';

import { alertsFor } from './alerts';
import type { LocalVehicle } from './db/localStore';
import type { LocalPaper } from './db/paperRow';
import type { LocalReminder } from './db/reminderRow';
import { dueOf, remindersSummary, upcoming } from './due';

const NOW = Date.parse('2026-12-24T06:00:00.000Z');
const day = (iso: string) => `${iso}T00:00:00.000Z`;
const synced = {
  vehicleId: 'v',
  revision: 1,
  isUnsent: false,
  error: null,
  serverCopy: null,
  canUndo: false,
};
const reminder = (id: string, change: Partial<LocalReminder> = {}): LocalReminder => ({
  ...synced,
  id,
  title: id,
  type: ReminderType.Service,
  dueDate: null,
  dueOdometer: null,
  notes: null,
  repeatEveryMonths: null,
  repeatEveryKm: null,
  completedAt: null,
  followsPaperId: null,
  ...change,
});
const paper = (
  id: string,
  endDate: string | null,
  startDate: string | null = null,
): LocalPaper => ({
  ...synced,
  id,
  kind: 'insurance',
  provider: null,
  number: null,
  startDate,
  endDate,
  notes: null,
  details: {},
});
const vehicle: LocalVehicle = {
  id: 'v',
  registrationNumber: 'MH12AB1234',
  make: 'Hyundai',
  model: 'Creta',
  year: 2022,
  vehicleType: VehicleType.Car,
  fuelType: FuelType.Petrol,
  odometer: 12_000,
  createdAt: day('2026-01-01'),
  updatedAt: day('2026-01-01'),
  role: VehicleRole.Owner,
  accessLost: false,
  isOdometerUnsent: false,
  latestOdometer: 12_000,
  lastFill: null,
  unsentCount: 0,
};

describe('dueOf', () => {
  it.each([
    [day('2026-12-21'), null, 'late', 'Overdue by 3 days, was due 21 Dec 2026'],
    [day('2026-12-24'), null, 'week', 'Due today'],
    [day('2026-12-31'), null, 'week', 'Due in 7 days, 31 Dec 2026'],
    [day('2027-01-01'), null, 'month', 'Due in 8 days, 1 Jan 2027'],
    [day('2027-01-24'), null, 'later', 'Due in 31 days, 24 Jan 2027'],
    [null, 11_900, 'late', 'Overdue by 100 km, was due at 11,900 km'],
    [null, 12_000, 'week', 'Due now, at 12,000 km'],
    [null, 13_000, 'month', 'Due at 13,000 km, 1,000 km to go'],
    [null, 13_001, 'later', 'Due at 13,001 km, 1,001 km to go'],
    [day('2026-12-25'), 15_000, 'week', 'Due in 1 day, 25 Dec 2026, or at 15,000 km'],
    [day('2027-06-01'), 11_900, 'late', 'Overdue by 100 km, was due at 11,900 km'],
  ])('puts %s and %s in %s', (dueDate, dueOdometer, group, words) => {
    expect(dueOf({ dueDate, dueOdometer }, 12_000, NOW)).toMatchObject({ group, words });
  });
});

describe('upcoming', () => {
  it('puts reminders and papers together, a followed renewal once, most pressing first', () => {
    const items = upcoming(
      [vehicle],
      [
        reminder('someday', { dueOdometer: 90_000 }),
        reminder('oil', { dueDate: day('2026-12-28') }),
        reminder('renewal', { dueDate: day('2026-12-26'), followsPaperId: 'now' }),
        reminder('done', { dueDate: day('2026-12-01'), completedAt: day('2026-12-02') }),
        reminder('late', { dueDate: day('2026-12-01') }),
      ],
      [paper('now', day('2026-12-26'), day('2025-12-27')), paper('old', day('2025-12-26'))],
      NOW,
    );
    expect(items.map(({ id }) => id)).toEqual(['late', 'now', 'oil', 'someday']);
    expect(items[1]).toMatchObject({ kind: 'paper', title: 'Insurance policy' });
  });

  it('drops a paper with no end, and one that ran out long ago', () => {
    expect(upcoming([vehicle], [], [paper('a', null)], NOW)).toEqual([]);
    expect(upcoming([vehicle], [], [paper('a', day('2026-09-01'))], NOW)).toEqual([]);
  });

  it('sums up a vehicle in a line', () => {
    expect(remindersSummary([], 12_000, NOW).words).toBe('None to come');
    const two = [
      reminder('Oil', { dueDate: day('2026-12-24') }),
      reminder('Tyres', { dueOdometer: 99_999 }),
    ];
    expect(remindersSummary(two, 12_000, NOW)).toEqual({
      words: 'Oil: due today, and 1 more',
      tone: 'soon',
    });
  });
});

describe('alertsFor', () => {
  const alerts = (change: Partial<LocalReminder>) =>
    alertsFor(upcoming([vehicle], [reminder('Oil', change)], [], NOW), NOW);

  it('speaks a week ahead and on the day, at nine in the morning', () => {
    const found = alerts({ dueDate: day('2027-01-15') });
    expect(found.map(({ at }) => new Date(at))).toEqual([
      new Date(2027, 0, 8, 9),
      new Date(2027, 0, 15, 9),
    ]);
    expect(found[0]).toMatchObject({
      title: 'Oil',
      body: 'Hyundai Creta. Due in 7 days, 15 Jan 2027',
      url: 'vehiclevault://reminder/Oil',
    });
    expect(found[1]!.body).toBe('Hyundai Creta. Due today');
  });

  it('says nothing of what has passed, or is due only at a reading', () => {
    expect(alerts({ dueDate: day('2026-12-28') })).toHaveLength(1);
    expect(alerts({ dueDate: day('2026-12-01') })).toEqual([]);
    expect(alerts({ dueOdometer: 12_100 })).toEqual([]);
  });
});
