import { parseQuestionContext, stripNegatedClauses, type QuestionTopic } from '../question-context';
import type { ZiweiExactData } from '../ziwei';
import { resolveEffectivePalaceMajorStars, resolveOppositePalaceIndex } from './index';
import { formatZiweiStarLabel, MINOR_SUPPRESSED_TOPICS, ZIWEI_QUESTION_TOPIC_MAP, type ZiweiTopic, } from './rules-and-boundary';
import { summarizeHoroscopeTrigger } from './topic-timing-evidence';
import { summarizePrimaryFlying } from './topic-flying-evidence';

import { buildZiweiTopicDeepOperators, safeZiweiPalaceName, type ZiweiPalace, } from './topic-focus-helpers';

type TopicCategory =
  | 'relationship'
  | 'children'
  | 'career'
  | 'wealth'
  | 'travel'
  | 'study'
  | 'health'
  | 'social'
  | 'family'
  | 'emotion';

export interface ZiweiTopicSpec {
  label: string;
  primary: string;
  secondary: readonly string[];
  category: TopicCategory;
}

export const GENERIC_ZIWEI_TOPICS = new Set<ZiweiTopic>(['life', 'destiny', 'chat', 'recent']);

const TOPIC_SPECS: Partial<Record<ZiweiTopic, ZiweiTopicSpec>> = {
  relationship: { label: '感情婚恋', primary: '夫妻', secondary: ['福德', '命宫', '迁移'], category: 'relationship' },
  'relationship-push': { label: '关系推进', primary: '夫妻', secondary: ['福德', '迁移'], category: 'relationship' },
  'relationship-decision': { label: '关系去留', primary: '夫妻', secondary: ['福德', '迁移'], category: 'relationship' },
  'reconciliation-decision': { label: '复合判断', primary: '夫妻', secondary: ['福德', '迁移'], category: 'relationship' },
  children: { label: '子女亲缘', primary: '子女', secondary: ['田宅', '福德', '命宫'], category: 'children' },
  'career-wealth': { label: '事业财运', primary: '官禄', secondary: ['财帛', '迁移', '命宫'], category: 'career' },
  'job-change': { label: '工作变动', primary: '官禄', secondary: ['迁移', '福德', '仆役'], category: 'career' },
  'startup-partnership': { label: '创业合作', primary: '官禄', secondary: ['财帛', '迁移', '仆役'], category: 'career' },
  'investment-partnership': { label: '财运投资', primary: '财帛', secondary: ['田宅', '福德', '官禄'], category: 'wealth' },
  family: { label: '家庭六亲', primary: '父母', secondary: ['兄弟', '子女', '田宅'], category: 'family' },
  'home-move': { label: '搬家置业', primary: '田宅', secondary: ['迁移', '福德'], category: 'wealth' },
  'settle-relocate': { label: '定居出行', primary: '迁移', secondary: ['田宅', '官禄', '命宫'], category: 'travel' },
  social: { label: '人际合作', primary: '仆役', secondary: ['迁移', '兄弟', '父母'], category: 'social' },
  emotion: { label: '情绪调节', primary: '福德', secondary: ['疾厄', '命宫'], category: 'emotion' },
  health: { label: '健康养护', primary: '疾厄', secondary: ['福德', '父母', '命宫'], category: 'health' },
  study: { label: '学业成长', primary: '官禄', secondary: ['父母', '福德', '命宫'], category: 'study' },
  'study-advance': { label: '考证进修', primary: '官禄', secondary: ['父母', '福德'], category: 'study' },
  'exam-landing': { label: '考试准备', primary: '官禄', secondary: ['父母', '迁移'], category: 'study' },
  growth: { label: '成长课题', primary: '命宫', secondary: ['福德', '官禄'], category: 'study' },
  talent: { label: '天赋优势', primary: '命宫', secondary: ['官禄', '福德'], category: 'study' },
};

