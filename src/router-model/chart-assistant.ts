import { METHOD_META } from '../method-meta';
import chartSuggestions from './chart-suggestions.json';
import { asArray, asNumber, asRecord, type UnknownRecord } from '../lib/record-coerce';
import { getBeijingYear } from '../systems/shared/fixed-offset-time';
import { normalizeQuery } from './feature-query';
import { cosineSimilarity, getSemanticEmbedder } from './runtime-hook';
import type { Method } from '../method-meta';
import type { SynastryRelationship } from '../systems/focus-presets';
import { PROMPT_FRAMEWORKS, scoreDomain, scoreFramework, type FrameworkId } from './frameworks';

export interface ChartFollowUpSuggestion {
  id: string;
  label: string;
  question: string;
    targetYear?: number;
    syncYearsPreset?: 'next3' | 'next5';
  reason: string;
}

type ChartResult = { data?: unknown; summary?: unknown } | null | undefined;
type FollowUpOptions = Pick<ChartFollowUpSuggestion, 'targetYear' | 'syncYearsPreset'>;
const NEXT_FIVE = { syncYearsPreset: 'next5' } as const;
function records(value: unknown): UnknownRecord[] {
  return asArray(value).map(asRecord).filter((item): item is UnknownRecord => Boolean(item));
}
function name(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}
function suggest(id: string, label: string, question: string, reason: string, options?: FollowUpOptions): ChartFollowUpSuggestion {
  return { id, label, question, ...options, reason };
}

export function recommendFrameworkForMethod(rawQuery: string, method: Method): FrameworkId {
  const query = normalizeQuery(rawQuery.trim());
  return scoreFramework(query, method, scoreDomain(query, method)).id;
}

export type CardSpreadIntent = 'choice' | 'harmony' | 'breakthrough' | 'single' | 'three';

/** 将 8 类解读框架零额外成本映射到卡牌/神谕卡推荐牌阵类型。 */
export function recommendSpreadIntent(frameworkId: FrameworkId): CardSpreadIntent {
  switch (frameworkId) {
    case 'decision-ab':
      return 'choice';
    case 'relationship-diagnosis':
      return 'harmony';
    case 'crisis-remedy':
      return 'breakthrough';
    case 'event-verdict':
      return 'single';
    default:
      return 'three';
  }
}

export function formatFrameworkPromptBlock(frameworkId: FrameworkId): string {
  const def = PROMPT_FRAMEWORKS[frameworkId];
  return def ? `【指定解读框架：${def.name}】\n${def.template}` : '';
}

