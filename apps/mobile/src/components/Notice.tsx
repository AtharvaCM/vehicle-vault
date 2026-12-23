import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import { Text } from './Text';
import { radius, usePalette } from './theme';

type Props = { tone: 'late' | 'soon'; children: string; actions?: ReactNode };

/** Something the user should know, or has to decide. */
export function Notice({ tone, children, actions }: Props) {
  const palette = usePalette();
  return (
    <View
      accessibilityLiveRegion="polite"
      style={[
        styles.notice,
        { backgroundColor: tone === 'late' ? palette.lateTint : palette.soonTint },
      ]}
    >
      <Text variant="small" tone={tone}>
        {children}
      </Text>
      {actions}
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { borderRadius: radius.card, padding: 12, gap: 12 },
});
