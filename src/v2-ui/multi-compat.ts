import { movePromptQuestionToEnd, splitPromptQuestion } from '../prompt-question';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../web-settings';
import { runCalculateInBackground } from '../workers/calc-runner';
import {
  getSynastryRelationshipOption,
  isSynastryRelationship,
  type SynastryRelationship,
} from '../systems/focus-presets';
import type { PersonalCase } from './cases-store';
import { resultInputKey } from './result-cache';
import { NON_CLASSICS_METHODS } from '../method-registry';
import { buildCompatibilityChartPayload } from './chart-payloads';
import { formatCompatPrecisionNote, inspectPersonBirthCompleteness } from './birth-completeness';
import type { CompatibilityChartTabId } from './chart-tabs';
import type { calculateAshtakoota } from '../systems/vedic/ashtakoota';

function cleanSubSystemPrompt(raw: string, question: string): string {
  const { body } = splitPromptQuestion(movePromptQuestionToEnd({ text: raw }, question).text);
  return body
    .replace(/^【(?:局势要点|提示词说明|输出要求|[^】]*任务)】[\s\S]*?(?=\n\n【|(?![\s\S]))/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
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

export const COMPAT_SYSTEM_META: Record<
  CompatibilityChartTabId,
  { id: CompatibilityChartTabId; label: string; shortLabel: string }
> = {
  'bazi-synastry': { id: 'bazi-synastry', label: '八字合盘', shortLabel: '八字' },
  'ziwei-synastry': { id: 'ziwei-synastry', label: '紫微合盘', shortLabel: '紫微' },
  'astrolabe-synastry': { id: 'astrolabe-synastry', label: '西洋星盘合盘', shortLabel: '星盘' },
  vedic: { id: 'vedic', label: '印占合盘', shortLabel: '印占' },
  suyao: { id: 'suyao', label: '宿曜关系', shortLabel: '宿曜' },
  maya: { id: 'maya', label: '玛雅合盘', shortLabel: '玛雅' },
  'human-design': { id: 'human-design', label: '人类图合图', shortLabel: '人类图' },
};

const STORAGE_KEY = 'mingyu.v2.compatSystems';

export function normalizeCompatSystems(ids: readonly string[]): CompatibilityChartTabId[] {
  const valid = new Set(ids);
  const ordered = ALL_COMPAT_SYSTEMS.filter((id) => valid.has(id));
  return ordered.length > 0 ? ordered : [...ALL_COMPAT_SYSTEMS];
}

export function readSavedCompatSystems(): CompatibilityChartTabId[] {
  if (typeof window === 'undefined') return [...ALL_COMPAT_SYSTEMS];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [...ALL_COMPAT_SYSTEMS];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...ALL_COMPAT_SYSTEMS];
    return normalizeCompatSystems(parsed.filter((x): x is string => typeof x === 'string'));
  } catch {
    return [...ALL_COMPAT_SYSTEMS];
  }
}

export function saveCompatSystems(systems: readonly CompatibilityChartTabId[]): CompatibilityChartTabId[] {
  const normalized = normalizeCompatSystems(systems);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
    } catch {}
  }
  return normalized;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function restoreMultiCompatData(value: unknown, person1?: PersonalCase, person2?: PersonalCase): MultiCompatData | undefined {
  if (!isRecord(value) || value.kind !== 'multi-compat' ||
      typeof value.person1Name !== 'string' || typeof value.person2Name !== 'string' ||
      typeof value.relationship !== 'string' || !isSynastryRelationship(value.relationship) ||
      typeof value.relationshipLabel !== 'string' ||
      !Array.isArray(value.selectedSystems) || !value.selectedSystems.length ||
      !Array.isArray(value.cards) || !isRecord(value.computedResults)) return;

  const selected = new Set(value.selectedSystems);
  if (selected.size !== value.selectedSystems.length ||
      value.selectedSystems.some((id) => typeof id !== 'string' || !Object.hasOwn(COMPAT_SYSTEM_META, id))) return;
  const pending = new Set(selected);
  const p1 = person1 && inspectPersonBirthCompleteness(person1);
  const p2 = person2 && inspectPersonBirthCompleteness(person2);
  for (const card of value.cards) {
    if (!isRecord(card) || !pending.delete(card.systemId) || typeof card.label !== 'string' ||
        typeof card.headline !== 'string' || !card.headline.trim() || !Array.isArray(card.highlights) ||
        card.highlights.some((line) => typeof line !== 'string') ||
        (card.precisionNote !== undefined && typeof card.precisionNote !== 'string')) return;
    const id = card.systemId as CompatibilityChartTabId;
    const entry = value.computedResults[id];
    if (!isRecord(entry) || entry.systemId !== id || !isRecord(entry.payload) || !isRecord(entry.result)) return;
    if (p1 && p2 && (card.precisionNote ?? null) !== formatCompatPrecisionNote(p1, p2, id)) return;
  }
  const errors = value.errors === undefined ? [] : value.errors;
  if (!Array.isArray(errors) || errors.some((error) => !isRecord(error) || !pending.delete(error.systemId) ||
      typeof error.label !== 'string' || typeof error.reason !== 'string')) return;
  if (pending.size || Object.keys(value.computedResults).length !== value.cards.length) return;
  return { ...(value as unknown as Omit<MultiCompatData, 'errors'>), errors };
}

