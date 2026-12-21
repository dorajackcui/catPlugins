import assert from 'node:assert/strict';
import test from 'node:test';

import { utils as xlsxUtils, write } from 'xlsx';

import { parseExcelBuffer } from '../background/excel.ts';
import type { RuntimeSegment } from '../content/dom.ts';
import {
  FillRunner,
  type FillRunProgress,
  type FillRunnerPort,
  type FillRunnerRuntime,
  type FillRunnerScanner
} from '../content/fill-runner.ts';
import type { MemoqFillExecutionContext } from '../platforms/runtime.ts';
import { normalizeText } from '../shared/utils.ts';
import type {
  FillOutcome,
  TranslationEntry
} from '../shared/types.ts';

type CallbackResult = 'stop' | 'rescan' | 'continue';

function makeSegment(
  platform: RuntimeSegment['platform'],
  domId: string,
  sourceRaw: string,
  targetRaw = ''
): RuntimeSegment {
  return {
    domId,
    sourceRaw,
    sourceNormalized: sourceRaw,
    occurrenceIndex: 1,
    targetRaw,
    isEmptyTarget: targetRaw === '',
    placeholderTokens: [],
    targetElement: {} as HTMLElement,
    platform
  };
}

function makeEntries(segments: RuntimeSegment[]): TranslationEntry[] {
  return segments.map((segment, index) => ({
    rowIndex: index + 2,
    sourceRaw: segment.sourceRaw,
    sourceNormalized: segment.sourceNormalized,
    targetRaw: `Translation ${index + 1}`,
    occurrenceIndex: segment.occurrenceIndex
  }));
}

function createHarness(options: {
  segments: RuntimeSegment[];
  currentValues?: Record<string, string>;
  outcomes?: Record<string, FillOutcome>;
  memoqActive?: boolean;
  prepareError?: Error;
}) {
  const events: string[] = [];
  const callbackResults: CallbackResult[] = [];
  const fillCalls: Array<{
    domId: string;
    value: string;
    context?: MemoqFillExecutionContext;
  }> = [];
  const editableReads: string[] = [];
  const progressReports: Array<{ runId: string; progress: FillRunProgress }> = [];
  const delays: number[] = [];
  const stopAwareWaits: number[] = [];
  const infoLogs: Array<{ label: string; payload: Record<string, unknown> }> = [];
  const warningLogs: Array<{ label: string; payload: Record<string, unknown> }> = [];
  const errorLogs: Array<{ label: string; payload: Record<string, unknown> }> = [];
  let assertNotStoppedCalls = 0;
  let scannerOptions: Parameters<FillRunnerScanner['collect']>[1];

  const scanner: FillRunnerScanner = {
    async collect(onSegment, nextScannerOptions) {
      scannerOptions = nextScannerOptions;
      for (const [index, segment] of options.segments.entries()) {
        events.push(`scan:${segment.domId}`);
        const result = await onSegment?.(segment, {
          scanPass: index + 1,
          scrollTop: 100 + index,
          scrollMode: index % 2 === 0 ? 'native' : 'synthetic'
        });
        callbackResults.push(result ?? 'continue');
        if (result === 'stop') {
          break;
        }
      }
      return options.segments;
    }
  };

  const runtime: FillRunnerRuntime = {
    isMemoqActive: () => options.memoqActive === true,
    async prepareMemoqTrustedInput() {
      events.push('prepare');
      if (options.prepareError) {
        throw options.prepareError;
      }
    },
    getEditableValue(segment) {
      editableReads.push(segment.domId);
      return options.currentValues?.[segment.domId] ?? '';
    },
    async fillSegment(segment, value, context) {
      events.push(`fill:${segment.domId}`);
      fillCalls.push({ domId: segment.domId, value, context: context?.memoq });
      return (
        options.outcomes?.[segment.domId] ?? {
          domId: segment.domId,
          filled: true
        }
      );
    }
  };

  const port: FillRunnerPort = {
    scanner,
    runtime,
    async reportProgress(runId, progress) {
      progressReports.push({ runId, progress });
    },
    assertNotStopped() {
      assertNotStoppedCalls += 1;
    },
    async waitWithStopChecks(delayMs) {
      stopAwareWaits.push(delayMs);
    },
    async delay(delayMs) {
      delays.push(delayMs);
    },
    logInfo(label, payload) {
      infoLogs.push({ label, payload });
    },
    logWarn(label, payload) {
      warningLogs.push({ label, payload });
    },
    logError(label, payload) {
      errorLogs.push({ label, payload });
    }
  };

  return {
    runner: new FillRunner(port),
    events,
    callbackResults,
    fillCalls,
    editableReads,
    progressReports,
    delays,
    stopAwareWaits,
    infoLogs,
    warningLogs,
    errorLogs,
    getAssertNotStoppedCalls: () => assertNotStoppedCalls,
    getScannerOptions: () => scannerOptions
  };
}

