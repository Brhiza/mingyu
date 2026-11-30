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

export interface LiveDivinationSnapshot {
  boardSignature: string;
  calculationKey: string;
  payload: Record<string, unknown>;
  result: unknown;
  prompt: string;
  question: string;
}

export function currentLiveDivinationSnapshot(
  snapshot: LiveDivinationSnapshot | null,
  boardSignature: string,
  calculationKey: string,
  available: boolean,
): LiveDivinationSnapshot | null {
  return available && snapshot?.boardSignature === boardSignature &&
    snapshot.calculationKey === calculationKey ? snapshot : null;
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

  const savingRef = React.useRef(false);
  const queuedSaveRef = React.useRef(false);
  const commitNow = React.useCallback(async function commit() {
    clearPendingTimer();
    const cur = latestRef.current;
    if (savingRef.current) {
      queuedSaveRef.current = true;
      return;
    }
    if (!cur.enabled || !cur.boardSignature || !cur.payload || !cur.payloadJson || !cur.result) {
      return;
    }
    const summaryTitle = extractDivinationSummaryTitle(cur.result);
    const effectiveTitle = cur.question.trim() || summaryTitle || '';
    const prev = savedRef.current;

    const sameBoard = prev?.boardSignature === cur.boardSignature;
    if (sameBoard && prev.lastQuestion === effectiveTitle && prev.lastInputJson === cur.payloadJson) return;

    savingRef.current = true;
    const saved = await saveDivinationRecord({
      ...(sameBoard ? { id: prev.recordId } : {}),
      type: 'divination',
      method: cur.method,
      ...(cur.methodLabel ? { methodLabel: cur.methodLabel } : {}),
      question: effectiveTitle,
      caseId: null,
      inputJson: cur.payloadJson,
      result: cur.result,
    });
    savingRef.current = false;
    if (saved && savedRef.current === prev) {
      savedRef.current = {
        boardSignature: cur.boardSignature,
        recordId: saved.id,
        lastQuestion: effectiveTitle,
        lastInputJson: cur.payloadJson,
      };
    }
    const latest = latestRef.current;
    const queued = queuedSaveRef.current;
    queuedSaveRef.current = false;
    if ((queued && latest !== cur) || (latest.boardSignature === cur.boardSignature &&
        (latest.question !== cur.question || latest.payloadJson !== cur.payloadJson))) {
      void commit();
    }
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
        void commitNow();
      }
      return;
    }

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      void commitNow();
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

  const saveNow = React.useCallback(() => {
    const latest = latestRef.current;
    if (!enabled || latest.boardSignature !== boardSignature || latest.result !== result ||
      latest.payloadJson !== payloadJson || latest.question !== question) return;
    void commitNow();
  }, [boardSignature, commitNow, enabled, payloadJson, question, result]);

  return { saveNow };
}
