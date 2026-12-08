import type { Method } from '../method-meta';
import type { SynastryRelationship } from '../systems/focus-presets';
import {
  getActiveCaseId,
  getActiveOrTemporaryCase,
  saveDivinationRecord,
  setActiveCaseId,
  sortPersonalCases,
  type PersonalCase,
} from '../web/workspace/cases-store';
import { isPersonalChartMethod, type PersonalChartTabId } from '../web/workspace/chart-tabs';
import type { ResultPageController } from './components/result/result-state';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../web/web-settings';
import { runCalculateInBackground } from '../workers/calc-runner';
import {
  DEFAULT_HOME_INSTANT_CAST_IDS,
  HOME_INSTANT_CAST_CATALOG,
  buildInstantDivinationFields, buildInstantPayload, instantTimeOptions,
  type DivinationCenterMethod,
  type TopDomainId,
  type WorkspaceRouteId,
} from './workspace-catalog';
import type { ResultMode, WorkspaceResultRef } from './workspace-router';

export interface HomeActionNavigate {
  (
    route: WorkspaceRouteId,
    params?: {
      featureId?: string;
      method?: Method;
      domain?: TopDomainId;
      resultRef?: WorkspaceResultRef;
    },
  ): void;
}

export interface HomeExecutionDeps {
  isCurrent: () => boolean;
  personalCases: PersonalCase[];
  homeInstantTimeStandard: 'beijing' | 'true-solar';
  homeInstantPlace: {
    displayName: string;
    longitude: number;
    latitude: number;
  };
  openHomeTileWorkbench: (itemId: string) => void;
  setPreferredPersonalChartTab: (tab: PersonalChartTabId) => void;
  setCurrentDivinationMethod: (id: DivinationCenterMethod) => void;
  navigateToRoute: HomeActionNavigate;
  openResult: (ctx: Parameters<ResultPageController['openWithContext']>[0]) => Promise<void>;
}

const instantCharts = new Map<string, 'bazi' | 'ziwei' | 'astrolabe' | 'qizheng'>([
  ['instant-bazi', 'bazi'],
  ['instant-ziwei', 'ziwei'],
  ['instant-astrolabe', 'astrolabe'],
  ['instant-qizheng', 'qizheng'],
] as const);

type CastTime = ReturnType<typeof instantTimeOptions>;
type CastFields = Record<string, unknown>;
type CastRecipe = CastFields | ((time: CastTime, numbers: number[]) => CastFields);

const castRecipes = {
  liuren: (time) => buildInstantDivinationFields('liuren', time),
  qimen: (time) => buildInstantDivinationFields('qimen', time),
  liuyao: (time) => ({ liuyao: { method: 'coins', ...time }, prompt: { liuyaoTemplate: 'general' } }),
  jinkoujue: (time) => ({ jinkoujue: { method: 'time', ...time } }),
  taiyi: (time) => ({ taiyi: { scope: 'hour', ...time } }),
  meihua: (time, numbers) => {
    if (numbers.length < 2) return { meihua: { method: 'time', ...time } };
    const combined = Number.parseInt(numbers.join(''), 10);
    const number = Number.isFinite(combined) && combined > 0 ? combined : numbers[0];
    return { meihua: { method: 'number', number, ...time } };
  },
  xiaoliuren: (time, numbers) => ({
    xiaoliuren: { rule: 'common', ...time, ...(numbers.length >= 3 ? { numbers: numbers.slice(0, 3) } : {}) },
  }),
  tarot: { tarot: { spread: 'three' } },
  lenormand: { lenormand: { spread: 'three' } },
  runes: { runes: { spread: 'three' } },
  'ziwei-cards': { ziweiCards: { spread: 'three' } },
  yapai: { yapai: { spread: 'classic-three' } },
  ssgw: { ssgw: {} },
  'sanshan-shengbei': { sanshanShengbei: { method: 'random' } },
  zhuge: { zhuge: { method: 'coins' } },
} satisfies Partial<Record<Method, CastRecipe>>;

type QuickCastMethod = keyof typeof castRecipes;
function isQuickCastMethod(id: string): id is QuickCastMethod {
  return Object.hasOwn(castRecipes, id);
}

export function canQuickCastHomeTile(id: string): boolean {
  return id === 'random-divination' || isQuickCastMethod(id);
}

function pickRandomHomeCastId(): string | null {
  const candidates = DEFAULT_HOME_INSTANT_CAST_IDS.filter(
    (id) => id !== 'random-divination' && HOME_INSTANT_CAST_CATALOG.some((item) => item.id === id),
  );
  if (!candidates.length) return null;
  return candidates[Math.floor(Math.random() * candidates.length)]!;
}

