import tables from './evidence-data.json';
// Facts are derived only from a freshly calculated chart. Saved charts are checked before this runs.
import { formatJinkoujueMainLine, formatJinkoujuePositionPromptText, getJinkouPosition, relationPairs } from './utils';
import { getXunHead } from '../ganzhi-foundation';
import type { JinkoujueData, JinkoujueFourPosition, JinkoujueMovement } from './types';
import { getJinkoujueUseMonthState } from './chart';

interface EvidenceText<Limitation extends string> {
  key: string;
  promptText: string;
  sources: string[];
  limitation: Limitation;
}

interface FactText {
  position: JinkoujuePositionFact;
  relation: JinkoujueRelationFact;
  focus: JinkoujueFocusFact;
  evidenceSummary: JinkoujueEvidenceSummaryFact;
}

function evidenceText<Key extends keyof FactText>(key: Key) {
  const entry = tables.factText[key];
  return { sources: [...entry.sources], limitation: entry.limitation as FactText[Key]['limitation'] };
}

export interface JinkoujuePositionFact extends Omit<JinkoujueFourPosition, 'name'>, EvidenceText<"四位事实只记录地分、将神、贵神、人元的落点、五行、月令与空亡；不得直接写成现实吉凶、人物身份或事件保证"> {
  status: '已计算';
  position: JinkoujueFourPosition['name'];
}

export interface JinkoujueMovementFact extends JinkoujueMovement, EvidenceText<"动爻只记录四位之间满足的五行触发条件；具体人事须结合所问事项与主客用位，不得按动名直接断定现实结果"> {
  status: '已触发';
}

export interface JinkoujueRelationFact extends EvidenceText<"四位生克关系只说明盘内作用方向；不得把生克直接写成现实必然顺利、受阻、成功或失败"> {
  status: '支持' | '限制' | '中性';
  from: string;
  to: string;
  relation: string;
}

type JinkoujueFocus = JinkoujueData['focusEvidence'][number];

export interface JinkoujueFocusFact extends JinkoujueFocus, EvidenceText<"焦点事实只记录阴阳次第选出的发用位与其依据；不得把固定贵神或将神另立为用"> {}

export interface JinkoujueCounterEvidenceFact extends EvidenceText<"反证只表示当前四位存在空亡、休囚死或受克条件；不得把单项反证直接写成现实失败或灾祸"> {
  ownerKey: string;
  type: '旬空' | '四大空亡' | '月令限制' | '月破' | '受克' | '主证受限';
  status: '已触发';
  detail: string;
}

export interface JinkoujueEvidenceSummaryFact extends EvidenceText<"证据汇总只统计四位、关系、焦点与反证覆盖，不得按数量生成吉凶总分或成功率"> {
  key: 'jinkoujue:evidence-summary';
  status: '证据链完整' | '主线受限';
  positionCount: number;
  relationCount: number;
  focusCount: number;
  counterCount: number;
}

function buildPositionFact({ name, role, branch, stem, stemElement, god, element, elementBasis, yinYang,
  seasonState, isVoid, support, constraints, promptText }: JinkoujueFourPosition): JinkoujuePositionFact {
  return {
    key: `jinkoujue:position:${name}`, status: '已计算', position: name, role, branch,
    stem, stemElement, god, element, elementBasis, yinYang, seasonState, isVoid, promptText,
    support: [...support], constraints: [...constraints],
    ...evidenceText('position'),
  };
}

const FOUR_GREAT_VOID: Record<string, '水' | '金' | null> = tables.FOUR_GREAT_VOID as Record<string, '水' | '金' | null>;

export function analyzeFourGreatVoid(chart: JinkoujueData) {
  const xunHead = getXunHead(chart.ganzhi.day);
  const voidElement = FOUR_GREAT_VOID[xunHead];
  const { renYuan, guiShen, jiangShen, diFen } = chart.positions;
  const positions = [renYuan, guiShen, jiangShen, diFen].map(({ name, element, elementBasis }) => ({
    name, element, elementBasis, isVoid: element === voidElement, isUsePosition: name === chart.yinYangUse.usePosition,
  }));
  return { xunHead, voidElement, positions, usePositionIsVoid: positions.some((position) => position.isUsePosition && position.isVoid),
    source: '《六壬神课金口诀古本·四大空亡》' };
}

