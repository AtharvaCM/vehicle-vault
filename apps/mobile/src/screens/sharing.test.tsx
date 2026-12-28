import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { type VehicleInvite, type VehicleMember, VehicleRole } from '@vehicle-vault/shared';
import { Alert, Share } from 'react-native';

import { Text } from '../components/Text';
import { ApiError, OfflineError } from '../lib/api/errors';
import type { RequestOptions } from '../lib/api/request';
import type { RootParams } from '../navigation/types';
import { SharingScreen } from './SharingScreen';

const VEHICLE = '11111111-1111-4111-8111-111111111111';
const ASHA = '22222222-2222-4222-8222-222222222222';
const PRIYA = '33333333-3333-4333-8333-333333333333';
const INVITE = '44444444-4444-4444-8444-444444444444';
const LINK = 'https://app.test/vehicle-invites/token';

const mockCall = jest.fn<Promise<unknown>, [string, RequestOptions?]>();
const mockSync = jest.fn(async () => undefined);
let mockVehicle: object | null;
const mockAccount = { client: { call: mockCall } };
jest.mock('../state/account', () => ({
  useVehicle: () => ({ data: mockVehicle }),
  useSync: () => ({ account: mockAccount, sync: mockSync }),
}));

const person = (id: string, name: string, role: VehicleRole, isSelf: boolean): VehicleMember => ({
  id,
  vehicleId: VEHICLE,
  userId: id,
  role,
  email: `${name.toLowerCase()}@example.test`,
  name,
  createdAt: '2026-08-01T00:00:00.000Z',
  isSelf,
});
const invite = (email: string, status: VehicleInvite['status'] = 'pending'): VehicleInvite => ({
  id: INVITE,
  vehicleId: VEHICLE,
  email,
  role: VehicleRole.Viewer,
  status,
  expiresAt: '2027-01-04T06:00:00.000Z',
  acceptedAt: null,
  revokedAt: null,
  declinedAt: null,
  invitedByUserId: ASHA,
  createdAt: '2026-12-28T06:00:00.000Z',
});

const Stack = createNativeStackNavigator<RootParams>();
const path = (rest: string) => `/vehicles/${VEHICLE}/${rest}`;

