import guidanceRules from './guidance-rules.json';
import { CLASSICS_EVIDENCE_HEADER } from './prompt-evidence';
import { resolveInstantKind } from './prompt-topics';
import type { PromptMeta } from './prompt-meta';
import type { PromptReplyStyle } from './prompt-guidance-provider';
import type { Method } from '../schemas/index';
import {
  ASTROLOGY_METHODS,
  CARD_SIGN_METHODS,
  CHINESE_CARDS_METHODS,
  FENGSHUI_METHODS,
  MACRO_LUCK_METHODS,
  METHOD_FAMILY,
  type MethodFamily,
  NAMING_METHODS,
  RANGE_COMPARE_METHODS,
  RUNES_METHODS,
  SYNASTRY_METHODS,
  TRADITIONAL_DIVINATION_METHODS,
} from '../method-registry';
import { extractExactAgeFromText } from '../systems/minor-guard';

export function hasUncertainTimeSignal(method: Method, promptText: string, meta?: PromptMeta): boolean {
  if (meta?.uncertainTime !== undefined) return meta.uncertainTime;
  if (method === 'astrolabe-synastry') return false;
  if (method === 'astrolabe-range' || method === 'qizheng-range') return true;
  if (method === 'bazi-reverse') return /候选\s*(?:[2-9]|\d{2,})\b|【候选范围】\s*共\s*(?:[2-9]|\d{2,})\s*段|共\s*(?:[2-9]|\d{2,})\s*段(?:候选|（东八区)|(?:[2-9]|\d{2,})\s*个候选范围/.test(promptText);
  return /(?:【区间分支\s*1】|【分支\s*1】|【稳定与候选】|【候选时段|【出生时间交集】|【合参出生候选\s*\d+】|该区间并非确定出生时刻|不能将任一候选当作确定出生时刻|出生时段未定|当前出生时刻未锁定单一确切瞬时)/.test(
    promptText,
  );
}

export function hasExactBaziZiweiCrossBalance(
  method: Method, promptText: string, uncertainTime: boolean, meta?: PromptMeta,
): boolean {
  if (meta?.hasExactCrossBalance !== undefined) return meta.hasExactCrossBalance;
  if (method !== 'bazi-ziwei' && method !== 'minglu') return false;
  if (uncertainTime) return false;
  if (promptText.includes('［因输入不足无法比较］')) return false;
  if (promptText.includes('按各出生候选分别核验')) return false;
  if (!promptText.includes('【八字×紫微专用结构化互证（同确切出生时刻）】')
    && !promptText.includes('【跨体系同向共振与分歧制衡】')) return false;
  return promptText.includes('资料状态：complete')
    || promptText.includes('［相互印证/同向共振')
    || promptText.includes('［冲突/分歧制衡')
    || promptText.includes('［互补线索');
}

const DIVINATION_SCENARIO_RULE = '一事一占：依已列条件断应期，缺依据提示观察点；追问沿用原盘不重起。';

const NATAL_RULES: Partial<Record<MethodFamily, string>> = guidanceRules.natalRules;
const SCENARIO_RULES: Partial<Record<MethodFamily, string>> = {
  'sanshan-shengbei': DIVINATION_SCENARIO_RULE,
  'random-divination': DIVINATION_SCENARIO_RULE,
  ...guidanceRules.scenarioRules,
};

const SCENARIO_OVERRIDES: Partial<Record<Method, string>> = {
  ...guidanceRules.scenarioOverrides,
  // 同属 card-sign，不可按 family 将两种牌阵的读法混用。
  tarot: guidanceRules.scenarioRules.tarot,
  lenormand: guidanceRules.scenarioRules.lenormand,
};

export { extractExactAgeFromText as extractChartAge };
const extractChartAge = extractExactAgeFromText;

