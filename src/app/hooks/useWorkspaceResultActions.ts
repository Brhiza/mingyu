import type { ResultPageContext, ResultPageOptions } from '../../v2-ui/result-page';
import { calculatedPersonalCase, type PersonalResultPayload } from '../../v2-ui/result-page/calculation';
import { toast } from '../../components/ui/toast';
import type { AsyncGenerationToken } from '../../lib/async-generation';
import type { Method } from '../../method-meta';
import {
  buildBirthText, compatibilityRecordRevision, decodeHistoryInput, getActiveCaseId, getCompatibilityRecordById,
  getPersonalCaseById, isSamePersonalCaseRevision, type CompatibilityRecord, type DivinationRecord, type PersonalCase,
} from '../../v2-ui/cases-store';
import { buildCompatibilityRestoreContext, readSavedDivinationResult, type ActiveResultMeta } from '../workspace-result-restore';
import type { ShiyueOracleRestorePayload } from '../components/divination/ShiyueOraclePanel';
import { isCompatibilityChartMethod, isDivinationFormMethod, isPersonalChartMethod, resolveChartEditTarget, type CompatibilityChartTabId } from '../../v2-ui/chart-tabs';
import { recordLocalRouterMethodChoice } from '../../router-model/local-preferences';
import type { MethodId as RouterMethodId } from '../../router-model/features';
import { buildWorkspaceUrl, isStandaloneHomeMethod, saveResultSnapshot, type ResultMode, type StoredResultSnapshot } from '../workspace-router';
import type { DivinationCenterMethod, UtilityMainTabId } from '../workspace-catalog';
import type { WorkspaceAppBridge } from '../WorkspaceApp';
import type { useWorkspaceResultState } from './useWorkspaceResultState';
import type { useWorkspaceRouteState } from './useWorkspaceRouteState';
import type { useWorkspaceNavigation } from './useWorkspaceNavigation';
import type { useWorkspaceDialogs } from './useWorkspaceDialogs';
import type { useWorkspaceResults } from './useWorkspaceResults';
import type { WorkspaceResultFormRef } from './useWorkspaceCaseSelection';

type Change = Parameters<NonNullable<ResultPageOptions['onActiveResultChange']>>;

interface ResultCommitContext {
  bridge: WorkspaceAppBridge;
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'activeRoute' | 'setActiveMethod' | 'setPreferredPersonalChartTab' | 'setCompatibilityMethod'>;
  resultState: Pick<ReturnType<typeof useWorkspaceResultState>, 'activeResultMetaRef' | 'lastResultContextRef'>;
}

type CompatibilityRevision = { compatibilityRecordRevision?: string };
export type CompatibilityResultContext = ResultPageContext & CompatibilityRevision;
export type CompatibilityResultSnapshot = StoredResultSnapshot & CompatibilityRevision;

export function isCompatibilityResultStale(meta: ActiveResultMeta, context?: CompatibilityResultContext): boolean {
  if (meta.mode !== 'compatibility' || !meta.recordId || !context) return false;
  const current = getCompatibilityRecordById(meta.recordId);
  if (!current || current.updatedAt !== context.recordUpdatedAt) return true;
  if (context.compatibilityRecordRevision !== undefined &&
      context.compatibilityRecordRevision !== compatibilityRecordRevision(current)) return true;
  const matchesPerson = (saved: PersonalCase, person: PersonalCase | undefined, fallbackName: string) => {
    const normalize = (participant: PersonalCase) => ({
      ...participant, name: participant.name.trim() || fallbackName, birthText: buildBirthText(participant),
    });
    return person && isSamePersonalCaseRevision(normalize(saved), normalize(person));
  };
  return !matchesPerson(current.person1, context.person, '命主一') ||
    !matchesPerson(current.person2, context.partner, '命主二') ||
    (current.relationship ?? 'general') !== (context.compatibilityRelationship ?? 'general') ||
    (!context.initialResult && (current.question ?? '').trim() !== (context.question ?? '').trim());
}

