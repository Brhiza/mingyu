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
    currentJieqi?: string | null;
    candidates: Array<{ label: string; status: string; mode: string; usefulElement?: string; favorableOrder?: string[] }>;
  };
  extraPalaces?: {
    mingGong?: { ganZhi: string; tenGod: string; stemElement?: string; branchElement?: string };
    shenGong?: { ganZhi: string; tenGod: string };
    taiYuan?: { ganZhi: string; tenGod: string };
    taiXi?: { ganZhi: string; tenGod: string };
    mingGongCalibers?: {
      method: 'traditional' | 'solar-position' | 'ziwei-sync';
      traditional: { ganZhi: string; tenGod: string; stemElement?: string; branchElement?: string };
      solarPosition: { ganZhi: string; tenGod: string; stemElement?: string; branchElement?: string };
      ziweiSync: { ganZhi: string; tenGod: string; stemElement?: string; branchElement?: string };
      ziweiSyncShenGong: { ganZhi: string; tenGod: string };
    };
  };
  usefulGod: {
    useful: string;
    avoid?: string;
    primaryReason?: string;
    favorableWuxing: string[];
    unfavorableWuxing: string[];
    incrementStatus: string;
    clarityProfile?: UsefulGodClarityProfile;
    storehouseProfile?: StorehouseProfile;
    tradeoffAnalysis?: UsefulGodTradeoffAnalysis;
  };
}

const CALIBER_LABELS = {
  traditional: '古法卯宫',
  'solar-position': '过宫按中气',
  'ziwei-sync': '紫微农历同步',
} as const;

export function summarizeMingGongCalibers(chart: BaziChartForSchoolEval) {
  const cal = chart.extraPalaces?.mingGongCalibers;
  if (!cal) return null;
  const active = cal.method === 'solar-position'
    ? cal.solarPosition
    : cal.method === 'ziwei-sync'
      ? cal.ziweiSync
      : cal.traditional;
  const activeLabel = CALIBER_LABELS[cal.method];
  const favSet = new Set(chart.usefulGod.favorableWuxing);
  const unfavSet = new Set(chart.usefulGod.unfavorableWuxing);
  const stemEl = active.stemElement || (active.ganZhi ? STEM_WUXING[active.ganZhi[0] as keyof typeof STEM_WUXING] : '');
  const branchEl = active.branchElement || (active.ganZhi ? BRANCH_WUXING[active.ganZhi[1] as keyof typeof BRANCH_WUXING] : '');
  const alignsFav = Boolean((stemEl && favSet.has(stemEl)) || (branchEl && favSet.has(branchEl)));
  const hitsUnfav = Boolean((stemEl && unfavSet.has(stemEl)) && (!branchEl || unfavSet.has(branchEl)));
  const extras = [
    chart.extraPalaces?.taiYuan ? `胎元${chart.extraPalaces.taiYuan.ganZhi}(${chart.extraPalaces.taiYuan.tenGod})` : '',
    chart.extraPalaces?.taiXi ? `胎息${chart.extraPalaces.taiXi.ganZhi}(${chart.extraPalaces.taiXi.tenGod})` : '',
  ].filter(Boolean).join('、');
  const allSame = cal.traditional.ganZhi === cal.solarPosition.ganZhi && cal.traditional.ganZhi === cal.ziweiSync.ganZhi;
  const caliberDiff = allSame
    ? `三口径同落${cal.traditional.ganZhi}(${cal.traditional.tenGod})`
    : `古法${cal.traditional.ganZhi}(${cal.traditional.tenGod})／过宫${cal.solarPosition.ganZhi}(${cal.solarPosition.tenGod})／紫微同步命${cal.ziweiSync.ganZhi}(${cal.ziweiSync.tenGod})·身${cal.ziweiSyncShenGong.ganZhi}`;
  const toneNote = alignsFav ? '，与当前喜用五行相呼应' : hitsUnfav ? '，干支偏临忌神宜防暗耗' : '';
  return {
    activeLabel,
    active,
    alignsFav,
    hitsUnfav,
    allSame,
    summary: `当前「${activeLabel}」命宫${active.ganZhi}(${active.tenGod})；${caliberDiff}${extras ? `；${extras}` : ''}${toneNote}`,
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
