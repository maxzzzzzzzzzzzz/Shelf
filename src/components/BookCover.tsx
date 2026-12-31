import type { ReactNode } from 'react';
import { Image, StyleSheet, View } from 'react-native';

import { Text } from '@/components/Type';


const CLOTH = ['#5b4636', '#3f5b52', '#5b3f4b', '#4b4f5b', '#6b5a2e', '#3f4b5b'];

/** Titles, quotes and book pages. */
export const SERIF = 'Literata';

export function coverColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return CLOTH[hash % CLOTH.length];
}

type Props = {
  title: string;
  author: string;
  color: string;
  uri?: string;
  width: number;
  height: number;
  /** Not on the device yet. */
  dimmed?: boolean;
  children?: ReactNode;
};

/** A book's front: its picture, or the title set on cloth when it has none. */
export function BookCover({ title, author, color, uri, width, height, dimmed, children }: Props) {
  return (
    <View style={[styles.cover, { width, height, backgroundColor: color }]}>
      <View style={[StyleSheet.absoluteFill, dimmed && styles.dimmed]}>
        {uri ? (
          <Image source={{ uri }} style={styles.image} resizeMode="cover" fadeDuration={0} />
        ) : (
          <View style={[styles.cloth, { margin: width * 0.06, paddingVertical: width * 0.07, paddingHorizontal: width * 0.03 }]}>
            <Text
              style={[styles.title, { fontSize: width * 0.105, lineHeight: width * 0.135 }]}
              numberOfLines={5}
            >
              {title}
            </Text>
            <Text style={[styles.author, { fontSize: width * 0.075 }]} numberOfLines={2}>
              {author}
            </Text>
          </View>
        )}
      </View>
      {/* The crease along the spine */}
      <View style={[styles.spine, { width: width * 0.025 }]} />
      <View style={[styles.crease, { left: width * 0.04, width: width * 0.012 }]} />
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: {
    borderTopLeftRadius: 3,
    borderBottomLeftRadius: 3,
    borderTopRightRadius: 6,
    borderBottomRightRadius: 6,
    overflow: 'hidden',
  },
  dimmed: { opacity: 0.45 },
  image: { width: '100%', height: '100%' },
  cloth: {
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.28)',
    justifyContent: 'space-between',
  },
  title: { color: 'rgba(255,255,255,0.92)', fontFamily: SERIF, textAlign: 'center' },
  author: { color: 'rgba(255,255,255,0.75)', textAlign: 'center' },
  spine: {
    position: 'absolute',
    left: 0,
    top: 0,
    bottom: 0,
    backgroundColor: 'rgba(0,0,0,0.18)',
  },
  crease: { position: 'absolute', top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.14)' },
});
