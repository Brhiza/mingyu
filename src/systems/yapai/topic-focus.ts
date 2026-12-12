import { evaluateYapaiPair } from '../yapai';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import type { YapaiSpread, YapaiTile } from '../yapai-meta';

type FocusTopic = Exclude<QuestionTopic, 'general'>;

export interface YapaiTopicData {
  spread: YapaiSpread;
  spreadNameZh: string;
  tiles: readonly YapaiTile[];
  totalPips: number;
  redPips: number;
  blackPips: number;
  classical?: {
    rounds: ReadonlyArray<{ round: number; openings: number; grade: string; zeroOpening: boolean }>;
    totalOpenings: number;
  };
  groups: ReadonlyArray<{
    nameZh: string;
    roleZh: string;
    indices: readonly number[];
    result:
      | { kind: 'round'; nameZh: string; openings: number; grade: string; sets: ReadonlyArray<{ nameZh: string; openings: number }>; unmatchedPositions: readonly number[] }
      | { kind: 'triplet'; nameZh: string; grade: string }
      | { kind: 'pair'; nameZh: string; pair: string | null; gang: '天杠' | '地杠' | null; totalPips: number; remainderPips: number; isHeShi: boolean; parity: 'even' | 'odd' };
  }>;
}

const TOPIC_AXES: Record<FocusTopic, { title: string; wenBias: string; wuBias: string; guide: string }> = {
  shiye: { title: '事业', wenBias: '文牌偏重利文书制度、稳扎稳打与协调定规', wuBias: '武牌偏重执行攻坚、主动破局与外拓实务', guide: '对照初/中/下三副成副升降，决定宜乘势推进或先固班底' },
  caifu: { title: '求财', wenBias: '文牌主守成保本、按章核账与稳定回款', wuBias: '武牌主交易流转、跨界求财与果断变现', guide: '朱点偏显看明面进账与人气，黑点偏多须防暗耗与隐性成本' },
  ganqing: { title: '感情', wenBias: '文牌重和合呼应、彼此体谅与名分稳固', wuBias: '武牌主互动试探、条件互补与行动表态', guide: '看文对/至尊对或合十配对是否成双呼应，防单方落空无应' },
  guaishen: { title: '健康', wenBias: '文牌象偏静养复元、规律节律', wuBias: '武牌象偏劳作负荷与作息透支提醒', guide: '牙牌象数仅作作息调养参考，非医疗诊断；有恙须正规就医检查' },
  lost: { title: '失物', wenBias: '文牌主静置屋内或原处秩序，寻回线索较整饬', wuBias: '武牌主移动经手、外携或散落杂处', guide: '朱点主明处易见，黑点主暗处遮蔽；成对合十提示两物或双向线索相印' },
  litigation: { title: '官非', wenBias: '文牌重文书凭据、按规循理与以和为贵', wuBias: '武牌主条款交锋、边界博弈与硬碰消耗', guide: '开数明朗/成对和合利调解收束，散局或零开防证据未齐贸然兴讼' },
  academic: { title: '学业', wenBias: '文牌主诵读条理、笔试文书与静心积累', wuBias: '武牌主实操竞赛、临场应变与突击破题', guide: '后副点数或开数走高利临门发挥，前高后敛须防后半程松懈' },
  house: { title: '家宅', wenBias: '文牌主家门安稳、秩序井然与长幼相安', wuBias: '武牌主修缮拆改、迁动添置与外事奔忙', guide: '地牌/板凳/文对稳宅基，散局或黑点过重提示排查琐碎损耗' },
  travel: { title: '出行', wenBias: '文牌主顺途稳行、接洽有序', wuBias: '武牌主奔波改程、跨域调度与外勤实务', guide: '三副递升利外行，零开或下下散局提示备足余量、慎防延误' },
  family: { title: '家庭', wenBias: '文牌主亲情和顺、礼数分明与家务齐心', wuBias: '武牌主家中分工磨合与外务操劳', guide: '重点看中下副文武是否相济、有无合十/对子照应家庭承托' },
  social: { title: '人际', wenBias: '文牌主以诚立信、文雅周旋与长期交情', wuBias: '武牌主事务往来、利益交换与临时搭档', guide: '文对/鹅牌和牌/至尊对最利人际补位，散局独牌忌轻信口头承诺' },
  decision: { title: '抉择', wenBias: '文牌偏重稳妥守规、留有余地的方案', wuBias: '武牌偏重突破转型、承担波动换取增量的方案', guide: '依三轮开数等级与点数递增/收敛走势定进退节奏' },
};

