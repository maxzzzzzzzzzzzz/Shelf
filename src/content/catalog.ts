import type { Book } from '@/lib/types';

/**
 * Curated starter shelf.
 *
 * `bundled` books ship with the app (offline). `url` books are downloaded on
 * first open - this is the seam where a remote curated catalog can plug in
 * later without an app update.
 */
export const CURATED_BOOKS: Book[] = [
  {
    id: 'yellow-wallpaper',
    title: 'The Yellow Wallpaper',
    author: 'Charlotte Perkins Gilman',
    source: { kind: 'bundled', asset: require('../../assets/books/yellow-wallpaper.epub') },
  },
  {
    id: 'metamorphosis',
    title: 'The Metamorphosis',
    author: 'Franz Kafka',
    source: { kind: 'bundled', asset: require('../../assets/books/metamorphosis.epub') },
  },
  {
    id: 'art-of-war',
    title: 'The Art of War',
    author: 'Sun Tzu',
    source: { kind: 'bundled', asset: require('../../assets/books/art-of-war.epub') },
  },
  {
    id: 'alice-wonderland',
    title: "Alice's Adventures in Wonderland",
    author: 'Lewis Carroll',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/11.epub.noimages' },
  },
  {
    id: 'meditations',
    title: 'Meditations',
    author: 'Marcus Aurelius',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/2680.epub.noimages' },
  },
  {
    id: 'pride-and-prejudice',
    title: 'Pride and Prejudice',
    author: 'Jane Austen',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/1342.epub.noimages' },
  },
  {
    id: 'frankenstein',
    title: 'Frankenstein',
    author: 'Mary Shelley',
    source: { kind: 'bundled', asset: require('../../assets/books/frankenstein.epub') },
  },
  {
    id: 'sherlock-holmes',
    title: 'The Adventures of Sherlock Holmes',
    author: 'Arthur Conan Doyle',
    source: { kind: 'bundled', asset: require('../../assets/books/sherlock-holmes.epub') },
  },
  {
    id: 'dracula',
    title: 'Dracula',
    author: 'Bram Stoker',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/345.epub.noimages' },
  },
  {
    id: 'dorian-gray',
    title: 'The Picture of Dorian Gray',
    author: 'Oscar Wilde',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/174.epub.noimages' },
  },
  {
    id: 'time-machine',
    title: 'The Time Machine',
    author: 'H. G. Wells',
    source: { kind: 'bundled', asset: require('../../assets/books/time-machine.epub') },
  },
  {
    id: 'walden',
    title: 'Walden',
    author: 'Henry David Thoreau',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/205.epub.noimages' },
  },
  {
    id: 'moby-dick',
    title: 'Moby Dick',
    author: 'Herman Melville',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/2701.epub.noimages' },
  },
  {
    id: 'great-gatsby',
    title: 'The Great Gatsby',
    author: 'F. Scott Fitzgerald',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/64317.epub.noimages' },
  },
  {
    id: 'leaves-of-grass',
    title: 'Leaves of Grass',
    author: 'Walt Whitman',
    source: { kind: 'url', url: 'https://www.gutenberg.org/ebooks/1322.epub.noimages' },
  },
];
