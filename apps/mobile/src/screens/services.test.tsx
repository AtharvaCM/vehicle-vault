import { MaintenanceCategory, MaintenanceLineItemKind, VehicleRole } from '@vehicle-vault/shared';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

import type { BillReading } from '../lib/billReading';
import { LocalStore } from '../lib/db/localStore';
import { SyncEngine } from '../lib/sync/syncEngine';
import type { RootParams } from '../navigation/types';
import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { ServiceFormScreen } from './ServiceFormScreen';
import { ServiceScreen } from './ServiceScreen';
import { ServicesScreen } from './ServicesScreen';

let mockStore: LocalStore;
const mockReadBill = jest.fn<Promise<BillReading | null>, unknown[]>();
const mockClient = new QueryClient({
  defaultOptions: { queries: { gcTime: Infinity, retry: false } },
});
jest.mock('../state/account', () => {
  const { useQuery } =
    jest.requireActual<typeof import('@tanstack/react-query')>('@tanstack/react-query');
  const useLocal = (key: unknown[], queryFn: () => Promise<unknown>) =>
    useQuery({ queryKey: key, queryFn });
  return {
    useVehicle: (id: string) => useLocal(['vehicle', id], () => mockStore.getVehicle(id)),
    useServices: (id: string) => useLocal(['services', id], () => mockStore.listServices(id)),
    useService: (id?: string) =>
      useLocal(['service', id], async () => (id ? mockStore.services.get(id) : null)),
    useFiles: (id: string) => useLocal(['files', id], () => mockStore.files.list(id)),
    useCanReadBill: () => true,
    useReminder: (id?: string) =>
      useLocal(['reminder', id], async () => (id ? mockStore.getReminder(id) : null)),
    useSync: () => ({
      readBill: mockReadBill,
      isSyncing: false,
      sync: jest.fn(),
      change: async (work: (store: LocalStore) => Promise<void>) => {
        await work(mockStore);
        await mockClient.invalidateQueries();
      },
    }),
  };
});

const Stack = createNativeStackNavigator<RootParams>();
const DRAFT_ID = '22222222-2222-4222-8222-222222222222';