export function getScenarioRule(
  method: Method,
  promptText: string,
  uncertainMultiNatalTime: boolean,
  exactCrossBalance: boolean,
  meta?: PromptMeta,
): string {
  const age = meta?.subjectAge !== undefined ? meta.subjectAge : extractChartAge(promptText);
  const youngChild = age !== null && age < 6;
  const isMinor = age !== null && age < 16;
  const isKnownAdult = age !== null && age >= 16;
  if (SYNASTRY_METHODS.has(method)) {
    const baseSyn = hasUncertainTimeSignal(method, promptText, meta)
      ? '双盘对照：先简述底色再析跨盘互动；多候选时分别说明差异，不私自选盘。'
      : '双盘对照：先简述各自底色再析跨盘互动与制衡，避免宿命恐吓。';
    if (method === 'astrolabe-synastry') {
      const joint = [
        /^【组合中点盘】$/mu.test(promptText) && '组合',
        /^【时空盘（Davison）】$/mu.test(promptText) && '时空',
      ].filter(Boolean).join('/');
      const marks = /^【马克思盘（[^\r\n]+）】$/mu.test(promptText);
      if (joint || marks) {
        return `${baseSyn}合盘层级：比较盘断互动磨合与长稳${joint ? `，${joint}盘看关系共同体趋势` : ''}${marks ? '，马克思盘仅作双方主观心理补充、严禁混同现实事件' : ''}。`;
      }
    }
    return baseSyn;
  }
  const family = METHOD_FAMILY[method];
  if (family === 'multi-natal' || (family === 'instant' && resolveInstantKind(promptText, meta) === 'mixed')) {
    if (family === 'instant') {
      return '即时多体系：按已算即时体系分述盘面与待补条件，禁虚构个人盘或大运；禁跨体系自创映射、投票或合分，不可比较处标“无法比较/依据不足”。';
    }
    if (method === 'fortune') {
      return uncertainMultiNatalTime
        ? '运势多体系与未定时辰：各维与总分仅作趋势定档排序、非成功概率；若各体系偏利与偏慎并存，按具体动作拆解取舍（如外联推进 vs 签约慎行），严禁私选时辰、自创映射或另行合分，不可比较处标“依据不足/无法比较”。'
        : '运势多体系：各维与总分仅作趋势定档排序、非成功概率；若各体系偏利与偏慎并存，按具体动作拆解取舍（如外联推进 vs 签约慎行），严禁自创跨体系映射或另行合分，不可比较处标“依据不足/无法比较”。';
    }
    if (uncertainMultiNatalTime) {
      return isMinor
        ? `多候选与多体系：严禁私自选盘凑互证；先分述共同特征、分化点与待补条件，其余标“无法比较/依据不足”。当前为${youngChild ? '幼童' : '未成年'}盘，不以过往大事定盘，仅说明成长观察点。`
        : isKnownAdult
          ? '多候选考时与多体系：严禁私自选盘凑互证；先分述共同特征、分化点与待补条件，其余标“无法比较/依据不足”，引导给 2–3 件过往大事定盘。'
          : '多候选考时与多体系：严禁私自选盘凑互证；先分述共同特征、分化点与待补条件，其余标“无法比较/依据不足”，引导给 2–3 件过往大事定盘（幼童跳过）。';
    }
    return exactCrossBalance
      ? '多体系边界：分述各体系事实与待补条件，仅依已提供的同确切出生时刻八字×紫微结构化互证及反证，禁跨范式自创映射、投票或合分，余标“无法比较/依据不足”。'
      : '多体系边界：分述各体系事实与待补条件，禁跨范式自创映射、投票或合分，未附确切时刻互证处标“无法比较/依据不足”。';
  }
  const uncertainTime = hasUncertainTimeSignal(method, promptText, meta);
  if (uncertainTime) {
    if (
      family === 'bazi' || family === 'ziwei' || ASTROLOGY_METHODS.has(method)
      || family === 'bazi-reverse' || family === 'qimen-lifetime'
    ) {
      return isMinor
        ? `多候选考时：不私自选盘；先列共同特征与分化点。当前为${youngChild ? '幼童' : '未成年'}盘，不以过往成人大事定盘，仅说明先天禀赋与成长观察点。`
        : isKnownAdult
          ? '多候选考时：不私自选盘；先列共同特征与时辰分化点，再引导给 2–3 件过往大事定盘。'
          : '多候选考时：不私自选盘；先列共同特征与时辰分化点，再引导给 2–3 件过往大事定盘（幼童跳过）。';
    }
    if (NAMING_METHODS.has(method)) {
      return '多候选起名：出生时段未定不私选八字，仅参共同特征；重字义、书写、重名度及谐音避讳。';
    }
    if (TRADITIONAL_DIVINATION_METHODS.has(method) || MACRO_LUCK_METHODS.has(method)) {
      const base = SCENARIO_OVERRIDES[method] ?? SCENARIO_RULES[family] ?? '';
      const rangeGuard = '区间内仅一支时说明稳定事实，不把代表时刻认作实占时刻。多分支范围：严禁私自选定单一分支，先述共同点与分化条件再核验。';
      return base ? `${rangeGuard}${base}` : rangeGuard;
    }
  }
  if (meta?.hasTiming === false && NATAL_RULES[family]) return NATAL_RULES[family];
  const baseRule = SCENARIO_OVERRIDES[method] ?? SCENARIO_RULES[family] ?? '';
  if (FENGSHUI_METHODS.has(method) && !/(?:住宅|主卧|卧室|入户门|居家|客厅|灶位|厨房|睡床)/u.test(promptText)
    && /(?:办公|写字楼|公司|工位|店铺|商铺|门店|前台|办公室)/.test(promptText)) {
    if (method === 'bazhai') {
      return '商业办公落地：区分楼栋坐向与既定入户门位，按【公司入口/前台纳气 → 决策室/财务位 → 核心工位】依东西四宅吉凶方排布，不套用住宅主卧灶位口径。传统方位仅作文化与空间参考，严禁替代建筑承重结构、消防疏散、燃气排烟、给排水防水及采光通风等现实安全规范。';
    }
    return '商业办公落地：区分大厦外局坐向与既定门位，按【公司入口/前台纳气 → 决策室/财务位 → 核心工位】排布，避开二五重煞与岁破，不套用住宅主卧灶位口径。';
  }
  if (FENGSHUI_METHODS.has(method)
    && /(?:住宅|主卧|卧室|入户门|居家|客厅|灶位|厨房|睡床)/u.test(promptText)
    && !/(?:写字楼|公司|店铺|商铺|门店|前台|办公室)/u.test(promptText)) {
    return baseRule.replace(/或办公（入口\/工位\/财位）/gu, '');
  }
  if (method === 'taiyi' && /(?:【太乙神数\s*·\s*年计】|分析目标：\d+年年计)/u.test(promptText)) {
    return '年度大势推演：紧扣太乙、文昌、始击落宫方位与主客算攻守格局，析年度主基调、顺风防备与阶段节奏，不套用单事即时起卦口径。';
  }
  if (method === 'bazi' && !uncertainTime && promptText.includes('【参考大运（区间估算，非精确起运）】')) {
    return `${baseRule}单段时辰四柱已锁定可直断；起运岁数在区间内浮动，禁虚构精确交运日或流时。`;
  }
  if (family === 'western-astro' && !/【(?:行运快照|推运参考)】/.test(promptText)) {
    return baseRule.replace(/与行运解盘/g, '与小限年主解盘');
  }
  return baseRule;
}

