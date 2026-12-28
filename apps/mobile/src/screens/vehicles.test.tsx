import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { VehicleRole, VehicleSchema, VehicleType } from '@vehicle-vault/shared';
import { Alert } from 'react-native';

import { OfflineError } from '../lib/api/errors';
import { LocalStore } from '../lib/db/localStore';
import { SyncEngine } from '../lib/sync/syncEngine';
import type { NewVehicle, VehicleChanges } from '../lib/vehicleForm';
import type { RootParams } from '../navigation/types';
import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { AddVehicleScreen } from './AddVehicleScreen';
import { VehicleCostsScreen } from './CostsScreen';
import { EditVehicleScreen } from './EditVehicleScreen';
import { HistoryScreen } from './HistoryScreen';
import { OdometerScreen } from './OdometerScreen';
import { VehicleScreen } from './VehicleScreen';

let mockStore: LocalStore;
const mockAddVehicle = jest.fn<Promise<void>, [string, NewVehicle]>();
const mockEditVehicle = jest.fn<Promise<void>, [string, VehicleChanges]>();
const mockDeleteVehicle = jest.fn<Promise<void>, [string]>();
const mockClient = new QueryClient({
  defaultOptions: { queries: { gcTime: Infinity, retry: false } },
});
jest.mock('../state/account', () => {
  const { useQuery } =
    jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  const useLocal = (key: unknown[], queryFn: () => Promise<unknown>) =>
    useQuery({ queryKey: key, queryFn });
  const NAMES: Record<string, object[]> = {
    makes: [{ name: 'Hyundai', vehicleType: 'car' }],
    Hyundai: [
      { name: 'Creta', vehicleType: 'suv' },
      { name: 'Verna', vehicleType: 'car' },
    ],
  };
  return {
    useVehicle: (id: string) => useLocal(['vehicle', id], () => mockStore.getVehicle(id)),
    useFuelLogs: (id: string) => useLocal(['fuel', id], () => mockStore.listFuelLogs(id)),
    useServices: (id: string) => useLocal(['services', id], () => mockStore.listServices(id)),
    usePapers: (id: string) => useLocal(['papers', id], () => mockStore.listPapers(id)),
    useReminders: (id: string) => useLocal(['reminders', id], () => mockStore.listReminders(id)),
    useSpending: () =>
      useLocal(['spending'], async () => ({
        vehicles: await mockStore.listVehicles(),
        fuelLogs: await mockStore.fuelLogs.listAll(),
        services: await mockStore.services.listAll(),
        papers: await mockStore.papers.listAll(),
      })),
    useCatalog: (_type: string, make = 'makes') => NAMES[make] ?? [],
    useSync: () => ({
      isSyncing: false,
      sync: jest.fn(),
      addVehicle: mockAddVehicle,
      editVehicle: mockEditVehicle,
      deleteVehicle: mockDeleteVehicle,
      change: async (work: (store: LocalStore) => Promise<void>) => {
        await work(mockStore);
        await mockClient.invalidateQueries();
      },
    }),
  };
});

