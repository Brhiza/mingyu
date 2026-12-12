import { TIANYI_DAY_NIGHT_TABLES } from '../shared/shensha-tables';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground, type QuestionTopic } from '../question-context';
import type { ZiweiCardsData } from '../ziwei-cards';

const WUXING_CARD_DIRS: Readonly<Record<string, string>> = {
  木: '正东/东南', 火: '正南', 土: '中宫/西南·东北', 金: '正西/西北', 水: '正北',
};
const BRANCH_DIRECTION: Readonly<Record<string, string>> = {
  子: '正北', 丑: '东北', 寅: '东北', 卯: '正东', 辰: '东南', 巳: '东南',
  午: '正南', 未: '西南', 申: '西南', 酉: '正西', 戌: '西北', 亥: '西北',
};

export function buildZiweiCardsDirectionNote(data: ZiweiCardsData, question: string): string {
  const semanticQuestion = stripNegatedClauses(stripQuestionBackground(question));
  if (!/方向|方位|哪边|往哪|何方/u.test(semanticQuestion)) return '';
  const starDirs = data.drawn
    .filter((d) => !/(?:阻碍|阻力|摩擦|忌|扣分)/u.test(d.positionName))
    .slice(0, 4)
    .map((d) => `${d.positionName}·${d.card.nameZh}${d.siHua ? `[${d.siHua}]` : ''}(${d.card.element}→${WUXING_CARD_DIRS[d.card.element] ?? '中'})`)
    .join('、');
  const ky = data.siHuaStem ? TIANYI_DAY_NIGHT_TABLES['jia-wu-geng-chou-wei'][data.siHuaStem] : undefined;
  const kyText = ky
    ? `；${data.siHuaStem}干天魁在${BRANCH_DIRECTION[ky.day] ?? ''}(${ky.day})、天钺在${BRANCH_DIRECTION[ky.night] ?? ''}(${ky.night})`
    : '';
  return `方位参看（五行落方与占干魁钺）：${starDirs}${kyText}。`;
}

export function buildZiweiCardsYearEndNote(divinationTime: string, question: string): string {
  const semanticQuestion = stripNegatedClauses(stripQuestionBackground(question));
  if (!/今年|年内|年底|岁末/u.test(semanticQuestion)) return '';
  const bjMonth = new Date(parseIsoTimestamp(divinationTime) + 8 * 3_600_000).getUTCMonth() + 1;
  return bjMonth >= 10
    ? `时间窗口：占时已近岁末（公历${bjMonth}月），年度突破以年内最后${13 - bjMonth}个月收口变现与铺垫明年为主。`
    : '';
}

type FocusTopic = Exclude<QuestionTopic, 'general'>;

interface TopicStarAxis {
  title: string;
  focusStars: readonly string[];
  cautionStars: readonly string[];
  sihuaHint: string;
  guidance: string;
}

