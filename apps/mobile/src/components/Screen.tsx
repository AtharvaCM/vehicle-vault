import { type ReactNode, useEffect, useState } from 'react';
import { Keyboard, ScrollView, type ScrollViewProps, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { usePalette } from './theme';

type Props = {
  children: ReactNode;
  /** Pinned under the content, above the keyboard: the screen's main action. */
  footer?: ReactNode;
  refreshControl?: ScrollViewProps['refreshControl'];
  /** For a screen with no header of its own to keep it clear of the status bar. */
  padTop?: boolean;
};

export function Screen({ children, footer, refreshControl, padTop }: Props) {
  const palette = usePalette();
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  return (
    <View style={[styles.fill, { backgroundColor: palette.page, paddingBottom: keyboardHeight }]}>
      <ScrollView
        contentContainerStyle={[styles.content, padTop && { paddingTop: insets.top + 24 }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={refreshControl}
      >
        {children}
      </ScrollView>
      {footer ? (
        <View
          style={[
            styles.footer,
            {
              backgroundColor: palette.card,
              borderColor: palette.line,
              paddingBottom: insets.bottom + 12,
            },
          ]}
        >
          {footer}
        </View>
      ) : null}
    </View>
  );
}

/**
 * How far the keyboard reaches above the navigation bar. KeyboardAvoidingView
 * gets this wrong when the app draws edge to edge: it leaves a gap under the
 * footer, and keeps it after the keyboard has gone.
 */
function useKeyboardHeight() {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const shown = Keyboard.addListener('keyboardDidShow', ({ endCoordinates }) =>
      setHeight(endCoordinates.height),
    );
    const hidden = Keyboard.addListener('keyboardDidHide', () => setHeight(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return height;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 16, gap: 16 },
  footer: { paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1 },
});
