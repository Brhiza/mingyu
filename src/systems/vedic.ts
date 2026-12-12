import { repromptFallbackOptions } from './shared/declarative';
import { cloneJsonValue } from './shared/clone';
import { timestampToJulianDay } from './astronomy/ephemeris';
import { parseIsoTimestamp } from './shared/fixed-offset-time';
import type { z } from 'zod';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { vedicInput } from '../schemas/index';
import { normalizeVedicReferenceTime } from './vedic/ephemeris-range';
import { evaluateGochara } from './vedic/dosha';
import {
  DAY_PER_DASHA_YEAR,
  dashamshaSignIndex,
  evaluateLagnaFunctionalRoles,
  normalizeGrahaName,
  resolveActiveDashas,
  type GrahaDrishtiEdge,
  type GrahaYuddhaEvent,
  type LagnaFunctionalRoles,
  type VedicPlacement,
  type VimshottariMahaPeriod,
} from './vedic/analysis';
import {
  buildJaiminiProfile,
  calculateArudhaPada,
  rashiDrishtiSigns,
  type ArudhaPadaResult,
  type CharaKarakaEntry,
  type JaiminiProfile,
} from './vedic/jaimini';
import {
  KP_249_TABLE,
  buildKpChartProfile,
  locateKpSubLord,
  type KpChartProfile,
  type KpPointInfo,
} from './vedic/kp';
import { buildShodashvargaCharts } from './vedic/vargas';
import { GOCHARA_VEDHA_TABLES, VEDHA_MUTUAL_EXEMPTIONS, type GocharaGrahaTransit } from './vedic/dosha';
import { readVedicNatal, type VedicSource } from './vedic/natal';
import { formatVedicClassics, renderVedicData } from './vedic/prompt';

export type { VedicYogaItem } from './vedic/yogas';
export type { VedicPanchanga } from './vedic/panchanga';
export {
  DAY_PER_DASHA_YEAR,
  GOCHARA_VEDHA_TABLES,
  KP_249_TABLE,
  VEDHA_MUTUAL_EXEMPTIONS,
  buildJaiminiProfile,
  buildKpChartProfile,
  buildShodashvargaCharts,
  calculateArudhaPada,
  dashamshaSignIndex,
  evaluateLagnaFunctionalRoles,
  formatVedicClassics,
  locateKpSubLord,
  normalizeGrahaName,
  rashiDrishtiSigns,
  type ArudhaPadaResult,
  type CharaKarakaEntry,
  type GocharaGrahaTransit,
  type GrahaDrishtiEdge,
  type GrahaYuddhaEvent,
  type JaiminiProfile,
  type KpChartProfile,
  type KpPointInfo,
  type LagnaFunctionalRoles,
  type VedicPlacement,
  type VedicSource,
  type VimshottariMahaPeriod,
};

export { renderVedicData };

type Input = z.infer<typeof vedicInput>;

export function calculateVedicData(source: VedicSource, currentTime?: string) {
  return calculateVedicChart(source, currentTime);
}

