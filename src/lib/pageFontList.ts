/** A typeface inside a book page: a link to the file, or the file itself. */
export type PageFont = {
  family: string;
  weight: number;
  style?: 'italic';
  url?: string;
  /** Base64. */
  data?: string;
};

export const PAGE_FONTS: (Omit<PageFont, 'url' | 'data'> & { source: number })[] = [
  { family: 'Literata', weight: 400, source: require('../../assets/fonts/Literata_400Regular.ttf') },
  {
    family: 'Literata',
    weight: 400,
    style: 'italic',
    source: require('../../assets/fonts/Literata_400Regular_Italic.ttf'),
  },
  { family: 'Literata', weight: 700, source: require('../../assets/fonts/Literata_700Bold.ttf') },
  { family: 'Figtree', weight: 400, source: require('../../assets/fonts/Figtree_400Regular.ttf') },
  { family: 'Figtree', weight: 700, source: require('../../assets/fonts/Figtree_700Bold.ttf') },
];
