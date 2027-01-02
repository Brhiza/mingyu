import { parseQuestionContext, type QuestionTopic } from './question-context';
import { formatCappedList } from './shared/list-format';

export const HETU_WUXING_BY_DIGIT = ['土', '水', '火', '木', '金', '土', '水', '火', '木', '金'] as const;

type FocusTopic = Exclude<QuestionTopic, 'general'>;

const TOPIC_TITLES: Record<FocusTopic, string> = {
  shiye: '事业', caifu: '求财', ganqing: '感情', guaishen: '健康',
  lost: '失物', litigation: '官非', academic: '学业', house: '家宅',
  travel: '出行', family: '家庭', social: '人际', decision: '抉择',
};

function resolveTopic(question: string, selected?: QuestionTopic): FocusTopic | null {
  if (selected) return selected === 'general' ? null : selected;
  const trimmed = question.trim();
  if (!trimmed) return null;
  const ctx = parseQuestionContext(trimmed);
  return ctx.inferredTopic === 'general' ? null : (ctx.inferredTopic as FocusTopic);
}

// ---------- 1. 三山国王灵签 ----------
export interface SsgwTopicData {
  number: number;
  title: string;
  poem: string;
  details: Record<string, string>;
  ganzhi: { year: string; month: string; day: string; hour: string };
}

const SSGW_SKIP_KEYS = new Set(['吉凶', '解签总论', '此签核心', '核心寓意', '行动建议', '风险提醒', '提醒']);
const SSGW_KEY_RE: Record<FocusTopic, RegExp> = {
  shiye: /事业|求职|创业|晋升|职场|工作|功名|谋事/u,
  caifu: /求财|财运|理财|投资|生意/u,
  ganqing: /婚姻|感情|姻缘|伴侣|单身/u,
  guaishen: /健康|养生|疾病|长寿/u,
  lost: /失物|寻物/u,
  litigation: /官司|诉讼|谈判|冲突|谣言/u,
  academic: /学业|学习|考试|备考|读书|进修/u,
  house: /家宅|家居|移徙|迁居/u,
  travel: /出行|返乡|游子|行人/u,
  family: /家庭|父母|长辈|子女/u,
  social: /人际|处世|合作|沟通|交友|团队|识人/u,
  decision: /决策|判断|选择/u,
};
const SSGW_FALLBACK_CUE: Record<FocusTopic, string> = {
  shiye: '主责权推进、实绩积累与机遇承接时机',
  caifu: '主财源进退节度、正财积累与防损风控',
  ganqing: '主双方诚意呼应、沟通分寸与缘分深浅',
  guaishen: '传统签文仅作作息心境调养参考，非医疗诊断；有恙须正规就医检查',
  lost: '依签面显隐顺逆推寻去向，顺吉之签仍宜及早沿原动线查找',
  litigation: '重理据是否站稳、文书细节及以和止争的回旋余地',
  academic: '重基础功夫是否扎实、审题心态与循序进取',
  house: '重居处安宁、内部秩序与渐进修整，忌仓促大动',
  travel: '重动静时机、沿途照应与行程稳妥预案',
  family: '重长幼体谅、家门和顺与日常职责分明',
  social: '重识人分寸、立信守约与退一步的转圜空间',
  decision: '对照签文吉凶条件先审退路与前置条件，再定进退',
};

export function buildSsgwTopicFocus(data: SsgwTopicData, question: string, selected?: QuestionTopic): string {
  const topic = resolveTopic(question, selected);
  if (!topic) return '';
  const allTopics: FocusTopic[] = selected
    ? [topic]
    : [...new Set([topic, ...(parseQuestionContext(question.trim()).allTopics ?? []).filter((t): t is FocusTopic => t !== 'general')])];
  const title = allTopics.map((t) => TOPIC_TITLES[t]).join('·');
  const seenKeys = new Set<string>();
  const matched: Array<[string, string]> = [];
  for (const t of allTopics) {
    const pattern = SSGW_KEY_RE[t];
    for (const [k, v] of Object.entries(data.details)) {
      if (SSGW_SKIP_KEYS.has(k) || !v.trim() || !pattern.test(k) || seenKeys.has(k)) continue;
      seenKeys.add(k);
      matched.push([k, v.trim()]);
    }
  }
  const fortune = data.details['吉凶']?.trim() || data.title;
  const core = data.details['此签核心']?.trim() || data.details['核心寓意']?.trim() || data.poem;
  const advice = data.details['行动建议']?.trim();
  const risk = data.details['风险提醒']?.trim() || data.details['提醒']?.trim();
  const gz = `${data.ganzhi.year}年 ${data.ganzhi.month}月 ${data.ganzhi.day}日 ${data.ganzhi.hour}时`;

  const detailLine = matched.length
    ? `分类实盘命中：${formatCappedList(matched, 6, { sep: '；', unit: '项', render: ([k, v]) => `「${k}」${v}` })}`
    : `分类实盘检索：第${data.number}签未单列「${title}」分类键，依签诗与核心寓意落位（${core}）。`;
  const boundary = allTopics.includes('guaishen') ? '；注意：传统签文非医疗诊断，身体不适请正规就医。' : '';

  return [
    `【三山灵签占事专轴·${title}】`,
    `签面与时令：第${data.number}签「${fortune}」｜占时干支 ${gz}。`,
    detailLine,
    `专轴研判：${SSGW_FALLBACK_CUE[topic]}${advice ? `；建议：${advice}` : ''}${risk ? `；提醒：${risk}` : ''}${boundary}`,
  ].join('\n');
}