type HomeResultDeps = Pick<HomeExecutionDeps, 'isCurrent' | 'navigateToRoute' | 'openResult'>;
type HomeCastDetails = Pick<Parameters<typeof saveDivinationRecord>[0], 'type' | 'caseId' | 'instantType' | 'timeStandard'>;
type HomeResult = NonNullable<Parameters<HomeResultDeps['openResult']>[0]['initialResult']>;

async function calculateHomeCast(
  deps: HomeResultDeps, method: Method, payload: Record<string, unknown>, question: string,
  details: HomeCastDetails, onSaved?: () => void, options?: { autoStartAi?: boolean },
) {
  const result = await runCalculateInBackground<HomeResult>(method, payload, { promptGuidance: loadGlobalRules().prompt });
  if (!deps.isCurrent()) return;
  const record = await saveDivinationRecord({
    ...details, independentDraw: true, method, question, inputJson: JSON.stringify(payload), result,
  });
  if (!deps.isCurrent()) return;
  onSaved?.();
  deps.navigateToRoute('result', {
    featureId: method, method, domain: 'divination', resultRef: { mode: 'divination', recordId: record?.id },
  });
  await deps.openResult({
    mode: 'divination', activeMethod: method, recordId: record?.id, ...(question && { question }),
    ...(options?.autoStartAi && { autoStartAi: true }),
    initialPayload: payload, initialResult: result,
  });
}

export async function launchInstantFromHomeAction(
  deps: HomeResultDeps & Pick<HomeExecutionDeps, 'homeInstantTimeStandard' | 'homeInstantPlace'>,
  customQuestion?: string,
  choice: 'bazi' | 'ziwei' | 'astrolabe' | 'qimen' | 'liuren' | 'qizheng' = 'bazi',
  options?: { autoStartAi?: boolean },
): Promise<void> {
  if (!deps.isCurrent()) return;
  const question = customQuestion?.trim() ?? '';
  const { homeInstantTimeStandard: timeStandard, homeInstantPlace } = deps;
  const { method, payload } = buildInstantPayload(choice, timeStandard, homeInstantPlace, question || '未指定具体问题');
  const direct = method === 'qimen' || method === 'liuren';
  await calculateHomeCast(deps, direct ? method : 'instant', payload, question, {
    type: 'instant', timeStandard, ...(!direct && { instantType: choice as HomeCastDetails['instantType'] }),
  }, undefined, options);
}

export async function quickExecuteHomeTileAction(
  deps: HomeExecutionDeps,
  itemId: string,
  customQuestion?: string,
  castNumbers?: number[],
  options?: { autoStartAi?: boolean },
): Promise<void> {
  if (!deps.isCurrent()) return;
  const targetId = itemId === 'random-divination' ? pickRandomHomeCastId() : itemId;
  if (!targetId) return;

  const instantChoice = instantCharts.get(targetId);
  if (instantChoice) {
    await launchInstantFromHomeAction(deps, customQuestion, instantChoice, options);
    return;
  }

  if (isPersonalChartMethod(targetId)) {
    const activeId = getActiveCaseId();
    const sorted = sortPersonalCases(deps.personalCases, 'recent');
    const selectedHomeCase = sorted.find(({ id }) => id === activeId) ?? sorted[0];
    const person = selectedHomeCase ?? getActiveOrTemporaryCase();
    if (selectedHomeCase) setActiveCaseId(selectedHomeCase.id);
    deps.setPreferredPersonalChartTab(targetId);
    deps.navigateToRoute('result', {
      featureId: targetId,
      method: targetId,
      domain: 'personal-chart',
      resultRef: {
        mode: 'personal',
        ...(!person.isTemporary && person.id && person.id !== 'temporary'
          ? { caseId: person.id }
          : {}),
      },
    });
    await deps.openResult({
      mode: 'personal',
      activeMethod: targetId,
      person,
      ...(options?.autoStartAi && { autoStartAi: true }),
    });
    return;
  }

  if (!isQuickCastMethod(targetId)) {
    deps.openHomeTileWorkbench(targetId);
    return;
  }

  const userQ = customQuestion?.trim() ?? '';
  const { homeInstantTimeStandard, homeInstantPlace } = deps;
  const time = instantTimeOptions(homeInstantTimeStandard, homeInstantPlace.longitude);
  const recipe = castRecipes[targetId];
  const fields = typeof recipe === 'function'
    ? recipe(time, (castNumbers ?? []).filter((number) => Number.isInteger(number) && number > 0))
    : recipe;
  const raw = { question: userQ || '未指定具体问题', ...fields };
  const payload = applyGlobalRulesToPayload(targetId, raw, true) as Record<string, unknown>;
  await calculateHomeCast(deps, targetId, payload, userQ, { type: 'divination', caseId: null },
    () => deps.setCurrentDivinationMethod(targetId), options);
}

export type HomeExecuteCompatRelationship = SynastryRelationship;
export type HomeExecuteResultMode = ResultMode;
