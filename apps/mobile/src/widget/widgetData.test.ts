import { FuelType } from '@vehicle-vault/shared';
import Storage from 'expo-sqlite/kv-store';

import { chooseVehicle, forgetWidget, widgetContent, type WidgetVehicle } from './widgetData';

jest.mock('expo-sqlite/kv-store', () => {
  const items = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItem: async (key: string) => items.get(key) ?? null,
      setItem: async (key: string, value: string) => void items.set(key, value),
      removeItem: async (key: string) => void items.delete(key),
    },
  };
});

const vehicle = (id: string): WidgetVehicle => ({
  id,
  name: id,
  registration: 'MH12AB1234',
  fuelType: FuelType.Petrol,
  lastFill: null,
});
const store = (...ids: string[]) =>
  Storage.setItem('widget.vehicles', JSON.stringify(ids.map(vehicle)));

describe('widgetContent', () => {
  beforeEach(async () => {
    await Storage.removeItem('widget.vehicles');
    await Storage.removeItem('widget.choices');
  });

  it('asks for a sign-in when nobody is signed in', async () => {
    expect(await widgetContent(1)).toEqual({ state: 'signed-out' });
  });

  it('is for the only vehicle without asking', async () => {
    await store('creta');
    expect(await widgetContent(1)).toMatchObject({ vehicle: { id: 'creta' } });
  });

  it('shows each widget its own vehicle', async () => {
    await store('creta', 'activa');
    expect(await widgetContent(1)).toEqual({ state: 'no-vehicle' });
    await chooseVehicle(1, 'creta');
    await chooseVehicle(2, 'activa');
    expect(await widgetContent(1)).toMatchObject({ vehicle: { id: 'creta' } });
    expect(await widgetContent(2)).toMatchObject({ vehicle: { id: 'activa' } });
  });

  it('never swaps in another vehicle for one that is gone', async () => {
    await store('creta', 'activa');
    await chooseVehicle(1, 'activa');
    await store('creta');
    expect(await widgetContent(1)).toEqual({ state: 'no-vehicle' });
    await forgetWidget(1);
    expect(await widgetContent(1)).toMatchObject({ vehicle: { id: 'creta' } });
  });
});
