import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { Text } from 'react-native';

import { OfflineError } from '../lib/api/errors';
import { LocalStore } from '../lib/db/localStore';
import type { PumpReading } from '../lib/pumpPhoto';
import { SyncEngine } from '../lib/sync/syncEngine';
import type { RootParams } from '../navigation/types';
import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { FuelScreen } from './FuelScreen';

let mockStore: LocalStore;
let mockCanRead = true;
const mockReadPump = jest.fn<Promise<PumpReading | null>, []>();
jest.mock('../state/account', () => {
  const { useQuery } =
    jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  return {
    useVehicles: () =>
      useQuery({ queryKey: ['vehicles'], queryFn: () => mockStore.listVehicles() }),
    useFuelLog: (id?: string) =>
      useQuery({ queryKey: ['log', id], queryFn: () => (id ? mockStore.getFuelLog(id) : null) }),
    useCanReadPump: () => mockCanRead,
    useSync: () => ({
      readPump: mockReadPump,
      change: (work: (store: LocalStore) => Promise<void>) => work(mockStore),
    }),
  };
});

const Stack = createNativeStackNavigator<RootParams>();

async function open(params: RootParams['Fuel']) {
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } })}
    >
      <NavigationContainer
        initialState={{ index: 1, routes: [{ name: 'Tabs' }, { name: 'Fuel', params }] }}
      >
        <Stack.Navigator>
          <Stack.Screen name="Tabs">{() => <Text>Back in the app</Text>}</Stack.Screen>
          <Stack.Screen name="Fuel" component={FuelScreen} />
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
}

