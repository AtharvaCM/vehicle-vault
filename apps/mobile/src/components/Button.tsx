import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  type StyleProp,
  StyleSheet,
  type ViewStyle,
} from 'react-native';

import { Text } from './Text';
import { radius, usePalette } from './theme';

type Props = {
  children: string;
  onPress: () => void;
  kind?: 'primary' | 'secondary' | 'danger';
  busy?: boolean;
  icon?: ReactNode;
  style?: StyleProp<ViewStyle>;
};

export function Button({ children, onPress, kind = 'primary', busy, icon, style }: Props) {
  const palette = usePalette();
  const isPrimary = kind === 'primary';
  const tone = isPrimary ? 'onBrand' : kind === 'danger' ? 'late' : 'fg';

  return (
    <Pressable
      accessibilityRole="button"
      // Without one, Android goes on calling the button "busy" after it no longer is.
      accessibilityLabel={children}
      accessibilityState={{ busy, disabled: busy }}
      disabled={busy}
      onPress={onPress}
      style={({ pressed }) => [
        styles.button,
        isPrimary
          ? { backgroundColor: palette.brand, minHeight: 52 }
          : { backgroundColor: palette.card, borderColor: palette.line, borderWidth: 1 },
        pressed && styles.pressed,
        style,
      ]}
    >
      {busy ? <ActivityIndicator color={palette[tone]} /> : icon}
      <Text variant="strong" tone={tone}>
        {children}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: 44,
    borderRadius: radius.control,
    paddingHorizontal: 16,
    paddingVertical: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  pressed: { opacity: 0.75 },
});
