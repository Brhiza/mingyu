import routerRanking from './router-ranking.json';
import {
  CALIBRATION_NATAL_METHODS, CLASSIFIER_METHODS, DEEP_METHODS, DIVINATION_METHODS, FOLK_SIGNS_METHODS, METHOD_LABELS,
  NATAL_METHODS, QUICK_METHODS, WESTERN_CARDS_METHODS,
  CHART_INTENT_PATTERN, matchDivinationIntent, matchExplicitMethod, matchSecondaryMethods, prepareQuery,
  type BirthTimeStatus, type DepthPref, type MethodId, type RouterInput,
  type TraditionPref,
} from './features';
import { getMultiTaskPredictor, type MultiTaskPrediction } from './runtime-hook';
import { scoreDomain, scoreFramework, type DetectedDomainResult, type RecommendedFrameworkResult } from './frameworks';
import { EXCLUDED_ROUTER_METHODS, loadLocalRouterPreferences, loadLocalRouterSettings, scoreLocalMethodHistory } from './local-preferences';
import { PHONE_NUMBER, PLATE_SRC } from './text-patterns';

export { CLASSIFIER_METHODS, METHOD_LABELS, type BirthTimeStatus, type DepthPref, type MethodId, type RouterInput, type TraditionPref };
export {
  inferFortuneScope, inferSemanticTimeIntent,
  type FortuneScope, type FortuneScopeFocus, type SemanticTimeIntentResult,
} from './fortune-scope';
export {
  DOMAIN_DEFINITIONS, PROMPT_FRAMEWORKS, type DetectedDomainResult, type DomainId,
  type FrameworkId, type RecommendedFrameworkResult,
} from './frameworks';
export { loadLocalRouterPreferences, recordLocalRouterMethodChoice, resetLocalRouterPreferences } from './local-preferences';

export interface MethodRecommendation {
  method: MethodId;
  label: string;
  confidence: number;
  reason: string;
  missingInfoHint: string;
  calibrationSuggested: boolean;
}

export interface RouterResult {
  recommendations: MethodRecommendation[];
  detectedDomain: DetectedDomainResult;
  recommendedFramework: RecommendedFrameworkResult | null;
  noRecommendationReason?: string;
  calibrationSuggested: boolean;
  latencyMs: number;
}

const methods = CLASSIFIER_METHODS;
const methodIndex = new Map(methods.map((method, index) => [method, index]));

const METHOD_BASE_REASONS: Partial<Record<MethodId, string>> = routerRanking.reasons;

const CHINESE_YEAR = /(?:19|20)\d{2}年/;
const NUMBER_ENERGY_HINT_RE = new RegExp(String.raw`(?:${PHONE_NUMBER}|尾号\s*\d{3,4}|${PLATE_SRC})`, 'i');
const DATE_TIME_HINT = (query: string) =>
  /(?:19|20)\d{2}(?:年\d{1,2}月\d{1,2}[日号]|[-/.]\d{1,2}[-/.]\d{1,2})/.test(query) &&
  /(\d{1,2}\s*[点时:]|\b(早上|上午|中午|下午|晚上|凌晨|半夜))/.test(query);
const CITY_HINT = /北京|上海|广州|深圳|成都|杭州|南京|武汉|西安|重庆|长沙|青岛|拉萨|乌鲁木齐|哈尔滨|城市/;
const GENDER_HINT = /男|女|老公|老婆|男友|女友|男孩|女孩|男宝|女宝|先生|女士/;
type InfoHint = (query: string, birthTime: BirthTimeStatus, hasFacing: boolean) => string;