const CATEGORY_STARS: Record<TopicCategory, ReadonlySet<string>> = {
  relationship: new Set(['红鸾', '天喜', '咸池', '天姚', '孤辰', '寡宿']),
  children: new Set(['红鸾', '天喜', '左辅', '右弼', '文昌', '文曲', '孤辰', '寡宿']),
  career: new Set(['左辅', '右弼', '天魁', '天钺', '文昌', '文曲', '天马', '禄存']),
  wealth: new Set(['禄存', '天马', '大耗', '地空', '地劫']),
  travel: new Set(['天马', '禄存', '天魁', '天钺', '大耗', '地空', '地劫']),
  study: new Set(['文昌', '文曲', '天魁', '天钺', '华盖', '左辅', '右弼']),
  health: new Set(['天刑', '阴煞', '劫煞', '劫杀', '火星', '铃星', '擎羊', '陀罗', '地空', '地劫']),
  social: new Set(['天刑', '擎羊', '陀罗', '天魁', '天钺']),
  family: new Set(['左辅', '右弼', '天魁', '天钺', '孤辰', '寡宿', '天刑', '擎羊', '陀罗']),
  emotion: new Set(['红鸾', '天喜', '孤辰', '寡宿', '阴煞', '地空', '地劫']),
};

const GOOD_SANFANG_STARS = new Set(['左辅', '右弼', '文昌', '文曲', '天魁', '天钺', '禄存', '天马']);
const SHA_KONG_JIE_STARS = new Set(['火星', '铃星', '擎羊', '陀罗', '地空', '地劫']);

export interface BuildZiweiTopicFocusParams {
  data: ZiweiExactData;
  question: string;
  focusTopic: ZiweiTopic;
  hasExplicitTopic?: boolean;
  inferredQuestionTopic?: ReturnType<typeof parseQuestionContext>['inferredTopic'];
  allQuestionTopics?: readonly QuestionTopic[];
  isMinor?: boolean;
  flow?: import('./horoscope-range').ZiweiPromptFlow;
}

export function resolveZiweiTopicSpec(
  effectiveTopic: ZiweiTopic,
  question: string,
  inferredTopic: ReturnType<typeof parseQuestionContext>['inferredTopic'],
): ZiweiTopicSpec | undefined {
  const baseSpec = TOPIC_SPECS[effectiveTopic];
  if (!baseSpec) return undefined;
  const semantic = stripNegatedClauses(question);
  const isLitigation = effectiveTopic === 'social'
    && (inferredTopic === 'litigation' || /官司|诉讼|纠纷|合同|法院|仲裁|官非|维权/u.test(semantic));
  return isLitigation
    ? { label: '官非纠纷', primary: '仆役', secondary: ['父母', '迁移', '官禄'], category: 'social' }
    : baseSpec;
}

function formatPalaceEffectiveStars(
  palaces: readonly ZiweiPalace[],
  palace: ZiweiPalace,
  isMinor: boolean,
  compact = false,
): string {
  const { stars, isBorrowed, sourcePalace } = resolveEffectivePalaceMajorStars(palaces, palace);
  const starText = stars.map((s) => formatZiweiStarLabel(s)).join(compact ? '·' : '、');
  if (!isBorrowed) return starText || (compact ? '空' : '无主星');
  const oppLabel = sourcePalace ? `${safeZiweiPalaceName(sourcePalace.name, isMinor)}${compact ? '' : sourcePalace.earthlyBranch}` : '对宫';
  if (compact) return starText ? `借${oppLabel}:${starText}` : '空';
  return `空宫(借对宫${oppLabel}：${starText || '无主星'}·不借煞禄)`;
}

function collectPalaceAllStarNames(palace: ZiweiPalace): string[] {
  const names: string[] = [];
  for (const s of [...palace.minorStars, ...palace.adjectiveStars]) {
    names.push(s.name === '劫杀' ? '劫煞' : s.name);
  }
  for (const ring of [palace.boshi12, palace.suiqian12, palace.jiangqian12]) {
    if (ring === '大耗' || ring === '劫煞' || ring === '咸池' || ring === '华盖') {
      names.push(ring);
    }
  }
  return [...new Set(names)];
}

