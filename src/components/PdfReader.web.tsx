import { Asset } from 'expo-asset';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Type';
import { buildPdfHtml } from '@/lib/pdfHtml';
import type { FocusRoom } from '@/lib/shelfCore';
import { useTheme, type Palette } from '@/lib/theme';
import type { ReaderLocation } from '@/lib/types';

type Props = {
  fileUri: string;
  initialPercent?: number | null;
  onLocation?: (location: ReaderLocation) => void;
  onWordCount?: (words: number) => void;
  room?: FocusRoom;
};

// A neutral desk colour around the white PDF pages, in both themes.
const PDF_BACKDROP = '#3a352d';

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function PdfReader({ fileUri, initialPercent, onLocation, onWordCount, room }: Props) {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const initialPercentRef = useRef(initialPercent ?? 0);
  const onLocationRef = useRef(onLocation);
  const onWordCountRef = useRef(onWordCount);

  const showRoom = useCallback(() => {
    iframeRef.current?.contentWindow?.postMessage(JSON.stringify({ type: 'room', value: room ?? null }), '*');
  }, [room]);
  useEffect(showRoom, [showRoom]);

  useEffect(() => {
    onLocationRef.current = onLocation;
  }, [onLocation]);

  useEffect(() => {
    onWordCountRef.current = onWordCount;
  }, [onWordCount]);

  // The embedded document posts its position and word count to the parent.
  useEffect(() => {
    const handler = (event: MessageEvent) => {
      try {
        const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
        if (!data) return;
        if (data.type === 'location' && typeof data.percent === 'number') {
          onLocationRef.current?.({ cfi: String(data.percent), percent: data.percent });
        } else if (data.type === 'wordcount' && typeof data.words === 'number') {
          onWordCountRef.current?.(data.words);
        }
      } catch {
        // ignore malformed messages
      }
    };
    window.addEventListener('message', handler);
    return () => window.removeEventListener('message', handler);
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const response = await fetch(fileUri);
        const bookBase64 = arrayBufferToBase64(await response.arrayBuffer());
        const engine = Asset.fromModule(require('../../assets/reader/pdf.min.js.txt'));
        const worker = Asset.fromModule(require('../../assets/reader/pdf.worker.min.js.txt'));
        await Promise.all([engine.downloadAsync(), worker.downloadAsync()]);
        const [engineSource, workerSource] = await Promise.all([
          (await fetch(engine.uri)).text(),
          (await fetch(worker.uri)).text(),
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
        title="PDF reader"
        style={{ border: 'none', flex: 1, width: '100%' }}
      />
    </View>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: PDF_BACKDROP },
    center: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: colors.paper,
      padding: 24,
    },
    errorText: { color: colors.danger, textAlign: 'center', fontSize: 14 },
  });
