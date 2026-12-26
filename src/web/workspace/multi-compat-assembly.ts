import { renderPromptBlocks } from '../../prompt/prompt-blocks';
import { parsePromptDocument, removeSections } from '../../prompt/prompt-document';
import { distillPromptForUser } from '../../prompt/prompt-profile';
import { joinPromptQuestion, movePromptQuestionToEnd, promptInlineValue, quoteBodyQuestionHeadings } from '../../prompt/prompt-question';
import { getSynastryRelationshipOption, type SynastryRelationship } from '../../systems/focus-presets';
import type { PersonalCase } from './cases-store';
import { formatCompatPrecisionNote, inspectPersonBirthCompleteness } from './birth-completeness';
import type { CompatibilityChartTabId } from './chart-tabs';
import { applyOutputLanguageToPrompt } from '../../core/output-language';
import type { calculateAshtakoota } from '../../systems/vedic/ashtakoota';
import { COMPAT_SYSTEM_META } from './multi-compat-selection';
import type { CompatComputedEntry, CompatOverviewCard, CompatOverviewError, MultiCompatData } from './multi-compat-repository';

function cleanSubSystemPrompt(raw: string, question: string): string {
  const moved = movePromptQuestionToEnd({ text: raw }, question).text;
  const distilled = distillPromptForUser(moved, { mode: 'agent', includeClassics: false });
  const doc = removeSections(parsePromptDocument(distilled), /^【(?:局势要点|提示词说明|输出要求|解读与交付契约|[^】]*任务)】$/);
  return renderPromptBlocks(doc.sections);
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
    const comparisons = Array.isArray(comp?.comparisons) ? comp.comparisons : [];
    const highlights = [
      comp?.dayMasterRelation?.summary,
      ...comparisons.slice(0, 2).map((c) => c?.conclusion),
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
      headline: summaryLines[0] ?? `八部合婚 ${syn.totalScore}/${syn.maxScore} 分 · ${syn.grade}`,
      highlights: [
        coreKootas.map(({ label, score, maxScore }) => `${label} ${score}/${maxScore}`).join(' · '),
        summaryLines[1] ?? syn.manglikSummary,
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
      candidates?: Array<{ kin: number; fullName: string; person1: { kin: number }; person2: { kin: number } }>;
    } | undefined;
    const candidates = Array.isArray(comp?.candidates)
      ? comp.candidates.filter((pair) => pair && typeof pair.kin === 'number' && typeof pair.person1?.kin === 'number' && typeof pair.person2?.kin === 'number')
      : [];
    if (candidates.length) return {
      headline: '合盘候选：' + [...new Set(candidates.map(pair => 'Kin ' + pair.kin))].join('／'),
      highlights: candidates.map(pair => `甲 Kin ${pair.person1.kin} × 乙 Kin ${pair.person2.kin} → Kin ${pair.kin} ${pair.fullName ?? ''}`.trimEnd()),
    };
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
    const electro = Array.isArray(comp?.channels?.electromagnetic) ? comp.channels.electromagnetic : [];
    return {
      headline: comp?.centerRatioLabelZh ?? summaryLines[0] ?? '人类图双人合图',
      highlights: [
        comp?.channels
          ? `电磁 ${electro.length} · 伴侣 ${Array.isArray(comp.channels.companionship) ? comp.channels.companionship.length : 0} · 主导 ${Array.isArray(comp.channels.dominance) ? comp.channels.dominance.length : 0} · 妥协 ${Array.isArray(comp.channels.compromise) ? comp.channels.compromise.length : 0}`
          : '',
        ...electro
          .slice(0, 2)
          .map((c) => `电磁通道 ${c?.id ?? ''} ${c?.nameZh ?? ''}`),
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
  outputLanguage?: string;
  errors?: CompatOverviewError[];
}) {
  const { person1, person2, selectedSystems, computedMap, relationship, question, outputLanguage, errors = [] } = params;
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

  const promptHeader = `【双人综合合盘总览】\n${promptInlineValue(p1Name)} × ${promptInlineValue(p2Name)} ｜ 关系场景：${relOpt.label} ｜ 已参合 ${cards.length} 项体系`;

  const promptBody = [
    promptHeader,
    `【合盘总览原则】\n按已选体系逐项交代依据，再围绕「${relOpt.label}」给出相处建议；各体系独立推演，严禁编造跨体系百分比或打分公式。`,
    errors.length ? `【计算失败】\n${errors.map((error) => promptInlineValue(error.label)).join('、')}。` : '',
    ...sections,
  ]
    .filter(Boolean)
    .join('\n\n');
  const task = question.trim() ? question : `请综合以上体系依据，分析两人「${relOpt.label}」关系的契合点、磨合重点与务实建议。`;
  const promptText = joinPromptQuestion(quoteBodyQuestionHeadings(promptBody), `【任务与提问】\n${task}`);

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

  const finalizedPrompt = applyOutputLanguageToPrompt(
    { text: cards.length ? promptText : '' },
    outputLanguage,
    'bazi-synastry',
  );

  return {
    data,
    summary: {
      title: `综合合盘（${p1Name} × ${p2Name}）`,
      lines: cards.map((c) => `${c.label}：${c.headline}`),
    },
    prompt: { text: finalizedPrompt.text ?? '' },
  };
}
