import { useColorScheme } from 'react-native';

/** The web app's tokens (apps/web/src/styles/tokens.css), light and dark. */
export const palettes = {
  light: {
    page: '#f3f4f6',
    card: '#ffffff',
    line: '#dadde3',
    lineSubtle: '#e7e9ed',
    fg: '#15181e',
    fg2: '#4a505c',
    fg3: '#626874',
    brand: '#0e5c63',
    onBrand: '#ffffff',
    brandTint: '#e3f0f0',
    late: '#b42318',
    lateTint: '#fce9e7',
    soon: '#8a5300',
    soonTint: '#fff1d6',
    soonDot: '#d98200',
  },
  dark: {
    page: '#0f1216',
    card: '#171b21',
    line: '#2a3038',
    lineSubtle: '#232830',
    fg: '#eceef1',
    fg2: '#aeb4bd',
    fg3: '#8e95a0',
    brand: '#6fd0ca',
    onBrand: '#0f1216',
    brandTint: '#1e2a2c',
    late: '#ff8a80',
    lateTint: '#3c2d30',
    soon: '#f5b452',
    soonTint: '#3b3329',
    soonDot: '#f5b452',
  },
} as const;

export type Palette = { [Token in keyof typeof palettes.light]: `#${string}` };

/** A number plate looks the same in the dark: it is a picture of a real thing. */
export const plateColors = {
  ground: '#ffffff',
  ink: '#15181e',
  strip: '#1d4e9e',
  evGround: '#1e7f4a',
} as const;

export const radius = { control: 6, card: 10, sheet: 12 } as const;

/** Embedded by the expo-font plugin, under the names of the files. */
export const fonts = {
  regular: 'IBMPlexSans_400Regular',
  medium: 'IBMPlexSans_500Medium',
  semibold: 'IBMPlexSans_600SemiBold',
  heading: 'AnekLatin_600SemiBold',
  plate: 'AnekLatin_700Bold',
} as const;

export const useIsDark = () => useColorScheme() === 'dark';
export const usePalette = (): Palette => (useIsDark() ? palettes.dark : palettes.light);