const natalHint: InfoHint = (query, birthTime) => {
  if (birthTime === 'unknown') return '请提供你的出生年月日、性别，以及过往 1～2 件记忆深刻的大事年份（如毕业、换工作、婚恋），方便系统帮你做候选时辰考时定盘。';
  if (birthTime === 'range') return '请提供你的出生年月日、大致出生时间范围（如上午 9～11 点）与性别。';
  return DATE_TIME_HINT(query) && GENDER_HINT.test(query) ? '' : '请补充你的出生年月日、出生时辰（或两小时内范围）与性别。';
};
const locationHint: InfoHint = (query) => DATE_TIME_HINT(query) && CITY_HINT.test(query) ? '' : '请提供精确到分钟的出生年月日时，以及出生城市（用于计算经纬度与真太阳时/上升宫位）。';
const rangeHint: InfoHint = () => '请提供出生年月日、出生城市，以及尽量缩小后的可能出生时间段（如上午 8:00～10:00）。';
const synastryHint: InfoHint = (_, birthTime) => birthTime === 'unknown' ? '请提供双方的出生年月日、性别及已知的大致时段（系统会自动对比未知时辰候选组合）。' : '请提供你和对方两人的出生年月日时与性别。';
const INFO_HINTS: Partial<Record<MethodId, InfoHint>> = {
  bazi: natalHint, ziwei: natalHint, 'bazi-ziwei': natalHint, 'qimen-lifetime': natalHint,
  astrolabe: locationHint, qizheng: locationHint, 'astrolabe-range': rangeHint, 'qizheng-range': rangeHint,
  vedic: locationHint, 'human-design': locationHint,
  suyao: (q) => DATE_TIME_HINT(q) ? '' : '请提供出生年月日（如有具体出生时间可一并补充，用于精确核对恒星真宿）。',
  maya: (q) => /(?:19|20)\d{2}(?:年\d{1,2}月\d{1,2}[日号]|[-/.]\d{1,2}[-/.]\d{1,2})/.test(q) ? '' : '请提供公历出生年月日（合盘可补充对方生日）。',
  horary: (q) => CITY_HINT.test(q) ? '' : '古典卜卦默认按当下时刻起盘；如需精确计算问卜地宫位与上升点，请补充当前所在城市。',
  'bazi-synastry': synastryHint, 'ziwei-synastry': synastryHint,
  minglu: (q) => DATE_TIME_HINT(q) && CITY_HINT.test(q) && GENDER_HINT.test(q) ? '' : '请提供精确出生年月日时、性别与出生城市，以便一次性聚合八字、紫微、星盘与八宅。',
  'astrolabe-synastry': () => '请提供双方的精确出生年月日时以及各自的出生城市。',
  'bazi-reverse': () => '请提供完整的年月日时四柱干支，以及大致的出生年代区间（如 1980～2000 年）。',
  bazhai: (q) => CHINESE_YEAR.test(q) && GENDER_HINT.test(q) ? '' : '请提供主要居住者的出生年份、性别，以及房屋/房间的大致坐向（如坐北朝南）。',
  xuankong: (q, _, facing) => CHINESE_YEAR.test(q) &&
    (facing || /\d{1,3}\s*度|坐[子丑寅卯辰巳午未申酉戌亥乾坤艮巽壬丙甲庚乙辛癸丁东西南北]/.test(q)) ? '' : '请提供房屋建造（或大修入住）年份，以及精确坐山朝向或罗盘测量度数。',
  residential: () => '请提供主要居住者的出生年份与性别、房屋建造年份，以及尽量精确的房屋坐向角度。',
  almanac: () => '请提供你想筛选的大致日期范围，以及主要参与人的出生年份（用于自动避开生肖冲克）。',
  'number-energy': (q) => NUMBER_ENERGY_HINT_RE.test(q)
    ? '' : '请提供完整的手机号码、车牌号或门牌号数字组合。',
  'chinese-naming': () => '请告知姓氏、性别、倾向一字还是二字名，以及是否有辈分字、忌用字或希望结合生辰。',
  fortune: (_, birthTime) => birthTime === 'exact' ? '如已填生辰将自动生成个人专属流运；不填也可直接看通用运势节律。' : '',
};

function explainMethod(method: MethodId, birthTime: BirthTimeStatus, calibration: boolean, explicit: boolean): string {
  const base = METHOD_BASE_REASONS[method] ?? '';
  const label = METHOD_LABELS[method];
  if (explicit) return `你明确指定了【${label}】，${base}`;
  if (birthTime !== 'unknown') return base;
  if (calibration) return `你问的是长期命局/合盘且暂不知精确时辰，建议先走【${label}】的未知时辰考时定盘路径：${base}`;
  return DIVINATION_METHODS.has(method)
    ? `你问的是具体事件的当下结果，无生辰时直接用免生辰占卜【${label}】最合适：${base}` : base;
}

