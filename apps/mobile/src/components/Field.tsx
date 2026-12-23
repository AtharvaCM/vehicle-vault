import type { Ref } from 'react';
import { StyleSheet, TextInput, type TextInputProps, View } from 'react-native';

import { Text } from './Text';
import { fonts, radius, usePalette } from './theme';

type Props = TextInputProps & {
  label: string;
  /** Written after the value: "L", "km". */
  unit?: string;
  hint?: string;
  error?: string;
  ref?: Ref<TextInput>;
};

export function Field({ label, unit, hint, error, style, ...input }: Props) {
  const palette = usePalette();
  return (
    <View style={styles.field}>
      {/* The input says it too; TalkBack would read it twice. */}
      <Text variant="label" tone="fg2" importantForAccessibility="no">
        {label}
      </Text>
      <View
        style={[
          styles.box,
          { backgroundColor: palette.card, borderColor: error ? palette.late : palette.line },
        ]}
      >
        <TextInput
          accessibilityLabel={unit ? `${label}, ${unit}` : label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={palette.fg3}
          selectionColor={palette.brand}
          style={[styles.input, { color: palette.fg }, style]}
          {...input}
        />
        {unit ? <Text tone="fg3">{unit}</Text> : null}
      </View>
      {error ? (
        <Text variant="small" tone="late" accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text variant="small" tone="fg3">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 4 },
  box: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: radius.control,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: { flex: 1, paddingVertical: 8, fontFamily: fonts.regular, fontSize: 17 },
});
