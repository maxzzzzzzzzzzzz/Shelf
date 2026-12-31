export type TextSegment = { start: number; text: string };

/**
 * Cuts a plain text book at line breaks into pieces of roughly `size`
 * characters. Laid out below each other they look like the whole text, but
 * highlighting a word only redraws one of them. The line break at each cut is
 * dropped, as the next piece starts on a new line anyway.
 */
export function splitSegments(content: string, size = 1500): TextSegment[] {
  const segments: TextSegment[] = [];
  let start = 0;
  while (content.length - start > size) {
    const cut = content.indexOf('\n', start + size);
    if (cut < 0) break;
    segments.push({ start, text: content.slice(start, cut) });
    start = cut + 1;
  }
  segments.push({ start, text: content.slice(start) });
  return segments;
}

/** Index of the segment holding character `offset`. */
export function segmentAt(segments: TextSegment[], offset: number): number {
  let low = 0;
  let high = segments.length - 1;
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);
    if (segments[mid].start <= offset) low = mid;
    else high = mid - 1;
  }
  return low;
}

type Box = { y: number; height: number; offsets: number[]; ys: number[] };

/** Translates between characters and scroll positions of the laid-out text. */
export class TextLayout {
  private boxes: Box[];
  private segments: TextSegment[];

  constructor(segments: TextSegment[]) {
    this.segments = segments;
    this.boxes = segments.map(() => ({ y: 0, height: 0, offsets: [], ys: [] }));
  }

  setBox(index: number, y: number, height: number): void {
    Object.assign(this.boxes[index], { y, height });
  }

  /** Lines come as rendered text: find each one's place in the source. */
  setLines(index: number, lines: { text?: string; y: number }[]): void {
    const { start, text: source } = this.segments[index];
    const offsets: number[] = [];
    let cursor = 0;
    for (const line of lines) {
      offsets.push(start + cursor);
      const text = (line.text ?? '').trimEnd();
      const found = text ? source.indexOf(text, cursor) : -1;
      cursor = found >= 0 ? found + text.length : cursor + (line.text ?? '').length;
    }
    Object.assign(this.boxes[index], { offsets, ys: lines.map((line) => line.y) });
  }

  /** Top of the line holding a character. */
  topOf(offset: number): number {
    const index = segmentAt(this.segments, offset);
    const { y, height, offsets, ys } = this.boxes[index];
    if (offsets.length === 0) {
      // No line layout (e.g. web): estimate within the segment.
      const { start, text } = this.segments[index];
      return y + ((offset - start) / Math.max(1, text.length)) * height;
    }
    return y + ys[Math.max(0, offsets.findLastIndex((at) => at <= offset))];
  }

  /** First character of the first line that is not above `top`. */
  characterAt(top: number): number {
    if (top <= 2) return 0;
    const last = this.boxes.length - 1;
    let index = this.boxes.findIndex((box) => box.y + box.height > top);
    if (index < 0) index = last;
    const { y, height, offsets, ys } = this.boxes[index];
    const { start, text } = this.segments[index];
    if (offsets.length === 0) {
      const into = height > 0 ? Math.min(1, Math.max(0, top - y) / height) : 0;
      return start + Math.floor(into * text.length);
    }
    const line = ys.findIndex((lineY) => y + lineY >= top);
    if (line >= 0) return offsets[line];
    return this.segments[index + 1]?.start ?? offsets[offsets.length - 1];
  }
}
