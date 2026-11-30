import { joinPromptQuestion, movePromptQuestionToEnd, splitPromptQuestion } from './prompt-question';
import type { Method } from './schema';
import {
  ASTROLOGY_METHODS,
  BAZI_METHODS,
  CARD_SIGN_METHODS,
  FENGSHUI_METHODS,
  HORARY_METHODS,
  HUMAN_DESIGN_METHODS,
  MAYA_METHODS,
  NON_CLASSICS_METHODS,
  RUNES_METHODS,
  MACRO_LUCK_METHODS,
  MULTI_NATAL_METHODS,
  NAMING_METHODS,
  QIZHENG_METHODS,
  RANGE_COMPARE_METHODS,
  REFERENCE_LOOKUP_METHODS,
  SUYAO_METHODS,
  SYNASTRY_METHODS,
  TRADITIONAL_DIVINATION_METHODS,
  VEDIC_METHODS,
  WESTERN_ASTRO_METHODS,
  ZIWEI_METHODS,
} from './method-registry';
import { getYearSixtyCycle } from './systems/ganzhi-foundation';
import { parseQuestionContext, type QuestionTopic } from './systems/question-context';

const GUIDANCE_HEADER = '【解读与交付契约】';
const TOP_ANCHOR_HEADER = '【顶部任务锚点】';
const LONG_PROMPT_ANCHOR_THRESHOLD = 1600;

export type PromptReplyStyle = 'standard' | 'concise' | 'deep';

export interface PromptGuidanceOptions {
  enableContract?: boolean;
  replyStyle?: PromptReplyStyle;
  topTaskAnchor?: boolean;
  customFramework?: string;
}

type PromptGuidanceProvider = () => PromptGuidanceOptions | undefined;
let defaultGuidanceProvider: PromptGuidanceProvider | null = null;

/** 供浏览器设置模块注册全局提示词偏好；Node/Worker 无状态环境默认不注册。 */
export function setDefaultPromptGuidanceProvider(provider: PromptGuidanceProvider | null): void {
  defaultGuidanceProvider = provider;
}

function detectInstantKind(promptText: string): 'astro' | 'ziwei' | 'bazi' | 'mixed' {
  if (/西洋星盘|七政四余/.test(promptText)) return 'astro';
  if (/即时紫微/.test(promptText) && !/即时四柱/.test(promptText)) return 'ziwei';
  if (/即时四柱/.test(promptText) && !/即时紫微/.test(promptText)) return 'bazi';
  return 'mixed';
}

function detectRandomDivinationKind(promptText: string): 'card-sign' | 'traditional' {
  if (/【(?:签面|签诗|签文|灵签|黄大仙|诸葛神数)】|塔罗|雷诺曼|正逆位/.test(promptText)) return 'card-sign';
  return 'traditional';
}

function getEvidenceFocus(method: Method, promptText: string): string {
  if (method === 'bazi-reverse') return '四柱结构与反推得到的候选出生范围';
  if (method === 'qimen-lifetime') return '九宫门星神、盘面格局、候选宫间关系与反证条件';
  if (method === 'instant') {
    const kind = detectInstantKind(promptText);
    if (kind === 'astro') return '即时星体落宫与相位/吊照（区分即时盘与出生盘）';
    if (kind === 'ziwei') return '即时紫微命身宫位与起盘四化（不虚构个人岁限）';
    if (kind === 'bazi') return '即时四柱干支强弱与刑冲合害（不虚构个人大运）';
    return '即时四柱干支与紫微命身宫四化（区分即时盘与个人出生盘）';
  }
  if (method === 'random-divination') {
    if (detectRandomDivinationKind(promptText) === 'card-sign') {
      return '实际牌序、牌位、正逆位或签诗原文';
    }
    if (/【九宫】|奇门/.test(promptText)) return '日干/时干/事项用神落宫、九宫门星神格局、宫间生克与反证/应期条件';
    if (/【逐爻与伏神】|六爻/.test(promptText)) return '世应/用神、动变旺衰、空破墓伏、反证与应期条件';
    if (/【四课取传】|大六壬/.test(promptText)) return '天地盘、四课三传、类神与天将、课体反证与应期条件';
    if (/【四位】|金口诀/.test(promptText)) return '地分/将神/贵神/人元四位生克、发用与五动三动';
    return '主客生克、关键动变、反证与应期条件';
  }
  if (BAZI_METHODS.has(method)) return '四柱、月令旺衰、格局成败、调候、神煞与岁运';
  if (ZIWEI_METHODS.has(method)) return '命财官迁及主题宫星曜、本命格局、四化与运限';
  if (MULTI_NATAL_METHODS.has(method)) {
    return hasExactBaziZiweiCrossBalance(method, promptText)
      ? '各已算体系的独立盘面事实、规则命中、适用阶段、缺失输入，以及上方已提供的同确切出生时刻八字×紫微结构化互证'
      : '各已算体系的独立盘面事实、本体系规则命中、适用阶段与缺失输入';
  }
  if (WESTERN_ASTRO_METHODS.has(method)) return '上升/日月与命主星、行星落座落宫、核心相位格局与推运';
  if (QIZHENG_METHODS.has(method)) return '昼夜生与命度主、十一曜落宫度、恩用仇难、吊照与行限流曜';
  if (VEDIC_METHODS.has(method)) return '恒星黄道整宫（D1/D9/D10）、27 星宿、古典 Yoga 格局与 Vimshottari 大运';
  if (SUYAO_METHODS.has(method)) return '本命星宿（农历查表与恒星真宿双口径）及三九秘法主客与近中远距离';
  if (HORARY_METHODS.has(method)) return '审盘警示与合根性、1 宫主与事体主星尊贵分、月亮空亡与入出相、互容接纳与光线传递';
  if (ASTROLOGY_METHODS.has(method)) return '星体落座落宫、核心相位与行运';
  if (HUMAN_DESIGN_METHODS.has(method)) return '类型、策略、内在权威、已定义通道/中心及 13 星激活闸门';
  if (MAYA_METHODS.has(method)) return '主印记 Kin、太阳图腾与银河音调、波符、五方神谕及可选合盘 Kin';
  if (RUNES_METHODS.has(method)) return '已抽卢恩符文、牌位职责、正逆位（与对称无逆位警示）及埃特元素分布';
  if (method === 'liuyao') return '世应/用神、动变旺衰、空破墓伏、反证与应期条件';
  if (method === 'qimen') return '日干/时干/事项用神落宫、九宫门星神格局、宫间生克、反证与应期条件';
  if (method === 'liuren') return '天地盘、四课三传、类神与天将、课体反证与应期条件';
  if (method === 'jinkoujue') return '地分/将神/贵神/人元四位生克、发用、五动三动与反证条件';
  if (method === 'meihua') return '体用生克、主互变卦象与动爻辞';
  if (method === 'xiaoliuren') return '月日时三宫落点与体用生克';
  if (method === 'taiyi') return '主客定算、三门五将与十六神职司';
  if (method === 'sanshan-shengbei') return '巾山/明山/独山/巡境四筶本局、笑杯活眼复掷之局、营盘策略与界石候气';
  if (TRADITIONAL_DIVINATION_METHODS.has(method)) return '核心用神、动变生克与反证/应期条件';
  if (method === 'tarot') return '实际牌序、牌位、正逆位与牌面核心意象';
  if (method === 'lenormand') return '实际牌面与生活化日常线索（单牌不强行脑补邻牌）';
  if (CARD_SIGN_METHODS.has(method)) return '签诗原文意象与对应事项提示';
  if (method === 'number-energy') return '八星组合走势、0/5 位置与数理特征';
  if (method === 'almanac') return '优选日与可用吉时、忌用时辰及冲煞避忌';
  if (method === 'bazhai') return '命卦与宅向对照、坐山误差安全交集方位';
  if (method === 'xuankong') return '原盘山向旺衰、组合煞气与流年飞星吉凶';
  if (method === 'residential') return '八宅命宅与玄空飞星交集吉位及重煞避忌';
  if (NAMING_METHODS.has(method)) return '字义、音律、字形笔画、重名谐音与五行参考';
  return '上方引擎返回的精确历法、经文、字库或周期事实';
}

