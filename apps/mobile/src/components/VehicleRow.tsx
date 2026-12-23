import { Pressable, StyleSheet, View } from 'react-native';

import type { FuelType } from '@vehicle-vault/shared';

import { Icon } from './Icon';
import { NumberPlate } from './NumberPlate';
import { Text } from './Text';
import { radius, usePalette } from './theme';

type Props = {
  name: string;
  registration: string;
  fuelType: FuelType;
  detail?: string;
  onPress: () => void;
};

export function VehicleRow({ name, registration, fuelType, detail, onPress }: Props) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? palette.brandTint : palette.card, borderColor: palette.line },
      ]}
    >
      <View style={styles.words}>
        <Text variant="strong">{name}</Text>
        <NumberPlate registration={registration} fuelType={fuelType} />
        {detail ? (
          <Text variant="small" tone="fg3">
            {detail}
          </Text>
        ) : null}
      </View>
      <Icon name="chevron" color={palette.fg3} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    borderWidth: 1,
    borderRadius: radius.card,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  words: { flex: 1, gap: 8 },
});
