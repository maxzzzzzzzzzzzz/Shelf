import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import WebView, { type WebViewMessageEvent } from 'react-native-webview';

import { Text } from '@/components/Type';
import { createRemoteSource, type Passage, type RemoteSource } from '@/lib/narration';
import { buildPdfHtml } from '@/lib/pdfHtml';
import { jsonForScript } from '@/lib/readerHtml';
import type { FocusRoom } from '@/lib/shelfCore';
import { useTheme, type Palette } from '@/lib/theme';
import type { ReaderLocation } from '@/lib/types';
import type { NarrationHost } from '@/lib/useNarration';

type Props = {
  fileUri: string;
  initialPercent?: number | null;
  onLocation?: (location: ReaderLocation) => void;
  onWordCount?: (words: number) => void;
  narration?: NarrationHost;
  room?: FocusRoom;
};

// A neutral desk colour around the white PDF pages, in both themes.
const PDF_BACKDROP = '#3a352d';

export function PdfReader({
  fileUri,
  initialPercent,
  onLocation,
  onWordCount,
  narration,
  room,
}: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A dead WebView renderer would take the whole app down if unhandled.
  const [crashed, setCrashed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const webviewRef = useRef<{ injectJavaScript: (javascript: string) => void } | null>(null);
  const onLocationRef = useRef(onLocation);
  const onWordCountRef = useRef(onWordCount);
  const initialPercentRef = useRef(initialPercent ?? 0);

  useEffect(() => {
    onLocationRef.current = onLocation;
  }, [onLocation]);

  useEffect(() => {
    onWordCountRef.current = onWordCount;
  }, [onWordCount]);

  // During a focus session the page hides its own controls too.
  const roomScript = `window.__setRoom && window.__setRoom(${JSON.stringify(room ?? null)}); true;`;
  useEffect(() => {
    webviewRef.current?.injectJavaScript(roomScript);
  }, [roomScript]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const bookBase64 = await new File(fileUri).base64();
        const engine = Asset.fromModule(require('../../assets/reader/pdf.min.js.txt'));
        const worker = Asset.fromModule(require('../../assets/reader/pdf.worker.min.js.txt'));
        await Promise.all([engine.downloadAsync(), worker.downloadAsync()]);
        const [engineSource, workerSource] = await Promise.all([
          new File(engine.localUri ?? engine.uri).text(),
          new File(worker.localUri ?? worker.uri).text(),
        ]);
        if (!cancelled) setHtml(buildPdfHtml(engineSource, workerSource, bookBase64, initialPercentRef.current));
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Could not open this document.');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [fileUri]);

  // The page finds and highlights text; the app does the talking.
  const remoteRef = useRef<RemoteSource | null>(null);
  useEffect(() => {
    const remote = createRemoteSource((message) => {
      webviewRef.current?.injectJavaScript(
        `window.__narrate && window.__narrate(${jsonForScript(message)}); true;`
      );
    }, true);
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
        percent?: number;
        words?: number;
        requestId?: number;
        passage?: Passage | null;
        error?: string;
      };
      if (data.type === 'location' && typeof data.percent === 'number') {
        onLocationRef.current?.({ cfi: String(data.percent), percent: data.percent });
      } else if (data.type === 'wordcount' && typeof data.words === 'number') {
        onWordCountRef.current?.(data.words);
      } else if (data.type === 'narration:passage') {
        remoteRef.current?.receive(data);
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
        <Text style={styles.errorText}>The document viewer stopped unexpectedly.</Text>
        <Pressable
          style={styles.retryButton}
          onPress={() => {
            setCrashed(false);
            setReloadKey((key) => key + 1);
          }}
          accessibilityRole="button"
          accessibilityLabel="Reopen document"
        >
          <Text style={styles.retryText}>Reopen document</Text>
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
        onLoadEnd={() => webviewRef.current?.injectJavaScript(roomScript)}
        onRenderProcessGone={handleCrash}
        onContentProcessDidTerminate={handleCrash}
        domStorageEnabled
        javaScriptEnabled
      />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: PDF_BACKDROP },
    webview: { flex: 1, backgroundColor: PDF_BACKDROP },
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