function hasUncertainTimeSignal(method: Method, promptText: string): boolean {
  if (method === 'astrolabe-range' || method === 'qizheng-range') return true;
  if (method === 'bazi-reverse') return /候选\s*(?:[2-9]|\d{2,})|候选范围[^\n]*(?:[2-9]|\d{2,})/.test(promptText);
  return /(?:【区间分支\s*1】|【分支\s*1】|【稳定与候选】|【候选时段|【出生时间交集】|【合参出生候选\s*\d+】|该区间并非确定出生时刻|不能将任一候选当作确定出生时刻|出生时段未定|当前出生时刻未锁定单一确切瞬时)/.test(
    promptText,
  );
}

/**
 * 仅当调用方已真实生成并传入“同一确切出生时刻且八字、紫微均已计算”的 crossSystemBalance 结构化证据时返回 true。
 * 未知时辰、候选区间、命录未含紫微、运势或即时盘均返回 false。
 */
function hasExactBaziZiweiCrossBalance(method: Method, promptText: string): boolean {
  if (method !== 'bazi-ziwei' && method !== 'minglu') return false;
  if (hasUncertainTimeSignal(method, promptText)) return false;
  if (promptText.includes('［因输入不足无法比较］')) return false;
  if (promptText.includes('按各出生候选分别核验')) return false;
  const hasSection =
    promptText.includes('【八字×紫微专用结构化互证（同确切出生时刻）】')
    || promptText.includes('【跨体系同向共振与分歧制衡】');
  const hasStructuredEvidence =
    promptText.includes('资料状态：complete')
    || promptText.includes('［相互印证/同向共振')
    || promptText.includes('［冲突/分歧制衡')
    || promptText.includes('［互补线索');
  return hasSection && hasStructuredEvidence;
}

function getScenarioRule(method: Method, promptText: string): string {
  if (SYNASTRY_METHODS.has(method)) {
    return '双盘对照：先简述双方底色再析跨盘互动；若含多候选，分别说明差异，不私自选盘。';
  }
  const isMultiNatalOrMixedInstant =
    MULTI_NATAL_METHODS.has(method) || (method === 'instant' && detectInstantKind(promptText) === 'mixed');
  if (isMultiNatalOrMixedInstant) {
    if (hasUncertainTimeSignal(method, promptText)) {
      return '多候选考时与多体系边界：严禁私自选盘，未知时辰不得从候选盘挑一个凑互证；须先按已算体系分述候选共同特征、分化点、适用阶段与缺失输入，跨体系标明“无法比较/依据不足”，再引导提供 2–3 件过往大事年份定盘（宝宝/青少年跳过考时）。';
    }
    if (method === 'fortune') {
      return '运势多体系边界：上方各维与综合分为引擎既定参考，请按体系分别拆解具体成因、助力与避坑点；禁止自创跨体系术语映射或另行合成新分数，无直接对比依据处明确“依据不足/无法比较”。';
    }
    if (hasExactBaziZiweiCrossBalance(method, promptText)) {
      return '多体系证据边界：先按已算体系分述盘面事实、规则命中、适用阶段与缺失输入；禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数，仅可复述上方同确切出生时刻八字×紫微专用结构化互证及其反证与成立条件，其余维度一律标明“无法比较/依据不足”。';
    }
    return '多体系证据边界：先按已算体系分述盘面事实、规则命中、适用阶段与缺失输入；禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数；本次未提供同确切出生时刻八字×紫微专用结构化互证，跨体系维度一律标明“无法比较/依据不足”并分述。';
  }
  if (
    BAZI_METHODS.has(method)
    || ZIWEI_METHODS.has(method)
    || ASTROLOGY_METHODS.has(method)
    || method === 'bazi-reverse'
    || method === 'qimen-lifetime'
  ) {
    if (hasUncertainTimeSignal(method, promptText)) {
      return '多候选考时：不私自选盘；先分出「各候选共同稳定特征」与「因时辰而异的差异点」，再引导提供 2–3 件过往大事年份定盘（宝宝/青少年跳过考时）。';
    }
    if (BAZI_METHODS.has(method)) {
      return '断事顺序：先定原局强弱、月令格局与体用喜忌 → 次看原局干支刑冲合害 → 再叠大运定阶段基调与流年引动；神煞仅作辅佐，不单凭神煞定吉凶。';
    }
    if (ZIWEI_METHODS.has(method)) {
      return '断事顺序：先定命身宫及三方四正庙陷格局 → 次追生年与飞星四化流向 → 再依本命→大限→流年叠宫推演，不单星孤断。';
    }
    if (QIZHENG_METHODS.has(method)) {
      return '体系隔离与断法：先定昼夜生与命度主，再辨恩用仇难、十干化曜与吊照行限；不混入现代三王星或西洋心理占星词汇。';
    }
    if (WESTERN_ASTRO_METHODS.has(method)) {
      return '体系隔离与断法：先定上升、日月与命主星配置，再辨宫位、相位结构与行运；不混入中式神煞、十神或紫微四化术语。';
    }
    if (VEDIC_METHODS.has(method)) {
      return '体系隔离与断法：严格依据恒星黄道整宫制（D1/D9/D10）、27 星宿及 Vimshottari 大运推演；不把西洋回归黄道星座或中式十神套入印占。';
    }
    if (SUYAO_METHODS.has(method)) {
      return '体系隔离与断法：区分《宿曜经》农历查表宿与恒星月亮真宿双口径；双人合参分辨主客角色（如安/坏、荣/亲）与近中远距离，不制造宿命恐吓。';
    }
    if (HORARY_METHODS.has(method)) {
      return '审盘与断法：先核审盘警示、合根性与月亮空亡，再辨 1 宫主与事体主星尊贵分、入出相、光线传递与互容接纳；仅用古典七星，不混入三王星或中式术语。';
    }
    return '';
  }
  if (HUMAN_DESIGN_METHODS.has(method)) {
    return '体系隔离与断法：严格按热带黄道、设计 -88° 回溯、类型策略、内在权威、已定义通道与开放中心制约机制解读；不混入中式八字/紫微术语。';
  }
  if (MAYA_METHODS.has(method)) {
    return '体系隔离与断法：紧扣主印记 Kin、太阳图腾与银河音调、波符节奏及五方神谕（指引/支持/挑战/隐藏）；不套用五行生克或星盘宫位。';
  }
  if (TRADITIONAL_DIVINATION_METHODS.has(method) || method === 'random-divination') {
    return '一事一占：紧扣所问主体与当前盘面；应期只按已列条件判断，缺依据时改为提示关键观察节点；追问沿用原盘不重起。';
  }
  if (method === 'lenormand') {
    return '写实直断：雷诺曼为写实事件符号，无正逆位概念，用生活化大白话直断当下线索，不套用塔罗心理原型或灵性套话；追问沿用原盘不重抽。';
  }
  if (RUNES_METHODS.has(method)) {
    return '符意直解：紧扣已抽古弗萨克卢恩符文原义、埃特元素结构与正逆位（对称符文无逆位，可参默克位警示），不虚构未抽符文；追问沿用原符阵不重抽。';
  }
  if (CARD_SIGN_METHODS.has(method) || method === 'number-energy') {
    return '温和直白：用生活化语言解读当下处境与心理盲区，不堆砌学术审查腔或免责话术；追问沿用原盘不重抽。';
  }
  if (method === 'almanac') {
    return '择日取舍：结合同日宜忌冲突直接给出折中优选与取舍理由。';
  }
  if (FENGSHUI_METHODS.has(method)) {
    return '方位落地：先辨大门、主卧、灶位核心权重，理气结合采光、门路与形煞；有坐向误差或方位冲突时优先提取共同安全吉位、避开二五/五二重煞，再点出需复测方位。';
  }
  if (NAMING_METHODS.has(method)) {
    return '起名实用：不用单姓天格吉凶吓唬家长；评估字义气质、简体书写难度、重名度风险，并提醒用普通话/方言连读排查谐音及长辈避讳。';
  }
  return '';
}

