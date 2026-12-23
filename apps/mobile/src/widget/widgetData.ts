import type { FuelType } from '@vehicle-vault/shared';
import Storage from 'expo-sqlite/kv-store';
import { requestWidgetUpdate } from 'react-native-android-widget';

import { canAddFuel } from '../lib/access';
import type { LocalStore } from '../lib/db/localStore';
import { shortDate, vehicleName } from '../lib/format';
import { renderFuelWidget, WIDGET_NAME } from './FuelWidget';

export type WidgetVehicle = {
  id: string;
  name: string;
  registration: string;
  fuelType: FuelType;
  lastFill: string | null;
};

const VEHICLES = 'widget.vehicles';
const CHOICES = 'widget.choices';

/**
 * A copy of just what the widget draws. It is drawn from the background, where
 * opening the account's session and database for a few words would be slow.
 * Null when nobody is signed in.
 */
export async function widgetVehicles(): Promise<WidgetVehicle[] | null> {
  const stored = await Storage.getItem(VEHICLES);
  return stored ? (JSON.parse(stored) as WidgetVehicle[]) : null;
}

async function choices(): Promise<Record<string, string>> {
  return JSON.parse((await Storage.getItem(CHOICES)) ?? '{}') as Record<string, string>;
}

export async function chooseVehicle(widgetId: number, vehicleId: string) {
  await Storage.setItem(CHOICES, JSON.stringify({ ...(await choices()), [widgetId]: vehicleId }));
}

export async function forgetWidget(widgetId: number) {
  const { [widgetId]: _gone, ...rest } = await choices();
  await Storage.setItem(CHOICES, JSON.stringify(rest));
}

export type WidgetContent =
  | { state: 'signed-out' }
  | { state: 'no-vehicle' }
  | { state: 'vehicle'; vehicle: WidgetVehicle };

/** With only one vehicle there is nothing to choose, so any widget is for that one. */
export async function widgetContent(widgetId: number): Promise<WidgetContent> {
  const vehicles = await widgetVehicles();
  if (!vehicles) return { state: 'signed-out' };
  const chosen = (await choices())[widgetId];
  const vehicle =
    vehicles.find(({ id }) => id === chosen) ??
    (chosen === undefined && vehicles.length === 1 ? vehicles[0] : undefined);
  return vehicle ? { state: 'vehicle', vehicle } : { state: 'no-vehicle' };
}

const redraw = () =>
  requestWidgetUpdate({
    widgetName: WIDGET_NAME,
    renderWidget: async (info) => renderFuelWidget(await widgetContent(info.widgetId), info),
  });

export async function updateWidgets(store: LocalStore) {
  const vehicles: WidgetVehicle[] = (await store.listVehicles())
    .filter(canAddFuel)
    .map((vehicle) => ({
      id: vehicle.id,
      name: vehicleName(vehicle),
      registration: vehicle.registrationNumber,
      fuelType: vehicle.fuelType,
      lastFill: vehicle.lastFill && shortDate(vehicle.lastFill.date),
    }));
  const next = JSON.stringify(vehicles);
  if (next === (await Storage.getItem(VEHICLES))) return;
  await Storage.setItem(VEHICLES, next);
  await redraw();
}

/** Which vehicle each widget is for is kept, for when the same person signs in again. */
export async function clearWidgets() {
  await Storage.removeItem(VEHICLES);
  await redraw();
}
