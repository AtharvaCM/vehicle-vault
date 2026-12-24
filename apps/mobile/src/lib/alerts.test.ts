import { randomUUID } from 'node:crypto';

import * as Notifications from 'expo-notifications';
import { ReminderType } from '@vehicle-vault/shared';

import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { clearAlerts, updateAlerts } from './alerts';
import { LocalStore } from './db/localStore';
import { SyncEngine } from './sync/syncEngine';

const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
const cancelAll = jest.mocked(Notifications.cancelAllScheduledNotificationsAsync);

describe('the phone’s alerts', () => {
  let store: LocalStore;
  const id = randomUUID();
  const entry = {
    title: 'Coolant',
    type: ReminderType.Service,
    dueDate: new Date(Date.now() + 60 * 86_400_000).toISOString(),
    dueOdometer: null,
    notes: null,
    repeatEveryMonths: null,
    repeatEveryKm: null,
    completedAt: null,
    followsPaperId: null,
  };

  beforeEach(async () => {
    await clearAlerts();
    store = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
    await new SyncEngine(new FakeServer(), store).sync();
    await store.reminders.add(id, VEHICLE_ID, entry);
    jest.clearAllMocks();
  });

  it('are set once, and again only when something changed', async () => {
    await updateAlerts(store);
    expect(schedule).toHaveBeenCalledTimes(2);
    await updateAlerts(store);
    expect(schedule).toHaveBeenCalledTimes(2);

    await store.reminders.edit(id, { ...entry, completedAt: new Date().toISOString() });
    await updateAlerts(store);
    expect(cancelAll).toHaveBeenCalledTimes(2);
    expect(schedule).toHaveBeenCalledTimes(2);
  });

  it('are all taken away by a sign-out during an update', async () => {
    const order: string[] = [];
    schedule.mockImplementation(async () => (order.push('set'), ''));
    cancelAll.mockImplementation(async () => void order.push('cancel'));
    await Promise.all([updateAlerts(store), clearAlerts()]);
    expect(order).toEqual(['cancel', 'set', 'set', 'cancel']);
  });

  it('are tried again after a failure', async () => {
    schedule.mockRejectedValueOnce(new Error('no room'));
    await expect(updateAlerts(store)).rejects.toThrow('no room');
    schedule.mockClear();
    await updateAlerts(store);
    expect(schedule).toHaveBeenCalledTimes(2);
  });
});
