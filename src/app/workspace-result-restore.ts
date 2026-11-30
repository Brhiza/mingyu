import { toast } from '../components/ui/toast';
import type * as React from 'react';
import { isSynastryRelationship } from '../systems/focus-presets';
import type { Method } from '../method-meta';
import {
  ensureDivinationHistoryReady,
  getPersonalCaseById,
  hasRenderableDivinationResult,
  loadCompatibilityRecords,
  loadDivinationRecordResult,
  setActiveCaseId,
  type PersonalCase,
  type CompatibilityRecord,
  type DivinationRecord,
} from '../v2-ui/cases-store';
import {
  isCompatibilityChartMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type PersonalChartTabId,
} from '../v2-ui/chart-tabs';
import type { ResultPageController } from '../v2-ui/result-page';
import type { TopDomainId, WorkspaceRouteId } from './workspace-catalog';
import {
  loadResultSnapshot,
  resolveResultFallbackTarget,
  type ParsedWorkspaceLocation,
  type ResultMode,
  type StoredResultSnapshot,
} from './workspace-router';

export interface ActiveResultMeta {
  mode: ResultMode;
  caseId?: string;
  recordId?: string;
  featureId: string;
  domainHint: TopDomainId;
}

type ResultContext = Parameters<ResultPageController['openWithContext']>[0];

export interface RestoreResultDeps {
  activeResultMetaRef: React.MutableRefObject<ActiveResultMeta>;
  setCompatibilityMethod: (method: CompatibilityChartTabId) => void;
  setPreferredPersonalChartTab: (tab: PersonalChartTabId) => void;
  isCurrent: () => boolean;
  openResult: (ctx: ResultContext, commit: () => void) => Promise<void>;
  navigateToRoute: (
    route: WorkspaceRouteId,
    params?: {
      featureId?: string;
      method?: Method;
      domain?: TopDomainId;
      historyMode?: 'push' | 'replace' | 'none';
    },
  ) => void;
}

export function buildCompatibilityRestoreContext(
  record: CompatibilityRecord,
  method: CompatibilityChartTabId = isCompatibilityChartMethod(record.method) ? record.method : 'bazi-synastry',
): Parameters<ResultPageController['openWithContext']>[0] {
  let savedRelationship: unknown;
  try {
    savedRelationship = JSON.parse(record.inputJson ?? '{}')?.relationship;
  } catch {}
  const relationship = typeof record.relationship === 'string' && isSynastryRelationship(record.relationship)
    ? record.relationship
    : typeof savedRelationship === 'string' && isSynastryRelationship(savedRelationship) ? savedRelationship : undefined;
  return {
    mode: 'compatibility',
    activeMethod: method,
    person: record.person1,
    partner: record.person2,
    question: record.question,
    compatibilityRelationship: relationship,
  };
}

export function matchesResultSnapshot(
  snapshot: StoredResultSnapshot,
  parsed: ParsedWorkspaceLocation,
  entryId?: string,
): boolean {
  const ref = parsed.resultRef;
  return Boolean(ref && snapshot.mode === ref.mode && snapshot.activeMethod === parsed.method &&
    snapshot.caseId === ref.caseId && snapshot.recordId === ref.recordId &&
    (ref.caseId || ref.recordId || (entryId && snapshot.entryId === entryId)));
}

export async function readSavedDivinationResult(record: DivinationRecord): Promise<ResultContext['initialResult']> {
  const result = hasRenderableDivinationResult(record.result)
    ? record.result
    : await loadDivinationRecordResult(record.id);
  return hasRenderableDivinationResult(result) ? result as ResultContext['initialResult'] : undefined;
}