function summarizeSanFangAndTopicStars(
  byIdx: readonly (ZiweiPalace | undefined)[],
  primary: ZiweiPalace,
  category: TopicCategory,
) {
  const oppIdx = resolveOppositePalaceIndex(primary.index);
  const indices = [primary.index, oppIdx, (primary.index + 4) % 12, (primary.index + 8) % 12];
  const targetStars = CATEGORY_STARS[category];
  const topicHits: string[] = [];
  const goodHits: string[] = [];
  const badHits: string[] = [];

  for (const idx of indices) {
    const sp = byIdx[idx];
    if (!sp) continue;
    const role = idx === primary.index ? '(本)' : idx === oppIdx ? '(对)' : '(合)';

    for (const st of [...sp.majorStars, ...sp.minorStars]) {
      const hasGoodMutagen = st.mutagen === '禄' || st.mutagen === '权' || st.mutagen === '科';
      const hasJi = st.mutagen === '忌';
      if (hasGoodMutagen) goodHits.push(`${st.name}化${st.mutagen}${role}`);
      else if (hasJi) badHits.push(`${st.name}化忌${role}`);
      if (GOOD_SANFANG_STARS.has(st.name) && !hasGoodMutagen && !hasJi) {
        goodHits.push(`${st.name}${role}`);
      }
      if (SHA_KONG_JIE_STARS.has(st.name)) badHits.push(`${st.name}${role}`);
      if (category === 'study' && st.mutagen === '科') topicHits.push(`${st.name}化科${role}`);
      if (category === 'social' && st.mutagen === '忌') topicHits.push(`${st.name}化忌${role}`);
    }

    for (const starName of collectPalaceAllStarNames(sp)) {
      if (targetStars.has(starName)) {
        topicHits.push(`${starName}${role}`);
      }
    }
  }

  return {
    topicHits: [...new Set(topicHits)],
    goodHits: [...new Set(goodHits)],
    badHits: [...new Set(badHits)],
  };
}

function buildSecondaryZiweiFocusLine(params: {
  palaces: readonly ZiweiPalace[];
  byIdx: readonly (ZiweiPalace | undefined)[];
  isMinor: boolean;
  primaryPalaceName: string;
  primaryLabel: string;
  primaryTopic: ZiweiTopic;
  question: string;
  candidateTopics: readonly QuestionTopic[];
}): string {
  const { palaces, byIdx, isMinor, primaryPalaceName, primaryLabel, primaryTopic, question, candidateTopics } = params;
  for (const cand of candidateTopics) {
    const rawMapped = ZIWEI_QUESTION_TOPIC_MAP[cand];
    if (!rawMapped) continue;
    const secTopic = isMinor && MINOR_SUPPRESSED_TOPICS.has(rawMapped) ? 'growth' : rawMapped;
    if (secTopic === primaryTopic) continue;
    const secSpec = resolveZiweiTopicSpec(secTopic, question, cand);
    if (!secSpec || secSpec.primary === primaryPalaceName || secSpec.label === primaryLabel) continue;
    const secPrimary = palaces.find((p) => p.name === secSpec.primary);
    if (!secPrimary) continue;
    const secPalaceLabel = safeZiweiPalaceName(secPrimary.name, isMinor);
    const secStars = formatPalaceEffectiveStars(palaces, secPrimary, isMinor, true);
    const { goodHits, badHits } = summarizeSanFangAndTopicStars(byIdx, secPrimary, secSpec.category);
    const healthSuffix = secTopic === 'health' && primaryTopic !== 'health' ? '（传统体质倾向参考·非医疗诊断）' : '';
    return `兼看专轴·${secSpec.label}：${secPalaceLabel}(${secPrimary.heavenlyStem}${secPrimary.earthlyBranch})[${secStars}]·吉[${goodHits.slice(0, 2).join('、') || '无'}]·煞[${badHits.slice(0, 2).join('、') || '无'}]。${healthSuffix}`;
  }
  return '';
}

