import { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Pressable, StyleSheet, View } from 'react-native';

import { dayAsLocal, dayAsUtc, shortDate } from '../lib/format';
import { Icon } from './Icon';
import { Text } from './Text';
import { radius, usePalette } from './theme';

type Props = {
  label: string;
  /** Hides the label where what the date is for is plain. TalkBack still says it. */
  isPlain?: boolean;
  value: string | null;
  onChange: (value: string) => void;
  /** Gives the picker a button that takes the date away again. */
  onClear?: () => void;
  maximumDate?: Date;
  hint?: string;
  error?: string;
};

export function DateField({
  label,
  isPlain,
  value,
  onChange,
  onClear,
  maximumDate,
  hint,
  error,
}: Props) {
  const palette = usePalette();
  const words = value ? shortDate(value) : 'Not set';

  const pick = () =>
    DateTimePickerAndroid.open({
      value: value ? dayAsLocal(value) : new Date(),
      maximumDate,
      neutralButton: onClear && value ? { label: 'Clear' } : undefined,
      onChange: (event, date) => {
        if (event.type === 'neutralButtonPressed') onClear?.();
        else if (event.type === 'set' && date) onChange(dayAsUtc(date));
      },
    });

  return (
    <View style={styles.field}>
      {isPlain ? null : (
        <Text variant="label" tone="fg2" importantForAccessibility="no">
          {label}
        </Text>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${words}`}
        accessibilityHint={error ?? hint}
        onPress={pick}
        style={[
          styles.box,
          { backgroundColor: palette.card, borderColor: error ? palette.late : palette.line },
        ]}
      >
        <Icon name="calendar" size={20} color={palette.fg3} />
        <Text tone={value ? 'fg' : 'fg3'}>{words}</Text>
      </Pressable>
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
});
