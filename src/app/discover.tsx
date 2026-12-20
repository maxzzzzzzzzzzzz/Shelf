import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Linking,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DownloadRing } from '@/components/DownloadRing';
import {
  archiveCoverUrl,
  findArchivePdf,
  searchArchive,
  type ArchiveResult,
} from '@/lib/archive';
import {
  addStoredBook,
  downloadBook,
  getAllBooks,
  gutenbergCoverUrl,
  importBook,
} from '@/lib/library';
import { attachPdfUrls, searchGutenberg, type GutenbergResult } from '@/lib/gutenberg';
import { useTheme } from '@/lib/theme';
import type { Palette } from '@/lib/theme';

const COVER_COLORS = ['#5b4636', '#3f5b52', '#5b3f4b', '#4b4f5b', '#6b5a2e', '#3f4b5b'];

/** The shelf id for a Gutenberg PDF edition (the EPUB keeps `g-<id>`). */
function pdfBookId(gutenbergId: number): string {
  return `g-${gutenbergId}-pdf`;
}

function coverColor(id: string): string {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return COVER_COLORS[hash % COVER_COLORS.length];
}

export default function DiscoverScreen() {
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<GutenbergResult[] | null>(null);
  const [nextStart, setNextStart] = useState<number | null>(null);
  const [searching, setSearching] = useState(false);
  const [shelfIds, setShelfIds] = useState<Set<string>>(new Set());
  const [lastQuery, setLastQuery] = useState('');
  const [docsOnly, setDocsOnly] = useState(false);
  // Which books have had their PDF link resolved (so "no PDF" can be shown),
  // and in-flight PDF downloads keyed by shelf id.
  const [pdfChecked, setPdfChecked] = useState<Record<number, boolean>>({});
  const [pdfDownloads, setPdfDownloads] = useState<Record<string, number | null>>({});
  const [bulkBusy, setBulkBusy] = useState(false);
  // Internet Archive is a second, PDF-first source alongside Gutenberg.
  const [source, setSource] = useState<'gutenberg' | 'archive'>('gutenberg');
  const [archiveResults, setArchiveResults] = useState<ArchiveResult[] | null>(null);
  const [archivePage, setArchivePage] = useState(1);
  const [archiveTotalPages, setArchiveTotalPages] = useState(1);
  const [archiveSearching, setArchiveSearching] = useState(false);
  const insets = useSafeAreaInsets();
  const router = useRouter();

  useFocusEffect(
    useCallback(() => {
      let active = true;
      getAllBooks().then((books) => {
        if (active) setShelfIds(new Set(books.map((book) => book.id)));
      });
      return () => {
        active = false;
      };
    }, [])
  );

  const resolvePdfs = (page: GutenbergResult[]) => {
    attachPdfUrls(page, (gutenbergId, pdfUrl) => {
      setPdfChecked((current) => ({ ...current, [gutenbergId]: true }));
      if (!pdfUrl) return;
      setResults((current) =>
        current
          ? current.map((entry) =>
              entry.gutenbergId === gutenbergId ? { ...entry, pdfUrl } : entry
            )
          : current
      );
    });
  };

  const fetchPage = async (
    term: string,
    startIndex: number | undefined,
    append: boolean,
    withDocs: boolean
  ) => {
    if (searching) return;
    setSearching(true);
    if (!append) {
      setPdfChecked({});
      setPdfDownloads({});
    }
    try {
      const page = await searchGutenberg(term, startIndex);
      setLastQuery(term);
      setNextStart(page.nextStart);
      setResults((current) => {
        if (!append || !current) return page.results;
        const seen = new Set(current.map((entry) => entry.gutenbergId));
        return [...current, ...page.results.filter((entry) => !seen.has(entry.gutenbergId))];
      });
      if (withDocs) resolvePdfs(page.results);
    } catch (e) {
      Alert.alert(
        'Search failed',
        e instanceof Error ? e.message : 'Could not reach Project Gutenberg.'
      );
    } finally {
      setSearching(false);
    }
  };

  const runArchiveSearch = async (page = 1, append = false) => {
    // ":doc" is a Gutenberg-mode hint; Internet Archive is PDF-first already.
    const term = query.trim().replace(/:doc$/, '').trim();
    if (!term || archiveSearching) return;
    setArchiveSearching(true);
    try {
      const found = await searchArchive(term, page);
      setArchiveResults((current) => {
        if (!append || !current) return found.results;
        const seen = new Set(current.map((entry) => entry.identifier));
        return [...current, ...found.results.filter((entry) => !seen.has(entry.identifier))];
      });
      setArchivePage(found.page);
      setArchiveTotalPages(found.totalPages);
    } catch (e) {
      Alert.alert(
        'Search failed',
        e instanceof Error ? e.message : 'Could not reach Internet Archive.'
      );
    } finally {
      setArchiveSearching(false);
    }
  };

  const runSearch = () => {
    if (source === 'archive') {
      setArchiveResults(null);
      runArchiveSearch(1, false);
      return;
    }
    let term = query.trim();
    // ":doc" at the end of the query also looks up PDF download links.
    const withDocs = term.endsWith(':doc');
    if (withDocs) term = term.slice(0, -4).trim();
    if (!term) return;
    setDocsOnly(withDocs);
    setResults(null);
    setNextStart(null);
    fetchPage(term, undefined, false, withDocs);
  };

  /**
   * Downloads a Gutenberg PDF into the shelf and (by default) opens it in the
   * built-in reader. No browser link is involved.
   */
  const addPdf = async (
    result: GutenbergResult,
    { open = true }: { open?: boolean } = {}
  ): Promise<boolean> => {
    const url = result.pdfUrl;
    if (!url) return false;
    const id = pdfBookId(result.gutenbergId);
    const book = {
      id,
      title: `${result.title} (PDF)`,
      author: result.author,
      format: 'pdf' as const,
      source: { kind: 'url' as const, url },
    };

    await addStoredBook(book);
    setShelfIds((ids) => new Set(ids).add(id));
    setPdfDownloads((current) => ({ ...current, [id]: null }));
    try {
      await downloadBook(book, (ratio) =>
        setPdfDownloads((current) => ({ ...current, [id]: ratio }))
      );
      if (open) router.push({ pathname: '/reader/[id]', params: { id } });
      return true;
    } catch (e) {
      Alert.alert(
        'PDF download failed',
        e instanceof Error ? e.message : 'Check your connection and try again.'
      );
      return false;
    } finally {
      setPdfDownloads((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    }
  };

  /** Resolves every PDF on the current page and downloads them in one go. */
  const fetchAllPdfs = async () => {
    if (!results || bulkBusy) return;
    setBulkBusy(true);
    try {
      const resolved = new Map<number, string>();
      for (const result of results) {
        if (result.pdfUrl) resolved.set(result.gutenbergId, result.pdfUrl);
      }

      const pending = results.filter(
        (result) => !result.pdfUrl && !pdfChecked[result.gutenbergId]
      );
      if (pending.length > 0) {
        await attachPdfUrls(pending, (gutenbergId, pdfUrl) => {
          setPdfChecked((current) => ({ ...current, [gutenbergId]: true }));
          if (!pdfUrl) return;
          resolved.set(gutenbergId, pdfUrl);
          setResults((current) =>
            current
              ? current.map((entry) =>
                  entry.gutenbergId === gutenbergId ? { ...entry, pdfUrl } : entry
                )
              : current
          );
        });
      }

      const targets = results.filter((result) => {
        const url = resolved.get(result.gutenbergId);
        return url && !shelfIds.has(pdfBookId(result.gutenbergId));
      });
      if (targets.length === 0) {
        Alert.alert(
          'No PDFs to fetch',
          'None of these results expose a PDF that is not already on your shelf.'
        );
        return;
      }

      let added = 0;
      for (const result of targets) {
        const withPdf = { ...result, pdfUrl: resolved.get(result.gutenbergId) };
        if (await addPdf(withPdf, { open: false })) added += 1;
      }
      Alert.alert(
        'PDFs fetched',
        `${added} PDF${added === 1 ? '' : 's'} added to your shelf.`
      );
    } finally {
      setBulkBusy(false);
    }
  };

  /** Last resort when no free library has the book: one targeted web search. */
  const searchWebForPdf = (term: string) => {
    const clean = term.trim().replace(/:doc$/, '').trim();
    if (!clean) return;
    const url = `https://duckduckgo.com/?q=${encodeURIComponent(`"${clean}" filetype:pdf`)}`;
    Linking.openURL(url).catch(() =>
      Alert.alert('Could not open browser', 'Search for the title plus filetype:pdf yourself.')
    );
  };

  /** Resolves an Internet Archive item's PDF, downloads it and opens it. */
  const addArchivePdf = async (
    result: ArchiveResult,
    { open = true }: { open?: boolean } = {}
  ): Promise<boolean> => {
    const id = `ia-${result.identifier}`;
    if (shelfIds.has(id)) {
      if (open) router.push({ pathname: '/reader/[id]', params: { id } });
      return true;
    }

    setPdfDownloads((current) => ({ ...current, [id]: null }));
    try {
      const pdf = await findArchivePdf(result.identifier);
      if (!pdf) {
        Alert.alert(
          'No PDF available',
          'This Internet Archive item has no downloadable PDF. Search the web for another copy?',
          [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Search web', onPress: () => searchWebForPdf(result.title) },
          ]
        );
        return false;
      }
      const book = {
        id,
        title: result.title,
        author: result.author,
        format: 'pdf' as const,
        source: { kind: 'url' as const, url: pdf.url },
      };
      await addStoredBook(book);
      setShelfIds((ids) => new Set(ids).add(id));
      await downloadBook(book, (ratio) =>
        setPdfDownloads((current) => ({ ...current, [id]: ratio }))
      );
      if (open) router.push({ pathname: '/reader/[id]', params: { id } });
      return true;
    } catch (e) {
      Alert.alert(
        'PDF download failed',
        e instanceof Error ? e.message : 'Check your connection and try again.'
      );
      return false;
    } finally {
      setPdfDownloads((current) => {
        const next = { ...current };
        delete next[id];
        return next;
      });
    }
  };

  /** Downloads every Internet Archive PDF on the current page. */
  const fetchAllArchivePdfs = async () => {
    if (!archiveResults || bulkBusy) return;
    setBulkBusy(true);
    try {
      let added = 0;
      for (const result of archiveResults) {
        if (await addArchivePdf(result, { open: false })) added += 1;
      }
      Alert.alert(
        'PDFs fetched',
        `${added} PDF${added === 1 ? '' : 's'} added to your shelf.`
      );
    } finally {
      setBulkBusy(false);
    }
  };

  const addBook = async (result: GutenbergResult) => {
    const book = {
      id: `g-${result.gutenbergId}`,
      title: result.title,
      author: result.author,
      source: {
        kind: 'url' as const,
        url: `https://www.gutenberg.org/ebooks/${result.gutenbergId}.epub.noimages`,
      },
    };
    await addStoredBook(book);
    setShelfIds((ids) => new Set(ids).add(book.id));
  };

  const handleImport = async () => {
    try {
      const book = await importBook();
      if (book) setShelfIds((ids) => new Set(ids).add(book.id));
    } catch (e) {
      Alert.alert('Import failed', e instanceof Error ? e.message : 'Could not import that file.');
    }
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[
        styles.content,
        { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 40 },
      ]}
      keyboardShouldPersistTaps="handled"
    >
      <View style={styles.headerRow}>
        <Pressable
          onPress={() => router.back()}
          hitSlop={12}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Text style={styles.back}>‹ Back</Text>
        </Pressable>
        <Text style={styles.heading}>Find books</Text>
      </View>

      <View style={styles.searchRow}>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder={
            source === 'archive' ? 'Search Internet Archive…' : 'Search Project Gutenberg…'
          }
          placeholderTextColor={colors.muted}
          returnKeyType="search"
          onSubmitEditing={runSearch}
          autoCorrect={false}
        />
        <Pressable
          style={styles.searchButton}
          onPress={runSearch}
          disabled={source === 'archive' ? archiveSearching : searching}
          accessibilityRole="button"
          accessibilityLabel={
            source === 'archive' ? 'Search Internet Archive' : 'Search Project Gutenberg'
          }
        >
          <Text style={styles.searchButtonText}>
            {(source === 'archive' ? archiveSearching : searching) ? '…' : 'Search'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.sourceRow}>
        {(['gutenberg', 'archive'] as const).map((value) => (
          <Pressable
            key={value}
            style={[styles.sourceChip, source === value && styles.sourceChipActive]}
            onPress={() => setSource(value)}
            accessibilityRole="button"
            accessibilityState={{ selected: source === value }}
            accessibilityLabel={
              value === 'gutenberg' ? 'Search Project Gutenberg' : 'Search Internet Archive'
            }
          >
            <Text
              style={[styles.sourceText, source === value && styles.sourceTextActive]}
            >
              {value === 'gutenberg' ? 'Project Gutenberg' : 'Internet Archive'}
            </Text>
          </Pressable>
        ))}
      </View>

      <Pressable style={styles.browseButton} onPress={() => router.push('/browse')}>
        <Text style={styles.browseButtonText}>📚 Browse catalogs in the app</Text>
      </Pressable>

      <Pressable
        style={styles.importButton}
        onPress={handleImport}
        accessibilityRole="button"
        accessibilityLabel="Import an EPUB or PDF from this device"
      >
        <Text style={styles.importButtonText}>+ Import an EPUB or PDF from this device</Text>
      </Pressable>

      {source === 'gutenberg' && searching && results === null ? (
        <ActivityIndicator style={styles.spinner} color={colors.accent} />
      ) : null}

      {source === 'gutenberg' && results !== null && results.length === 0 ? (
        <Text style={styles.empty}>No matches. Try another title or author.</Text>
      ) : null}

      {source === 'gutenberg' && results?.map((result) => {
        const bookId = `g-${result.gutenbergId}`;
        const onShelf = shelfIds.has(bookId);
        const pdfId = pdfBookId(result.gutenbergId);
        const pdfOnShelf = shelfIds.has(pdfId);
        const pdfDownloading = pdfDownloads[pdfId] !== undefined;
        const pdfResolved = pdfChecked[result.gutenbergId];
        return (
          <View key={bookId} style={styles.resultRow}>
            <View style={[styles.cover, { backgroundColor: coverColor(bookId) }]}>
              <Image
                source={{ uri: gutenbergCoverUrl(result.gutenbergId) }}
                style={styles.coverImage}
              />
            </View>
            <View style={styles.resultInfo}>
              <Text style={styles.resultTitle} numberOfLines={2}>
                {result.title}
              </Text>
              <Text style={styles.resultAuthor} numberOfLines={1}>
                {result.author}
              </Text>
            </View>
            {result.pdfUrl ? (
              pdfOnShelf ? (
                <Pressable
                  onPress={() =>
                    router.push({ pathname: '/reader/[id]', params: { id: pdfId } })
                  }
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Read the downloaded PDF of ${result.title}`}
                >
                  <Text style={styles.pdfButton}>📄 Read</Text>
                </Pressable>
              ) : pdfDownloading ? (
                <DownloadRing
                  progress={pdfDownloads[pdfId] ?? null}
                  strokeColor={colors.accent}
                  trackColor={colors.cardAlt}
                  textColor={colors.muted}
                />
              ) : (
                <Pressable
                  onPress={() => addPdf(result)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Download the PDF edition of ${result.title} and open it`}
                >
                  <Text style={styles.pdfButton}>📄 Get PDF</Text>
                </Pressable>
              )
            ) : docsOnly && pdfResolved ? (
              <Text style={styles.pdfMissing}>EPUB only</Text>
            ) : null}
            <Pressable
              style={[styles.addButton, onShelf && styles.addButtonDone]}
              onPress={() => addBook(result)}
              disabled={onShelf}
              accessibilityRole="button"
              accessibilityState={{ disabled: onShelf }}
              accessibilityLabel={
                onShelf ? `${result.title} is already on your shelf` : `Add ${result.title} to your shelf`
              }
            >
              <Text style={[styles.addButtonText, onShelf && styles.addButtonTextDone]}>
                {onShelf ? 'On shelf' : 'Add'}
              </Text>
            </Pressable>
          </View>
        );
      })}
      {source === 'gutenberg' && docsOnly && results !== null && results.length > 0 ? (
        <Pressable
          style={styles.bulkButton}
          onPress={fetchAllPdfs}
          disabled={bulkBusy}
          accessibilityRole="button"
          accessibilityLabel="Fetch all PDFs on this page"
        >
          <Text style={styles.bulkButtonText}>
            {bulkBusy ? 'Fetching PDFs…' : 'Fetch all PDFs on this page'}
          </Text>
        </Pressable>
      ) : null}
      {source === 'gutenberg' && results !== null && nextStart !== null ? (
        <Pressable
          style={styles.loadMore}
          onPress={() => fetchPage(lastQuery, nextStart, true, docsOnly)}
          disabled={searching}
        >
          <Text style={styles.loadMoreText}>{searching ? 'Loading…' : 'Load more results'}</Text>
        </Pressable>
      ) : null}

      {source === 'archive' && archiveSearching && archiveResults === null ? (
        <ActivityIndicator style={styles.spinner} color={colors.accent} />
      ) : null}

      {source === 'archive' && archiveResults !== null && archiveResults.length === 0 ? (
        <>
          <Text style={styles.empty}>
            No public PDF books found. Try a broader title or author.
          </Text>
          <Pressable
            style={styles.bulkButton}
            onPress={() => searchWebForPdf(query)}
            accessibilityRole="link"
            accessibilityLabel="Search the web for a PDF of this book"
          >
            <Text style={styles.bulkButtonText}>Search the web for a PDF</Text>
          </Pressable>
        </>
      ) : null}

      {source === 'archive' &&
        archiveResults?.map((result) => {
          const id = `ia-${result.identifier}`;
          const onShelf = shelfIds.has(id);
          const downloading = pdfDownloads[id] !== undefined;
          return (
            <View key={id} style={styles.resultRow}>
              <View style={[styles.cover, { backgroundColor: coverColor(id) }]}>
                <Image
                  source={{ uri: archiveCoverUrl(result.identifier) }}
                  style={styles.coverImage}
                />
              </View>
              <View style={styles.resultInfo}>
                <Text style={styles.resultTitle} numberOfLines={2}>
                  {result.title}
                </Text>
                <Text style={styles.resultAuthor} numberOfLines={1}>
                  {result.author}
                  {result.year ? ` · ${result.year}` : ''}
                </Text>
              </View>
              {onShelf ? (
                <Pressable
                  onPress={() => router.push({ pathname: '/reader/[id]', params: { id } })}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Read the downloaded PDF of ${result.title}`}
                >
                  <Text style={styles.pdfButton}>📄 Read</Text>
                </Pressable>
              ) : downloading ? (
                <DownloadRing
                  progress={pdfDownloads[id] ?? null}
                  strokeColor={colors.accent}
                  trackColor={colors.cardAlt}
                  textColor={colors.muted}
                />
              ) : (
                <Pressable
                  onPress={() => addArchivePdf(result)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={`Download the PDF of ${result.title} and open it`}
                >
                  <Text style={styles.pdfButton}>📄 Get PDF</Text>
                </Pressable>
              )}
            </View>
          );
        })}

      {source === 'archive' && archiveResults !== null && archiveResults.length > 0 ? (
        <Pressable
          style={styles.bulkButton}
          onPress={fetchAllArchivePdfs}
          disabled={bulkBusy}
          accessibilityRole="button"
          accessibilityLabel="Fetch all Internet Archive PDFs on this page"
        >
          <Text style={styles.bulkButtonText}>
            {bulkBusy ? 'Fetching PDFs…' : 'Fetch all PDFs on this page'}
          </Text>
        </Pressable>
      ) : null}

      {source === 'archive' && archiveResults !== null && archivePage < archiveTotalPages ? (
        <Pressable
          style={styles.loadMore}
          onPress={() => runArchiveSearch(archivePage + 1, true)}
          disabled={archiveSearching}
        >
          <Text style={styles.loadMoreText}>
            {archiveSearching ? 'Loading…' : 'Load more results'}
          </Text>
        </Pressable>
      ) : null}
    </ScrollView>
  );
}

const makeStyles = (colors: Palette) =>
  StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.bg },
    content: { paddingHorizontal: 20 },
    headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14, marginBottom: 18 },
    back: { color: colors.muted, fontSize: 15, fontWeight: '600' },
    heading: { color: colors.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.5 },
    searchRow: { flexDirection: 'row', gap: 8, marginBottom: 10 },
    searchInput: {
      flex: 1,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 14,
      paddingVertical: 11,
      color: colors.text,
      fontSize: 14,
    },
    searchButton: {
      backgroundColor: colors.accent,
      borderRadius: 12,
      paddingHorizontal: 16,
      justifyContent: 'center',
    },
    searchButtonText: { color: colors.bg, fontWeight: '700', fontSize: 14 },
    sourceRow: { flexDirection: 'row', gap: 8, marginBottom: 12 },
    sourceChip: {
      flex: 1,
      backgroundColor: colors.cardAlt,
      borderRadius: 10,
      paddingVertical: 9,
      alignItems: 'center',
    },
    sourceChipActive: { backgroundColor: colors.accent },
    sourceText: { color: colors.muted, fontSize: 12, fontWeight: '700' },
    sourceTextActive: { color: colors.bg },
    importButton: {
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      marginBottom: 18,
    },
    importButtonText: { color: colors.text, fontWeight: '600', fontSize: 13 },
    browseButton: {
      backgroundColor: colors.accentSoft,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      marginBottom: 10,
    },
    browseButtonText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
    spinner: { marginTop: 24 },
    loadMore: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      marginTop: 8,
    },
    loadMoreText: { color: colors.muted, fontWeight: '600', fontSize: 13 },
    bulkButton: {
      borderWidth: 1,
      borderColor: colors.accent,
      backgroundColor: colors.accentSoft,
      borderRadius: 12,
      paddingVertical: 12,
      alignItems: 'center',
      marginTop: 8,
    },
    bulkButtonText: { color: colors.accent, fontWeight: '700', fontSize: 13 },
    empty: { color: colors.muted, fontSize: 13, textAlign: 'center', marginTop: 24 },
    resultRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      backgroundColor: colors.card,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 14,
      padding: 12,
      marginBottom: 8,
    },
    cover: {
      width: 44,
      height: 64,
      borderRadius: 6,
      overflow: 'hidden',
      alignItems: 'center',
      justifyContent: 'center',
    },
    coverImage: { width: '100%', height: '100%' },
    resultInfo: { flex: 1, minWidth: 0 },
    resultTitle: { color: colors.text, fontSize: 14, fontWeight: '600', marginBottom: 2 },
    resultAuthor: { color: colors.muted, fontSize: 12 },
    pdfButton: { color: colors.accent, fontWeight: '700', fontSize: 12 },
    pdfMissing: { color: colors.muted, fontSize: 11 },
    addButton: {
      backgroundColor: colors.accentSoft,
      borderRadius: 9,
      paddingHorizontal: 14,
      paddingVertical: 8,
    },
    addButtonDone: { backgroundColor: colors.cardAlt },
    addButtonText: { color: colors.accent, fontWeight: '700', fontSize: 12 },
    addButtonTextDone: { color: colors.muted },
  });
