import { type StyleProp, Text as NativeText, type TextProps, type TextStyle } from 'react-native';

import { fonts, type Palette, usePalette } from './theme';

const variants = {
  title: { fontFamily: fonts.heading, fontSize: 28, lineHeight: 34 },
  heading: { fontFamily: fonts.heading, fontSize: 20, lineHeight: 26 },
  strong: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 22 },
  label: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20 },
  small: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 20 },
} satisfies Record<string, TextStyle>;

type Props = TextProps & {
  variant?: keyof typeof variants;
  tone?: keyof Palette;
  style?: StyleProp<TextStyle>;
};

export function Text({ variant = 'body', tone = 'fg', style, ...props }: Props) {
  const palette = usePalette();
  return <NativeText style={[variants[variant], { color: palette[tone] }, style]} {...props} />;
}
