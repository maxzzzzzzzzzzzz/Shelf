import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useColorScheme } from 'react-native';

export type Palette = {
  bg: string;
  card: string;
  cardAlt: string;
  text: string;
  muted: string;
  accent: string;
  accentSoft: string;
  danger: string;
  success: string;
  border: string;
  paper: string;
  ink: string;
};

export const colors: Palette = {
  bg: '#f6f1e7',
  card: '#fffdf8',
  cardAlt: '#f0e9da',
  text: '#2b2318',
  muted: '#83775f',
  accent: '#b4712c',
  accentSoft: '#f3e3c9',
  danger: '#b3402e',
  success: '#4e7a3f',
  border: '#e4dac7',
  paper: '#faf6ee',
  ink: '#2b2118',
};

export const darkColors: Palette = {
  bg: '#14110d',
  card: '#1e1a14',
  cardAlt: '#26211a',
  text: '#f2ead9',
  muted: '#a89c85',
  accent: '#e0a458',
  accentSoft: '#3a2f1f',
  danger: '#e06c5b',
  success: '#7fb069',
  border: '#2e2820',
  paper: '#14110d',
  ink: '#f2ead9',
};

type ThemeMode = 'light' | 'dark';
export type ThemePreference = 'system' | 'light' | 'dark';

type ThemeValue = {
  mode: ThemeMode;
  preference: ThemePreference;
  colors: Palette;
  toggle: () => void;
  setPreference: (preference: ThemePreference) => void;
};

const THEME_KEY = 'shelf.theme';

const ThemeContext = createContext<ThemeValue>({
  mode: 'light',
  preference: 'system',
  colors,
  toggle: () => {},
  setPreference: () => {},
});

export function ThemeProvider({ children }: { children: ReactNode }) {
  const scheme = useColorScheme();
  // 'system' follows the OS; light/dark are explicit overrides.
  const [preference, setPreferenceState] = useState<ThemePreference>('system');
  const mode: ThemeMode =
    preference === 'system' ? (scheme === 'dark' ? 'dark' : 'light') : preference;

  useEffect(() => {
    AsyncStorage.getItem(THEME_KEY).then((saved) => {
      if (saved === 'dark' || saved === 'light' || saved === 'system') {
        setPreferenceState(saved);
      }
    });
  }, []);

  // Persist outside the state updater: updaters can run twice under
  // StrictMode, and writing storage from one is a side effect in render.
  useEffect(() => {
    AsyncStorage.setItem(THEME_KEY, preference);
  }, [preference]);

  const toggle = useCallback(() => {
    setPreferenceState(mode === 'dark' ? 'light' : 'dark');
  }, [mode]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
  }, []);

  const value = useMemo(
    () => ({
      mode,
      preference,
      colors: mode === 'dark' ? darkColors : colors,
      toggle,
      setPreference,
    }),
    [mode, preference, toggle, setPreference]
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  return useContext(ThemeContext);
}