// ---------- 2. 三山圣筶 ----------
export interface SanshanTopicData {
  slots: ReadonlyArray<{ slot: number; seat: string; domain: string; label: string; kind: string }>;
  base: { juNumber: number; balance: number; tripod: { name: string } };
  target: { juNumber: number; balance: number; tripod: { name: string } };
  evolution: {
    mode: string;
    trend: string;
    trendDelta: number;
    hasPendingRecast: boolean;
    recastTraces?: ReadonlyArray<{ seat: string; finalLabel: string; status: string }>;
  };
  patrol: { final: { name: string; stance: string }; changed: boolean };
  climate: { name: string; nature: string };
  timingClues: { pace: string; window: string };
}

const SANSHAN_AXIS: Record<FocusTopic, { slots: [number, number]; angle: string }> = {
  shiye: { slots: [2, 3], angle: '以独山收口定推进决断，兼察巡境外势配合与明山执行枢纽' },
  caifu: { slots: [0, 2], angle: '先看巾山底盘承受力，再看独山收口能否落袋保本' },
  ganqing: { slots: [1, 0], angle: '重明山往来回应与巾山各自心意根基，忌单边硬推' },
  guaishen: { slots: [0, 3], angle: '民俗筶象仅作起居劳逸参考（非医疗诊断），重巾山自身元气与外候顺逆' },
  lost: { slots: [1, 3], angle: '借明山往来动线与巡境外缘线索回溯去向与经手处' },
  litigation: { slots: [2, 1], angle: '独山立界定止损线，明山查清交互口径与理据衔接' },
  academic: { slots: [0, 2], angle: '巾山看平时积淀根基，独山看临场发挥与答题收口' },
  house: { slots: [0, 3], angle: '巾山察居所根本安稳，巡境察周边外缘与环境气场' },
  travel: { slots: [3, 1], angle: '巡境察外境通畅度，明山察沿途转承衔接与节奏缓冲' },
  family: { slots: [0, 1], angle: '巾山顾家中底气，明山理顺长幼亲属间日常沟通' },
  social: { slots: [1, 3], angle: '明山察彼此往来诚意，巡境看外部圈层助力深浅' },
  decision: { slots: [2, 0], angle: '紧扣独山取舍关口与巾山底线条件，有笑杯活眼先看复掷转折' },
};

export function buildSanshanTopicFocus(data: SanshanTopicData, question: string, selected?: QuestionTopic): string {
  const topic = resolveTopic(question, selected);
  if (!topic) return '';
  const title = TOPIC_TITLES[topic];
  const cfg = SANSHAN_AXIS[topic];
  const focusSeats = cfg.slots.map((idx) => {
    const s = data.slots[idx];
    return s ? `${s.seat}(${s.domain}·${s.label})` : '';
  }).filter(Boolean).join('、');

  const deltaStr = data.evolution.trendDelta > 0 ? `+${data.evolution.trendDelta}` : String(data.evolution.trendDelta);
  const recastNote = data.evolution.recastTraces?.length
    ? `；复掷落点：${data.evolution.recastTraces.map((r) => `${r.seat}→${r.finalLabel}`).join('、')}`
    : '';
  const unsettled = data.evolution.hasPendingRecast || data.evolution.recastTraces?.some(t => t.status === 'suspended');
  const balanceText = data.base.juNumber === data.target.juNumber && !unsettled
    ? `本之同局第${data.base.juNumber}局（衡平${data.base.balance}·${data.evolution.mode}）`
    : `本局第${data.base.juNumber}局(衡平${data.base.balance})→之局第${data.target.juNumber}局(衡平${data.target.balance})，形态「${data.evolution.mode}」·走势「${data.evolution.trend}」(${deltaStr})${recastNote}`;

  return [
    `【三山圣筶占事专轴·${title}】`,
    `圣位落点：主参 ${focusSeats}；${cfg.angle}。`,
    `阴阳消长：${balanceText}；${unsettled ? '暂列' : ''}营盘「${data.patrol.final.name}」（${data.patrol.final.stance}${data.patrol.changed ? '·经活眼变阵' : ''}）。`,
    `候气与核验窗：${data.climate.name}（${data.climate.nature}），节奏「${data.timingClues.pace}」，${unsettled ? '历法背景' : '观测窗'}「${data.timingClues.window}」。`,
  ].join('\n');
}

