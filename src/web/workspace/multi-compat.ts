import { asRecord } from '../../lib/record-coerce';
import { COMPAT_SYSTEMS_STORAGE_KEY } from './system-preference-keys';
import { readSystemPreference, writeSystemPreference } from './system-preferences';
import { renderPromptBlocks } from '../../prompt/prompt-blocks';
import { parsePromptDocument, removeSections } from '../../prompt/prompt-document';
import { distillPromptForUser } from '../../prompt/prompt-profile';
import { movePromptQuestionToEnd } from '../../prompt/prompt-question';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../web-settings';
import { runCalculateInBackground } from '../../workers/calc-runner';
import {
  getSynastryRelationshipOption,
  isSynastryRelationship,
  type SynastryRelationship,
} from '../../systems/focus-presets';
import type { PersonalCase } from './cases-store';
import { resultInputKey } from './result-cache';
import { METHOD_META } from '../../method-meta';
import { NON_CLASSICS_METHODS } from '../../method-registry';
import { buildCompatibilityChartPayload } from './chart-payloads';
import { formatCompatPrecisionNote, inspectPersonBirthCompleteness } from './birth-completeness';
import type { CompatibilityChartTabId } from './chart-tabs';
import type { calculateAshtakoota } from '../../systems/vedic/ashtakoota';

function cleanSubSystemPrompt(raw: string, question: string): string {
  const moved = movePromptQuestionToEnd({ text: raw }, question).text;
  const distilled = distillPromptForUser(moved, { mode: 'agent', includeClassics: false });
  const doc = removeSections(parsePromptDocument(distilled), /^【(?:局势要点|提示词说明|输出要求|解读与交付契约|[^】]*任务)】$/);
  return renderPromptBlocks(doc.sections);
}

export const ALL_COMPAT_SYSTEMS: readonly CompatibilityChartTabId[] = [
  'bazi-synastry',
  'ziwei-synastry',
  'astrolabe-synastry',
  'vedic',
  'suyao',
  'maya',
  'human-design',
];
export const DEFAULT_COMPAT_SYSTEMS: readonly CompatibilityChartTabId[] = [
  'bazi-synastry',
  'ziwei-synastry',
];
export const COMPAT_SYSTEM_META = Object.fromEntries(ALL_COMPAT_SYSTEMS.map((id) => {
  const meta = METHOD_META[id];
  const compat = meta.compatibility as { label?: string };
  return [id, { id, label: compat.label ?? meta.label, shortLabel: meta.shortLabel }];
})) as Record<CompatibilityChartTabId, { id: CompatibilityChartTabId; label: string; shortLabel: string }>;

export function normalizeCompatSystems(ids: readonly string[]): CompatibilityChartTabId[] {
  const valid = new Set(ids);
  const ordered = ALL_COMPAT_SYSTEMS.filter((id) => valid.has(id));
  return ordered.length > 0 ? ordered : [...DEFAULT_COMPAT_SYSTEMS];
}

export function readSavedCompatSystems(): CompatibilityChartTabId[] {
  return readSystemPreference(COMPAT_SYSTEMS_STORAGE_KEY, DEFAULT_COMPAT_SYSTEMS, normalizeCompatSystems);
}

export function saveCompatSystems(systems: readonly CompatibilityChartTabId[]): CompatibilityChartTabId[] {
  return writeSystemPreference(COMPAT_SYSTEMS_STORAGE_KEY, normalizeCompatSystems(systems), '合盘系统偏好未保存，请检查浏览器存储。');
}

export interface CompatComputedEntry {
  systemId: CompatibilityChartTabId;
  payload: Record<string, unknown>;
  result: {
    currentTime?: string;
    summary?: { title?: string; lines?: string[] };
    prompt?: { text: string };
    data?: unknown;
  };
}

export interface CompatOverviewCard {
  systemId: CompatibilityChartTabId;
  label: string;
  headline: string;
  highlights: string[];
  precisionNote?: string;
}

export interface CompatOverviewError {
  systemId: CompatibilityChartTabId;
  label: string;
  reason: string;
}

export interface MultiCompatData {
  kind: 'multi-compat';
  person1Name: string;
  person2Name: string;
  relationship: SynastryRelationship;
  relationshipLabel: string;
  selectedSystems: CompatibilityChartTabId[];
  cards: CompatOverviewCard[];
  errors: CompatOverviewError[];
  computedResults: Partial<Record<CompatibilityChartTabId, CompatComputedEntry>>;
}

