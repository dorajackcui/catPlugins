import type { RunPhase } from './state-types.ts';
import type { EditorPlatform } from './editor-platform.ts';
import type { FillOptions, TranslationEntry } from './translation-types.ts';

export interface ParseExcelRequest {
  type: 'PARSE_EXCEL';
  payload: {
    fileName: string;
    bytes: number[];
  };
}

export interface RunPreviewRequest {
  type: 'RUN_PREVIEW';
  payload?: {
    fillOptions?: FillOptions;
  };
}

export interface RunFillRequest {
  type: 'RUN_FILL';
  payload: {
    fillOptions: FillOptions;
  };
}

export interface ExportSourcesRequest {
  type: 'EXPORT_SOURCES';
}

export interface StopRunRequest {
  type: 'STOP_RUN';
}

export interface GetStateRequest {
  type: 'GET_STATE';
}

export interface SetFillOptionsRequest {
  type: 'SET_FILL_OPTIONS';
  payload: {
    fillOptions: FillOptions;
  };
}

export interface SetEditorPlatformRequest {
  type: 'SET_EDITOR_PLATFORM';
  payload: { editorPlatform: EditorPlatform | null };
}

export interface ReportRunProgressRequest {
  type: 'REPORT_RUN_PROGRESS';
  payload: {
    runId: string;
    phase?: Extract<RunPhase, 'running' | 'stopping'>;
    scannedCount?: number;
    filledCount?: number;
    plannedFillCount?: number | null;
    message?: string;
  };
}

export interface MemoqDebuggerPrepareRequest {
  type: 'MEMOQ_DEBUGGER_PREPARE';
}

export interface DebuggerPrepareRequest {
  type: 'DEBUGGER_PREPARE';
}

export interface MemoqDebuggerWriteTextRequest {
  type: 'MEMOQ_DEBUGGER_WRITE_TEXT';
  payload: {
    x: number;
    y: number;
    text: string;
  };
}

export interface MemoqDebuggerInsertFocusedTextRequest {
  type: 'MEMOQ_DEBUGGER_INSERT_FOCUSED_TEXT';
  payload: { text: string };
}

export type DebuggerInputOperation =
  | {
      type: 'text';
      text: string;
    }
  | {
      type: 'key';
      key: 'F9';
    }
  | {
      type: 'phraseTag';
      id: number;
    }
  | {
      type: 'phraseLineBreak';
    }
  | {
      type: 'wait';
      milliseconds: number;
    }
  | {
      type: 'click';
      x: number;
      y: number;
    }
  | {
      type: 'moveLeft';
      count: number;
    }
  | {
      type: 'moveRight';
      count: number;
    }
  | {
      type: 'selectLeft';
    }
  | {
      type: 'deleteForward';
    }
  | {
      type: 'undo';
    };

export interface DebuggerInputPoint {
  x: number;
  y: number;
}

export type DebuggerInputSequence = { operations: DebuggerInputOperation[] } & (
  | (DebuggerInputPoint & { alreadyFocused?: true })
  | { alreadyFocused: true }
);

export interface DebuggerInputSequenceRequest {
  type: 'DEBUGGER_INPUT_SEQUENCE';
  payload: DebuggerInputSequence;
}

export type BackgroundRequest =
  | ParseExcelRequest
  | RunPreviewRequest
  | RunFillRequest
  | ExportSourcesRequest
  | StopRunRequest
  | GetStateRequest
  | SetFillOptionsRequest
  | SetEditorPlatformRequest
  | ReportRunProgressRequest
  | DebuggerPrepareRequest
  | MemoqDebuggerPrepareRequest
  | MemoqDebuggerWriteTextRequest
  | MemoqDebuggerInsertFocusedTextRequest
  | DebuggerInputSequenceRequest;

export interface ContentScanRequest {
  type: 'CONTENT_SCAN';
  payload: {
    editorPlatform: EditorPlatform;
    runId: string;
    scanFromTop?: boolean;
    readOriginalTags?: boolean;
    maxPasses?: number;
    maxSegments?: number;
  };
}

export interface ContentFillRequest {
  type: 'CONTENT_FILL';
  payload: {
    editorPlatform: EditorPlatform;
    runId: string;
    entries: TranslationEntry[];
    fillOptions: FillOptions;
    plannedFillCount: number | null;
    scanFromTop?: boolean;
    maxPasses?: number;
    maxSegments?: number;
  };
}

export interface ContentStopRequest {
  type: 'CONTENT_STOP';
}

export type ContentRequest =
  | ContentScanRequest
  | ContentFillRequest
  | { type: 'CONTENT_PING' }
  | ContentStopRequest;

export type ApiResponse<T> =
  | {
      ok: true;
      data: T;
    }
  | {
      ok: false;
      error: string;
    };
