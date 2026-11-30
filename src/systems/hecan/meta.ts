import type { BaziZiweiAlignmentOutcome } from '../bazi-ziwei-alignment';
import type { BaziZiweiCorroborationResult } from '../bazi-ziwei-corroboration';

export type HecanSystemId =
  | 'bazi'
  | 'ziwei'
  | 'qimen-lifetime'
  | 'astrolabe'
  | 'qizheng'
  | 'vedic'
  | 'suyao'
  | 'human-design';

export type HecanSystemFamily = 'ganzhi' | 'astro-tropical' | 'astro-sidereal' | 'bodygraph';

export interface HecanSystemMeta {
  id: HecanSystemId;
  label: string;
  shortLabel: string;
  family: HecanSystemFamily;
  needsKnownTime: boolean;
  supportsFlowYear: boolean;
}

export const HECAN_SYSTEMS: ReadonlyArray<HecanSystemMeta> = [
  {
    id: 'bazi',
    label: '八字',
    shortLabel: '八字',
    family: 'ganzhi',
    needsKnownTime: false,
    supportsFlowYear: true,
  },
  {
    id: 'ziwei',
    label: '紫微斗数',
    shortLabel: '紫微',
    family: 'ganzhi',
    needsKnownTime: false,
    supportsFlowYear: true,
  },
  {
    id: 'astrolabe',
    label: '西洋星盘',
    shortLabel: '星盘',
    family: 'astro-tropical',
    needsKnownTime: true,
    supportsFlowYear: true,
  },
  {
    id: 'qizheng',
    label: '七政四余',
    shortLabel: '七政',
    family: 'astro-tropical',
    needsKnownTime: true,
    supportsFlowYear: true,
  },
  {
    id: 'qimen-lifetime',
    label: '奇门终身局',
    shortLabel: '奇门终身',
    family: 'ganzhi',
    needsKnownTime: true,
    supportsFlowYear: false,
  },
  {
    id: 'vedic',
    label: '印度占星',
    shortLabel: '印占',
    family: 'astro-sidereal',
    needsKnownTime: true,
    supportsFlowYear: true,
  },
  {
    id: 'suyao',
    label: '宿曜占星',
    shortLabel: '宿曜',
    family: 'astro-sidereal',
    needsKnownTime: false,
    supportsFlowYear: false,
  },
  {
    id: 'human-design',
    label: '人类图',
    shortLabel: '人类图',
    family: 'bodygraph',
    needsKnownTime: true,
    supportsFlowYear: false,
  },
];

export const DEFAULT_HECAN_SYSTEMS: readonly HecanSystemId[] = ['bazi', 'ziwei'];
export const ALL_HECAN_SYSTEMS: readonly HecanSystemId[] = HECAN_SYSTEMS.map((item) => item.id);

export const HECAN_SYSTEM_MAP = new Map<HecanSystemId, HecanSystemMeta>(
  HECAN_SYSTEMS.map((item) => [item.id, item]),
);
const HECAN_ORDER = new Map<HecanSystemId, number>(
  HECAN_SYSTEMS.map((item, idx) => [item.id, idx]),
);

export interface HecanComputedEntry {
  systemId: HecanSystemId;
  payload: Record<string, unknown>;
  result: {
    currentTime?: string;
    summary?: unknown;
    prompt?: { text: string };
    data?: unknown;
    promptOptions?: unknown;
  };
}

export interface HecanOmittedEntry {
  id: HecanSystemId;
  label: string;
  reason: string;
}

/** 仅由同一确切出生时刻的八字×紫微结构化 crossSystemBalance 派生的成对互证摘要（不含跨范式投票）。 */
export interface BaziZiweiCrossBalanceSummary {
  resonances: string[];
  divergences: string[];
  formattedText: string;
}

export type HecanPairedRuleId =
  | 'vedic-suyao'
  | 'astro-trinity'
  | 'human-design-astrolabe'
  | 'bazi-qimen';

export interface HecanPairedFactItem {
  topic: string;
  signals: string[];
  condition: string;
  kind: 'corroboration' | 'divergence' | 'complement';
}

export interface HecanPairedCorroboration {
  id: HecanPairedRuleId;
  title: string;
  systems: readonly HecanSystemId[];
  basis: string;
  items: HecanPairedFactItem[];
  boundary: string;
}

export interface HecanCorroborationBundle {
  alignment?: BaziZiweiAlignmentOutcome;
  baziZiwei?: BaziZiweiCorroborationResult;
  baziZiweiError?: string;
  crossResonance?: BaziZiweiCrossBalanceSummary;
  pairedCorroborations: HecanPairedCorroboration[];
  pairedSystems: HecanSystemId[];
  unpairedSystems: HecanSystemId[];
}

export interface HecanPromptPrefs {
  enableContract?: boolean;
  replyStyle?: 'standard' | 'concise' | 'deep';
  topTaskAnchor?: boolean;
  customFramework?: string;
}

export interface HecanPersonMeta {
  gender?: 'male' | 'female' | 'neutral' | string;
  birthSummaryLine?: string;
  birth?: {
    calendar?: 'solar' | 'lunar';
    isLeapMonth?: boolean;
    year: number;
    month: number;
    day: number;
    hour?: number;
    minute?: number;
    timeLabel?: string;
    useTrueSolarTime?: boolean;
    birthPlace?: string;
  };
}

export interface MultiHecanData {
  kind: 'multi-hecan';
  selectedSystems: HecanSystemId[];
  computedSystems: HecanSystemId[];
  anchors: Partial<Record<HecanSystemId, string>>;
  omitted: HecanOmittedEntry[];
  alignment?: BaziZiweiAlignmentOutcome;
  corroboration?: BaziZiweiCorroborationResult;
  baziZiweiError?: string;
  crossResonance?: BaziZiweiCrossBalanceSummary;
  pairedCorroborations?: HecanPairedCorroboration[];
  pairedSystems?: HecanSystemId[];
  unpairedSystems?: HecanSystemId[];
  flowYear: number | null;
  charts: Partial<Record<HecanSystemId, unknown>>;
}

export interface MultiHecanResult {
  currentTime: string;
  summary: {
    title: string;
    tags: string[];
    lines: string[];
  };
  data: MultiHecanData;
  prompt: { text: string };
}

export function normalizeHecanSystems(ids: readonly string[]): HecanSystemId[] {
  const valid = new Set<HecanSystemId>();
  for (const raw of ids) {
    if (HECAN_SYSTEM_MAP.has(raw as HecanSystemId)) {
      valid.add(raw as HecanSystemId);
    }
  }
  if (valid.size === 0) return [...DEFAULT_HECAN_SYSTEMS];
  return [...valid].sort((a, b) => (HECAN_ORDER.get(a) ?? 0) - (HECAN_ORDER.get(b) ?? 0));
}

export function toggleHecanSystem(
  current: readonly HecanSystemId[],
  id: HecanSystemId,
): HecanSystemId[] {
  const normalized = normalizeHecanSystems(current);
  if (normalized.includes(id)) {
    if (normalized.length <= 1) return normalized;
    return normalized.filter((item) => item !== id);
  }
  return normalizeHecanSystems([...normalized, id]);
}
