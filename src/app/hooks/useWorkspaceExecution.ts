import { toast } from '../../components/ui/toast';
import type { ChartInputViewProps } from '../views/ChartInputView';
import type { UtilitiesViewProps } from '../views/UtilitiesView';
import * as React from 'react';
import { type Method } from '../../method-meta';
import {
  saveTemporaryCase, setActiveCaseId, trySaveTemporaryCase, upsertCompatibilityRecord,
  getPersonalCaseById, isSamePersonalCaseRevision, savePersonalCase, type PersonalCase,
} from '../../v2-ui/cases-store';
import { type TimeReverseKnownInfo } from '../../v2-ui/time-reverse';
import { isPersonalChartMethod, type PersonalChartTabId, type DivinationFormMethod } from '../../v2-ui/chart-tabs';
import { GLOBAL_RULES_STORAGE_KEY, loadGlobalRules, type GlobalRulesSettings } from '../../web-settings';
import { BACKUP_SETTINGS_RESTORED_EVENT } from '../workspace-catalog';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useCasesStore } from './useCasesStore';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceResults } from './useWorkspaceResults';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceCaseSelection } from './useWorkspaceCaseSelection';

function resolveSubmittedPersonalCase(person: PersonalCase): PersonalCase {
  if (person.isTemporary || person.id === 'temporary') return person;
  const saved = getPersonalCaseById(person.id);
  return saved && isSamePersonalCaseRevision(saved, person)
    ? person
    : { ...person, id: 'temporary', isTemporary: true };
}

function homeInstantPlaceFromRules(time: GlobalRulesSettings['time']) {
  return {
    displayName: time.defaultPlaceDisplayName,
    longitude: time.defaultPlaceLongitude,
    latitude: time.defaultPlaceLatitude,
  };
}

const zhouyiText = (max: number) => (value: unknown) => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= max ? trimmed : undefined;
};

const zhouyiInteger = (min: number, max: number) => (value: unknown) =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : undefined;

type ZhouyiQueryField = (value: unknown) => string | number | undefined;
const zhouyiQueryFields = {
  hexagram: { id: zhouyiInteger(1, 64), name: zhouyiText(12), line: zhouyiInteger(1, 6) },
  search: { text: zhouyiText(50), offset: zhouyiInteger(0, 64), limit: zhouyiInteger(1, 20) },
  wings: {
    wing: zhouyiText(20), chapter: zhouyiText(20), trigram: zhouyiText(8), text: zhouyiText(50),
    offset: zhouyiInteger(0, 100), limit: zhouyiInteger(1, 50),
  },
};
const zhouyiOutputLanguage = zhouyiText(64);
const zhouyiCurrentTime = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
// Match the names, symbols, natures and traditional aliases accepted by zhouyiInput.
const zhouyiTrigramAliases = new Set([
  '乾', '☰', '天', '兑', '☱', '泽', '离', '☲', '火', '震', '☳', '雷',
  '巽', '☴', '风', '坎', '☵', '水', '艮', '☶', '山', '坤', '☷', '地',
  '離', '兌', '風', '澤',
]);

function isZhouyiRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Keep result opening synchronous without loading the calculation schemas on the homepage.
function normalizeZhouyiResultPayload(payload: Record<string, unknown>) {
  if (!isZhouyiRecord(payload)) return undefined;
  const { query: rawQuery, question, currentTime, outputLanguage, ...extra } = payload;
  if (Object.keys(extra).length || !isZhouyiRecord(rawQuery)) return undefined;
  if (question !== undefined && (typeof question !== 'string' || question.length > 2000)) return undefined;
  if (currentTime !== undefined) {
    if (typeof currentTime !== 'string' || !zhouyiCurrentTime.test(currentTime)) return undefined;
    const date = new Date(`${currentTime.slice(0, 10)}T00:00:00Z`);
    if (date.getUTCDate() !== Number(currentTime.slice(8, 10))) return undefined;
  }
  const language = zhouyiOutputLanguage(outputLanguage);
  if (outputLanguage !== undefined && language === undefined) return undefined;

  const { kind, ...fields } = rawQuery;
  if (kind !== 'hexagram' && kind !== 'search' && kind !== 'wings') return undefined;
  const normalizers: Readonly<Record<string, ZhouyiQueryField>> = zhouyiQueryFields[kind];
  const query: Record<string, unknown> = { kind };
  for (const [key, value] of Object.entries(fields)) {
    if (!Object.hasOwn(normalizers, key)) return undefined;
    const normalized = normalizers[key](value);
    if (value !== undefined && normalized === undefined) return undefined;
    query[key] = normalized;
  }
  if (kind === 'hexagram' && (query.id === undefined) === (query.name === undefined)) return undefined;
  if (kind === 'search' && query.text === undefined) return undefined;
  if (kind === 'wings' && typeof query.trigram === 'string' &&
      !zhouyiTrigramAliases.has(query.trigram.replace(/卦$/u, ''))) return undefined;

  return {
    query,
    ...('question' in payload ? { question } : {}),
    ...('currentTime' in payload ? { currentTime } : {}),
    ...('outputLanguage' in payload ? { outputLanguage: language } : {}),
  };
}

