import tables from './data/liuyao-data.json';
import { indexBy, kvLines, matchRules } from '../shared/declarative';
import { renderNote } from '../school-algorithms/shared';
import { getBranchWuxing, isChong, isHe } from '../calendar';
import { getElementRelation, LIUHE_MAP } from '../ganzhi-foundation';
import { classifyLiuyaoVoidStatus } from './line-strength';
import { indexLiuyaoLines } from './line-index';
import { calculateLiuyaoShensha, formatLiuyaoShenshaSummary } from './shensha';
import {
  collectActiveLineInteractions,
  collectTargetAxisChains,
  isCompletePairSanxing,
  lineLabel,
  type Line,
} from './pattern-chains';
import { buildYingQiHints } from './pattern-timing';
import type { LiuyaoData } from './types';
import type { analyzeLiuyaoEvidence } from './evidence';
import { selectLiuyaoUsefulLine } from './useful-line';
export { summarizeYaoVerdicts } from './yao-verdicts';

const worldResponseNotes = tables.worldResponseNotes;
const text = tables.patternText;
type LinePair = { world: Line; response: Line; allBranches?: ReadonlySet<string> };

const worldResponseBranchRules = ([['六合', (a: string, b: string) => isHe(a, b)], ['六冲', (a: string, b: string) => isChong(a, b)], ['相刑', isCompletePairSanxing]] as const)
  .map(([produce, relation]) => ({
    when: ({ world, response, allBranches }: LinePair) => relation(world.najiaDizhi, response.najiaDizhi, allBranches), produce,
  }));

function formatUsefulRole(label: string): string {
  return label.includes('用神') || label.includes('主') ? label : `用神${label}`;
}

const worldRelation = { 比和: '世应比和', 生: '世生应', 被生: '应生世', 克: '世克应', 被克: '应克世' } as const;

function worldResponseRelations(world: Line, response: Line, allBranches?: ReadonlySet<string>) {
  const relation: keyof typeof worldResponseNotes = worldRelation[getElementRelation(world.wuxing, response.wuxing)];
  const branchTags = matchRules({ world, response, allBranches }, worldResponseBranchRules);
  return { relation, branchTags };
}