export function hasTimingData(promptText: string, meta?: PromptMeta): boolean {
  if (meta?.hasTiming !== undefined) return meta.hasTiming;
  return /(?:【岁运动态|【大运】|【参考大运|【当前(?:大|运)限参考（|【双方当前大运与目标流年参考】|【近期动态窗口】|【多年度外行星过境扫描】|大限：|流年：|参考流月|近期流月|【流年|【运限动态|【阶段运限|【指定时刻岁运】|【流年十二流月时间线】|【推运参考】|【行限与流年小限|【黄历|【基准时间与历法数据】|小限年运：|流曜：|Vimshottari|行运焦点：)/.test(
    promptText,
  );
}

const REPLY_BY_METHOD: Partial<Record<Method, string>> = guidanceRules.replyByMethod;

function formatMarkdownSectionsRule(
  headings: readonly string[],
  options?: { concise?: boolean },
): string {
  const joined = headings.map((h) => `「## ${h}」`).join('');
  return options?.concise
    ? `输出格式（精简直白）：按${joined}三段输出。`
    : `输出格式：${joined}。`;
}

const REPLY_BY_GROUP: Array<[ReadonlySet<Method>, string]> = [
  [RANGE_COMPARE_METHODS, formatMarkdownSectionsRule(['差异与范围结论', '共同特征', '分化与核验', '考时或下一步建议'])],
  [NAMING_METHODS, formatMarkdownSectionsRule(['印象与对比', '字义音律与重名避讳', '数理五行', '取舍建议'])],
  [FENGSHUI_METHODS, formatMarkdownSectionsRule(['优先吉位', '关键依据', '避煞与争议位', '布置建议'])],
  [MACRO_LUCK_METHODS, formatMarkdownSectionsRule(['年度总断', '气候与趋势依据', '顺风与防备', '务实建议'])],
];

export function isCardReading(method: Method): boolean {
  return RUNES_METHODS.has(method) || CHINESE_CARDS_METHODS.has(method) || CARD_SIGN_METHODS.has(method) || method === 'number-energy';
}