// ---------- 3. 诸葛神数 ----------
export type ZhugeTopicData =
  | {
      mode: 'text' | 'numbers';
      number: number;
      digits: readonly number[];
      sign: { poem: string };
      interpretation: { imageMeaning: string; interpretation: string; condition: string };
    }
  | {
      mode: 'coins';
      number: number;
      name: string;
      grade: string;
      poem: string;
      draws: ReadonlyArray<{ polarity: string }>;
      interpretation: { imageMeaning: string; interpretation: string; condition: string };
    };

export const XIANTIAN_BAGUA = ['坤', '乾', '兑', '离', '震', '巽', '坎', '艮'] as const;
const ZHUGE_TOPIC_GUIDE: Record<FocusTopic, string> = {
  shiye: '重签/卦象所指行事条件与发力位，先对齐关键门槛再扩步',
  caifu: '重财源虚实与条件约束，顺势可进取而条件未齐忌垫资',
  ganqing: '重彼此诚意契合度与表态时机，莫只凭一厢情愿强求',
  guaishen: '传统签卦仅作起居调养参考，非医疗诊断；不适请及时正规就医',
  lost: '依取象动静与阴阳趋向研判寻觅方向及近期能否见踪',
  litigation: '重理据与条件制约，条件顺明利和解落定，阻滞宜先固证据',
  academic: '重基础功夫与临场心境，按签卦条件补齐薄弱项',
  house: '重居所安稳、邻里气场与整饬时机，忌逆势大兴土木',
  travel: '重行止条件与中途变数提示，阳进顺平利出行而阴滞宜缓',
  family: '重家门和气与长幼分寸，顺情沟通胜于硬性要求',
  social: '重言辞分寸与搭档可信度，察其所行是否与签条件相符',
  decision: '紧扣签卦转机条件先核实前提，再定进退取舍',
};

export function buildZhugeTopicFocus(data: ZhugeTopicData, question: string, selected?: QuestionTopic): string {
  const topic = resolveTopic(question, selected);
  if (!topic) return '';
  const title = TOPIC_TITLES[topic];

  if (data.mode === 'coins') {
    const yang = data.draws.filter((d) => d.polarity === '阳').length;
    const yin = data.draws.length - yang;
    const yinYangTone = yang > yin ? `阳多阴少(${yang}阳${yin}阴，取动象)` : yin > yang ? `阴多阳少(${yang}阳${yin}阴，取静象)` : `${yang}阳${yin}阴`;
    const gradeTone = /凶|不吉|下/.test(data.grade) ? '卦等示警，宜先收紧风控' : /吉|上上|上平/.test(data.grade) ? '卦等偏顺，宜顺势推进' : '卦等居中，重稳步兑现';
    return [
      `【诸葛占事专轴·${title}】`,
      `五钱卦象：第${data.number}卦「${data.name}」（${data.grade}·${gradeTone}），${yinYangTone}。`,
      `取象与释义：${data.interpretation.imageMeaning}${data.interpretation.interpretation}`,
      `条件与专轴：${data.interpretation.condition} ${ZHUGE_TOPIC_GUIDE[topic]}。`,
    ].join('\n');
  }

  const [d1 = 0, d2 = 0, d3 = 0] = data.digits;
  const elems = data.digits.map((d) => HETU_WUXING_BY_DIGIT[d % 10]).join('·');
  const upper = XIANTIAN_BAGUA[d1 % 8]!;
  const lower = XIANTIAN_BAGUA[d2 % 8]!;
  const movingLine = (d3 % 6) || 6;
  const lineLayer = movingLine <= 3 ? '内卦初至三爻动（重自身根基与近端筹备）' : '外卦四至上爻动（重外部协同与节点收口）';

  return [
    `【诸葛占事专轴·${title}】`,
    `签理与数象：第${data.number}签｜尾数五行(${elems})，先天上${upper}下${lower}·第${movingLine}爻动（${lineLayer}）。`,
    `主旨与取象：${data.interpretation.imageMeaning}${data.interpretation.interpretation}`,
    `条件与专轴：${data.interpretation.condition} ${ZHUGE_TOPIC_GUIDE[topic]}。`,
  ].join('\n');
}
