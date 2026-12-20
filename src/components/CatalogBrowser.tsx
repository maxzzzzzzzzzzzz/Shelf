import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import WebView from 'react-native-webview';
import type { WebViewNavigation } from 'react-native-webview';

import { hostFromUrl, isBookFileUrl } from '@/lib/catalog';
import { useTheme } from '@/lib/theme';
import type { Palette } from '@/lib/theme';

type Props = {
  url: string;
  onFileLink: (url: string) => void;
};

type WebViewHandle = {
  goBack: () => void;
  goForward: () => void;
  reload: () => void;
};

// Some catalog sites open downloads with window.open / target="_blank";
// send those to the same window so the download link can be intercepted.
const WINDOW_OPEN_FIX = `
(function () {
  if (window.__shelfPatched) return;
  window.__shelfPatched = true;
  window.open = function (url) {
    if (url) window.location.href = url;
    return null;
  };
})();
true;
`;

export function CatalogBrowser({ url, onFileLink }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const webviewRef = useRef<WebViewHandle | null>(null);
  const [nav, setNav] = useState<WebViewNavigation | null>(null);

  const canGoBack = nav?.canGoBack ?? false;

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack && webviewRef.current) {
        webviewRef.current.goBack();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [canGoBack]);

  return (
    <View style={styles.container}>
      <View style={styles.toolbar}>
        <Pressable
          onPress={() => webviewRef.current?.goBack()}
          disabled={!nav?.canGoBack}
          hitSlop={8}
        >
          <Text style={[styles.navButton, !nav?.canGoBack && styles.navButtonDisabled]}>
            ‹
          </Text>
        </Pressable>
        <Pressable
          onPress={() => webviewRef.current?.goForward()}
          disabled={!nav?.canGoForward}
          hitSlop={8}
        >
          <Text style={[styles.navButton, !nav?.canGoForward && styles.navButtonDisabled]}>
            ›
          </Text>
        </Pressable>
        <Text style={styles.host} numberOfLines={1}>
          {hostFromUrl(nav?.url ?? url)}
        </Text>
        <Pressable onPress={() => webviewRef.current?.reload()} hitSlop={8}>
          <Text style={styles.navButton}>⟳</Text>
        </Pressable>
        <Pressable
          onPress={() => {
            if (nav?.url) Linking.openURL(nav.url).catch(() => {});
          }}
          hitSlop={8}
        >
          <Text style={styles.navButton}>↗</Text>
        </Pressable>
      </View>
      <WebView
        ref={(instance) => {
          webviewRef.current = instance;
        }}
        source={{ uri: url }}
        style={styles.webview}
        originWhitelist={['*']}
        onNavigationStateChange={setNav}
        onShouldStartLoadWithRequest={(request) => {
          if (isBookFileUrl(request.url)) {
            onFileLink(request.url);
            return false;
          }
          return true;
        }}
        startInLoadingState
        renderLoading={() => (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.accent} />
          </View>
        )}
        setSupportMultipleWindows={false}
        injectedJavaScript={WINDOW_OPEN_FIX}
        allowsBackForwardNavigationGestures
      />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    toolbar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 16,
      paddingHorizontal: 16,
      paddingVertical: 10,
      backgroundColor: colors.card,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    navButton: { color: colors.accent, fontSize: 20, fontWeight: '600' },
    navButtonDisabled: { color: colors.border },
    host: { flex: 1, color: colors.muted, fontSize: 13, textAlign: 'right' },
    webview: { flex: 1, backgroundColor: colors.bg },
    loading: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      bottom: 0,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.bg,
    },
  });
