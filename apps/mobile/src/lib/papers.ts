import { requiresPuc, type FuelType, type VehicleDocumentKind } from '@vehicle-vault/shared';

import type { PaperEntry } from './db/paperRow';
import { dayNumber, shortDate } from './format';

/** In the order someone asking to see papers wants them, as on the web app's Show papers. */
export const PAPER_KINDS = [
  'insurance',
  'puc',
  'road_tax',
  'registration',
  'warranty',
] as const satisfies readonly VehicleDocumentKind[];

/** What each kind is called, short, in full, and what its number and issuer go by. */
export const PAPER_WORDS: Record<
  VehicleDocumentKind,
  { short: string; title: string; number: string; issuer: string }
> = {
  insurance: {
    short: 'Insurance',
    title: 'Insurance policy',
    number: 'Policy number',
    issuer: 'Insurer',
  },
  puc: {
    short: 'PUC',
    title: 'PUC certificate',
    number: 'Certificate number',
    issuer: 'Tested at',
  },
  road_tax: { short: 'Road tax', title: 'Road tax', number: 'Receipt number', issuer: 'Paid to' },
  registration: {
    short: 'RC',
    title: 'Registration certificate',
    number: 'RC number',
    issuer: 'Issued by',
  },
  warranty: {
    short: 'Warranty',
    title: 'Warranty',
    number: 'Warranty number',
    issuer: 'Provider',
  },
};

/** Within this many days of its end date a paper ends soon, as on the web. */
const ENDS_SOON_DAYS = 30;

export type Validity = { state: 'valid' | 'soon' | 'expired'; words: string };

/** A paper is good through the whole of its last day. One with no end date does not expire. */
export function validityOf({ endDate }: Pick<PaperEntry, 'endDate'>, now = Date.now()): Validity {
  if (endDate === null) return { state: 'valid', words: 'Does not expire' };
  const days = dayNumber(Date.parse(endDate)) - dayNumber(now);
  if (days < 0) return { state: 'expired', words: `Expired ${shortDate(endDate)}` };
  if (days === 0) return { state: 'soon', words: 'Ends today' };
  if (days <= ENDS_SOON_DAYS) {
    const left = days === 1 ? '1 day left' : `${days} days left`;
    return { state: 'soon', words: `Ends ${shortDate(endDate)}, ${left}` };
  }
  return { state: 'valid', words: `Valid until ${shortDate(endDate)}` };
}

type Dated = Pick<PaperEntry, 'kind' | 'startDate' | 'endDate'>;

const startRank = (paper: Dated) => (paper.startDate ? Date.parse(paper.startDate) : -Infinity);
const endRank = (paper: Dated) => (paper.endDate ? Date.parse(paper.endDate) : Infinity);

function isNewer(a: Dated, b: Dated) {
  // Compared, never subtracted: two undated papers are both infinite.
  return startRank(a) !== startRank(b) ? startRank(a) > startRank(b) : endRank(a) > endRank(b);
}

/**
 * The paper of each kind that counts now, and the ones it replaced. The API's
 * rule (document-recency.ts), so this agrees with its reminders: a later start
 * wins, then a later end; no start loses to any, no end beats any.
 */
export function splitPapers<Paper extends Dated>(papers: readonly Paper[]) {
  const current = PAPER_KINDS.flatMap((kind) => {
    const [first, ...rest] = papers.filter((paper) => paper.kind === kind);
    return first ? [rest.reduce((best, next) => (isNewer(next, best) ? next : best), first)] : [];
  });
  return { current, earlier: papers.filter((paper) => !current.includes(paper)) };
}

/** One line on a vehicle's papers: the most pressing one, or that all is well. */
export function papersSummary(papers: readonly Dated[], fuelType: FuelType, now = Date.now()) {
  const { current } = splitPapers(papers);
  if (current.length === 0) return { words: 'None yet', tone: 'fg3' } as const;

  const judged = current.map((paper) => ({ paper, ...validityOf(paper, now) }));
  const pressing = [
    ...judged.filter(({ state }) => state === 'expired'),
    ...judged.filter(({ state }) => state === 'soon'),
  ];
  const [first] = pressing;
  if (first) {
    const { short } = PAPER_WORDS[first.paper.kind];
    const others = pressing.length > 1 ? `, and ${pressing.length - 1} more` : '';
    return {
      words: `${short}: ${first.words.charAt(0).toLowerCase()}${first.words.slice(1)}${others}`,
      tone: first.state === 'expired' ? 'late' : 'soon',
    } as const;
  }

  const missing = (['insurance', 'puc'] as const).filter(
    (kind) =>
      (kind !== 'puc' || requiresPuc(fuelType)) && !current.some((paper) => paper.kind === kind),
  );
  if (missing.length) {
    return {
      words: `No ${missing.map((kind) => PAPER_WORDS[kind].short).join(' or ')} on file`,
      tone: 'fg3',
    } as const;
  }
  return { words: 'All valid', tone: 'fg3' } as const;
}