type Bonuses = Partial<Record<MethodId, number>>;
type GroupBonus = readonly [methods: Iterable<MethodId>, amount: number];
const NON_CHINESE_OTHER_METHODS: readonly MethodId[] = ['runes', 'horary', 'human-design', 'maya', 'vedic'];
const WESTERN_NATAL_OTHER_METHODS: readonly MethodId[] = ['vedic', 'human-design', 'maya'];
const FOLK_OTHER_METHODS: readonly MethodId[] = ['sanshan-shengbei', 'yapai'];
const UTILITY_TOOL_METHODS = new Set<MethodId>([
  'almanac', 'calendar', 'character-query', 'chinese-name', 'chinese-naming',
  'number-energy', 'fortune', 'bazhai', 'xuankong', 'residential', 'bazi-reverse',
]);
const TRADITION_BONUSES: Record<TraditionPref, readonly GroupBonus[]> = {
  any: [],
  eastern: [[WESTERN_CARDS_METHODS, -0.75], [NON_CHINESE_OTHER_METHODS, -0.75]],
  western_cards: [[WESTERN_CARDS_METHODS, 0.85], [WESTERN_NATAL_OTHER_METHODS, 0.55], [FOLK_SIGNS_METHODS, -0.6]],
  folk_signs: [[FOLK_SIGNS_METHODS, 2.95], [WESTERN_CARDS_METHODS, -0.6]],
};
const DEPTH_BONUSES: Record<DepthPref, readonly GroupBonus[]> = {
  standard: [],
  quick: [[QUICK_METHODS, 0.35], [DEEP_METHODS, -0.2]],
  deep: [[DEEP_METHODS, 0.35], [QUICK_METHODS, -0.15]],
};
const RANGE_METHODS: Partial<Record<MethodId, MethodId>> = { astrolabe: 'astrolabe-range', qizheng: 'qizheng-range' };
const RANGE_BONUSES = [
  ['astrolabe-range', /星盘|上升|西洋|占星|西占/], ['qizheng-range', /七政|果老|宿度/],
] as const;
const EXCLUDED_METHODS = new Set(EXCLUDED_ROUTER_METHODS);
const NATAL_METHOD_SET = new Set(NATAL_METHODS);
const NATAL_PENALTIES: readonly MethodId[] = ['astrolabe', 'qizheng', 'minglu', 'qimen-lifetime'];
const MANUAL_METHODS: readonly MethodId[] = ['liuyao', 'tarot', 'lenormand', 'ssgw', 'zhuge', 'meihua'];

const UNKNOWN_CALIBRATION_PREFERRED = [...CALIBRATION_NATAL_METHODS].filter(
  (method) => method !== 'qimen-lifetime' && method !== 'bazi-reverse',
);
const UNKNOWN_BONUSES: Record<'long' | 'short', readonly GroupBonus[]> = {
  long: [
    [UNKNOWN_CALIBRATION_PREFERRED, 0.85],
    [NATAL_PENALTIES.filter((method) => method !== 'minglu'), -1.4],
    [['minglu'], -0.7],
  ],
  short: [[DIVINATION_METHODS, 0.55], [CALIBRATION_NATAL_METHODS, -0.6], [NATAL_PENALTIES, -1.2]],
};
const LOGIT_TEMPERATURE = 2.0;

function topProbabilities(scores: Float64Array, disabled: (method: MethodId) => boolean) {
  const max = Math.max(...scores);
  let total = 0;
  const probabilities = scores.map((score) => {
    const value = Math.exp(score - max);
    total += value;
    return value;
  });
  probabilities.forEach((value, index) => { probabilities[index] = value / total; });
  const top = methods.flatMap((method, index) => disabled(method) ? [] : [{ method, prob: probabilities[index] }])
    .sort((left, right) => right.prob - left.prob).slice(0, 3);
  return { top, probabilities };
}

