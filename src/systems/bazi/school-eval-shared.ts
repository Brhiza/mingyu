import { shortPillarLabels as pillarLabels } from './pillar-labels';
import { mingGongLabels } from './rule-summary';
import tables from './data/school-algorithms-tables.json';
import {
  KE_BY_MAP,
  KE_MAP,
  SHENG_BY_MAP,
  SHENG_MAP,
} from '../ganzhi-foundation';
import type { BaziExtraPalaces, BaziPillar, PillarName } from './pillars';
import type { summarizePattern } from './pattern';
import type { baziSchoolIds } from './prompt-options';
import type { SchoolStructuredVerdict, SchoolVerdictSignals } from '../school-algorithms/shared';
import type { UsefulGodTradeoffAnalysis } from './useful-god';
import type { StorehouseProfile, UsefulGodClarityProfile } from './useful-god-analysis';

export type BaziSchoolId = (typeof baziSchoolIds)[number];
export type SchoolVerdict = {
  findings: string[];
  structuredVerdict: SchoolStructuredVerdict & { signals: SchoolVerdictSignals };
};

export const positions = Object.keys(pillarLabels) as PillarName[];
export const hostPositions = new Set(tables.hostPositions);
export const bodyTenGods = new Set(tables.bodyTenGods);
export const targetTenGods = new Set(tables.targetTenGods);
export const supportTenGods = new Set(tables.supportTenGods);
export const wealthTenGods = new Set(tables.wealthTenGods);

export interface BaziChartForSchoolEval {
  pillars: Record<PillarName, BaziPillar>;
  monthCommander: { branch: string; stem: string };
  shensha?: { entries: Array<{ name: string; basis: Array<{ pillar: string }> }> };
  natalFacts: {
    relations: Array<{ name: string; positions: PillarName[]; values: string[]; element?: string; subtype?: string }>;
    roots: Array<{ position: PillarName; stem: string; status: string }>;
  };
  strength: {
    status: string;
    element?: string;
    hasRoot?: boolean;
    strongRoot?: boolean;
    transformationFeedback?: { mode: '成化' | '假化'; originalStatus?: string };
    month: { season: string; commanderStem: string; commanderEffect: string };
  };
  ordinaryPattern: { candidate: string; source: string; selectedStem: string };
  patternOverview: ReturnType<typeof summarizePattern>;
  transformation?: {
    status: string;
    dayStem: string;
    partner: string;
    partnerPosition: PillarName;
    adjacent: boolean;
    element: string;
    pattern: string;
  } | null;
  patternEvidence?: {
    decision?: {
      status: string;
      reason: string;
      breakers?: Array<{ label: string; effective: boolean; repairStatus: string }>;
    } | null;
  };
  climate: {
    applicability?: string;
    currentJieqi?: string | null;
    candidates: Array<{ label: string; status: string; mode: string; usefulElement?: string; favorableOrder?: string[]; recommendationStems?: string[] }>;
  };
  extraPalaces?: BaziExtraPalaces;
  usefulGod: {
    useful: string;
    avoid?: string;
    primaryReason?: string;
    favorableWuxing: string[];
    unfavorableWuxing: string[];
    primaryFavorableWuxing?: string;
    primaryUnfavorableWuxing?: string;
    incrementStatus: string;
    clarityProfile?: UsefulGodClarityProfile;
    storehouseProfile?: StorehouseProfile;
    tradeoffAnalysis?: UsefulGodTradeoffAnalysis;
  };
}

export function summarizeMingGongCalibers(chart: BaziChartForSchoolEval) {
  if (!chart.extraPalaces) return null;
  const { mingGongCalibers: cal, mingGong: active, shenGong, taiYuan, taiXi } = chart.extraPalaces;
  const activeLabel = mingGongLabels[cal.method];
  const favSet = new Set(chart.usefulGod.favorableWuxing);
  const unfavSet = new Set(chart.usefulGod.unfavorableWuxing);
  const alignsFav = favSet.has(active.stemElement) || favSet.has(active.branchElement);
  const hitsUnfav = unfavSet.has(active.stemElement) && unfavSet.has(active.branchElement);
  const extras = `胎元${taiYuan.ganZhi}(${taiYuan.tenGod})、胎息${taiXi.ganZhi}(${taiXi.tenGod})`;
  const allSame = cal.traditional.ganZhi === cal.solarPosition.ganZhi && cal.traditional.ganZhi === cal.ziweiSync.ganZhi;
  const caliberDiff = allSame
    ? `三口径命宫同落${cal.traditional.ganZhi}(${cal.traditional.tenGod})，紫微同步身宫${cal.ziweiSyncShenGong.ganZhi}`
    : `古法${cal.traditional.ganZhi}(${cal.traditional.tenGod})／过宫${cal.solarPosition.ganZhi}(${cal.solarPosition.tenGod})／紫微同步命${cal.ziweiSync.ganZhi}(${cal.ziweiSync.tenGod})·身${cal.ziweiSyncShenGong.ganZhi}`;
  const toneNote = alignsFav ? '，与当前喜用五行相呼应' : hitsUnfav ? '，干支偏临忌神宜防暗耗' : '';
  return {
    activeLabel,
    active,
    alignsFav,
    hitsUnfav,
    allSame,
    summary: `当前「${activeLabel}」命宫${active.ganZhi}(${active.tenGod})、身宫${shenGong.ganZhi}；${caliberDiff}；${extras}${toneNote}`,
  };
}

export function getElementGroups(dayElement: string): { support: string[]; drain: string[] } {
  const support = [SHENG_BY_MAP[dayElement as keyof typeof SHENG_BY_MAP], dayElement].filter(Boolean);
  const drain = [
    SHENG_MAP[dayElement as keyof typeof SHENG_MAP],
    KE_MAP[dayElement as keyof typeof KE_MAP],
    KE_BY_MAP[dayElement as keyof typeof KE_BY_MAP],
  ].filter(Boolean);
  return { support, drain };
}

export function collectChartElements(chart: BaziChartForSchoolEval): Set<string> {
  const elems = new Set<string>();
  for (const pos of positions) {
    const p = chart.pillars[pos];
    elems.add(p.stemElement);
    elems.add(p.branchElement);
  }
  return elems;
}

export function collectVisibleAndMainTenGods({ pillars }: BaziChartForSchoolEval) {
  const stems = new Set(positions.filter((pos) => pos !== 'day').map((pos) => pillars[pos].tenGod).filter(Boolean));
  const all = new Set([...stems, ...positions.map((pos) => pillars[pos].hiddenStems[0]?.tenGod)]
    .filter((god): god is string => Boolean(god) && god !== '日主'));
  return { stems, all };
}