export function buildLiuyaoGuaShenAndShenshaSummary(
  data: LiuyaoData,
  options?: { onlyHitShensha?: boolean },
): string {
  const { isWorld: shiYao, isResponse: yingYao } = indexLiuyaoLines(data.yaosDetail);
  const { guaShenBranch, guaShenAll: guaShenLines } = data;
  const voidNote = data.voidBranches.includes(guaShenBranch) ? '（逢旬空）' : '';
  const hiddenGuaShen = !guaShenLines.length
    ? (data.hiddenSpirits ?? []).filter((item) => item.najiaDizhi === guaShenBranch)
    : [];
  const hiddenNote = hiddenGuaShen.length
    ? `，见于伏神${hiddenGuaShen.map((item) => `第${item.position}爻${item.sixRelative}`).join('、')}`
    : '';
  const guaShenText = guaShenLines.length
    ? guaShenLines.map((match) => renderNote(text.guaShenVisible, { ...match, voidNote }))
    : [renderNote(text.guaShenHidden, { branch: guaShenBranch, hiddenNote, voidNote })];
  let shiYingLine = '';
  if (shiYao && yingYao) {
    const allBranches = new Set(data.yaosDetail.map((y) => y.najiaDizhi));
    const { relation, branchTags } = worldResponseRelations(shiYao, yingYao, allBranches);
    const branchInteraction = branchTags.map((tag) => `世应${tag}`).join('、');
    shiYingLine = `世应枢机：世居${lineLabel(shiYao)}，应居${lineLabel(yingYao)}；${relation}${branchInteraction ? `，${branchInteraction}` : ''}。`;
  }

  const shenshaSummary = formatLiuyaoShenshaSummary(calculateLiuyaoShensha(data), {
    onlyHits: options?.onlyHitShensha,
  });

  return [
    ...guaShenText,
    shiYingLine,
    shenshaSummary ? `常用神煞：${shenshaSummary}。` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

export function buildLiuyaoPatternRelations(
  data: LiuyaoData,
  evidence: ReturnType<typeof analyzeLiuyaoEvidence>,
  question?: string,
): string {
  const monthBranch = data.ganzhi.month[1] ?? '';
  const dayBranch = data.ganzhi.day[1] ?? '';
  const monthElem = monthBranch ? getBranchWuxing(monthBranch) : '';
  const dayElem = dayBranch ? getBranchWuxing(dayBranch) : '';

  const clocks = [['月建', monthBranch, monthElem], ['日辰', dayBranch, dayElem]] as const;
  const movingYaos = data.yaosDetail.filter((y) => y.isChanging);
  const hiddenMoveYaos = data.yaosDetail.filter((y) => !y.isChanging && y.isHiddenMove);
  const activeYaos = [...movingYaos, ...hiddenMoveYaos];

  const motionPattern = data.specialPattern || (movingYaos.length === 1
    ? `独发（${lineLabel(movingYaos[0], false)}发动）`
    : `多动（共${movingYaos.length}爻明动：${movingYaos.map((line) => `${line.position}${line.sixRelative}${line.najiaDizhi}`).join('、')}）`);
  const relation = data.hexagramRelations;
  const groupLabel = (formation: NonNullable<LiuyaoData['sanheWithDay']>) =>
    formation.group + (formation.pendingConditions?.length ? '（三支齐，待解）' : '');
  const structureTags = [
    motionPattern,
    hiddenMoveYaos.length ? `暗动${hiddenMoveYaos.map((line) => lineLabel(line, false)).join('、')}` : '',
    ...(relation?.transition ? [relation.transition] : [
      relation?.original && `主卦${relation.original}`, relation?.changed && `变卦${relation.changed}`,
    ]),
    data.fanfuRelations?.labels?.join('、'),
    data.sanheWithDay && `日合${groupLabel(data.sanheWithDay)}`,
    data.sanheWithMonth && `月合${groupLabel(data.sanheWithMonth)}`,
    ...data.sanheInHexagramAll.map(item => `${item.trigram}${groupLabel(item)}`),
  ].filter(Boolean);

  const mainPatternLine = `- 主线格局与世应：${structureTags.join('；')}。`;

  const { isWorld: shiYao, isResponse: yingYao, byPosition } = indexLiuyaoLines(data.yaosDetail);
  const selectedCandidate = evidence.selectionFact.selectedCandidateKey
    ? evidence.candidates.find((c) => c.key === evidence.selectionFact.selectedCandidateKey)
    : undefined;
  const targetVisibleYaos = selectedCandidate
    ? selectedCandidate.references
        .filter((r) => r.source === '本卦')
        .map((r) => byPosition.get(r.position))
        .filter((y): y is NonNullable<typeof y> => Boolean(y))
    : shiYao
      ? [shiYao]
      : [];
  const hiddenKey = ({ position, sixRelative }: { position: number; sixRelative: string }) =>
    `${position}:${sixRelative}`;
  const hiddenByKey = indexBy([...(data.hiddenSpirits ?? [])].reverse(), hiddenKey);
  const targetHiddenSpirits = (selectedCandidate?.references ?? [])
    .filter((reference) => reference.source === '伏神')
    .flatMap((reference) => hiddenByKey.get(hiddenKey(reference)) ?? []);
  const targetLabel = selectedCandidate
    ? formatUsefulRole(selectedCandidate.label)
    : shiYao
      ? `世爻${lineLabel(shiYao, false)}`
      : '主轴爻';
  const targetPositions = new Set(targetVisibleYaos.map((line) => line.position));
  // 未取用时仍展示世爻本身的月日、动变与空破，但不能据此立原忌或断用神应期。
  const targetElem = selectedCandidate?.references[0]?.wuxing ?? '';

  const axisChains = collectTargetAxisChains({
    primaryLine: selectLiuyaoUsefulLine(data.yaosDetail, selectedCandidate),
    data, clocks, monthBranch, dayBranch, monthElem, dayElem, activeYaos, movingYaos,
    targetVisibleYaos, targetHiddenSpirits, targetPositions, targetElem, hiddenVerdicts: evidence.hiddenSpiritVerdicts, shiYao, yingYao,
  });
  const activeInteractions = collectActiveLineInteractions({
    activeYaos, monthBranch, dayBranch, targetElem,
  });

  const supportChain = axisChains.supportChain;
  const resistanceChain = [
    ...axisChains.resistanceChain,
    ...activeInteractions.extraResistance,
    ...activeInteractions.primaryChains,
  ];
  const rescueConditions = [...axisChains.rescueConditions];
  const formattedSecondaryChains = [...axisChains.secondaryChains, ...activeInteractions.secondaryChains];

  for (const yao of activeYaos) {
    if (yao.isVoid && !targetPositions.has(yao.position)) {
      const va = classifyLiuyaoVoidStatus({ yao, monthBranch, dayBranch, activeYaos });
      rescueConditions.push(
        `动爻${lineLabel(yao, false)}逢${va.status}（${va.reasons.join('、')}）：${va.condition}`,
      );
    }
  }

  const dayBrokenTargets = data.yaosDetail.filter((y) => y.isDayBreak && (targetPositions.has(y.position) || y.isWorld || y.isResponse));
  if (dayBrokenTargets.length) {
    rescueConditions.push(
      `日破（${dayBrokenTargets.map((y) => lineLabel(y, false)).join('、')}）主当日受阻，过日或${dayBrokenTargets.map((y) => LIUHE_MAP[y.najiaDizhi as keyof typeof LIUHE_MAP]).filter(Boolean).join('、')}合填实可解`,
    );
  }
  if (!activeYaos.length) rescueConditions.push(text.staticRescue);

  const yingQiHints = buildYingQiHints({
    data, monthBranch, dayBranch, activeYaos, movingYaos,
    targetVisibleYaos: selectedCandidate ? targetVisibleYaos : [], targetHiddenSpirits, targetElem, byPosition,
    heBanHints: activeInteractions.heBanHints, question,
  });

  const hasChangedVoidOrBreak = activeYaos.some((y) => {
    const ch = y.changedYao;
    if (!ch) return false;
    return Boolean(
      ch.isVoid
      || isChong(ch.dizhi, monthBranch)
      || isChong(ch.dizhi, dayBranch)
      || y.changeRelations?.includes('化空'),
    );
  });
  const hasAnyVoidBreakHidden = Boolean(
    data.yaosDetail.some((y) => y.isVoid || y.isMonthBreak || y.isDayBreak)
    || hasChangedVoidOrBreak
    || data.hiddenSpirits?.length,
  );
  const rescueFallback = data.yaosDetail.some(y => y.isRuMu || y.isRiJue || y.isHuaJue)
    ? '核墓绝解除条件与生扶'
    : hasAnyVoidBreakHidden ? '暂无额外救应（须待出空/合破/透伏）' : '无空破伏藏';

  return [mainPatternLine, ...kvLines([
    [`- 成事链（生扶与助力·${targetLabel}）`, `${supportChain.join('；') || text.support}。`],
    [`- 阻力链（克制与损耗·${targetLabel}）`, `${resistanceChain.join('；') || text.resistance}。`],
    ['- 跨爻旁参（次级）', formattedSecondaryChains.length ? `${formattedSecondaryChains.join('；')}。` : undefined],
    ['- 救应与转化条件', `${rescueConditions.join('；') || rescueFallback}。`],
    ['- 应期地支候选窗', yingQiHints.length ? `${yingQiHints.join('；')}。` : undefined],
  ])].join('\n');
}
