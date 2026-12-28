import { act, render, screen, waitFor } from '@testing-library/react-native';
import { VehicleRole } from '@vehicle-vault/shared';

import { Text } from '../components/Text';
import { ApiError, OfflineError } from '../lib/api/errors';
import { LocalStore } from '../lib/db/localStore';
import { SyncEngine } from '../lib/sync/syncEngine';
import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { AccountProvider, useAccountState, useSync } from './account';
import { closeAccount } from './currentAccount';

let mockAccount: object;
jest.mock('./currentAccount', () => ({
  currentAccount: async () => mockAccount,
  onSessionEnded: () => () => undefined,
  closeAccount: jest.fn(async () => undefined),
  updateOutside: jest.fn(async () => undefined),
}));
jest.mock('./backgroundSync', () => ({
  startBackgroundSync: jest.fn(async () => undefined),
  stopBackgroundSync: jest.fn(async () => undefined),
}));
jest.mock('../lib/auth/google', () => ({ forgetGoogleAccount: jest.fn(async () => undefined) }));

const PAPER = '33333333-3333-4333-8333-333333333333';
const FILE = '66666666-6666-4666-8666-666666666666';

let state: ReturnType<typeof useAccountState>;
let syncing: ReturnType<typeof useSync>;
function SignedIn() {
  syncing = useSync();
  return <Text>Signed in</Text>;
}
function App() {
  state = useAccountState();
  return state.status === 'signed-in' ? <SignedIn /> : <Text>{state.endedMessage ?? ''}</Text>;
}

describe('deleting', () => {
  let store: LocalStore;
  let files: MemoryFiles;
  let server: FakeServer;
  const call = jest.fn<Promise<unknown>, [string, object?]>();
  const signOut = jest.fn(async () => undefined);

  beforeEach(async () => {
    jest.clearAllMocks();
    call.mockResolvedValue(undefined);
    server = new FakeServer();
    server.addPaperElsewhere({ id: PAPER, provider: 'ACKO' }, FILE);
    files = new MemoryFiles();
    store = await LocalStore.open(openNodeDatabase(), files);
    const engine = new SyncEngine(server, store);
    await engine.sync();
    const photo = { id: 'photo', name: 'a.jpg', mimeType: 'image/jpeg', size: 1, uri: 'file:///a' };
    await store.files.add(PAPER, photo);
    expect(files.kept.size).toBeGreaterThan(0);
    mockAccount = { user: { id: 'user-1' }, store, engine, client: { call, signOut } };
    render(
      <AccountProvider>
        <App />
      </AccountProvider>,
    );
    await screen.findByText('Signed in');
    // The first sync, so that it does not finish in the middle of a test.
    await waitFor(() => expect(syncing.isSyncing).toBe(false));
  });

  it('removes the account from the phone once the server has deleted it', async () => {
    await act(() => state.deleteAccount('secret-password'));
    expect(call).toHaveBeenCalledWith('/auth/me', {
      method: 'DELETE',
      body: { password: 'secret-password' },
    });
    expect(screen.getByText('Your account and everything in it are deleted.')).toBeTruthy();
    expect(signOut).toHaveBeenCalled();
    expect(closeAccount).toHaveBeenCalled();
    expect(await store.listVehicles()).toEqual([]);
    expect(files.kept.size).toBe(0);
  });

  it.each([new ApiError(400, 'Your password is not right.'), new OfflineError()])(
    'keeps everything when the account was not deleted: %s',
    async (error) => {
      call.mockRejectedValue(error);
      await act(() => expect(state.deleteAccount('wrong')).rejects.toBe(error));
      expect(screen.getByText('Signed in')).toBeTruthy();
      expect(signOut).not.toHaveBeenCalled();
      expect(await store.listVehicles()).toHaveLength(1);
      expect(files.kept.size).toBeGreaterThan(0);
    },
  );

  it('forgets a deleted vehicle, with what was never sent of it, and no other', async () => {
    const other = '22222222-2222-4222-8222-222222222222';
    const vehicle = (await store.getVehicle(VEHICLE_ID))!;
    await store.addVehicle({ ...vehicle, id: other }, VehicleRole.Owner);
    server.vehicles.delete(VEHICLE_ID);
    server.vehicles.set(other, { revision: 1, role: VehicleRole.Owner });

    await act(() => syncing.deleteVehicle(VEHICLE_ID));
    expect(call).toHaveBeenCalledWith(`/vehicles/${VEHICLE_ID}`, { method: 'DELETE' });
    expect((await store.listVehicles()).map(({ id }) => id)).toEqual([other]);
    expect(await store.listPapers(VEHICLE_ID)).toEqual([]);
    expect(files.kept.size).toBe(0);
    expect((await store.counts()).unsent).toBe(0);
  });

  it('takes a vehicle that is gone from the server as deleted, and keeps one it could not ask about', async () => {
    call.mockRejectedValueOnce(new OfflineError());
    await act(() => expect(syncing.deleteVehicle(VEHICLE_ID)).rejects.toBeInstanceOf(OfflineError));
    expect(await store.getVehicle(VEHICLE_ID)).toBeTruthy();

    server.vehicles.delete(VEHICLE_ID);
    call.mockRejectedValueOnce(new ApiError(404, 'Vehicle was not found'));
    await act(() => syncing.deleteVehicle(VEHICLE_ID));
    expect(await store.getVehicle(VEHICLE_ID)).toBeNull();
  });
});