function getTopicFocusRule(method: Method, topic: QuestionTopic, promptText = ''): string {
  if (method === 'wuyun-liuqi') {
    return topic === 'guaishen'
      ? '身心调养焦点：先定岁运、司天在泉与客主加临气候主势，再转译为现代温燥寒湿体感与大众作息调养建议（不替代医学诊疗）。'
      : '';
  }
  if (
    topic === 'general'
    || NAMING_METHODS.has(method)
    || FENGSHUI_METHODS.has(method)
    || REFERENCE_LOOKUP_METHODS.has(method)
    || MACRO_LUCK_METHODS.has(method)
    || RANGE_COMPARE_METHODS.has(method)
    || method === 'almanac'
  ) {
    return '';
  }

  if (method === 'instant') {
    const kind = detectInstantKind(promptText);
    const instantCore =
      kind === 'astro'
        ? '当前即时星体落宫、相位/吊照与当下气象'
        : kind === 'ziwei'
          ? '当前即时紫微命身落宫与起盘四化态势'
          : kind === 'bazi'
            ? '当前即时四柱干支生克、旺衰与刑冲合害'
            : '当前即时四柱干支与即时紫微落宫态势';
    const instantLabel: Partial<Record<QuestionTopic, string>> = {
      shiye: '事业焦点',
      caifu: '财运焦点',
      ganqing: '感情焦点',
      academic: '学业考试焦点',
      house: '家宅置业焦点',
      guaishen: '身心焦点',
      travel: '出行焦点',
      lost: '寻物线索焦点',
      litigation: '是非纠纷焦点',
      family: '家庭亲子焦点',
      social: '人际协作焦点',
      decision: '抉择取舍焦点',
    };
    const label = instantLabel[topic];
    if (!label) return '';
    return `${label}：紧扣${instantCore}推演当下所问事项的近期走势与主客互动，严禁套用本命夫妻宫或虚构个人大运、流年岁限。`;
  }

  const effectiveMethod: Method = method;

  const isCardOrNumber =
    CARD_SIGN_METHODS.has(effectiveMethod)
    || effectiveMethod === 'number-energy'
    || (effectiveMethod === 'random-divination' && detectRandomDivinationKind(promptText) === 'card-sign');

  if (isCardOrNumber) {
    switch (topic) {
      case 'shiye':
        return '事业焦点：落到具体工作方向、合作沟通与近期推进节奏上，直接给可执行建议。';
      case 'caifu':
        return '财运焦点：落到收支管理、投入风险与守成发力点上，给出务实提醒。';
      case 'ganqing':
        return '感情焦点：聚焦双方真实沟通状态、情感需求与关系卡点，给温和可行的破冰或相处建议。';
      case 'academic':
        return '学业考试焦点：聚焦备考状态、心态调节与临场发挥关键。';
      case 'house':
        return '家宅置业焦点：落到居住舒心度、搬迁置业节奏与现实预算边界上，给出务实提醒。';
      case 'guaishen':
        return '身心焦点：聚焦近期情绪压力、精力消耗与作息调养节奏（仅作生活调适参考，不替代就医）。';
      case 'travel':
        return '出行焦点：聚焦行程节奏、沟通协调与途中备选预案提醒。';
      case 'lost':
        return '寻物线索焦点：结合牌面/签意中的环境特征给出具体排查方向。';
      case 'litigation':
        return '是非沟通焦点：聚焦双方立场、核心分歧与稳妥应对策略。';
      case 'family':
        return '家庭亲子焦点：聚焦家人情绪需求、分工边界与柔和沟通节奏。';
      case 'social':
        return '人际社交焦点：聚焦外界期待与个人边界，区分值得深交的助力与耗神关系。';
      case 'decision':
        return '抉择取舍焦点：拆解备选路径各自的现实收益、隐性代价与最稳妥试点动作。';
      default:
        return '';
    }
  }

  // 1. 八字体系（绝不混入紫微/西洋占星宫位词）
  if (BAZI_METHODS.has(effectiveMethod)) {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣月令格局、官杀/印星/食伤配置与岁运引动，明确适配方向、发力窗口与主要阻力。';
      case 'caifu':
        return '财运焦点：紧扣正偏财星根气、食伤生财、财库开合与比劫分合，区分稳健积累、阶段机会与破耗风险。';
      case 'ganqing':
        return '感情焦点：紧扣日支夫妻宫、配偶星（男看财星、女看官杀）、合冲刑害或双盘喜忌互补，直指相处模式与改善关键，避免宿命恐吓。';
      case 'academic':
        return '学业考试焦点：紧扣印星、食伤吐秀、文昌与考年岁运引动，直指备考节奏与发挥关键。';
      case 'house':
        return '家宅置业焦点：紧扣印星、财库、日支及岁运冲合动静，区分置业/搬迁时机与资金承压边界。';
      case 'guaishen':
        return '身心焦点：聚焦五行偏枯、寒暖燥湿失衡与刑冲刃杀象意，给出作息与节律调养提醒（不替代医学诊疗）。';
      case 'travel':
        return '出行焦点：结合驿马、四柱冲动与岁运方位象意，提示变动顺逆与注意事项。';
      case 'litigation':
        return '是非纠纷焦点：紧扣官杀刑冲、伤官见官与三刑六害岁运，提示合同边界与避险节点。';
      case 'family':
        return '家庭亲子焦点：紧扣年柱/月柱/时柱六亲位置与印比食伤旺衰，理清长辈照护、子女互动与家庭财务分工。';
      case 'social':
        return '人际贵人焦点：紧扣比劫助夺、天乙贵人及岁运刑合关系，辨别同辈竞合边界与靠谱助力来源。';
      case 'decision':
        return '抉择取舍焦点：紧扣日主喜忌、格局路径冲突与近期岁运承压点，给出两套选项各自的利弊与试错阈值。';
      default:
        return '';
    }
  }

  // 2. 紫微斗数体系（绝不混入八字十神/西洋十宫）
  if (ZIWEI_METHODS.has(effectiveMethod)) {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣官禄宫、迁移宫、命宫三方四正及四化飞入，明确适配路径、发力运限与阻力点。';
      case 'caifu':
        return '财运焦点：紧扣财帛宫、田宅宫（积蓄不动产）、兄弟宫（现金流）及禄忌流向，区分稳健积累与破耗风险。';
      case 'ganqing':
        return '感情焦点：紧扣夫妻宫、福德宫及跨盘生年/飞星四化，直指相处模式、核心矛盾与改善关键，避免宿命恐吓。';
      case 'academic':
        return '学业考试焦点：紧扣文昌文曲、化科落宫、官禄与命迁互动，直指备考节奏与发挥关键。';
      case 'house':
        return '家宅置业焦点：紧扣田宅宫星曜、禄忌引动及流年叠宫，分析置业搬迁时机与居家稳固度。';
      case 'guaishen':
        return '身心焦点：聚焦疾厄宫与福德宫煞忌冲照象意，给出作息、情绪与节律调养提醒（不替代医学诊疗）。';
      case 'travel':
        return '出行焦点：结合迁移宫、天马星及流运引动，提示外派、出行或换城市的顺逆节点。';
      case 'litigation':
        return '是非纠纷焦点：紧扣官禄宫、迁移宫、交友宫与四化煞忌冲照，提示沟通边界与稳妥应对节点。';
      case 'family':
        return '家庭亲子焦点：紧扣父母宫、子女宫、田宅宫星曜与四化流向，说明长幼关系照护与居家协同重点。';
      case 'social':
        return '人际贵人焦点：紧扣交友宫（奴仆宫）、迁移宫与魁钺辅弼会照，辨别合作助益与交际消耗。';
      case 'decision':
        return '抉择取舍焦点：紧扣命宫/身宫、迁移宫与当前大限四化冲合，对比守旧与外拓两路的顺逆代价。';
      default:
        return '';
    }
  }

  // 3. 西洋星盘体系（绝不混入中式十神/夫妻宫）
  if (WESTERN_ASTRO_METHODS.has(effectiveMethod)) {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣第十宫（MC 天顶）、第六宫、土星/木星相位与事业行运，明确适配方向与推进窗口。';
      case 'caifu':
        return '财运焦点：紧扣第二宫、第八宫、金星/木星相位及土星约束，区分主业积累、合作偏财与风险边界。';
      case 'ganqing':
        return '感情焦点：紧扣第七宫、金星、月亮、火星及跨盘相位/互溶，直指互动模式、需求差异与磨合建议。';
      case 'academic':
        return '学业考试焦点：紧扣第三宫、第九宫、水星状态与相关行运，直指学习节奏与临场发挥关键。';
      case 'house':
        return '家宅置业焦点：紧扣第四宫（IC 天底）、月亮与相关行运，分析居住变动、家庭安顿与置业节奏。';
      case 'guaishen':
        return '身心焦点：聚焦第六宫、第十二宫及紧张相位压力源，给出作息与情绪减压提醒（不替代医学诊疗）。';
      case 'travel':
        return '出行焦点：结合第九宫、第三宫及木星/水星行运，提示远行、外派或迁移的顺逆节点。';
      case 'litigation':
        return '是非纠纷焦点：紧扣第七宫、第十宫、火星/土星紧张相位与相关行运，提示合同边界与沟通避险节点。';
      case 'family':
        return '家庭亲子焦点：紧扣第四宫（IC）、第五宫与月亮/土星配置，理清原生家庭互动与育儿照护节奏。';
      case 'social':
        return '人际贵人焦点：紧扣第十一宫、第三宫与木星/水星/金星相位，辨别圈层助力与社交界线。';
      case 'decision':
        return '抉择取舍焦点：紧扣命主星、太阳/月亮/土星张力及当前行运重心，对比不同路径的长期承压与回报。';
      default:
        return '';
    }
  }

  // 4. 七政四余体系
  if (QIZHENG_METHODS.has(effectiveMethod)) {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣官禄宫、命度主、十干化禄化科与行限流曜，明确适配方向与发力节点。';
      case 'caifu':
        return '财运焦点：紧扣财帛宫、田宅宫、恩用星助益与难仇克制，区分稳健聚财与破耗风险。';
      case 'ganqing':
        return '感情焦点：紧扣妻妾宫、日月金星庙旺与吊照互动，直指相处模式与改善关键。';
      case 'academic':
        return '学业考试焦点：紧扣官禄宫、命宫、科名与文星吊照，直指备考节奏与发挥关键。';
      case 'house':
        return '家宅置业焦点：紧扣田宅宫与恩难流曜引动，评估置业搬迁时机与居住安稳度。';
      case 'guaishen':
        return '身心焦点：聚焦疾厄宫与难仇星克制象意，给出作息节律调养提醒（不替代医学诊疗）。';
      case 'travel':
        return '出行焦点：紧扣迁移宫、驿马、命度主与行限流曜，提示外派或出行顺逆节点。';
      case 'litigation':
        return '是非纠纷焦点：紧扣官禄宫、妻妾/对宫与难仇星克制，提示文书合同与应对边界。';
      default:
        return '';
    }
  }

  // 4.5 印度占星、宿曜与古典卜卦占星
  if (VEDIC_METHODS.has(effectiveMethod)) {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣 D1 第十宫（官禄）、D10 十分盘、Yogakaraka 及当前 Vimshottari 大运/中运主星强弱。';
      case 'caifu':
        return '财运焦点：紧扣 D1 第二宫与第十一宫、财富格（Dhana Yoga）及木星/金星尊贵状态与大运引动。';
      case 'ganqing':
        return '感情焦点：紧扣 D1 第七宫、金星/木星状态与 D9 九分盘（Navamsa）落座互证，明确关系课题与磨合建议。';
      case 'academic':
        return '学业考试焦点：紧扣 D1 第四/五/九宫、水星/木星尊贵状态及 D9/D24 相关宫主与大运引动。';
      case 'house':
        return '家宅置业焦点：紧扣 D1 第四宫（田宅）、火星/月亮状态与大运引动，评估置业安顿节奏。';
      case 'guaishen':
        return '身心焦点：聚焦 D1 第六/八宫、土星/罗计克制与当前 Dasha 主星承压象意（不替代医学诊疗）。';
      case 'travel':
        return '出行焦点：紧扣 D1 第九/十二宫、罗睺/木星行运与 Dasha 转换，提示远行或外派节点。';
      case 'litigation':
        return '是非纠纷焦点：紧扣 D1 第六/七宫、火星/土星状态与 Dasha 引动，提示合同与维权边界。';
      default:
        return '';
    }
  }
  if (SUYAO_METHODS.has(effectiveMethod)) {
    return topic === 'ganqing'
      ? '感情焦点：紧扣三九秘法主客角色与近中远距离，说明相处时的情绪张力来源与实际边界建议。'
      : '';
  }
  if (HORARY_METHODS.has(effectiveMethod)) {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣审盘警示、1 宫主与上方已定事体主星（常参第 10 宫/第 7 宫合作）尊贵度、入出相、互容接纳与月亮动向，直断推进成败与阻力。';
      case 'caifu':
        return '财运焦点：紧扣 1 宫主与上方已定事体主星（常参第 2/8 宫）尊贵度及入相/光线传递，区分实得收益与损耗风险。';
      case 'ganqing':
        return '感情焦点：紧扣 1 宫主、上方已定事体主星（常参第 7 宫）、金星/月亮互容接纳与入出相，直指双方意愿与进展契机。';
      case 'academic':
        return '学业考试焦点：紧扣 1 宫主、上方已定事体主星（常参第 9/10 宫）及水星状态，直断考运与录取把握。';
      case 'house':
        return '家宅置业焦点：紧扣 1 宫主、上方已定事体主星（常参第 4 宫房产）及落座强弱，评估置业签约可行性。';
      case 'guaishen':
        return '身心焦点：紧扣 1 宫主、上方已定事体主星（常参第 6 宫）与月亮状态作古典节律参考（不替代专业诊疗）。';
      case 'travel':
        return '出行焦点：紧扣 1 宫主、上方已定事体主星（常参第 3/9 宫）与月亮相位，提示行程顺逆与延误信号。';
      case 'lost':
        return '失物/寻人焦点：紧扣 1 宫主与事体主星（常参第 2/4 宫）落宫角续果、星座方位与月亮入相，给出排查方向。';
      case 'litigation':
        return '诉讼纠纷焦点：紧扣 1 宫主与事体主星（常参第 7/10 宫）尊贵强弱对比、互容接纳与审盘警示，直断胜算与策略。';
      default:
        return '';
    }
  }
  if (HUMAN_DESIGN_METHODS.has(effectiveMethod)) {
    const labelMap: Partial<Record<QuestionTopic, string>> = {
      shiye: '事业焦点：紧扣类型策略、内在权威与已定义通道/中心（如意志力/荐骨/喉咙表达），明确适合的角色与发力方式。',
      caifu: '财运焦点：紧扣内在权威决策节奏、意志力/荐骨能量与开放中心非自己制约，给出稳健投入提醒。',
      ganqing: '感情焦点：紧扣情绪/投射/直觉权威与中心定义差异，拆解双方互动吸力与摩擦边界。',
      guaishen: '身心焦点：紧扣开放中心承受的压力与类型休息/释放机制，给出节律调养建议（不替代就医）。',
    };
    return labelMap[topic] ?? '';
  }
  if (MAYA_METHODS.has(effectiveMethod)) {
    const labelMap: Partial<Record<QuestionTopic, string>> = {
      shiye: '事业焦点：紧扣主印记 Kin 图腾天赋、银河音调做事方式与波符阶段，明确工作定位与协作节奏。',
      caifu: '财运焦点：紧扣主印记行动力与支持/挑战神谕，提示开源节奏与冲动消费盲区。',
      ganqing: '感情焦点：紧扣五方神谕（尤其支持/挑战/隐藏）及可选合盘 Kin，点明相处共振与磨合关键。',
      guaishen: '身心焦点：紧扣太阳图腾节律与挑战位能量，给出情绪减压与生活校准建议（不替代就医）。',
    };
    return labelMap[topic] ?? '';
  }

  // 5. 多体系合参（星平合参/命录/运势及混合即时盘）
  if (MULTI_NATAL_METHODS.has(effectiveMethod)) {
    const labelMap: Partial<Record<QuestionTopic, string>> = {
      shiye: '事业焦点：按各已算体系分述适配方向、发力窗口与阻力（不自创跨体系映射或合分）。',
      caifu: '财运焦点：按各已算体系分述财源结构、积蓄能力与破耗边界（不自创跨体系映射或合分）。',
      ganqing: '感情焦点：按各已算体系分述相处模式、核心张力与磨合建议（避免宿命恐吓，不自创跨体系映射）。',
      academic: '学业考试焦点：按各已算体系分述备考节奏、考运窗口与临场发挥关键。',
      house: '家宅置业焦点：按各已算体系分述居住安稳度、搬迁置业节奏与预算边界。',
      guaishen: '身心焦点：按各已算体系分述体质偏枯、压力来源与作息调养重点（不替代医学诊疗）。',
      travel: '出行焦点：按各已算体系分述外出迁移顺逆信号与行程注意节点。',
    };
    return labelMap[topic] ?? '';
  }

  // 6A. 奇门终身局（偏重九宫主题宫位、终身格局与阶段行宫，不套用日时单事占）
  if (effectiveMethod === 'qimen-lifetime') {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣九宫事业主题宫位（开门/官禄象意）、年命落宫生克、盘面格局与阶段/流年行宫，说明适配方向与发力节点。';
      case 'caifu':
        return '财运焦点：紧扣生门/财帛相关终身宫位、年命生克与阶段行宫，区分长期积累与破耗边界。';
      case 'ganqing':
        return '感情焦点：紧扣六合/婚姻相关主题宫位、年命落宫生克与阶段引动，直指相处模式与调整关键。';
      case 'academic':
        return '学业考试焦点：紧扣景门、天辅星对应终身宫位与阶段行宫，直指学业发挥与进修方向。';
      case 'house':
        return '家宅置业焦点：紧扣生门、田宅相关终身宫位与九宫方位格局，评估居家稳固度与置业节奏。';
      case 'guaishen':
        return '身心焦点：紧扣天芮/天心落宫、年命生克与阶段流年行宫，给出节律调养提醒（不替代医学诊疗）。';
      case 'travel':
        return '出行焦点：紧扣迁移相关宫位、马星与阶段行宫，提示外派或跨城变动趋势。';
      case 'litigation':
        return '是非纠纷焦点：紧扣值符、惊门、白虎落宫与年命制衡关系，提示合同边界与避险节点。';
      default:
        return '';
    }
  }

  // 6B. 时家奇门遁甲（只用奇门术语）
  if (effectiveMethod === 'qimen') {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣开门、值符、年命/日干落宫生克与门星神格局，说明推进顺逆与合作阻力。';
      case 'caifu':
        return '财运焦点：紧扣生门、甲子戊（资本）、日干与生门生克，区分真实收益与垫资破耗风险。';
      case 'ganqing':
        return '感情焦点：紧扣六合、乙奇与庚金落宫生克及门星神互动，直指双方态度与相处卡点。';
      case 'academic':
        return '学业考试焦点：紧扣景门、天辅星、值符与日干生克，直指备考状态与临场发挥关键。';
      case 'house':
        return '家宅置业焦点：紧扣生门（房屋）、值符、日干落宫生克与方位吉凶，分析居住与置业利弊。';
      case 'guaishen':
        return '身心焦点：紧扣天芮星、天心星与乙奇生克落宫，仅作传统节律与就医配合参考（不替代专业诊疗）。';
      case 'travel':
        return '出行焦点：紧扣目标方位落宫、马星、开门/景门与白虎九天吉凶，提示行程顺逆。';
      case 'lost':
        return '失物/寻人焦点：紧扣用神落宫、方位、空亡伏吟与马星线索，给出具体排查方向。';
      case 'litigation':
        return '诉讼纠纷焦点：紧扣值符、开门、惊门、白虎与主客落宫生克，直指双方强弱与策略。';
      default:
        return '';
    }
  }

  // 7. 六爻纳甲（只用六爻术语）
  if (effectiveMethod === 'liuyao') {
    switch (topic) {
      case 'shiye':
        return '事业焦点：紧扣官鬼爻、父母爻、世应生克与动变旺衰，说明推进顺逆、阻力与发力重点。';
      case 'caifu':
        return '财运焦点：紧扣妻财爻旺衰、子孙爻（财源）及兄弟爻是否动而劫财，区分真财与虚耗风险。';
      case 'ganqing':
        return '感情焦点：紧扣世应生合冲克、财官用神动变与空破，直指双方态度与关系契机。';
      case 'academic':
        return '学业考试焦点：紧扣父母爻（文书成绩）、官鬼爻与世爻旺衰，直指备考与临场关键。';
      case 'house':
        return '家宅置业焦点：紧扣父母爻、二爻宅位、世应与六神动变，分析居住安稳度与置业利弊。';
      case 'guaishen':
        return '身心焦点：紧扣官鬼爻、子孙爻与世爻元气旺衰，仅作传统状态参考（不适请及时就医）。';
      case 'travel':
        return '出行焦点：紧扣世应、父母爻与动变空破，提示行程平顺度与阻滞节点。';
      case 'lost':
        return '失物/寻人焦点：紧扣用神落宫方位、伏藏/入墓/空亡与动变线索，给出具体排查方向。';
      case 'litigation':
        return '诉讼纠纷焦点：紧扣世应强弱、官鬼爻、父母爻（证据文书）与朱雀白虎，直指胜算关键。';
      default:
        return '';
    }
  }

  // 8. 大六壬与金口诀（只用壬学/四位术语）
  if (effectiveMethod === 'liuren' || effectiveMethod === 'jinkoujue') {
    const core = effectiveMethod === 'liuren' ? '四课三传、类神与天将' : '四位生克、发用与五动三动';
    switch (topic) {
      case 'shiye':
        return `事业焦点：紧扣${core}与官鬼/贵人状态，说明推进节奏、贵人助力与合作阻力。`;
      case 'caifu':
        return `财运焦点：紧扣${core}与财爻/青龙/玄武信号，区分真实收益与虚耗防骗风险。`;
      case 'ganqing':
        return `感情焦点：紧扣${core}与日辰/六合/主客互动，直指双方真实态度与沟通卡点。`;
      case 'academic':
        return `学业考试焦点：紧扣${core}与父母文书/朱雀/贵人，直指备考与临场发挥关键。`;
      case 'house':
        return effectiveMethod === 'jinkoujue'
          ? `家宅置业焦点：紧扣${core}及地分、用爻强弱与人宅生克，分析居住环境与置业取舍。`
          : `家宅置业焦点：紧扣${core}与宅支/人宅生克，分析居住环境与置业取舍。`;
      case 'guaishen':
        return `身心焦点：紧扣${core}与官鬼/白虎生克，仅作传统节律参考（身体不适请及时就医）。`;
      case 'travel':
        return `出行焦点：紧扣${core}与驿马/行程动静，提示途中顺逆与延误信号。`;
      case 'lost':
        return `失物/寻人焦点：紧扣${core}指向的方位、藏伏与动静线索，给出具体排查方向。`;
      case 'litigation':
        return `诉讼纠纷焦点：紧扣${core}与主客强弱、朱雀/玄武/贵人，直指双方态势与化解点。`;
      default:
        return '';
    }
  }

  // 9. 三山圣筶 / 卢恩符文 / 梅花易数 / 小六壬 / 太乙神数（各归本法，不串入无关术语）
  if (effectiveMethod === 'sanshan-shengbei') {
    const labelMap: Partial<Record<QuestionTopic, string>> = {
      shiye: '事业焦点：紧扣四筶本局、活眼复掷与营盘进退节奏，明确当前宜主动布局还是守成蓄力。',
      caifu: '财运焦点：紧扣四筶财官局势与界石候气，区分稳健推进与冒进损耗风险。',
      ganqing: '感情焦点：紧扣三山鼎势顺逆与活眼提示，直指双方契机与耐心候时节点。',
      travel: '出行焦点：紧扣巡境筶象与营盘节点，提示行程顺逆与留意事项。',
    };
    return labelMap[topic] ?? '';
  }

  if (RUNES_METHODS.has(effectiveMethod)) {
    const labelMap: Partial<Record<QuestionTopic, string>> = {
      shiye: '事业焦点：紧扣已抽符文原型、埃特元素分布与正逆位，落到工作发力方向与协作节奏。',
      caifu: '财运焦点：紧扣符文象征的资源与阻塞线索，区分务实投入与盲目消耗。',
      ganqing: '感情焦点：紧扣符文传达的情感张力与双方需求，给出温和可行的沟通建议。',
      guaishen: '身心焦点：紧扣符文能量倾向，提示近期作息与情绪调节重点（不替代就医）。',
    };
    return labelMap[topic] ?? '';
  }

  const fallbackCore =
    effectiveMethod === 'meihua'
      ? '体用生克、主互变卦象与动爻辞'
      : effectiveMethod === 'xiaoliuren'
        ? '月日时三宫递进与体用生克'
        : effectiveMethod === 'taiyi'
          ? '主客定算、三门五将与十六神职司'
          : '主客生克、核心动变与应期线索';

  switch (topic) {
    case 'shiye':
      return `事业焦点：紧扣${fallbackCore}，说明推进顺逆、合作阻力与发力重点。`;
    case 'caifu':
      return `财运焦点：紧扣${fallbackCore}，区分稳妥收益与冲动破耗风险。`;
    case 'ganqing':
      return `感情焦点：紧扣${fallbackCore}，直指双方互动节奏、核心卡点与改善契机。`;
    case 'academic':
      return `学业考试焦点：紧扣${fallbackCore}，直指备考状态与临场发挥关键。`;
    case 'house':
      return `家宅置业焦点：紧扣${fallbackCore}，评估居住安稳度与搬迁置业节奏。`;
    case 'guaishen':
      return `身心焦点：紧扣${fallbackCore}，提示精力与作息调节重点（不适请及时就医）。`;
    case 'travel':
      return `出行焦点：紧扣${fallbackCore}，提示行程顺逆与途中需留意的节点。`;
    case 'lost':
      return `失物/寻人焦点：紧扣${fallbackCore}与方位物象线索，给出具体排查方向。`;
    case 'litigation':
      return `诉讼纠纷焦点：紧扣${fallbackCore}与主客强弱，直指双方优劣势与应对重点。`;
    case 'family':
      return `家庭亲子焦点：紧扣${fallbackCore}与六亲互动线索，梳理长幼沟通与照护重点。`;
    case 'social':
      return `人际协作焦点：紧扣${fallbackCore}与外应助力，辨别贵人助力与口舌消耗边界。`;
    case 'decision':
      return `抉择取舍焦点：紧扣${fallbackCore}对照两套选项利弊，给出稳妥先试一步的标准。`;
    default:
      return '';
  }
}

