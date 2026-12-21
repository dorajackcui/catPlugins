import type { PageSegment, TranslationEntry } from '../shared/translation-types.ts';
import { sourceTextKey } from '../shared/utils.ts';
import { isLiteralPhraseLineBreak, phraseSourceWithLineBreaks } from './phrase-line-breaks.ts';

type EntryIndex = Map<string, TranslationEntry | null>;

export class PhraseSourceLookup {
  private readonly numbered: EntryIndex = new Map();
  private readonly original: EntryIndex = new Map();

  constructor(entries: readonly TranslationEntry[]) {
    for (const entry of entries) {
      const source = sourceTextKey(entry.sourceRaw);
      if (entry.rowNumber) {
        add(this.numbered, rowKey(entry.rowNumber, source), entry);
      } else {
        add(this.original, source, entry);
      }
    }
  }

  find(segment: PageSegment): TranslationEntry | null | undefined {
    const { rowNumber, sourceRaw, phraseSourceMarkers } = segment;
    const literal = phraseSourceMarkers?.filter(marker => isLiteralPhraseLineBreak(marker.label));
    const exactSource = sourceTextKey(literal?.length ? phraseSourceWithLineBreaks(sourceRaw, literal) : sourceRaw);
    const projected = phraseSourceMarkers?.length
      ? sourceTextKey(phraseSourceWithLineBreaks(sourceRaw, phraseSourceMarkers))
      : exactSource;
    const find = (index: EntryIndex, row?: string) => {
      const key = (source: string) => row ? rowKey(row, source) : source;
      const exact = index.get(key(exactSource));
      if (exact !== undefined || projected === exactSource) return exact;
      return index.get(key(projected));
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
