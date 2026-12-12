import * as React from 'react';
import type { Method } from '../../../method-meta';
import * as casesStore from '../../../web/workspace/cases-store';
import { getCaseQuerentBackground } from '../../../web/workspace/supplementary-info';

export interface RestoredDivinationRef {
  boardSignature: string; recordId: string; question?: string;
}

export interface UseAutoDivinationHistoryOptions {
  enabled: boolean; method: Method | 'custom-oracle'; methodLabel?: string; boardSignature: string;
  question: string; payload: Record<string, unknown> | null; result: unknown | null;
  mode: 'immediate' | 'on-engage'; restoredRecord?: RestoredDivinationRef | null;
}

export interface LiveDivinationSnapshot {
  boardSignature: string; calculationKey: string; payload: Record<string, unknown>; result: unknown;
  prompt: string; question: string;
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

interface DrawHistory {
  method: UseAutoDivinationHistoryOptions['method']; boardSignature: string; submitted?: boolean;
  saved?: { recordId: string; question: string; inputJson: string };
}

interface HistorySnapshot {
  draw: DrawHistory; methodLabel?: string; question: string; inputJson: string; result: unknown;
}

/**
 * 在每次有效排盘、起卦、抽牌或摇签完成后自动写入历史记录；
 * 同一盘面下补充或修改问题时原地更新当前记录，避免产生刷屏重复条。
 */
export function useAutoDivinationHistory(options: UseAutoDivinationHistoryOptions): { saveNow: () => void; recordId?: string } {
  const { enabled, method, methodLabel, boardSignature, question, payload, result, mode, restoredRecord } = options;

  const [recordId, setRecordId] = React.useState<string | undefined>(() => restoredRecord?.recordId);
  const mountedRef = React.useRef(true);
  const drawRef = React.useRef<DrawHistory | null>(null);
  const restoredAppliedRef = React.useRef<string | null>(null);
  const pendingRef = React.useRef<HistorySnapshot[]>([]);
  const savingRef = React.useRef(false);
  const editRef = React.useRef<{ timer: number; snapshot: HistorySnapshot } | null>(null);

  const inputJson = React.useMemo(() => payload ? JSON.stringify(payload) : '', [payload]);
  const latest = React.useMemo(() => ({
    enabled, method, methodLabel, boardSignature, inputJson, result,
    title: question.trim() || extractDivinationSummaryTitle(result),
  }), [enabled, method, methodLabel, boardSignature, question, inputJson, result]);
  const latestRef = React.useRef(latest);
  latestRef.current = latest;

  const enqueue = React.useCallback(async (snapshot: HistorySnapshot) => {
    const { draw } = snapshot;
    draw.submitted = true;
    const pending = pendingRef.current;
    // Only snapshots from the same draw can replace each other in the queue.
    const existing = pending.findIndex((entry) => entry.draw === draw);
    if (existing < 0) pending.push(snapshot);
    else pending[existing] = snapshot;
    if (savingRef.current) return;

    savingRef.current = true;
    try {
      for (let next = pending.shift(); next; next = pending.shift()) {
        const { draw, question, inputJson, result, methodLabel } = next;
        const saved = draw.saved;
        if (saved?.question === question && saved.inputJson === inputJson) continue;
        const activeCaseId = saved ? undefined : casesStore.getActiveCaseId?.();
        const activeCase = activeCaseId ? casesStore.getPersonalCaseById?.(activeCaseId) ?? null : null;
        const record = await casesStore.saveDivinationRecord({
          ...(saved ? { id: saved.recordId, requireExisting: true } : {}),
          type: 'divination',
          method: draw.method,
          ...(methodLabel ? { methodLabel } : {}),
          question,
          ...(!saved ? {
            caseId: activeCase?.id ?? null,
            ...(activeCase?.name ? { caseName: activeCase.name } : {}),
            ...(activeCase ? { supplementaryInfo: JSON.stringify(getCaseQuerentBackground(activeCase)) } : {}),
          } : {}),
          inputJson,
          result,
        });
        if (record && draw.saved === saved) {
          draw.saved = { recordId: record.id, question, inputJson };
          if (mountedRef.current && drawRef.current === draw) setRecordId(record.id);
        }
      }
    } finally {
      savingRef.current = false;
    }
  }, []);

  const takePendingEdit = React.useCallback(() => {
    const edit = editRef.current;
    if (edit) window.clearTimeout(edit.timer);
    editRef.current = null;
    return edit?.snapshot;
  }, []);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const pending = takePendingEdit();
      if (pending) void enqueue(pending);
    };
  }, [enqueue, takePendingEdit]);

  React.useEffect(() => {
    const { enabled, method, methodLabel, boardSignature, title, inputJson, result } = latest;
    let draw = drawRef.current;
    const pendingEdit = takePendingEdit();
    if (!draw || draw.method !== method || draw.boardSignature !== boardSignature) {
      if (pendingEdit) void enqueue(pendingEdit);
      draw = { method, boardSignature };
      drawRef.current = draw;
      setRecordId(undefined);
    } else if (pendingEdit && (!enabled || !result || !inputJson)) {
      // A prompt refresh can temporarily hide the result for the current draw.
      void enqueue(pendingEdit);
    }

    if (restoredRecord && boardSignature === restoredRecord.boardSignature && inputJson) {
      const key = `${restoredRecord.recordId}:${boardSignature}`;
      if (restoredAppliedRef.current !== key) {
        restoredAppliedRef.current = key;
        draw.saved = {
          recordId: restoredRecord.recordId,
          question: restoredRecord.question?.trim() || title,
          inputJson,
        };
        setRecordId(restoredRecord.recordId);
      }
    }
    if (!enabled || !boardSignature || !inputJson || !result) return;

    const snapshot = { draw, methodLabel, question: title, inputJson, result };
    if (!draw.saved) {
      if (mode === 'immediate' || draw.submitted) void enqueue(snapshot);
      return;
    }
    const timer = window.setTimeout(() => {
      editRef.current = null;
      void enqueue(snapshot);
    }, 450);
    editRef.current = { timer, snapshot };
  }, [latest, enqueue, mode, restoredRecord, takePendingEdit]);

  const saveNow = React.useCallback(() => {
    const { enabled, method, methodLabel, boardSignature, title, inputJson, result } = latest;
    const draw = drawRef.current;
    if (latest !== latestRef.current || !enabled || !draw || draw.method !== method ||
      draw.boardSignature !== boardSignature || !boardSignature || !inputJson || !result) return;
    takePendingEdit();
    void enqueue({ draw, methodLabel, question: title, inputJson, result });
  }, [latest, enqueue, takePendingEdit]);

  return { saveNow, recordId };
}
