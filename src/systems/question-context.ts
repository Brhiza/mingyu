import data from './situation-digest/question-terms.json';
import type { SynastryRelationship } from './focus-presets';
import { NEGATED_CLAUSE_RE } from '../router-model/features';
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
  if (category === 'health' || category === 'house' || category === 'wealth' || category === 'career') return category;
}

export function parseQuestionContext(rawQuestion = ''): ParsedQuestionContext {
  const trimmed = rawQuestion.trim();
  const cleanQuestion = trimmed.replace(/\n*【(?:求测背景|求测人|现状与已知前提|期望目标与现实限制|补充背景|当前情况|当前状态|已知事实|期望结果|现实限制)】[\s\S]*$/u, '').trim();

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
  const semantic = semanticRaw
    .replace(NEGATED_CLAUSE_RE, ' ')
    .replace(/(?:(?<!看)不看|(?<!算)不算)[^，。；！？,\n]{0,14}/g, ' ')
    .replace(/(?:父母|爸妈|家里人)(?:记不清|不记得|早逝|没记住)/g, ' ');
  let semanticForTopic = semantic;
  if (/(?:只晓得|只知道|反推|倒推|生时|不确定几点)/.test(semanticForTopic)) {
    semanticForTopic = semanticForTopic.replace(/(?:出生证|身份证|户口本)丢了/g, ' ');
  }
  if (/(?:倒推|反推).{0,8}(?:八字|生辰|时辰|公历)|四柱反推/.test(semanticForTopic) && !/(?:顺便看|另外看|再看看)/.test(semanticForTopic)) {
    semanticForTopic = semanticForTopic.replace(/(?:高考落榜|高考|复读|毕业|车祸|骨折|住院|手术|创业赔光|离婚|结婚)/g, ' ');
  }

  const ranked = scoringRules.map((rule) => {
    let textForTier = semanticForTopic;
    let score = 0;
    for (let index = 0; index < rule.patterns.length; index++) {
      const pattern = rule.patterns[index];
      if (!pattern) continue;
      const matches = textForTier.match(pattern);
      if (matches?.length) {
        score += matches.length * weights[index];
        // Prevent lower-weight normal/weak substrings (e.g. 桃花 inside 烂桃花) from double-counting
        textForTier = textForTier.replace(pattern, ' ');
      }
    }
    score += rule.roles.includes(subjectRole ?? '') ? 4 : 0;
    return { ...rule, score };
  }).filter(({ score }) => score > 0).sort((a, b) => b.score - a.score);
  let primary: (typeof ranked)[number] | undefined = ranked[0];
  let secondary = ranked[1]?.score >= 2 ? ranked[1] : undefined;
  if (primary?.topic === 'decision' && secondary && secondary.score >= 2.2) [primary, secondary] = [secondary, primary];
  let inferredTopic: QuestionTopic = primary?.topic ?? 'general';
  const secondaryTopic = secondary?.topic;
  let liuyaoCategory = primary?.liuyao ?? secondary?.liuyao;
  let qimenMatterIntent = primary?.qimen ?? secondary?.qimen;

  const predictor = getMultiTaskPredictor();
  const neuralPred = predictor && cleanQuestion.trim() ? predictor(cleanQuestion) : undefined;
  if (neuralPred) {
    if (
      neuralPred.topic.top !== 'general' &&
      ((!primary && neuralPred.topic.confidence >= 0.50) ||
        ((primary?.score ?? 0) <= 2.2 && neuralPred.topic.confidence >= 0.72) ||
        (!subjectRole && (primary?.score ?? 0) <= 3.5 && neuralPred.topic.confidence >= 0.88) ||
        (primary &&
          neuralPred.topic.confidence >= 0.78 &&
          ranked.some((r) => r.topic === neuralPred.topic.top && primary.score - r.score <= 1.2)))
    ) {
      inferredTopic = neuralPred.topic.top;
      liuyaoCategory = TOPIC_TO_LIUYAO_CATEGORY[inferredTopic] ?? liuyaoCategory;
      qimenMatterIntent = TOPIC_TO_QIMEN_INTENT[inferredTopic] ?? qimenMatterIntent;
    } else if (
      neuralPred.topic.top === 'general' &&
      primary &&
      !subjectRole &&
      ((primary.score <= 2.2 && neuralPred.topic.confidence >= 0.85) ||
        (primary.score <= 3.0 && neuralPred.topic.confidence >= 0.93))
    ) {
      inferredTopic = 'general';
      liuyaoCategory = undefined;
      qimenMatterIntent = undefined;
    }
  }

  const rule = relativeRule(subjectRole, gender, inferredTopic, liuyaoCategory, cleanQuestion, semantic);
  const relative = rule ? data.relatives[rule] : undefined;
  const synastryRaw = tag('合盘场景') ?? tag('关系定位') ?? trimmed;
  const synastryText = synastryRaw
    .replace(NEGATED_CLAUSE_RE, ' ')
    .replace(/(?:(?<!看)不看|(?<!算)不算)[^，。；！？,\n]{0,14}/g, ' ');
  let synastryRelationship = synastryRules.find(({ pattern }) => pattern.test(synastryText))?.relationship;
  if (
    !synastryRelationship &&
    neuralPred &&
    neuralPred.relationship.top !== 'general' &&
    neuralPred.relationship.confidence >= 0.56 &&
    (neuralPred.interactionMode.top === 'two_person' || /合盘|合婚|双方|我们/.test(trimmed))
  ) {
    synastryRelationship = neuralPred.relationship.top as SynastryRelationship;
  }

  return {
    rawQuestion: trimmed,
    cleanQuestion,
    ...(gender ? { gender } : {}),
    ...(birthYear ? { birthYear } : {}),
    ...(subjectRole ? { subjectRole } : {}),
    ...(lifeStageContext ? { lifeStageContext } : {}),
    ...(timeHorizon ? { timeHorizon } : {}),
    inferredTopic,
    ...(secondaryTopic ? { secondaryTopic } : {}),
    ...(liuyaoCategory ? { liuyaoCategory } : {}),
    ...(relative ? { liuyaoRelative: relative.relative as LiuyaoSixRelative, liuyaoRelativeReason: relative.reason } : {}),
    ...(qimenMatterIntent ? { qimenMatterIntent } : {}),
    ...(synastryRelationship ? { synastryRelationship } : {}),
  };
}
