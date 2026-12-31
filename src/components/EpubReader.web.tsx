import { Asset } from 'expo-asset';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Type';
import { lookupWord } from '@/lib/dictionary';
import { buildHtml, emptyBookState, type ReaderBookState } from '@/lib/readerHtml';
import { loadPageFonts } from '@/lib/pageFonts';
import { loadReaderState, saveReaderState } from '@/lib/readerState';
import type { FocusRoom } from '@/lib/shelfCore';
import { useTheme, type Palette } from '@/lib/theme';
import type { ReaderLocation } from '@/lib/types';

type Props = {
  bookId: string;
  fileUri: string;
  initialLocation: string | null;
  onLocation: (location: ReaderLocation) => void;
  room?: FocusRoom;
};

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function EpubReader({ bookId, fileUri, initialLocation, onLocation, room }: Props) {
  const { colors, look } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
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
        const response = await fetch(fileUri);
        const bookBase64 = arrayBufferToBase64(await response.arrayBuffer());
        const engineAsset = Asset.fromModule(require('../../assets/reader/epub.min.js.txt'));
        const jszipAsset = Asset.fromModule(require('../../assets/reader/jszip.min.js.txt'));
        await Promise.all([engineAsset.downloadAsync(), jszipAsset.downloadAsync()]);
        const [epubJsSource, jszipSource] = await Promise.all([
          (await fetch(engineAsset.uri)).text(),
          (await fetch(jszipAsset.uri)).text(),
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

  const showRoom = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ type: 'room', value: room ?? null }), '*');
    iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ type: 'look', value: look }), '*');
  }, [room, look]);
  useEffect(showRoom, [showRoom]);

  useEffect(() => {
    const handler = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!data) return;
        if (data.type === 'location') {
          onLocationRef.current({
            cfi: data.cfi,
            percent: data.percent ?? null,
            chapterWords: data.chapterWords,
            turned: data.turned,
            byHand: data.byHand,
          });
        } else if (data.type === 'state:save' && data.state) {
          saveReaderState(bookId, data.state).catch(() => {});
        } else if (data.type === 'lookup' && data.requestId && data.word) {
          lookupWord(data.word).then((result) => {
            iframeRef.current?.contentWindow?.postMessage(
              JSON.stringify({ type: 'dictionary', requestId: data.requestId, result }),
              '*'
            );
          });
        }
      } catch {
        // ignore malformed messages
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, [bookId]);

  if (error) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>{error}</Text>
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
      <iframe
        ref={iframeRef}
        srcDoc={html}
        onLoad={showRoom}
        title="Reader"
        style={{ border: 'none', flex: 1, width: '100%' }}
      />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.paper },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.paper,
      padding: 24,
    },
    errorText: { color: colors.danger, textAlign: 'center', fontSize: 14 },
  });
