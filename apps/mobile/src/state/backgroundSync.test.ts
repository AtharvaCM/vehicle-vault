import * as Notifications from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';

import { SessionExpiredError } from '../lib/api/errors';
import { type Session, sessionStore } from '../lib/auth/session';
import { LocalStore } from '../lib/db/localStore';
import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { defineBackgroundSync, syncInBackground } from './backgroundSync';
import { closeAccount, currentAccount, onSessionEnded, signInAs } from './currentAccount';

let mockServer: FakeServer;
let mockExpire: () => void;
const mockStores = jest.fn<Promise<LocalStore>, []>();
const mockClients = jest.fn();
jest.mock('../lib/db/openStore', () => ({ openStore: () => mockStores() }));
jest.mock('../lib/env', () => ({ apiBaseUrl: () => 'https://api.test', sentryDsn: undefined }));
jest.mock('../lib/auth/session', () => {
  let session: unknown = null;
  let ended: string | null = null;
  return {
    sessionStore: {
      load: jest.fn(async () => session),
      save: async (next: unknown) => void (session = next),
      clear: async (message: string | null) => {
        session = null;
        ended = message;
      },
      endedMessage: async () => ended,
    },
  };
});
jest.mock('../lib/api/sessionClient', () => ({
  SessionClient: class {
    call = (path: string, options?: object) => mockServer.call(path, options);
    download = (path: string) => mockServer.download(path);
    constructor(_url: string, _session: unknown, hooks: { onExpired: () => void }) {
      mockExpire = hooks.onExpired;
      mockClients();
    }
  },
}));
jest.mock('../widget/widgetData', () => ({
  updateWidgets: jest.fn(async () => undefined),
  clearWidgets: jest.fn(async () => undefined),
}));

const session = {
  user: { id: 'asha', name: 'Asha', email: 'asha@example.test' },
  accessToken: 'a',
  refreshToken: 'r',
} as unknown as Session;

beforeEach(async () => {
  await closeAccount();
  jest.clearAllMocks();
  mockServer = new FakeServer();
  const store = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
  mockStores.mockResolvedValue(store);
});

it('sends what is unsent, and sets alerts for what was added elsewhere', async () => {
  const { store, engine } = await signInAs(session);
  await engine.sync();
  await store.setOdometer(VEHICLE_ID, 12_500);
  mockServer.addReminderElsewhere({
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Battery',
    dueDate: '2099-01-10T00:00:00.000Z',
  });

  expect(await syncInBackground()).toBe(true);
  expect(mockServer.vehicles.get(VEHICLE_ID)?.odometer).toBe(12_500);
  expect(await store.listAllReminders()).toHaveLength(1);
  expect(Notifications.scheduleNotificationAsync).toHaveBeenCalledWith(
    expect.objectContaining({ content: expect.objectContaining({ title: 'Battery' }) }),
  );
});

it('does nothing when nobody is signed in', async () => {
  expect(await syncInBackground()).toBe(true);
  expect(mockServer.calls).toEqual([]);
});

it('says it failed with no signal, so that nothing is taken for sent', async () => {
  await signInAs(session);
  mockServer.faults = ['offline'];
  expect(await syncInBackground()).toBe(false);
});

it('shares one client with the screens, whose refresh token can be used once', async () => {
  await signInAs(session);
  const [first, second] = await Promise.all([currentAccount(), currentAccount()]);
  await syncInBackground();
  expect(first).toBe(second);
  expect(mockClients).toHaveBeenCalledTimes(1);
});

it('leaves alerts and widgets alone after a sign-out during the sync', async () => {
  await signInAs(session);
  const running = syncInBackground();
  await closeAccount();
  expect(await running).toBe(true);
  expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
});

it('keeps why the session ended, for when the app is next opened', async () => {
  await signInAs(session);
  const listener = jest.fn();
  const stop = onSessionEnded(listener);
  mockExpire();
  stop();
  expect(listener).toHaveBeenCalledWith(expect.stringContaining('Sign in again'));
  expect(await currentAccount()).toBeNull();
  expect(await sessionStore.endedMessage()).toContain('Sign in again');
});

it('tries again after a start that failed', async () => {
  await signInAs(session);
  jest.resetModules();
  const fresh = jest.requireActual<typeof import('./currentAccount')>('./currentAccount');
  const { sessionStore: stored } =
    jest.requireMock<typeof import('../lib/auth/session')>('../lib/auth/session');
  jest.mocked(stored.load).mockRejectedValueOnce(new Error('locked'));
  await expect(fresh.currentAccount()).rejects.toThrow('locked');
  await expect(fresh.currentAccount()).resolves.toBeNull();
});

it('answers Android even when it throws', async () => {
  defineBackgroundSync();
  const [, run] = jest.mocked(TaskManager.defineTask).mock.calls[0]!;
  const { engine } = await signInAs(session);
  jest.spyOn(engine, 'sync').mockRejectedValue(new SessionExpiredError());
  expect(await run({} as never)).toBe(2);
});
