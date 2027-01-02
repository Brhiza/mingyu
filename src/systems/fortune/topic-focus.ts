import { parseQuestionContext, type QuestionTopic } from '../question-context';
import type { ComputedFortune, FortunePromptOptions } from '../fortune';
import type { DailyHourSlice, FortuneScoreFactor, FortuneTopic, YearlyMonthSegment } from './types';

export type FortuneLensKey = 'career' | 'wealth' | 'relationship' | 'academic' | 'health' | 'decision' | 'family';

interface TopicRule {
  label: string;
  minorLabel?: string;
  factorRe: RegExp;
  minorFactorRe?: RegExp;
  tenGods: readonly string[];
  minorTenGods?: readonly string[];
  officers: readonly string[];
  palaces: readonly string[];
  minorPalaces?: readonly string[];
  hourBoostRe: RegExp;
  hourCautionRe: RegExp;
}

const TOPIC_RULES: Record<FortuneLensKey, TopicRule> = {
  career: {
    label: '事业工作', minorLabel: '学业志向',
    factorRe: /官|印|七杀|正官|正印|偏印|食神|伤官|开门|官禄|值符|天顶|太阳|木星|土星|将星|事业/u,
    tenGods: ['正官', '七杀', '正印', '偏印', '食神'], minorTenGods: ['正印', '偏印', '食神', '正官'],
    officers: ['成', '开', '定', '执', '建'], palaces: ['官禄', '迁移', '命宫'], minorPalaces: ['官禄', '父母', '命宫'],
    hourBoostRe: /喜用|青龙|明堂|金匮|合/u, hourCautionRe: /五不遇|日破|冲|刑|白虎|七杀/u,
  },
  wealth: {
    label: '财富资源', minorLabel: '日常用度',
    factorRe: /财|生门|财帛|田宅|金星|木星|禄神|2宫|二宫|物假|戊|破财|耗/u,
    tenGods: ['正财', '偏财', '食神', '伤官'], minorTenGods: ['食神', '正印', '正财'],
    officers: ['成', '满', '收', '开', '定'], palaces: ['财帛', '田宅', '官禄'], minorPalaces: ['田宅', '父母', '福德'],
    hourBoostRe: /喜用|金匮|青龙|玉堂|合/u, hourCautionRe: /五不遇|日破|劫财|冲|刑|耗/u,
  },
  relationship: {
    label: '感情人际', minorLabel: '同伴人际',
    factorRe: /夫妻|人际互动|交友|桃花|红鸾|天喜|咸池|合|冲|金星|下降|六合|休门|比劫/u,
    minorFactorRe: /人际互动|交友|兄弟|父母|合|冲|金星|下降|六合|休门/u,
    tenGods: ['正财', '偏财', '正官', '食神', '正印'], minorTenGods: ['食神', '正印', '比肩'],
    officers: ['成', '定', '开', '平'], palaces: ['夫妻', '福德', '交友'], minorPalaces: ['人际互动', '交友', '兄弟', '福德'],
    hourBoostRe: /合|玉堂|司命|青龙|喜用/u, hourCautionRe: /五不遇|日破|冲|刑|害|白虎|孤/u,
  },
  academic: {
    label: '学业考证',
    factorRe: /印|文昌|官禄|父母|景门|天辅|水星|木星|化科|科|文书|学业/u,
    tenGods: ['正印', '偏印', '食神', '正官'], officers: ['成', '开', '定', '除', '执'], palaces: ['官禄', '父母', '命宫'],
    hourBoostRe: /明堂|天德|玉堂|喜用|合/u, hourCautionRe: /五不遇|日破|冲|刑|朱雀/u,
  },
  health: {
    label: '身心健康',
    factorRe: /疾厄|福德|五运六气|客主气|冲|刑|破|天芮|死门|伤门|白虎|羊刃|月亮|火星|土星|节气|健康/u,
    tenGods: ['正印', '食神', '比肩'], officers: ['除', '定', '成', '平'], palaces: ['疾厄', '福德', '命宫'],
    hourBoostRe: /天德|玉堂|青龙|司命|喜用|合/u, hourCautionRe: /五不遇|日破|白虎|天刑|冲|刑|害/u,
  },
  decision: {
    label: '决策出行',
    factorRe: /驿马|破|冲|忌行方|出行|迁移|伤门|开门|惊门|空亡|旬空|伏吟|反吟|五不遇|杨公|十恶|大忌|水星|土星/u,
    tenGods: ['正印', '正官', '食神', '偏财'], officers: ['开', '成', '定', '执'], palaces: ['迁移', '命宫', '福德'],
    hourBoostRe: /青龙|明堂|玉堂|金匮|喜用|合/u, hourCautionRe: /五不遇|日破|冲|刑|朱雀|白虎/u,
  },
  family: {
    label: '家庭家宅',
    factorRe: /父母|兄弟|子女|田宅|休门|生门|月亮|天底|合|冲|家宅/u,
    tenGods: ['正印', '食神', '比肩', '正财'], officers: ['成', '定', '开', '收'], palaces: ['父母', '兄弟', '子女', '田宅'],
    hourBoostRe: /玉堂|司命|天德|合|喜用/u, hourCautionRe: /五不遇|日破|冲|刑|害/u,
  },
};

