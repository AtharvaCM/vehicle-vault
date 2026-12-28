import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { VehicleRole } from '@vehicle-vault/shared';
import { useKeepAwake } from 'expo-keep-awake';

import { LocalStore } from '../lib/db/localStore';
import { openFile } from '../lib/openFile';
import { SyncEngine } from '../lib/sync/syncEngine';
import type { RootParams } from '../navigation/types';
import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { Text } from '../components/Text';
import { ShowPapersScreen } from './ShowPapersScreen';

jest.mock('expo-keep-awake', () => ({ useKeepAwake: jest.fn() }));
jest.mock('../lib/openFile', () => ({ openFile: jest.fn(async () => undefined) }));

let mockStore: LocalStore;
const mockFetchFile = jest.fn(async () => undefined);
const mockClient = new QueryClient({
  defaultOptions: { queries: { gcTime: Infinity, retry: false } },
});
jest.mock('../state/account', () => {
  const { useQuery } =
    jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  const useLocal = (key: unknown[], queryFn: () => Promise<unknown>) =>
    useQuery({ queryKey: key, queryFn });
  return {
    useVehicles: () => useLocal(['vehicles'], () => mockStore.listVehicles()),
    usePapers: (id: string) => useLocal(['papers', id], () => mockStore.listPapers(id)),
    useFiles: (id: string) => useLocal(['files', id], () => mockStore.files.list(id)),
    useSync: () => ({ fetchFile: mockFetchFile }),
  };
});

const OTHER_VEHICLE = '22222222-2222-4222-8222-222222222222';
const POLICY = '33333333-3333-4333-8333-333333333333';
const OLD_POLICY = '44444444-4444-4444-8444-444444444444';
const PUC = '55555555-5555-4555-8555-555555555555';
const FILE = '66666666-6666-4666-8666-666666666666';

const Stack = createNativeStackNavigator<RootParams>();