export async function restoreResultFromLocationAction(
  deps: RestoreResultDeps,
  parsed: ParsedWorkspaceLocation,
): Promise<void> {
  const refMode = parsed.resultRef?.mode;
  const refCaseId = parsed.resultRef?.caseId;
  const refRecordId = parsed.resultRef?.recordId;

  const entryId = typeof window === 'undefined' ? undefined : window.history.state?.mingyuResultEntryId;
  const snapshot = loadResultSnapshot(entryId);
  const open = (ctx: ResultContext, meta: ActiveResultMeta, select?: () => void) =>
    deps.openResult(ctx, () => {
      if (!deps.isCurrent()) return;
      select?.();
      deps.activeResultMetaRef.current = meta;
    });
  if (!deps.isCurrent()) return;
  if (snapshot && matchesResultSnapshot(snapshot, parsed, entryId) &&
      (snapshot.mode !== 'divination' && !(refRecordId && snapshot.mode === 'personal') ||
        hasRenderableDivinationResult(snapshot.initialResult))) {
    const record = snapshot.mode === 'compatibility' && refRecordId && !snapshot.viewState?.relationship
      ? loadCompatibilityRecords().find((item) => item.id === refRecordId)
      : undefined;
    await open({
      mode: snapshot.mode,
      activeMethod: snapshot.activeMethod,
      person: snapshot.person as PersonalCase | undefined,
      partner: snapshot.partner as PersonalCase | undefined,
      question: snapshot.question,
      initialPayload: snapshot.initialPayload,
      initialResult: snapshot.initialResult,
      viewState: snapshot.viewState,
      compatibilityRelationship: record ? buildCompatibilityRestoreContext(record).compatibilityRelationship : undefined,
    }, {
      mode: snapshot.mode,
      caseId: snapshot.caseId,
      recordId: snapshot.recordId,
      featureId: snapshot.featureId || parsed.featureId,
      domainHint: snapshot.domainHint || parsed.domainHint,
    });
    return;
  }

  if (refRecordId) {
    if (refMode === 'compatibility') {
      const compatRec = loadCompatibilityRecords().find((r) => r.id === refRecordId);
      if (compatRec) {
        const tab: CompatibilityChartTabId = isCompatibilityChartMethod(parsed.method)
          ? parsed.method
          : isCompatibilityChartMethod(compatRec.method)
            ? compatRec.method
            : 'bazi-synastry';
        await open(buildCompatibilityRestoreContext(compatRec, tab), {
          mode: 'compatibility',
          recordId: compatRec.id,
          featureId: 'compatibility',
          domainHint: 'personal-chart',
        }, () => deps.setCompatibilityMethod(tab));
        return;
      }
    } else {
      const allDivRecords = await ensureDivinationHistoryReady();
      if (!deps.isCurrent()) return;
      const divRec = allDivRecords.find((r) => r.id === refRecordId);
      if (divRec) {
        let payload: Record<string, unknown> = {};
        try {
          payload = JSON.parse(divRec.inputJson) as Record<string, unknown>;
        } catch {}
        const method = parsed.method;
        const mode: ResultMode = refMode ?? 'divination';
        const initialResult = await readSavedDivinationResult(divRec);
        if (!deps.isCurrent()) return;
        if (initialResult) {
          await open({ mode, activeMethod: method, question: divRec.question, initialPayload: payload, initialResult }, {
            mode, recordId: divRec.id, featureId: parsed.featureId, domainHint: parsed.domainHint,
          });
          return;
        }
        toast.error('这条历史缺少原盘，无法恢复。');
      }
    }
  }

  if (refMode === 'personal' && refCaseId && isPersonalChartMethod(parsed.method)) {
    const foundCase = getPersonalCaseById(refCaseId);
    if (foundCase) {
      const method = parsed.method;
      await open({ mode: 'personal', activeMethod: method, person: foundCase }, {
        mode: 'personal', caseId: foundCase.id, featureId: method, domainHint: 'personal-chart',
      }, () => {
        setActiveCaseId(foundCase.id);
        deps.setPreferredPersonalChartTab(method);
      });
      return;
    }
  }

  if (!deps.isCurrent()) return;
  const fallback = resolveResultFallbackTarget({
    method: parsed.method,
    mode: parsed.resultRef?.mode,
    featureId: parsed.featureId,
    domainHint: parsed.domainHint,
  });
  deps.navigateToRoute(fallback.route, {
    ...fallback,
    historyMode: 'replace',
  });
}
