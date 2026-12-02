import type * as React from 'react';
import type { Method } from '../method-meta';
import type { SynastryRelationship } from '../systems/focus-presets';
import {
  getPersonalCaseById,
  saveTemporaryCase,
  setActiveCaseId,
  upsertCompatibilityRecord,
  type PersonalCase,
} from '../v2-ui/cases-store';
import {
  isCompatibilityChartMethod,
  isDivinationFormMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type DivinationFormMethod,
  type PersonalChartTabId,
} from '../v2-ui/chart-tabs';
import type { ResultPageController } from '../v2-ui/result-page';
import type { AgentToolTrace } from '../web-agent-storage';
import type { LocalAgentApplyPayload } from './components/AgentChatPanel';
import type { TopDomainId, WorkspaceRouteId } from './workspace-catalog';
import type { WorkspaceResultRef } from './workspace-router';

export interface AgentActionDeps {
  isCurrent: () => boolean;
  seededPerson: PersonalCase;
  partnerSeed?: Partial<PersonalCase>;
  compatRelationship: SynastryRelationship;
  pendingChartQuestionRef: React.MutableRefObject<string>;
  pendingDivinationQuestionRef?: React.MutableRefObject<{ method: DivinationFormMethod; text: string } | null>;
  setPartnerSeed: (partner: Partial<PersonalCase> | undefined) => void;
  setCompatRelationship: (rel: SynastryRelationship) => void;
  setCompatibilityMethod: (method: CompatibilityChartTabId) => void;
  setPreferredPersonalChartTab: (tab: PersonalChartTabId) => void;
  openHomeTileWorkbench: (itemId: string) => void;
  executeDivination: (method: Method, rawPayload: Record<string, unknown>) => Promise<void>;
  quickExecuteHomeTile: (
    itemId: string,
    customQuestion?: string,
    castNumbers?: number[],
  ) => Promise<void>;
  navigateToRoute: (
    route: WorkspaceRouteId,
    params?: {
      featureId?: string;
      method?: Method;
      domain?: TopDomainId;
      resultRef?: WorkspaceResultRef;
    },
  ) => void;
  openResult: (ctx: Parameters<ResultPageController['openWithContext']>[0]) => Promise<void>;
}

function canUsePointTime(person: PersonalCase): boolean {
  if (person.birthTimeKind && person.birthTimeKind !== 'exact') return Boolean(person.birthHour && person.birthMinute);
  return person.timeIndex !== 'unknown';
}

const personalMethodsRequiringPointTime = new Set<Method>([
  'astrolabe', 'qizheng', 'vedic', 'human-design', 'qimen-lifetime', 'minglu',
]);

const utilitiesWorkbenchMethods = new Set<string>([
  'almanac', 'calendar', 'bazhai', 'xuankong', 'residential',
  'name-char', 'character-query', 'chinese-name', 'chinese-naming',
  'zhouyi', 'terms', 'number-energy', 'fortune', 'compatibility', 'birth-range',
]);