const TOPIC_AXES: Record<FocusTopic, TopicStarAxis> = {
  shiye: {
    title: '事业',
    focusStars: ['紫微', '太阳', '天相', '武曲', '天魁', '天钺', '左辅', '右弼', '天马'],
    cautionStars: ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫'],
    sihuaHint: '权科助掌权成名、禄利实绩，忌防权责扯皮',
    guidance: '重统筹执行、规则协同与外部机遇兑现，忌空担虚名',
  },
  caifu: {
    title: '求财',
    focusStars: ['武曲', '太阴', '天府', '禄存', '天马', '贪狼'],
    cautionStars: ['地劫', '地空', '擎羊', '陀罗', '火星', '铃星'],
    sihuaHint: '化禄与禄存主财源落袋、权稳控盘，忌防垫资破耗',
    guidance: '核对现金流与可兑现资源，先控损耗再谈扩张',
  },
  ganqing: {
    title: '感情',
    focusStars: ['贪狼', '廉贞', '太阴', '天同', '天相', '左辅', '右弼', '文曲'],
    cautionStars: ['巨门', '擎羊', '陀罗', '火星', '铃星', '地空', '地劫'],
    sihuaHint: '禄科增情意默契，化忌易生执念冷战或口舌猜疑',
    guidance: '厘清情感边界与真实期待，重日常沟通胜过口头承诺',
  },
  guaishen: {
    title: '健康',
    focusStars: ['天同', '天梁', '太阳', '太阴', '天机'],
    cautionStars: ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫', '七杀', '廉贞'],
    sihuaHint: '化科利调养复位，化忌叠煞提示作息与情绪负荷',
    guidance: '传统星象仅作作息与压力管理参考，非医疗诊断；有恙须正规就医检查',
  },
  lost: {
    title: '失物',
    focusStars: ['天机', '太阴', '巨门', '天马', '右弼', '天钺'],
    cautionStars: ['地空', '地劫', '陀罗', '铃星'],
    sihuaHint: '禄科多主线索可寻、物未远散，化忌空劫主隐蔽或移位',
    guidance: '顺五行方位与主辅星所在牌位排查动线与暗处角落',
  },
  litigation: {
    title: '官非',
    focusStars: ['廉贞', '天相', '天梁', '巨门', '文昌', '太阳'],
    cautionStars: ['擎羊', '陀罗', '火星', '铃星', '地劫'],
    sihuaHint: '科星利凭据条理与公允协调，忌叠羊陀防条文疏漏或硬碰激化',
    guidance: '重证据留存与规矩边界，能借调解落袋胜过意气相争',
  },
  academic: {
    title: '学业',
    focusStars: ['文昌', '文曲', '天机', '太阳', '太阴', '天魁', '天钺', '天梁'],
    cautionStars: ['地空', '地劫', '陀罗', '火星', '铃星'],
    sihuaHint: '化科最利考评出彩、禄助发挥，忌防审题疏漏或心浮分神',
    guidance: '夯实知识框架与错题复盘，稳住考前节奏忌临阵改弦',
  },
  house: {
    title: '家宅',
    focusStars: ['天府', '太阴', '天同', '天梁', '禄存', '左辅', '右弼'],
    cautionStars: ['破军', '火星', '铃星', '擎羊', '陀罗', '地空', '地劫'],
    sihuaHint: '禄稳田宅根基、科利安顿序次，忌或破军主修缮改动与琐碎损耗',
    guidance: '以居所安稳、邻里和睦与开支边界为先，大动宜先查配套',
  },
  travel: {
    title: '出行',
    focusStars: ['天马', '太阳', '天机', '七杀', '破军', '天钺'],
    cautionStars: ['擎羊', '陀罗', '火星', '铃星', '地空', '地劫'],
    sihuaHint: '禄马交驰利奔走拓展，化忌叠羊火陀防行程改期、延误或急躁',
    guidance: '行前核实交通节点与备选预案，留足时间缓冲',
  },
  family: {
    title: '家庭',
    focusStars: ['天同', '太阴', '天梁', '天府', '太阳', '左辅', '右弼'],
    cautionStars: ['巨门', '擎羊', '陀罗', '火星', '铃星', '地劫'],
    sihuaHint: '禄科增家门温情照拂，忌与巨门主代际观念错位或隐性委屈',
    guidance: '家务与照料分工须明说互谅，避免凭惯性默认对方承接',
  },
  social: {
    title: '人际',
    focusStars: ['天相', '太阳', '贪狼', '左辅', '右弼', '天魁', '天钺', '文曲'],
    cautionStars: ['巨门', '擎羊', '陀罗', '铃星', '地空'],
    sihuaHint: '魁钺辅弼利贵人搭桥、化科增口碑，化忌与巨门防传话失真',
    guidance: '借中正协调人或透明约定立信，少在情绪期做口头许诺',
  },
  decision: {
    title: '抉择',
    focusStars: ['紫微', '天机', '天相', '七杀', '破军', '天梁', '文昌'],
    cautionStars: ['陀罗', '地空', '地劫', '火星', '擎羊'],
    sihuaHint: '权定魄力、科明利弊，忌提示隐性后患与需预先设防的短板',
    guidance: '同时权衡机会回报与最坏情况下的退路成本再落子',
  },
};

const FRICTION_SLOT_RE = /阻力|张力|代价|障碍|消耗/u;

function formatStarHit(item: ZiweiCardsData['drawn'][number], isCaution = false): string {
  const tag = item.siHua ? `[${item.siHua}]` : '';
  const friction = FRICTION_SLOT_RE.test(item.positionName);
  if (friction && item.card.group !== 'malefic' && !isCaution) {
    return `${item.positionName}·${item.card.nameZh}${tag}(落阻力位，防原象转为隐性代价或过度依赖)`;
  }
  if (friction && isCaution) {
    return `${item.positionName}·${item.card.nameZh}${tag}(阻力显化卡点)`;
  }
  return `${item.positionName}·${item.card.nameZh}${tag}`;
}

