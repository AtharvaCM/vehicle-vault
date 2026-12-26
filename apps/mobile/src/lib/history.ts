import { FuelType } from '@vehicle-vault/shared';

import type { LocalFuelLog } from './db/fuelLogRow';
import type { LocalPaper } from './db/paperRow';
import type { LocalService } from './db/serviceRow';
import { kilometres, money, quantity, shortDate } from './format';
import { PAPER_WORDS } from './papers';
import { SERVICE_NAMES } from './services';

export type HistoryKind = 'fuel' | 'service' | 'paper';

export type HistoryEntry = {
  kind: HistoryKind;
  id: string;
  title: string;
  /** Null for a paper that gives none. */
  date: string | null;
  details: string;
  /** Where, or by whom. */
  place: string | null;
  isDraft: boolean;
  /** For how it stands with the server. */
  record: LocalFuelLog | LocalService | LocalPaper;
  /** Everything a search looks in, in small letters. */
  text: string;
};

type Records = { fuelLogs: LocalFuelLog[]; services: LocalService[]; papers: LocalPaper[] };

const joined = (parts: (string | null)[]) => parts.filter(Boolean).join(' · ');

/** With numbers also as they are typed: without the commas, slashes and spaces they are shown with. */
function searchable(words: (string | number | null | undefined)[]) {
  const text = words.filter((word) => word !== null && word !== undefined).join(' ');
  const bare = words.flatMap((word) =>
    typeof word === 'string' && /\d/.test(word) ? [word.replace(/[^\p{L}\p{N}]/gu, '')] : [],
  );
  return [text, ...bare].join(' ').toLowerCase();
}

/** All that was done to and for a vehicle, latest first, with undated papers at the end. */
export function historyOf(
  { fuelLogs, services, papers }: Records,
  fuelType: FuelType,
): HistoryEntry[] {
  const fills = fuelLogs.map((log): HistoryEntry => {
    const title = fuelType === FuelType.Electric ? 'Charge' : 'Fill-up';
    const details = joined([
      quantity(log.quantity, fuelType),
      kilometres(log.odometer),
      money(log.totalCost),
    ]);
    return {
      kind: 'fuel',
      id: log.id,
      title,
      date: log.date,
      details,
      place: log.location,
      isDraft: false,
      record: log,
      text: searchable([
        title,
        'fuel',
        shortDate(log.date),
        details,
        log.odometer,
        log.totalCost,
        log.location,
        log.paymentMethod,
        log.notes,
      ]),
    };
  });

  const jobs = services.map((service): HistoryEntry => {
    const title = SERVICE_NAMES[service.category];
    const details = joined([kilometres(service.odometer), money(service.totalCost)]);
    return {
      kind: 'service',
      id: service.id,
      title,
      date: service.date,
      details,
      place: service.workshop,
      isDraft: service.details.isDraft,
      record: service,
      text: searchable([
        title,
        'service',
        shortDate(service.date),
        details,
        service.odometer,
        service.totalCost,
        service.workshop,
        service.notes,
        service.details.invoiceNumber,
        ...service.details.items.map(({ name }) => name),
      ]),
    };
  });

  const documents = papers.map((paper): HistoryEntry => {
    const { title, short } = PAPER_WORDS[paper.kind];
    const details = joined([
      paper.number,
      paper.endDate === null ? null : `until ${shortDate(paper.endDate)}`,
    ]);
    return {
      kind: 'paper',
      id: paper.id,
      title,
      date: paper.startDate,
      details,
      place: paper.provider,
      isDraft: false,
      record: paper,
      text: searchable([
        title,
        short,
        'paper',
        paper.startDate && shortDate(paper.startDate),
        details,
        paper.provider,
        paper.notes,
      ]),
    };
  });

  const time = ({ date }: HistoryEntry) => (date === null ? -Infinity : Date.parse(date));
  // Compared, never subtracted: two undated papers are both infinite.
  return [...fills, ...jobs, ...documents].sort((a, b) =>
    time(a) === time(b) ? 0 : time(a) < time(b) ? 1 : -1,
  );
}

/** The entries of a kind that have every word of what was typed, in any order. */
export function searchHistory(
  entries: readonly HistoryEntry[],
  typed: string,
  kind: HistoryKind | 'all',
) {
  const words = typed.toLowerCase().split(/\s+/).filter(Boolean);
  return entries.filter(
    (entry) =>
      (kind === 'all' || entry.kind === kind) && words.every((word) => entry.text.includes(word)),
  );
}

/** Under the month each happened in, in the order given. */
export function byMonth(entries: readonly HistoryEntry[]) {
  const months: { title: string; data: HistoryEntry[] }[] = [];
  for (const entry of entries) {
    const title = entry.date === null ? 'No date' : shortDate(entry.date).replace(/^\d+ /, '');
    const last = months.at(-1);
    if (last?.title === title) last.data.push(entry);
    else months.push({ title, data: [entry] });
  }
  return months;
}