const QUESTION_TO_LENS: Partial<Record<QuestionTopic, FortuneLensKey>> = {
  shiye: 'career', caifu: 'wealth', ganqing: 'relationship', academic: 'academic',
  guaishen: 'health', decision: 'decision', travel: 'decision', litigation: 'decision',
  lost: 'decision', house: 'family', family: 'family', social: 'relationship',
};

const FORTUNE_TO_LENS: Record<Exclude<FortuneTopic, 'general'>, FortuneLensKey> = {
  career: 'career', wealth: 'wealth', relationship: 'relationship',
  academic: 'academic', health: 'health', decision: 'decision',
};

const sanitizeMinor = (text: string, isMinor: boolean) =>
  isMinor ? text.replace(/夫妻宫?/gu, '人际互动位').replace(/婚恋|配偶|姻缘|桃花/gu, '同伴人际') : text;

function prioritizeTopicFactors(factors: readonly FortuneScoreFactor[], overallScore: number, matchRe: RegExp) {
  const hit = (f: FortuneScoreFactor) => matchRe.test(`${f.label} ${f.detail}`);
  const sorted = [...factors].filter((f) => !/封顶/.test(f.label)).sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
  const matched = sorted.filter(hit);
  const negCap = overallScore < 60 ? 6 : 5;
  const posCap = overallScore < 60 ? 1 : 2;
  const neg = sorted.filter((f) => f.impact < 0);
  const pos = sorted.filter((f) => f.impact >= 0);
  const base = pos.length && neg.length
    ? [...neg.slice(0, negCap), ...pos.slice(0, posCap), ...neg.slice(negCap), ...pos.slice(posCap)].slice(0, 7)
    : sorted.slice(0, 7);
  const pickedIds = new Set(base);
  const extraJi = !base.some((f) => f.category === 'ziwei' && f.label.includes('化忌'))
    ? neg.find((f) => !pickedIds.has(f) && f.category === 'ziwei' && f.label.includes('化忌'))
    : undefined;
  if (extraJi) pickedIds.add(extraJi);
  const extraTopic = matched.filter((f) => !pickedIds.has(f)).slice(0, 2);
  const prioritized = [...base, ...(extraJi ? [extraJi] : []), ...extraTopic]
    .sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact));
  return { prioritized, matched };
}

function rankWindows<T extends { generalOnly?: boolean }>(
  samples: readonly T[],
  scoreOf: (item: T) => number,
  isPreferred: (item: T) => boolean,
  isCaution: (item: T) => boolean,
  format: (item: T) => string,
) {
  const items = samples.filter(item => !item.generalOnly);
  const prefPool = items.filter(isPreferred);
  const fallbackPool = items.filter((item) => !isCaution(item));
  const preferred = (prefPool.length ? prefPool : fallbackPool).slice().sort((a, b) => scoreOf(b) - scoreOf(a)).slice(0, 3).map(format);
  const cautionPool = items.filter(isCaution);
  const caution = cautionPool.sort((a, b) => scoreOf(a) - scoreOf(b)).slice(0, 2).map(format);
  return { preferred, caution };
}