function summarizeDecisionBranches(data: ZiweiCardsData): string | null {
  if (data.spread !== 'decision' || data.drawn.length < 5) return null;
  const [, aGain, aCost, bGain, bCost] = data.drawn;
  const describeSide = (label: string, gain: typeof aGain, cost: typeof aCost) => {
    const gainTag = `${gain.card.nameZh}${gain.siHua ? `[${gain.siHua}]` : ''}(${gain.card.groupZh}/${gain.card.element})`;
    const costTag = `${cost.card.nameZh}${cost.siHua ? `[${cost.siHua}]` : ''}(${cost.card.groupZh}/${cost.card.element})`;
    const costWarn = cost.card.group === 'auspicious' ? '代价暗藏人情或依赖成本' : cost.card.group === 'malefic' ? '代价显性承压需设止损' : '代价在于资源或角色重配';
    return `${label}：机会${gainTag} vs 代价${costTag}（${costWarn}）`;
  };
  return `双线对照：${describeSide('甲案', aGain, aCost)}；${describeSide('乙案', bGain, bCost)}。`;
}

/** 生成紫微牌 12 类占事专轴提示；通用或空问句返回空串。 */
export function buildZiweiCardsTopicFocus(data: ZiweiCardsData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed) return '';
  const ctx = parseQuestionContext(trimmed);
  if (ctx.inferredTopic === 'general') return '';
  const topic = ctx.inferredTopic as FocusTopic;
  const axis = TOPIC_AXES[topic];

  const focusHits = data.drawn
    .filter((d) => axis.focusStars.includes(d.card.nameZh))
    .map((d) => formatStarHit(d, false));
  const cautionHits = data.drawn
    .filter((d) => axis.cautionStars.includes(d.card.nameZh))
    .map((d) => formatStarHit(d, true));

  const sihuaHits = data.drawn.filter((d) => d.siHua).map((d) => `${d.positionName}·${d.card.nameZh}[${d.siHua}]`);
  const sihuaStatus = !data.enableSihua || !data.siHuaStem
    ? '本局未启用四化'
    : sihuaHits.length
      ? `${data.siHuaStem}干四化命中：${sihuaHits.join('、')}`
      : `${data.siHuaStem}干四化未直接落入本阵牌面`;

  const flowDir = data.elementFlow.counts.相生 > data.elementFlow.counts.相克
    ? `五行生克偏顺（生${data.elementFlow.counts.相生}克${data.elementFlow.counts.相克}）`
    : data.elementFlow.counts.相克 > data.elementFlow.counts.相生
      ? `五行克制偏重（生${data.elementFlow.counts.相生}克${data.elementFlow.counts.相克}${data.elementFlow.mainControls.length ? `，主克${data.elementFlow.mainControls.join('、')}` : ''}）`
      : `五行生克相衡（生${data.elementFlow.counts.相生}克${data.elementFlow.counts.相克}）`;

  const starLines = [
    `焦点星曜命中：${focusHits.length ? focusHits.join('、') : '本阵未见本主题典型焦点星曜，宜依牌位主星实象论断'}。`,
    cautionHits.length ? `掣肘/警示星曜：${cautionHits.join('、')}。` : '掣肘/警示星曜：本阵未见本主题典型煞忌叠压。',
  ];
  const decisionLine = summarizeDecisionBranches(data);
  const nobleCue = /(?:贵人|伯乐|扶持|引荐|提拔)/u.test(trimmed)
    ? (() => {
        const nobleHits = data.drawn
          .filter((d) => ['天魁', '天钺', '左辅', '右弼'].includes(d.card.nameZh))
          .map((d) => formatStarHit(d, false));
        return nobleHits.length
          ? `直接贵人星命中：${nobleHits.join('、')}（贵人助力线索明确）。`
          : '直接贵人星：本阵未见魁钺辅弼明现（贵人直接信号不足，宜依已抽牌位沟通与自身行动破局）。';
      })()
    : '';

  return [
    `【紫微牌占事专轴·${axis.title}】`,
    ...starLines,
    ...(nobleCue ? [nobleCue] : []),
    ...(decisionLine ? [decisionLine] : []),
    `四化与流向：${sihuaStatus}（${axis.sihuaHint}）；${flowDir}。`,
    `落点核验：${axis.guidance}。`,
  ].join('\n');
}
