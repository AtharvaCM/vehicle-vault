import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import { RefreshControl, SectionList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Choice } from '../components/Choice';
import { Field } from '../components/Field';
import { ListRow } from '../components/ListRow';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { canEdit } from '../lib/access';
import { shortDate } from '../lib/format';
import {
  byMonth,
  type HistoryEntry,
  type HistoryKind,
  historyOf,
  searchHistory,
} from '../lib/history';
import type { RootParams } from '../navigation/types';
import { useFuelLogs, usePapers, useServices, useSync, useVehicle } from '../state/account';
import { recordStatus } from './recordStatus';

const KINDS: { value: HistoryKind | 'all'; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'fuel', label: 'Fuel' },
  { value: 'service', label: 'Services' },
  { value: 'paper', label: 'Papers' },
];

/** Everything about one vehicle in the order it happened, to look something up in. */
export function HistoryScreen({
  route,
  navigation,
}: NativeStackScreenProps<RootParams, 'History'>) {
  const { vehicleId } = route.params;
  const insets = useSafeAreaInsets();
  const { isSyncing, sync } = useSync();
  const { data: vehicle } = useVehicle(vehicleId);
  const { data: fuelLogs } = useFuelLogs(vehicleId);
  const { data: services } = useServices(vehicleId);
  const { data: papers } = usePapers(vehicleId);
  const [typed, setTyped] = useState('');
  const [kind, setKind] = useState<HistoryKind | 'all'>('all');

  const fuelType = vehicle?.fuelType;
  const entries = useMemo(
    () =>
      fuelType && fuelLogs && services && papers
        ? historyOf({ fuelLogs, services, papers }, fuelType)
        : null,
    [fuelLogs, services, papers, fuelType],
  );
  const months = useMemo(
    () => (entries ? byMonth(searchHistory(entries, typed, kind)) : []),
    [entries, typed, kind],
  );

  if (vehicle === null) {
    return (
      <Screen>
        <Text>This vehicle was deleted, or is no longer shared with you.</Text>
      </Screen>
    );
  }
  if (!vehicle || !entries) return null;

  const open = ({ kind: opened, id, record }: HistoryEntry) => {
    if (opened === 'service') return () => navigation.navigate('Service', { serviceId: id });
    if (opened === 'paper') return () => navigation.navigate('Paper', { paperId: id });
    return canEdit(vehicle) || record.isUnsent
      ? () => navigation.navigate('Fuel', { vehicleId, fuelLogId: id })
      : undefined;
  };

  return (
    <SectionList
      sections={months}
      keyExtractor={({ kind: of, id }) => `${of}/${id}`}
      stickySectionHeadersEnabled={false}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={() => void sync()} />}
      contentContainerStyle={{ padding: 16, paddingBottom: insets.bottom + 16, gap: 8 }}
      ListHeaderComponent={
        <View style={styles.header}>
          <Text variant="title" accessibilityRole="header">
            Full history
          </Text>
          <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
          <Field
            label="Search"
            hint="A workshop, a part, a pump, a policy number, a month"
            autoCorrect={false}
            autoCapitalize="none"
            returnKeyType="search"
            value={typed}
            onChangeText={setTyped}
            testID="search"
          />
          <Choice label="Show" options={KINDS} value={kind} onChange={setKind} />
        </View>
      }
      ListEmptyComponent={
        <Text tone="fg2">{entries.length ? 'Nothing matches.' : 'Nothing here yet.'}</Text>
      }
      renderSectionHeader={({ section }) => (
        <Text variant="heading" accessibilityRole="header" style={styles.month}>
          {section.title}
        </Text>
      )}
      renderItem={({ item }) => (
        <ListRow
          title={item.title}
          lines={[
            {
              words: [item.date && shortDate(item.date), item.details].filter(Boolean).join(' · '),
              tone: 'fg2',
            },
            item.place ? { words: item.place, tone: 'fg3' } : null,
            item.isDraft ? { words: 'Draft, not confirmed yet', tone: 'soon' } : null,
            recordStatus(item.record),
          ]}
          onPress={open(item)}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  header: { gap: 12 },
  month: { marginTop: 8 },
});