test('GientTrans fills rows 98 and 118 from distinct Excel sources with and without {0}', async () => {
  const tagged = ['绘影集等级：{0}', '', '絵装集レベル：{0}'];
  const plain = ['绘影集等级：', '', '絵装集レベル：'];
  for (const rows of [[tagged, plain], [plain, tagged]]) {
    const workbook = xlsxUtils.book_new();
    xlsxUtils.book_append_sheet(workbook, xlsxUtils.aoa_to_sheet([
      ['source', 'msgstr EN', 'Target'], ...rows
    ]), 'Sheet1');
    const { entries } = parseExcelBuffer(write(workbook, { bookType: 'xlsx', type: 'array' }), 'levels.xlsx');
    for (const validatePlaceholders of [false, true]) {
      const { runner, fillCalls } = createHarness({ segments: [
        { ...makeSegment('gientrans', '98', tagged[0]), rowNumber: '98', placeholderTokens: ['{0}'] },
        { ...makeSegment('gientrans', '118', plain[0], tagged[2]), rowNumber: '118' }
      ] });
      const result = await runner.run('levels', entries, { autoStopAfterFilledCount: null, validatePlaceholders }, 2);
      assert.deepEqual(fillCalls.map(({ domId, value }) => [domId, value]), [
        ['98', '絵装集レベル：{0}'],
        ['118', '絵装集レベル：']
      ]);
      assert.deepEqual(result.preview.items.map(item => item.excelRowIndex),
        [rows.indexOf(tagged) + 2, rows.indexOf(plain) + 2]);
    }
  }
});

test('Fill distinguishes spaces, line breaks and tabs regardless of Excel order', async () => {
  const rows = [['A B', 'space'], ['A\nB', 'break'], ['A\n\nB', 'two breaks'],
    ['A\tB', 'tab'], ['\nA B', 'leading break'], ['A B\t', 'trailing tab']];
  const workbook = xlsxUtils.book_new();
  xlsxUtils.book_append_sheet(workbook, xlsxUtils.aoa_to_sheet([
    ['source', 'target'], ...[...rows].reverse()
  ]), 'Sheet1');
  const { entries } = parseExcelBuffer(write(workbook, { bookType: 'xlsx', type: 'array' }), 'spacing.xlsx');
  for (const platform of ['gientrans', 'memoq', 'phrase'] as const) {
    const segments = rows.map(([source], i) => ({
      ...makeSegment(platform, String(i), source.replaceAll('\n', '\r\n')),
      sourceNormalized: normalizeText(source)
    }));
    const { runner, fillCalls } = createHarness({ segments, memoqActive: platform === 'memoq' });
    await runner.run('spacing', entries, { autoStopAfterFilledCount: null, validatePlaceholders: false }, null);
    assert.deepEqual(fillCalls.map(call => call.value), rows.map(row => row[1]), platform);
  }
});

