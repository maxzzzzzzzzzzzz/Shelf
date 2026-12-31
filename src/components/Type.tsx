import {
  StyleSheet,
  Text as NativeText,
  TextInput as NativeTextInput,
  type TextInputProps,
  type TextProps,
} from 'react-native';

/** The interface typeface. Books and titles use SERIF from BookCover. */
export const SANS = 'Figtree';

/** All faces, for useFonts: a family has to be loaded in one go. */
export const APP_FONTS = [
  {
    fontFamily: SANS,
    fontDefinitions: [
      { path: require('../../assets/fonts/Figtree_400Regular.ttf'), weight: 400 },
      { path: require('../../assets/fonts/Figtree_600SemiBold.ttf'), weight: 600 },
      { path: require('../../assets/fonts/Figtree_700Bold.ttf'), weight: 700 },
    ],
  },
  {
    fontFamily: 'Literata',
    fontDefinitions: [
      { path: require('../../assets/fonts/Literata_400Regular.ttf'), weight: 400 },
      {
        path: require('../../assets/fonts/Literata_400Regular_Italic.ttf'),
        weight: 400,
        style: 'italic' as const,
      },
      { path: require('../../assets/fonts/Literata_700Bold.ttf'), weight: 700 },
    ],
  },
];

export function Text({ style, ...props }: TextProps) {
  return <NativeText {...props} style={[styles.type, style]} />;
}

export function TextInput({ style, ...props }: TextInputProps) {
  return <NativeTextInput {...props} style={[styles.type, style]} />;
}

const styles = StyleSheet.create({ type: { fontFamily: SANS } });
