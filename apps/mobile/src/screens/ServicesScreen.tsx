import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { RefreshControl, View } from 'react-native';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { ListRow } from '../components/ListRow';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { usePalette } from '../components/theme';
import { canEdit } from '../lib/access';
import { SERVICE_NAMES, serviceLine } from '../lib/services';
import type { RootParams } from '../navigation/types';
import { useServices, useSync, useVehicle } from '../state/account';
import { recordStatus } from './recordStatus';

/** What was done to a vehicle, latest first. */
export function ServicesScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParams, 'Services'>) {
  const { vehicleId } = route.params;
  const palette = usePalette();
  const { isSyncing, sync } = useSync();
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: services } = useServices(vehicleId);
  if (vehicle === undefined || services === undefined) return null;
  if (vehicle === null) {
    return (
      <Screen>
        <Text>This vehicle was deleted, or is no longer shared with you.</Text>
      </Screen>
    );
  }

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={() => void sync()} />}
      footer={
        canEdit(vehicle) ? (
          <Button
            icon={<Icon name="plus" size={20} color={palette.onBrand} />}
            onPress={() => navigation.navigate('ServiceForm', { vehicleId })}
          >
            Add a service
          </Button>
        ) : undefined
      }
    >
      <View style={{ gap: 8 }}>
        <Text variant="title" accessibilityRole="header">
          Service history
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>
      {services.length === 0 ? <Text tone="fg2">No services yet.</Text> : null}
      {services.map((service) => (
        <ListRow
          key={service.id}
          title={SERVICE_NAMES[service.category]}
          lines={[
            { words: serviceLine(service), tone: 'fg2' },
            service.workshop ? { words: service.workshop, tone: 'fg3' } : null,
            service.details.isDraft ? { words: 'Draft, not confirmed yet', tone: 'soon' } : null,
            recordStatus(service),
          ]}
          onPress={() => navigation.navigate('Service', { serviceId: service.id })}
        />
      ))}
    </Screen>
  );
}
