import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BookFlightProvider } from '@/components/BookFlight';
import { APP_FONTS } from '@/components/Type';
import { useTheme, ThemeProvider } from '@/lib/theme';

function ThemedStatusBar() {
  const { mode } = useTheme();
  return <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />;
}

function RootStack() {
  const { colors } = useTheme();
  return (
    <>
      <ThemedStatusBar />
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: { backgroundColor: colors.bg },
        }}
      >
        <Stack.Screen name="(tabs)" />
        <Stack.Screen
          name="reader/[id]"
          options={{ animation: 'fade', gestureEnabled: false }}
        />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  // Bundled with the app, so this takes a moment only. Without them the
  // system's own type is used.
  const [ready, failed] = useFonts(APP_FONTS);
  if (!ready && !failed) return null;
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <BookFlightProvider>
          <RootStack />
        </BookFlightProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
