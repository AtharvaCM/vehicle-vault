import { useNavigation } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FuelType } from '@vehicle-vault/shared';
import { type ReactNode } from 'react';
import { RefreshControl, StyleSheet, View } from 'react-native';

import { ListRow } from '../components/ListRow';
import { NumberPlate } from '../components/NumberPlate';
import { Screen } from '../components/Screen';
import { Text } from '../components/Text';
import { radius, usePalette } from '../components/theme';
import { type Costs, costs, costsSummary, rupees } from '../lib/costs';
import { economyOf, economyWords } from '../lib/economy';
import { vehicleName } from '../lib/format';
import type { RootParams } from '../navigation/types';
import { useSpending, useSync } from '../state/account';

type Spent = NonNullable<ReturnType<typeof useSpending>['data']>;

const ofVehicle = ({ fuelLogs, services, papers }: Spent, id: string) => ({
  fuelLogs: fuelLogs.filter(({ vehicleId }) => vehicleId === id),
  services: services.filter(({ vehicleId }) => vehicleId === id),
  papers: papers.filter(({ vehicleId }) => vehicleId === id),
});

/** The last twelve months across the garage. */
export function CostsScreen() {
  const navigation = useNavigation();
  const { isSyncing, sync } = useSync();
  const { data: spent } = useSpending();
  if (!spent) return null;
  const now = new Date();

  return (
    <Screen
      padTop
      refreshControl={<RefreshControl refreshing={isSyncing} onRefresh={() => void sync()} />}
    >
      <Text variant="title" accessibilityRole="header">
        Costs
      </Text>
      <CostsView costs={costs(spent, now)}>
        {spent.vehicles.length > 1 ? (
          <>
            <Text variant="heading" accessibilityRole="header">
              By vehicle
            </Text>
            {spent.vehicles.map((vehicle) => (
              <ListRow
                key={vehicle.id}
                title={vehicleName(vehicle)}
                lines={[
                  { words: costsSummary(costs(ofVehicle(spent, vehicle.id), now)), tone: 'fg2' },
                ]}
                onPress={() => navigation.navigate('VehicleCosts', { vehicleId: vehicle.id })}
              />
            ))}
          </>
        ) : null}
      </CostsView>
    </Screen>
  );
}

/** The last twelve months of one vehicle, and what it does on a tank. */
export function VehicleCostsScreen({ route }: NativeStackScreenProps<RootParams, 'VehicleCosts'>) {
  const { data: spent } = useSpending();
  if (!spent) return null;
  const vehicle = spent.vehicles.find(({ id }) => id === route.params.vehicleId);
  if (!vehicle) {
    return (
      <Screen>
        <Text>This vehicle was deleted, or is no longer shared with you.</Text>
      </Screen>
    );
  }
  const mine = ofVehicle(spent, vehicle.id);
  const { overall } = economyOf(mine.fuelLogs);
  const isElectric = vehicle.fuelType === FuelType.Electric;

  return (
    <Screen>
      <View style={{ gap: 8 }}>
        <Text variant="title" accessibilityRole="header">
          Costs
        </Text>
        <NumberPlate registration={vehicle.registrationNumber} fuelType={vehicle.fuelType} />
      </View>
      <CostsView costs={costs(mine, new Date())} fuelName={isElectric ? 'Charging' : 'Fuel'}>
        <Card>
          <Line
            name="Economy"
            value={overall === null ? 'Not yet' : economyWords(overall, vehicle.fuelType)}
          />
          <Text variant="small" tone="fg3">
            {overall === null
              ? `Needs two ${isElectric ? 'charges' : 'full tanks'} with their readings.`
              : 'Over every fill logged, from full tank to full tank where there are two.'}
          </Text>
        </Card>
      </CostsView>
    </Screen>
  );
}

function CostsView({
  costs: { months, total, ...split },
  fuelName = 'Fuel',
  children,
}: {
  costs: Costs;
  fuelName?: string;
  children?: ReactNode;
}) {
  const palette = usePalette();
  const most = Math.max(...months.map((month) => month.total));
  return (
    <>
      <Card>
        <Text variant="small" tone="fg3">
          Last 12 months
        </Text>
        <Text variant="title">{rupees(total)}</Text>
        <Line name={fuelName} value={rupees(split.fuel)} />
        <Line name="Services" value={rupees(split.services)} />
        <Line name="Insurance" value={rupees(split.insurance)} />
        <Text variant="small" tone="fg3">
          Insurance is spread over the days it covers. Accessories, claims and loans are counted
          only on the web.
        </Text>
      </Card>
      {children}
      {most > 0 ? (
        <>
          <Text variant="heading" accessibilityRole="header">
            By month
          </Text>
          <Card>
            {months.map((month) => (
              <View key={month.name} accessible style={styles.month}>
                <View style={styles.line}>
                  <Text variant="small" tone="fg2">
                    {month.name}
                  </Text>
                  <Text variant="small">{rupees(month.total)}</Text>
                </View>
                <View style={[styles.track, { backgroundColor: palette.lineSubtle }]}>
                  <View
                    style={[
                      styles.bar,
                      {
                        backgroundColor: palette.brand,
                        width: `${(month.total / most) * 100}%`,
                      },
                    ]}
                  />
                </View>
              </View>
            ))}
          </Card>
        </>
      ) : null}
    </>
  );
}

function Card({ children }: { children: ReactNode }) {
  const palette = usePalette();
  return (
    <View style={[styles.card, { backgroundColor: palette.card, borderColor: palette.line }]}>
      {children}
    </View>
  );
}

const Line = ({ name, value }: { name: string; value: string }) => (
  <View accessible style={styles.line}>
    <Text tone="fg2">{name}</Text>
    <Text variant="strong">{value}</Text>
  </View>
);

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, padding: 16, gap: 8 },
  line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  month: { gap: 4 },
  track: { height: 6, borderRadius: 3, overflow: 'hidden' },
  bar: { height: 6, borderRadius: 3 },
});