function scanTileFeatures(tiles: readonly YapaiTile[], indices: readonly number[]): string[] {
  const hits: string[] = [];
  for (let i = 0; i < indices.length; i++) {
    for (let j = i + 1; j < indices.length; j++) {
      const a = tiles[indices[i]!]!;
      const b = tiles[indices[j]!]!;
      const pair = evaluateYapaiPair([a, b]);
      if (pair.pair) hits.push(pair.pair === 'wen-pair' ? `${a.nameZh}文对` : pair.nameZh);
      if (pair.gang) hits.push(pair.gang);
      if (pair.isHeShi) hits.push(`${a.nameZh}+${b.nameZh}合十`);
    }
  }
  return [...new Set(hits)];
}

/** 生成牙牌神数 12 类占事专轴提示；通用或空问句返回空串。 */
export function buildYapaiTopicFocus(data: YapaiTopicData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed) return '';
  const ctx = parseQuestionContext(trimmed);
  if (ctx.inferredTopic === 'general') return '';
  const topic = ctx.inferredTopic as FocusTopic;
  const axis = TOPIC_AXES[topic];

  const wenCount = data.tiles.filter((t) => t.category === 'wen').length;
  const wuCount = data.tiles.length - wenCount;
  const wenWuText = wenCount > wuCount
    ? `文武比 ${wenCount}:${wuCount}（文牌占优，${axis.wenBias}）`
    : wuCount > wenCount
      ? `文武比 ${wenCount}:${wuCount}（武牌占优，${axis.wuBias}）`
      : `文武比 ${wenCount}:${wuCount}（文武相济，刚柔并参）`;

  const redBlackText = data.redPips > data.blackPips
    ? `朱${data.redPips}黑${data.blackPips}（朱点偏盛，主契机外显、明面推动）`
    : data.blackPips > data.redPips
      ? `朱${data.redPips}黑${data.blackPips}（黑点偏重，主潜藏制约、细节稳控）`
      : `朱${data.redPips}黑${data.blackPips}（红黑均平）`;

  const groupPips = data.groups.map((g) => g.indices.reduce((sum, idx) => sum + (data.tiles[idx]?.totalPips ?? 0), 0));
  const pipTrend = groupPips.length >= 2
    ? `各组点数 ${groupPips.join('→')}（${groupPips.at(-1)! > groupPips[0]! ? '递增蓄势' : groupPips.at(-1)! < groupPips[0]! ? '前高后敛' : '首尾持平'}）`
    : `总点 ${data.totalPips}`;

  const gradeSummary = data.classical
    ? data.classical.rounds.map((r) => `第${r.round}轮${r.zeroOpening ? '零开' : `${r.openings}开[${r.grade}]`}`).join('→')
    : data.groups.map((g) => `${g.nameZh}[${g.result.kind === 'pair' ? g.result.nameZh : `${g.result.nameZh}·${g.result.grade}`}]`).join('→');

  const pairFeatures = data.groups.flatMap((g) => {
    if (g.result.kind === 'round') {
      const names = g.result.sets.map((s) => s.nameZh);
      return names.length ? [`${g.nameZh}(${names.join('、')})`] : [`${g.nameZh}(零开)`];
    }
    if (g.result.kind === 'pair') {
      const tags = [g.result.pair ? g.result.nameZh : '', g.result.gang ?? '', g.result.isHeShi ? '合十' : `去十余${g.result.remainderPips}`].filter(Boolean);
      return [`${g.nameZh}(${tags.join('·')})`];
    }
    const hits = scanTileFeatures(data.tiles, g.indices);
    return hits.length ? [`${g.nameZh}见${hits.join('、')}`] : [];
  });

  return [
    `【牙牌占事专轴·${axis.title}】`,
    `成副与走势：${gradeSummary}；${pipTrend}。`,
    `文武与点色：${wenWuText}；${redBlackText}${pairFeatures.length ? `；副内特征：${pairFeatures.join('，')}` : ''}。`,
    `主题落点：${axis.guide}。`,
  ].join('\n');
}