const SECONDARY_TOPIC_HINT: Partial<Record<QuestionTopic, string>> = {
  shiye: '事业推进与工作协作',
  caifu: '财源收支与资金风控',
  ganqing: '情感需求与关系磨合',
  house: '居住安稳与置业节奏',
  guaishen: '精力作息与身心调养',
  academic: '备考发挥与文书进度',
  travel: '出行变动与途中预案',
  lost: '遗失物排查线索',
  litigation: '合同边界与是非应对',
  family: '家庭亲缘与分工照护',
  social: '人际口碑与贵人界线',
  decision: '选项对比与取舍阈值',
};

function hasTimingData(promptText: string): boolean {
  return /(?:【岁运动态|【大运】|【流年|【运限动态|【阶段运限|【指定时刻岁运】|【流年十二流月时间线】|【推运参考】|【行限与流年小限|【黄历|小限年运：|流曜：|Vimshottari|行运焦点：)/.test(
    promptText,
  );
}

function getReplyStructureRule(method: Method, style: PromptReplyStyle, promptText: string): string {
  if (method === 'calendar') {
    return '输出格式：直接给准确的北京时间结论（精确到分/秒），不贴英文调试参数或求根误差；数据确有缺失则简短说明。';
  }
  if (method === 'zhouyi') {
    return '输出格式：先完整列出所查卦辞与爻辞原文，随后附 2–3 句大白话导读讲清核心意思，文末一行附注版本口径即可。';
  }
  if (method === 'character-query') {
    return '输出格式：仅针对所问汉字作答；① 一句话总结康熙笔画、五行与造字本义 → ② 节选核心释义 1–2 句并用大白话讲清（不整段粘贴冷僻反切）→ ③ 常用引申义与起名/使用参考。';
  }
  if (RANGE_COMPARE_METHODS.has(method)) {
    return '输出格式：① 一句话差异/范围结论 → ② 共同稳定特征 → ③ 各分支差异与边界核对点 → ④ 考时或下一步使用建议。';
  }
  if (NAMING_METHODS.has(method)) {
    return '输出格式：① 综合印象或精选方案对比 → ② 字义、音律与重名/谐音排查 → ③ 传统数理与五行参考（白话简述）→ ④ 实用取舍建议。';
  }
  if (FENGSHUI_METHODS.has(method) || method === 'almanac') {
    return '输出格式：① 一句话明确推荐（优选日期吉时 / 优先安全吉位）→ ② 关键依据（大白话拆解）→ ③ 必须避开的冲煞或争议位提醒 → ④ 可直接落地的布置或行动建议。';
  }
  if (MACRO_LUCK_METHODS.has(method)) {
    return '输出格式：① 一句话年度大势总断 → ② 核心气候/趋势依据（转译为现代冷暖干湿体感或行业趋势，不堆砌古文病症/凶辞吓人）→ ③ 顺风点与防备点 → ④ 务实生活或处事建议。';
  }
  if (RUNES_METHODS.has(method) || CARD_SIGN_METHODS.has(method) || method === 'number-energy') {
    return style === 'concise'
      ? '输出格式（精简直白）：分 3 小节清晰排版，每节带简短标题和要点——① 先说结论（1–2 句点题）→ ② 关键线索与盲区（2–3 条生活化依据 + 1 句留意点）→ ③ 眼下建议（1–2 条立刻能做的事）。'
      : '输出格式（易读结构）：用温暖直白的口吻分 4 小节清晰排版，每段不超过 3 句、带简短小标题——① 一句话点题（直给当下核心结论）→ ② 关键线索拆解（用大白话讲清 2–3 个核心信号）→ ③ 容易忽略的盲区（点出心态或外在变量）→ ④ 眼下可以怎么做（2–3 条接地气的具体动作）。';
  }
  if (method === 'fortune' && promptText.includes('【AI 报告输出规范】')) {
    return '输出格式：严格按上方【AI 报告输出规范】分节输出，保持简洁直白、不重复抄录加减分日志。';
  }
  if (style === 'concise') {
    return '输出格式（精简直白）：分 3 小节清晰排版，每节带简短标题和要点——① 先说结论（1–2 句直给定调）→ ② 关键依据与变数（2–3 条生活含义+括号信号，点明最大阻力或反证条件）→ ③ 眼下建议（1–2 条最优先的具体动作）。';
  }
  if (style === 'deep') {
    const hasClassics = /【(?:典籍片段|典籍参考|典籍依据参考|卦爻辞辅助资料|经典依据|经典资料摘要)】/.test(promptText);
    const layerDesc = hasClassics
      ? '分层拆解盘面事实、命中规则与原典/释义（明确标注待核项，未附原文不补造）'
      : '分层拆解盘面事实、命中规则与推演逻辑（未附古籍不补造）';
    return `输出格式（专业详尽）：分 5 小节分层排版，每节带简短标题，先给通俗结论再附专业依据——① 核心定调与现实对照（总断 + 1 条供自检的现实行为对照）→ ② 盘面深度拆解（${layerDesc}）→ ③ 专题与阶段走势（优势配置、短板代价与引动窗口，无推运只给触发条件）→ ④ 变数、流派边界与反证预警（将【反证/制衡】转译为出现何种征兆时结论转向）→ ⑤ 阶段落地策略（短中长期可执行动作）。`;
  }
  return '输出格式（清晰易读）：分 4 小节清晰排版，短段配要点——① 一句话先看结论（2–3 句直给判断）→ ② 为什么这么看（挑 2–3 条核心依据，先讲现实含义再括号点明信号，附 1 条可核验的现实特征对照）→ ③ 机会、阻力与反转信号（顺风点、核心卡点与触发/反证征兆）→ ④ 接下来怎么做（2–3 条具体动作与预案）。';
}