test('FillRunner preserves memoQ preparation, platform routing, and fill timing', async () => {
  const segments = [
    makeSegment('memoq', 'memoq-1', 'MemoQ source'),
    makeSegment('gientrans', 'gientrans-1', 'GientTrans source', 'Existing target'),
    makeSegment('phrase', 'phrase-1', 'Phrase source')
  ];
  const harness = createHarness({
    segments,
    memoqActive: true,
    currentValues: {
      'gientrans-1': 'Existing target'
    }
  });

  const result = await harness.runner.run(
    'run-1',
    makeEntries(segments),
    { autoStopAfterFilledCount: null, validatePlaceholders: false },
    3,
    {
      maxPasses: 7.8,
      maxSegments: 9.2,
      scanFromTop: true,
      startFromMarker: true
    }
  );

  assert.deepEqual(harness.events, [
    'prepare',
    'scan:memoq-1',
    'fill:memoq-1',
    'scan:gientrans-1',
    'fill:gientrans-1',
    'scan:phrase-1',
    'fill:phrase-1'
  ]);
  assert.deepEqual(harness.editableReads, ['gientrans-1', 'phrase-1']);
  assert.deepEqual(
    harness.fillCalls.map(({ domId, value }) => ({ domId, value })),
    [
      { domId: 'memoq-1', value: 'Translation 1' },
      { domId: 'gientrans-1', value: 'Translation 2' },
      { domId: 'phrase-1', value: 'Translation 3' }
    ]
  );
  assert.deepEqual(harness.fillCalls[0]?.context, {
    runId: 'run-1',
    sequence: 1,
    scanPass: 1,
    scrollTop: 100,
    scrollMode: 'native'
  });
  assert.equal(harness.fillCalls[1]?.context, undefined);
  assert.equal(harness.fillCalls[2]?.context, undefined);
  assert.deepEqual(harness.callbackResults, ['rescan', 'continue', 'rescan']);
  assert.deepEqual(harness.delays, [320, 180, 180]);
  assert.deepEqual(harness.getScannerOptions(), {
    maxPasses: 7,
    maxSegments: 9,
    restoreScrollPosition: false,
    scanFromTop: true,
    startFromMarker: true
  });
  assert.deepEqual(result.filledDomIds, ['memoq-1', 'gientrans-1', 'phrase-1']);
  assert.equal(result.filledCount, 3);
  assert.equal(result.preview.totalSegments, 3);
  assert.equal(result.stopReason, undefined);
  assert.equal(harness.infoLogs[0]?.label, 'memoQ fill run:start');
  assert.equal(harness.infoLogs.at(-1)?.label, 'memoQ fill run:complete');
  assert.equal(harness.getAssertNotStoppedCalls(), 6);
});

test('FillRunner creates a verified memoQ marker plan for a file-tag workbook automatically', async () => {
  const segment = makeSegment(
    'memoq',
    'memoq-marker-1',
    '到达等级<1>后解锁'
  );
  segment.placeholderTokens = ['<1>'];
  const harness = createHarness({ segments: [segment], memoqActive: true });

  const result = await harness.runner.run(
    'run-marker',
    [
      {
        rowIndex: 2,
        sourceRaw: '到达等级{0}后解锁',
        sourceNormalized: '到达等级{0}后解锁',
        targetRaw: 'レベル{0}到達で解放',
        occurrenceIndex: 1
      }
    ],
    {
      autoStopAfterFilledCount: null,
      validatePlaceholders: true
    },
    1
  );

  assert.equal(result.filledCount, 1);
  assert.deepEqual(harness.fillCalls[0]?.context?.markerFillPlan, {
    method: 'f9',
    expectedTarget: 'レベル<1>到達で解放',
    skeletonTarget: 'レベル\uE000到達で解放',
    anchors: [{ sentinel: '\uE000', markers: ['<1>'] }]
  });
});

