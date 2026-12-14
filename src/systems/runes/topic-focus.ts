import { parseQuestionContext, type QuestionTopic } from '../question-context';
import type { RunesData } from '../runes';
import { analyzeRunesAettsAndTension, RUNE_MAP, type DrawnRune } from '../runes-meta';

type FocusTopic = Exclude<QuestionTopic, 'general'>;

interface RunesTopicSpec {
  title: string;
  targetIds: readonly string[];
  focusCue: string;
  disclaimer?: string;
}

const RUNES_TOPIC_SPECS: Readonly<Record<FocusTopic, RunesTopicSpec>> = {
  shiye: { title: '事业', targetIds: ['fehu', 'tiwaz', 'kenaz', 'jera', 'ehwaz'], focusCue: '看资源开拓(Fehu)、担当决断(Tiwaz)、专精洞察(Kenaz)与耕耘兑现(Jera)' },
  caifu: { title: '求财', targetIds: ['fehu', 'jera', 'othala', 'gebo', 'wunjo'], focusCue: '看资金流转(Fehu)、周期回报(Jera)、固定资产(Othala)与对等交换(Gebo)' },
  ganqing: { title: '感情', targetIds: ['gebo', 'wunjo', 'berkano', 'kenaz', 'laguz'], focusCue: '看对等盟约(Gebo)、共融喜悦(Wunjo)、温柔滋养(Berkano)与情感流动(Laguz)' },
  guaishen: { title: '健康', targetIds: ['uruz', 'sowilo', 'berkano', 'laguz', 'isa'], focusCue: '看生命活力(Uruz/Sowilo)、温和修复(Berkano)与作息停顿节律(Isa)', disclaimer: '牌意/象征倾向参考·非医疗诊断' },
  lost: { title: '失物', targetIds: ['perthro', 'kenaz', 'ansuz', 'raidho', 'othala'], focusCue: '看隐匿显化(Perthro)、照亮排查(Kenaz)、问讯轨迹(Ansuz/Raidho)与居家领地(Othala)' },
  litigation: { title: '官非', targetIds: ['tiwaz', 'ansuz', 'raidho', 'algiz', 'thurisaz'], focusCue: '看公平法理(Tiwaz)、文书言辞(Ansuz)、秩序程序(Raidho)与防线守护(Algiz)' },
  academic: { title: '学业', targetIds: ['ansuz', 'kenaz', 'tiwaz', 'jera', 'sowilo'], focusCue: '看灵感文书(Ansuz)、研习开窍(Kenaz)、专注突围(Tiwaz)与功不唐捐(Jera)' },
  house: { title: '家宅', targetIds: ['othala', 'berkano', 'ehwaz', 'eihwaz', 'wunjo'], focusCue: '看祖产居所(Othala)、家庭滋养(Berkano)、迁徙变动(Ehwaz)与根基守护(Eihwaz)' },
  travel: { title: '出行', targetIds: ['raidho', 'ehwaz', 'algiz', 'laguz', 'dagaz'], focusCue: '看旅途节奏(Raidho)、顺畅同行(Ehwaz)、途中护持(Algiz)与方向转机(Dagaz)' },
  family: { title: '家庭', targetIds: ['othala', 'berkano', 'wunjo', 'gebo', 'mannaz'], focusCue: '看家族根基(Othala)、亲缘照拂(Berkano)、和睦边界(Gebo/Wunjo)与代际沟通' },
  social: { title: '人际', targetIds: ['mannaz', 'gebo', 'ansuz', 'algiz', 'wunjo'], focusCue: '看社群协作(Mannaz)、互惠对等(Gebo)、坦诚沟通(Ansuz)与人际边界(Algiz)' },
  decision: { title: '抉择', targetIds: ['tiwaz', 'kenaz', 'perthro', 'thurisaz', 'dagaz'], focusCue: '看决断取舍(Tiwaz)、明察破雾(Kenaz)、审慎停顿(Thurisaz)与破晓转向(Dagaz)' },
};

const fmtRune = (d: DrawnRune) =>
  `${d.positionName}·${d.rune.symbol}${d.rune.nameOldNorse}(${d.reversed ? '逆位' : d.rune.reversible ? '正位' : '正向对称'})`;

function summarizeElementTension(drawn: readonly DrawnRune[]): string {
  const { elems, interactions } = analyzeRunesAettsAndTension(drawn);
  if (interactions.length) return interactions.join('、');
  return elems.size === 1 ? `元素集中于${[...elems][0]}` : `元素并见${[...elems].join('、')}，未命中预设交互`;
}

function summarizeTrend(data: RunesData): string {
  const { drawn, spread, threeMode } = data;
  if (drawn.length === 1) return `单符直断：${fmtRune(drawn[0]!)}`;
  if (spread === 'three') {
    const modeTag = threeMode === 'situation' ? '现状→阻碍→建议' : '过去→现在→未来';
    return `三符递进（${modeTag}）：${drawn.map(fmtRune).join(' → ')}`;
  }
  if (spread === 'five') {
    return `五符流向：${fmtRune(drawn[2]!)} → ${fmtRune(drawn[0]!)}经${fmtRune(drawn[1]!)}与${fmtRune(drawn[3]!)} → ${fmtRune(drawn[4]!)}`;
  }
  return `奥丁之网重点位：过去${fmtRune(drawn[0]!)} → 阵眼${fmtRune(drawn[4]!)} → 阻碍${fmtRune(drawn[6]!)} → 终局${fmtRune(drawn[8]!)}`;
}

export function buildRunesTopicFocus(data: RunesData, question: string): string {
  const trimmed = question.trim();
  if (!trimmed || !data.drawn.length) return '';
  const ctx = parseQuestionContext(trimmed);
  if (ctx.inferredTopic === 'general') return '';
  const topic = ctx.inferredTopic as FocusTopic;
  const spec = RUNES_TOPIC_SPECS[topic];
  if (!spec) return '';

  const expectedNames = spec.targetIds
    .map((id) => RUNE_MAP.get(id)?.nameOldNorse ?? id)
    .join('/');
  const matched = data.drawn.filter((d) => spec.targetIds.includes(d.rune.id));
  const hitLine = matched.length
    ? `核心符文命中：${matched.map((d) => `${fmtRune(d)}·${d.rune.keywords[0] ?? ''}`).join('、')}`
    : `本阵未见主题核心符（${expectedNames}），转参实抽符位与埃特重心`;

  const { aettSummary: aettNote } = analyzeRunesAettsAndTension(data.drawn);

  const reversedRunes = data.drawn.filter((d) => d.reversed);
  const symRunes = data.drawn.filter((d) => !d.rune.reversible);
  const orientationNotes = [
    reversedRunes.length
      ? `逆位警示：${reversedRunes.map((d) => `${d.positionName}·${d.rune.nameOldNorse}`).join('、')}`
      : data.allowReversed ? '本阵未见逆位' : '本次未启用逆位',
    data.allowReversed && symRunes.length
      ? `对称不可逆默克位警戒：${symRunes.map((d) => `${d.rune.nameOldNorse}（${d.rune.merkstaveAdvisory.replace(/^默克位警示[：:]\s*/u, '').replace(/。$/u, '')}）`).join('；')}`
      : '',
  ].filter(Boolean).join('；');

  return [
    `【卢恩占事专轴·${spec.title}】`,
    `${spec.disclaimer ? `${spec.disclaimer}；` : ''}${hitLine}；${aettNote}；${orientationNotes}。`,
    `元素与牌位趋势：${summarizeElementTension(data.drawn)}；${summarizeTrend(data)}；专轴抓手：${spec.focusCue}。`,
  ].join('\n');
}