function hasPartialOrPaginatedScope(promptText: string): boolean {
  return /(?:本页为第|本页覆盖|本页另有|本页不能代表完整区间|下一页\s+(?:page\.offset|comparisonPage\.offset|cursor)|其余\d+天未列入|所选局部日期)/.test(promptText);
}

function getEvidenceGroundingRule(method: Method, promptText: string): string {
  const hasClassicsSection =
    /【(?:典籍片段|典籍参考|典籍依据参考|卦爻辞辅助资料|经典依据|经典资料摘要)】/.test(promptText);
  if (!hasClassicsSection) {
    return hasPartialOrPaginatedScope(promptText)
      ? '范围边界：当前仅提供本页或所选局部范围盘面，只就已列条目作答，不推演范围外条目。'
      : '';
  }

  const hasVerifiedVerbatim =
    promptText.includes('原典节录：「')
    || (promptText.includes('【卦爻辞辅助资料】') && /(?:卦辞|爻辞)[：:]/.test(promptText))
    || (CARD_SIGN_METHODS.has(method) && promptText.includes('【签诗】'));
  let base: string;
  if (hasVerifiedVerbatim) {
    const multiHint = MULTI_NATAL_METHODS.has(method)
      ? ' 多体系中仅可对实际附有「原典节录」的对应子体系引用原文，未附原文的子体系仍须遵守“无核验原文不补造”。'
      : '';
    base =
      `证据分层与古籍核验：须严格沿用原盘，分别表达盘面事实、命中规则、「原典节录」与「编者释义（非原文）」，并自然融入行文说明反证条件与不确定性；仅可引用本次返回的已核验「原典节录」，严禁将「编者释义（非原文）」或待核内容伪装成古籍原句，严禁凭记忆补写或编造古籍原文、页码、版本/卷次或流派归属。${multiHint}`;
  } else {
    base =
      '证据分层与古籍核验：上方典籍区仅含编者释义或未命中已核原典，请仅依据实算盘面与释义稳妥解读，严禁将编者释义当作古籍原句引用或凭记忆补写页码、版本与原典。';
  }
  return hasPartialOrPaginatedScope(promptText)
    ? `${base} 当前仅提供本页或所选局部范围盘面，只就已列条目作答，不推演范围外条目。`
    : base;
}

