import type * as React from 'react';
import type { Method } from '../method-meta';
import type { SynastryRelationship } from '../systems/focus-presets';
import {
  getPersonalCaseById,
  saveTemporaryCase,
  setActiveCaseId,
  type PersonalCase,
} from '../web/workspace/cases-store';
import {
  isCompatibilityChartMethod,
  isDivinationFormMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type DivinationFormMethod,
  type PersonalChartTabId,
} from '../web/workspace/chart-tabs';
import type { ResultPageController } from './components/result/result-state';
import type { AgentToolTrace } from '../web/web-agent-storage';
import type { LocalAgentApplyPayload } from './components/AgentChatPanel';
import { isRangeChartMethod, type TopDomainId } from './workspace-catalog';
import { saveCompatibilityChart } from './workspace-compatibility-record';
import { canQuickCastHomeTile, type HomeActionNavigate } from './workspace-home-actions';
import { isUtilityDestination } from './workspace-router';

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
  navigateToRoute: HomeActionNavigate;
  openResult: (ctx: Parameters<ResultPageController['openWithContext']>[0]) => Promise<void>;
}

function canUsePointTime(person: PersonalCase): boolean {
  if (person.birthTimeKind && person.birthTimeKind !== 'exact') return Boolean(person.birthHour && person.birthMinute);
  return person.timeIndex !== 'unknown';
}

const personalMethodsRequiringPointTime = new Set<Method>([
  'astrolabe', 'qizheng', 'vedic', 'human-design', 'qimen-lifetime', 'minglu',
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
    defaultName = '',
  ): PersonalCase => {
    const nowIso = new Date().toISOString();
    const exact = profile.timeKind === 'exact' && profile.hour !== undefined;
    const trimmedName = profile.name?.trim();
    return {
      ...deps.seededPerson,
      ...base,
      id: base.id || `temp-${Date.now()}`,
      isTemporary: true,
      name: trimmedName || defaultName,
      generatedName: !trimmedName,
      gender: profile.gender ?? base.gender ?? 'male',
      calendar: profile.calendarType,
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

  const assignTemporarySelf = (profile: LocalAgentApplyPayload['profiles'][number], defaultName = ''): PersonalCase => {
    setActiveCaseId(null);
    const person = toPersonalCasePatch(profile, deps.seededPerson, defaultName);
    saveTemporaryCase(person);
    return person;
  };
  const assignTemporaryPartner = (profile: LocalAgentApplyPayload['profiles'][number]): PersonalCase => {
    const partner = toPersonalCasePatch(profile, deps.partnerSeed ?? deps.seededPerson, '命主二');
    deps.setPartnerSeed(partner);
    return partner;
  };

  let firstCase: PersonalCase | null = null;
  let secondCase: PersonalCase | null = null;
  const attachedCase = payload.attachedCaseId ? getPersonalCaseById(payload.attachedCaseId) : null;
  if (payload.profiles.length >= 2) {
    firstCase = assignTemporarySelf(payload.profiles[0]!, '命主一');
    secondCase = assignTemporaryPartner(payload.profiles[1]!);
  } else if (payload.profiles.length === 1) {
    if (attachedCase && isCompatibilityChartMethod(payload.method)) {
      firstCase = attachedCase;
      secondCase = assignTemporaryPartner(payload.profiles[0]!);
    } else {
      firstCase = assignTemporarySelf(payload.profiles[0]!);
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
    deps.setCompatibilityMethod(method);
    const needsExactTime = method === 'astrolabe-synastry' || method === 'human-design';
    if (firstCase && secondCase && (!needsExactTime || (canUsePointTime(firstCase) && canUsePointTime(secondCase)))) {
      const { buildCompatibilityChartPayload } = await import('../web/workspace/chart-payloads');
      if (!deps.isCurrent()) return;
      const savedCompat = await saveCompatibilityChart(
        buildCompatibilityChartPayload, firstCase, secondCase, method, qText, rel,
      );
      deps.navigateToRoute('result', {
        featureId: 'compatibility',
        method: method,
        domain: 'personal-chart',
        resultRef: {
          mode: 'compatibility',
          ...(savedCompat?.id ? { recordId: savedCompat.id } : {}),
        },
      });
      await deps.openResult({
        mode: 'compatibility',
        recordUpdatedAt: savedCompat?.updatedAt,
        activeMethod: method,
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
      method: method,
      domain: 'personal-chart',
    });
    return;
  }

  if (isPersonalChartMethod(method)) {
    deps.setPreferredPersonalChartTab(method);
    const needsExactTime = personalMethodsRequiringPointTime.has(method);
    if (firstCase && (!needsExactTime || canUsePointTime(firstCase))) {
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

  if (isRangeChartMethod(method)) {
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
    await deps.executeDivination('number-energy', {
      value: val,
      purpose,
      question: qText || '请分析这组号码的八星磁场分布与数理吉凶。',
    });
    return;
  }

  if (method === 'chinese-name' && payload.structured.targetName) {
    await deps.executeDivination('chinese-name', {
      fullName: payload.structured.targetName,
      question: qText || `请综合评测姓名「${payload.structured.targetName}」的音形义与数理吉凶。`,
    });
    return;
  }

  if (canQuickCastHomeTile(method)) {
    await deps.quickExecuteHomeTile(method, qText, payload.structured.castNumbers);
    return;
  }

  if (
    qText
    && deps.pendingDivinationQuestionRef
    && !isUtilityDestination(method)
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
  const { restoreToolTraceResult } = await import('../web/web-agent');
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
