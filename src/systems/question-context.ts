import data from './situation-digest/question-terms.json';
import type { SynastryRelationship } from './focus-presets';
import { CONTRAST_PIVOT_SRC, NEGATED_CLAUSE_RE } from '../router-model/feature-query';
import { getMultiTaskPredictor } from '../router-model/runtime-hook';
import { TOPIC_TO_LIUYAO_CATEGORY, TOPIC_TO_QIMEN_INTENT, type TopicId } from '../router-model/topic-domain-map';

export type QuestionTopic = TopicId;
export type LiuyaoSixRelative = '妻财' | '官鬼' | '父母' | '子孙' | '兄弟';

export interface ParsedQuestionContext {
  rawQuestion: string;
  cleanQuestion: string;
  gender?: '男' | '女';
  birthYear?: number;
  subjectRole?: string;
  lifeStageContext?: string;
  timeHorizon?: string;
  inferredTopic: QuestionTopic;
  secondaryTopic?: QuestionTopic;
  allTopics?: QuestionTopic[];
  liuyaoCategory?: 'wealth' | 'career' | 'marriage' | 'health' | 'travel' | 'lost' | 'litigation' | 'house';
  liuyaoRelative?: LiuyaoSixRelative;
  liuyaoRelativeReason?: string;
  qimenMatterIntent?: 'wealth' | 'career' | 'relationship' | 'health' | 'academic' | 'travel';
  synastryRelationship?: SynastryRelationship;
}

const scoringRules = data.topicScores.map((row) => ({
  topic: row.topic as QuestionTopic,
  liuyao: row.liuyaoCategory as ParsedQuestionContext['liuyaoCategory'],
  qimen: row.qimenMatterIntent as ParsedQuestionContext['qimenMatterIntent'],
  roles: row.roles ?? [],
  patterns: [row.strong, row.normal, row.weak].map((pattern) => pattern ? new RegExp(pattern, 'g') : undefined),
}));
const weights = [3, 2.2, 1.2];
const synastryRules = data.synastry.map(({ pattern, relationship }) => ({
  pattern: new RegExp(pattern), relationship: relationship as SynastryRelationship,
}));

