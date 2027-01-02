import type { z } from 'zod';
import type { lenormandInput } from '../../schemas/index';
import copy from '../data/lenormand-interpretation.json';
import reference from '../lenormand-data.json';
import { formatSchoolGuidance, type resolvePromptSelection } from '../../prompt/prompt-selection';
import type { QuestionTopic } from '../question-context';
import { evaluateLenormandSchoolAlgorithms } from '../school-algorithms/cards-lenormand';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { indexBy } from '../shared/declarative';
import { digestLenormand } from '../situation-digest/cards-lenormand';
import type { GrandTableauLayout, GrandTableauGeometry } from '../lenormand';
import {
  analyzeLenormandRelations,
  cardValence,
  isPersonCard,
  pairEchoLabel,
  summarizeLenormandSpreadInsights,
  type LenormandCard,
  type LenormandCombination,
  type LenormandLayout,
  type LenormandSpread,
} from './relations';
import { buildLenormandTopicFocus, lenormandTopicIds } from './topic-focus';

const externalSlotPattern = /外在|对方|助力|环境|他人|合作/u;

export function formatLenormandPersonCue(cards: readonly LenormandCard[]): string {
  const people = cards.filter((card) => isPersonCard(card));
  if (!people.length) return '';
  return people.map((card) => {
    if (externalSlotPattern.test(card.position)) {
      return `（人物牌定位：「${card.position}」见#${card.id}${card.name}，优先作外部${card.id === 29 ? '女性' : '男性'}关键人/合作接收方解；若问卜者同性，亦参自身主动姿态与外部投射）`;
    }
    return `（人物牌定位：#${card.id}${card.name}在「${card.position}」，按问卜者性别对应本人或核心对方）`;
  }).join('');
}

export function renderLenormandPrompt(params: {
  spreadType: LenormandSpread;
  spreadName: string;
  cards: LenormandCard[];
  combinations: LenormandCombination[];
  layout: LenormandLayout[];
  adjacentCount: number;
  geometry?: GrandTableauGeometry;
  grandTableauLayout?: GrandTableauLayout;
  question: string;
  topic: QuestionTopic;
  selection: ReturnType<typeof resolvePromptSelection>;
  options?: z.infer<typeof lenormandInput>['prompt'];
}) {
  const { spreadType, spreadName, cards, combinations, layout, grandTableauLayout, question, options } = params;
  const { topic, selection } = params;
  const schools = formatSchoolGuidance(options?.schools, reference.schools, copy.school).replaceAll('Petit Lenormand ', '小雷诺曼');
  const cardText = cards.map((card, index) => `${card.position}：${card.name}（#${card.id}）；关键词：${card.keywords.join('、')}；核心牌义：${card.meaning}${card.house ? `；落第${index + 1}宫（${card.house}宫）` : ''}${card.row ? `；第${card.row}排第${card.column}列` : ''}`).join('\n');
  const cardByName = indexBy(cards, ({ name }) => name);
  const hasAdjacentLine = (spreadType === 'three' || spreadType === 'five' || spreadType === 'relationship') && combinations.length > 0;
  const adjacentPairLine = hasAdjacentLine
    ? `相邻双牌连读：${combinations.map((item, idx) => {
        const tag = ['①', '②', '③', '④'][idx] ?? `${idx + 1}.`;
        const hint = item.source === '固定组合'
          ? item.conditioned
          : `${cardByName.get(item.card1)?.keywords[0] ?? item.card1}×${cardByName.get(item.card2)?.keywords[0] ?? item.card2}｜${pairEchoLabel(cardValence(cardByName.get(item.card1)!.id), cardValence(cardByName.get(item.card2)!.id)).replace(/（([^（）]+)）/g, '·$1')}`;
        return `${tag}${item.card1}+${item.card2}（${hint}）`;
      }).join(' → ')}。`
    : '';
  const personCue = formatLenormandPersonCue(cards);
  const LENORMAND_SYNTAX_ACTION = new Set([1, 3, 10, 11, 13, 21, 22, 27, 30, 31, 36]);
  const LENORMAND_SYNTAX_MOD = new Set([2, 6, 7, 8, 9, 12, 16, 17, 23, 32]);
  const cardSyntaxRole = (id: number) =>
    LENORMAND_SYNTAX_ACTION.has(id) ? '动作/触发' : LENORMAND_SYNTAX_MOD.has(id) ? '修饰/气候' : '主体/物象';
  const threeSyntaxHint = spreadType === 'three' && cards.length === 3
    ? `\n三牌句法解构：以中心牌「${cards[1]!.name}」(${cardSyntaxRole(cards[1]!.id)})为核心议题，左牌「${cards[0]!.name}」(${cardSyntaxRole(cards[0]!.id)})引出前因，右牌「${cards[2]!.name}」(${cardSyntaxRole(cards[2]!.id)})定调趋势流向。`
    : '';
  const mirrorHints = spreadType === 'three'
    ? `首尾镜像对读：${cards[0]!.position}${cards[0]!.name} ↔ ${cards[2]!.position}${cards[2]!.name}。${threeSyntaxHint}`
    : spreadType === 'five' || spreadType === 'relationship'
      ? `外层镜像：${cards[0]!.position}${cards[0]!.name} ↔ ${cards[4]!.position}${cards[4]!.name}；内层镜像：${cards[1]!.position}${cards[1]!.name} ↔ ${cards[3]!.position}${cards[3]!.name}。`
      : '';
  const combinationText = combinations
    .filter((item) => item.source === '固定组合')
    .map((item) => `${item.position1}${item.card1} + ${item.position2}${item.card2}（${item.relation}）：传统固定组合，关注${item.conditioned}。`)
    .join('\n');
  const digestLines = grandTableauLayout ? [] : digestLenormand({ cards, combinations });
  const insights = summarizeLenormandSpreadInsights(spreadType, cards, combinations);
  const layoutText = spreadType === 'nine'
    ? [`中心位置为${cards[4]!.name}（${cardValence(cards[4]!.id)}）`, ...insights.nineLineTags].join('\n')
    : layout.map((item) => item.detail).join('\n');
  const sections = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【占卜资料】\n牌阵：${spreadName}；共 ${cards.length} 张。${spreadType === 'three' ? ` ${insights.netLine}` : ''}${personCue}\n${cardText}${adjacentPairLine ? `\n${adjacentPairLine}` : ''}${mirrorHints ? `\n${mirrorHints}` : ''}`,
    spreadType !== 'three' && spreadType !== 'single'
      ? `【牌阵结构与牌间呼应关系】\n${analyzeLenormandRelations(spreadType, cards, combinations, { suppressPairsSummary: hasAdjacentLine, adjacentCount: params.adjacentCount }).text}`
      : '',
    layoutText ? `【布局关系】\n${layoutText}` : '',
    combinationText ? `【牌面组合】\n${combinationText}` : '',
    buildLenormandTopicFocus(spreadType, cards, combinations, topic),
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateLenormandSchoolAlgorithms({ spreadType, cards, combinations, grandTableauLayout, geometry: params.geometry, focusIds: lenormandTopicIds(topic) }, combinations.length, options?.schools)),
    schools,
    options?.includeClassics ? copy.classics : '',
  ].filter(Boolean);
  const text = sections.join('\n\n');
  return { text: `${text}\n\n【问题】\n${question}` };
}