const BAZI_SYNC_YEARS: readonly [string, (yr: number, gz: string) => ChartFollowUpSuggestion][] = [
  ['同步承压', (yr, gz) => suggest(`bazi-syn-pressure-${yr}`, `${yr} ${gz}年同步承压怎么避坑？`,
    `盘面显示 ${yr} ${gz}年双方流年同步承压，请具体分析这一年最容易爆发的矛盾点与提前化解策略。`,
    '基于多年流年同步中识别到的承压年份', { targetYear: yr })],
  ['同向顺遂', (yr, gz) => suggest(`bazi-syn-smooth-${yr}`, `${yr} ${gz}年顺遂窗口适合推进什么？`,
    `${yr} ${gz}年双方流年同向顺遂，这一年最适合推进哪些重要决定（如订婚结婚、共同置业或深化合作）？`,
    '基于多年流年同步中识别到的同频上升年份', { targetYear: yr })],
];
function synastryFollowUps(method: Method, data: UnknownRecord, currentYear: number): ChartFollowUpSuggestion[] {
  const out: ChartFollowUpSuggestion[] = [];
  const compatibility = asRecord(data.compatibility);
  const syncYears = records(asRecord(method === 'bazi-synastry' ? compatibility?.annualSync : data.annualSync)?.years);
  if (method === 'bazi-synastry') {
    const input = asRecord(data.input);
    const p1Name = name(asRecord(input?.person1)?.name) || '命主一';
    const p2Name = name(asRecord(input?.person2)?.name) || '命主二';
    for (const [assessment, makeSuggestion] of BAZI_SYNC_YEARS) {
      const hit = syncYears.find((year) => name(year.syncAssessment) === assessment);
      const year = asNumber(hit?.year);
      if (year) out.push(makeSuggestion(year, name(hit?.yearGanZhi)));
    }
    const usefulDir = name(asRecord(compatibility?.synastryBalance)?.usefulDirection);
    if (usefulDir) out.push(suggest('bazi-syn-useful', `细看「${usefulDir}」的日常互补`,
      `结合双方八字「${usefulDir}」的喜用神格局，具体说明 ${p1Name} 与 ${p2Name} 在日常相处、财务与情绪上谁更滋养谁，如何放大彼此优势？`, '基于双方用神互补评估'));
    const spouse = asRecord(compatibility?.spousePalaceDeep);
    if (name(spouse?.level) || name(spouse?.summary)) out.push(suggest('bazi-syn-spouse', '夫妻宫合冲与磨合底线',
      `请结合双方日柱夫妻宫的合冲刑害特征，指出两人最容易踩雷的沟通盲区以及可落地的相处底线。`, '基于日柱夫妻宫深层关系'));
    if (!syncYears.length) out.push(suggest('bazi-syn-open-5y', `对比未来 5 年（${currentYear}–${currentYear + 4}）流年同步`,
      `请逐年对比 ${p1Name} 与 ${p2Name} 在 ${currentYear} 至 ${currentYear + 4} 年的大运流年同步性，标出关系升温年与需要谨慎沟通的年份。`, '快速展开双人多年流年同步走势', NEXT_FIVE));
    else if (asRecord(compatibility?.fortuneComparison)) out.push(suggest('bazi-syn-dayun-cross', '当前大运步调是否同频？',
      `结合双方当前大运干支及跨盘互动关系，分析未来几年两人的人生重心与成长步调是否同步。`, '基于当前大运交互分析'));
  } else if (method === 'ziwei-synastry') {
    const evidence = asRecord(asRecord(data.selected)?.evidence);
    const crossMutagens = records(evidence?.crossMutagens);
    const ji = crossMutagens.find((mutagen) => name(mutagen.mutagen) === '忌');
    if (ji) out.push(suggest('zw-syn-ji', `化解${name(ji.star)}化忌入${name(ji.targetPalace)}`,
      `盘面中出现${name(ji.star)}化忌飞入对方${name(ji.targetPalace)}，请具体拆解这在现实相处中会表现为怎样的执念或摩擦，如何温和化解？`, '基于跨盘化忌落宫事实'));
    const lu = crossMutagens.find((mutagen) => name(mutagen.mutagen) === '禄');
    if (lu) out.push(suggest('zw-syn-lu', `放大${name(lu.star)}化禄的加分项`,
      `结合${name(lu.star)}化禄入对方${name(lu.targetPalace)}的跨盘助力，分析双方最容易互相成就的领域和相处方式。`, '基于跨盘化禄落宫事实'));
    const overlap = syncYears.find((year) => asRecord(year.yearlyOverlap)?.sameBranch);
    const yr = asNumber(overlap?.year);
    if (yr) out.push(suggest(`zw-syn-overlap-${yr}`, `${yr}年流年同支有什么重要契机？`,
      `${yr}年双方紫微流年落于同支宫位，这一年在感情/合作上会有哪些重要转折或共振事件？`, '基于多年大限流年同步中的流年同支年份', { targetYear: yr }));
    else if (!syncYears.length) out.push(suggest('zw-syn-open-5y', `看未来 5 年（${currentYear}–${currentYear + 4}）大限流年`,
      `请结合 ${currentYear} 至 ${currentYear + 4} 年双方大限与流年四化走势，分析这段时间的关系起伏与关键节点。`, '快速展开紫微多年大限流年同步', NEXT_FIVE));
  } else {
    const aspects = records(data.aspects);
    const aspectName = (aspect: UnknownRecord) => `${name(aspect.person1Name)}${name(aspect.label)}${name(aspect.person2Name)}`;
    const soft = aspects.find((aspect) => /^(?:conjunction|trine)$/.test(name(aspect.type)));
    if (soft) out.push(suggest('astro-syn-soft', `解读${aspectName(soft)}`,
      `请深入解读跨盘中的「${aspectName(soft)}」相位，它给两人带来了怎样的吸引力与默契？`, '基于跨盘核心和谐/合相相位'));
    const hard = aspects.find((aspect) => /^(?:square|opposition)$/.test(name(aspect.type)));
    if (hard) out.push(suggest('astro-syn-hard', `化解${aspectName(hard)}`,
      `跨盘中存在「${aspectName(hard)}」紧张相位，日常沟通中最容易在什么场景起冲突？如何转化？`, '基于跨盘紧张刑冲相位'));
    if (asRecord(data.composite)) out.push(suggest('astro-syn-composite', '中点组合盘看长期关系本质',
      `结合双方的中点组合盘，分析这段关系对外呈现的气质、长期共同目标以及最需要经营的课题。`, '基于中点组合盘数据'));
    if (!syncYears.length) out.push(suggest('astro-syn-open-5y', `看未来 5 年（${currentYear}–${currentYear + 4}）外行星行运`,
      `请结合 ${currentYear} 至 ${currentYear + 4} 年外行星对双方本命盘的同步行运引动，指出关系最关键的考验期与升温期。`, '快速展开双人多年外行星行运同步', NEXT_FIVE));
  }
  return out.slice(0, 4);
}