/** 为紫微斗数生成特定问事主题的专轴计算块；通用主题（life/destiny/chat/recent 且无细分问题）返回空串。 */
export function buildZiweiTopicFocusBlock(params: BuildZiweiTopicFocusParams): string {
  const { data, question, focusTopic, hasExplicitTopic = false, isMinor = false, flow } = params;
  const parsedCtx = params.allQuestionTopics !== undefined && params.inferredQuestionTopic !== undefined
    ? undefined
    : parseQuestionContext(question);
  const inferredTopic = params.inferredQuestionTopic ?? parsedCtx!.inferredTopic;
  const allTopics = params.allQuestionTopics ?? parsedCtx?.allTopics ?? [];
  let effectiveTopic = focusTopic;
  if (GENERIC_ZIWEI_TOPICS.has(effectiveTopic)) {
    const mapped = ZIWEI_QUESTION_TOPIC_MAP[inferredTopic];
    if (!mapped) return '';
    effectiveTopic = mapped;
  }
  if (isMinor && MINOR_SUPPRESSED_TOPICS.has(effectiveTopic)) {
    effectiveTopic = 'growth';
  }

  const spec = resolveZiweiTopicSpec(effectiveTopic, question, inferredTopic);
  if (!spec) return '';

  const palaces = data.natal.palaces;
  if (palaces.length !== 12) return '';
  const byIdx: (ZiweiPalace | undefined)[] = [
    undefined, undefined, undefined, undefined, undefined, undefined,
    undefined, undefined, undefined, undefined, undefined, undefined,
  ];
  let primary: ZiweiPalace | undefined;
  let mingPalace: ZiweiPalace | undefined;
  let bodyPalace: ZiweiPalace | undefined;
  let originPalace: ZiweiPalace | undefined;
  const secondaryPalaces: ZiweiPalace[] = [];
  for (let i = 0; i < palaces.length; i++) {
    const p = palaces[i]!;
    byIdx[p.index] = p;
    if (p.name === spec.primary) primary = p;
    if (p.name === '命宫') mingPalace = p;
    if (p.isBodyPalace) bodyPalace = p;
    if (p.isOriginalPalace) originPalace = p;
  }
  if (!primary) return '';
  for (let i = 0; i < spec.secondary.length; i++) {
    const name = spec.secondary[i]!;
    for (let j = 0; j < palaces.length; j++) {
      if (palaces[j]!.name === name) {
        secondaryPalaces.push(palaces[j]!);
        break;
      }
    }
  }

  const primaryLabel = safeZiweiPalaceName(primary.name, isMinor);
  const primaryStars = formatPalaceEffectiveStars(palaces, primary, isMinor);
  const secondaryText = secondaryPalaces
    .map((p) => `${safeZiweiPalaceName(p.name, isMinor)}(${formatPalaceEffectiveStars(palaces, p, isMinor, true)})`)
    .join('、');

  const { topicHits, goodHits, badHits } = summarizeSanFangAndTopicStars(byIdx, primary, spec.category);
  const flyingLine = summarizePrimaryFlying(palaces, primary, data, isMinor);
  const deepOps = buildZiweiTopicDeepOperators({
    palaces,
    byIdx,
    primary,
    opp: byIdx[resolveOppositePalaceIndex(primary.index)],
    mingPalace,
    bodyPalace,
    originPalace,
    secondaryPalaces,
    mutagenSchool: data.basis.rules.mutagenSchool,
    isMinor,
  });
  const timingLine = summarizeHoroscopeTrigger(palaces, primary, data, isMinor, flow, question);
  const healthNote = effectiveTopic === 'health' ? '[传统取象，不作医学诊断] ' : '';
  const secondaryLine = !hasExplicitTopic
    ? buildSecondaryZiweiFocusLine({
        palaces,
        byIdx,
        isMinor,
        primaryPalaceName: spec.primary,
        primaryLabel: spec.label,
        primaryTopic: effectiveTopic,
        question,
        candidateTopics: allTopics,
      })
    : '';

  const body = [
    `【问事专轴聚焦·${spec.label}】`,
    `${healthNote}主宫${primaryLabel}(${primary.heavenlyStem}${primary.earthlyBranch})：${primaryStars}${secondaryText ? `；辅宫：${secondaryText}` : ''}；相关星曜：${topicHits.join('、') || '三方未见该类专星'}。`,
    `三方四正：吉[${goodHits.join('、') || '无'}] vs 煞忌[${badHits.join('、') || '无'}]；${flyingLine}。`,
    deepOps.incomingAndOriginLine,
    deepOps.flankAndHiddenLine,
    ...(timingLine ? [timingLine] : []),
    ...(secondaryLine ? [secondaryLine] : []),
  ].join('\n');
  return effectiveTopic === 'health' ? `${body}\n（仅作传统体质倾向参考·非医疗诊断）` : body;
}
