import type { ExtractedBirthProfile, ExtractedStructuredInputs, PartnerBirthHint } from '../../router-model/birth-extractor';
import type { MethodId } from '../../router-model/index';
import type { SynastryRelationship } from '../../systems/focus-presets';
import { isWebAiConfigured, isWebAiEnabled, type readWebAiConfig } from '../../web/web-ai-core';

export interface LocalAgentApplyPayload {
  method: MethodId;
  query: string;
  rawQuery?: string;
  profiles: ExtractedBirthProfile[];
  isTwoPerson: boolean;
  relationship?: SynastryRelationship;
  partnerHint?: PartnerBirthHint;
  structured: ExtractedStructuredInputs;
  attachedCaseId?: string | null;
  explicitYear?: number;
  fortuneScope?: 'daily' | 'monthly' | 'yearly';
  autoStartAi?: boolean;
}

export async function resolveLocalAgentSubmission(
  content: string,
  attachedCaseId: string | null | undefined,
  aiConfig: ReturnType<typeof readWebAiConfig>,
): Promise<{ ok: true; payload: LocalAgentApplyPayload } | { ok: false; notice: string }> {
  const { runLocalAgentPlan, extractSubstantiveQuestion } = await import('../../router-model/local-agent');
  const plan = await runLocalAgentPlan(content);
  const extracted = plan.analysis.extractedBirth;
  const method = plan.routing.recommendations[0]?.method;
  if (!method) {
    return {
      ok: false,
      notice: plan.routing.noRecommendationReason ?? '未匹配到可用术数。',
    };
  }
  const aiReady = isWebAiEnabled() && isWebAiConfigured(aiConfig);
  const explicitYear = plan.analysis.fortuneScope.explicitYears[0];
  const fortuneScope = /本月|这个月|月运|流月/.test(content)
    ? 'monthly'
    : (/今年|明年|年运|流年/.test(content) || explicitYear !== undefined ? 'yearly' : 'daily');
  return {
    ok: true,
    payload: {
      method,
      query: extractSubstantiveQuestion(plan.query),
      rawQuery: content,
      profiles: extracted.profiles,
      isTwoPerson: extracted.isTwoPerson,
      relationship: extracted.relationship,
      ...(extracted.partnerHint && { partnerHint: extracted.partnerHint }),
      structured: extracted.structured,
      attachedCaseId,
      explicitYear,
      fortuneScope,
      autoStartAi: aiReady,
    },
  };
}