describe('Show papers', () => {
  let server: FakeServer;
  let engine: SyncEngine;
  beforeEach(async () => {
    jest.clearAllMocks();
    mockClient.clear();
    server = new FakeServer();
    mockStore = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
    engine = new SyncEngine(server, mockStore);
  });

  const policy = (id: string, number: string, startDate: string, endDate: string) => ({
    id,
    kind: 'insurance',
    provider: 'HDFC ERGO',
    number,
    startDate,
    endDate,
  });

  const show = async (params?: RootParams['ShowPapers']) => {
    await engine.sync();
    const navigation = createNavigationContainerRef<RootParams>();
    render(
      <QueryClientProvider client={mockClient}>
        <NavigationContainer
          ref={navigation}
          initialState={{ index: 1, routes: [{ name: 'Tabs' }, { name: 'ShowPapers', params }] }}
        >
          <Stack.Navigator>
            <Stack.Screen name="Tabs">{() => <Text>Back in the app</Text>}</Stack.Screen>
            <Stack.Screen name="PaperForm">{() => <Text>The paper form</Text>}</Stack.Screen>
            <Stack.Screen name="ShowPapers" component={ShowPapersScreen} />
          </Stack.Navigator>
        </NavigationContainer>
      </QueryClientProvider>,
    );
    return navigation;
  };

  it('shows the paper that counts now, and the others a tap away', async () => {
    server.addPaperElsewhere(policy(OLD_POLICY, 'OLD-1', '2020-01-01', '2020-12-31'));
    server.addPaperElsewhere(policy(POLICY, 'NEW-2', '2024-01-01', '2099-12-31'));
    server.addPaperElsewhere({
      id: PUC,
      kind: 'puc',
      number: 'PUC-3',
      startDate: '2020-01-01',
      endDate: '2020-06-30',
    });
    await show({ vehicleId: VEHICLE_ID });

    expect(await screen.findByText('VALID')).toBeTruthy();
    expect(screen.getByText('NEW-2')).toBeTruthy();
    expect(screen.queryByText('OLD-1')).toBeNull();
    expect(screen.getAllByRole('tab')).toHaveLength(2);

    fireEvent.press(screen.getByRole('tab', { name: 'PUC' }));
    expect(await screen.findByText('EXPIRED')).toBeTruthy();
    expect(screen.getByText('Expired 30 Jun 2020')).toBeTruthy();
    expect(screen.getByText('PUC-3')).toBeTruthy();
    expect(screen.queryByText('NEW-2')).toBeNull();
    expect(useKeepAwake).toHaveBeenCalled();
  });

  it('opens a PDF that is on the phone', async () => {
    server.addPaperElsewhere(policy(POLICY, 'NEW-2', '2024-01-01', '2099-12-31'), FILE);
    await show({ vehicleId: VEHICLE_ID });
    fireEvent.press(await screen.findByText('Open policy.pdf'));
    // The only paper: named, with nothing to switch between.
    expect(screen.getByText('Insurance policy')).toBeTruthy();
    expect(screen.queryByRole('tab')).toBeNull();
    expect(openFile).toHaveBeenCalledWith(expect.any(String), 'application/pdf');
  });

  it('offers to fetch one that is not', async () => {
    server.addPaperElsewhere(policy(POLICY, 'NEW-2', '2024-01-01', '2099-12-31'), FILE);
    const list = mockStore.files.list.bind(mockStore.files);
    jest
      .spyOn(mockStore.files, 'list')
      .mockImplementation(async (id) => (await list(id)).map((file) => ({ ...file, uri: null })));
    await show({ vehicleId: VEHICLE_ID });
    expect(await screen.findByText('policy.pdf is not on this phone yet.')).toBeTruthy();
    fireEvent.press(screen.getByText('Download'));
    await screen.findByText('Download');
    expect(mockFetchFile).toHaveBeenCalledWith(expect.objectContaining({ id: FILE }));
  });

  it('does not ask which vehicle when there is one', async () => {
    server.addPaperElsewhere(policy(POLICY, 'NEW-2', '2024-01-01', '2099-12-31'));
    await show();
    expect(await screen.findByText('NEW-2')).toBeTruthy();
  });

  it('asks which vehicle when there are more', async () => {
    server.vehicles.set(OTHER_VEHICLE, { revision: 1, role: VehicleRole.Owner });
    server.addPaperElsewhere(policy(POLICY, 'NEW-2', '2024-01-01', '2099-12-31'));
    const navigation = await show();
    expect(await screen.findByText('Which vehicle?')).toBeTruthy();
    const vehicles = await mockStore.listVehicles();
    const index = vehicles.findIndex(({ id }) => id === VEHICLE_ID);
    fireEvent.press(screen.getAllByLabelText(/^Registration/)[index]!);
    expect(await screen.findByText('NEW-2')).toBeTruthy();
    expect(navigation.getCurrentRoute()?.params).toEqual({ vehicleId: VEHICLE_ID });
  });

  it('offers to add the first paper, only to someone who can', async () => {
    await show({ vehicleId: VEHICLE_ID });
    fireEvent.press(await screen.findByText('Add a paper'));
    expect(await screen.findByText('The paper form')).toBeTruthy();
    screen.unmount();

    mockClient.clear();
    server.vehicles.set(VEHICLE_ID, { revision: ++server.revision, role: VehicleRole.Viewer });
    await show({ vehicleId: VEHICLE_ID });
    expect(await screen.findByText('No papers for this vehicle yet.')).toBeTruthy();
    expect(screen.queryByText('Add a paper')).toBeNull();
  });

  it('closes to where it was opened from', async () => {
    await show({ vehicleId: VEHICLE_ID });
    fireEvent.press(await screen.findByLabelText('Close'));
    expect(await screen.findByText('Back in the app')).toBeTruthy();
  });

  it('says so when the vehicle is gone', async () => {
    await show({ vehicleId: OTHER_VEHICLE });
    expect(await screen.findByText(/no longer shared with you/)).toBeTruthy();
  });
});
