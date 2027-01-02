import type { XuankongData } from '../xuankong/flow-alerts';
import { evaluateSchoolRules, signals } from './shared';

type Plate = XuankongData['charts'][number];

function castleNote(plate: Plate) {
  const gates = plate.castleGate?.candidates ?? [];
  if (!gates.length) return '';
  const evidence = gates.map(c => {
    const reference = c.evidence?.referenceMountain;
    const path = reference ? `，运星${c.yunStar}参${reference}山${c.flyDirection}到${c.arrivalStar}` : '';
    return `${c.role}${c.mountain}方(${c.classification}${path})`;
  });
  return `城门诀：${evidence.join('、')}`;
}

function replacementNote(plate: Plate) {
  const { mountain, facing } = plate.replacement ?? {};
  return mountain && facing
    ? `替卦换星：山${mountain.originalCenterStar}→${mountain.replacementStar}、向${facing.originalCenterStar}→${facing.replacementStar}`
    : '';
}

function centerNote(plate?: Plate) {
  return plate?.isCenterReading === undefined ? '' : plate.isCenterReading ? '·中心读数' : '·误差候选';
}

function plateLabel(plate: Plate, index: number) {
  const center = centerNote(plate);
  return `候选盘${index + 1}（${plate.period.yun}运${plate.sitMountain}山${plate.facingMountain}向·${plate.mode}${center}）`;
}

export function evaluateXuankongSchoolAlgorithms(
  data: Pick<XuankongData, 'charts'>,
  schools: readonly ('shenshi' | 'wuchang')[] | undefined,
) {
  const first = data.charts[0];
  const yesNo = (value?: boolean) => value ? '是' : '否';
  const combinations = (plate: Plate) => plate.combinations.map(combo => combo.name).join('、') || '常规挨星';
  return evaluateSchoolRules('xuankong', schools, 'wuchang', {
    shenshi: () => ({ first, center: centerNote(first), findings: yesNo(first?.arrival.shanToMountain), findings2: yesNo(first?.arrival.xiangToFacing),
      combinations: first && combinations(first),
      extra: signals(first && castleNote(first), ...data.charts.slice(1).map((c, idx) =>
        `${plateLabel(c, idx + 1)}：${c.formation}，原建运到山${yesNo(c.arrival.shanToMountain)}、到向${yesNo(c.arrival.xiangToFacing)}，组合：${combinations(c)}；${castleNote(c)}`)) }),
    wuchang: () => ({ first, data, extra: data.charts.map((c, idx) =>
      `${plateLabel(c, idx)}：${signals(replacementNote(c), castleNote(c)).join('；')}`) }),
  });
}