const HECAN_LABELS: Record<string, string> = {
  bazi: METHOD_META.bazi.shortLabel,
  ziwei: METHOD_META.ziwei.shortLabel,
  astrolabe: METHOD_META.astrolabe.shortLabel,
  qizheng: METHOD_META.qizheng.shortLabel,
  'qimen-lifetime': METHOD_META['qimen-lifetime'].homeChart.label,
  vedic: METHOD_META.vedic.label,
  suyao: METHOD_META.suyao.label,
  'human-design': METHOD_META['human-design'].label,
  maya: METHOD_META.maya.label,
  bazhai: METHOD_META.bazhai.label,
};
const HECAN_FOLLOW_UPS = chartSuggestions.crossSystem as [string[], ChartFollowUpSuggestion][];

function usefulElements(chart?: UnknownRecord): string {
  return asArray(asRecord(chart?.usefulGod)?.favorableWuxing).map(name).filter(Boolean).join('、');
}

function combinedFollowUps(data: UnknownRecord, currentYear: number): ChartFollowUpSuggestion[] {
  const systems = asArray(data.computedSystems).map(name).filter(Boolean);
  const charts = asRecord(data.charts);
  const alignment = name(asRecord(data.alignment)?.kind);
  const bazi = asRecord(charts?.bazi);
  const ziwei = asRecord(charts?.ziwei);
  const out: ChartFollowUpSuggestion[] = [];
  if (systems.length >= 2) {
    const labels = systems.map((system) => HECAN_LABELS[system] ?? system).join('、');
    const uncertain = alignment === 'candidates' || (bazi && !bazi.chart && bazi.unknown) || (ziwei && 'unknown' in ziwei);
    const [label, question, reason] = uncertain ? [
      '对比各候选时段的共同点与差异',
      `请仅就本次已对齐的「${labels}」候选时间交集，列出各候选段之间的共同倾向与关键分歧，并给出最有助于核对真实出生时段的现实特征，不要把多个候选合并为单一结论。`,
      '未知时辰候选区间对照',
    ] : alignment === 'incompatible' ? [
      '核对各体系时间基准并分别解读',
      `本次纳入的「${labels}」存在时间基准或精度差异，请分别基于各自盘面独立解读核心特征，不要强行合并推论。`,
      '时间基准差异独立解读',
    ] : [
      '对照各体系的同向条件与分歧点',
      `请结合本次纳入的「${labels}」盘面事实，仅在具备可核验依据并标明成立条件时说明跨体系同向点；若各体系侧重不同或缺乏直接可比证据，请分别陈述独立盘面事实与需要现实核验的分歧张力，不强凑一致结论。`,
      '多术数合参条件化对照',
    ];
    out.push(suggest('hecan-resonance', label, question, reason));
  }
  if (systems.includes('bazi')) {
    const favorable = usefulElements(asRecord(bazi?.chart) ?? bazi);
    const flowYear = asNumber(data.flowYear) ?? asNumber(asRecord(bazi?.located)?.flowYear) ?? currentYear;
    if (favorable) out.push(suggest('hecan-bazi-useful', `喜用「${favorable}」怎么在生活中落地？`,
      `结合八字喜用神「${favorable}」与其他已选术数的倾向，给出行业选择、发展方位与日常决策的具体落地建议。`, '结合八字喜用神与多盘合参'));
    out.push(suggest(`hecan-year-${flowYear}`, `${flowYear}年多体系流年节奏对照`,
      `请合参 ${flowYear} 年的流年岁运与行限引动，说明今年事业、财务与感情上最适合发力的窗口与避坑重点。`, '多体系流年节点对照', { targetYear: flowYear }));
  }
  for (const [methods, suggestion] of HECAN_FOLLOW_UPS) {
    if (methods.some((method) => systems.includes(method))) out.push({ ...suggestion });
  }
  return out.slice(0, 4);
}

