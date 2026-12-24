import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import type { WidgetConfigurationScreenProps } from 'react-native-android-widget';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { VehicleRow } from '../components/VehicleRow';
import { renderFuelWidget } from './FuelWidget';
import { chooseVehicle, type WidgetVehicle, widgetVehicles } from './widgetData';

/** Opens when the widget is placed, and again from its Reconfigure button. */
export function WidgetSetupScreen({
  widgetInfo,
  renderWidget,
  setResult,
}: WidgetConfigurationScreenProps) {
  const [vehicles, setVehicles] = useState<WidgetVehicle[] | null | undefined>();
  useEffect(() => void widgetVehicles().then(setVehicles), []);

  const choose = async (vehicle: WidgetVehicle) => {
    await chooseVehicle(widgetInfo.widgetId, vehicle.id);
    renderWidget(renderFuelWidget({ state: 'vehicle', vehicle }, widgetInfo));
    setResult('ok');
  };

  return (
    <SafeAreaProvider>
      <StatusBar style="auto" />
      {vehicles === undefined ? null : (
        <Screen padTop>
          <Text variant="title" accessibilityRole="header">
            {vehicles?.length ? 'Which vehicle is this widget for?' : 'No vehicle to show yet'}
          </Text>
          {vehicles?.length ? null : (
            <Text tone="fg2">
              {vehicles
                ? 'Add a vehicle on the Vehicle Vault website, open the app once, then add this widget again.'
                : 'Open Vehicle Vault and sign in, then add this widget again.'}
            </Text>
          )}
          {vehicles?.map((vehicle) => (
            <VehicleRow
              key={vehicle.id}
              name={vehicle.name}
              registration={vehicle.registration}
              fuelType={vehicle.fuelType}
              onPress={() => void choose(vehicle)}
            />
          ))}
          <Button kind="secondary" onPress={() => setResult('cancel')}>
            Cancel
          </Button>
        </Screen>
      )}
    </SafeAreaProvider>
  );
}