export function commitWorkspaceResult(
  { bridge, route, resultState }: ResultCommitContext,
  ...[method, payload, res, viewState, context]: Change
): void {
  const { activeRoute, setActiveMethod, setPreferredPersonalChartTab, setCompatibilityMethod } = route;
  const { activeResultMetaRef, lastResultContextRef } = resultState;
  const meta = activeResultMetaRef.current;
  const person = (payload as PersonalResultPayload)[calculatedPersonalCase] ??
    context?.person ?? lastResultContextRef.current.person;
  if (meta.caseId && (person?.id !== meta.caseId || !isSamePersonalCaseRevision(getPersonalCaseById(meta.caseId), person))) return;
  if (meta.caseId) lastResultContextRef.current.person = person;
  lastResultContextRef.current.viewState = viewState;
  setActiveMethod(method);
  recordLocalRouterMethodChoice(method as RouterMethodId);
  if (res.prompt?.text) {
    bridge.setAiPrompt({
      text: res.prompt.text,
      ...(Array.isArray(res.followUps) ? { followUps: res.followUps } : {}),
    });
  } else {
    bridge.clearReading();
  }
  if (meta.mode === 'personal' && isPersonalChartMethod(method)) {
    setPreferredPersonalChartTab(method);
  } else if (meta.mode === 'compatibility' && isCompatibilityChartMethod(method)) {
    setCompatibilityMethod(method);
  }

  const nextUrl = buildWorkspaceUrl({
    route: 'result',
    method,
    domainHint: meta.domainHint,
    featureId: meta.featureId,
    resultRef: {
      mode: meta.mode,
      caseId: meta.caseId,
      recordId: meta.recordId,
    },
  });
  if (
    typeof window !== 'undefined' &&
    activeRoute === 'result' &&
    window.location.pathname.startsWith('/result') &&
    window.location.pathname + window.location.search !== nextUrl
  ) {
    window.history.replaceState(window.history.state, '', nextUrl);
  }
  const snapshot: CompatibilityResultSnapshot = {
    url: nextUrl,
    mode: meta.mode,
    activeMethod: method,
    featureId: meta.featureId,
    domainHint: meta.domainHint,
    ...(meta.caseId ? { caseId: meta.caseId, caseUpdatedAt: person?.updatedAt } : {}),
    ...(meta.recordId ? { recordId: meta.recordId, recordUpdatedAt: context?.recordUpdatedAt } : {}),
    ...(meta.mode === 'compatibility' ? {
      compatibilityRecordRevision: (context as CompatibilityResultContext | undefined)?.compatibilityRecordRevision,
    } : {}),
    ...(lastResultContextRef.current.person ? { person: lastResultContextRef.current.person } : {}),
    ...(lastResultContextRef.current.partner ? { partner: lastResultContextRef.current.partner } : {}),
    ...(typeof payload.question === 'string' ? { question: payload.question } : {}),
    initialPayload: payload,
    initialResult: res,
    viewState,
    entryId: typeof window === 'undefined' ? undefined : window.history.state?.mingyuResultEntryId,
  };
  saveResultSnapshot(snapshot);
}

interface ResultBackContext {
  route: Pick<ReturnType<typeof useWorkspaceRouteState>,
    'activeDomainHint' | 'setCompatibilityMethod' | 'setCompatibilityEditSelf' |
    'setCompatRelationship' | 'setPreferredPersonalChartTab' | 'setCurrentDivinationMethod'>;
  resultState: { lastResultContextRef: WorkspaceResultFormRef };
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>, 'navigateToRoute' | 'navigateToUtilities'>;
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>, 'setPartnerSeed'>;
}

export function backToWorkspaceForm(
  { route, resultState, navigation, dialogs }: ResultBackContext,
  ...[method, mode, view]: Parameters<ResultPageOptions['onBackToForm']>
): void {
  const {
    activeDomainHint, setCompatibilityMethod, setCompatibilityEditSelf,
    setCompatRelationship, setPreferredPersonalChartTab, setCurrentDivinationMethod,
  } = route;
  const { lastResultContextRef } = resultState;
  const { navigateToRoute, navigateToUtilities } = navigation;
  const { setPartnerSeed } = dialogs;
  const target = resolveChartEditTarget(method, mode);
  if (method === 'astrolabe-range' || method === 'qizheng-range') {
    navigateToRoute('chart-input', {
      featureId: 'range',
      method,
      domain: 'personal-chart',
    });
  } else if (
    method === 'calendar' ||
    method === 'zhouyi' ||
    method === 'chinese-name' ||
    method === 'chinese-naming' ||
    method === 'character-query'
  ) {
    navigateToUtilities(method);
  } else if (target) {
    if (target.mode === 'compatibility') {
      const { person, partner } = lastResultContextRef.current;
      setCompatibilityEditSelf(person);
      setPartnerSeed(partner);
      setCompatRelationship(view?.relationship ?? 'general');
      setCompatibilityMethod(target.method);
    } else {
      const { person } = lastResultContextRef.current;
      if (person) {
        const saved = person.isTemporary ? null : getPersonalCaseById(person.id);
        const usesActiveCase = saved && saved.id === getActiveCaseId() && isSamePersonalCaseRevision(saved, person);
        const editPerson = saved || person.isTemporary ? person : { ...person, id: 'temporary', isTemporary: true };
        lastResultContextRef.seedPersonalForm?.(usesActiveCase ? null : editPerson);
      }
      setPreferredPersonalChartTab(target.method);
    }
    navigateToRoute('chart-input', {
      featureId: target.featureId,
      method: target.method,
      domain: 'personal-chart',
    });
  } else if (
    method === 'almanac' ||
    method === 'residential' ||
    method === 'xuankong' ||
    method === 'number-energy' ||
    (method === 'bazhai' && activeDomainHint === 'utilities')
  ) {
    const mergedTab: UtilityMainTabId =
      method === 'almanac'
        ? 'almanac'
        : method === 'number-energy'
          ? 'number-energy'
          : 'residential';
    navigateToUtilities(mergedTab);
  } else {
    const divId = (
      isDivinationFormMethod(method) ? method : 'liuyao'
    ) as DivinationCenterMethod;
    setCurrentDivinationMethod(divId);
    navigateToRoute('divination-input', {
      featureId: divId,
      method: divId as Method,
      domain: isStandaloneHomeMethod(divId) ? 'tools' : 'divination',
    });
  }
}

