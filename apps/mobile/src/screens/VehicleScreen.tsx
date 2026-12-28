import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FuelType, VehicleRole } from '@vehicle-vault/shared';
import { useEffect } from 'react';
import { FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Button } from '../components/Button';
import { Icon } from '../components/Icon';
import { ListRow } from '../components/ListRow';
import { NumberPlate } from '../components/NumberPlate';
import { Text } from '../components/Text';
import { usePalette } from '../components/theme';
import { canEdit } from '../lib/access';
import type { LocalFuelLog } from '../lib/db/fuelLogRow';
import { costs, costsSummary } from '../lib/costs';
import { remindersSummary } from '../lib/due';
import { economyOf, economyWords } from '../lib/economy';
import { kilometres, money, quantity, quantityUnit, shortDate, vehicleName } from '../lib/format';
import { papersSummary } from '../lib/papers';
import { servicesSummary } from '../lib/services';
import { ROLES } from '../lib/sharing';
import type { RootParams } from '../navigation/types';
import {
  useFuelLogs,
  usePapers,
  useReminders,
  useServices,
  useSync,
  useVehicle,
} from '../state/account';
import { recordStatus, UNSENT } from './recordStatus';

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
  const { data: papers } = usePapers(vehicleId);
  const { data: reminders } = useReminders(vehicleId);
  const { data: services } = useServices(vehicleId);

  const isEditable = Boolean(vehicle && canEdit(vehicle));
  useEffect(() => {
    navigation.setOptions({
      headerRight: isEditable
        ? () => (
            <Pressable
              accessibilityRole="button"
              hitSlop={12}
              onPress={() => navigation.navigate('EditVehicle', { vehicleId })}
            >
              <Text variant="strong" tone="brand">
                Edit
              </Text>
            </Pressable>
          )
        : undefined,
    });
  }, [navigation, vehicleId, isEditable]);

  if (!papers || !reminders || !services || !logs || vehicle === undefined) return null;
  if (vehicle === null) {
    return (
      <View style={styles.header}>
        <Text>This vehicle was deleted, or is no longer shared with you.</Text>
      </View>
    );
  }

  // The garage sends the user here to look at a change; these say which row it is behind.
  const isWaiting = (record: { serverCopy: unknown; error: string | null }) =>
    Boolean(record.serverCopy || record.error);
  const paper = papers.find(isWaiting);
  const reminder = reminders.find(isWaiting);
  const service = services.find(isWaiting);
  const economy = economyOf(logs);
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
            {papers.length ? (
              <Button
                kind="secondary"
                icon={<Icon name="paper" size={20} color={palette.fg} />}
                onPress={() => navigation.navigate('ShowPapers', { vehicleId })}
              >
                Show papers
              </Button>
            ) : null}
            {canEdit(vehicle) ? (
              <ListRow
                title="Odometer"
                lines={[
                  { words: kilometres(vehicle.latestOdometer), tone: 'fg2' },
                  vehicle.isOdometerUnsent ? { words: UNSENT, tone: 'fg3' } : null,
                ]}
                onPress={() => navigation.navigate('Odometer', { vehicleId })}
              />
            ) : (
              <Text tone="fg2">{kilometres(vehicle.latestOdometer)}</Text>
            )}
            <ListRow
              title="Papers"
              lines={[papersSummary(papers, vehicle.fuelType), paper ? recordStatus(paper) : null]}
              onPress={() => navigation.navigate('Papers', { vehicleId })}
            />
            <ListRow
              title="Reminders"
              lines={[
                remindersSummary(reminders, vehicle.latestOdometer),
                reminder ? recordStatus(reminder) : null,
              ]}
              onPress={() => navigation.navigate('Reminders', { vehicleId })}
            />
            <ListRow
              title="Service history"
              lines={[servicesSummary(services), service ? recordStatus(service) : null]}
              onPress={() => navigation.navigate('Services', { vehicleId })}
            />
            <ListRow
              title="Full history"
              lines={[{ words: 'Search fill-ups, services and papers', tone: 'fg2' }]}
              onPress={() => navigation.navigate('History', { vehicleId })}
            />
            <ListRow
              title="Costs"
              lines={[
                {
                  words: costsSummary(costs({ fuelLogs: logs, services, papers }, new Date())),
                  tone: 'fg2',
                },
                economy.overall === null
                  ? null
                  : { words: economyWords(economy.overall, vehicle.fuelType), tone: 'fg2' },
              ]}
              onPress={() => navigation.navigate('VehicleCosts', { vehicleId })}
            />
            {vehicle.accessLost ? null : (
              <ListRow
                title="Sharing"
                lines={[
                  {
                    words:
                      vehicle.role === VehicleRole.Owner
                        ? 'Invite people, and see who has access'
                        : `Shared with you · ${ROLES[vehicle.role].label}`,
                    tone: 'fg2',
                  },
                ]}
                onPress={() => navigation.navigate('Sharing', { vehicleId })}
              />
            )}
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
            economy={economy.byLog.get(item.id)}
            fuelType={vehicle.fuelType}
            // One that was never sent can still be opened, to throw it away.
            onPress={
              canEdit(vehicle) || item.isUnsent
                ? () => navigation.navigate('Fuel', { vehicleId, fuelLogId: item.id })
                : undefined
            }
          />
        )}
      />
      {canEdit(vehicle) ? (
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

function FuelRow({
  log,
  economy,
  fuelType,
  onPress,
}: {
  log: LocalFuelLog;
  /** Since the last full tank, if this fill can tell. */
  economy?: number;
  fuelType: FuelType;
  onPress?: () => void;
}) {
  const palette = usePalette();
  const status = recordStatus(log);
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
      {economy === undefined ? null : (
        <Text variant="small" tone="fg3">
          {economyWords(economy, fuelType)}
        </Text>
      )}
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
