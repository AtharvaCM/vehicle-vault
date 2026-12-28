import { FuelType, parseRegistration, spokenRegistration } from '@vehicle-vault/shared';
import { StyleSheet, Text, View } from 'react-native';

import { fonts, plateColors } from './theme';

type Props = {
  registration: string;
  fuelType: FuelType;
  /** To be read at arm's length. */
  isLarge?: boolean;
};

/** The vehicle's registration as its plate: white, or green for an electric. */
export function NumberPlate({ registration, fuelType, isLarge }: Props) {
  const isElectric = fuelType === FuelType.Electric;
  const ink = isElectric ? plateColors.ground : plateColors.ink;
  return (
    <View
      accessible
      accessibilityLabel={`Registration ${spokenRegistration(registration)}`}
      style={[
        styles.plate,
        isLarge && styles.centred,
        {
          backgroundColor: isElectric ? plateColors.evGround : plateColors.ground,
          borderColor: ink,
        },
      ]}
    >
      <View style={styles.strip} />
      <Text
        style={[styles.text, isLarge && styles.large, { color: ink }]}
        numberOfLines={1}
        adjustsFontSizeToFit={isLarge}
      >
        {parseRegistration(registration).groups.join(' ')}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  plate: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    borderWidth: 1.5,
    borderRadius: 4,
    overflow: 'hidden',
  },
  centred: { alignSelf: 'center' },
  strip: { width: 6, backgroundColor: plateColors.strip },
  text: {
    fontFamily: fonts.plate,
    fontSize: 16,
    lineHeight: 24,
    letterSpacing: 0.5,
    paddingHorizontal: 8,
  },
  large: { fontSize: 32, lineHeight: 44, paddingHorizontal: 14, flexShrink: 1 },
});
