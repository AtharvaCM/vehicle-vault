import type { LocalFuelLog } from './db/fuelLogRow';
import type { LocalPaper } from './db/paperRow';
import type { LocalService } from './db/serviceRow';
import { money, monthOf } from './format';

export type Spending = {
  fuelLogs: Pick<LocalFuelLog, 'date' | 'totalCost'>[];
  services: Pick<LocalService, 'date' | 'totalCost' | 'details'>[];
  papers: Pick<LocalPaper, 'kind' | 'startDate' | 'endDate' | 'details'>[];
};

type Split = { fuel: number; services: number; insurance: number; total: number };
export type Costs = Split & {
  /** This month and the eleven before it, latest first. */
  months: (Split & { name: string })[];
};

const MONTHS_SHOWN = 12;

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

/**
 * What was spent, month by month, by the API's rules (analytics.service.ts): a
 * draft service does not count, and a premium is spread over the days it covers,
 * up to today. Accessories, claims and loans are not on the phone.
 */
export function costs({ fuelLogs, services, papers }: Spending, now: Date): Costs {
  const months = Array.from({ length: MONTHS_SHOWN }, (_, back) => {
    const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1);
    const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back + 1, 1);
    const isIn = ({ date }: { date: string }) =>
      Date.parse(date) >= start && Date.parse(date) < end;

    const fuel = sum(fuelLogs.filter(isIn).map(({ totalCost }) => totalCost));
    const serviced = sum(
      services
        .filter((service) => isIn(service) && !service.details.isDraft)
        .map(({ totalCost }) => totalCost),
    );
    const insurance = sum(
      papers.map((paper) => premiumWithin(paper, start, Math.min(end, now.getTime()))),
    );
    return {
      name: monthOf(start),
      fuel,
      services: serviced,
      insurance,
      total: fuel + serviced + insurance,
    };
  });
  const over = (part: keyof Split) => sum(months.map((month) => month[part]));
  return {
    months,
    fuel: over('fuel'),
    services: over('services'),
    insurance: over('insurance'),
    total: over('total'),
  };
}

function premiumWithin(paper: Spending['papers'][number], from: number, to: number) {
  const premium = paper.details.premiumAmount;
  if (paper.kind !== 'insurance' || !premium || !paper.startDate || !paper.endDate) return 0;
  const start = Date.parse(paper.startDate);
  const end = Date.parse(paper.endDate);
  if (end <= start) return start >= from && start < to ? premium : 0;
  return (premium * Math.max(0, Math.min(end, to) - Math.max(start, from))) / (end - start);
}

/** Whole rupees: a premium spread by the day has no exact paise. */
export const rupees = (value: number) => money(Math.round(value));

export const costsSummary = ({ total }: Costs) =>
  total > 0 ? `${rupees(total)} in the last 12 months` : 'Nothing in the last 12 months';