export function applyShichenPatchWithPersistence(
  basePerson: PersonalCase,
  nextPatch: Partial<PersonalCase>,
  persistence: {
    upsertPersonalCase: typeof savePersonalCase;
    saveTemporaryCase?: typeof saveTemporaryCase;
    trySaveTemporaryCase?: typeof trySaveTemporaryCase;
  } = { upsertPersonalCase: savePersonalCase, trySaveTemporaryCase },
): { person: PersonalCase; caseId?: string; persisted: boolean } {
  const shouldUpdateSavedCase =
    !basePerson.isTemporary && Boolean(basePerson.id) && basePerson.id !== 'temporary';
  try {
    if (shouldUpdateSavedCase) {
      const saved = persistence.upsertPersonalCase(nextPatch, basePerson.id);
      return { person: saved, caseId: saved.id, persisted: true };
    }
    const mergedDraft = { ...basePerson, ...nextPatch };
    if (persistence.trySaveTemporaryCase) {
      return persistence.trySaveTemporaryCase(mergedDraft);
    }
    const temporary = (persistence.saveTemporaryCase ?? saveTemporaryCase)(mergedDraft);
    return { person: temporary, persisted: true };
  } catch {
    return {
      person: { ...basePerson, ...nextPatch, id: 'temporary', isTemporary: true },
      persisted: false,
    };
  }
}

export function syncShichenReverseSelfState(
  applied: { person: PersonalCase; persisted: boolean },
  actions: {
    isCompatibilityMode: boolean;
    setEphemeralSelfSeed: (person: PersonalCase | null) => void;
    setStoreRevision: React.Dispatch<React.SetStateAction<number>>;
    setCompatibilityEditSelf: (person: PersonalCase | undefined) => void;
  },
): void {
  if (applied.persisted) {
    actions.setEphemeralSelfSeed(null);
    actions.setStoreRevision((n) => n + 1);
  } else {
    actions.setEphemeralSelfSeed(applied.person);
  }
  if (actions.isCompatibilityMode) {
    actions.setCompatibilityEditSelf(applied.person);
  }
}