function summarizeEntry(
  id: CompatibilityChartTabId,
  entry: CompatComputedEntry,
): CompatOverviewCard {
  const meta = COMPAT_SYSTEM_META[id];
  const data = (entry.result.data ?? {}) as Record<string, unknown>;
  const summaryLines = Array.isArray(entry.result.summary?.lines)
    ? entry.result.summary!.lines.filter((l): l is string => typeof l === 'string' && Boolean(l.trim()))
    : [];

  if (id === 'bazi-synastry') {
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
      systemId: id,
      label: meta.label,
      headline,
      highlights: highlights.length ? highlights : summaryLines.slice(0, 3),
    };
  }

  if (id === 'ziwei-synastry') {
    const comp = data.compatibility as { summary?: string; highlights?: string[] } | undefined;
    return {
      systemId: id,
      label: meta.label,
      headline: comp?.summary ?? summaryLines[0] ?? '紫微双盘宫位飞星互看',
      highlights: (comp?.highlights ?? summaryLines).slice(0, 3),
    };
  }

  if (id === 'astrolabe-synastry') {
    const counts = data.counts as { matchedAspects?: number; overlays?: number } | undefined;
    const hasDavison = Boolean(data.davison);
    const hasMarks = Boolean(data.marks);
    return {
      systemId: id,
      label: meta.label,
      headline: `跨盘相位 ${counts?.matchedAspects ?? 0} 条 · 落宫 ${counts?.overlays ?? 0} 条`,
      highlights: [
        ...summaryLines.slice(0, 2),
        hasDavison || hasMarks ? '含组合盘、时空盘 (Davison) 与双向马盘' : '',
      ].filter(Boolean),
    };
  }

  if (id === 'vedic') {
    const syn = data.synastry as ReturnType<typeof calculateAshtakoota> | undefined;
    if (!syn || !Array.isArray(syn.kootas)) {
      return { systemId: id, label: meta.label, headline: summaryLines[0] ?? '双人八部合婚', highlights: summaryLines.slice(1, 4) };
    }
    const coreKootas = syn.kootas.filter(({ id }) => ['grahaMaitri', 'gana', 'bhakoot', 'nadi'].includes(id));
    return {
      systemId: id,
      label: meta.label,
      headline: `八部合婚 ${syn.totalScore}/${syn.maxScore} 分 · ${syn.grade}`,
      highlights: [
        coreKootas.map(({ label, score, maxScore }) => `${label} ${score}/${maxScore}`).join(' · '),
        syn.manglikSummary,
        syn.warnings?.find((warning) => warning !== syn.manglikSummary) ?? syn.cancellationReasons?.find((reason) => reason !== syn.manglikSummary),
      ].filter((line): line is string => Boolean(line)),
    };
  }

  if (id === 'suyao') {
    const syn = data.synastry as {
      lunarRelation?: { directionSummary?: string; relationType?: string; distance?: string | null };
      siderealRelation?: { relationType?: string; distance?: string | null };
    } | undefined;
    const lr = syn?.lunarRelation;
    const sr = syn?.siderealRelation;
    return {
      systemId: id,
      label: meta.label,
      headline: lr
        ? `农历：${lr.distance ?? ''}${lr.relationType ?? ''}`
        : summaryLines[0] ?? '三九秘法星宿关系',
      highlights: [
        lr?.directionSummary ?? '',
        sr ? `恒星对照：${sr.distance ?? ''}${sr.relationType ?? ''}` : '',
      ].filter(Boolean),
    };
  }

  if (id === 'maya') {
    const comp = data.composite as {
      compositeKin?: number;
      compositeNode?: { fullName?: string };
      relationshipHints?: string[];
    } | undefined;
    return {
      systemId: id,
      label: meta.label,
      headline: comp?.compositeKin
        ? `合盘 Kin ${comp.compositeKin} · ${comp.compositeNode?.fullName ?? ''}`
        : summaryLines[0] ?? '玛雅合盘共时印记',
      highlights: (comp?.relationshipHints ?? summaryLines).slice(0, 3),
    };
  }

  // human-design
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
    systemId: id,
    label: meta.label,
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

  const promptHeader = `【双人综合合盘总览】\n${p1Name} × ${p2Name} ｜ 关系场景：${relOpt.label} ｜ 已参合 ${cards.length} 项术数体系`;

  const promptText = [
    promptHeader,
    `【合盘总览原则】\n1. 请基于已完成的体系逐项交代依据，再给出「${relOpt.label}」场景的相处建议。\n2. 各体系独立推演，严禁编造跨体系百分比或打分公式，并保留各体系的估算说明。`,
    errors.length ? `【计算失败】\n${errors.map((error) => error.label).join('、')}。这些体系缺少盘面依据。` : '',
    ...sections,
    `【任务与提问】\n${question.trim() || `请综合以上多体系合盘依据，分析两人「${relOpt.label}」关系的相处模式、主要契合与磨合重点，并给出务实建议。`}`,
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
      const rawPayload = buildCompatibilityChartPayload(person1, person2, id, question, {
        relationship,
        flowYear: options.flowYear,
        syncYears: options.syncYears,
        referenceTime: options.referenceTime,
      });
      const payload = normalizeCompatibilityPayload(id, rawPayload, Boolean(options.includeClassics), rules);
      const cacheKey = resultInputKey(id, payload, rules.prompt);
      const hit = retry ? undefined : options.cache.get(cacheKey);
      if (hit) return hit;
      const res = (await runCalculateInBackground(id, payload, {
        promptGuidance: rules.prompt,
      })) as CompatComputedEntry['result'];
      const entry: CompatComputedEntry = { systemId: id, payload, result: res };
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

  const assembled = assembleMultiCompatResult({
    person1,
    person2,
    selectedSystems,
    computedMap,
    errors,
    relationship,
    question,
  });

  return { result: assembled, computedMap };
}