function distillWindows(computed: ComputedFortune, rule: TopicRule, key: FortuneLensKey, isMinor: boolean) {
  const gods = isMinor && rule.minorTenGods ? rule.minorTenGods : rule.tenGods;
  const palaces = isMinor && rule.minorPalaces ? rule.minorPalaces : rule.palaces;
  if (computed.timeline.hours) {
    return rankWindows<DailyHourSlice>(
      computed.timeline.hours,
      (h) => h.score
        + (h.tenGod && gods.includes(h.tenGod) ? 7 : 0)
        + (rule.hourBoostRe.test(`${h.twelveStar} ${h.note}`) ? 5 : 0)
        - (rule.hourCautionRe.test(`${h.twelveStar} ${h.note}`) ? 8 : 0)
        - (h.name === '早子时' || h.name === '晚子时' ? 3 : 0),
      (h) => h.rating === '吉',
      (h) => h.rating === '慎',
      (h) => `${h.name}(${h.range} ${h.personalGanZhi ? `黄历${h.ganzhi}·个人${h.personalGanZhi}` : h.ganzhi}${h.tenGod ? `·${h.tenGod}` : ''}${h.score !== undefined ? `·${h.score}分` : ''})`,
    );
  }
  if (computed.timeline.days) {
    return rankWindows(
      computed.timeline.days.flatMap(d => d.segments.map(p => ({
        ...p, day: d.day, dayGanZhi: d.dayGanZhi, dayOfficer: d.dayOfficer, split: d.segments.length > 1,
      }))),
      (d) => d.score + (rule.officers.includes(d.dayOfficer) ? 5 : 0) + (d.tenGod && gods.includes(d.tenGod) ? 6 : 0)
        + (/合|喜用/u.test(d.tag) ? 4 : 0) - (/冲|破|十恶|杨公/u.test(d.tag) ? 7 : 0),
      (d) => d.rating === '优选',
      (d) => d.rating === '慎用',
      (d) => `${d.day}日${d.split ? d.span : ''}(${d.dayGanZhi}·${d.dayOfficer}日${d.personalDayGanZhi && d.personalDayGanZhi !== d.dayGanZhi ? `·八字${d.personalDayGanZhi}` : ''}${d.tenGod ? `·${d.tenGod}` : ''}·${d.score}分)`,
    );
  }
  if (computed.timeline.months) {
    return rankWindows<YearlyMonthSegment>(
      computed.timeline.months.flatMap(month => month.segments),
      (m) => {
        const palace = m.ziweiPalace ? sanitizeMinor(m.ziweiPalace, isMinor) : '';
        const mutHit = (re: RegExp) => m.ziweiMutagens?.some((mut) => re.test(mut) && palaces.some((p) => sanitizeMinor(mut, isMinor).includes(p)));
        const wy = key === 'health' && m.wuyunQiRelation ? (/相生|生/u.test(m.wuyunQiRelation) ? 4 : /克/u.test(m.wuyunQiRelation) ? -4 : 0) : 0;
        return m.score + (m.tenGod && gods.includes(m.tenGod) ? 6 : 0)
          + (palace && palaces.some((p) => palace.includes(p)) ? 5 : 0)
          + (mutHit(/化禄|化权|化科/u) ? 5 : 0) - (mutHit(/化忌/u) ? 7 : 0) + wy;
      },
      (m) => m.trend === '旺',
      (m) => m.trend === '谨',
      (m) => `${m.jieName}月(${m.monthGanZhi} ${m.span}${m.personalMonthGanZhi && m.monthGanZhi !== m.personalMonthGanZhi ? `·八字${m.personalMonthGanZhi}` : ''}${m.tenGod ? `·${m.tenGod}` : ''}${m.ziweiPalace ? `·${sanitizeMinor(m.ziweiPalace, isMinor)}` : ''}·${m.trend}${m.score}分)`,
    );
  }
  return { preferred: [], caution: [] };
}

function buildAnchorNote(computed: ComputedFortune, key: FortuneLensKey, rawTopic: QuestionTopic, isMinor: boolean) {
  const { qimenSummary: qm, calendar: cal } = computed;
  if (key === 'decision') {
    return [qm?.horseDirection && `驿马方${qm.horseDirection}`, qm?.avoidDirection && `忌行方${qm.avoidDirection}`, computed.scope === 'daily' && cal.clash].filter(Boolean).join('｜');
  }
  if (key === 'wealth' && computed.scope === 'daily' && !isMinor) {
    return `财神方位：${cal.dailyDirections.wealth}${qm?.goodDirection ? `｜奇门吉方：${qm.goodDirection}` : ''}`;
  }
  if (rawTopic === 'travel' && qm?.horseDirection) return `出行驿马：${qm.horseDirection}${qm.avoidDirection ? `｜避行：${qm.avoidDirection}` : ''}`;
  if (key === 'health' && computed.wuyunSummary) return `运气底色：${computed.wuyunSummary}`;
  return '';
}

