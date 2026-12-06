import { shortPillarLabels as pillarLabels } from './pillar-labels';
import tables from './data/school-algorithms-tables.json';
import {
  BRANCH_WUXING,
  KE_BY_MAP,
  KE_MAP,
  SHENG_BY_MAP,
  SHENG_MAP,
  STEM_WUXING,
} from '../ganzhi-foundation';
import type { PillarName } from './pillars';
import type { BaziPatternMode } from './pattern';
import type { baziSchoolIds } from './prompt-options';
import type { SchoolStructuredVerdict, SchoolVerdictSignals } from '../school-algorithms/shared';
import type { UsefulGodTradeoffAnalysis } from './useful-god';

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
  pillars: Record<
    PillarName,
    {
      ganZhi: string;
      gan: string;
      zhi: string;
      stemElement?: string;
      branchElement?: string;
      tenGod: string;
      hiddenStems: Array<{ stem: string; tenGod: string }>;
      voidBranches: string[];
    }
  >;
  monthCommander: { branch: string; stem: string };
  natalFacts: {
    relations: Array<{ name: string; positions: PillarName[]; values: string[]; element?: string; subtype?: string }>;
    roots: Array<{ position: PillarName; stem: string; status: string }>;
  };
  strength: {
    status: string;
    element?: string;
    hasRoot?: boolean;
    strongRoot?: boolean;
    month: { season: string; commanderStem: string; commanderEffect: string };
  };
  ordinaryPattern: { candidate: string; source: string; selectedStem: string };
  patternOverview: { pattern: string; source: string; mode?: BaziPatternMode };
  patternEvidence?: {
    decision?: {
      status: string;
      reason: string;
      breakers?: Array<{ label: string; effective: boolean; repairStatus: string }>;
    } | null;
  };
  climate: {
    currentJieqi?: string | null;
    candidates: Array<{ label: string; status: string; mode: string; usefulElement?: string; favorableOrder?: string[] }>;
  };
  usefulGod: {
    useful: string;
    avoid?: string;
    primaryReason?: string;
    favorableWuxing: string[];
    unfavorableWuxing: string[];
    incrementStatus: string;
    tradeoffAnalysis?: UsefulGodTradeoffAnalysis;
  };
}

export function getDayMasterElement(chart: BaziChartForSchoolEval): string {
  return chart.strength.element || chart.pillars.day.stemElement || STEM_WUXING[chart.pillars.day.gan as keyof typeof STEM_WUXING] || '木';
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
    const sElem = p.stemElement || STEM_WUXING[p.gan as keyof typeof STEM_WUXING];
    const bElem = p.branchElement || BRANCH_WUXING[p.zhi as keyof typeof BRANCH_WUXING];
    if (sElem) elems.add(sElem);
    if (bElem) elems.add(bElem);
  }
  return elems;
}

export function collectVisibleAndMainTenGods({ pillars }: BaziChartForSchoolEval) {
  const stems = new Set(positions.filter((pos) => pos !== 'day').map((pos) => pillars[pos].tenGod).filter(Boolean));
  const all = new Set([...stems, ...positions.map((pos) => pillars[pos].hiddenStems[0]?.tenGod)]
    .filter((god): god is string => Boolean(god) && god !== '日主'));
  return { stems, all };
}
