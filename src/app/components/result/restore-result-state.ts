import { loadGlobalRules } from '../../../web/web-settings';
import { isBuiltinWebAiActive } from '../../../web/web-ai';
import { resolveInitialPromptTier } from '../../../prompt/prompt-tiers';
import { isSynastryRelationship } from '../../../systems/focus-presets';
import { parseQuestionContext } from '../../../systems/question-context';
import { getActiveCaseId, getPersonalCaseById } from '../../../web/workspace/cases-store';
import { inferCompatibilityFlowFromQuestion } from '../../../web/workspace/chart-payloads';
import { normalizeCompatSystems, readSavedCompatSystems, restoreMultiCompatData } from '../../../web/workspace/multi-compat';
import { HECAN_SYSTEM_MAP, normalizeHecanSystems, readSavedHecanSystems, type MultiHecanData } from '../../../web/workspace/multi-hecan-meta';
import { DEFAULT_SUPPLEMENTARY_VALUES } from '../../../web/workspace/supplementary-info';
import { DEFAULT_RESULT_QUESTIONS, supportsUiClassicsTier, type ResultState } from './result-state';
import type { ResultPublicationContext } from './result-contract';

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
  state.referenceTime = typeof reference === 'string' && Number.isFinite(Date.parse(reference))
    ? reference : new Date(Math.floor(Date.now() / 1000) * 1000).toISOString();

  const prompt = ctx.initialPayload?.prompt as { includeClassics?: unknown } | undefined;
  const rules = loadGlobalRules().prompt;
  const explicitClassics = typeof prompt?.includeClassics === 'boolean' ? prompt.includeClassics : undefined;
  state.selectedTimingMode = rules.timingMode;
  state.includeClassics = explicitClassics ?? rules.includeClassics;
  const supportsClassics = supportsUiClassicsTier(ctx.activeMethod);
  state.promptDensityTier = explicitClassics === undefined
    ? resolveInitialPromptTier(rules, supportsClassics, isBuiltinWebAiActive())
    : explicitClassics && supportsClassics ? 'deep' : 'standard';

  const originalQuestion = ctx.initialPayload?.question;
  const raw = ctx.question?.trim() || (typeof originalQuestion === 'string' ? originalQuestion.trim() : '');
  const relationship = ctx.compatibilityRelationship ?? view?.relationship ?? restoredOverview?.relationship
    ?? (typeof ctx.initialPayload?.relationship === 'string' ? ctx.initialPayload.relationship : undefined)
    ?? parseQuestionContext(raw).synastryRelationship;
  state.compatRelationship = relationship && isSynastryRelationship(relationship) ? relationship : 'general';
  state.supplementary = { ...DEFAULT_SUPPLEMENTARY_VALUES, ...state.hydrateSupplementaryFromQuestion(raw) };

  if (ctx.mode === 'divination') {
    const caseId = getActiveCaseId();
    const person = caseId ? getPersonalCaseById(caseId) : null;
    if (person) {
      state.supplementary.gender ||= person.gender === 'male' ? '男' : person.gender === 'female' ? '女' : '';
      const year = Number.parseInt(person.year, 10);
      if (!state.supplementary.birthYear && year >= 1800 && year <= 2200) state.supplementary.birthYear = String(year);
    }
  }
  const question = state.stripAppendixFromQuestion(raw);
  state.lastAppliedQuestion = state.questionDraft = question && !DEFAULT_RESULT_QUESTIONS.has(question) ? question : '';
  return { restoredOverview, isOverviewSnapshot, hecan };
}
