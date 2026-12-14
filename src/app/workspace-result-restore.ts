import { rememberHistoryResultVersion } from '../web/workspace/divination-codec';
import { toast } from '../components/ui/toast';
import type * as React from 'react';
import { isSynastryRelationship } from '../systems/synastry-relationships';
import type { Method } from '../method-meta';
import {
  decodeHistoryInput,
  ensureDivinationHistoryReady,
  getPersonalCaseById,
  hasAuthoritativeDivinationHistory,
  hasRenderableDivinationResult,
  isSamePersonalCaseRevision,
  loadCompatibilityRecords,
  loadDivinationRecordResultAtRevision,
  loadTemporaryCase,
  setActiveCaseId,
  type PersonalCase,
  type CompatibilityRecord,
  type DivinationRecord,
} from '../web/workspace/cases-store';
import {
  isCompatibilityChartMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type PersonalChartTabId,
} from '../web/workspace/chart-tabs';
import type { ResultPageController, ResultPublicationContext } from './components/result/result-state';
import { isRangeChartMethod, type TopDomainId, type WorkspaceRouteId } from './workspace-catalog';
import {
  loadResultSnapshot,
  pruneHistoryResultSnapshots,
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
  openResult: (ctx: ResultPublicationContext, commit: () => void) => Promise<void>;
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
  const saved = decodeHistoryInput(record.inputJson);
  const savedRelationship = saved.relationship;
  const relationship = record.relationship ??
    (typeof savedRelationship === 'string' && isSynastryRelationship(savedRelationship) ? savedRelationship : undefined);
  const recordView = record.viewState;
  return {
    mode: 'compatibility',
    recordUpdatedAt: record.updatedAt,
    activeMethod: method,
    person: record.person1,
    partner: record.person2,
    question: record.question,
    compatibilityRelationship: relationship,
    ...(recordView ? { viewState: recordView as ResultPublicationContext['viewState'] } : {}),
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
  const result = await loadDivinationRecordResultAtRevision(record.id, record.updatedAt);
  if (!hasRenderableDivinationResult(result)) return;
  rememberHistoryResultVersion(result, record);
  return result as ResultContext['initialResult'];
}

export async function restoreResultFromLocationAction(
  deps: RestoreResultDeps,
  parsed: ParsedWorkspaceLocation,
): Promise<void> {
  const { mode: refMode, caseId: refCaseId, recordId: refRecordId } = parsed.resultRef ?? {};

  const entryId = typeof window === 'undefined' ? undefined : window.history.state?.mingyuResultEntryId;
  const snapshot = loadResultSnapshot(entryId);
  const open = (ctx: ResultPublicationContext, meta: ActiveResultMeta, select?: () => void) =>
    deps.openResult(ctx, () => {
      if (!deps.isCurrent()) return;
      deps.activeResultMetaRef.current = meta;
      if (meta.mode === 'personal' && !meta.recordId && isPersonalChartMethod(ctx.activeMethod)) {
        try {
          setActiveCaseId(meta.caseId ?? null);
        } catch {
          // The store reports the write error. The result still carries the person for editing.
        }
        deps.setPreferredPersonalChartTab(ctx.activeMethod);
      }
      select?.();
    });
  if (!deps.isCurrent()) return;
  const matchesSnapshot = snapshot && matchesResultSnapshot(snapshot, parsed, entryId);
  const isRange = isRangeChartMethod(parsed.method);
  const openSnapshot = (
    saved: StoredResultSnapshot, record?: CompatibilityRecord, person?: PersonalCase,
    publication?: Pick<ResultPublicationContext, 'canPublishResult' | 'selectRestoringTab'>,
  ) => open({
    mode: saved.mode,
    activeMethod: saved.activeMethod,
    person: record?.person1 ?? person ?? (saved.person as PersonalCase | undefined) ??
      (saved.mode === 'personal' && !saved.caseId && !saved.recordId && isPersonalChartMethod(saved.activeMethod)
        ? loadTemporaryCase() : undefined),
    partner: record?.person2 ?? saved.partner as PersonalCase | undefined,
    question: saved.question,
    initialPayload: saved.initialPayload,
    initialResult: saved.initialResult,
    viewState: saved.viewState,
    recordId: saved.recordId ?? record?.id,
    recordUpdatedAt: saved.recordUpdatedAt,
    compatibilityRelationship: record ? buildCompatibilityRestoreContext(record).compatibilityRelationship : undefined,
    ...publication,
  }, {
    mode: saved.mode,
    caseId: saved.caseId,
    recordId: saved.recordId,
    featureId: saved.featureId || parsed.featureId,
    domainHint: saved.domainHint || parsed.domainHint,
  });

  if (!refCaseId && !refRecordId && matchesSnapshot &&
      (snapshot.mode !== 'divination' || hasRenderableDivinationResult(snapshot.initialResult) ||
        (isRange && snapshot.initialPayload))) {
    await openSnapshot(snapshot);
    return;
  }

  let historyRecordMissing = false;
  if (refRecordId && refMode === 'compatibility') {
    const compatRec = loadCompatibilityRecords().find((r) => r.id === refRecordId);
    if (compatRec) {
      if (matchesSnapshot && snapshot.recordUpdatedAt === compatRec.updatedAt) {
        await openSnapshot(snapshot, compatRec);
        return;
      }
      const tab: CompatibilityChartTabId = isCompatibilityChartMethod(parsed.method)
        ? parsed.method
        : isCompatibilityChartMethod(compatRec.method) ? compatRec.method : 'bazi-synastry';
      const latestContext = buildCompatibilityRestoreContext(compatRec, tab);
      const viewState = matchesSnapshot && snapshot.viewState
        ? { ...latestContext.viewState, ...snapshot.viewState }
        : latestContext.viewState;
      await open({
        ...latestContext,
        recordId: compatRec.id,
        ...(viewState ? { viewState: { ...viewState, relationship: latestContext.compatibilityRelationship } } : {}),
      }, {
        mode: 'compatibility',
        recordId: compatRec.id,
        featureId: 'compatibility',
        domainHint: 'personal-chart',
      }, () => deps.setCompatibilityMethod(tab));
      return;
    }
    historyRecordMissing = true;
  } else if (refRecordId) {
    const allDivRecords = await ensureDivinationHistoryReady(true);
    if (!deps.isCurrent()) return;
    const divRec = allDivRecords.find((r) => r.id === refRecordId);
    historyRecordMissing = !divRec && hasAuthoritativeDivinationHistory();
    if (divRec?.method === parsed.method) {
      if (matchesSnapshot && snapshot.recordUpdatedAt === divRec.updatedAt &&
          hasRenderableDivinationResult(snapshot.initialResult)) {
        rememberHistoryResultVersion(snapshot.initialResult, divRec);
        await openSnapshot(snapshot);
        return;
      }
      const payload = decodeHistoryInput(divRec.inputJson);
      const method = parsed.method;
      const mode: ResultMode = refMode ?? 'divination';
      const initialResult = await readSavedDivinationResult(divRec);
      if (!deps.isCurrent()) return;
      if (initialResult) {
        await open({
          mode,
          activeMethod: method,
          question: divRec.question,
          recordId: divRec.id,
          restoredFromHistory: true,
          caseId: divRec.caseId ?? null,
          supplementaryInfo: divRec.supplementaryInfo,
          initialPayload: payload,
          initialResult,
        }, {
          mode, recordId: divRec.id, featureId: parsed.featureId, domainHint: parsed.domainHint,
        });
        return;
      }
      toast.error('这条历史缺少原盘，无法恢复。');
    }
  }
  if (refRecordId && historyRecordMissing) {
    pruneHistoryResultSnapshots((saved) => saved.mode === refMode && saved.recordId === refRecordId);
  }

  if (refMode === 'personal' && refCaseId && isPersonalChartMethod(parsed.method)) {
    let method = parsed.method;
    while (deps.isCurrent()) {
      const person = getPersonalCaseById(refCaseId);
      if (!person) {
        pruneHistoryResultSnapshots((saved) => saved.caseId === refCaseId);
        break;
      }
      let opening = true;
      let stale = false;
      const versionMatches = () => isSamePersonalCaseRevision(getPersonalCaseById(refCaseId), person);
      const publication: Pick<ResultPublicationContext, 'canPublishResult' | 'selectRestoringTab'> = {
        canPublishResult: () => {
          if (!opening) return undefined;
          if (!deps.isCurrent()) return false;
          stale ||= !versionMatches();
          return !stale;
        },
        selectRestoringTab: (tab) => {
          if (!opening || !deps.isCurrent() || !isPersonalChartMethod(tab)) return false;
          method = tab;
          return true;
        },
      };
      try {
        if (matchesSnapshot && snapshot.activeMethod === method && snapshot.caseUpdatedAt === person.updatedAt &&
            isSamePersonalCaseRevision(snapshot.person as PersonalCase | undefined, person)) {
          await openSnapshot(snapshot, undefined, person, publication);
        } else {
          await open({ mode: 'personal', activeMethod: method, person, ...publication }, {
            mode: 'personal', caseId: person.id, featureId: method, domainHint: 'personal-chart',
          });
        }
      } finally {
        opening = false;
      }
      // A failed render may have settled before reaching the publication guard.
      if (!stale && versionMatches()) return;
    }
  }

  if (!deps.isCurrent()) return;
  const fallback = resolveResultFallbackTarget({
    method: parsed.method,
    mode: refMode,
    featureId: parsed.featureId,
    domainHint: parsed.domainHint,
  });
  deps.navigateToRoute(fallback.route, { ...fallback, historyMode: 'replace' });
}
