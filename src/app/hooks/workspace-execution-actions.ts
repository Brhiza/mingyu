import type { Dispatch, SetStateAction } from 'react';
import { toast } from '../../components/ui/toast';
import { createAsyncGeneration, type AsyncGenerationToken } from '../../lib/async-generation';
import type { GlobalRulesSettings } from '../../web/web-settings';
import {
  PersonalCaseConflictError,
  getActiveCaseId,
  getPersonalCaseById,
  isSamePersonalCaseRevision,
  loadStoredTemporaryCase,
  setActiveCaseId,
  withCaseRecordsWriteLock,
  type PersonalCase,
} from '../../web/workspace/cases-store';
import type { CompatibilityChartTabId, PersonalChartTabId } from '../../web/workspace/chart-tabs';
import type { SynastryRelationship } from '../../systems/focus-presets';
import type { TimeReverseKnownInfo } from '../../web/workspace/time-reverse';
import {
  bindTimeReverseTarget,
  matchesTimeReverseTarget,
  type TimeReverseTarget,
} from '../../web/workspace/time-reverse-target';
import { copyPersonDraft, type PersonFormWorkspaceHandle } from '../components/person/person-form-helpers';
import type { ResultPageController } from '../components/result/result-state';
import { saveCompatibilityChart } from '../workspace-compatibility-record';
import type { HomeActionNavigate } from '../workspace-home-actions';
import {
  applyShichenPatchWithPersistence,
  resolveTimeReversePatch,
  syncShichenReverseSelfState,
} from './time-reverse-persistence';

export function resolveSubmittedPersonalCase(person: PersonalCase): PersonalCase {
  if (person.isTemporary || person.id === 'temporary') return person;
  const saved = getPersonalCaseById(person.id);
  return saved && isSamePersonalCaseRevision(saved, person)
    ? person
    : { ...person, id: 'temporary', isTemporary: true };
}

export function homeInstantPlaceFromRules(time: GlobalRulesSettings['time']) {
  return {
    displayName: time.defaultPlaceDisplayName,
    longitude: time.defaultPlaceLongitude,
    latitude: time.defaultPlaceLatitude,
  };
}

export function matchesStoredTimeReverseTarget(
  binding: TimeReverseTarget,
  reverseTargetRevision: { activeCaseId: string | null; temporaryUpdatedAt: string | null },
): boolean {
  if (getActiveCaseId() !== reverseTargetRevision.activeCaseId) return false;
  if (binding.targetCaseId === null) {
    return (loadStoredTemporaryCase()?.updatedAt ?? null) === reverseTargetRevision.temporaryUpdatedAt;
  }
  const savedCase = getPersonalCaseById(binding.targetCaseId);
  return Boolean(savedCase && matchesTimeReverseTarget(binding, bindTimeReverseTarget(savedCase)));
}

export async function submitWorkspaceChartAction(params: {
  resultOpenGeneration: ReturnType<typeof createAsyncGeneration>;
  validatePersonWorkspace: () => PersonFormWorkspaceHandle | undefined;
  isCompatibilityMode: boolean;
  compatibilityMethod: CompatibilityChartTabId;
  compatRelationship: SynastryRelationship;
  preferredPersonalChartTab: PersonalChartTabId;
  pendingChartQuestionRef: { current: string };
  pendingChartAutoAiRef: { current: boolean };
  setChartError: (error: string | null) => void;
  navigateToRoute: HomeActionNavigate;
  openResult: (ctx: Parameters<ResultPageController['openWithContext']>[0], commit?: () => void, expectedGeneration?: AsyncGenerationToken) => Promise<void>;
  openPersonalResult: (person: PersonalCase, method: PersonalChartTabId, caseId?: string, generation?: AsyncGenerationToken) => Promise<void>;
}): Promise<void> {
  const {
    resultOpenGeneration, validatePersonWorkspace, isCompatibilityMode,
    compatibilityMethod, compatRelationship, preferredPersonalChartTab,
    pendingChartQuestionRef, pendingChartAutoAiRef, setChartError, navigateToRoute, openResult,
  } = params;
  const generation = resultOpenGeneration.begin();
  const isCurrent = () => resultOpenGeneration.isCurrent(generation);
  try {
    if (!validatePersonWorkspace()) return;
    const payloadBuilder = isCompatibilityMode ? await import('../../web/workspace/chart-payloads') : undefined;
    if (!isCurrent()) return;
    const persist = () => {
      if (!isCurrent()) return;
      const workspace = validatePersonWorkspace();
      if (!workspace) return;
      setChartError(null);
      return workspace.persistIfRequested();
    };
    const persisted = await withCaseRecordsWriteLock(persist);
    if (!persisted || !isCurrent()) return;
    const initialQuestion = pendingChartQuestionRef.current.trim();
    pendingChartQuestionRef.current = '';
    const autoStartAi = pendingChartAutoAiRef.current;
    pendingChartAutoAiRef.current = false;

    if (payloadBuilder && persisted.partner) {
      const savedCompat = await saveCompatibilityChart(
        payloadBuilder.buildCompatibilityChartPayload,
        persisted.self, persisted.partner, compatibilityMethod, initialQuestion, compatRelationship,
      );
      await openResult({
        mode: 'compatibility', activeMethod: compatibilityMethod, recordUpdatedAt: savedCompat?.updatedAt,
        person: persisted.self, partner: persisted.partner, compatibilityRelationship: compatRelationship,
        ...(initialQuestion && { question: initialQuestion }),
        ...(autoStartAi && { autoStartAi: true }),
      }, () => navigateToRoute('result', {
        featureId: 'compatibility', method: compatibilityMethod, domain: 'personal-chart',
        resultRef: { mode: 'compatibility', recordId: savedCompat?.id },
      }), generation);
      return;
    }

    const tab: PersonalChartTabId = preferredPersonalChartTab;
    const submittedPerson = resolveSubmittedPersonalCase(persisted.self);
    const caseId = !submittedPerson.isTemporary && submittedPerson.id !== 'temporary' ? submittedPerson.id || undefined : undefined;
    await openResult({
      mode: 'personal', activeMethod: tab, person: submittedPerson,
      ...(initialQuestion && { question: initialQuestion }),
      ...(autoStartAi && { autoStartAi: true }),
    }, () => navigateToRoute('result', {
      featureId: tab, method: tab, domain: 'personal-chart', resultRef: { mode: 'personal', caseId },
    }), generation);
  } catch (error) {
    if (!isCurrent()) return;
    if (error instanceof PersonalCaseConflictError) setChartError(error.message);
    else toast.error('排盘失败，请检查输入后重试。');
  }
}

