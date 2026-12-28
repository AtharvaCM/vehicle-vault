import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import type { AccountDeletionCheck } from '@vehicle-vault/shared';
import { Alert } from 'react-native';

import { Text } from '../components/Text';
import { ApiError, OfflineError } from '../lib/api/errors';
import { authApi } from '../lib/auth/authApi';
import type { RootParams } from '../navigation/types';
import { DeleteAccountScreen } from './DeleteAccountScreen';
import { SignInScreen } from './SignInScreen';

const mockCall = jest.fn<Promise<unknown>, [string]>();
const mockDeleteAccount = jest.fn<Promise<void>, [string?]>();
const mockAccount = { user: { email: 'asha@example.test' }, client: { call: mockCall } };
let mockUnsent = 0;
jest.mock('../state/account', () => ({
  useAccountState: () => ({ deleteAccount: mockDeleteAccount, endedMessage: null }),
  useSync: () => ({ account: mockAccount }),
  useSyncStatus: () => ({ data: { unsent: mockUnsent, onlyFillUps: true } }),
}));
jest.mock('../lib/auth/authApi', () => ({ authApi: { requestPasswordReset: jest.fn() } }));
jest.mock('../lib/auth/google', () => ({ isGoogleAvailable: false }));

const Stack = createNativeStackNavigator<RootParams>();
const nothingInTheWay: AccountDeletionCheck = {
  hasPassword: true,
  needsFreshSignIn: false,
  vehicleCount: 2,
  fileCount: 1,
  sharedVehicles: [],
};

let client: QueryClient;
const open = (check: Partial<AccountDeletionCheck> = {}) => {
  mockCall.mockResolvedValue({ ...nothingInTheWay, ...check });
  client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity, retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <NavigationContainer>
        <Stack.Navigator>
          <Stack.Screen name="DeleteAccount" component={DeleteAccountScreen} />
          <Stack.Screen name="Sharing">
            {({ route }) => <Text>{`Sharing ${route.params.vehicleId}`}</Text>}
          </Stack.Screen>
        </Stack.Navigator>
      </NavigationContainer>
    </QueryClientProvider>,
  );
};

beforeEach(() => {
  jest.clearAllMocks();
  mockUnsent = 0;
  jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
});
afterEach(() => client?.clear());

describe('Delete account', () => {
  it('says what goes, asks for the password and once more, and says why it was refused', async () => {
    mockUnsent = 1;
    open();
    expect(await screen.findByText(/removes 2 vehicles .* 1 stored file,/)).toBeTruthy();
    expect(screen.getByText(/1 fill-up on this phone, not sent yet/)).toBeTruthy();
    fireEvent.press(screen.getByText('Delete my account'));
    expect(await screen.findByText('Enter your password to confirm.')).toBeTruthy();
    expect(Alert.alert).not.toHaveBeenCalled();

    fireEvent.changeText(screen.getByTestId('delete-password'), 'a-password');
    fireEvent.press(screen.getByText('Delete my account'));
    expect(mockDeleteAccount).not.toHaveBeenCalled();
    mockDeleteAccount.mockRejectedValue(new ApiError(400, 'Your password is not right.'));
    const buttons = jest.mocked(Alert.alert).mock.calls[0]![2]!;
    await act(async () => buttons.at(-1)!.onPress!());
    expect(mockDeleteAccount).toHaveBeenCalledWith('a-password');
    expect(screen.getByText('Not deleted. Your password is not right.')).toBeTruthy();
  });

  it('sends the user to stop sharing a vehicle others use first', async () => {
    open({ sharedVehicles: [{ id: 'v1', label: 'Office scooter', otherMembers: 1 }] });
    expect(await screen.findByText('Shared with 1 person')).toBeTruthy();
    expect(screen.queryByText('Delete my account')).toBeNull();
    fireEvent.press(screen.getByText('Office scooter'));
    expect(await screen.findByText('Sharing v1')).toBeTruthy();
  });

  it('asks an account with no password for a new sign-in', async () => {
    open({ hasPassword: false, needsFreshSignIn: true });
    expect(await screen.findByText(/within 15 minutes/)).toBeTruthy();
    expect(screen.queryByText('Delete my account')).toBeNull();
  });
});

describe('Forgot password', () => {
  it('asks for a link, and does not say whether there is an account', async () => {
    render(<SignInScreen />);
    fireEvent.changeText(screen.getByTestId('email'), 'asha@example.test');
    fireEvent.press(screen.getByText('Forgot your password?'));
    // The address typed to sign in comes along.
    expect(screen.getByTestId('reset-email').props.value).toBe('asha@example.test');

    const ask = jest.mocked(authApi.requestPasswordReset);
    ask.mockRejectedValueOnce(new OfflineError());
    fireEvent.press(screen.getByText('Email me a link'));
    expect(await screen.findByText(/No connection/)).toBeTruthy();
    ask.mockResolvedValueOnce(undefined);
    fireEvent.press(screen.getByText('Email me a link'));
    expect(await screen.findByText(/^If asha@example.test has an account/)).toBeTruthy();
    expect(ask).toHaveBeenLastCalledWith('asha@example.test');

    fireEvent.press(screen.getByText('Back to sign in'));
    expect(screen.getByText('Sign in')).toBeTruthy();
  });
});