const HIGH_RISK_DOMAIN_GUARDRAIL =
  '高风险现实领域边界：涉及投资理财、医疗健康、法律诉讼或人身安全时，严禁给确定结论或买卖/诊疗/胜诉等指令，须明示术数仅作参考、决策以事实与持牌专业意见为准。';

function needsHighRiskGuardrail(topic: QuestionTopic, question: string): boolean {
  if (topic === 'caifu' || topic === 'guaishen' || topic === 'litigation') return true;
  if (!question) return false;
  return /(投资|理财|股票|基金|炒股|期货|币圈|借贷|债务|买房|卖房|房产|医疗|就医|医院|体检|手术|吃药|病|健康|康复|法律|官司|诉讼|仲裁|维权|律师|报警|人身安全|抑郁|轻生)/.test(
    question,
  );
}

function resolveGuidanceOptions(explicit?: PromptGuidanceOptions): Required<PromptGuidanceOptions> {
  const fromProvider = defaultGuidanceProvider?.() ?? {};
  const merged = { ...fromProvider, ...explicit };
  return {
    enableContract: merged.enableContract ?? true,
    replyStyle:
      merged.replyStyle === 'concise' || merged.replyStyle === 'deep' ? merged.replyStyle : 'standard',
    topTaskAnchor: merged.topTaskAnchor ?? false,
    customFramework: typeof merged.customFramework === 'string' ? merged.customFramework.trim() : '',
  };
}