export interface FortuneTopicLens {
  topicKey: FortuneLensKey;
  topicLabel: string;
  sectionTitle: string;
  prioritizeFactors: (factors: readonly FortuneScoreFactor[], overallScore: number) => FortuneScoreFactor[];
  matchedFactors: FortuneScoreFactor[];
  preferredWindows: string[];
  cautionWindows: string[];
  lines: string[];
  text: string;
}

export function buildFortuneTopicLens(
  computed: ComputedFortune,
  question: string,
  options: FortunePromptOptions | undefined,
  isMinor: boolean,
): FortuneTopicLens | null {
  const explicit = options?.topic;
  const parsed = question.trim() ? parseQuestionContext(question) : undefined;
  const parsedTopic = parsed?.inferredTopic ?? 'general';
  const key = explicit && explicit !== 'general' ? FORTUNE_TO_LENS[explicit] : QUESTION_TO_LENS[parsedTopic];
  if (!key) return null;

  const rule = TOPIC_RULES[key];
  const topicLabel = isMinor && rule.minorLabel ? rule.minorLabel : parsedTopic === 'travel' && key === 'decision' ? '出行决策' : rule.label;
  const matchRe = isMinor && rule.minorFactorRe ? rule.minorFactorRe : rule.factorRe;
  const { matched } = prioritizeTopicFactors(computed.overview.scoreFactors, computed.overview.overallScore, matchRe);
  const windows = distillWindows(computed, rule, key, isMinor);
  const factorLine = matched.length
    ? matched.slice(0, 3).map((f) => `${sanitizeMinor(f.label, isMinor)}(${f.impact > 0 ? '+' : ''}${f.impact})`).join('、')
    : '本专题无直接高权重偏置，参总览核心因子';
  const anchorNote = buildAnchorNote(computed, key, parsedTopic, isMinor);

  let secondaryLine = '';
  if ((!explicit || explicit === 'general') && parsed?.allTopics?.length) {
    for (const cand of parsed.allTopics) {
      const secKey = QUESTION_TO_LENS[cand];
      if (!secKey || secKey === key) continue;
      if (isMinor && ((key === 'career' && secKey === 'academic') || (key === 'academic' && secKey === 'career'))) continue;
      const secRule = TOPIC_RULES[secKey];
      const secLabel = isMinor && secRule.minorLabel ? secRule.minorLabel : cand === 'travel' && secKey === 'decision' ? '出行决策' : secRule.label;
      if (secLabel === topicLabel) continue;
      const secMatchRe = isMinor && secRule.minorFactorRe ? secRule.minorFactorRe : secRule.factorRe;
      const { matched: secMatched } = prioritizeTopicFactors(computed.overview.scoreFactors, computed.overview.overallScore, secMatchRe);
      const secWindows = distillWindows(computed, secRule, secKey, isMinor);
      const secFactorText = secMatched.length
        ? secMatched.slice(0, 2).map((f) => `${sanitizeMinor(f.label, isMinor)}(${f.impact > 0 ? '+' : ''}${f.impact})`).join('、')
        : '参总览核心因子';
      const secPref = secWindows.preferred.slice(0, 2).join('、');
      const secCaution = secWindows.caution.slice(0, 1).join('、');
      const secHealth = secKey === 'health' ? '（仅作传统养生参考·非医疗诊断）' : '';
      secondaryLine = sanitizeMinor(
        `- 兼看专轴·${secLabel}：因子[${secFactorText}]${secPref ? `｜优选[${secPref}]` : ''}${secCaution ? `｜慎用[${secCaution}]` : ''}${secHealth}`,
        isMinor,
      );
      break;
    }
  }

  const lines = [
    `- 专轴命中因子：${factorLine}`,
    windows.preferred.length ? `- 专题优选窗口：${windows.preferred.join('、')}` : '',
    windows.caution.length ? `- 专题慎用窗口：${windows.caution.join('、')}` : '',
    anchorNote ? `- 专题环境锚点：${sanitizeMinor(anchorNote, isMinor)}` : '',
    key === 'health' ? '- 参考边界（仅作传统节气作息与养生参考·非医疗诊断）' : '',
    secondaryLine,
  ].filter(Boolean);
  const sectionTitle = `问事专轴聚焦·${topicLabel}`;

  return {
    topicKey: key, topicLabel, sectionTitle,
    prioritizeFactors: (factors, overallScore) => prioritizeTopicFactors(factors, overallScore, matchRe).prioritized,
    matchedFactors: matched, preferredWindows: windows.preferred, cautionWindows: windows.caution,
    lines, text: `【${sectionTitle}】\n${lines.join('\n')}`,
  };
}