async function calculateVedicChart(source: VedicSource, currentTime: string | undefined) {
  const input = {
    birth: source.birth,
    ...(source.birth2 ? { birth2: source.birth2 } : {}),
    ...(source.referenceTime ? { referenceTime: source.referenceTime } : {}),
    ...(source.options ? { options: source.options } : {}),
    ...(source.prompt ? { prompt: source.prompt } : {}),
  };
  const referenceTime = normalizeVedicReferenceTime(source.referenceTime ?? currentTime ?? Date.now());
  const natal = await readVedicNatal(input);
  const { rawGrahas, natalJdUt, firstYogini, ashtApplicable, ashtMansion, ashtBirth, partner, synastry } = natal;
  const { basis, lagna, ashtakavarga } = natal.data;
  const lagnaSignIndex = lagna.signIndex;
  const targetMs = parseIsoTimestamp(referenceTime);
  const targetJdUt = timestampToJulianDay(targetMs);
  const afterBirth = targetMs >= parseIsoTimestamp(basis.utcDateTime);
  const { vimshottariTimeline, yoginiTimeline, ...dashaFacts } = natal.data.dashas;
  const { activeSnapshot, vimTimeline, yogini } = resolveActiveDashas({
    natalJdUt, targetMs, targetJdUt, afterBirth, firstYogini,
    vimPeriods: natal.vimPeriods, yoginiPeriods: natal.yoginiPeriods, ashtPeriods: natal.ashtPeriods,
    ashtApplicable, ashtMansion, ashtBirth, vimshottariTimeline, yoginiTimeline,
  });

  // Copy cached natal facts before returning them. The transit and active periods
  // were computed for this request and do not share mutable data with the cache.
  const chart = cloneJsonValue({ ...natal.data, dashas: dashaFacts });
  const compatibility: { partner?: NonNullable<typeof partner>; synastry?: NonNullable<typeof synastry> } =
    partner && synastry ? cloneJsonValue({ partner, synastry }) : {};
  return {
    input,
    ...chart,
    dashas: {
      ...chart.dashas,
      vimshottariTimeline: vimTimeline,
      yoginiTimeline: yogini,
      active: activeSnapshot,
    },
    gochara: evaluateGochara(rawGrahas, lagnaSignIndex, ashtakavarga, {
      referenceTime, zodiac: basis.zodiacId, nodeModel: basis.nodeModel,
      dashaLord: activeSnapshot?.vimshottari.mahaKey, antarKey: activeSnapshot?.vimshottari.antarKey,
    }),
    ...compatibility,
  };
}

export type VedicData = Awaited<ReturnType<typeof calculateVedicChart>>;

export function buildVedicPromptMeta(data: VedicData): PromptMeta {
  return {
    uncertainTime: false,
    hasExactCrossBalance: false,
    isPaginated: false,
    hasTiming: Boolean(data.dashas || data.gochara),
  };
}

export async function vedic(input: Input, currentTime?: string) {
  const data = await calculateVedicData(input, currentTime ?? input.currentTime);
  const activeCount = data.yogas.verifiedList.filter((y) => y.present).length;
  const synastry = data.synastry;
  return {
    data,
    summary: {
      title: synastry ? '印度占星双盘' : '印度占星（Jyotish）',
      lines: synastry ? [
        `八部合婚 ${synastry.totalScore}/${synastry.maxScore} 分 · ${synastry.grade}`,
        synastry.manglikSummary,
      ] : [
        `上升 ${data.lagna.signZh} · 月宿 ${data.dashas.birthMoonNakshatra.suyaoZh}(${data.dashas.birthMoonNakshatra.sanskrit})`,
        `命格已命中 ${activeCount} 项古典格局 · ${data.basis.ayanamsaLabel.split('（')[0]}`,
      ],
    },
    prompt: renderVedicData(data, input.question, input.prompt, normalizeGrahaName),
    promptMeta: buildVedicPromptMeta(data),
  };
}

export async function promptForSavedVedic(
  data: unknown,
  source: VedicSource,
  question: string,
  options?: Input['prompt'],
  currentTime?: string,
  savedCurrentTime?: string,
) {
  const validationTime = typeof savedCurrentTime === 'string' && Number.isFinite(parseIsoTimestamp(savedCurrentTime))
    ? savedCurrentTime
    : currentTime;
  const expected = await calculateVedicData(source, validationTime);
  assertSavedSnapshotMatch(data, expected, '印占盘面与保存的出生资料不一致。', 1e-9);
  const promptData = !source.referenceTime && currentTime && parseIsoTimestamp(currentTime) !== parseIsoTimestamp(expected.gochara.referenceTime)
    ? await calculateVedicData(source, currentTime) : expected;
  return { ...renderVedicData(promptData, question, options ?? repromptFallbackOptions(source.prompt), normalizeGrahaName), promptMeta: buildVedicPromptMeta(promptData) };
}
