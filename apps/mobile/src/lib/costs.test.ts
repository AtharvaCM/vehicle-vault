import { costs, costsSummary, type Spending } from './costs';
import { NO_DETAILS } from './db/serviceRow';

const now = new Date('2026-12-16T00:00:00.000Z');
const day = (iso: string) => `${iso}T00:00:00.000Z`;
const nothing: Spending = { fuelLogs: [], services: [], papers: [] };
const policy = (startDate: string | null, endDate: string | null, premiumAmount = 3650) => ({
  kind: 'insurance' as const,
  startDate: startDate && day(startDate),
  endDate: endDate && day(endDate),
  details: { premiumAmount },
});

describe('costs', () => {
  it('adds up this month and the eleven before it', () => {
    const { months, fuel } = costs(
      {
        ...nothing,
        fuelLogs: [
          { date: day('2026-12-01'), totalCost: 1000 },
          { date: day('2026-01-01'), totalCost: 500 },
          { date: day('2025-12-31'), totalCost: 9999 },
        ],
      },
      now,
    );
    expect(months).toHaveLength(12);
    expect(months[0]).toMatchObject({ name: 'Dec 2026', total: 1000 });
    expect(months[11]).toMatchObject({ name: 'Jan 2026', total: 500 });
    expect(fuel).toBe(1500);
  });

  it('leaves out a draft service', () => {
    const service = { date: day('2026-11-02'), totalCost: 800, details: NO_DETAILS };
    const { services } = costs(
      {
        ...nothing,
        services: [service, { ...service, details: { ...NO_DETAILS, isDraft: true } }],
      },
      now,
    );
    expect(services).toBe(800);
  });

  it('spreads a premium over its days, up to today', () => {
    // ₹10 a day, from 1 November.
    const { months, insurance } = costs(
      { ...nothing, papers: [policy('2026-11-01', '2027-11-01')] },
      now,
    );
    expect(months[0]!.insurance).toBeCloseTo(150);
    expect(months[1]!.insurance).toBeCloseTo(300);
    expect(insurance).toBeCloseTo(450);
  });

  it('does not count a premium with no term, or another kind of paper', () => {
    const { total } = costs(
      {
        ...nothing,
        papers: [
          policy(null, '2027-01-01'),
          { ...policy('2026-01-01', '2027-01-01'), kind: 'puc' as const },
        ],
      },
      now,
    );
    expect(total).toBe(0);
  });

  it('says so in a line', () => {
    expect(costsSummary(costs(nothing, now))).toBe('Nothing in the last 12 months');
    const fuelLogs = [{ date: day('2026-12-01'), totalCost: 12_345.4 }];
    expect(costsSummary(costs({ ...nothing, fuelLogs }, now))).toBe(
      '₹12,345 in the last 12 months',
    );
  });
});