export function buildPromptGuidance(
  method: Method,
  question = '',
  promptText = '',
  options?: PromptGuidanceOptions,
): string {
  const resolved = resolveGuidanceOptions(options);
  if (!resolved.enableContract) {
    return resolved.customFramework ? `【用户自定义规则框架】\n${resolved.customFramework}` : '';
  }

  const customOutputRule =
    resolved.replyStyle === 'concise'
      ? '输出格式（精简直白）：严格按下方【用户自定义规则框架】分步输出。'
      : resolved.replyStyle === 'deep'
        ? '输出格式（专业详尽）：严格按下方【用户自定义规则框架】分步输出。'
        : '输出格式：严格按下方【用户自定义规则框架】分步输出。';

  if (REFERENCE_LOOKUP_METHODS.has(method)) {
    const rules = [
      '直给事实，不重算或编造：直接依据上方引擎结果回答，不重算或补编原文、页码、版本/卷次或日期；资料有缺或年份不符时如实简短说明。',
      resolved.customFramework ? customOutputRule : getReplyStructureRule(method, resolved.replyStyle, promptText),
    ];
    const sections = [[GUIDANCE_HEADER, ...rules.map((line, index) => `${index + 1}. ${line}`)].join('\n')];
    if (resolved.customFramework) {
      sections.push(`【用户自定义规则框架】\n${resolved.customFramework}`);
    }
    return sections.join('\n\n');
  }

  const parsedCtx = question ? parseQuestionContext(question) : null;
  const topic = parsedCtx?.inferredTopic ?? 'general';
  const secondaryTopic = parsedCtx?.secondaryTopic;
  const highRiskRule =
    needsHighRiskGuardrail(topic, question)
    || (secondaryTopic ? needsHighRiskGuardrail(secondaryTopic, '') : false)
      ? HIGH_RISK_DOMAIN_GUARDRAIL
      : '';

  if (RUNES_METHODS.has(method) || CARD_SIGN_METHODS.has(method) || method === 'number-energy') {
    const primaryTopicRule = getTopicFocusRule(method, topic, promptText);
    const secondaryHint = secondaryTopic ? SECONDARY_TOPIC_HINT[secondaryTopic] : undefined;
    const topicRule = primaryTopicRule
      ? (secondaryHint ? `${primaryTopicRule.replace(/[。.]$/, '')}（兼顾${secondaryHint}）。` : primaryTopicRule)
      : secondaryHint
        ? `兼顾焦点：结合${secondaryHint}给出直接可行的提醒。`
        : '';
    const signGuard =
      method === 'ssgw' || method === 'zhuge'
        ? '只依签诗与所附资料直解，严禁编造签诗历史典故、古人注疏或出处。'
        : '';
    const rules = [
      `温和直白，沿用原盘：紧扣上方「${getEvidenceFocus(method, promptText)}」用生活化大白话直断当下处境与可行建议，不重算、不编造出处、不堆砌免责或审查腔；追问沿用原盘不重抽。${signGuard}`,
      ...(highRiskRule ? [highRiskRule] : []),
      ...(topicRule ? [topicRule] : []),
      resolved.customFramework ? customOutputRule : getReplyStructureRule(method, resolved.replyStyle, promptText),
    ];
    const sections = [[GUIDANCE_HEADER, ...rules.map((line, index) => `${index + 1}. ${line}`)].join('\n')];
    if (resolved.customFramework) {
      sections.push(`【用户自定义规则框架】\n${resolved.customFramework}`);
    }
    return sections.join('\n\n');
  }

  const timingGapNote =
    !hasTimingData(promptText)
    && !HORARY_METHODS.has(method)
    && !TRADITIONAL_DIVINATION_METHODS.has(method)
    && !MAYA_METHODS.has(method)
    && !HUMAN_DESIGN_METHODS.has(method)
      ? '；缺时间推演数据时直说需补并只断触发条件，不估具体月份'
      : '';

  const rules = [
    `直面推演，沿用原盘：直接按术数逻辑给明确判断（跳过客套空话与原盘抄录），只挑核心「${getEvidenceFocus(method, promptText)}」展开，不重算、不编造出处或古籍原句${timingGapNote}。`,
    '大白话转译与反证：像懂行好沟通的老师讲盘——先给生活判断再括号点明信号（例：“近期宜稳步打磨，暂缓盲目单干（主轴得助但仍有暗阻）”）；抓 1–2 条主线写透阻力，并将【反证/制衡】转译为“出现何种征兆时结论转向”。',
    ...(highRiskRule ? [highRiskRule] : []),
  ];
  const evidenceRule = getEvidenceGroundingRule(method, promptText);
  if (evidenceRule) rules.push(evidenceRule);
  const scenarioRule = getScenarioRule(method, promptText);
  if (scenarioRule) rules.push(scenarioRule);
  const primaryTopicRule = getTopicFocusRule(method, topic, promptText);
  const secondaryHint = secondaryTopic ? SECONDARY_TOPIC_HINT[secondaryTopic] : undefined;
  const topicRule = primaryTopicRule
    ? (secondaryHint ? `${primaryTopicRule.replace(/[。.]$/, '')}（兼顾${secondaryHint}）。` : primaryTopicRule)
    : secondaryHint
      ? `兼顾焦点：结合${secondaryHint}补充可核验判断与实操提醒。`
      : '';
  if (topicRule) rules.push(topicRule);
  rules.push(resolved.customFramework ? customOutputRule : getReplyStructureRule(method, resolved.replyStyle, promptText));

  const sections = [[GUIDANCE_HEADER, ...rules.map((line, index) => `${index + 1}. ${line}`)].join('\n')];
  if (resolved.customFramework) {
    sections.push(`【用户自定义规则框架】\n${resolved.customFramework}`);
  }
  return sections.join('\n\n');
}

