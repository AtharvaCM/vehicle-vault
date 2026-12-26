import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import * as ImagePicker from 'expo-image-picker';
import { Alert } from 'react-native';

import { LocalStore } from '../lib/db/localStore';
import { SyncEngine } from '../lib/sync/syncEngine';
import type { RootParams } from '../navigation/types';
import { FakeServer, VEHICLE_ID } from '../test/fakeServer';
import { MemoryFiles } from '../test/memoryFiles';
import { openNodeDatabase } from '../test/nodeDatabase';
import { PaperFormScreen } from './PaperFormScreen';
import { PaperScreen } from './PaperScreen';
import { PapersScreen } from './PapersScreen';
import { ServiceFormScreen } from './ServiceFormScreen';
import { ServiceScreen } from './ServiceScreen';
import { SharedScreen } from './SharedScreen';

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
    useVehicles: () => useLocal(['vehicles'], () => mockStore.listVehicles()),
    useServices: (id: string) => useLocal(['services', id], () => mockStore.listServices(id)),
    useService: (id?: string) =>
      useLocal(['service', id], async () => (id ? mockStore.services.get(id) : null)),
    useReminder: () => useLocal(['reminder'], async () => null),
    usePapers: (id: string) => useLocal(['papers', id], () => mockStore.listPapers(id)),
    usePaper: (id?: string) =>
      useLocal(['paper', id], async () => (id ? mockStore.papers.get(id) : null)),
    useFiles: (id: string) => useLocal(['files', id], () => mockStore.files.list(id)),
    useSync: () => ({
      isSyncing: false,
      sync: jest.fn(),
      fetchFile: jest.fn(),
      change: async (work: (store: LocalStore) => Promise<void>) => {
        await work(mockStore);
        await mockClient.invalidateQueries();
      },
    }),
  };
});

const Stack = createNativeStackNavigator<RootParams>();
const navigation = createNavigationContainerRef<RootParams>();

describe('papers', () => {
  beforeEach(async () => {
    mockClient.clear();
    mockStore = await LocalStore.open(openNodeDatabase(), new MemoryFiles());
    await new SyncEngine(new FakeServer(), mockStore).sync();
    render(
      <QueryClientProvider client={mockClient}>
        <NavigationContainer ref={navigation}>
          <Stack.Navigator>
            <Stack.Screen
              name="Papers"
              component={PapersScreen}
              initialParams={{ vehicleId: VEHICLE_ID }}
            />
            <Stack.Screen name="Paper" component={PaperScreen} />
            <Stack.Screen name="PaperForm" component={PaperFormScreen} />
            <Stack.Screen name="Service" component={ServiceScreen} />
            <Stack.Screen name="ServiceForm" component={ServiceFormScreen} />
            <Stack.Screen name="Shared" component={SharedScreen} />
          </Stack.Navigator>
        </NavigationContainer>
      </QueryClientProvider>,
    );
    await screen.findByText(/No papers yet/);
  });

  const addPuc = async () => {
    fireEvent.press(screen.getByText('Add a paper'));
    fireEvent.press(await screen.findByText('PUC certificate'));
    fireEvent.changeText(await screen.findByTestId('number'), 'MH-77');
    fireEvent.press(screen.getByText('Save'));
    await screen.findByText('Does not expire');
  };

  it('adds a paper and lands on it, ready for a photo', async () => {
    await addPuc();
    expect(screen.getByText('MH-77')).toBeTruthy();

    jest.mocked(ImagePicker.launchCameraAsync).mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/big.jpg', width: 4000, height: 3000 }],
    });
    fireEvent.press(screen.getByText('Take a photo'));

    expect(await screen.findByText('PUC certificate.jpg')).toBeTruthy();
    expect(screen.getByText('Saved on this phone, not sent yet')).toBeTruthy();
    expect(await mockStore.counts()).toEqual({ unsent: 2, needsAttention: 0 });
  });

  it('says what to do when the camera is not allowed', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    await addPuc();
    jest
      .mocked(ImagePicker.requestCameraPermissionsAsync)
      .mockResolvedValueOnce({ granted: false } as ImagePicker.CameraPermissionResponse);
    fireEvent.press(screen.getByText('Take a photo'));
    await screen.findByText('Take a photo');
    expect(alert).toHaveBeenCalledWith('Not added', expect.stringContaining('Allow the camera'));
  });

  it('asks for the end date of a policy, and saves nothing without it', async () => {
    fireEvent.press(screen.getByText('Add a paper'));
    fireEvent.press(await screen.findByText('Insurance policy'));
    fireEvent.press(await screen.findByText('Save'));
    expect(await screen.findByText('Add the end date')).toBeTruthy();
    expect((await mockStore.counts()).unsent).toBe(0);
  });

  const share = (uri = 'content://com.whatsapp.provider.media/item/7') =>
    act(() =>
      navigation.navigate('Shared', { uri, name: 'From agent.pdf', type: 'application/pdf' }),
    );

  it('adds a file another app shared, with a new paper', async () => {
    share();
    fireEvent.press(await screen.findByText('A new paper'));
    fireEvent.press(await screen.findByText('PUC certificate'));
    expect(await screen.findByText('From agent.pdf is added with this paper.')).toBeTruthy();
    fireEvent.press(screen.getByText('Save'));
    await screen.findByText('Does not expire');
    expect(await screen.findByText('From agent.pdf')).toBeTruthy();
    expect((await mockStore.counts()).unsent).toBe(2);
  });

  it('adds it with a new service, or to a paper that is there', async () => {
    share();
    fireEvent.press(await screen.findByText('A new service'));
    fireEvent.changeText(await screen.findByTestId('odometer'), '12500');
    fireEvent.changeText(screen.getByTestId('totalCost'), '900');
    fireEvent.press(screen.getByText('Save'));
    expect(await screen.findByText('From agent.pdf')).toBeTruthy();

    await addPucFromStore();
    share('content://com.google.android.gm/8');
    fireEvent.press(await screen.findByText('PUC certificate'));
    await screen.findByText('Does not expire');
    const [paper] = await mockStore.listPapers(VEHICLE_ID);
    expect(await mockStore.files.list(paper!.id)).toHaveLength(1);
  });

  it('keeps the paper when its file cannot be stored', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    share();
    fireEvent.press(await screen.findByText('A new paper'));
    fireEvent.press(await screen.findByText('PUC certificate'));
    jest.spyOn(mockStore.files, 'add').mockRejectedValueOnce(new Error('disk full'));
    fireEvent.press(await screen.findByText('Save'));
    await screen.findByText('Does not expire');
    expect(alert).toHaveBeenCalledWith('File not added', expect.any(String));
    expect(await mockStore.listPapers(VEHICLE_ID)).toHaveLength(1);
  });

  it('says why a file cannot be added', async () => {
    share('file:///data/secret.pdf');
    expect(await screen.findByText(/could not be read/)).toBeTruthy();
    expect(screen.queryByText('A new paper')).toBeNull();
  });
});

async function addPucFromStore() {
  await mockStore.papers.add('66666666-6666-4666-8666-666666666666', VEHICLE_ID, {
    kind: 'puc',
    provider: null,
    number: null,
    startDate: null,
    endDate: null,
    notes: null,
    details: {},
  });
  await act(() => mockClient.invalidateQueries());
}
