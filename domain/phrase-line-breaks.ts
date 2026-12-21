import type { PhraseNativeMarker } from '../shared/translation-types.ts';
import { normalizeText } from '../shared/utils.ts';

export interface PhraseTextSpan {
  offset: number;
  length: number;
}

export function normalizePhraseLineEndings(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

export function normalizePhraseTextWithLineBreaks(text: string): string {
  return normalizePhraseLineEndings(text).split('\n').map(normalizeText).join('\n');
}

export function isLiteralPhraseLineBreak(text: string): boolean {
  return text === '\n' || text === '\r\n' || text === '\r';
}

export function isPhraseLineBreakMarker({ label }: PhraseNativeMarker): boolean {
  return isLiteralPhraseLineBreak(label) ||
    label === '\\n' || label === '\\r' || label === '\\r\\n' ||
    /^<br(?:\s+[^<>]*?)?\s*\/?>$/i.test(label);
}

export function phraseSourceWithLineBreaks(
  source: string,
  markers: readonly PhraseNativeMarker[] = []
): string {
  let text = '';
  let offset = 0;
  for (const marker of markers) {
    if (!isPhraseLineBreakMarker(marker)) continue;
    if (marker.offset < offset || !source.startsWith(marker.label, marker.offset)) return source;
    // Normalize each gap independently. A chip ending in CR next to a plain
    // LF (or the reverse) represents two breaks, even at adjacent offsets.
    text += normalizePhraseLineEndings(source.slice(offset, marker.offset)) + '\n';
    offset = marker.offset + marker.label.length;
  }
  return text + normalizePhraseLineEndings(source.slice(offset));
}

/** Read text between native marker spans while keeping offsets in the original string. */
export function readPlainPhraseLineBreaks(
  text: string,
  markers: readonly PhraseTextSpan[]
): PhraseTextSpan[] {
  const breaks: PhraseTextSpan[] = [];
  let start = 0;
  const read = (end: number) => {
    for (const match of text.slice(start, end).matchAll(/\r\n|[\r\n]/g)) {
      breaks.push({ offset: start + match.index, length: match[0].length });
    }
  };
  for (const marker of markers) {
    read(marker.offset);
    start = marker.offset + marker.length;
  }
  read(text.length);
  return breaks;
}