export function recommendMethods(input: RouterInput): RouterResult {
  const start = performance.now();
  const latency = () => Number((performance.now() - start).toFixed(3));
  const query = (input.query || '').trim();
  const prepared = prepareQuery(query);
  const { text: normalized, positiveText, wild, longTerm, shortTerm, twoPerson } = prepared;
  const settings = loadLocalRouterSettings();
  const bt = input.birthTimeStatus ?? 'not_provided';
  const trad = input.traditionPref ?? settings.traditionPref;
  const depth = input.depthPref ?? 'standard';
  const hasFacing = Boolean(input.hasHouseFacing);
  const explicit = matchExplicitMethod(query, normalized);

  const describe = (method: MethodId, confidence: number, named: boolean, calibration: boolean, secondary = false) => {
    const reason = explainMethod(method, bt, calibration, named);
    return {
      method, label: METHOD_LABELS[method], confidence,
      reason: secondary ? `兼顾你提问中的次要诉求：${reason}` : reason,
      missingInfoHint: INFO_HINTS[method]?.(normalized, bt, hasFacing) ?? '',
      calibrationSuggested: calibration,
    };
  };
  const finish = (recommendations: MethodRecommendation[]): RouterResult => {
    const primary = recommendations.at(0);
    const detectedDomain = scoreDomain(normalized, primary?.method);
    return {
      recommendations, detectedDomain,
      recommendedFramework: primary ? scoreFramework(normalized, primary.method, detectedDomain) : null,
      ...(!primary && { noRecommendationReason: '目前没有启用的自动推荐术数，可直接点名所需术数。' }),
      calibrationSuggested: primary?.calibrationSuggested ?? false, latencyMs: latency(),
    };
  };
  if (explicit && EXCLUDED_METHODS.has(explicit)) {
    return finish([describe(explicit, 1, true, false)]);
  }
  const predictor = getMultiTaskPredictor();
  const neural: MultiTaskPrediction = predictor ? predictor(query, {
    birthTimeStatus: bt,
    traditionPref: trad,
    depthPref: depth,
    hasManualCast: input.hasManualCast,
    hasHouseFacing: input.hasHouseFacing,
  }) : {
    methodLogits: new Float64Array(methods.length),
    methodProbs: new Float64Array(methods.length),
    topic: { top: 'general', confidence: 0, probs: {} as MultiTaskPrediction['topic']['probs'] },
    framework: { top: 'quick-verdict', confidence: 0, probs: {} as MultiTaskPrediction['framework']['probs'] },
    relationship: { top: 'none', confidence: 0, probs: {} as MultiTaskPrediction['relationship']['probs'] },
    timeIntent: { top: 'none', confidence: 0, probs: {} as MultiTaskPrediction['timeIntent']['probs'] },
    qualityFlags: { hasStage: 0, hasTime: 0 },
    interactionMode: { top: 'single_event', confidence: 0, probs: {} as MultiTaskPrediction['interactionMode']['probs'] },
    emotionalTone: { top: 'neutral', confidence: 0, probs: {} as MultiTaskPrediction['emotionalTone']['probs'] },
  };
  const scores = Float64Array.from(neural.methodLogits, (value) => value / LOGIT_TEMPERATURE);
  const range = bt === 'range' || bt === 'unknown';
  const explicitRange = explicit && range ? RANGE_METHODS[explicit] : undefined;
  const disabledMethods = input.disabledMethods ?? settings.disabledMethods;
  const isDisabled = (method: MethodId) =>
    method !== explicit && method !== explicitRange && (EXCLUDED_METHODS.has(method) || disabledMethods.includes(method));
  const preference = (supplied: MethodId | null | undefined, stored: MethodId | null) => {
    const method = supplied === undefined && settings.preferenceWeight !== 'off' ? stored : supplied;
    return method && !isDisabled(method) ? method : null;
  };
  const preferredChart = preference(input.preferredChart, settings.preferredChart);
  const preferredDivination = preference(input.preferredDivination, settings.preferredDivination);
  const withRange = (method: MethodId) => (range && RANGE_METHODS[method]) || method;
  const divination = explicit ? null : matchDivinationIntent(positiveText);
  const chart = !explicit && !divination && CHART_INTENT_PATTERN.test(positiveText);
  const add = (method: MethodId, amount: number) => {
    const index = methodIndex.get(method);
    if (index !== undefined) scores[index] += amount;
  };
  const addAll = (bonuses: Bonuses) => {
    for (const [method, amount] of Object.entries(bonuses)) add(method as MethodId, amount);
  };
  const addGroups = (groups: readonly GroupBonus[]) => {
    for (const [group, amount] of groups) for (const method of group) add(method, amount);
  };
  const ensureTop = (method: MethodId, margin: number) => {
    const index = methodIndex.get(method);
    if (index === undefined) return;
    let maxOther = -Infinity;
    for (let i = 0; i < scores.length; i++) {
      if (i !== index && scores[i] > maxOther) maxOther = scores[i];
    }
    if (scores[index] < maxOther + margin) scores[index] = maxOther + margin;
  };

  if (explicit) {
    if (explicitRange) {
      ensureTop(explicitRange, 2.4);
      const expIdx = methodIndex.get(explicit);
      const rangeIdx = methodIndex.get(explicitRange);
      if (expIdx !== undefined && rangeIdx !== undefined) {
        scores[expIdx] = Math.max(scores[expIdx] + 0.4, scores[rangeIdx] - 1.4);
      }
    } else {
      ensureTop(explicit, 2.2);
      if (methodIndex.has(explicit) && DIVINATION_METHODS.has(explicit)) add('fortune', -1.6);
    }
  } else {
    if (wild === 'pure_birthdate') {
      if (preferredChart && trad === 'any') ensureTop(withRange(preferredChart), 1.4);
      else if (trad === 'western_cards') {
        add(range ? 'astrolabe-range' : 'astrolabe', 2.6);
        add('bazi', 0.8);
        add('ziwei', 0.7);
      } else addAll(routerRanking.defaultNatal);
    } else if (wild === 'pure_two_birthdates') {
      addAll(trad === 'western_cards' ? routerRanking.westernSynastry : routerRanking.synastry);
    } else if (wild) addAll(routerRanking.structured[wild]);

    const birthdateCount =
      positiveText.match(
        /(?:19\d{2}|20[0-2]\d|(?<!\d)(?:[5-9]\d|0\d|1\d|2[0-9]))[-/.年]\s*(?:农历|阴历|公历|阳历)?\s*(?:\d{1,2}|[正冬腊一二三四五六七八九十]{1,2})[-/.月]/g,
      )?.length ?? 0;
    if (!wild && !divination && !chart && twoPerson && birthdateCount >= 2) {
      addAll(trad === 'western_cards' ? routerRanking.westernSynastry : routerRanking.synastry);
    }
    if (!explicit && !twoPerson && birthdateCount <= 1 && neural.interactionMode.top !== 'two_person') {
      addGroups([[['bazi-synastry', 'ziwei-synastry', 'astrolabe-synastry'], -1.4]]);
    }
    if (!explicit && !/黄历|择日|吉日|日子|搬家|开业|嫁娶|动土|剖腹产/.test(positiveText) &&
      (neural.emotionalTone.top === 'urgent_crisis' || /被裁|丢包|丢了/.test(positiveText))) {
      add('almanac', -1.2);
    }

    if (divination) {
      add('fortune', -2.6);
      addGroups([[NATAL_METHODS, -1.2]]);
      const { preferred: amount, methods } = routerRanking.divination[divination];
      if (amount && preferredDivination) ensureTop(preferredDivination, 1.8);
      else addAll(divination === 'cards' && preferredDivination === 'lenormand' ? routerRanking.lenormand : methods);
    } else if (chart) {
      if (preferredChart) ensureTop(withRange(preferredChart), 1.4);
      else {
        add(withRange('bazi'), 2.1);
        add('ziwei', 0.8);
      }
    }
    if (!divination && depth === 'deep' && /(?:选a.*选b|二选一|权衡.*利弊|策略|博弈|谈判)/.test(positiveText)) {
      add('qimen', 0.6);
    }
    if (!divination && !chart && !wild && !twoPerson && bt !== 'exact' &&
      /(?:今日|今天|本月|这个月|每周|本周|今年|流年).*运势|看(?:一下|看|下)?运势/.test(positiveText)) {
      ensureTop('fortune', 1.2);
    }
    if (trad === 'folk_signs') {
      let neuralTopIdx = 0;
      for (let i = 1; i < neural.methodProbs.length; i++) {
        if (neural.methodProbs[i] > neural.methodProbs[neuralTopIdx]) neuralTopIdx = i;
      }
      const neuralTopMethod = methods[neuralTopIdx];
      const neuralTopProb = neural.methodProbs[neuralTopIdx] ?? 0;
      addGroups([[WESTERN_CARDS_METHODS, -0.6]]);
      if (UTILITY_TOOL_METHODS.has(neuralTopMethod) && neuralTopProb >= 0.35) {
        // Keep neural preference for pure utility/tool queries instead of forcing folk lots
      } else if (
        FOLK_OTHER_METHODS.includes(neuralTopMethod) &&
        neuralTopProb >= 0.45 &&
        /圣[筶杯]|木杯|红木|正.*反|筊|牙牌|骨牌|天九/.test(positiveText)
      ) {
        addGroups([[FOLK_OTHER_METHODS, 1.5]]);
      } else if (neuralTopMethod === 'zhuge' && neuralTopProb >= 0.4) {
        add('zhuge', 2.95);
      } else {
        addGroups(TRADITION_BONUSES.folk_signs);
      }
    } else {
      addGroups(TRADITION_BONUSES[trad] ?? []);
    }
    addGroups(DEPTH_BONUSES[depth] ?? []);
  }

  const neuralLong = !shortTerm && (neural.timeIntent.top === 'lifetime' || neural.timeIntent.top === 'medium_term') && neural.timeIntent.confidence >= 0.7;
  const neuralShort = !longTerm && (neural.timeIntent.top === 'short_term' || neural.timeIntent.top === 'instant_event') && neural.timeIntent.confidence >= 0.7;
  const longOnly = (longTerm || neuralLong) && !shortTerm;
  const shortOnly = (shortTerm || neuralShort) && !longTerm && !longOnly;
  if (bt === 'unknown' && (longOnly || shortOnly)) {
    addGroups(UNKNOWN_BONUSES[longOnly ? 'long' : 'short']);
    if (!explicit) add('qimen-lifetime', -1.8);
    if (!explicit && wild !== 'pure_four_pillars' && !/反推|倒推|四柱|干支/.test(positiveText)) {
      add('bazi-reverse', -1.5);
    }
    if (longOnly && twoPerson) {
      add('bazi-synastry', 0.8);
      add('ziwei-synastry', 0.6);
    }
    if (twoPerson && trad !== 'western_cards') {
      add('astrolabe-synastry', -1.2);
    }
  }
  if (bt === 'range' && !explicit) {
    for (const [method, pattern] of RANGE_BONUSES) {
      if (pattern.test(positiveText)) add(method, 1.2);
    }
  }
  if (input.hasManualCast) for (const method of MANUAL_METHODS) add(method, 0.45);
  if (hasFacing) addAll(routerRanking.facing);
  if (!explicit && !divination && !chart && !wild) {
    const topMethod = methods[scores.indexOf(Math.max(...scores))];
    const boost = settings.preferenceWeight === 'strong' ? 1.15 : settings.preferenceWeight === 'off' ? 0 : 0.42;
    if (boost && preferredDivination && (DIVINATION_METHODS.has(topMethod) || shortOnly)) add(preferredDivination, boost);
    if (boost && preferredChart && (NATAL_METHOD_SET.has(topMethod) || (longOnly && !twoPerson))) add(preferredChart, boost);
    if (settings.learnFromHistory) {
      const { counts } = loadLocalRouterPreferences();
      for (const method of methods) add(method, scoreLocalMethodHistory(method, counts));
    }
  }

  scores.forEach((_, index) => {
    if (isDisabled(methods[index])) scores[index] = -Infinity;
  });
  const { top, probabilities } = topProbabilities(scores, isDisabled);
  if (!top.length) return finish([]);
  const primary = top[0].method;
  const secondary = wild ? undefined : matchSecondaryMethods(positiveText, primary).find((method) => !isDisabled(method));
  let promoted: MethodId | undefined;
  if (secondary && !top.some(({ method }) => method === secondary)) {
    const index = methodIndex.get(secondary);
    const probability = index === undefined ? 0.01 : probabilities[index];
    const capped = Math.min((top[1] ?? top[0]).prob, Math.max(probability, (top[2]?.prob ?? 0) * 0.92, 0.01));
    top[Math.min(top.length, 2)] = { method: secondary, prob: capped };
    promoted = secondary;
  }
  const recommendations = top.map(({ method, prob }, index) => {
    const calibration = bt === 'unknown' && CALIBRATION_NATAL_METHODS.has(method) && method !== 'bazi-reverse';
    return describe(method, Number(prob.toFixed(4)), index === 0 && method === explicit, calibration, method === promoted);
  });
  return finish(recommendations);
}
