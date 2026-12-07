import type { PageSegment, TranslationEntry } from '../shared/translation-types.ts';
import { normalizeText } from '../shared/utils.ts';
import { normalizePhraseTextWithLineBreaks, phraseSourceWithLineBreaks } from './phrase-line-breaks.ts';

type EntryIndex = Map<string, TranslationEntry | null>;

export class PhraseSourceLookup {
  private readonly numbered: EntryIndex = new Map();
  private readonly original: EntryIndex = new Map();

  constructor(entries: readonly TranslationEntry[]) {
    for (const entry of entries) {
      if (entry.rowNumber) {
        add(this.numbered, rowKey(entry.rowNumber, entry.sourceNormalized), entry);
      } else {
        add(this.original, entry.sourceNormalized, entry);
      }
    }
  }

  find(segment: PageSegment): TranslationEntry | null | undefined {
    const { rowNumber, sourceNormalized, sourceRaw, phraseSourceMarkers } = segment;
    const withLineBreaks = phraseSourceWithLineBreaks(sourceRaw, phraseSourceMarkers);
    const projected = withLineBreaks === sourceRaw ? undefined : normalizePhraseTextWithLineBreaks(withLineBreaks);
    const find = (index: EntryIndex, row?: string) => {
      const key = (source: string) => row ? rowKey(row, source) : source;
      const exact = index.get(key(sourceNormalized));
      if (exact !== undefined || projected === undefined) return exact;

      const candidate = index.get(key(normalizeText(projected)));
      if (candidate === null || candidate && normalizePhraseTextWithLineBreaks(candidate.sourceRaw) === projected) {
        return candidate;
      }
    };
    const numbered = rowNumber ? find(this.numbered, rowNumber) : undefined;
    return numbered === undefined ? find(this.original) : numbered;
  }
}

export function phraseTargetText(entry: TranslationEntry): string {
  return entry.phraseTargetRaw ?? entry.targetRaw;
}

function add(index: EntryIndex, key: string, entry: TranslationEntry): void {
  const existing = index.get(key);
  if (existing === undefined) index.set(key, entry);
  else if (existing && (phraseTargetText(existing) !== phraseTargetText(entry) ||
    markerKey(existing) !== markerKey(entry))) index.set(key, null);
}

function markerKey(entry: TranslationEntry): string | undefined {
  const target = entry.phraseExportedTarget;
  return target?.text === phraseTargetText(entry) ? JSON.stringify(target.markers) : undefined;
}

function rowKey(rowNumber: string, source: string): string {
  return `${rowNumber}:${source}`;
}
