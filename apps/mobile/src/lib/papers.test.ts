import { FuelType } from '@vehicle-vault/shared';

import { papersSummary, splitPapers, validityOf } from './papers';

const at = (day: string) => `${day}T00:00:00.000Z`;
const NOW = Date.parse('2026-12-24T09:00:00.000Z');
const paper = (kind: 'insurance' | 'puc', startDate: string | null, endDate: string | null) => ({
  kind,
  startDate: startDate && at(startDate),
  endDate: endDate && at(endDate),
});

describe('validityOf', () => {
  it.each([
    [null, 'valid', 'Does not expire'],
    ['2027-03-31', 'valid', 'Valid until 31 Mar 2027'],
    ['2027-01-23', 'soon', 'Ends 23 Jan 2027, 30 days left'],
    ['2026-12-25', 'soon', 'Ends 25 Dec 2026, 1 day left'],
    ['2026-12-24', 'soon', 'Ends today'],
    ['2026-12-23', 'expired', 'Expired 23 Dec 2026'],
  ])('%s is %s', (endDate, state, words) => {
    expect(validityOf({ endDate: endDate && at(endDate) }, NOW)).toEqual({ state, words });
  });

  it('counts days as they are in India', () => {
    const lateEvening = Date.parse('2026-12-24T19:00:00.000Z');
    expect(validityOf({ endDate: at('2026-12-24') }, lateEvening).state).toBe('expired');
  });
});

describe('splitPapers', () => {
  it('counts the latest start of each kind, then the latest end', () => {
    const old = paper('insurance', '2025-04-01', '2026-03-31');
    const now = paper('insurance', '2026-04-01', '2027-03-31');
    const undated = paper('insurance', null, '2028-01-01');
    const puc = paper('puc', null, '2027-01-01');
    const longer = paper('puc', null, null);
    expect(splitPapers([undated, old, puc, now, longer])).toEqual({
      current: [now, longer],
      earlier: [undated, old, puc],
    });
  });
});

describe('papersSummary', () => {
  const summary = (papers: Parameters<typeof papersSummary>[0], fuel = FuelType.Petrol) =>
    papersSummary(papers, fuel, NOW).words;

  it('says the most pressing thing', () => {
    const good = paper('insurance', null, '2027-10-01');
    const ending = paper('insurance', null, '2027-01-01');
    const expired = paper('puc', null, '2026-12-01');
    expect(summary([])).toBe('None yet');
    expect(summary([good])).toBe('No PUC on file');
    expect(summary([good], FuelType.Electric)).toBe('All valid');
    expect(summary([ending, expired])).toBe('PUC: expired 1 Dec 2026, and 1 more');
  });
});
