import { Asset } from 'expo-asset';

import { PAGE_FONTS, type PageFont } from './pageFontList';

export async function loadPageFonts(): Promise<PageFont[]> {
  return PAGE_FONTS.map(({ source, ...font }) => ({
    ...font,
    url: new URL(Asset.fromModule(source).uri, window.location.href).href,
  }));
}