const GENERIC_PUNCT_RE = /[\s，。！？、；：“”‘’（）()【】\[\]《》<>—…·.,!?;:'"~`@#$%^&*+=/\\|-]+/gu;
const QUESTION_BACKGROUND_RE = /\n*【(?:求测背景|求测人|现状与已知前提|期望目标与现实限制|补充背景|当前情况|当前状态|已知事实|期望结果|现实限制)】[\s\S]*$/u;
const CONTRAST_PIVOT_NEGATED_RE = new RegExp(
  `(?:(?<!看)不看|(?<!算)不算|不要看|不要算|别看|别算|不是给我|不是问|不是关于|并非|无关|根本不想|不问|不想看|不想算|不想问|不想排|不要问|别问|别拿|别跟我(?:扯|提|谈|说)|(?<!要)不要|(?<!用)不用|不需要|无需看|不用看|别提|排除|而非)(?:(?!(?:${CONTRAST_PIVOT_SRC}|[，。；！？,\\n])).){0,32}`,
  'gu',
);
const GENERIC_PLACEHOLDER_RE = /^(?:住宅资料|完整依据|只看这天|原?问题|追问)$/u;
const GENERIC_FEELING_RE = /^(?:请(?:问|帮我)?|帮我|帮忙|麻烦)?(?:最近|近期|这几天|这阵子|今年|整体|总体)*(?:感觉|总觉得|好像|有点|有些)*(?:不太顺|不大顺|不顺|挺顺|顺不顺)(?:帮我|请帮我|麻烦)?(?:看看|看一下|看下|分析一下|解一下|解读一下)?$/u;
const GENERIC_CORE_RE = /^(?:请(?:问|帮我|帮忙)?|能不能|可不可以|可以|麻烦|我?想|只看|单纯看|随便)?(?:帮我|帮我们|帮忙)?(?:看看|看一下|看下|整体看看|综合看看|全面看看|解读一下|解读|分析一下|全面分析|综合分析|整体分析|起几个)?(?:我们(?:俩|两个|两人)?(?:的)?|双方(?:的)?|(?:这|那)?(?:几[支张个次套]?|[个套张支次场副对局])?)?(?:今年|明年|全年|近期|最近|这几天|这阵子|今日|今天|目前|当下|整体|总体|综合|全面)*(?:结果|情况|近况|状态|运势|走势|形势|变化|吉凶|宜忌|命盘|盘面|盘|局面|局|卦象|卦|签文|签诗|灵签|签|牌面|牌|号码|名字|房子|住宅|居家|布局与太岁|太岁与布局|布局|太岁|风水|阳宅|玄空|飞星|八宅|黄历|五运六气|双人合盘|合盘|同组|异组|整体|总体|综合|全面)?(?:的)?(?:整体|总体|综合|全面)?(?:结果|情况|近况|状态|运势|走势|形势|变化|吉凶|宜忌)?(?:怎么看|怎么解|怎么样|如何|好不好|行不行|吉不吉|吉利吗|顺不顺|如何看|如何解|如何解读|如何相处|怎么相处|相处怎么样|相处如何|分析一下|全面分析|整体看看|综合看看|解读一下|看看|看一下|看下)?$/u;

/** 剥离前端附加的【求测背景】等结构体，提取纯粹提问原文。 */
export function stripQuestionBackground(text: string): string {
  return text.trim().replace(QUESTION_BACKGROUND_RE, '').trim();
}

/** 统一剥离否定子句，遭遇转折枢纽（如“只看/但/改看”）或标点时立即截断，供全局与各体系共用。 */
export function stripNegatedClauses(text: string): string {
  if (!/[不别非无排]/u.test(text)) return text;
  return text
    .replace(CONTRAST_PIVOT_NEGATED_RE, ' ')
    .replace(NEGATED_CLAUSE_RE, ' ');
}

let cachedPredictorRef: ReturnType<typeof getMultiTaskPredictor> | undefined;
const PARSED_CONTEXT_CACHE = new Map<string, ParsedQuestionContext>();
const PARSED_CONTEXT_CACHE_MAX = 64;

function cloneParsedContext(ctx: ParsedQuestionContext): ParsedQuestionContext {
  return ctx.allTopics ? { ...ctx, allTopics: [...ctx.allTopics] } : { ...ctx };
}

/** 判断文本在剥离背景、否定子句与标点空白后是否仅剩通用泛问（不含具体事项）。 */
export function isGenericOverviewOnly(text: string): boolean {
  const compact = stripNegatedClauses(stripQuestionBackground(text)).replace(GENERIC_PUNCT_RE, '');
  if (!compact) return true;
  if (GENERIC_PLACEHOLDER_RE.test(compact)) return true;
  if (GENERIC_FEELING_RE.test(compact)) return true;
  return GENERIC_CORE_RE.test(compact);
}

const TAG_LABEL_PATTERNS = new Map<string, RegExp>(
  ['性别', '出生年', '所问对象', '当前处境', '关注周期', '合盘场景', '关系定位'].map((label) => [
    label,
    new RegExp(`${label}[：:]\\s*([^｜|\\n]+)`, 'u'),
  ]),
);

function matchTagValue(question: string, label: string): string | undefined {
  let pattern = TAG_LABEL_PATTERNS.get(label);
  if (!pattern) {
    pattern = new RegExp(`${label}[：:]\\s*([^｜|\\n]+)`, 'u');
    TAG_LABEL_PATTERNS.set(label, pattern);
  }
  return pattern.exec(question)?.[1]?.trim() || undefined;
}

function relativeRule(
  role: string | undefined, gender: '男' | '女' | undefined, topic: QuestionTopic,
  category: ParsedQuestionContext['liuyaoCategory'], question: string, semantic: string,
): keyof typeof data.relatives | undefined {
  if (role === '伴侣对象' || category === 'marriage') {
    return gender === '男' ? 'marriageMale' : gender === '女' ? 'marriageFemale' : undefined;
  }
  if (role === '家人长辈') return 'elderRole';
  if (role === '子女晚辈') return 'childRole';
  if (topic === 'family') {
    if (/(?:子女|孩子|育儿|亲子|备孕|怀孕|生娃|生孩子)/.test(semantic)) return 'childTopic';
    return /(?:父母|长辈|老人|孝养)/.test(semantic) ? 'elderTopic' : undefined;
  }
  if (role === '职场合作方') return /(合作|合伙|同事|朋友|竞争|平辈)/.test(question) ? 'colleague' : 'workplace';
  if (topic === 'social' || topic === 'academic') return topic;
  if (category === 'wealth' && /(?:尾款|催收|回款|讨债|应收|欠款|借款|要回来|报销款)/u.test(semantic)) return 'receivable';
  if (category === 'health' || category === 'house' || category === 'wealth' || category === 'career') return category;
}

export function parseQuestionContext(rawQuestion = ''): ParsedQuestionContext {
  const predictor = getMultiTaskPredictor();
  if (predictor !== cachedPredictorRef) {
    PARSED_CONTEXT_CACHE.clear();
    cachedPredictorRef = predictor;
  }
  const trimmed = rawQuestion.trim();
  const cached = PARSED_CONTEXT_CACHE.get(trimmed);
  if (cached) return cloneParsedContext(cached);
  const cleanQuestion = stripQuestionBackground(trimmed);

  const tag = (label: string) => matchTagValue(trimmed, label);
  const rawGender = tag('性别');
  const gender = rawGender === '男' || rawGender === '女' ? rawGender
    : /我是男|男占|男生|男士|丈夫问/.test(cleanQuestion) ? '男'
      : /我是女|女占|女生|女士|妻子问/.test(cleanQuestion) ? '女' : undefined;
  const rawYear = tag('出生年');
  const year = (rawYear ? /(\d{4})/.exec(rawYear) : /(?:出生于?|生于)\s*((?:19|20)\d{2})\s*年/.exec(cleanQuestion))?.[1];
  const numericYear = Number(year);
  const birthYear = numericYear >= 1900 && numericYear <= 2100 ? numericYear : undefined;

  const subjectRole = tag('所问对象');
  const lifeStageContext = tag('当前处境');
  const timeHorizon = tag('关注周期');

  const semanticRaw = `${cleanQuestion} ${subjectRole ?? ''} ${lifeStageContext ?? ''}`;
  const strippedSemanticRaw = stripNegatedClauses(semanticRaw);
  const hasNegatedClause = strippedSemanticRaw !== semanticRaw;
  const semantic = strippedSemanticRaw
    .replace(/(?:父母|爸妈|家里人)(?:记不清|不记得|早逝|没记住)/g, ' ');
  let semanticForTopic = semantic;
  if (/(?:只晓得|只知道|反推|倒推|生时|不确定几点)/.test(semanticForTopic)) {
    semanticForTopic = semanticForTopic.replace(/(?:出生证|身份证|户口本)丢了/g, ' ');
  }
  if (/(?:倒推|反推).{0,8}(?:八字|生辰|时辰|公历)|四柱反推/.test(semanticForTopic) && !/(?:顺便看|另外看|再看看)/.test(semanticForTopic)) {
    semanticForTopic = semanticForTopic.replace(/(?:高考落榜|高考|复读|毕业|车祸|骨折|住院|手术|创业赔光|离婚|结婚)/g, ' ');
  }

  const isGenericQuestion = isGenericOverviewOnly(semanticForTopic) && !subjectRole;
  const ranked = isGenericQuestion
    ? []
    : scoringRules.map((rule) => {
        let textForTier = semanticForTopic;
        let score = 0;
        let firstOffset = Number.POSITIVE_INFINITY;
        for (let index = 0; index < rule.patterns.length; index++) {
          const pattern = rule.patterns[index];
          if (!pattern) continue;
          pattern.lastIndex = 0;
          const matches = textForTier.match(pattern);
          if (matches?.length) {
            pattern.lastIndex = 0;
            const execMatch = pattern.exec(semanticForTopic);
            if (execMatch && execMatch.index < firstOffset) firstOffset = execMatch.index;
            score += matches.length * weights[index];
            // Prevent lower-weight normal/weak substrings (e.g. 桃花 inside 烂桃花) from double-counting
            textForTier = textForTier.replace(pattern, ' ');
          }
        }
        score += rule.roles.includes(subjectRole ?? '') ? 4 : 0;
        return { ...rule, score, firstOffset };
      }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score || a.firstOffset - b.firstOffset);
  const childMention = /(?:孩子|子女|儿子|女儿|闺女|宝宝|小孩)/.test(cleanQuestion);
  const futureProspectAsk = /(?:以后|将来|未来|长大|前景|发展)/.test(cleanQuestion);
  const explicitParentingCareAsk = /(?:育儿|亲子|照护|分工|教育方式|婆媳|带娃|怎么带)/.test(cleanQuestion);
  const LIFE_DOMAIN_TOPICS = new Set<QuestionTopic>(['shiye', 'ganqing', 'academic', 'caifu', 'guaishen']);
  if (childMention && futureProspectAsk && !explicitParentingCareAsk && ranked.some((r) => LIFE_DOMAIN_TOPICS.has(r.topic))) {
    const familyIdx = ranked.findIndex((r) => r.topic === 'family');
    if (familyIdx >= 0) {
      const [fam] = ranked.splice(familyIdx, 1);
      ranked.push(fam);
    }
  }
  let primary: (typeof ranked)[number] | undefined = ranked[0];
  let secondary = ranked[1]?.score >= 2 ? ranked[1] : undefined;
  if (primary?.topic === 'decision' && secondary && secondary.score >= 2.2) [primary, secondary] = [secondary, primary];
  let inferredTopic: QuestionTopic = primary?.topic ?? 'general';
  let secondaryTopic = secondary?.topic;
  let clearedByNeural = false;
  let liuyaoCategory = primary?.liuyao ?? secondary?.liuyao;
  let qimenMatterIntent = primary?.qimen ?? secondary?.qimen;

  const neuralInput = semanticForTopic.trim();
  const neuralPred = predictor && neuralInput ? predictor(neuralInput) : undefined;
  const skipNeuralTopicOverride = (!neuralInput || isGenericOverviewOnly(semanticForTopic)) && !primary && !subjectRole;
  if (neuralPred) {
    if (
      !skipNeuralTopicOverride &&
      neuralPred.topic.top !== 'general' &&
      ((!primary && neuralPred.topic.confidence >= 0.78) ||
        (primary && primary.score < 2.2 && neuralPred.topic.confidence >= 0.72) ||
        (!subjectRole && (primary?.score ?? 0) <= 3.5 && neuralPred.topic.confidence >= 0.88) ||
        (primary &&
          neuralPred.topic.confidence >= 0.78 &&
          ranked.some((r) => r.topic === neuralPred.topic.top && primary.score - r.score <= 1.2)))
    ) {
      inferredTopic = neuralPred.topic.top;
      if (secondaryTopic === inferredTopic) {
        secondaryTopic = ranked.find((r) => r.topic !== inferredTopic && r.score >= 2)?.topic;
      }
      liuyaoCategory = TOPIC_TO_LIUYAO_CATEGORY[inferredTopic] ?? liuyaoCategory;
      qimenMatterIntent = TOPIC_TO_QIMEN_INTENT[inferredTopic] ?? qimenMatterIntent;
    } else if (
      neuralPred.topic.top === 'general' &&
      primary &&
      !subjectRole &&
      !(hasNegatedClause && primary.score >= 2.2) &&
      ((primary.score <= 2.2 && neuralPred.topic.confidence >= 0.85) ||
        (primary.score <= 3.0 && neuralPred.topic.confidence >= 0.93))
    ) {
      inferredTopic = 'general';
      secondaryTopic = undefined;
      clearedByNeural = true;
      liuyaoCategory = undefined;
      qimenMatterIntent = undefined;
    }
  }

  const rule = relativeRule(subjectRole, gender, inferredTopic, liuyaoCategory, cleanQuestion, semantic);
  const relative = rule ? data.relatives[rule] : undefined;
  const synastryRaw = tag('合盘场景') ?? tag('关系定位') ?? cleanQuestion;
  const synastryText = stripNegatedClauses(synastryRaw);
  let synastryRelationship = synastryRules.find(({ pattern }) => pattern.test(synastryText))?.relationship;
  if (
    !synastryRelationship &&
    !isGenericOverviewOnly(synastryText) &&
    neuralPred &&
    neuralPred.relationship.top !== 'general' &&
    neuralPred.relationship.confidence >= 0.56 &&
    (neuralPred.interactionMode.top === 'two_person' || /合盘|合婚|双方|我们/.test(synastryText))
  ) {
    synastryRelationship = neuralPred.relationship.top as SynastryRelationship;
  }

  const allTopics = clearedByNeural ? [] : ranked.filter((r) => r.score >= 2).map((r) => r.topic);
  if (inferredTopic !== 'general' && !allTopics.includes(inferredTopic)) {
    allTopics.unshift(inferredTopic);
  } else if (inferredTopic !== 'general' && allTopics[0] !== inferredTopic) {
    const idx = allTopics.indexOf(inferredTopic);
    if (idx > 0) allTopics.splice(idx, 1);
    allTopics.unshift(inferredTopic);
  }

  const parsed: ParsedQuestionContext = {
    rawQuestion: trimmed,
    cleanQuestion,
    ...(gender ? { gender } : {}),
    ...(birthYear ? { birthYear } : {}),
    ...(subjectRole ? { subjectRole } : {}),
    ...(lifeStageContext ? { lifeStageContext } : {}),
    ...(timeHorizon ? { timeHorizon } : {}),
    inferredTopic,
    ...(secondaryTopic ? { secondaryTopic } : {}),
    ...(allTopics.length ? { allTopics } : {}),
    ...(liuyaoCategory ? { liuyaoCategory } : {}),
    ...(relative ? { liuyaoRelative: relative.relative as LiuyaoSixRelative, liuyaoRelativeReason: relative.reason } : {}),
    ...(qimenMatterIntent ? { qimenMatterIntent } : {}),
    ...(synastryRelationship ? { synastryRelationship } : {}),
  };
  if (PARSED_CONTEXT_CACHE.size >= PARSED_CONTEXT_CACHE_MAX) {
    PARSED_CONTEXT_CACHE.clear();
  }
  PARSED_CONTEXT_CACHE.set(trimmed, parsed);
  return cloneParsedContext(parsed);
}
