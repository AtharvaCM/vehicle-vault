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
  /** Offers the vehicle's papers in one tap, under the rest. */
  onShowPapers?: () => void;
};

export function VehicleRow({ name, registration, fuelType, detail, onPress, onShowPapers }: Props) {
  const palette = usePalette();
  const ground = ({ pressed }: { pressed: boolean }) => ({
    backgroundColor: pressed ? palette.brandTint : palette.card,
  });
  return (
    <View style={[styles.card, { borderColor: palette.line }]}>
      <Pressable
        accessibilityRole="button"
        onPress={onPress}
        style={(state) => [styles.row, ground(state)]}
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
      {onShowPapers ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Show papers for ${name}`}
          onPress={onShowPapers}
          style={(state) => [styles.papers, { borderColor: palette.lineSubtle }, ground(state)]}
        >
          <Icon name="paper" size={20} color={palette.brand} />
          <Text variant="label" tone="brand">
            Show papers
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: radius.card, overflow: 'hidden' },
  row: { padding: 16, flexDirection: 'row', alignItems: 'center', gap: 12 },
  words: { flex: 1, gap: 8 },
  papers: {
    minHeight: 48,
    borderTopWidth: 1,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
});
