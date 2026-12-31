import { nowWholeSecondIso } from '../../../core/whole-second-iso';
import { loadGlobalRules } from '../../../web/web-settings';
import { isBuiltinWebAiActive } from '../../../web/web-ai-core';
import { resolveInitialPromptTier, supportsPromptClassicsTier as supportsUiClassicsTier } from '../../../prompt/prompt-tiers';
import { isSynastryRelationship } from '../../../systems/focus-presets';
import { parseQuestionContext } from '../../../systems/question-context';
import { getActiveCaseId, getPersonalCaseById } from '../../../web/workspace/cases-store';
import { inferCompatibilityFlowFromQuestion } from '../../../web/workspace/chart-payloads';
import { normalizeCompatSystems, readSavedCompatSystems, restoreMultiCompatData } from '../../../web/workspace/multi-compat';
import { HECAN_SYSTEM_MAP, normalizeHecanSystems, readSavedHecanSystems, type MultiHecanData } from '../../../web/workspace/multi-hecan-meta';
import { DEFAULT_SUPPLEMENTARY_VALUES, getCaseQuerentBackground, type QuerentBackground } from '../../../web/workspace/supplementary-info';
import { DEFAULT_RESULT_QUESTIONS, type ResultPublicationContext } from './result-contract';
import { createDefaultResultAdvancedOptions } from './result-advanced-options';
import type { ResultState } from './result-state';

export function restoreHecanSnapshot(data: unknown): MultiHecanData | undefined {
  if (!data || typeof data !== 'object') return;
  const value = data as MultiHecanData;
  if (value.kind !== 'multi-hecan' || !Array.isArray(value.selectedSystems) || !value.selectedSystems.length ||
      !value.selectedSystems.every((id) => HECAN_SYSTEM_MAP.has(id)) ||
      !Array.isArray(value.computedSystems) ||
      !value.charts || typeof value.charts !== 'object' ||
      !value.computedSystems.every((id) => value.selectedSystems.includes(id) && Object.hasOwn(value.charts, id)) ||
      !Array.isArray(value.omitted) ||
      !value.omitted.every((entry) => entry && typeof entry.id === 'string' && typeof entry.reason === 'string')) return;
  return value;
}

