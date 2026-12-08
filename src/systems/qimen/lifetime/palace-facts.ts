import catalog from '../data/lifetime-palace-facts-catalog.json';
import { isKe, isSheng } from '../../ganzhi-foundation';
import { getDunJiaStem } from '../layout';
import { hasTianPanStem, inspectQimenPalaceObstructions, QIMEN_PALACE_ELEMENTS } from '../palace';
import type { QimenData, QimenJiuGongGe } from '../types';

const positiveDoors: Record<string, string> = catalog.positiveDoors;
const difficultDoors: Record<string, string> = catalog.difficultDoors;

function basicPalaceFacts(chart: QimenData, palace: QimenJiuGongGe, compact = false) {
  const number = palace.gong;
  const support: string[] = [], constraints: string[] = [];
  const door = palace.renPan.door, god = palace.shenPan.god;
  if (positiveDoors[door]) support.push(compact ? `临${door}` : `临${door}，传统门象对应${positiveDoors[door]}`);
  else if (difficultDoors[door]) constraints.push(compact ? `临${door}` : `临${door}，传统门象涉及${difficultDoors[door]}`);
  else if (door === '杜门') constraints.push(compact ? '临杜门' : '临杜门，传统门象涉及闭藏与专注');
  else if (door === '景门') support.push(compact ? '临景门' : '临景门，传统门象涉及文书、呈现与声誉议题');
  if (['值符', '太阴', '六合', '九天', '九地'].includes(god)) support.push(compact ? `临${god}` : `临${god}，传统神象对应助力与协同线索`);
  else if (['白虎', '螣蛇', '玄武'].includes(god)) constraints.push(compact ? `临${god}` : `临${god}，传统神象涉及阻力或变动议题`);
  if (chart.voidPalaces?.some((p) => p.palace === number)) constraints.push(compact ? '宫逢旬空' : '宫逢旬空，该宫议题须待出空、填实或冲实之期方能兑现');
  if (chart.horseStar?.palace === number) support.push(compact ? '临驿马星' : '临驿马星，传统取象涉及移动与变化');
  for (const pattern of chart.classicPatterns ?? []) if (pattern.palaces.includes(number)) {
    if (pattern.type === 'good') support.push(compact ? `成吉格「${pattern.name}」` : `成吉格「${pattern.name}」：${pattern.summary}`);
    if (pattern.type === 'bad') constraints.push(compact ? `逢凶格「${pattern.name}」` : `逢凶格「${pattern.name}」：${pattern.summary}`);
  }
  return { support, constraints };
}

/** 逐宫核对本命盘，另列流运天盘干与本命日干宫的五行关系。 */
export function evaluateQimenStagePalaceFacts(
  chart: QimenData, palaces: Iterable<number>, activeGanZhi?: string, options?: { compact?: boolean },
) {
  const compact = options?.compact ?? false;
  const supportFacts: string[] = [], constraintFacts: string[] = [];
  const activeStem = activeGanZhi ? getDunJiaStem(activeGanZhi) : undefined;
  const dayStem = activeStem ? getDunJiaStem(chart.ganzhi.day) : undefined;
  const day = dayStem ? chart.jiuGongGe.find((p) => p.gong !== 5 && hasTianPanStem(p, dayStem))
    ?? chart.jiuGongGe.find((p) => hasTianPanStem(p, dayStem)) : undefined;
  for (const number of new Set(palaces)) {
    const palace = chart.jiuGongGe.find((p) => p.gong === number);
    if (!palace) throw new Error('终身局缺少' + number + '宫。');
    const prefix = palace.name + '：';
    const { support, constraints } = basicPalaceFacts(chart, palace, compact);
    supportFacts.push(...support.map((fact) => prefix + fact));
    constraintFacts.push(...constraints.map((fact) => prefix + fact));
    const element = QIMEN_PALACE_ELEMENTS[number];
    const { doorPressure, punishments, tombs } = inspectQimenPalaceObstructions(palace);
    if (doorPressure && (!compact || !constraints.some((c) => c.includes('门迫')))) constraintFacts.push(prefix + '门迫（门克宫）');
    for (const stem of punishments) if (!compact || !constraints.some((c) => c.includes(stem + '击刑'))) constraintFacts.push(prefix + stem + '击刑');
    for (const { stem } of tombs) if (!compact || !constraints.some((c) => c.includes(stem + '入墓'))) constraintFacts.push(prefix + stem + '入墓');
    if (day && activeStem && hasTianPanStem(palace, activeStem)) {
      const dayElement = QIMEN_PALACE_ELEMENTS[day.gong];
      const relation = element === dayElement ? '比和' : isSheng(element, dayElement) ? '运宫生日干宫'
        : isSheng(dayElement, element) ? '日干宫生运宫（泄力）'
        : isKe(element, dayElement) ? '运宫克日干宫' : '日干宫克运宫（需主动制约）';
      const target = element === dayElement || isSheng(element, dayElement) ? supportFacts : constraintFacts;
      target.push('运干' + activeStem + '落' + palace.name + '与本命日干' + dayStem + '落' + day.name + '：' + relation);
    }
  }
  return { supportFacts: [...new Set(supportFacts)], constraintFacts: [...new Set(constraintFacts)] };
}