interface RestoreHistoryContext {
  route: Pick<ReturnType<typeof useWorkspaceRouteState>, 'activeDomainHint' | 'setCompatibilityMethod'>;
  navigation: Pick<ReturnType<typeof useWorkspaceNavigation>, 'navigateToRoute' | 'selectDivinationMethod'>;
  dialogs: Pick<ReturnType<typeof useWorkspaceDialogs>, 'setShiyueRestorePayload'>;
  results: Pick<ReturnType<typeof useWorkspaceResults>, 'openResult'>;
  resultOpenGeneration: ReturnType<typeof useWorkspaceResultState>['resultOpenGeneration'];
}

export async function restoreWorkspaceDivination(
  { route, navigation, dialogs, results, resultOpenGeneration }: RestoreHistoryContext,
  rec: DivinationRecord,
  generation: AsyncGenerationToken,
): Promise<void> {
  if (!resultOpenGeneration.isCurrent(generation)) return;
  const { activeDomainHint } = route;
  const { selectDivinationMethod, navigateToRoute } = navigation;
  const { openResult } = results;
  const { setShiyueRestorePayload } = dialogs;
  const payload = decodeHistoryInput(rec.inputJson);
  if ((rec.method as string) === 'shiyue-oracle') {
    const spreadId =
      typeof payload.spreadId === 'string'
        ? (payload.spreadId as ShiyueOracleRestorePayload['spreadId'])
        : 'three';
    const cardIds = Array.isArray(payload.cardIds)
      ? payload.cardIds.filter((n): n is number => typeof n === 'number')
      : [];
    setShiyueRestorePayload({
      nonce: Date.now(),
      recordId: rec.id,
      spreadId,
      cardIds,
      question: rec.question,
    });
    selectDivinationMethod('shiyue-oracle');
    return;
  }
  const method = (rec.method as Method) || 'liuyao';
  const resolvedMode: ResultMode =
    isPersonalChartMethod(method) && activeDomainHint === 'personal-chart'
      ? 'personal'
      : 'divination';
  const initialResult = await readSavedDivinationResult(rec);
  if (!resultOpenGeneration.isCurrent(generation)) return;
  if (!initialResult) {
    toast.error('这条历史缺少原盘，无法恢复。');
    return;
  }
  await openResult({
    mode: resolvedMode,
    activeMethod: method,
    question: rec.question,
    initialPayload: payload,
    initialResult,
  }, () => navigateToRoute('result', {
    featureId: rec.type === 'instant' ? 'instant' : method,
    method,
    domain: 'divination',
    resultRef: { mode: resolvedMode, recordId: rec.id },
  }), generation);
}

export async function restoreWorkspaceCompatibility(
  { route, navigation, results, resultOpenGeneration }: RestoreHistoryContext,
  rec: CompatibilityRecord,
  generation: AsyncGenerationToken,
): Promise<void> {
  if (!resultOpenGeneration.isCurrent(generation)) return;
  const { setCompatibilityMethod } = route;
  const { navigateToRoute } = navigation;
  const { openResult } = results;
  const tab: CompatibilityChartTabId = isCompatibilityChartMethod(rec.method)
    ? rec.method
    : 'bazi-synastry';
  await openResult(buildCompatibilityRestoreContext(rec, tab), () => {
    setCompatibilityMethod(tab);
    navigateToRoute('result', {
      featureId: 'compatibility',
      method: tab,
      domain: 'personal-chart',
      resultRef: { mode: 'compatibility', recordId: rec.id },
    });
  }, generation);
}