export function restoreMultiCompatData(raw: unknown, person1?: PersonalCase, person2?: PersonalCase): MultiCompatData | undefined {
  const value = asRecord(raw);
  if (!value || value.kind !== 'multi-compat' ||
      typeof value.person1Name !== 'string' || typeof value.person2Name !== 'string' ||
      typeof value.relationship !== 'string' || !isSynastryRelationship(value.relationship) ||
      typeof value.relationshipLabel !== 'string' ||
      !Array.isArray(value.selectedSystems) || !value.selectedSystems.length ||
      !Array.isArray(value.cards) || !asRecord(value.computedResults)) return;

  const pending = new Set(value.selectedSystems);
  if (pending.size !== value.selectedSystems.length ||
      value.selectedSystems.some((id) => typeof id !== 'string' || !Object.hasOwn(COMPAT_SYSTEM_META, id))) return;
  const p1 = person1 && inspectPersonBirthCompleteness(person1);
  const p2 = person2 && inspectPersonBirthCompleteness(person2);
  const computed = value.computedResults as Record<string, unknown>;
  for (const item of value.cards) {
    const card = asRecord(item);
    if (!card || !pending.delete(card.systemId) || typeof card.label !== 'string' ||
        typeof card.headline !== 'string' || !card.headline.trim() || !Array.isArray(card.highlights) ||
        card.highlights.some((line) => typeof line !== 'string') ||
        (card.precisionNote !== undefined && typeof card.precisionNote !== 'string')) return;
    const id = card.systemId as CompatibilityChartTabId;
    const entry = asRecord(computed[id]);
    if (entry?.systemId !== id || !asRecord(entry.payload) || !asRecord(entry.result)) return;
    if (p1 && p2 && (card.precisionNote ?? null) !== formatCompatPrecisionNote(p1, p2, id)) return;
  }
  const errors = value.errors === undefined ? [] : value.errors;
  if (!Array.isArray(errors) || errors.some((item) => {
    const error = asRecord(item);
    return !error || !pending.delete(error.systemId) || typeof error.label !== 'string' || typeof error.reason !== 'string';
  })) return;
  if (pending.size || Object.keys(computed).length !== value.cards.length) return;
  return { ...(value as unknown as Omit<MultiCompatData, 'errors'>), errors };
}

type CompatSummary = Pick<CompatOverviewCard, 'headline' | 'highlights'>;
type CompatSummarizer = (data: Record<string, unknown>, summaryLines: readonly string[]) => CompatSummary;