describe('service history', () => {
  const open = async (server = new FakeServer()) => {
    mockClient.clear();
    mockStore = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
    await new SyncEngine(server, mockStore).sync();
    render(
      <QueryClientProvider client={mockClient}>
        <NavigationContainer>
          <Stack.Navigator>
            <Stack.Screen
              name="Services"
              component={ServicesScreen}
              initialParams={{ vehicleId: VEHICLE_ID }}
            />
            <Stack.Screen name="Service" component={ServiceScreen} />
            <Stack.Screen name="ServiceForm" component={ServiceFormScreen} />
          </Stack.Navigator>
        </NavigationContainer>
      </QueryClientProvider>,
    );
    await screen.findByText('Service history');
  };

  it('adds one, changes it, and deletes it', async () => {
    await open();
    expect(screen.getByText('No services yet.')).toBeTruthy();
    fireEvent.press(screen.getByText('Add a service'));
    fireEvent.press(await screen.findByText('Save'));
    expect(await screen.findByText('Enter the odometer reading at the service')).toBeTruthy();
    expect((await mockStore.counts()).unsent).toBe(0);

    expect(screen.queryByText('Coolant')).toBeNull();
    fireEvent.press(screen.getByText('More kinds of work'));
    fireEvent.press(screen.getByText('Coolant'));
    fireEvent.changeText(screen.getByTestId('odometer'), '12,050');
    fireEvent.changeText(screen.getByTestId('totalCost'), '850');
    fireEvent.changeText(screen.getByTestId('nextDueOdometer'), '52050');
    fireEvent.press(screen.getByText('Save'));

    // It lands on the service, where the photo of the bill goes.
    expect(await screen.findByText('52,050 km')).toBeTruthy();
    fireEvent.press(screen.getByText('Edit'));
    fireEvent.changeText(await screen.findByTestId('workshop'), 'City Garage');
    fireEvent.press(screen.getByText('Save'));
    expect(await screen.findByText('City Garage')).toBeTruthy();

    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    fireEvent.press(screen.getByText('Delete'));
    await act(async () =>
      alert.mock.calls[0]![2]!.find(({ text }) => text === 'Delete')!.onPress!(),
    );
    expect(await screen.findByText('No services yet.')).toBeTruthy();
  });

  it('confirms a draft', async () => {
    const server = new FakeServer();
    server.addServiceElsewhere({ id: DRAFT_ID, status: 'draft', totalCost: 700 });
    await open(server);
    fireEvent.press(await screen.findByText('Draft, not confirmed yet'));
    fireEvent.press(await screen.findByText('Check and confirm'));
    fireEvent.changeText(await screen.findByTestId('workshop'), 'City Garage');
    fireEvent.press(screen.getByText('Confirm'));
    expect(await screen.findByText('City Garage')).toBeTruthy();
    expect(screen.queryByText(/This is a draft/)).toBeNull();
    expect(screen.getByText('Edit')).toBeTruthy();
  });

  it('leaves a draft alone for someone who may only view', async () => {
    const server = new FakeServer();
    server.vehicles.set(VEHICLE_ID, { revision: 1, role: VehicleRole.Viewer });
    server.addServiceElsewhere({ id: DRAFT_ID, status: 'draft' });
    await open(server);
    fireEvent.press(await screen.findByText('Draft, not confirmed yet'));
    expect(await screen.findByText(/It is not confirmed yet/)).toBeTruthy();
    expect(screen.queryByText('Check and confirm')).toBeNull();
  });

  describe('filled in from the bill', () => {
    const line = { kind: MaintenanceLineItemKind.Fluid, name: 'Synthetic oil', lineTotal: 900 };
    const reading: BillReading = {
      fields: {
        category: MaintenanceCategory.Coolant,
        date: '2026-12-01T00:00:00.000Z',
        odometer: '12400',
        totalCost: '900',
        workshop: 'City Garage',
      },
      bill: { invoiceNumber: 'CG/7', lines: [line] },
    };
    const pick = async () => {
      jest.mocked(ImagePicker.launchImageLibraryAsync).mockResolvedValueOnce({
        canceled: false,
        assets: [{ uri: 'file:///cache/big.jpg', width: 4000, height: 3000 }],
      });
      fireEvent.press(screen.getByText('Add a service'));
      fireEvent.press(await screen.findByText('From gallery'));
    };

    it('keeps its lines, its number and the photo', async () => {
      mockReadBill.mockResolvedValueOnce(reading);
      await open();
      await pick();
      expect(await screen.findByText(/Filled in from the bill/)).toBeTruthy();
      expect(screen.getByTestId('workshop').props.value).toBe('City Garage');
      expect(screen.getByText('Synthetic oil')).toBeTruthy();
      fireEvent.press(screen.getByText('Save'));
      expect(await screen.findByText('CG/7')).toBeTruthy();
      expect(screen.getByText('Synthetic oil')).toBeTruthy();
      expect(await screen.findByText('Bill.jpg')).toBeTruthy();
    });

    it('leaves the lines out once they are not what was paid', async () => {
      mockReadBill.mockResolvedValueOnce(reading);
      await open();
      await pick();
      await screen.findByText('Synthetic oil');
      fireEvent.changeText(screen.getByTestId('totalCost'), '1000');
      expect(await screen.findByText(/come to ₹900, not the total/)).toBeTruthy();
      fireEvent.press(screen.getByText('Save'));
      expect(await screen.findByText('CG/7')).toBeTruthy();
      expect(screen.queryByText('Synthetic oil')).toBeNull();
    });

    it('forgets the lines when the bill is left out', async () => {
      mockReadBill.mockResolvedValueOnce(reading);
      await open();
      await pick();
      await screen.findByText('Synthetic oil');
      fireEvent.press(screen.getByText('Leave it out'));
      expect(screen.queryByText('Synthetic oil')).toBeNull();
    });
  });
});