function resolveAnchorYear(referenceTime?: string): number {
  if (referenceTime) {
    const trimmed = referenceTime.trim();
    if (/^\d{4}$/.test(trimmed)) {
      const y = Number(trimmed);
      if (y >= 1900 && y <= 2200) return y;
    }
    const parsed = Date.parse(trimmed);
    if (Number.isFinite(parsed)) {
      const y = new Date(parsed + 8 * 3_600_000).getUTCFullYear();
      if (y >= 1900 && y <= 2200) return y;
    }
  }
  return new Date(Date.now() + 8 * 3_600_000).getUTCFullYear();
}

function buildTopTaskAnchor(method: Method, anchorYear?: number): string {
  const baseYear = anchorYear ?? new Date(Date.now() + 8 * 3_600_000).getUTCFullYear();
  const boundary = method === 'wuyun-liuqi' ? '大寒' : '立春';
  const yearNote = `（时间基准：${baseYear}年为${getYearSixtyCycle(baseYear)}年，${boundary}前仍属${getYearSixtyCycle(baseYear - 1)}年，${baseYear + 1}年为${getYearSixtyCycle(baseYear + 1)}年）`;
  return `${TOP_ANCHOR_HEADER}\n紧扣文中问题直接推演；${yearNote}严格沿用下方引擎既定盘面与指标作答。`;
}

/**
 * 将本地推荐解读框架与已有提示词无冲突融合：
 * 若存在【解读与交付契约】中的默认“输出格式”条目，将其替换为指向该框架的衔接语，
 * 避免同一份提示词末尾并排出现两套互相矛盾的四步输出模板。
 */
export function mergeFrameworkIntoPrompt(promptText: string, frameworkBlock: string): string {
  if (!promptText.trim() || !frameworkBlock.trim()) return promptText;
  const { body, questionSection } = splitPromptQuestion(promptText);
  if (/^【(?:指定|推荐)解读框架：/m.test(body)) return promptText;
  let next = body.trimEnd();
  // 若已有【AI 报告输出规范】（如运势页），与外部指定框架二选一，避免三套格式并存
  next = next.replace(/\n{2,}【AI 报告输出规范】[\s\S]*?(?=\n{2,}【|$)/u, '');
  if (next.includes(GUIDANCE_HEADER)) {
    next = next.replace(
      /^(\d+\.\s*)输出格式(?:（[^）]+）)?[：:][^\n]+$/mu,
      '$1输出格式：严格按下方【指定解读框架】分步结构输出，每节带简短小标题与清晰要点，先给通俗结论再顺带点明盘面依据，每段不超过 3 句，不机械罗列审查标签。',
    );
  }
  return joinPromptQuestion(`${next}\n\n${frameworkBlock.trim()}`, questionSection);
}

export function applyPromptGuidance<T extends { text?: string } | undefined>(
  method: Method,
  prompt: T,
  question = '',
  options?: PromptGuidanceOptions,
  referenceTime?: string,
): T {
  if (!prompt || typeof prompt.text !== 'string' || !prompt.text.trim()) return prompt;
  const resolved = resolveGuidanceOptions(options);
  const { body, questionSection } = splitPromptQuestion(movePromptQuestionToEnd(prompt, question).text!);
  let text = body;

  if (resolved.customFramework) {
    text = text.replace(/\n{2,}【AI 报告输出规范】[\s\S]*?(?=\n{2,}【|$)/u, '');
  }

  if (
    resolved.topTaskAnchor
    && prompt.text.length >= LONG_PROMPT_ANCHOR_THRESHOLD
    && !text.split(/\r?\n/).includes(TOP_ANCHOR_HEADER)
  ) {
    text = `${buildTopTaskAnchor(method, resolveAnchorYear(referenceTime))}\n\n${text}`;
  }

  if (!text.split(/\r?\n/).includes(GUIDANCE_HEADER)) {
    const guidance = buildPromptGuidance(method, question, text, resolved);
    if (guidance) {
      text = `${text}\n\n${guidance}`;
    }
  }

  text = joinPromptQuestion(text, questionSection);
  return text === prompt.text ? prompt : { ...prompt, text };
}