const COMPAT_SUMMARIZERS: Record<CompatibilityChartTabId, CompatSummarizer> = {
  'bazi-synastry': (data, summaryLines) => {
    const comp = data.compatibility as {
      dayMasterRelation?: { summary?: string; type?: string };
      comparisons?: Array<{ conclusion?: string }>;
      synastryBalance?: { label?: string };
    } | undefined;
    const headline =
      comp?.synastryBalance?.label ??
      comp?.dayMasterRelation?.type ??
      summaryLines[0] ??
      '四柱跨盘格局对照';
    const highlights = [
      comp?.dayMasterRelation?.summary,
      ...(comp?.comparisons ?? []).slice(0, 2).map((c) => c.conclusion),
    ].filter((x): x is string => Boolean(x));
    return {
      headline,
      highlights: highlights.length ? highlights : summaryLines.slice(0, 3),
    };
  },
  'ziwei-synastry': (data, summaryLines) => {
    const comp = data.compatibility as { summary?: string; highlights?: string[] } | undefined;
    return {
      headline: comp?.summary ?? summaryLines[0] ?? '紫微双盘宫位飞星互看',
      highlights: (comp?.highlights ?? summaryLines).slice(0, 3),
    };
  },
  'astrolabe-synastry': (data, summaryLines) => {
    const counts = data.counts as { matchedAspects?: number; overlays?: number } | undefined;
    const hasDavison = Boolean(data.davison);
    const hasMarks = Boolean(data.marks);
    return {
      headline: `跨盘相位 ${counts?.matchedAspects ?? 0} 条 · 落宫 ${counts?.overlays ?? 0} 条`,
      highlights: [
        ...summaryLines.slice(0, 2),
        hasDavison || hasMarks ? '含组合盘、时空盘 (Davison) 与双向马盘' : '',
      ].filter(Boolean),
    };
  },
  'vedic': (data, summaryLines) => {
    const syn = data.synastry as ReturnType<typeof calculateAshtakoota> | undefined;
    if (!syn || !Array.isArray(syn.kootas)) {
      return { headline: summaryLines[0] ?? '双人八部合婚', highlights: summaryLines.slice(1, 4) };
    }
    const coreKootas = syn.kootas.filter(({ id }) => ['grahaMaitri', 'gana', 'bhakoot', 'nadi'].includes(id));
    return {
      headline: `八部合婚 ${syn.totalScore}/${syn.maxScore} 分 · ${syn.grade}`,
      highlights: [
        coreKootas.map(({ label, score, maxScore }) => `${label} ${score}/${maxScore}`).join(' · '),
        syn.manglikSummary,
        syn.warnings?.find((warning) => warning !== syn.manglikSummary) ?? syn.cancellationReasons?.find((reason) => reason !== syn.manglikSummary),
      ].filter((line): line is string => Boolean(line)),
    };
  },
  'suyao': (data, summaryLines) => {
    const syn = data.synastry as {
      lunarRelation?: { directionSummary?: string; relationType?: string; distance?: string | null };
      siderealRelation?: { relationType?: string; distance?: string | null };
    } | undefined;
    const lr = syn?.lunarRelation;
    const sr = syn?.siderealRelation;
    return {
      headline: lr
        ? `农历：${lr.distance ?? ''}${lr.relationType ?? ''}`
        : summaryLines[0] ?? '三九秘法星宿关系',
      highlights: [
        lr?.directionSummary ?? '',
        sr ? `恒星对照：${sr.distance ?? ''}${sr.relationType ?? ''}` : '',
      ].filter(Boolean),
    };
  },
  'maya': (data, summaryLines) => {
    const comp = data.composite as {
      compositeKin?: number;
      compositeNode?: { fullName?: string };
      relationshipHints?: string[];
    } | undefined;
    return {
      headline: comp?.compositeKin
        ? `合盘 Kin ${comp.compositeKin} · ${comp.compositeNode?.fullName ?? ''}`
        : summaryLines[0] ?? '玛雅合盘共时印记',
      highlights: (comp?.relationshipHints ?? summaryLines).slice(0, 3),
    };
  },
  'human-design': (data, summaryLines) => {
    const comp = data.composite as {
      centerRatioLabelZh?: string;
      channels?: {
        electromagnetic?: Array<{ id?: string; nameZh?: string }>;
        companionship?: unknown[];
        dominance?: unknown[];
        compromise?: unknown[];
      };
    } | undefined;
    return {
      headline: comp?.centerRatioLabelZh ?? summaryLines[0] ?? '人类图双人合图',
      highlights: [
        comp?.channels
          ? `电磁 ${comp.channels.electromagnetic?.length ?? 0} · 伴侣 ${comp.channels.companionship?.length ?? 0} · 主导 ${comp.channels.dominance?.length ?? 0} · 妥协 ${comp.channels.compromise?.length ?? 0}`
          : '',
        ...(comp?.channels?.electromagnetic ?? [])
          .slice(0, 2)
          .map((c) => `电磁通道 ${c.id ?? ''} ${c.nameZh ?? ''}`),
      ].filter(Boolean),
    };
  },
};

function summarizeEntry(id: CompatibilityChartTabId, entry: CompatComputedEntry): CompatOverviewCard {
  const data = (entry.result.data ?? {}) as Record<string, unknown>;
  const lines = entry.result.summary?.lines;
  const summaryLines = Array.isArray(lines)
    ? lines.filter((line): line is string => typeof line === 'string' && Boolean(line.trim())) : [];
  return { systemId: id, label: COMPAT_SYSTEM_META[id].label, ...COMPAT_SUMMARIZERS[id](data, summaryLines) };
}