describe('FuelScreen', () => {
  let server: FakeServer;
  let engine: SyncEngine;

  beforeEach(async () => {
    server = new FakeServer();
    mockStore = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
    engine = new SyncEngine(server, mockStore);
    await engine.sync();
  });

  const type = (testID: string, value: string) =>
    fireEvent.changeText(screen.getByTestId(testID), value);

  it('saves a fill-up from the three fields, offline, and goes back', async () => {
    await open({ vehicleId: VEHICLE_ID });
    expect(await screen.findByText('Last reading 12,000 km')).toBeTruthy();
    type('amount', '2090');
    type('quantity', '20');
    expect(screen.getByText('₹104.50 per L')).toBeTruthy();
    type('odometer', '12500');
    fireEvent.press(screen.getByText('Save'));

    expect(await screen.findByText('Back in the app')).toBeTruthy();
    expect(await mockStore.listFuelLogs(VEHICLE_ID)).toMatchObject([
      { totalCost: 2090, quantity: 20, odometer: 12_500, price: 104.5, isUnsent: true },
    ]);
  });

  it('says what is missing, and saves nothing', async () => {
    await open({ vehicleId: VEHICLE_ID });
    fireEvent.press(await screen.findByText('Save'));
    expect(screen.getByText('Enter the amount you paid')).toBeTruthy();
    expect(screen.getByText('Enter the quantity')).toBeTruthy();
    expect(screen.getByText('Enter the odometer reading')).toBeTruthy();
    expect(await mockStore.listFuelLogs(VEHICLE_ID)).toEqual([]);
  });

  it('warns about a lower odometer without blocking it', async () => {
    await open({ vehicleId: VEHICLE_ID });
    await screen.findByText('Save');
    type('odometer', '100');
    expect(screen.getByText(/Lower than the last reading, 12,000 km/)).toBeTruthy();
  });

  it('picks the only vehicle when a link names none, and refuses one it does not know', async () => {
    await open(undefined);
    expect(await screen.findByText('Save')).toBeTruthy();
    screen.unmount();
    await open({ vehicleId: 'someone-elses' });
    expect(await screen.findByText('You can no longer add to this vehicle.')).toBeTruthy();
  });

  it('settles a conflict with the other version', async () => {
    const id = '22222222-2222-4222-8222-222222222222';
    const entry = {
      date: '2026-12-24T00:00:00.000Z',
      odometer: 12_500,
      quantity: 20,
      price: 104.5,
      totalCost: 2090,
      isFullTank: true,
      density: null,
      paymentMethod: null,
      location: null,
      notes: null,
    };
    await mockStore.addFuelLog(id, VEHICLE_ID, entry);
    await engine.sync();
    server.editElsewhere(id, { totalCost: 1111 });
    await mockStore.editFuelLog(id, { ...entry, totalCost: 2222 });
    await engine.sync();

    await open({ vehicleId: VEHICLE_ID, fuelLogId: id });
    expect(await screen.findByText(/changed on another device, to ₹1,111/)).toBeTruthy();
    expect(screen.getByText('Keep this version')).toBeTruthy();
    fireEvent.press(screen.getByText('Use the other version'));
    await waitFor(async () =>
      expect(await mockStore.getFuelLog(id)).toMatchObject({ totalCost: 1111, serverCopy: null }),
    );
  });

  describe('with a photo of the pump', () => {
    const photo = {
      canceled: false as const,
      assets: [{ uri: 'file:///cache/big.jpg', width: 4000, height: 3000 }],
    };
    const value = (testID: string) => screen.getByTestId(testID).props.value as string;

    beforeEach(async () => {
      mockCanRead = true;
      mockReadPump.mockReset();
      jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValue(photo);
      jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValue(photo);
    });

    it.each(['Photo of the pump', 'From gallery'])('fills the form in: %s', async (button) => {
      mockReadPump.mockResolvedValue({
        totalCost: '2090',
        quantity: '20',
        price: null,
        density: '748.2',
        location: 'HP',
      });
      await open({ vehicleId: VEHICLE_ID });
      fireEvent.press(await screen.findByText(button));
      expect(await screen.findByText(/Filled in from the photo/)).toBeTruthy();
      expect(value('amount')).toBe('2090');
      expect(value('density')).toBe('748.2');
      expect(await mockStore.listFuelLogs(VEHICLE_ID)).toEqual([]);

      type('odometer', '12500');
      fireEvent.press(screen.getByText('Save'));
      expect(await screen.findByText('Back in the app')).toBeTruthy();
      expect(await mockStore.listFuelLogs(VEHICLE_ID)).toMatchObject([
        { totalCost: 2090, quantity: 20, price: 104.5, density: 748.2, location: 'HP' },
      ]);
    });

    it('keeps what was typed while the photo was being read', async () => {
      let answer!: (reading: PumpReading) => void;
      mockReadPump.mockReturnValue(new Promise((resolve) => (answer = resolve)));
      await open({ vehicleId: VEHICLE_ID });
      fireEvent.press(await screen.findByText('Photo of the pump'));
      await screen.findByText('Reading the photo…');
      type('amount', '500');
      answer({ totalCost: '2090', quantity: '20', price: null });
      await screen.findByText(/Filled in from the photo/);
      expect(value('amount')).toBe('500');
      expect(value('quantity')).toBe('20');
    });

    it('warns when the numbers do not add up', async () => {
      mockReadPump.mockResolvedValue({ totalCost: '2090', quantity: '30', price: '104.5' });
      await open({ vehicleId: VEHICLE_ID });
      fireEvent.press(await screen.findByText('Photo of the pump'));
      expect(await screen.findByText(/Quantity times price is not the amount/)).toBeTruthy();
    });

    it('can be tried again after no signal, and leaves the form alone', async () => {
      mockReadPump.mockRejectedValueOnce(new OfflineError()).mockResolvedValueOnce(null);
      await open({ vehicleId: VEHICLE_ID });
      fireEvent.press(await screen.findByText('Photo of the pump'));
      fireEvent.press(await screen.findByText('Try again'));
      expect(await screen.findByText(/No amount or quantity could be read/)).toBeTruthy();
      expect(value('amount')).toBe('');
    });

    it('is not offered when the server cannot read photos', async () => {
      mockCanRead = false;
      await open({ vehicleId: VEHICLE_ID });
      await screen.findByText('Last reading 12,000 km');
      expect(screen.queryByText('Photo of the pump')).toBeNull();
    });
  });
});
