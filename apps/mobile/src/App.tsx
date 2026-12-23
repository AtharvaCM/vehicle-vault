import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Navigation } from './navigation/Navigation';
import { AccountProvider } from './state/account';

void SplashScreen.preventAutoHideAsync();

export function App() {
  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      <AccountProvider>
        <Navigation />
      </AccountProvider>
    </SafeAreaProvider>
  );
}
