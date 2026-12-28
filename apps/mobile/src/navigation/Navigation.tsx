import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import {
  DarkTheme,
  DefaultTheme,
  type LinkingOptions,
  NavigationContainer,
  type Theme,
} from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as SplashScreen from 'expo-splash-screen';
import { Linking } from 'react-native';

import { Icon } from '../components/Icon';
import { fonts, useIsDark, usePalette } from '../components/theme';
import { onAlertTapped, openedAlertUrl } from '../lib/alerts';
import { AccountScreen } from '../screens/AccountScreen';
import { AddVehicleScreen } from '../screens/AddVehicleScreen';
import { CostsScreen, VehicleCostsScreen } from '../screens/CostsScreen';
import { DeleteAccountScreen } from '../screens/DeleteAccountScreen';
import { EditVehicleScreen } from '../screens/EditVehicleScreen';
import { FuelScreen } from '../screens/FuelScreen';
import { GarageScreen } from '../screens/GarageScreen';
import { HistoryScreen } from '../screens/HistoryScreen';
import { OdometerScreen } from '../screens/OdometerScreen';
import { PaperFormScreen } from '../screens/PaperFormScreen';
import { PaperScreen } from '../screens/PaperScreen';
import { PapersScreen } from '../screens/PapersScreen';
import { ReminderFormScreen } from '../screens/ReminderFormScreen';
import { ReminderScreen } from '../screens/ReminderScreen';
import { RemindersScreen } from '../screens/RemindersScreen';
import { ServiceFormScreen } from '../screens/ServiceFormScreen';
import { ServiceScreen } from '../screens/ServiceScreen';
import { ServicesScreen } from '../screens/ServicesScreen';
import { SharedScreen } from '../screens/SharedScreen';
import { SharingScreen } from '../screens/SharingScreen';
import { ShowPapersScreen } from '../screens/ShowPapersScreen';
import { SignInScreen } from '../screens/SignInScreen';
import { UpcomingScreen } from '../screens/UpcomingScreen';
import { VehicleScreen } from '../screens/VehicleScreen';
import { useAccountState } from '../state/account';
import type { RootParams, TabParams } from './types';

const Stack = createNativeStackNavigator<RootParams>();
const Tabs = createBottomTabNavigator<TabParams>();

const linking: LinkingOptions<RootParams> = {
  prefixes: ['vehiclevault://'],
  config: {
    // Under a form opened from the widget, so that Back lands in the app.
    initialRouteName: 'Tabs',
    screens: {
      Tabs: { screens: { Garage: '', Upcoming: 'upcoming', Costs: 'costs', Account: 'account' } },
      Fuel: 'fuel/new',
      Paper: 'paper/:paperId',
      Reminder: 'reminder/:reminderId',
      ShowPapers: 'show-papers',
      Shared: 'shared',
    },
  },
  // A tapped alert carries a link of its own, beside the ones Android hands over.
  getInitialURL: async () => openedAlertUrl() ?? (await Linking.getInitialURL()),
  subscribe: (open) => {
    const links = Linking.addEventListener('url', ({ url }) => open(url));
    const stopAlerts = onAlertTapped(open);
    return () => {
      links.remove();
      stopAlerts();
    };
  },
};

export function Navigation() {
  const { status } = useAccountState();
  const palette = usePalette();
  const isDark = useIsDark();

  // The splash screen is still up; it goes when there is something to show.
  if (status === 'loading') return null;

  const base = isDark ? DarkTheme : DefaultTheme;
  const theme: Theme = {
    ...base,
    colors: {
      ...base.colors,
      primary: palette.brand,
      background: palette.page,
      card: palette.card,
      text: palette.fg,
      border: palette.line,
    },
  };

  return (
    <NavigationContainer
      theme={theme}
      linking={linking}
      onReady={() => void SplashScreen.hideAsync()}
    >
      <Stack.Navigator screenOptions={{ headerTitleStyle: { fontFamily: fonts.semibold } }}>
        {status === 'signed-out' ? (
          <Stack.Screen name="SignIn" component={SignInScreen} options={{ headerShown: false }} />
        ) : (
          <>
            <Stack.Screen name="Tabs" component={TabScreens} options={{ headerShown: false }} />
            <Stack.Screen name="Vehicle" component={VehicleScreen} options={{ title: '' }} />
            <Stack.Screen
              name="AddVehicle"
              component={AddVehicleScreen}
              options={{ title: 'Add a vehicle' }}
            />
            <Stack.Screen
              name="EditVehicle"
              component={EditVehicleScreen}
              options={{ title: 'Vehicle details' }}
            />
            <Stack.Screen name="Sharing" component={SharingScreen} options={{ title: '' }} />
            <Stack.Screen
              name="DeleteAccount"
              component={DeleteAccountScreen}
              options={{ title: '' }}
            />
            <Stack.Screen name="History" component={HistoryScreen} options={{ title: '' }} />
            <Stack.Screen
              name="Odometer"
              component={OdometerScreen}
              options={{ title: 'Update odometer' }}
            />
            <Stack.Screen
              name="VehicleCosts"
              component={VehicleCostsScreen}
              options={{ title: '' }}
            />
            <Stack.Screen name="Papers" component={PapersScreen} options={{ title: '' }} />
            <Stack.Screen name="Paper" component={PaperScreen} options={{ title: '' }} />
            <Stack.Screen
              name="ShowPapers"
              component={ShowPapersScreen}
              // The papers are the only thing on screen while someone looks at them.
              options={{ headerShown: false, animation: 'fade_from_bottom' }}
            />
            <Stack.Screen name="PaperForm" component={PaperFormScreen} options={{ title: '' }} />
            <Stack.Screen name="Reminders" component={RemindersScreen} options={{ title: '' }} />
            <Stack.Screen name="Reminder" component={ReminderScreen} options={{ title: '' }} />
            <Stack.Screen
              name="ReminderForm"
              component={ReminderFormScreen}
              options={{ title: '' }}
            />
            <Stack.Screen name="Services" component={ServicesScreen} options={{ title: '' }} />
            <Stack.Screen name="Service" component={ServiceScreen} options={{ title: '' }} />
            <Stack.Screen
              name="ServiceForm"
              component={ServiceFormScreen}
              options={{ title: '' }}
            />
            <Stack.Screen name="Fuel" component={FuelScreen} options={{ title: '' }} />
            <Stack.Screen
              name="Shared"
              component={SharedScreen}
              options={{ title: 'Add a file' }}
            />
          </>
        )}
      </Stack.Navigator>
    </NavigationContainer>
  );
}

function TabScreens() {
  const palette = usePalette();
  return (
    <Tabs.Navigator
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: palette.brand,
        tabBarInactiveTintColor: palette.fg3,
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12 },
      }}
    >
      <Tabs.Screen
        name="Garage"
        component={GarageScreen}
        options={{ tabBarIcon: ({ color }) => <Icon name="car" color={color} /> }}
      />
      <Tabs.Screen
        name="Upcoming"
        component={UpcomingScreen}
        options={{ tabBarIcon: ({ color }) => <Icon name="calendar" color={color} /> }}
      />
      <Tabs.Screen
        name="Costs"
        component={CostsScreen}
        options={{ tabBarIcon: ({ color }) => <Icon name="rupee" color={color} /> }}
      />
      <Tabs.Screen
        name="Account"
        component={AccountScreen}
        options={{ tabBarIcon: ({ color }) => <Icon name="user" color={color} /> }}
      />
    </Tabs.Navigator>
  );
}
