import { instantChoiceForQuestion, instantTileId } from './instant-choices';
import type * as React from 'react';
import type { Method } from '../method-meta';
import type { SynastryRelationship } from '../systems/focus-presets';
import type { AgentToolTrace } from '../web/web-agent-storage';
import { setActiveCaseId, type PersonalCase } from '../web/workspace/cases-store';
import {
  isCompatibilityChartMethod,
  isDivinationFormMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type DivinationFormMethod,
  type PersonalChartTabId,
} from '../web/workspace/chart-tabs';
import type { LocalAgentApplyPayload } from './components/AgentChatPanel';
import type { ResultPageController } from './components/result/result-state';
import {
  appendDivinationSeekerContext,
  canUsePointTime,
  detectNumberEnergyPurpose,
  personalMethodsRequiringPointTime,
  resolveAgentTargetCases,
} from './workspace-agent-profiles';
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
  pendingChartAutoAiRef?: React.MutableRefObject<boolean>;
  pendingDivinationQuestionRef?: React.MutableRefObject<{ method: DivinationFormMethod; text: string } | null>;
  setPartnerSeed: (partner: Partial<PersonalCase> | undefined) => void;
  setCompatRelationship: (rel: SynastryRelationship) => void;
  setCompatibilityMethod: (method: CompatibilityChartTabId) => void;
  setPreferredPersonalChartTab: (tab: PersonalChartTabId) => void;
  openHomeTileWorkbench: (itemId: string) => void;
  executeDivination: (method: Method, rawPayload: Record<string, unknown>, options?: { autoStartAi?: boolean }) => Promise<void>;
  quickExecuteHomeTile: (
    itemId: string,
    customQuestion?: string,
    castNumbers?: number[],
    options?: { autoStartAi?: boolean },
  ) => Promise<void>;
  onOpenFortuneAutoAi?: (opts: { scope: 'daily' | 'monthly' | 'yearly'; question?: string; autoStartAi?: boolean }) => void;
  navigateToRoute: HomeActionNavigate;
  openResult: (ctx: Parameters<ResultPageController['openWithContext']>[0]) => Promise<void>;
}

export async function applyLocalAgentRecommendationAction(
  deps: AgentActionDeps,
  payload: LocalAgentApplyPayload,
): Promise<void> {
  if (!deps.isCurrent()) return;
  const qText = payload.query.trim();
  deps.pendingChartQuestionRef.current = '';
  if (deps.pendingChartAutoAiRef) deps.pendingChartAutoAiRef.current = false;
  if (deps.pendingDivinationQuestionRef) deps.pendingDivinationQuestionRef.current = null;
  const autoStartAi = Boolean(payload.autoStartAi);
  if (payload.method === 'instant') {
    await deps.quickExecuteHomeTile(instantTileId(instantChoiceForQuestion(qText)), qText, undefined, { autoStartAi });
    return;
  }
  const explicitYear = typeof payload.explicitYear === 'number' && Number.isInteger(payload.explicitYear) &&
    payload.explicitYear >= 1900 && payload.explicitYear <= 2100 ? payload.explicitYear : undefined;

  const { firstCase, secondCase, attachedCase } = resolveAgentTargetCases(
    payload, deps.seededPerson, deps.partnerSeed, deps.setPartnerSeed,
  );
  const rel = payload.relationship ?? deps.compatRelationship;
  if (payload.relationship) deps.setCompatRelationship(payload.relationship);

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
        method,
        domain: 'personal-chart',
        resultRef: { mode: 'compatibility', ...(savedCompat?.id ? { recordId: savedCompat.id } : {}) },
      });
      await deps.openResult({
        mode: 'compatibility',
        recordUpdatedAt: savedCompat?.updatedAt,
        activeMethod: method,
        person: firstCase,
        partner: secondCase,
        compatibilityRelationship: rel,
        ...(qText ? { question: qText } : {}),
        ...(explicitYear !== undefined ? {
          viewState: { compatibilityView: 'single', flowYear: explicitYear, syncYearsPreset: 'none', relationship: rel },
        } : {}),
        ...(autoStartAi && { autoStartAi: true }),
      });
      return;
    }

    deps.pendingChartQuestionRef.current = qText;
    if (deps.pendingChartAutoAiRef) deps.pendingChartAutoAiRef.current = autoStartAi;
    deps.navigateToRoute('chart-input', { featureId: 'compatibility', method, domain: 'personal-chart' });
    return;
  }

  if (isPersonalChartMethod(method)) {
    deps.setPreferredPersonalChartTab(method);
    if (firstCase && (!personalMethodsRequiringPointTime.has(method) || canUsePointTime(firstCase))) {
      deps.navigateToRoute('result', { featureId: method, method, domain: 'personal-chart', resultRef: { mode: 'personal' } });
      await deps.openResult({
        mode: 'personal',
        activeMethod: method,
        person: firstCase,
        ...(qText ? { question: qText } : {}),
        ...(explicitYear !== undefined ? {
          viewState: { compatibilityView: 'single', flowYear: explicitYear, syncYearsPreset: 'none' },
        } : {}),
        ...(autoStartAi && { autoStartAi: true }),
      });
      return;
    }

    deps.pendingChartQuestionRef.current = qText;
    if (deps.pendingChartAutoAiRef) deps.pendingChartAutoAiRef.current = autoStartAi;
    deps.navigateToRoute('chart-input', { featureId: method, method, domain: 'personal-chart' });
    return;
  }

  if (isRangeChartMethod(method)) {
    deps.navigateToRoute('chart-input', { featureId: 'range', method, domain: 'personal-chart' });
    return;
  }

  const divinationQuestion = appendDivinationSeekerContext(qText, firstCase);

  if (method === 'number-energy' && payload.structured.numberEnergy) {
    const val = payload.structured.numberEnergy;
    await deps.executeDivination('number-energy', {
      value: val,
      purpose: detectNumberEnergyPurpose(val),
      question: divinationQuestion || '请分析这组号码的八星磁场分布与数理吉凶。',
    }, { autoStartAi });
    return;
  }

  if (method === 'chinese-name' && payload.structured.targetName) {
    await deps.executeDivination('chinese-name', {
      fullName: payload.structured.targetName,
      question: divinationQuestion || `请综合评测姓名「${payload.structured.targetName}」的音形义与数理吉凶。`,
    }, { autoStartAi });
    return;
  }

  if (canQuickCastHomeTile(method)) {
    await deps.quickExecuteHomeTile(method, divinationQuestion, payload.structured.castNumbers, { autoStartAi });
    return;
  }

  if (method === 'fortune') {
    if (attachedCase && !payload.profiles.length) {
      try { setActiveCaseId(attachedCase.id); } catch {}
    }
    if (deps.onOpenFortuneAutoAi) {
      deps.onOpenFortuneAutoAi({
        scope: payload.fortuneScope ?? 'daily',
        ...(qText ? { question: qText } : {}),
        autoStartAi,
      });
      return;
    }
  }

  if (qText && deps.pendingDivinationQuestionRef && !isUtilityDestination(method) && isDivinationFormMethod(method)) {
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
  const domain: TopDomainId = isPersonalChartMethod(targetMethod) ? 'personal-chart' : 'divination';
  deps.navigateToRoute('result', { featureId: targetMethod, method: targetMethod, domain });
  await deps.openResult({
    mode: 'divination',
    activeMethod: targetMethod,
    question: restored.question,
    initialPayload: restored.payload,
    initialResult: restored.result,
  });
}
