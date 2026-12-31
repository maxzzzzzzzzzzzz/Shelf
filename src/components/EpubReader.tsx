import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import WebView, { type WebViewMessageEvent } from 'react-native-webview';

import { Text } from '@/components/Type';
import { lookupWord } from '@/lib/dictionary';
import { createRemoteSource, type Passage, type RemoteSource } from '@/lib/narration';
import { buildHtml, emptyBookState, jsonForScript, type ReaderBookState } from '@/lib/readerHtml';
import { loadPageFonts } from '@/lib/pageFonts';
import { loadReaderState, saveReaderState } from '@/lib/readerState';
import type { FocusRoom } from '@/lib/shelfCore';
import { useTheme, type Palette } from '@/lib/theme';
import type { ReaderLocation } from '@/lib/types';
import type { NarrationHost } from '@/lib/useNarration';

type Props = {
  bookId: string;
  fileUri: string;
  initialLocation: string | null;
  onLocation: (location: ReaderLocation) => void;
  narration?: NarrationHost;
  room?: FocusRoom;
};

export function EpubReader({ bookId, fileUri, initialLocation, onLocation, narration, room }: Props) {
  const { colors, look } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // The WebView renderer is a separate process on Android/iOS: when it dies
  // the app would crash too unless the event is handled. Remounting the
  // WebView gives it a fresh renderer.
  const [crashed, setCrashed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const webviewRef = useRef<{ injectJavaScript: (javascript: string) => void } | null>(null);
  const initialLocationRef = useRef(initialLocation);
  const onLocationRef = useRef(onLocation);
  const paletteRef = useRef(colors);
  const lookRef = useRef(look);

  // Keep the latest values without mutating a ref during render.
  useEffect(() => {
    onLocationRef.current = onLocation;
  }, [onLocation]);

  useEffect(() => {
    paletteRef.current = colors;
    lookRef.current = look;
  }, [colors, look]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const bookBase64 = await new File(fileUri).base64();
        const engineAsset = Asset.fromModule(require('../../assets/reader/epub.min.js.txt'));
        const jszipAsset = Asset.fromModule(require('../../assets/reader/jszip.min.js.txt'));
        await Promise.all([engineAsset.downloadAsync(), jszipAsset.downloadAsync()]);
        const engineUri = engineAsset.localUri ?? engineAsset.uri;
        const jszipUri = jszipAsset.localUri ?? jszipAsset.uri;
        const [epubJsSource, jszipSource] = await Promise.all([
          new File(engineUri).text(),
          new File(jszipUri).text(),
        ]);

        // Without them the page falls back to the device's own serif.
        const fonts = await loadPageFonts().catch(() => []);
        let bookState: ReaderBookState = emptyBookState;
        try {
          bookState = await loadReaderState(bookId);
        } catch {}

        if (!cancelled) {
          setHtml(
            buildHtml(
              jszipSource,
              epubJsSource,
              bookBase64,
              initialLocationRef.current,
              bookState,
              paletteRef.current,
              lookRef.current,
              fonts
            )
          );
        }
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Could not open this book.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fileUri, bookId]);

  // Type and paper; and in a focus session the page hides its controls too.
  const pageScript = `window.__setRoom && window.__setRoom(${JSON.stringify(room ?? null)}); window.__setLook && window.__setLook(${JSON.stringify(look)}); true;`;
  useEffect(() => {
    webviewRef.current?.injectJavaScript(pageScript);
  }, [pageScript]);

  // The page finds and highlights text; the app does the talking.
  const remoteRef = useRef<RemoteSource | null>(null);
  useEffect(() => {
    const remote = createRemoteSource((message) => {
      webviewRef.current?.injectJavaScript(
        `window.__narrate && window.__narrate(${jsonForScript(message)}); true;`
      );
    }, false);
    remoteRef.current = remote;
    return narration?.attach(remote.source);
  }, [narration]);

  const handleCrash = () => {
    narration?.stop();
    setCrashed(true);
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data) as {
        type: string;
        cfi?: string;
        percent?: number;
        chapterWords?: number | null;
        turned?: boolean;
        byHand?: boolean;
        state?: ReaderBookState;
        requestId?: string;
        word?: string;
        message?: string;
        passage?: Passage | null;
        error?: string;
      };
      if (data.type === 'location') {
        onLocationRef.current({
          cfi: data.cfi ?? '',
          percent: data.percent ?? null,
          chapterWords: data.chapterWords,
          turned: data.turned,
          byHand: data.byHand,
        });
      } else if (data.type === 'state:save' && data.state) {
        saveReaderState(bookId, data.state).catch(() => {});
      } else if (data.type === 'lookup' && data.requestId && data.word) {
        lookupWord(data.word).then((result) => {
          webviewRef.current?.injectJavaScript(
            `window.__dictionary && window.__dictionary(${JSON.stringify(
              data.requestId
            )}, ${JSON.stringify(result)}); true;`
          );
        });
      } else if (data.type === 'narration:passage') {
        remoteRef.current?.receive(data);
      } else if (data.type === 'narration:moved') {
        narration?.moved();
      } else if (data.type === 'error' && data.message) {
        setError(data.message);
      }
    } catch {
      // ignore malformed messages
    }
  };

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error}</Text>
      </View>
    );
  }

  if (crashed) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>The reader stopped unexpectedly.</Text>
        <Pressable
          style={styles.retryButton}
          onPress={() => {
            setCrashed(false);
            setReloadKey((key) => key + 1);
          }}
          accessibilityRole="button"
          accessibilityLabel="Reopen book"
        >
          <Text style={styles.retryText}>Reopen book</Text>
        </Pressable>
      </View>
    );
  }

  if (!html) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <WebView
        key={reloadKey}
        ref={(instance) => {
          webviewRef.current = instance;
        }}
        originWhitelist={['*']}
        source={{ html }}
        style={styles.webview}
        onMessage={handleMessage}
        onLoadEnd={() => webviewRef.current?.injectJavaScript(pageScript)}
        onRenderProcessGone={handleCrash}
        onContentProcessDidTerminate={handleCrash}
        scrollEnabled={false}
        domStorageEnabled
        javaScriptEnabled
        // Only in-webview content may load. Handing a link to another app
        // (intent:, market:, mailto:, ...) would background the reader - and
        // during a focus session that app is bounced, so the user lands on
        // the home screen.
        onShouldStartLoadWithRequest={(request) => {
          const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(request.url)?.[1]?.toLowerCase();
          return !scheme || ['about', 'data', 'blob', 'file'].includes(scheme);
        }}
      />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.paper },
    webview: { flex: 1, backgroundColor: colors.paper },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.paper,
      padding: 24,
    },
    errorText: { color: colors.danger, textAlign: 'center', fontSize: 14 },
    retryButton: {
      backgroundColor: colors.accent,
      borderRadius: 12,
      paddingHorizontal: 22,
      paddingVertical: 11,
    },
    retryText: { color: colors.bg, fontWeight: '700', fontSize: 14 },
  });
