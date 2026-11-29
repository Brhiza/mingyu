import * as React from 'react';
import type { Method } from '../../../method-meta';
import { saveDivinationRecord } from '../../../v2-ui/cases-store';

export interface RestoredDivinationRef {
  boardSignature: string;
  recordId: string;
  question?: string;
}

export interface UseAutoDivinationHistoryOptions {
  enabled: boolean;
  method: Method | 'shiyue-oracle';
  methodLabel?: string;
  boardSignature: string;
  question: string;
  payload: Record<string, unknown> | null;
  result: unknown | null;
  mode: 'immediate' | 'on-engage';
  restoredRecord?: RestoredDivinationRef | null;
}

/**
 * 从算子返回结果中提取可用于历史记录展示的摘要标题。
 */
export function extractDivinationSummaryTitle(result: unknown): string {
  if (!result || typeof result !== 'object') return '';
  const summary = (result as { summary?: { title?: unknown } }).summary;
  return typeof summary?.title === 'string' ? summary.title.trim() : '';
}

/**
 * 在每次有效排盘、起卦、抽牌或摇签完成后自动写入历史记录；
 * 同一盘面下补充或修改问题时原地更新当前记录，避免产生刷屏重复条。
 */
export function useAutoDivinationHistory(options: UseAutoDivinationHistoryOptions): {
  saveNow: () => void;
} {
  const {
    enabled,
    method,
    methodLabel,
    boardSignature,
    question,
    payload,
    result,
    mode,
    restoredRecord,
  } = options;

  const savedRef = React.useRef<{
    boardSignature: string;
    recordId: string;
    lastQuestion: string;
    lastInputJson: string;
  } | null>(null);
  const timerRef = React.useRef<number | null>(null);
  const restoredAppliedRef = React.useRef<string | null>(null);

  const payloadJson = React.useMemo(
    () => (payload ? JSON.stringify(payload) : ''),
    [payload],
  );

  const latestRef = React.useRef({
    enabled,
    method,
    methodLabel,
    boardSignature,
    question,
    payload,
    payloadJson,
    result,
  });
  latestRef.current = {
    enabled,
    method,
    methodLabel,
    boardSignature,
    question,
    payload,
    payloadJson,
    result,
  };

  React.useEffect(() => {
    if (!restoredRecord) return;
    const key = `${restoredRecord.recordId}:${restoredRecord.boardSignature}`;
    if (restoredAppliedRef.current === key) return;
    if (boardSignature !== restoredRecord.boardSignature || !payloadJson) return;
    restoredAppliedRef.current = key;
    const initialTitle =
      restoredRecord.question?.trim() ||
      question.trim() ||
      extractDivinationSummaryTitle(result) ||
      '';
    savedRef.current = {
      boardSignature: restoredRecord.boardSignature,
      recordId: restoredRecord.recordId,
      lastQuestion: initialTitle,
      lastInputJson: payloadJson,
    };
  }, [boardSignature, payloadJson, question, restoredRecord, result]);

  const clearPendingTimer = React.useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const commitNow = React.useCallback(() => {
    clearPendingTimer();
    const cur = latestRef.current;
    if (!cur.enabled || !cur.boardSignature || !cur.payload || !cur.payloadJson || !cur.result) {
      return;
    }
    const summaryTitle = extractDivinationSummaryTitle(cur.result);
    const effectiveTitle = cur.question.trim() || summaryTitle || '';
    const prev = savedRef.current;

    if (prev && prev.boardSignature === cur.boardSignature) {
      if (prev.lastQuestion === effectiveTitle && prev.lastInputJson === cur.payloadJson) {
        return;
      }
      const updated = saveDivinationRecord({
        id: prev.recordId,
        type: 'divination',
        method: cur.method,
        ...(cur.methodLabel ? { methodLabel: cur.methodLabel } : {}),
        question: effectiveTitle,
        caseId: null,
        inputJson: cur.payloadJson,
        result: cur.result,
      });
      savedRef.current = {
        boardSignature: cur.boardSignature,
        recordId: updated.id,
        lastQuestion: effectiveTitle,
        lastInputJson: cur.payloadJson,
      };
      return;
    }

    const created = saveDivinationRecord({
      type: 'divination',
      method: cur.method,
      ...(cur.methodLabel ? { methodLabel: cur.methodLabel } : {}),
      question: effectiveTitle,
      caseId: null,
      inputJson: cur.payloadJson,
      result: cur.result,
    });
    savedRef.current = {
      boardSignature: cur.boardSignature,
      recordId: created.id,
      lastQuestion: effectiveTitle,
      lastInputJson: cur.payloadJson,
    };
  }, [clearPendingTimer]);

  React.useEffect(() => {
    clearPendingTimer();
    if (!enabled || !boardSignature || !payload || !payloadJson || !result) {
      return;
    }

    const isSameSavedBoard = savedRef.current?.boardSignature === boardSignature;
    const summaryTitle = extractDivinationSummaryTitle(result);
    const effectiveTitle = question.trim() || summaryTitle || '';

    if (
      isSameSavedBoard &&
      savedRef.current!.lastQuestion === effectiveTitle &&
      savedRef.current!.lastInputJson === payloadJson
    ) {
      return;
    }

    if (!isSameSavedBoard) {
      if (mode === 'immediate') {
        commitNow();
      }
      return;
    }

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      commitNow();
    }, 450);

    return clearPendingTimer;
  }, [
    boardSignature,
    clearPendingTimer,
    commitNow,
    enabled,
    mode,
    payload,
    payloadJson,
    question,
    result,
  ]);

  return { saveNow: commitNow };
}
