import { useNavigation } from '@react-navigation/native';
import { FuelType } from '@vehicle-vault/shared';
import { RefreshControl, View } from 'react-native';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { Notice } from '../components/Notice';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { usePalette } from '../components/theme';
import { VehicleRow } from '../components/VehicleRow';
import type { LocalVehicle } from '../lib/db/localStore';
import { shortDate, vehicleName } from '../lib/format';
import { useSync, useSyncStatus, useVehicles } from '../state/account';
import { syncMessage } from './syncMessage';

function detailOf(vehicle: LocalVehicle) {
  if (vehicle.accessLost) return 'No longer available. Has changes not sent';
  const noun = vehicle.fuelType === FuelType.Electric ? 'charge' : 'fill';
  const last = vehicle.lastFill
    ? `Last ${noun} ${shortDate(vehicle.lastFill.date)}`
    : `No ${noun}s yet`;
  return vehicle.unsentCount ? `${last} · ${vehicle.unsentCount} not sent` : last;
}

export function GarageScreen() {
  const navigation = useNavigation();
  const palette = usePalette();
  const { isSyncing, outcome, sync } = useSync();
  const { data: vehicles } = useVehicles();
  const { data: status } = useSyncStatus();
  const isFirstSync = !status?.lastSyncedAt && !vehicles?.length;

  return (
    <Screen
      padTop
      refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={() => void sync()} />}
    >
      <View style={{ gap: 4 }}>
        <Text variant="title" accessibilityRole="header">
          Garage
        </Text>
        {status ? (
          <Text variant="small" tone="fg3">
            {syncMessage({ ...status, outcome, isSyncing })}
          </Text>
        ) : null}
      </View>

      {status?.needsAttention ? (
        <Notice tone="soon">
          {status.needsAttention === 1
            ? '1 change needs you to look at it. Open its vehicle to see why.'
            : `${status.needsAttention} changes need you to look at them. Open their vehicles to see why.`}
        </Notice>
      ) : null}

      {vehicles?.map((vehicle) => (
        <VehicleRow
          key={vehicle.id}
          name={vehicleName(vehicle)}
          registration={vehicle.registrationNumber}
          fuelType={vehicle.fuelType}
          detail={detailOf(vehicle)}
          onPress={() => navigation.navigate('Vehicle', { vehicleId: vehicle.id })}
          onShowPapers={() => navigation.navigate('ShowPapers', { vehicleId: vehicle.id })}
        />
      ))}

      {vehicles?.length === 0 && !isSyncing ? (
        <Text tone="fg2">
          {isFirstSync
            ? 'Connect to the internet once to bring your vehicles here. After that, the app works offline.'
            : 'No vehicles yet.'}
        </Text>
      ) : null}

      {isFirstSync ? null : (
        <Button
          kind="secondary"
          icon={<Icon name="plus" size={20} color={palette.fg} />}
          onPress={() => navigation.navigate('AddVehicle')}
        >
          Add a vehicle
        </Button>
      )}
    </Screen>
  );
}
