import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from './Text';
import { radius, usePalette } from './theme';

type Props = { tone: 'late' | 'soon' | 'info'; children: string; actions?: ReactNode };

const TONES = {
  late: { ground: 'lateTint', ink: 'late' },
  soon: { ground: 'soonTint', ink: 'soon' },
  info: { ground: 'brandTint', ink: 'brand' },
} as const;

/** Something the user should know, or has to decide. */
export function Notice({ tone, children, actions }: Props) {
  const palette = usePalette();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[styles.notice, { backgroundColor: palette[TONES[tone].ground] }]}
    >
      <Text variant="small" tone={TONES[tone].ink}>
        {children}
      </Text>
      {actions}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { borderRadius: radius.card, padding: 12, gap: 12 },
});