function baziFollowUps(data: UnknownRecord, currentYear: number): ChartFollowUpSuggestion[] {
  const chart = asRecord(data.chart) ?? asRecord(asRecord(data.charts)?.bazi);
  const located = asRecord(data.located);
  const favorable = usefulElements(chart);
  const ganZhi = name(asRecord(located?.cycle)?.ganZhi);
  const flowYear = asNumber(located?.flowYear) ?? currentYear;
  const out: ChartFollowUpSuggestion[] = [];
  if (favorable) out.push(suggest('bazi-useful', `喜用「${favorable}」怎么在生活中落地？`,
      `我的八字喜用神偏重「${favorable}」，请从行业赛道选择、发展方位与日常决策习惯上给出具体可落地的建议。`, '基于原局裁定喜用五行'));
  if (ganZhi) out.push(suggest('bazi-dayun', `深挖当前「${ganZhi}」大运主线`,
      `请重点拆解我当前所处的「${ganZhi}」十年大运，这十年最适合主攻事业、攒钱还是稳守沉淀？`, '基于当前所处大运干支'));
  out.push(
    suggest(`bazi-year-${flowYear}`, `${flowYear}年流年机会与避坑月份`,
      `请依据上方已列出的 ${flowYear} 年流年及流月刑冲合害节点，归纳今年值得发力的阶段与需要防守的风险（未列具体月份处请按触发条件说明，不自行推估）。`, '基于当前参考流年', { targetYear: flowYear }),
    suggest(`bazi-next-year-${flowYear + 1}`, `提前看 ${flowYear + 1} 年走势变化`,
      `对比 ${flowYear} 年与 ${flowYear + 1} 年的流年切换，明年在事业、财务与感情上会有哪些明显转折？`, '前瞻下一年流年节奏', { targetYear: flowYear + 1 }),
  );
  return out;
}

const FOLLOW_UP_METHODS = new Set<Method>(['liuyao', 'meihua', 'qimen', 'liuren']);

function rankFollowUpsByQuery(suggestions: ChartFollowUpSuggestion[], rawQuery?: string): ChartFollowUpSuggestion[] {
  const clean = rawQuery?.trim();
  if (!clean || clean.length < 4 || suggestions.length <= 1) return suggestions;
  const embed = getSemanticEmbedder();
  if (!embed) return suggestions;
  const qVec = embed(clean);
  const pinnedFirst = suggestions[0]?.id === 'hecan-resonance' || suggestions[0]?.id.startsWith('bazi-syn-pressure-')
    ? suggestions[0] : undefined;
  const rest = pinnedFirst ? suggestions.slice(1) : suggestions;
  const ranked = [...rest].sort(
    (a, b) => cosineSimilarity(qVec, embed(`${b.label} ${b.question}`)) - cosineSimilarity(qVec, embed(`${a.label} ${a.question}`)),
  );
  return pinnedFirst ? [pinnedFirst, ...ranked] : ranked;
}

export function generateChartFollowUps(
  method: Method, result: ChartResult, options?: { relationship?: SynastryRelationship; currentYear?: number; query?: string },
): ChartFollowUpSuggestion[] {
  const data = asRecord(result?.data);
  if (!data) return [];
  const currentYear = options?.currentYear ?? getBeijingYear();
  let suggestions: ChartFollowUpSuggestion[];
  if (method === 'bazi-synastry' || method === 'ziwei-synastry' || method === 'astrolabe-synastry') {
    suggestions = synastryFollowUps(method, data, currentYear);
  } else if (method === 'bazi-ziwei' && name(data.kind) === 'multi-hecan') {
    suggestions = combinedFollowUps(data, currentYear);
  } else if (method === 'bazi' || method === 'bazi-ziwei') {
    suggestions = baziFollowUps(data, currentYear);
  } else {
    const raw = method === 'ziwei' ? chartSuggestions.ziwei : FOLLOW_UP_METHODS.has(method) ? chartSuggestions.divination : [];
    suggestions = raw.map((suggestion) => ({ ...suggestion }));
  }
  return rankFollowUpsByQuery(suggestions, options?.query);
}
