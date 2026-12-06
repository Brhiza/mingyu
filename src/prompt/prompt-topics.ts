import topicFocus from './topic-focus.json';
import { CARD_SIGN_METHODS, METHOD_FAMILY, type MethodFamily } from '../method-registry';
import type { Method } from '../schemas/index';
import type { QuestionTopic } from '../systems/question-context';

export type PromptSubjectMeta = {
  subMethod?: Method;
  instantType?: string;
};

function detectRandomDivinationKind(promptText: string): 'card-sign' | 'traditional' {
  if (/【(?:签面|签诗|签文|灵签|诸葛神数)】|塔罗|雷诺曼|正逆位/.test(promptText)) return 'card-sign';
  return 'traditional';
}

export function resolveRandomDivinationKind(promptText: string, meta?: PromptSubjectMeta): 'card-sign' | 'traditional' {
  if (meta?.subMethod) return CARD_SIGN_METHODS.has(meta.subMethod) ? 'card-sign' : 'traditional';
  return detectRandomDivinationKind(promptText);
}

function detectInstantKind(promptText: string): 'astro' | 'ziwei' | 'bazi' | 'mixed' {
  if (/西洋星盘|七政四余/.test(promptText)) return 'astro';
  if (/即时紫微/.test(promptText) && !/即时四柱/.test(promptText)) return 'ziwei';
  if (/即时四柱/.test(promptText) && !/即时紫微/.test(promptText)) return 'bazi';
  return 'mixed';
}

export function resolveInstantKind(promptText: string, meta?: PromptSubjectMeta): 'astro' | 'ziwei' | 'bazi' | 'mixed' {
  const type = meta?.instantType;
  if (type === 'astrolabe' || type === 'qizheng') return 'astro';
  if (type === 'ziwei') return 'ziwei';
  if (type === 'bazi') return 'bazi';
  if (type === 'bazi-ziwei' || type === 'both') return 'mixed';
  return detectInstantKind(promptText);
}

type TopicFocus = Partial<Record<QuestionTopic, string>>;

function fallbackTopicFocus(core: string): TopicFocus {
  return {
    shiye: `事业焦点：紧扣${core}，说明推进顺逆、合作阻力与发力重点。`,
    caifu: `财运焦点：紧扣${core}，区分稳妥收益与冲动破耗风险。`,
    ganqing: `感情焦点：紧扣${core}，直指双方互动节奏、核心卡点与改善契机。`,
    academic: `学业考试焦点：紧扣${core}，直指备考状态与临场发挥关键。`,
    house: `家宅置业焦点：紧扣${core}，评估居住安稳度与搬迁置业节奏。`,
    guaishen: `身心焦点：紧扣${core}，提示精力与作息调节重点（不适请及时就医）。`,
    travel: `出行焦点：紧扣${core}，提示行程顺逆与途中需留意的节点。`,
    lost: `失物/寻人焦点：紧扣${core}与方位物象线索，给出具体排查方向。`,
    litigation: `诉讼纠纷焦点：紧扣${core}与主客强弱，直指双方优劣势与应对重点。`,
    family: `家庭亲子焦点：紧扣${core}与六亲互动线索，梳理长幼沟通与照护重点。`,
    social: `人际协作焦点：紧扣${core}与外应助力，辨别贵人助力与口舌消耗边界。`,
    decision: `抉择取舍焦点：紧扣${core}对照两套选项利弊，给出稳妥先试一步的标准。`,
  };
}

function renTopicFocus(core: string, house: string): TopicFocus {
  return {
    shiye: `事业焦点：紧扣${core}与官鬼/贵人状态，说明推进节奏、贵人助力与合作阻力。`,
    caifu: `财运焦点：紧扣${core}与财爻/青龙/玄武信号，区分真实收益与虚耗防骗风险。`,
    ganqing: `感情焦点：紧扣${core}与日辰/六合/主客互动，直指双方真实态度与沟通卡点。`,
    academic: `学业考试焦点：紧扣${core}与父母文书/朱雀/贵人，直指备考与临场发挥关键。`,
    guaishen: `身心焦点：紧扣${core}与官鬼/白虎生克，仅作传统节律参考（身体不适请及时就医）。`,
    travel: `出行焦点：紧扣${core}与驿马/行程动静，提示途中顺逆与延误信号。`,
    lost: `失物/寻人焦点：紧扣${core}指向的方位、藏伏与动静线索，给出具体排查方向。`,
    litigation: `诉讼纠纷焦点：紧扣${core}与主客强弱、朱雀/玄武/贵人，直指双方态势与化解点。`,
    house: house,
  };
}

const GENERIC_TOPIC_FOCUS = fallbackTopicFocus('主客生克、核心动变与应期线索');
const CARD_TOPIC_FOCUS: TopicFocus = topicFocus.CARD_TOPIC_FOCUS;

const INSTANT_CORES = topicFocus.INSTANT_CORES;
const INSTANT_TOPIC_LABELS: TopicFocus = topicFocus.INSTANT_TOPIC_LABELS;

const TOPIC_FOCUS: Record<MethodFamily, TopicFocus> = {
  ...topicFocus.methods,
  'chinese-cards': CARD_TOPIC_FOCUS,
  meihua: fallbackTopicFocus('体用生克、主互变卦象与动爻辞'),
  liuren: renTopicFocus('四课三传、类神与天将',
    '家宅置业焦点：紧扣四课三传、类神与天将与宅支/人宅生克，分析居住环境与置业取舍。'),
  jinkoujue: renTopicFocus('四位生克、发用与五动三动',
    '家宅置业焦点：紧扣四位生克、发用与五动三动及地分、用爻强弱与人宅生克，分析居住环境与置业取舍。'),
  xiaoliuren: fallbackTopicFocus('月日时三宫递进与体用生克'),
  taiyi: fallbackTopicFocus('主客定算、三门五将与十六神职司'),
  'card-sign': CARD_TOPIC_FOCUS,
  'random-divination': GENERIC_TOPIC_FOCUS,
  'number-energy': CARD_TOPIC_FOCUS,
};

export function getTopicFocusRule(method: Method, topic: QuestionTopic, promptText = '', meta?: PromptSubjectMeta): string {
  const family = METHOD_FAMILY[method];
  if (family === 'instant') {
    const label = INSTANT_TOPIC_LABELS[topic];
    const instantCore = INSTANT_CORES[resolveInstantKind(promptText, meta)];
    return label ? `${label}：紧扣${instantCore}推演当下所问事项的近期走势与主客互动，严禁套用本命夫妻宫或虚构个人大运、流年岁限。` : '';
  }
  const rules = family === 'random-divination' && resolveRandomDivinationKind(promptText, meta) === 'card-sign'
    ? CARD_TOPIC_FOCUS
    : TOPIC_FOCUS[family];
  return (rules ?? GENERIC_TOPIC_FOCUS)[topic] ?? '';
}

export const SECONDARY_TOPIC_HINT: TopicFocus = topicFocus.SECONDARY_TOPIC_HINT;
