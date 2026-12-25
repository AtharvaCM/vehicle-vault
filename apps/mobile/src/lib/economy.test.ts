import { FuelType } from '@vehicle-vault/shared';

import { economyOf, economyWords } from './economy';

const fill = (
  id: string,
  odometer: number,
  quantity: number,
  isFullTank: boolean | null = true,
) => ({
  id,
  date: '2026-12-01T00:00:00.000Z',
  odometer,
  quantity,
  isFullTank,
});

describe('economyOf', () => {
  it('counts a top-up at the next full tank', () => {
    const { overall, byLog } = economyOf([
      fill('c', 10_600, 30),
      fill('b', 10_300, 10, false),
      fill('a', 10_000, 25),
    ]);
    expect(overall).toBe(15);
    expect([...byLog]).toEqual([['c', 15]]);
  });

  it('leaves out what came before the first full tank and after the last', () => {
    const { overall } = economyOf([
      fill('a', 9_000, 5, false),
      fill('b', 10_000, 25),
      fill('c', 10_400, 20),
      fill('d', 10_500, 9, false),
    ]);
    expect(overall).toBe(20);
  });

  it('falls back to the whole run without two full tanks', () => {
    const { overall, byLog } = economyOf([
      fill('a', 10_000, 10, false),
      fill('b', 10_200, 10, false),
    ]);
    expect(overall).toBe(20);
    expect(byLog.size).toBe(0);
  });

  it('takes a fill that does not say as full, and skips a repeated reading', () => {
    const { byLog } = economyOf([
      fill('a', 10_000, 10, null),
      fill('b', 10_000, 10, null),
      fill('c', 10_150, 10, null),
    ]);
    expect([...byLog]).toEqual([['c', 15]]);
  });

  it('says nothing of one fill', () => {
    expect(economyOf([fill('a', 10_000, 10)]).overall).toBeNull();
    expect(economyOf([]).overall).toBeNull();
  });
});

it('names the unit each fuel is sold in', () => {
  expect(economyWords(18.4, FuelType.Petrol)).toBe('18.4 km/L');
  expect(economyWords(22, FuelType.CNG)).toBe('22 km/kg');
  expect(economyWords(7.1, FuelType.Electric)).toBe('7.1 km/kWh');
});
