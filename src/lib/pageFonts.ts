import { Asset } from 'expo-asset';
import { File } from 'expo-file-system';

import { PAGE_FONTS, type PageFont } from './pageFontList';

/** The typefaces as data: a book page cannot open the app's own files. */
export async function loadPageFonts(): Promise<PageFont[]> {
  return Promise.all(
    PAGE_FONTS.map(async ({ source, ...font }) => {
      const asset = Asset.fromModule(source);
      await asset.downloadAsync();
      return { ...font, data: await new File(asset.localUri ?? asset.uri).base64() };
    })
  );
}