export function formatJinkoujueUseLine(data: JinkoujueData, fourGreatVoid: ReturnType<typeof analyzeFourGreatVoid>) {
  const position = getJinkouPosition(data.positions, data.yinYangUse.usePosition)!;
  const dayVoidText = position.isVoid ? '落日旬空' : '未落日旬空';
  const fourGreatVoidText = fourGreatVoid.usePositionIsVoid ? `落四大空亡（${fourGreatVoid.voidElement}）` : '未落四大空亡';
  const explicit = formatJinkoujuePositionPromptText(position, {
    voidTextOverride: `${dayVoidText}；${fourGreatVoidText}`,
  });
  return formatJinkoujueMainLine(data.yinYangUse.rule, explicit, data.positions, data.movements);
}

export function analyzeJinkoujueEvidence(data: JinkoujueData) {
  const fourGreatVoid = analyzeFourGreatVoid(data);
  const mainLine = formatJinkoujueUseLine(data, fourGreatVoid);
  const { diFen, jiangShen, guiShen, renYuan } = data.positions;
  const usePosition = getJinkouPosition(data.positions, data.yinYangUse.usePosition)!;
  const useMonthState = getJinkoujueUseMonthState(usePosition, data.ganzhi.month[1]);
  const { monthBranch, branch: useBranch, isMonthBreak } = useMonthState;
  const positions = [diFen, jiangShen, guiShen, renYuan].map(buildPositionFact);
  const pairs = relationPairs.map(([key, id, from, to]) => ({
    id, from, to, relation: data.relations[key],
  }));
  const labels = {
    diFen: `地分${diFen.branch}`, jiangShen: `将神${jiangShen.stem || ''}${jiangShen.branch}`,
    guiShen: `贵神${guiShen.god || ''}${guiShen.branch}`, renYuan: `人元${renYuan.stem || ''}${renYuan.branch}`,
  };
  const relations = pairs.map(({ id, from, to, relation }): JinkoujueRelationFact => ({
    key: `jinkoujue:relation:${id}`, status: '中性', from: labels[from], to: labels[to], relation,
    promptText: `${labels[from]}对${labels[to]}为${relation}`,
    ...evidenceText('relation'),
  }));

  const movementFacts: JinkoujueMovementFact[] = data.movements.map((item, index) => ({
    ...item,
    key: `jinkoujue:movement:${item.category}:${index + 1}:${item.name}`,
    status: '已触发',
    promptText: `${item.name}：${item.trigger}`,
    sources: [item.source],
    limitation: tables.factText.movement.limitation as JinkoujueMovementFact['limitation'],
  }));

  const focusFacts: JinkoujueFocusFact[] = data.focusEvidence.map((item, index) => ({
    key: `jinkoujue:focus:${index + 1}:${item.target}`,
    target: item.target, role: item.role, level: item.level, evidence: [...item.evidence],
    limitations: [...item.limitations],
    promptText: `${item.target.split('；')[0]}（${item.role}）：依据${item.evidence.join('、') || '未列'}${item.limitations.length ? `；限制${item.limitations.join('、')}` : ''}`,
    ...evidenceText('focus'),
  }));

  const counterEvidenceFacts: JinkoujueCounterEvidenceFact[] = [];
  const counter = (
    key: string, owner: string, type: JinkoujueCounterEvidenceFact['type'],
    detail: string, source: string, promptText = detail,
  ) => counterEvidenceFacts.push({
    key: `jinkoujue:counter:${key}`, ownerKey: `jinkoujue:position:${owner}`,
    type, status: '已触发', detail, promptText, sources: [source], limitation: tables.factText.counterEvidence.limitation as JinkoujueCounterEvidenceFact['limitation'],
  });
  for (const { position, branch, element, constraints, seasonState, isVoid } of positions) {
    if (isVoid) counter(`void:${position}`, position, '旬空', `${position}${branch}落日旬空`, '日柱旬空');
    if (fourGreatVoid.voidElement === element) {
      counter(`four-great-void:${position}`, position, '四大空亡', `${position}（${element}）落四大空亡`, fourGreatVoid.source);
    }
    if (constraints.some((item) => item.startsWith('月令'))) {
      counter(`season:${position}`, position, '月令限制', `${position}月令${seasonState}`,
        '月令旺衰', `${position}处月令${seasonState}，力量条件偏弱`);
    }
  }
  // 关系事实保持中性；反证把“被克”统一为施克者指向受克者。
  for (const { from, to, relation } of pairs) {
    if (relation !== '克' && relation !== '被克') continue;
    const source = data.positions[relation === '克' ? from : to].name;
    const target = data.positions[relation === '克' ? to : from].name;
    counter(`ke:${target}:${source}`, target, '受克', `${target}受${source}克`,
      '《六壬神课金口诀古本》“干类、神类、将类、方类”');
  }
  if (isMonthBreak) {
    const monthBreakText = `用爻${usePosition.name}${useBranch}与月建${monthBranch}相冲，落月破`;
    counter(`month-break:${usePosition.name}`, usePosition.name, '月破', monthBreakText, '《六壬神课金口诀古本·月破休囚》');
  }
  const useKey = `jinkoujue:position:${data.yinYangUse.usePosition}`;
  const mainPositionConstrained =
    fourGreatVoid.usePositionIsVoid || isMonthBreak || Boolean(usePosition.constraints.length) ||
    counterEvidenceFacts.some((fact) => fact.type === '受克' && fact.ownerKey === useKey);
  const summaryFact: JinkoujueEvidenceSummaryFact = {
    key: 'jinkoujue:evidence-summary',
    status: mainPositionConstrained ? '主线受限' : '证据链完整',
    positionCount: positions.length,
    relationCount: relations.length,
    focusCount: focusFacts.length,
    counterCount: counterEvidenceFacts.length,
    promptText: `金口诀证据：四位${positions.length}项、关系${relations.length}项、焦点${focusFacts.length}项、反证${counterEvidenceFacts.length}项；主线${mainLine}`,
    ...evidenceText('evidenceSummary'),
  };

  const { yinYangUse } = data;
  const { method, methodLabel, inputBase, inputBaseSource, diFenNote, monthLeaderRule,
    yuanDunRule, dayNightRule, noblemanRule, noblemanDirection, guiShenRule } = data.calculation;
  const hasPattern = yinYangUse.rule.startsWith(yinYangUse.pattern);
  const calculationFact = {
    key: 'jinkoujue:calculation' as const,
    status: '完整' as const,
    method, methodLabel, inputBase, inputBaseSource, diFenNote, monthLeaderRule, yuanDunRule,
    dayNightRule, noblemanRule, noblemanDirection, guiShenRule,
    yinYangUseRule: hasPattern ? yinYangUse.rule : `${yinYangUse.pattern}：${yinYangUse.rule}`,
    promptText: [
      `起课方式${methodLabel}`, diFenNote, monthLeaderRule, dayNightRule, noblemanRule, guiShenRule, yuanDunRule,
      hasPattern ? yinYangUse.rule : `${yinYangUse.pattern}，${yinYangUse.rule}`,
    ].map((item) => item.replace(/。$/u, '')).join('；'),
    sources: [...tables.calculationSources],
    limitation:
      '计算事实只证明地分、月将、贵神、遁干与发用如何形成当前课体；不证明现实结论' as const,
  };

  return { key: 'jinkoujue:evidence' as const, status: '已计算' as const, mainLine, calculationFact, positions, relations, movementFacts, focusFacts, counterEvidenceFacts, summaryFact, fourGreatVoid, useMonthState };
}