test('FillRunner maps tags with the current view and the workbook alone, including older uploads', async () => {
  for (const [sourceRaw, targetRaw, originalSource, filledCount] of [
    ['Pattern <1>', 'Motif <1>', undefined, 1],
    ['Pattern {token}', 'Motif {token}', undefined, 1],
    ['Pattern <1>', 'Motif {token}', 'Pattern {token}', 1],
    ['Pattern <1>', 'Motif {token}', undefined, 0],
    ['Pattern <1>', 'Motif <9>', undefined, 0]
  ] as const) {
    const segment = makeSegment('memoq', '814', 'Pattern <1>');
    segment.rowNumber = '814';
    const harness = createHarness({ segments: [segment], memoqActive: true });
    const oldSettings = { enableMemoqMarkerFill: false, validatePlaceholders: false, autoStopAfterFilledCount: null };
    const result = await harness.runner.run('tags', [{
      rowNumber: '814', rowIndex: 2, sourceRaw, sourceNormalized: sourceRaw,
      originalSource, targetRaw, occurrenceIndex: 1
    }], oldSettings, 1);
    assert.equal(result.filledCount, filledCount);
    if (result.filledCount) assert.equal(harness.fillCalls[0]?.context?.markerFillPlan?.expectedTarget, 'Motif <1>');
  }
});

test('FillRunner uses the matched entry for a native plan and keeps DOM and writer data out of Preview', async () => {
  const segment = makeSegment('memoq', '906', 'A<1>B<2>C<3>');
  segment.rowNumber = '906';
  segment.memoqSourceMarkers = ['<1>', '<2>', '<3>'];
  segment.scanElement = {} as HTMLElement;
  segment.scanFingerprint = 'live row';
  const harness = createHarness({ segments: [segment], memoqActive: true });
  const expectedTarget = 'Cible <1><2><2><1>';
  const result = await harness.runner.run('native', [
    { rowIndex: 2, sourceRaw: 'Another row', sourceNormalized: 'Another row', targetRaw: 'Autre', occurrenceIndex: 1 },
    { rowIndex: 2, rowNumber: '906', sourceRaw: segment.sourceRaw, sourceNormalized: segment.sourceRaw,
      targetRaw: expectedTarget, occurrenceIndex: 1 }
  ], { validatePlaceholders: true, autoStopAfterFilledCount: null }, 1);

  assert.equal(result.filledCount, 1);
  assert.deepEqual(harness.fillCalls[0]?.context?.markerFillPlan, { method: 'webtrans', expectedTarget });
  const [item] = result.preview.items;
  assert.equal(item.translation, expectedTarget);
  for (const field of ['targetElement', 'scanElement', 'scanFingerprint', 'markerFillPlan']) {
    assert.equal(field in item, false);
  }
});

test('FillRunner stops Phrase when a target becomes non-empty before writing', async () => {
  const segment = makeSegment('phrase', 'phrase-1', 'Phrase source');
  const harness = createHarness({
    segments: [segment],
    currentValues: {
      'phrase-1': 'Changed after scan'
    }
  });

  const result = await harness.runner.run(
    'run-phrase',
    makeEntries([segment]),
    { autoStopAfterFilledCount: null, validatePlaceholders: false },
    1
  );

  assert.deepEqual(harness.fillCalls, []);
  assert.deepEqual(harness.callbackResults, ['stop']);
  assert.deepEqual(harness.delays, []);
  assert.equal(result.filledCount, 0);
  assert.equal(
    result.stopReason,
    'Stopped at Phrase segment phrase-1: Target is no longer empty. Source="Phrase source"'
  );
  assert.equal(
    harness.progressReports.at(-1)?.progress.message,
    result.stopReason
  );
});

test('FillRunner keeps GientTrans failures non-fatal and continues scanning', async () => {
  const segments = [
    makeSegment('gientrans', 'gientrans-1', 'First source'),
    makeSegment('gientrans', 'gientrans-2', 'Second source')
  ];
  const harness = createHarness({
    segments,
    outcomes: {
      'gientrans-1': {
        domId: 'gientrans-1',
        filled: false,
        reason: 'First write failed.'
      }
    }
  });

  const result = await harness.runner.run(
    'run-gientrans',
    makeEntries(segments),
    { autoStopAfterFilledCount: null, validatePlaceholders: false },
    2
  );

  assert.deepEqual(
    harness.fillCalls.map(({ domId }) => domId),
    ['gientrans-1', 'gientrans-2']
  );
  assert.deepEqual(harness.callbackResults, ['continue', 'continue']);
  assert.deepEqual(harness.delays, [180, 180]);
  assert.deepEqual(result.filledDomIds, ['gientrans-2']);
  assert.equal(result.stopReason, undefined);
});

