import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';

import { LocalStore } from '../lib/db/localStore';
import { SyncEngine } from '../lib/sync/syncEngine';
import type { RootParams } from '../navigation/types';
import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { ReminderFormScreen } from './ReminderFormScreen';
import { ReminderScreen } from './ReminderScreen';
import { RemindersScreen } from './RemindersScreen';
import { ServiceFormScreen } from './ServiceFormScreen';
import { ServiceScreen } from './ServiceScreen';

let mockStore: LocalStore;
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
    useReminders: (id: string) => useLocal(['reminders', id], () => mockStore.listReminders(id)),
    useReminder: (id?: string) =>
      useLocal(['reminder', id], async () => (id ? mockStore.getReminder(id) : null)),
    useService: (id?: string) =>
      useLocal(['service', id], async () => (id ? mockStore.services.get(id) : null)),
    useFiles: (id: string) => useLocal(['files', id], () => mockStore.files.list(id)),
    usePaper: (id?: string) =>
      useLocal(['paper', id], async () => (id ? mockStore.papers.get(id) : null)),
    useCanReadBill: () => false,
    useSync: () => ({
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

describe('reminders', () => {
  beforeEach(async () => {
    mockClient.clear();
    mockStore = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
    await new SyncEngine(new FakeServer(), mockStore).sync();
    render(
      <QueryClientProvider client={mockClient}>
        <NavigationContainer>
          <Stack.Navigator>
            <Stack.Screen
              name="Reminders"
              component={RemindersScreen}
              initialParams={{ vehicleId: VEHICLE_ID }}
            />
            <Stack.Screen name="Reminder" component={ReminderScreen} />
            <Stack.Screen name="ReminderForm" component={ReminderFormScreen} />
            <Stack.Screen name="ServiceForm" component={ServiceFormScreen} />
            <Stack.Screen name="Service" component={ServiceScreen} />
          </Stack.Navigator>
        </NavigationContainer>
      </QueryClientProvider>,
    );
    await screen.findByText('Nothing to come for this vehicle.');
  });

  const addCoolant = async () => {
    fireEvent.press(screen.getByText('Add a reminder'));
    fireEvent.changeText(await screen.findByTestId('title'), 'Coolant');
    fireEvent.changeText(screen.getByTestId('dueOdometer'), '12,400');
    fireEvent.changeText(screen.getByTestId('repeatEveryKm'), '10000');
    fireEvent.press(screen.getByText('Save'));
    await screen.findByText('Due at 12,400 km, 400 km to go');
    fireEvent.press(screen.getByText('Coolant'));
    await screen.findByText('Repeats every 10,000 km');
  };

  it('says what is missing, and saves nothing without it', async () => {
    fireEvent.press(screen.getByText('Add a reminder'));
    fireEvent.press(await screen.findByText('Save'));
    expect(await screen.findByText('Say what it is for')).toBeTruthy();
    expect(screen.getByText('Add a due date or a reading')).toBeTruthy();
    expect((await mockStore.counts()).unsent).toBe(0);
  });

  it('logs the service it asks for, and is done with that', async () => {
    await addCoolant();
    fireEvent.press(screen.getByText('Log the service'));
    expect(await screen.findByText('Saving this marks “Coolant” as done.')).toBeTruthy();
    fireEvent.changeText(screen.getByTestId('odometer'), '12,390');
    fireEvent.changeText(screen.getByTestId('totalCost'), '850');
    fireEvent.press(screen.getByText('Save'));

    // It lands on the service, where the photo of the bill goes.
    expect(await screen.findByText('Take a photo')).toBeTruthy();
    const [reminder] = await mockStore.listReminders(VEHICLE_ID);
    expect(reminder!.completedAt).not.toBeNull();
    expect(await mockStore.listServices(VEHICLE_ID)).toMatchObject([
      { odometer: 12_390, reminderId: reminder!.id },
    ]);
  });

  it('adds one, snoozes it, and marks it done', async () => {
    await addCoolant();
    fireEvent.press(screen.getByText('Snooze a week'));
    // Kilometres move by 500 a week, as on the web.
    fireEvent.press(await screen.findByText('Due at 12,900 km, 900 km to go'));

    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    fireEvent.press(await screen.findByText('Mark as done'));
    expect(alert.mock.calls[0]![1]).toContain('The next one is added when this phone syncs');
    await act(async () => alert.mock.calls[0]![2]!.find(({ text }) => text === 'Done')!.onPress!());

    expect(await screen.findByText(/^Done on /)).toBeTruthy();
    expect(await mockStore.listReminders(VEHICLE_ID)).toMatchObject([
      { title: 'Coolant', dueOdometer: 12_900, completedAt: expect.any(String) },
    ]);
  });
});
