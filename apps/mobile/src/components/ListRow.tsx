import { Pressable, StyleSheet, View } from 'react-native';

import { Icon } from './Icon';
import { Text } from './Text';
import { type Palette, radius, usePalette } from './theme';

type Line = { words: string; tone: keyof Palette };

type Props = {
  title: string;
  lines?: (Line | null)[];
  /** Left out, it opens nothing. */
  onPress?: () => void;
};

/** A card that opens something: what it is, and a line or two on how it stands. */
export function ListRow({ title, lines = [], onPress }: Props) {
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      style={({ pressed }) => [
        styles.row,
        { backgroundColor: pressed ? palette.brandTint : palette.card, borderColor: palette.line },
      ]}
    >
      <View style={styles.words}>
        <Text variant="strong">{title}</Text>
        {lines.map((line) =>
          line ? (
            <Text key={line.words} variant="small" tone={line.tone}>
              {line.words}
            </Text>
          ) : null,
        )}
      </View>
      {onPress ? <Icon name="chevron" color={palette.fg3} /> : null}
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
  words: { flex: 1, gap: 2 },
});
