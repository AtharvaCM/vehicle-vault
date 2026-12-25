import { MaintenanceCategory, ReminderType, VehicleType } from '@vehicle-vault/shared';

import type { ReminderEntry } from './db/reminderRow';
import type { LocalService, ServiceEntry, ServiceItem } from './db/serviceRow';
import { kilometres, money, shortDate } from './format';

/** As the web app calls them (enum-label.ts). */
export const SERVICE_NAMES: Record<MaintenanceCategory, string> = {
  [MaintenanceCategory.PeriodicService]: 'Periodic service',
  [MaintenanceCategory.EngineOil]: 'Engine oil',
  [MaintenanceCategory.OilFilter]: 'Oil filter',
  [MaintenanceCategory.AirFilter]: 'Air filter',
  [MaintenanceCategory.BrakePads]: 'Brake pads',
  [MaintenanceCategory.TyreRotation]: 'Tyre rotation',
  [MaintenanceCategory.WheelAlignment]: 'Wheel alignment',
  [MaintenanceCategory.Battery]: 'Battery',
  [MaintenanceCategory.Coolant]: 'Coolant',
  [MaintenanceCategory.Clutch]: 'Clutch',
  [MaintenanceCategory.ChainService]: 'Chain service',
  [MaintenanceCategory.TimingBelt]: 'Timing belt',
  [MaintenanceCategory.TyreReplacement]: 'Tyre replacement',
  [MaintenanceCategory.Puncture]: 'Puncture',
  [MaintenanceCategory.Insurance]: 'Insurance',
  [MaintenanceCategory.Puc]: 'PUC',
  [MaintenanceCategory.BodyTrim]: 'Body trim',
  [MaintenanceCategory.Lighting]: 'Lighting',
  [MaintenanceCategory.ElectricalRepair]: 'Electrical repair',
  [MaintenanceCategory.Fasteners]: 'Fasteners',
  [MaintenanceCategory.Detailing]: 'Detailing',
  [MaintenanceCategory.BrakeService]: 'Brake service',
  [MaintenanceCategory.SparkPlug]: 'Spark plug',
  [MaintenanceCategory.CvtBelt]: 'CVT belt',
  [MaintenanceCategory.Other]: 'Other',
};

const COMMON = [
  MaintenanceCategory.EngineOil,
  MaintenanceCategory.PeriodicService,
  MaintenanceCategory.BrakePads,
  MaintenanceCategory.TyreReplacement,
  MaintenanceCategory.Battery,
];

/** The usual kinds of work, with the chosen one among them, or every kind there is. */
export function serviceOptions(type: VehicleType, chosen: MaintenanceCategory, showAll: boolean) {
  const usual =
    type === VehicleType.Motorcycle ? [...COMMON, MaintenanceCategory.ChainService] : COMMON;
  const values = showAll ? Object.values(MaintenanceCategory) : [...new Set([...usual, chosen])];
  return values.map((value) => ({ value, label: SERVICE_NAMES[value] }));
}

/**
 * The kind of work a reminder asks for, by the web app's rule (service-work.ts):
 * from the title the API gives one that a service left behind, else from its
 * type. Null for one that no workshop answers, like a renewal.
 */
export function serviceAskedFor({ type, title }: Pick<ReminderEntry, 'type' | 'title'>) {
  const named = Object.values(MaintenanceCategory).find(
    (category) =>
      category !== MaintenanceCategory.Other &&
      title.toLowerCase() === `${category.replace(/_/g, ' ')} due`,
  );
  if (named) return named;
  if (type === ReminderType.TyreRotation) return MaintenanceCategory.TyreRotation;
  if (type === ReminderType.Battery) return MaintenanceCategory.Battery;
  return type === ReminderType.Service ? MaintenanceCategory.PeriodicService : null;
}

/** "1 Dec 2026 · 12,100 km · ₹2,500" */
export const serviceLine = ({ date, odometer, totalCost }: ServiceEntry) =>
  [shortDate(date), kilometres(odometer), money(totalCost)].join(' · ');

/** The vehicle page's line about its history, latest first as the store lists it. */
export function servicesSummary(services: LocalService[]) {
  const last = services.find(({ details }) => !details.isDraft);
  const words = last
    ? `Last: ${SERVICE_NAMES[last.category]}, ${shortDate(last.date)}`
    : 'No services yet';
  return { words, tone: 'fg2' } as const;
}

/** "31 Dec 2027 or 22,100 km, whichever comes first", or null when nothing was said. */
export function nextDueWords({
  nextDueDate,
  nextDueOdometer,
}: Pick<ServiceEntry, 'nextDueDate' | 'nextDueOdometer'>) {
  const day = nextDueDate === null ? null : shortDate(nextDueDate);
  const reading = nextDueOdometer === null ? null : kilometres(nextDueOdometer);
  return day && reading ? `${day} or ${reading}, whichever comes first` : (day ?? reading);
}

/** "Engine oil, 3.5 L" */
export const itemWords = ({ name, quantity, unit }: ServiceItem) =>
  quantity === null ? name : `${name}, ${[quantity, unit].filter(Boolean).join(' ')}`;
