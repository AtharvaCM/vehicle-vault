import { Pressable, StyleSheet, View } from 'react-native';

import { Text } from './Text';
import { radius, usePalette } from './theme';

type Props<Value extends string> = {
  label: string;
  options: { value: Value; label: string }[];
  value: Value;
  onChange: (value: Value) => void;
};

/** One of a few, all in sight. */
export function Choice<Value extends string>({ label, options, value, onChange }: Props<Value>) {
  const palette = usePalette();
  return (
    <View style={styles.choice}>
      <Text variant="label" tone="fg2">
        {label}
      </Text>
      <View accessibilityRole="radiogroup" style={styles.options}>
        {options.map((option) => {
          const checked = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityRole="radio"
              accessibilityState={{ checked }}
              onPress={() => onChange(option.value)}
              style={[
                styles.option,
                {
                  backgroundColor: checked ? palette.brandTint : palette.card,
                  borderColor: checked ? palette.brand : palette.line,
                },
              ]}
            >
              <Text variant="label" tone={checked ? 'brand' : 'fg'}>
                {option.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  choice: { gap: 4 },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  option: {
    minHeight: 44,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
});
