import type { LocalVehicle } from './db/localStore';
import type { LocalPaper } from './db/paperRow';
import type { LocalReminder, ReminderEntry } from './db/reminderRow';
import { dayNumber, kilometres, shortDate, vehicleName } from './format';
import { PAPER_WORDS, splitPapers, validityOf } from './papers';

export type DueGroup = 'late' | 'week' | 'month' | 'later';
export type Due = { group: DueGroup; tone: 'late' | 'soon' | 'fg2'; words: string };

/** In the order the Upcoming screen shows them, with the web app's names. */
export const DUE_GROUPS: { group: DueGroup; title: string }[] = [
  { group: 'late', title: 'Late' },
  { group: 'week', title: 'This week' },
  { group: 'month', title: 'This month' },
  { group: 'later', title: 'Later' },
];

const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
/** One due only at a reading comes up once it is this close. */
const ODOMETER_NEAR_KM = 1000;
/** A paper that ran out longer ago than this is no longer something to do. */
const PAPER_LATE_DAYS = 90;

const TONES = { late: 'late', week: 'soon', month: 'fg2', later: 'fg2' } as const;

export const daysUntil = (iso: string, now: number) => dayNumber(Date.parse(iso)) - dayNumber(now);

const byDays = (days: number): DueGroup =>
  days < 0 ? 'late' : days <= WEEK_DAYS ? 'week' : days <= MONTH_DAYS ? 'month' : 'later';

const counted = (days: number) => (days === 1 ? '1 day' : `${days} days`);

/**
 * How a reminder stands, by the API's rules (reminder-status.ts, due-items.ts),
 * so that this and the web app put it in the same place. Late by either its
 * date or its reading is late; otherwise its date decides, if it has one.
 */
export function dueOf(
  { dueDate, dueOdometer }: Pick<ReminderEntry, 'dueDate' | 'dueOdometer'>,
  odometer: number,
  now = Date.now(),
): Due {
  const days = dueDate === null ? null : daysUntil(dueDate, now);
  const left = dueOdometer === null ? null : dueOdometer - odometer;
  const isLateByDate = days !== null && days < 0;
  const isLateByReading = left !== null && left < 0;

  let group: DueGroup;
  if (isLateByDate || isLateByReading) group = 'late';
  else if (left === 0) group = 'week';
  else if (days !== null) group = byDays(days);
  else group = left !== null && left <= ODOMETER_NEAR_KM ? 'month' : 'later';

  const reading = dueOdometer === null ? '' : kilometres(dueOdometer);
  let words: string;
  if (left !== null && (days === null || (left <= 0 && !isLateByDate))) {
    words =
      left < 0
        ? `Overdue by ${kilometres(-left)}, was due at ${reading}`
        : left === 0
          ? `Due now, at ${reading}`
          : `Due at ${reading}, ${kilometres(left)} to go`;
  } else if (days !== null) {
    const date = shortDate(dueDate!);
    words = isLateByDate
      ? `Overdue by ${counted(-days)}, was due ${date}`
      : `${days === 0 ? 'Due today' : `Due in ${counted(days)}, ${date}`}${
          reading ? `, or at ${reading}` : ''
        }`;
  } else {
    words = 'No due date';
  }
  return { group, tone: TONES[group], words };
}

/** Something with a date or a reading to act by: a reminder, or a paper that ends. */
export type UpcomingItem = {
  kind: 'reminder' | 'paper';
  id: string;
  title: string;
  vehicle: string;
  due: Due;
  dueDate: string | null;
  record: LocalReminder | LocalPaper;
};

const RANK: Record<DueGroup, number> = { late: 0, week: 1, month: 2, later: 3 };

/** Everything to come across the vehicles, most pressing first. */
export function upcoming(
  vehicles: readonly LocalVehicle[],
  reminders: readonly LocalReminder[],
  papers: readonly LocalPaper[],
  now = Date.now(),
): UpcomingItem[] {
  const items = vehicles.flatMap((vehicle) => {
    const mine = { vehicle: vehicleName(vehicle) };
    const { current } = splitPapers(papers.filter(({ vehicleId }) => vehicleId === vehicle.id));
    const ending = current.filter(
      ({ endDate }) => endDate !== null && daysUntil(endDate, now) >= -PAPER_LATE_DAYS,
    );
    // A renewal is shown as the paper it follows, once.
    const shown = new Set(ending.map(({ id }) => id));
    return [
      ...ending.map((paper): UpcomingItem => {
        const group = byDays(daysUntil(paper.endDate!, now));
        return {
          ...mine,
          kind: 'paper',
          id: paper.id,
          title: PAPER_WORDS[paper.kind].title,
          due: { group, tone: TONES[group], words: validityOf(paper, now).words },
          dueDate: paper.endDate,
          record: paper,
        };
      }),
      ...reminders
        .filter(
          (reminder) =>
            reminder.vehicleId === vehicle.id &&
            reminder.completedAt === null &&
            !(reminder.followsPaperId && shown.has(reminder.followsPaperId)),
        )
        .map(
          (reminder): UpcomingItem => ({
            ...mine,
            kind: 'reminder',
            id: reminder.id,
            title: reminder.title,
            due: dueOf(reminder, vehicle.latestOdometer, now),
            dueDate: reminder.dueDate,
            record: reminder,
          }),
        ),
    ];
  });
  const day = ({ dueDate }: UpcomingItem) => (dueDate === null ? Infinity : Date.parse(dueDate));
  return items.sort(
    (a, b) =>
      RANK[a.due.group] - RANK[b.due.group] ||
      (day(a) === day(b) ? a.title.localeCompare(b.title) : day(a) < day(b) ? -1 : 1),
  );
}

/** One line on a vehicle's reminders: the most pressing one, and how many more there are. */
export function remindersSummary(
  reminders: readonly LocalReminder[],
  odometer: number,
  now = Date.now(),
): { words: string; tone: Due['tone'] | 'fg3' } {
  const open = openReminders(reminders, odometer, now);
  const [first] = open;
  if (!first) return { words: 'None to come', tone: 'fg3' };
  const { words, tone } = first.due;
  const others = open.length > 1 ? `, and ${open.length - 1} more` : '';
  return {
    words: `${first.reminder.title}: ${words.charAt(0).toLowerCase()}${words.slice(1)}${others}`,
    tone,
  };
}

/** Those not done yet, most pressing first. */
export function openReminders(
  reminders: readonly LocalReminder[],
  odometer: number,
  now = Date.now(),
) {
  const day = ({ dueDate }: LocalReminder) => (dueDate === null ? Infinity : Date.parse(dueDate));
  return reminders
    .filter(({ completedAt }) => completedAt === null)
    .map((reminder) => ({ reminder, due: dueOf(reminder, odometer, now) }))
    .sort(
      (a, b) =>
        RANK[a.due.group] - RANK[b.due.group] ||
        (day(a.reminder) === day(b.reminder) ? 0 : day(a.reminder) < day(b.reminder) ? -1 : 1),
    );
}