export function getReplyStructureRule(
  method: Method,
  style: PromptReplyStyle,
  promptText: string,
  uncertainTime = false,
  meta?: PromptMeta,
): string {
  if (method === 'zhouyi' && /共匹配十翼/u.test(promptText)) {
    return '输出格式：按本页篇章列出命中十翼文本和白话导读，注明版本，不补卦爻辞或未返回的篇章。';
  }
  if (method === 'zhouyi' && /共匹配 \d+ 卦/u.test(promptText)) {
    return '输出格式：按卦名与命中字段列本页摘录，区分节选与全文，不补未展开的原文。';
  }
  if (method === 'character-query' && promptText.includes('【汉字筛选】')) {
    return '输出格式：按筛选条件说明本页候选和已列字段，不为未返回的字推算笔画、读音或释义。';
  }
  if (method === 'bazi-reverse' && !uncertainTime) {
    return formatMarkdownSectionsRule(['命中时段与边界结论', '盘面与节气核验', '候选特征简析', '下一步核实建议']);
  }
  if (uncertainTime && (TRADITIONAL_DIVINATION_METHODS.has(method) || MACRO_LUCK_METHODS.has(method))) {
    return formatMarkdownSectionsRule(['范围内共同结论', '变化边界与各支依据', '核验与下一步建议'], { concise: style === 'concise' });
  }
  const fixed = REPLY_BY_METHOD[method] ?? REPLY_BY_GROUP.find(([methods]) => methods.has(method))?.[1];
  if (fixed) {
    if (method === 'almanac' && /(?:优选日期（0天）：无|无全吉优选)/.test(promptText)) {
      return formatMarkdownSectionsRule(['明确结论（无全吉优选则直说不强凑，说明次选权衡或扩窗重择）', '关键依据（宜忌/神煞）', '忌避冲煞时辰', '办事安排建议']);
    }
    return fixed;
  }
  if (isCardReading(method)) {
    const choiceFallback = method === 'tarot' && promptText.includes('建议改用「二选一牌阵（6张）」')
      ? '若二选一问法仅抽3张单线阵，则仅依已抽三牌直解当前整体处境脉络与主线趋向，并如实说明未覆盖双线对照，严禁脑补未抽选项或替用户拍板。'
      : '';
    return style === 'concise'
      ? `${choiceFallback}${formatMarkdownSectionsRule(['核心结论', '关键线索与盲区', '眼下建议'], { concise: true })}`
      : `${choiceFallback}${formatMarkdownSectionsRule(['核心结论', '关键线索', '盲区', '行动建议'])}`;
  }
  if (style === 'concise') {
    return formatMarkdownSectionsRule(['核心结论', '关键依据与变数', '眼下建议'], { concise: true });
  }
  if (style === 'deep') {
    const hasClassics = CLASSICS_EVIDENCE_HEADER.test(promptText);
    const layerDesc = hasClassics
      ? '盘面事实、命中规则与原典/释义（未附原文不补造）'
      : '盘面事实、命中规则与推演逻辑（未附古籍不补造）';
    return `输出格式（专业详尽）：按「## 核心定调与现实对照」「## 深度拆解（${layerDesc}）」「## 阶段走势与触发条件」「## 阻力、流派边界与反证」「## 落地策略」五段输出。`;
  }
  if (uncertainTime) {
    const age = meta?.subjectAge !== undefined ? meta.subjectAge : extractChartAge(promptText);
    const isMinor = age !== null && age < 16;
    const isCrossJieqiKnownHour = method === 'bazi' && /月柱：不确定/.test(promptText) && /时柱：[^\n（]*?(?<!不确定)（|时柱：[^\n（]+；/.test(promptText) && !/时柱：不确定/.test(promptText);
    const isCrossEpoch = method === 'bazi' && /(?:【纪元\s*2|年柱：不确定|月柱：不确定|日柱：不确定)/.test(promptText);
    if (isCrossEpoch && !isCrossJieqiKnownHour) {
      return isMinor
        ? formatMarkdownSectionsRule(['跨界纪元分界与核验', '各纪元底盘与成长观察', '出生记录分钟级核对指引', '养育与下一步建议'])
        : formatMarkdownSectionsRule(['跨界纪元分界与核验', '各纪元底盘与时辰分化', '定盘核验线索', '下一步建议']);
    }
    if (isMinor) {
      return isCrossJieqiKnownHour
        ? formatMarkdownSectionsRule(['双盘共性底盘', '交节前后差异', '出生记录分钟级核对指引', '早年养育与长远潜质建议'])
        : formatMarkdownSectionsRule(['共性底盘', '时辰分化焦点', '出生记录核对与成长观察点', '养育与下一步建议']);
    }
    if (isCrossJieqiKnownHour) {
      return formatMarkdownSectionsRule(['双盘共性底盘', '交节前后差异', '出生记录核对线索', '下一步建议']);
    }
    return formatMarkdownSectionsRule(['共性底盘', '时辰分化焦点', '定盘核验线索', '下一步建议']);
  }
  return formatMarkdownSectionsRule(['核心结论', '关键依据', '阻力反转', '建议']);
}