test('FillRunner auto-stops at the normalized successful-fill limit', async () => {
  const segments = [
    makeSegment('phrase', 'phrase-1', 'First source'),
    makeSegment('phrase', 'phrase-2', 'Second source'),
    makeSegment('phrase', 'phrase-3', 'Third source')
  ];
  const harness = createHarness({ segments });

  const result = await harness.runner.run(
    'run-auto-stop',
    makeEntries(segments),
    { autoStopAfterFilledCount: 2.9, validatePlaceholders: false },
    3
  );

  assert.deepEqual(
    harness.fillCalls.map(({ domId }) => domId),
    ['phrase-1', 'phrase-2']
  );
  assert.deepEqual(harness.callbackResults, ['rescan', 'stop']);
  assert.deepEqual(harness.delays, [180]);
  assert.equal(result.stoppedByAutoStop, true);
  assert.equal(result.autoStopAfterFilledCount, 2);
  assert.equal(result.filledCount, 2);
  assert.equal(result.preview.totalSegments, 2);
});

test('FillRunner keeps the 200-fill stop-aware cooldown for large non-Phrase runs', async () => {
  const segments = Array.from({ length: 200 }, (_, index) =>
    makeSegment('gientrans', `gientrans-${index + 1}`, `Source ${index + 1}`)
  );
  const harness = createHarness({ segments });

  const result = await harness.runner.run(
    'run-cooldown',
    makeEntries(segments),
    { autoStopAfterFilledCount: null, validatePlaceholders: false },
    301
  );

  assert.equal(result.filledCount, 200);
  assert.deepEqual(harness.stopAwareWaits, [20_000]);
  assert.equal(
    harness.progressReports.some(
      ({ progress }) => progress.message === 'Cooling down for 20 seconds...'
    ),
    true
  );
  assert.equal(harness.delays.length, 200);
  assert.equal(harness.delays.every((delayMs) => delayMs === 180), true);
});

test('a filtered memoQ run reports actual counts and still pauses on a large workbook', async () => {
  const rows = Array.from({ length: 301 }, (_, index) =>
    makeSegment('memoq', String(index + 1), `Source ${index + 1}`)
  );
  const harness = createHarness({ segments: rows.slice(0, 200), memoqActive: true });
  const result = await harness.runner.run('filtered', makeEntries(rows),
    { autoStopAfterFilledCount: 500, validatePlaceholders: false }, null);
  assert.equal(result.filledCount, 200);
  assert.deepEqual(harness.stopAwareWaits, [20_000]);
  assert.equal(harness.progressReports.every(({ progress }) => progress.plannedFillCount == null), true);
});

test('FillRunner reports memoQ prepare failures before scanning', async () => {
  const segment = makeSegment('memoq', 'memoq-1', 'MemoQ source');
  const harness = createHarness({
    segments: [segment],
    memoqActive: true,
    prepareError: new Error('Debugger attach failed.')
  });
  let runError: unknown;

  try {
    await harness.runner.run(
      'run-prepare-failure',
      makeEntries([segment]),
      { autoStopAfterFilledCount: null, validatePlaceholders: false },
      1
    );
  } catch (error) {
    runError = error;
  }

  assert.equal(
    runError instanceof Error ? runError.message : null,
    'Debugger attach failed.'
  );
  assert.deepEqual(harness.events, ['prepare']);
  assert.equal(harness.errorLogs[0]?.label, 'memoQ debugger:prepare-failure');
  assert.equal(
    harness.errorLogs[0]?.payload.error,
    'Debugger attach failed.'
  );
});