export async function applyLocalAgentRecommendationAction(
  deps: AgentActionDeps,
  payload: LocalAgentApplyPayload,
): Promise<void> {
  if (!deps.isCurrent()) return;
  const qText = payload.query.trim();
  deps.pendingChartQuestionRef.current = '';
  if (deps.pendingDivinationQuestionRef) deps.pendingDivinationQuestionRef.current = null;
  const toPersonalCasePatch = (
    profile: LocalAgentApplyPayload['profiles'][number],
    base: Partial<PersonalCase>,
    defaultName: string,
  ): PersonalCase => {
    const nowIso = new Date().toISOString();
    const exact = profile.timeKind === 'exact' && profile.hour !== undefined;
    return {
      ...deps.seededPerson,
      ...base,
      id: base.id || `temp-${Date.now()}`,
      isTemporary: true,
      name: profile.name || defaultName,
      gender: profile.gender ?? base.gender ?? 'male',
      calendar: profile.calendarType,
      dateType: profile.calendarType,
      isLeapMonth: Boolean(profile.isLeapMonth),
      year: String(profile.year),
      month: String(profile.month),
      day: String(profile.day),
      timeIndex: profile.timeIndex,
      birthTimeKind: profile.timeKind,
      birthHour: exact ? String(profile.hour) : '',
      birthMinute: exact ? String(profile.minute ?? 0) : '',
      birthSecond: exact ? String(profile.second ?? 0) : '',
      ...(profile.birthPlace
        ? {
            birthPlace: profile.birthPlace,
            latitude: profile.latitude ?? base.latitude,
            longitude: profile.longitude ?? base.longitude,
            ...(profile.timezone !== undefined ? { timezone: profile.timezone } : {}),
            ...(profile.timeZoneId ? { timeZoneId: profile.timeZoneId } : {}),
            useTrueSolarTime: exact,
          }
        : {}),
      updatedAt: nowIso,
    };
  };

  let firstCase: PersonalCase | null = null;
  let secondCase: PersonalCase | null = null;
  const attachedCase = payload.attachedCaseId ? getPersonalCaseById(payload.attachedCaseId) : null;
  if (payload.profiles.length >= 2) {
    setActiveCaseId(null);
    firstCase = toPersonalCasePatch(payload.profiles[0]!, deps.seededPerson, '命主一');
    saveTemporaryCase(firstCase);
    secondCase = toPersonalCasePatch(
      payload.profiles[1]!,
      deps.partnerSeed ?? deps.seededPerson,
      '命主二',
    );
    deps.setPartnerSeed(secondCase);
  } else if (payload.profiles.length === 1) {
    if (attachedCase && isCompatibilityChartMethod(payload.method)) {
      firstCase = attachedCase;
      secondCase = toPersonalCasePatch(
        payload.profiles[0]!,
        deps.partnerSeed ?? deps.seededPerson,
        '命主二',
      );
      deps.setPartnerSeed(secondCase);
    } else {
      setActiveCaseId(null);
      firstCase = toPersonalCasePatch(payload.profiles[0]!, deps.seededPerson, '命主一');
      saveTemporaryCase(firstCase);
    }
  } else if (attachedCase) {
    firstCase = attachedCase;
  }
  const rel = payload.relationship ?? deps.compatRelationship;
  if (payload.relationship) {
    deps.setCompatRelationship(payload.relationship);
  }

  const method = payload.method;

  if (isCompatibilityChartMethod(method) && (!isPersonalChartMethod(method) || payload.isTwoPerson || (firstCase && secondCase))) {
    const targetCompatMethod = method;
    deps.setCompatibilityMethod(targetCompatMethod);
    const needsExactTime = targetCompatMethod === 'astrolabe-synastry' || targetCompatMethod === 'human-design';
    const canDirectRun =
      Boolean(firstCase && secondCase) &&
      (!needsExactTime ||
        (canUsePointTime(firstCase!) && canUsePointTime(secondCase!)));

    if (canDirectRun && firstCase && secondCase) {
      deps.pendingChartQuestionRef.current = '';
      const { buildCompatibilityChartPayload } = await import('../v2-ui/chart-payloads');
      if (!deps.isCurrent()) return;
      const compatPayload = buildCompatibilityChartPayload(
        firstCase,
        secondCase,
        targetCompatMethod,
        qText,
        { relationship: rel },
      );
      let savedCompat: ReturnType<typeof upsertCompatibilityRecord> | undefined;
      try {
        savedCompat = upsertCompatibilityRecord(firstCase, secondCase, {
          method: targetCompatMethod,
          question: qText,
          inputJson: JSON.stringify(compatPayload),
          relationship: rel,
        });
      } catch {
        // failCaseWrite has already surfaced the storage warning; still open the chart.
      }
      deps.navigateToRoute('result', {
        featureId: 'compatibility',
        method: targetCompatMethod,
        domain: 'personal-chart',
        resultRef: {
          mode: 'compatibility',
          ...(savedCompat?.id ? { recordId: savedCompat.id } : {}),
        },
      });
      await deps.openResult({
        mode: 'compatibility',
        recordUpdatedAt: savedCompat?.updatedAt,
        activeMethod: targetCompatMethod,
        person: firstCase,
        partner: secondCase,
        compatibilityRelationship: rel,
        ...(qText ? { question: qText } : {}),
      });
      return;
    }

    deps.pendingChartQuestionRef.current = qText;
    deps.navigateToRoute('chart-input', {
      featureId: 'compatibility',
      method: targetCompatMethod,
      domain: 'personal-chart',
    });
    return;
  }

  if (isPersonalChartMethod(method)) {
    deps.setPreferredPersonalChartTab(method);
    const needsExactTime = personalMethodsRequiringPointTime.has(method);
    const canDirectRun =
      Boolean(firstCase) && (!needsExactTime || canUsePointTime(firstCase!));

    if (canDirectRun && firstCase) {
      deps.pendingChartQuestionRef.current = '';
      deps.navigateToRoute('result', {
        featureId: method,
        method,
        domain: 'personal-chart',
        resultRef: { mode: 'personal' },
      });
      await deps.openResult({
        mode: 'personal',
        activeMethod: method,
        person: firstCase,
        ...(qText ? { question: qText } : {}),
      });
      return;
    }

    deps.pendingChartQuestionRef.current = qText;
    deps.navigateToRoute('chart-input', {
      featureId: method,
      method,
      domain: 'personal-chart',
    });
    return;
  }

  if (method === 'astrolabe-range' || method === 'qizheng-range') {
    deps.navigateToRoute('chart-input', { featureId: 'range', method, domain: 'personal-chart' });
    return;
  }

  if (method === 'number-energy' && payload.structured.numberEnergy) {
    const val = payload.structured.numberEnergy;
    const purpose = /^1[3-9]\d{9}$/.test(val)
      ? 'phone'
      : /^[京津沪渝冀豫云辽黑湘皖鲁新苏浙赣鄂桂甘晋蒙陕吉闽贵粤青藏川宁琼]/.test(val)
        ? 'plate'
        : 'general';
    deps.pendingChartQuestionRef.current = '';
    await deps.executeDivination('number-energy', {
      value: val,
      purpose,
      question: qText || '请分析这组号码的八星磁场分布与数理吉凶。',
    });
    return;
  }

  if (method === 'chinese-name' && payload.structured.targetName) {
    deps.pendingChartQuestionRef.current = '';
    await deps.executeDivination('chinese-name', {
      fullName: payload.structured.targetName,
      question: qText || `请综合评测姓名「${payload.structured.targetName}」的音形义与数理吉凶。`,
    });
    return;
  }

  const directDivinationMethods = new Set<string>([
    'liuyao',
    'meihua',
    'qimen',
    'liuren',
    'jinkoujue',
    'xiaoliuren',
    'tarot',
    'lenormand',
    'runes',
    'ziwei-cards',
    'yapai',
    'ssgw',
    'sanshan-shengbei',
    'zhuge',
    'taiyi',
    'random-divination',
  ]);
  if (directDivinationMethods.has(method)) {
    deps.pendingChartQuestionRef.current = '';
    await deps.quickExecuteHomeTile(method, qText, payload.structured.castNumbers);
    return;
  }

  if (
    qText
    && deps.pendingDivinationQuestionRef
    && !utilitiesWorkbenchMethods.has(method)
    && !isPersonalChartMethod(method)
    && isDivinationFormMethod(method)
  ) {
    deps.pendingDivinationQuestionRef.current = { method, text: qText };
  }

  deps.openHomeTileWorkbench(method);
}

export async function openVisualResultFromAgentAction(
  deps: Pick<AgentActionDeps, 'isCurrent' | 'navigateToRoute' | 'openResult'>,
  trace: AgentToolTrace,
): Promise<void> {
  const { restoreToolTraceResult } = await import('../web-agent');
  if (!deps.isCurrent()) return;
  const restored = await restoreToolTraceResult(trace).catch((error: unknown) => {
    if (deps.isCurrent()) throw error;
    return null;
  });
  if (!restored || !deps.isCurrent()) return;
  const targetMethod = restored.method;
  const domain: TopDomainId = isPersonalChartMethod(targetMethod)
    ? 'personal-chart'
    : 'divination';
  deps.navigateToRoute('result', {
    featureId: targetMethod,
    method: targetMethod,
    domain,
  });
  await deps.openResult({
    mode: 'divination',
    activeMethod: targetMethod,
    question: trace.question,
    initialPayload: restored.payload,
    initialResult: restored.result,
  });
}