describe('Sharing', () => {
  let people: VehicleMember[];
  let invites: VehicleInvite[];
  /** What a change answers; the lists answer for themselves. */
  let answer: () => unknown;
  let client: QueryClient;

  beforeEach(() => {
    jest.clearAllMocks();
    people = [
      person(ASHA, 'Asha', VehicleRole.Owner, true),
      person(PRIYA, 'Priya', VehicleRole.Viewer, false),
    ];
    invites = [];
    answer = () => undefined;
    mockCall.mockImplementation(async (to, options) => {
      if (options?.method) return answer();
      return to.endsWith('/members') ? people : invites;
    });
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
    jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
  });
  afterEach(() => client.clear());

  const open = (role: VehicleRole = VehicleRole.Owner) => {
    client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
    mockVehicle = { id: VEHICLE, make: 'Hyundai', model: 'Creta', role, accessLost: false };
    render(
      <QueryClientProvider client={client}>
        <NavigationContainer
          initialState={{
            index: 1,
            routes: [{ name: 'Tabs' }, { name: 'Sharing', params: { vehicleId: VEHICLE } }],
          }}
        >
          <Stack.Navigator>
            <Stack.Screen name="Tabs">{() => <Text>The garage</Text>}</Stack.Screen>
            <Stack.Screen name="Sharing" component={SharingScreen} />
          </Stack.Navigator>
        </NavigationContainer>
      </QueryClientProvider>,
    );
  };
  const changes = () => mockCall.mock.calls.filter(([, options]) => options?.method);
  /** Presses the last button of the question on screen, the one that goes ahead. */
  const goAhead = async () => {
    const buttons = jest.mocked(Alert.alert).mock.calls.at(-1)![2]!;
    await act(async () => buttons.at(-1)!.onPress!());
  };

  it('invites someone, says no email went out, and hands over the link', async () => {
    open();
    fireEvent.changeText(await screen.findByTestId('invite-email'), 'not an address');
    fireEvent.press(screen.getByText('Invite'));
    expect(await screen.findByText('Enter their email address.')).toBeTruthy();
    expect(changes()).toEqual([]);

    answer = () => {
      invites = [invite('kiran@example.test')];
      return { invite: invites[0], acceptUrl: LINK, emailSent: false };
    };
    fireEvent.changeText(screen.getByTestId('invite-email'), ' kiran@example.test ');
    fireEvent.press(screen.getAllByRole('radio', { name: 'Can edit' }).at(-1)!);
    fireEvent.press(screen.getByText('Invite'));
    expect(await screen.findByText(/No email went out/)).toBeTruthy();
    expect(changes()).toEqual([
      [
        path('invites'),
        { method: 'POST', body: { email: 'kiran@example.test', role: VehicleRole.Editor } },
      ],
    ]);
    expect(await screen.findByText('kiran@example.test')).toBeTruthy();

    fireEvent.press(screen.getByText('Send the link'));
    expect(Share.share).toHaveBeenCalledWith({
      message: `Join my vehicle on Vehicle Vault: ${LINK}`,
    });
  });

  it('keeps the address when the invite was refused, and says why', async () => {
    open();
    fireEvent.changeText(await screen.findByTestId('invite-email'), 'priya@example.test');
    answer = () => {
      throw new ApiError(409, 'That user already has access to this vehicle.');
    };
    fireEvent.press(screen.getByText('Invite'));
    expect(await screen.findByText('That user already has access to this vehicle.')).toBeTruthy();
    expect(screen.getByTestId('invite-email').props.value).toBe('priya@example.test');
  });

  it('sends a waiting invite a new link, or cancels it', async () => {
    invites = [
      invite('kiran@example.test'),
      { ...invite('old@example.test', 'revoked'), id: ASHA },
    ];
    open();
    expect(await screen.findByText('Invited · Can view · Ends 4 Jan 2027')).toBeTruthy();
    expect(screen.queryByText('old@example.test')).toBeNull();

    answer = () => ({ invite: invites[0], acceptUrl: LINK, emailSent: false });
    fireEvent.press(screen.getByText('Send a new link'));
    await waitFor(() => expect(Share.share).toHaveBeenCalledTimes(1));
    expect(changes()).toEqual([[path(`invites/${INVITE}/resend`), { method: 'POST' }]]);

    answer = () => {
      invites = [];
    };
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Cancel invite' })).toBeEnabled(),
    );
    fireEvent.press(screen.getByText('Cancel invite'));
    await waitFor(() => expect(screen.queryByText('kiran@example.test')).toBeNull());
    expect(changes().at(-1)).toEqual([path(`invites/${INVITE}`), { method: 'DELETE' }]);
  });

  it('changes what someone can do, and removes them once sure', async () => {
    open();
    await screen.findByText('Priya');
    answer = () => {
      people = [people[0]!, person(PRIYA, 'Priya', VehicleRole.Editor, false)];
      return people[1];
    };
    // The first is Priya's; the other is the invite's.
    fireEvent.press(screen.getAllByRole('radio', { name: 'Can edit' })[0]!);
    expect(await screen.findByText('Can also log services, fuel and papers.')).toBeTruthy();
    expect(changes()).toEqual([
      [path(`members/${PRIYA}`), { method: 'PATCH', body: { role: VehicleRole.Editor } }],
    ]);

    answer = () => {
      people = [people[0]!];
    };
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remove Priya' })).toBeEnabled());
    fireEvent.press(screen.getByText('Remove Priya'));
    expect(changes()).toHaveLength(1);
    await goAhead();
    await waitFor(() => expect(screen.queryByText('Priya')).toBeNull());
    expect(changes().at(-1)).toEqual([path(`members/${PRIYA}`), { method: 'DELETE' }]);
  });

  it('lets someone it is shared with see who else, and leave', async () => {
    people = [
      person(ASHA, 'Asha', VehicleRole.Owner, false),
      person(PRIYA, 'Priya', VehicleRole.Viewer, true),
    ];
    open(VehicleRole.Viewer);
    expect(await screen.findByText('Priya (you)')).toBeTruthy();
    expect(screen.getByText('Owner')).toBeTruthy();
    expect(screen.queryByText('Invite someone')).toBeNull();
    expect(screen.queryByText(/Remove/)).toBeNull();
    // The server refuses the invites to anyone but the owner.
    expect(mockCall).not.toHaveBeenCalledWith(path('invites'));

    fireEvent.press(screen.getByText('Leave this vehicle'));
    expect(changes()).toEqual([]);
    await goAhead();
    expect(await screen.findByText('The garage')).toBeTruthy();
    expect(changes()).toEqual([[path(`members/${PRIYA}`), { method: 'DELETE' }]]);
    expect(mockSync).toHaveBeenCalled();
  });

  it('says there is no signal, and tries again', async () => {
    const online = mockCall.getMockImplementation()!;
    mockCall.mockRejectedValue(new OfflineError());
    open();
    expect(await screen.findByText(/No connection/)).toBeTruthy();
    expect(screen.queryByText('Invite someone')).toBeNull();
    mockCall.mockImplementation(online);
    fireEvent.press(screen.getByText('Try again'));
    expect(await screen.findByText('Priya')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(/No connection/)).toBeNull());
  });
});