const Stack = createNativeStackNavigator<RootParams>();
const open = async (first: 'Vehicle' | 'AddVehicle', server = new FakeServer()) => {
  mockClient.clear();
  mockStore = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
  await new SyncEngine(server, mockStore).sync();
  const vehicleId = VEHICLE_ID;
  render(
    <QueryClientProvider client={mockClient}>
      <NavigationContainer>
        <Stack.Navigator initialRouteName={first}>
          <Stack.Screen name="Vehicle" component={VehicleScreen} initialParams={{ vehicleId }} />
          <Stack.Screen name="Odometer" component={OdometerScreen} />
          <Stack.Screen name="VehicleCosts" component={VehicleCostsScreen} />
          <Stack.Screen name="AddVehicle" component={AddVehicleScreen} />
          <Stack.Screen name="EditVehicle" component={EditVehicleScreen} />
          <Stack.Screen name="History" component={HistoryScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
};

it('moves the odometer on, and not back', async () => {
  await open('Vehicle');
  fireEvent.press(await screen.findByText('12,000 km'));
  fireEvent.changeText(await screen.findByTestId('odometer'), '11000');
  fireEvent.press(screen.getByText('Save'));
  expect(await screen.findByText(/It already reads 12,000 km/)).toBeTruthy();

  fireEvent.changeText(screen.getByTestId('odometer'), '12,640');
  fireEvent.press(screen.getByText('Save'));
  expect(await screen.findByText('12,640 km')).toBeTruthy();
  expect(screen.getByText('Saved on this phone, not sent yet')).toBeTruthy();
});

it('gives someone who can only view the reading, and no way to change it', async () => {
  const server = new FakeServer();
  server.vehicles.set(VEHICLE_ID, { revision: 1, role: VehicleRole.Viewer });
  await open('Vehicle', server);
  expect(await screen.findByText('12,000 km')).toBeTruthy();
  expect(screen.queryByText('Odometer')).toBeNull();
  expect(screen.queryByText('Edit')).toBeNull();
});

it('shows what was spent, and the economy', async () => {
  await open('Vehicle');
  await screen.findByText('12,000 km');
  const fill = {
    date: new Date().toISOString(),
    price: 100,
    isFullTank: true,
    density: null,
    paymentMethod: null,
    location: null,
    notes: null,
  };
  await mockStore.addFuelLog('a', VEHICLE_ID, {
    ...fill,
    odometer: 12_100,
    quantity: 30,
    totalCost: 3000,
  });
  await mockStore.addFuelLog('b', VEHICLE_ID, {
    ...fill,
    odometer: 12_500,
    quantity: 20,
    totalCost: 2000,
  });
  await act(() => mockClient.invalidateQueries());

  fireEvent.press(await screen.findByText('₹5,000 in the last 12 months'));
  expect(await screen.findByText('Economy')).toBeTruthy();
  expect(screen.getAllByText('20 km/L').length).toBeGreaterThan(0);
  expect(screen.getAllByText('₹5,000').length).toBeGreaterThan(0);
});

it('adds a vehicle, and keeps the form and its id when there is no signal', async () => {
  await open('AddVehicle');
  fireEvent.press(await screen.findByText('Add vehicle'));
  expect(await screen.findByText('Enter the make')).toBeTruthy();
  expect(mockAddVehicle).not.toHaveBeenCalled();

  fireEvent.changeText(screen.getByTestId('registrationNumber'), 'mh14 xy 0007');
  fireEvent.changeText(screen.getByTestId('make'), 'hyu');
  fireEvent.press(screen.getByText('Hyundai'));
  fireEvent.press(await screen.findByText('Creta'));
  // The catalog has it as an SUV, whatever was picked.
  expect(screen.getByRole('radio', { name: 'SUV' })).toBeChecked();
  fireEvent.changeText(screen.getByTestId('year'), '2024');
  fireEvent.changeText(screen.getByTestId('odometer'), '10');

  mockAddVehicle.mockRejectedValueOnce(new OfflineError());
  fireEvent.press(screen.getByText('Add vehicle'));
  expect(await screen.findByText(/^Not added\./)).toBeTruthy();

  mockAddVehicle.mockImplementationOnce(async (id, vehicle) => {
    const stored = await new FakeServer().call('/vehicles', {
      method: 'POST',
      body: { id, ...vehicle },
    });
    await mockStore.addVehicle(VehicleSchema.parse(stored), VehicleRole.Owner);
  });
  fireEvent.press(screen.getByText('Add vehicle'));
  expect(await screen.findByText('No fill-ups yet.')).toBeTruthy();
  const [first, second] = mockAddVehicle.mock.calls;
  expect(second![0]).toBe(first![0]);
  expect(second![1]).toMatchObject({
    registrationNumber: 'MH14XY0007',
    make: 'Hyundai',
    model: 'Creta',
    vehicleType: VehicleType.SUV,
  });
});

it('changes only what was edited, and keeps the form when there is no signal', async () => {
  const server = new FakeServer();
  await open('Vehicle', server);
  fireEvent.press(await screen.findByText('Edit'));
  fireEvent.changeText(await screen.findByTestId('nickname'), 'Blue one');

  mockEditVehicle.mockRejectedValueOnce(new OfflineError());
  fireEvent.press(screen.getByText('Save'));
  expect(await screen.findByText(/^Not saved\./)).toBeTruthy();

  mockEditVehicle.mockImplementationOnce(async (id, changes) => {
    const stored = await server.call(`/vehicles/${id}`, { method: 'PATCH', body: changes });
    await mockStore.putVehicleFromServer(VehicleSchema.parse(stored));
    await mockClient.invalidateQueries();
  });
  fireEvent.press(screen.getByText('Save'));
  expect(await screen.findByText('Blue one')).toBeTruthy();
  expect(mockEditVehicle).toHaveBeenLastCalledWith(VEHICLE_ID, { nickname: 'Blue one' });
});

it('lets the owner delete it, once sure, and says when that failed', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  await open('Vehicle');
  fireEvent.press(await screen.findByText('Edit'));
  fireEvent.press(await screen.findByText('Delete this vehicle'));
  expect(mockDeleteVehicle).not.toHaveBeenCalled();
  mockDeleteVehicle.mockRejectedValueOnce(new OfflineError());
  await act(async () => alert.mock.calls[0]![2]!.at(-1)!.onPress!());
  expect(mockDeleteVehicle).toHaveBeenCalledWith(VEHICLE_ID);
  expect(screen.getByText(/^Not deleted\. No connection/)).toBeTruthy();
});

it('does not offer an editor to delete it', async () => {
  const server = new FakeServer();
  server.vehicles.set(VEHICLE_ID, { revision: 1, role: VehicleRole.Editor });
  await open('Vehicle', server);
  fireEvent.press(await screen.findByText('Edit'));
  expect(await screen.findByText('Save')).toBeTruthy();
  expect(screen.queryByText('Delete this vehicle')).toBeNull();
});

it('searches the whole history and opens what it finds', async () => {
  const server = new FakeServer();
  server.addServiceElsewhere({
    id: '44444444-4444-4444-8444-444444444444',
    workshopName: 'Sai Motors',
  });
  server.addPaperElsewhere({ id: '55555555-5555-4555-8555-555555555555', provider: 'ACKO' });
  await open('Vehicle', server);
  fireEvent.press(await screen.findByText('Full history'));
  expect(await screen.findByText('Sai Motors')).toBeTruthy();
  expect(screen.getByText('ACKO')).toBeTruthy();

  fireEvent.changeText(screen.getByTestId('search'), 'sai');
  expect(screen.queryByText('ACKO')).toBeNull();
  expect(screen.getByText('Sai Motors')).toBeTruthy();
  fireEvent.press(screen.getByRole('radio', { name: 'Papers' }));
  expect(screen.getByText('Nothing matches.')).toBeTruthy();
});
