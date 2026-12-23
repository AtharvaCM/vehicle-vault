import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FuelType } from '@vehicle-vault/shared';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { NumberPlate } from '../components/NumberPlate';
import { Text } from '../components/Text';
import { usePalette } from '../components/theme';
import { canAddFuel } from '../lib/access';
import type { LocalFuelLog } from '../lib/db/fuelLogRow';
import { kilometres, money, quantity, quantityUnit, shortDate, vehicleName } from '../lib/format';
import type { RootParams } from '../navigation/types';
import { useFuelLogs, useSync, useVehicle } from '../state/account';

export function VehicleScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParams, 'Vehicle'>) {
  const { vehicleId } = route.params;
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const { isSyncing, sync } = useSync();
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: logs } = useFuelLogs(vehicleId);

  if (vehicle === undefined || logs === undefined) return null;
  if (vehicle === null) {
    return (
      <View style={styles.header}>
        <Text>This vehicle was deleted, or is no longer shared with you.</Text>
      </View>
    );
  }

  const isElectric = vehicle.fuelType === FuelType.Electric;

  return (
    <View style={styles.fill}>
      <FlatList
        data={logs}
        keyExtractor={(log) => log.id}
        refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={() => void sync()} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <Text variant="title" accessibilityRole="header">
              {vehicleName(vehicle)}
            </Text>
            <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
            <Text tone="fg2">{kilometres(vehicle.latestOdometer)}</Text>
          </View>
        }
        ListEmptyComponent={
          <Text tone="fg2" style={styles.empty}>
            {isElectric ? 'No charges yet.' : 'No fill-ups yet.'}
          </Text>
        }
        renderItem={({ item }) => (
          <FuelRow
            log={item}
            fuelType={vehicle.fuelType}
            // One that was never sent can still be opened, to throw it away.
            onPress={
              canAddFuel(vehicle) || item.isUnsent
                ? () => navigation.navigate('Fuel', { vehicleId, fuelLogId: item.id })
                : undefined
            }
          />
        )}
      />
      {canAddFuel(vehicle) ? (
        <View
          style={[
            styles.footer,
            {
              backgroundColor: palette.card,
              borderColor: palette.line,
              paddingBottom: insets.bottom + 12,
            },
          ]}
        >
          <Button
            icon={<Icon name="plus" size={20} color={palette.onBrand} />}
            onPress={() => navigation.navigate('Fuel', { vehicleId })}
          >
            {isElectric ? 'Add charge' : 'Add fuel'}
          </Button>
        </View>
      ) : null}
    </View>
  );
}

function statusOf(log: LocalFuelLog) {
  if (log.serverCopy)
    return { words: 'Changed in two places. Open to choose', tone: 'soon' } as const;
  if (log.error) return { words: 'Not accepted. Open to see why', tone: 'late' } as const;
  if (log.isUnsent) return { words: 'Saved on this phone, not sent yet', tone: 'fg3' } as const;
  return null;
}

function FuelRow({
  log,
  fuelType,
  onPress,
}: {
  log: LocalFuelLog;
  fuelType: FuelType;
  onPress?: () => void;
}) {
  const palette = usePalette();
  const status = statusOf(log);
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        {
          backgroundColor: pressed ? palette.brandTint : palette.card,
          borderColor: palette.lineSubtle,
        },
      ]}
    >
      <View style={styles.line}>
        <Text variant="strong">{shortDate(log.date)}</Text>
        <Text variant="strong">{money(log.totalCost)}</Text>
      </View>
      <View style={styles.line}>
        <Text variant="small" tone="fg3">
          {`${quantity(log.quantity, fuelType)} · ${money(log.price)}/${quantityUnit(fuelType)}`}
        </Text>
        <Text variant="small" tone="fg3">
          {kilometres(log.odometer)}
        </Text>
      </View>
      {status ? (
        <Text variant="small" tone={status.tone}>
          {status.words}
        </Text>
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { padding: 16, gap: 8 },
  empty: { paddingHorizontal: 16 },
  row: { paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: 1, gap: 2 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
});