export function useWorkspaceExecution(
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>,
    'resultOpenGeneration'
  >,
  casesStore: Pick<ReturnType<typeof useCasesStore>,
    'personalCases' | 'setStoreRevision'
  >,
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>,
    | 'openHomeTileWorkbench'
    | 'navigateToRoute'
    | 'routeStateRef'
    | 'rangeNavigationGeneration'
    | 'rangeRequestContext'
  >,
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    | 'setPreferredPersonalChartTab'
    | 'setCurrentDivinationMethod'
    | 'preferredPersonalChartTab'
    | 'activeDomain'
    | 'isCompatibilityMode'
    | 'compatibilityMethod'
    | 'compatRelationship'
    | 'setCompatibilityEditSelf'
  >,
  results: Pick<ReturnType<typeof useWorkspaceResults>,
    'openResult'
  >,
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>,
    | 'personWorkspaceRef'
    | 'setChartError'
    | 'timeReverseContext'
    | 'setPartnerSeed'
    | 'setTimeReverseContext'
    | 'setRangeScanContext'
  >,
  selection: Pick<ReturnType<typeof useWorkspaceCaseSelection>,
    'seededPerson' | 'setEphemeralSelfSeed'
  >,
) {
  const { resultOpenGeneration } = resultState;
  const { personalCases, setStoreRevision } = casesStore;
  const { openHomeTileWorkbench, navigateToRoute, routeStateRef, rangeNavigationGeneration, rangeRequestContext } = navigation;
  const {
    setPreferredPersonalChartTab, setCurrentDivinationMethod, preferredPersonalChartTab, activeDomain,
    isCompatibilityMode, compatibilityMethod, compatRelationship, setCompatibilityEditSelf,
  } = route;
  const { openResult } = results;
  const { personWorkspaceRef, setChartError, timeReverseContext, setPartnerSeed, setTimeReverseContext, setRangeScanContext } = dialogs;
  const { seededPerson, setEphemeralSelfSeed } = selection;

  const initialRules = React.useMemo(() => loadGlobalRules(), []);

  const [homeInstantTimeStandard, setHomeInstantTimeStandard] = React.useState<
    'beijing' | 'true-solar'
  >(initialRules.time.defaultTimeStandard);
  const [homeInstantPlace, setHomeInstantPlace] = React.useState(() => homeInstantPlaceFromRules(initialRules.time));

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const host = window;
    const syncInstantDefaults = () => {
      const { time } = loadGlobalRules();
      setHomeInstantTimeStandard(time.defaultTimeStandard);
      setHomeInstantPlace(homeInstantPlaceFromRules(time));
    };
    const onStorage = (event: StorageEvent) => {
      if (event.key === GLOBAL_RULES_STORAGE_KEY || event.key === null) syncInstantDefaults();
    };
    host.addEventListener(BACKUP_SETTINGS_RESTORED_EVENT, syncInstantDefaults);
    host.addEventListener('storage', onStorage);
    return () => {
      host.removeEventListener(BACKUP_SETTINGS_RESTORED_EVENT, syncInstantDefaults);
      host.removeEventListener('storage', onStorage);
    };
  }, []);

  const quickExecuteHomeTile = async (
    itemId: string,
    customQuestion?: string,
    castNumbers?: number[],
  ) => {
    const generation = resultOpenGeneration.begin();
    const isCurrent = () => resultOpenGeneration.isCurrent(generation);
    try {
      const latestRules = loadGlobalRules();
      const { quickExecuteHomeTileAction } = await import('../workspace-home-actions');
      await quickExecuteHomeTileAction(
        {
          personalCases,
          homeInstantTimeStandard: latestRules.time.defaultTimeStandard,
          homeInstantPlace: homeInstantPlaceFromRules(latestRules.time),
          isCurrent,
          openHomeTileWorkbench,
          setPreferredPersonalChartTab,
          setCurrentDivinationMethod,
          navigateToRoute,
          openResult,
        },
        itemId,
        customQuestion,
        castNumbers,
      );
    } catch {
      if (isCurrent()) toast.error('推演失败，请稍后重试。');
    }
  };

  const pendingChartQuestionRef = React.useRef<string>('');
  const pendingDivinationQuestionRef = React.useRef<{ method: DivinationFormMethod; text: string } | null>(null);

  const openChartForCase = (record: PersonalCase) => {
    setEphemeralSelfSeed(null);
    const selected = setActiveCaseId(record.id);
    setStoreRevision((n) => n + 1);
    const targetTab: PersonalChartTabId =
      record.workspaceSource && isPersonalChartMethod(record.workspaceSource)
        ? record.workspaceSource
        : preferredPersonalChartTab;
    setPreferredPersonalChartTab(targetTab);
    navigateToRoute('result', {
      featureId: targetTab,
      method: targetTab,
      domain: 'personal-chart',
      resultRef: {
        mode: 'personal',
        caseId: selected.id,
      },
    });
    return openResult({
      mode: 'personal',
      activeMethod: targetTab,
      person: selected,
    });
  };
  const executeDivination = async (method: Method, rawPayload: Record<string, unknown>) => {
    const generation = resultOpenGeneration.begin();
    const isCurrent = () => resultOpenGeneration.isCurrent(generation);
    try {
      const { executeWorkspaceDivination } = await import('./useWorkspaceDivinationAction');
      await executeWorkspaceDivination(
        { activeDomain, resultOpenGeneration, navigateToRoute, openResult }, generation, method, rawPayload,
      );
    } catch {
      if (isCurrent()) toast.error('推演失败，请稍后重试。');
    }
  };

  const handleChartSubmit = async () => {
    const generation = resultOpenGeneration.begin();
    const isCurrent = () => resultOpenGeneration.isCurrent(generation);
    try {
      const ws = personWorkspaceRef.current;
      if (!ws) return;
      const validation = ws.validate();
      if (!validation.ok) {
        setChartError(validation.message);
        return;
      }
      const payloadBuilder = isCompatibilityMode ? await import('../../v2-ui/chart-payloads') : undefined;
      if (!isCurrent()) return;
      const latestWs = personWorkspaceRef.current;
      if (!latestWs) return;
      if (payloadBuilder) {
        const latestValidation = latestWs.validate();
        if (!latestValidation.ok) {
          setChartError(latestValidation.message);
          return;
        }
      }
      setChartError(null);
      const persisted = latestWs.persistIfRequested();
      const initialQuestion = pendingChartQuestionRef.current.trim();
      pendingChartQuestionRef.current = '';

      if (payloadBuilder && persisted.partner) {
        const payload = payloadBuilder.buildCompatibilityChartPayload(
          persisted.self,
          persisted.partner,
          compatibilityMethod,
          initialQuestion,
          { relationship: compatRelationship },
        );
        let savedCompat: ReturnType<typeof upsertCompatibilityRecord> | undefined;
        try {
          savedCompat = upsertCompatibilityRecord(persisted.self, persisted.partner, {
            method: compatibilityMethod,
            question: initialQuestion,
            inputJson: JSON.stringify(payload),
            relationship: compatRelationship,
          });
        } catch {
          // failCaseWrite has already surfaced the storage warning; still open the chart.
        }
        await openResult({
          mode: 'compatibility',
          recordUpdatedAt: savedCompat?.updatedAt,
          activeMethod: compatibilityMethod,
          person: persisted.self,
          partner: persisted.partner,
          compatibilityRelationship: compatRelationship,
          ...(initialQuestion ? { question: initialQuestion } : {}),
        }, () => navigateToRoute('result', {
          featureId: 'compatibility',
          method: compatibilityMethod,
          domain: 'personal-chart',
          resultRef: {
            mode: 'compatibility',
            ...(savedCompat?.id ? { recordId: savedCompat.id } : {}),
          },
        }), generation);
        return;
      }

      const tab: PersonalChartTabId = preferredPersonalChartTab;
      const submittedPerson = resolveSubmittedPersonalCase(persisted.self);
      await openResult({
        mode: 'personal',
        activeMethod: tab,
        person: submittedPerson,
        ...(initialQuestion ? { question: initialQuestion } : {}),
      }, () => navigateToRoute('result', {
        featureId: tab,
        method: tab,
        domain: 'personal-chart',
        resultRef: {
          mode: 'personal',
          ...(!submittedPerson.isTemporary && submittedPerson.id && submittedPerson.id !== 'temporary'
            ? { caseId: submittedPerson.id }
            : {}),
        },
      }), generation);
    } catch {
      if (isCurrent()) toast.error('排盘失败，请检查输入后重试。');
    }
  };

  const handleApplyShichenFromReverse = async (
    shichenIndex: number,
    known: TimeReverseKnownInfo,
    openResultDirectly: boolean,
  ) => {
    const request = resultOpenGeneration.begin();
    const { buildTimeReverseCandidatePatch, resolveTimeReverseKnownPlace, timeReversePlacePatch } =
      await import('../../v2-ui/time-reverse');
    const resolved = known.selectedCandidate ? known : await resolveTimeReverseKnownPlace(known);
    const candidatePatch = known.selectedCandidate ? buildTimeReverseCandidatePatch(known.selectedCandidate) : undefined;
    if (!resultOpenGeneration.isCurrent(request)) return;
    const role = timeReverseContext?.role ?? 'self';
    const basePerson = timeReverseContext?.person ?? seededPerson;
    const nextPatch: Partial<PersonalCase> = {
      ...basePerson,
      ...(known.gender ? { gender: known.gender } : {}),
      calendar: known.calendar,
      dateType: known.calendar,
      isLeapMonth: known.calendar === 'lunar' ? known.isLeapMonth : false,
      ...(known.year.trim() ? { year: known.year.trim() } : {}),
      ...(known.month.trim() ? { month: known.month.trim() } : {}),
      ...(known.day.trim() ? { day: known.day.trim() } : {}),
      ...timeReversePlacePatch(resolved.birthPlace, resolved),
      useTrueSolarTime: false,
      timeIndex: shichenIndex,
      birthHour: '',
      birthMinute: '',
      birthSecond: '',
      birthTimeKind: undefined,
      reverseSource: null,
      timeReverseBirthRange: undefined,
      ...candidatePatch,
    };

    if (isCompatibilityMode) {
      if (role === 'partner') setPartnerSeed(nextPatch);
      else setCompatibilityEditSelf({ ...basePerson, ...nextPatch });
      navigateToRoute('chart-input', {
        featureId: 'compatibility',
        method: compatibilityMethod,
        domain: 'personal-chart',
      });
      return;
    }

    const applied = applyShichenPatchWithPersistence(basePerson, nextPatch);
    if (applied.caseId) setActiveCaseId(applied.caseId);
    syncShichenReverseSelfState(applied, {
      isCompatibilityMode,
      setEphemeralSelfSeed,
      setStoreRevision,
      setCompatibilityEditSelf,
    });

    if (openResultDirectly && !isCompatibilityMode) {
      const tab = preferredPersonalChartTab;
      navigateToRoute('result', {
        featureId: tab,
        method: tab,
        domain: 'personal-chart',
        resultRef: {
          mode: 'personal',
          ...(applied.caseId ? { caseId: applied.caseId } : {}),
        },
      });
      void openResult({
        mode: 'personal',
        activeMethod: tab,
        person: applied.person,
      });
      return;
    }

    navigateToRoute('chart-input', {
      featureId: isCompatibilityMode ? 'compatibility' : preferredPersonalChartTab,
      method: isCompatibilityMode ? compatibilityMethod : preferredPersonalChartTab,
      domain: 'personal-chart',
    });
  };

  const handleRangeScanComplete: ChartInputViewProps['onRangeScanComplete'] = (rangeMethod, payload, res) => {
    const location = routeStateRef.current;
    const inRange = location.activeFeatureId === 'range' ||
      location.activeMethod === 'astrolabe-range' || location.activeMethod === 'qizheng-range';
    if (rangeRequestContext !== rangeNavigationGeneration.current ||
        location.activeRoute !== 'chart-input' || !inRange) return;
    navigateToRoute('result', {
      featureId: 'range',
      method: rangeMethod,
      domain: 'personal-chart',
    });
    void openResult({
      mode: 'divination',
      activeMethod: rangeMethod,
      question: typeof payload.question === 'string' ? payload.question : undefined,
      initialPayload: payload,
      initialResult: res as {
        summary?: unknown;
        prompt?: { text: string };
        data?: unknown;
      },
    });
  };

  const handleOpenTimeReverse: ChartInputViewProps['onOpenTimeReverse'] = (person, role) => {
    const workspace = personWorkspaceRef.current;
    if (isCompatibilityMode && workspace?.selfCard && workspace.partnerCard) {
      const { self, partner } = workspace.getState();
      setCompatibilityEditSelf(self);
      setPartnerSeed(partner);
      setTimeReverseContext({
        person, role,
        compatibilitySaveChoices: {
          self: workspace.selfCard.shouldSaveToCase(),
          partner: workspace.partnerCard.shouldSaveToCase(),
        },
      });
    } else {
      if (role === 'self' && person.isTemporary) {
        const saved = trySaveTemporaryCase(person);
        setEphemeralSelfSeed(saved.persisted ? null : saved.person);
      }
      setTimeReverseContext({ person, role });
    }
    navigateToRoute('time-reverse', { domain: 'personal-chart' });
  };

  const handleOpenRangeScan: ChartInputViewProps['onOpenRangeScan'] = (person, role) => {
    if (role === 'self' && person.isTemporary) {
      const saved = trySaveTemporaryCase(person);
      setEphemeralSelfSeed(saved.persisted ? null : saved.person);
    }
    const targetRangeMethod =
      preferredPersonalChartTab === 'qizheng' ? 'qizheng-range' : 'astrolabe-range';
    setRangeScanContext({ person, method: targetRangeMethod });
    navigateToRoute('chart-input', {
      featureId: 'range',
      method: targetRangeMethod,
      domain: 'personal-chart',
    });
  };

  const handleOpenZhouyiResult: UtilitiesViewProps['onOpenZhouyiResult'] = (payload, res) => {
    const submitted = normalizeZhouyiResultPayload(payload);
    if (!submitted) {
      toast.error('周易查询输入有误，请重新查询经文。');
      return;
    }
    navigateToRoute('result', {
      featureId: 'zhouyi',
      method: 'zhouyi',
      domain: 'utilities',
    });
    void openResult({
      mode: 'divination',
      activeMethod: 'zhouyi',
      question: submitted.question,
      initialPayload: submitted,
      initialResult: res,
    });
  };

  return {
    handleRangeScanComplete,
    handleOpenTimeReverse,
    handleOpenRangeScan,
    handleOpenZhouyiResult,
    pendingChartQuestionRef, pendingDivinationQuestionRef, executeDivination, quickExecuteHomeTile, openChartForCase, handleChartSubmit,
    handleApplyShichenFromReverse, homeInstantTimeStandard, homeInstantPlace, setHomeInstantTimeStandard, setHomeInstantPlace,
  };
}