export function assembleMultiCompatResult(params: {
  person1: PersonalCase;
  person2: PersonalCase;
  selectedSystems: CompatibilityChartTabId[];
  computedMap: Partial<Record<CompatibilityChartTabId, CompatComputedEntry>>;
  relationship: SynastryRelationship;
  question: string;
  errors?: CompatOverviewError[];
}) {
  const { person1, person2, selectedSystems, computedMap, relationship, question, errors = [] } = params;
  const p1Name = person1.name?.trim() || '命主一';
  const p2Name = person2.name?.trim() || '命主二';
  const relOpt = getSynastryRelationshipOption(relationship);
  const cards: CompatOverviewCard[] = [];
  const sections: string[] = [];
  const p1 = inspectPersonBirthCompleteness(person1);
  const p2 = inspectPersonBirthCompleteness(person2);

  for (const id of selectedSystems) {
    const entry = computedMap[id];
    if (!entry) continue;
    const precisionNote = formatCompatPrecisionNote(p1, p2, id);
    cards.push({ ...summarizeEntry(id, entry), ...(precisionNote ? { precisionNote } : {}) });
    const rawText = entry.result.prompt?.text ?? '';
    const cleaned = cleanSubSystemPrompt(rawText, typeof entry.payload.question === 'string' ? entry.payload.question : '');
    if (cleaned || precisionNote) {
      sections.push([`## 【${COMPAT_SYSTEM_META[id].label}】`, precisionNote, cleaned].filter(Boolean).join('\n'));
    }
  }

  const promptHeader = `【双人综合合盘总览】\n${p1Name} × ${p2Name} ｜ 关系场景：${relOpt.label} ｜ 已参合 ${cards.length} 项体系`;

  const promptText = [
    promptHeader,
    `【合盘总览原则】\n按已选体系逐项交代依据，再围绕「${relOpt.label}」给出相处建议；各体系独立推演，严禁编造跨体系百分比或打分公式。`,
    errors.length ? `【计算失败】\n${errors.map((error) => error.label).join('、')}。` : '',
    ...sections,
    `【任务与提问】\n${question.trim() || `请综合以上体系依据，分析两人「${relOpt.label}」关系的契合点、磨合重点与务实建议。`}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  const data: MultiCompatData = {
    kind: 'multi-compat',
    person1Name: p1Name,
    person2Name: p2Name,
    relationship,
    relationshipLabel: relOpt.label,
    selectedSystems: [...selectedSystems],
    cards,
    errors,
    computedResults: computedMap,
  };

  return {
    data,
    summary: {
      title: `综合合盘（${p1Name} × ${p2Name}）`,
      lines: cards.map((c) => `${c.label}：${c.headline}`),
    },
    prompt: { text: cards.length ? promptText : '' },
  };
}

export function normalizeCompatibilityPayload(
  method: CompatibilityChartTabId,
  rawPayload: Record<string, unknown>,
  includeClassics: boolean,
  rules = loadGlobalRules(),
): Record<string, unknown> {
  const supportsClassics = !NON_CLASSICS_METHODS.has(method);
  const payload = applyGlobalRulesToPayload(method, rawPayload, supportsClassics, rules) as Record<string, unknown>;
  return supportsClassics ? {
    ...payload,
    prompt: {
      ...(typeof payload.prompt === 'object' && payload.prompt ? payload.prompt : {}),
      includeClassics,
    },
  } : payload;
}

export async function runMultiCompat(params: {
  person1: PersonalCase;
  person2: PersonalCase;
  selectedSystems: CompatibilityChartTabId[];
  relationship: SynastryRelationship;
  question: string;
  options: {
    flowYear?: number | null;
    syncYears?: { startYear: number; endYear: number } | null;
    includeClassics?: boolean;
    cache: Map<string, CompatComputedEntry>;
    referenceTime?: string;
    retry?: { systemId: CompatibilityChartTabId; previous: MultiCompatData };
  };
}) {
  const { person1, person2, selectedSystems, relationship, question, options } = params;
  const rules = loadGlobalRules();
  const { retry } = options;
  const computedMap = { ...retry?.previous.computedResults };
  const errors = (retry?.previous.errors ?? []).filter(({ systemId }) => systemId !== retry?.systemId);
  const pending = retry ? [retry.systemId] : selectedSystems;

  const settled = await Promise.allSettled(
    pending.map(async (id) => {
      const rawPayload = buildCompatibilityChartPayload(person1, person2, id, question, { ...options, relationship });
      const payload = normalizeCompatibilityPayload(id, rawPayload, Boolean(options.includeClassics), rules);
      const cacheKey = resultInputKey(id, payload, rules.prompt);
      const hit = retry ? undefined : options.cache.get(cacheKey);
      if (hit) return hit;
      const result = await runCalculateInBackground<CompatComputedEntry['result']>(id, payload, { promptGuidance: rules.prompt });
      const entry = { systemId: id, payload, result };
      options.cache.set(cacheKey, entry);
      return entry;
    }),
  );

  settled.forEach((item, index) => {
    const systemId = pending[index]!;
    if (item.status === 'fulfilled') {
      computedMap[systemId] = item.value;
    } else {
      const message = item.reason instanceof Error ? item.reason.message.trim() : '';
      const line = message.split('\n', 1)[0] ?? '';
      const reason = line.length > 1 ? (line.length > 64 ? `${line.slice(0, 63)}…` : line) : '排盘失败';
      errors.push({ systemId, label: COMPAT_SYSTEM_META[systemId].label, reason });
    }
  });

  return { result: assembleMultiCompatResult({ ...params, computedMap, errors }), computedMap };
}