export function hydrateResultState(state: ResultState, ctx: ResultPublicationContext) {
  state.currentCtx = { ...ctx };
  const initialData = ctx.initialResult?.data as { kind?: unknown; selectedSystems?: unknown } | undefined;
  const storedView = ctx.viewState?.compatibilityView;
  const view = ctx.viewState;
  const isOverviewSnapshot = ctx.mode === 'compatibility' &&
    (initialData?.kind === 'multi-compat' || storedView === 'overview');
  const restoredOverview = isOverviewSnapshot && typeof ctx.initialResult?.prompt?.text === 'string'
    ? restoreMultiCompatData(initialData, ctx.person, ctx.partner) : undefined;
  state.compatViewMode = isOverviewSnapshot ? 'overview' : 'single';
  if (ctx.mode === 'compatibility') {
    const savedSystems = restoredOverview?.selectedSystems ?? view?.selectedCompatSystems ??
      ctx.initialPayload?.selectedSystems ?? (isOverviewSnapshot ? initialData?.selectedSystems : undefined);
    state.selectedCompatSystems = Array.isArray(savedSystems)
      ? normalizeCompatSystems(savedSystems)
      : readSavedCompatSystems();
  }
  const isHecan = state.isPersonalHecanMode();
  const hecan = isHecan ? restoreHecanSnapshot(initialData) : undefined;
  if (isHecan) {
    const savedSystems = hecan?.selectedSystems ?? ctx.initialPayload?.selectedSystems ?? initialData?.selectedSystems;
    state.selectedHecanSystems = Array.isArray(savedSystems) ? normalizeHecanSystems(savedSystems) : readSavedHecanSystems();
  }
  const storedYear = view?.flowYear;
  state.selectedFlowYear = typeof storedYear === 'number' && Number.isInteger(storedYear) && storedYear >= 1900 && storedYear <= 2100
    ? storedYear : !view && ctx.mode === 'compatibility' ? inferCompatibilityFlowFromQuestion(ctx.question ?? '').flowYear : null;
  const preset = view?.syncYearsPreset;
  state.selectedSyncYearsPreset = preset && ['none', 'next3', 'next5', 'around5', 'next10'].includes(preset) ? preset : 'none';
  const reference = view?.referenceTime;
  state.referenceTime = typeof reference === 'string' && reference.trim() && Number.isFinite(Date.parse(reference))
    ? reference : '';
  state.defaultReferenceTime = nowWholeSecondIso();
  state.flowCurrentYear = new Date().getFullYear();
  if (!ctx.restoredFromHistory) {
    state.advancedOptions = createDefaultResultAdvancedOptions();
  }

  const prompt = ctx.initialPayload?.prompt as { includeClassics?: unknown } | undefined;
  const rules = loadGlobalRules().prompt;
  const explicitClassics = typeof prompt?.includeClassics === 'boolean' ? prompt.includeClassics : undefined;
  const savedTimingMode = view?.timingMode;
  state.selectedTimingMode = savedTimingMode === 'auto' || savedTimingMode === 'natal' || savedTimingMode === 'years'
    || savedTimingMode === 'months' || savedTimingMode === 'days'
    ? savedTimingMode : rules.timingMode;
  state.selectedOutputLanguage = view?.outputLanguage
    ?? (typeof ctx.initialResult?.outputLanguage === 'string' ? ctx.initialResult.outputLanguage : undefined)
    ?? (typeof ctx.initialPayload?.outputLanguage === 'string' ? ctx.initialPayload.outputLanguage : undefined)
    ?? rules.outputLanguage;
  state.includeClassics = explicitClassics ?? (view?.promptDensityTier ? view.promptDensityTier === 'deep' : rules.includeClassics);
  const supportsClassics = supportsUiClassicsTier(ctx.activeMethod);
  const savedTier = view?.promptDensityTier;
  state.promptDensityTier = explicitClassics !== undefined
    ? (explicitClassics && supportsClassics ? 'deep' : 'standard')
    : savedTier === 'brief' || savedTier === 'standard' || savedTier === 'deep'
      ? (savedTier === 'deep' && !supportsClassics ? 'standard' : savedTier)
      : resolveInitialPromptTier(rules, supportsClassics, isBuiltinWebAiActive());

  const originalQuestion = ctx.initialPayload?.question;
  const raw = ctx.question?.trim() || (typeof originalQuestion === 'string' ? originalQuestion.trim() : '');
  const relationship = ctx.compatibilityRelationship ?? view?.relationship ?? restoredOverview?.relationship
    ?? (typeof ctx.initialPayload?.relationship === 'string' ? ctx.initialPayload.relationship : undefined)
    ?? parseQuestionContext(raw).synastryRelationship;
  state.compatRelationship = relationship && isSynastryRelationship(relationship) ? relationship : 'general';
  state.supplementary = { ...DEFAULT_SUPPLEMENTARY_VALUES, ...state.hydrateSupplementaryFromQuestion(raw) };

  if (ctx.mode === 'divination' && !state.supplementary.gender && !state.supplementary.birthDate && !state.supplementary.birthYear) {
    // 历史关联只作本地预选，原题明确的资料优先，不拼接不同人的日期与性别。
    let savedBg: QuerentBackground | undefined;
    if (ctx.supplementaryInfo) {
      try {
        const parsed = JSON.parse(ctx.supplementaryInfo) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object') {
          savedBg = {
            gender: parsed.gender === '男' || parsed.gender === '女' ? parsed.gender : '',
            birthDate: typeof parsed.birthDate === 'string' ? parsed.birthDate : '',
            birthYear: typeof parsed.birthYear === 'string' ? parsed.birthYear : '',
            birthCalendar: parsed.birthCalendar === 'lunar' || parsed.birthCalendar === 'leap-lunar' ? parsed.birthCalendar : undefined,
          };
        }
      } catch {
        // Ignore malformed legacy supplementaryInfo strings.
      }
    }
    const caseId = ctx.restoredFromHistory ? ctx.caseId : getActiveCaseId();
    const person = caseId ? getPersonalCaseById(caseId) : null;
    const bg = person ? getCaseQuerentBackground(person) : undefined;
    if (!savedBg && bg) savedBg = bg;
    if (savedBg) {
      if (!savedBg.birthCalendar && bg && bg.birthDate === savedBg.birthDate && bg.birthYear === savedBg.birthYear) {
        savedBg.birthCalendar = bg.birthCalendar;
      }
      Object.assign(state.supplementary, savedBg, { pendingBackground: true });
    }
  }
  const question = state.stripAppendixFromQuestion(raw);
  state.lastAppliedQuestion = state.questionDraft = question && !DEFAULT_RESULT_QUESTIONS.has(question) ? question : '';
  return { restoredOverview, isOverviewSnapshot, hecan };
}
