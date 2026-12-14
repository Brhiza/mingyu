import topicFocus from './topic-focus.json';
import { CARD_SIGN_METHODS, METHOD_FAMILY, SYNASTRY_METHODS, type MethodFamily } from '../method-registry';
import type { Method } from '../schemas/index';
import type { QuestionTopic } from '../systems/question-context';

export type PromptSubjectMeta = {
  subMethod?: Method;
  instantType?: string;
  hasTiming?: boolean;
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

const NATAL_TOPIC_FOCUS: Partial<Record<MethodFamily, TopicFocus>> = topicFocus.natal;

function fallbackTopicFocus(core: string): TopicFocus {
  return {
    shiye: `事业焦点：紧扣${core}，直断顺逆、阻力与发力重点。`,
    caifu: `财运焦点：紧扣${core}，区分稳妥收益与破耗风险。`,
    ganqing: `感情焦点：紧扣${core}，直指互动节奏、卡点与改善契机。`,
    academic: `学业考试焦点：紧扣${core}，直指备考与临场发挥关键。`,
    house: `家宅置业焦点：紧扣${core}，评估居住安稳度与置业节奏。`,
    guaishen: `身心焦点：紧扣${core}，提示精力作息调养重点。`,
    travel: `出行焦点：紧扣${core}，提示行程顺逆与留意节点。`,
    lost: `失物/寻人焦点：紧扣${core}与方位物象线索，给排查方向。`,
    litigation: `诉讼纠纷焦点：紧扣${core}与主客强弱，明辨优劣与应对。`,
    family: `家庭亲子焦点：紧扣${core}与六亲线索，梳理沟通照护重点。`,
    social: `人际协作焦点：紧扣${core}，辨别贵人助力与消耗边界。`,
    decision: `抉择取舍焦点：紧扣${core}对比选项利弊，给稳妥试错标准。`,
  };
}

function renTopicFocus(core: string, house: string): TopicFocus {
  return {
    shiye: `事业焦点：紧扣${core}与官鬼/贵人，明辨推进与合作阻力。`,
    caifu: `财运焦点：紧扣${core}与妻财（财神）/青龙/玄武，辨实利与虚耗防骗。`,
    ganqing: `感情焦点：紧扣${core}与日辰/六合互动，直指态度与卡点。`,
    academic: `学业考试焦点：紧扣${core}与父母文书/朱雀/贵人，断备考发挥。`,
    guaishen: `身心焦点：紧扣${core}与官鬼/白虎生克，作节律参考。`,
    travel: `出行焦点：紧扣${core}与驿马动静，提示途中顺逆与延误。`,
    lost: `失物/寻人焦点：紧扣${core}的方位、藏伏与动静给排查方向。`,
    litigation: `诉讼纠纷焦点：紧扣${core}与主客、朱雀/玄武/贵人，断化解点。`,
    house: house,
  };
}

const GENERIC_TOPIC_FOCUS = fallbackTopicFocus('主客生克与关键动变');
const CARD_TOPIC_FOCUS: TopicFocus = topicFocus.CARD_TOPIC_FOCUS;

const INSTANT_CORES = topicFocus.INSTANT_CORES;
const INSTANT_TOPIC_LABELS: TopicFocus = topicFocus.INSTANT_TOPIC_LABELS;

const TOPIC_FOCUS: Record<MethodFamily, TopicFocus> = {
  ...topicFocus.methods,
  'chinese-cards': CARD_TOPIC_FOCUS,
  meihua: fallbackTopicFocus('体用生克、变卦与动爻'),
  liuren: renTopicFocus('类神与天将',
    '家宅置业焦点：紧扣类神、天将与宅支/人宅生克，评估居住与置业。'),
  jinkoujue: renTopicFocus('发用与五动三动',
    '家宅置业焦点：紧扣发用、地分、用爻与人宅生克，评估居住与置业。'),
  xiaoliuren: fallbackTopicFocus('三宫体用生克'),
  taiyi: fallbackTopicFocus('主客算与将神'),
  'card-sign': CARD_TOPIC_FOCUS,
  'random-divination': GENERIC_TOPIC_FOCUS,
  'number-energy': CARD_TOPIC_FOCUS,
};

export function getTopicFocusRule(
  method: Method,
  topic: QuestionTopic,
  promptText = '',
  meta?: PromptSubjectMeta,
  question = '',
): string {
  if (SYNASTRY_METHODS.has(method)) {
    const labelMap: Partial<Record<QuestionTopic, string>> = {
      ganqing: '感情焦点',
      shiye: '合作事业焦点',
      caifu: '合伙财务焦点',
      house: '同居置业焦点',
      decision: '共同抉择焦点',
      travel: '异地迁移焦点',
      family: '家庭协同焦点',
      social: '人际协作焦点',
      litigation: '合议权责焦点',
      academic: '协同考运焦点',
      guaishen: '双方节奏调养焦点',
    };
    const label = labelMap[topic] ?? '合盘互动焦点';
    if (method === 'bazi-synastry') {
      if (topic === 'ganqing') {
        const hasGender = /乾造|坤造/.test(promptText);
        return hasGender
          ? '感情焦点：看双方夫妻宫、配偶星（男财女官杀）及跨盘合冲互补，直指相处模式，避免宿命恐吓。'
          : '感情焦点：看双方夫妻宫、日柱互动与跨盘合冲互补，直指相处模式，避免宿命恐吓。';
      }
      if (topic === 'shiye' || topic === 'caifu') {
        return `${label}：结合双方日主喜忌互补、比劫/财官制衡${meta?.hasTiming === false ? '' : '及共同目标岁运引动'}，辨权责分工与利益风控，避免宿命恐吓。`;
      }
      return `${label}：结合双方原局结构、跨盘合冲互补${meta?.hasTiming === false ? '' : '与目标流年互动'}直指相处与协作重点，避免宿命恐吓。`;
    }
    if (method === 'ziwei-synastry') {
      if (topic === 'ganqing') {
        return '感情焦点：看双方夫妻、福德宫及跨盘四化飞星，直指相处模式与矛盾，避免宿命恐吓。';
      }
      if (topic === 'decision' || topic === 'house' || topic === 'travel') {
        return `${label}：看双方命身、夫妻、迁移与田宅宫及跨盘飞禄飞忌${meta?.hasTiming === false ? '' : '/流运叠宫'}，评估同城定居或共同迁徙契机，避免宿命恐吓。`;
      }
      return `${label}：看双方命官财迁与跨盘飞星四化，直指协作契合与制衡边界，避免宿命恐吓。`;
    }
    if (method === 'astrolabe-synastry') {
      if (topic === 'ganqing') {
        return '感情焦点：看双方第 7 宫、金月火及跨盘相位与互容，明需求差异与磨合。';
      }
      return `${label}：看双方轴线、关键落宫、跨盘相位与互容，明协作需求差异与磨合边界。`;
    }
    return `${label}：紧扣双方跨盘互动依据直答当前问题，避免宿命恐吓。`;
  }
  if (method === 'fortune') {
    const scopeLabel = /【本月|月运|综合月运/.test(promptText) ? '当月' : /【本年|年运|综合年运/.test(promptText) ? '当年' : '当日/近期';
    switch (topic) {
      case 'caifu':
        return `财运焦点：围绕${scopeLabel}收支、偏财机遇与签约/支出破耗边界，分体系拆解依据与避坑动作。`;
      case 'shiye':
        return `事业焦点：围绕${scopeLabel}工作推进、签约协作与关键阻力，分体系拆解依据与应对。`;
      case 'ganqing':
        return `感情焦点：围绕${scopeLabel}沟通状态、关系张力与避坑时段，分体系拆解依据与相处建议。`;
      case 'decision':
        return `抉择焦点：围绕${scopeLabel}关键节点、利弊权重与阻滞风险，分体系拆解审慎动作。`;
      default:
        break;
    }
  }
  const family = METHOD_FAMILY[method];
  if (family === 'instant') {
    const label = INSTANT_TOPIC_LABELS[topic];
    const instantCore = INSTANT_CORES[resolveInstantKind(promptText, meta)];
    return label ? `${label}：紧扣${instantCore}断当下走势，禁套个人本命宫或虚构岁运。` : '';
  }
  const rules = family === 'random-divination' && resolveRandomDivinationKind(promptText, meta) === 'card-sign'
    ? CARD_TOPIC_FOCUS
    : TOPIC_FOCUS[family];
  const natalRule = meta?.hasTiming === false ? NATAL_TOPIC_FOCUS[family]?.[topic] : undefined;
  let rule = natalRule ?? (rules ?? GENERIC_TOPIC_FOCUS)[topic] ?? '';
  const topicSearchText = question ? `${question}\n${promptText}` : promptText;
  if (method === 'qimen' && rule) {
    if (/(?:签约|合同|协议|代理|授权|并购|股权)/u.test(topicSearchText)) {
      return '签约/合作焦点：紧扣六合（合作）、景门/丁奇（条款文书）、生门（收益）、庚金（阻隔）与日时生克。';
    }
    const hasYearMing = /年命[：:]|出生年[：:]|生年/.test(promptText);
    if (!hasYearMing) rule = rule.replace(/年命\/日干/g, '日干与时干');
  }
  if (method === 'liuyao' && topic === 'caifu' && /(?:回款|讨债|应收|借款|尾款|欠款|催收|货款|账款|合同|验收)/u.test(topicSearchText)) {
    return '应收/回款焦点：紧扣妻财（回款/资金）、应爻（对方/履约）与父母（合同/验收）强弱空破与动变线索。';
  }
  if (method === 'liuren' && /(?:薪资|薪酬|薪水|谈薪|待遇|底薪|年薪|加薪|涨薪|offer|录用)/iu.test(topicSearchText)) {
    return '薪资与录用焦点：紧扣妻财（期望薪资）、日禄（俸禄实落）、官鬼（用人方/定岗权责）、父母（录用文书）、六合（签约）、贵人（终面决策）及朱雀（通知），核查空亡、刑冲与月令旺衰。';
  }
  if (method === 'horary' && /(?:合规|审批|审查|复议|资质|备案|执照|许可证)/u.test(topicSearchText)) {
    const hasSub = /子公司|派生|分支|附属/u.test(topicSearchText);
    return `审批/合规焦点：紧扣 1 宫主（问卜方）、${hasSub ? '5 宫主（子公司/派生实体）、' : ''}9 宫（海外/法规）、10 宫（审批机构）与 4 宫（终局结果）强弱与接纳阻断（一律本宫直断，严禁自行转宫）。`;
  }
  if (family === 'vedic' && (topic === 'shiye' || topic === 'caifu')
    && /(?:合作|合伙)/u.test(topicSearchText) && /(?:亲密|伴侣|配偶|感情|婚姻|财务|资金|分红)/u.test(topicSearchText)) {
    return '合作财务与亲密关系焦点：紧扣 D1 第 7 宫与 7 宫主（伴侣/合作契约）、第 2/8/11 宫（共同财务与收益）、金星与木星状态，结合 D9 九分盘第7宫/金木状态与大运/过境节点评估。';
  }
  if (family === 'western-astro' && !SYNASTRY_METHODS.has(method) && rule && (promptText || question)) {
    if (!/【(?:行运快照|推运参考)】/.test(promptText)) {
      rule = rule
        .replace(/、(?:与)?(?:相关行运|事业行运)|与(?:相关行运|事业行运)/g, '与小限年主（未附行运快照不推演行运）')
        .replace(/与行运重心/g, '与小限年主重心');
    }
    if (topic === 'shiye' && !/(?:木星与土星|土星与木星)/.test(promptText)) {
      rule = rule.replace(/土木相位/g, '核心事业相位');
    } else if (topic === 'caifu' && !/(?:金星与木星|木星与金星)/.test(promptText)) {
      rule = rule.replace(/金木相位/g, '核心财富相位');
    }
    if (meta?.hasTiming !== false && method === 'astrolabe' && /(?:搬迁|迁居|移居|外迁|换城市|海外|出国|定居|落户|跨省|换地)/u.test(topicSearchText)) {
      rule += '；涉及迁居/异地时须兼看第4宫（家宅根基）与第9宫（远行迁移），返照暂按已算出生地基准解读，若实际移居异地须提示补目标城市由引擎重算返照地四轴，模型不自行估算。';
    }
  }
  return rule;
}

export const SECONDARY_TOPIC_HINT: TopicFocus = topicFocus.SECONDARY_TOPIC_HINT;