export async function applyTimeReverseShichenAction(params: {
  shichenIndex: number;
  known: TimeReverseKnownInfo;
  openResultDirectly: boolean;
  timeReverseTarget: { person: PersonalCase; role: 'self' | 'partner'; binding: TimeReverseTarget };
  reverseTargetRevision: { activeCaseId: string | null; temporaryUpdatedAt: string | null };
  committedReverseTarget: { current: { activeCaseId: string | null; temporaryUpdatedAt: string | null } | null };
  routeStateRef: { current: { activeRoute: string } };
  isCompatibilityMode: boolean;
  compatibilityMethod: CompatibilityChartTabId;
  preferredPersonalChartTab: PersonalChartTabId;
  resultOpenGeneration: ReturnType<typeof createAsyncGeneration>;
  setPartnerSeed: (seed: PersonalCase) => void;
  setCompatibilityEditSelf: Dispatch<SetStateAction<PersonalCase | undefined>>;
  setEphemeralSelfSeed: (seed: PersonalCase | null) => void;
  setStoreRevision: Dispatch<SetStateAction<number>>;
  navigateToRoute: HomeActionNavigate;
  openPersonalResult: (person: PersonalCase, method: PersonalChartTabId, caseId?: string) => Promise<void>;
}): Promise<void> {
  const {
    shichenIndex, known, openResultDirectly, timeReverseTarget, reverseTargetRevision,
    committedReverseTarget, routeStateRef, isCompatibilityMode, compatibilityMethod,
    preferredPersonalChartTab, resultOpenGeneration, setPartnerSeed, setCompatibilityEditSelf,
    setEphemeralSelfSeed, setStoreRevision, navigateToRoute, openPersonalResult,
  } = params;
  const { person: basePerson, role, binding } = timeReverseTarget;
  const canApply = () => {
    const matches = routeStateRef.current.activeRoute === 'time-reverse' &&
      committedReverseTarget.current === reverseTargetRevision &&
      matchesTimeReverseTarget(known, binding) &&
      (!known.selectedCandidate || matchesTimeReverseTarget(known.selectedCandidate, binding)) &&
      (isCompatibilityMode || matchesStoredTimeReverseTarget(binding, reverseTargetRevision));
    if (!matches) toast.error('命主或档案版本已变更，请重新生成候选时辰后再回填。');
    return matches;
  };
  if (!canApply()) return;
  const request = resultOpenGeneration.begin();
  const nextPatch = await resolveTimeReversePatch(basePerson, known, shichenIndex);
  if (!resultOpenGeneration.isCurrent(request) || !canApply()) return;

  if (isCompatibilityMode) {
    const draft = copyPersonDraft(basePerson, nextPatch);
    if (role === 'partner') setPartnerSeed(draft);
    else setCompatibilityEditSelf(draft);
    navigateToRoute('chart-input', { featureId: 'compatibility', method: compatibilityMethod, domain: 'personal-chart' });
    return;
  }

  const applied = await withCaseRecordsWriteLock(() => {
    if (!resultOpenGeneration.isCurrent(request) || !canApply()) return;
    return applyShichenPatchWithPersistence(basePerson, nextPatch);
  });
  if (!applied || !resultOpenGeneration.isCurrent(request)) return;
  if (applied.caseId) {
    try {
      setActiveCaseId(applied.caseId);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '同步激活档案失败，已先应用时辰结果。');
    }
  }
  syncShichenReverseSelfState(applied, {
    isCompatibilityMode, setEphemeralSelfSeed, setStoreRevision, setCompatibilityEditSelf,
  });

  if (openResultDirectly) {
    void openPersonalResult(applied.person, preferredPersonalChartTab, applied.caseId);
  } else {
    navigateToRoute('chart-input', { featureId: preferredPersonalChartTab, method: preferredPersonalChartTab, domain: 'personal-chart' });
  }
}
