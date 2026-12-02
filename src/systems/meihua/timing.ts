import { BRANCH_WUXING, EARTHLY_BRANCHES, isKe, isSheng } from '../ganzhi-foundation';
import { trigrams } from './trigrams';

/** 动爻、体用与月令只给相对触发条件，不换算固定日期。 */
export function estimateYingQiText(params: {
  movingYaoIndex: number;
  tiElement: string;
  yongElement: string;
  seasonState: '旺' | '相' | '休' | '囚' | '死' | '平';
}): string[] {
  const periods: string[] = [];
  const { movingYaoIndex, tiElement, yongElement, seasonState } = params;
  const yaoPeriodMap: Record<number, string> = {
    1: '初爻动，先观察事情刚开始或基层条件的变化',
    2: '二爻动，先观察内部配合与近端条件的变化',
    3: '三爻动，先观察由内向外过渡时的变化',
    4: '四爻动，先观察外部环境开始介入时的变化',
    5: '五爻动，先观察核心决策与主导条件的变化',
    6: '上爻动，先观察事情末端、退出或重新定局的变化',
  };
  periods.push(yaoPeriodMap[movingYaoIndex] || '触发层位须结合实际事件再验');

  if (yongElement === tiElement) {
    periods.push('体用比和，关系同气，可优先观察条件同步时的进展');
  } else if (isSheng(yongElement, tiElement)) {
    periods.push('用生体，外部条件对体卦有生扶，可观察助力实际出现时的进展');
  } else if (isKe(yongElement, tiElement)) {
    periods.push('用克体，外部事项对体卦形成压力，须先观察阻力是否缓解');
  } else if (isKe(tiElement, yongElement)) {
    periods.push('体克用，体卦能够制约事项，但须核验投入和消耗是否可承受');
  } else if (isSheng(tiElement, yongElement)) {
    periods.push('体生用，体卦向事项泄气，可观察投入消耗与恢复条件');
  }

  if (seasonState === '旺' || seasonState === '相') {
    periods.push(`体卦月令${seasonState}，可作应期偏快的盘内参考`);
  } else if (seasonState === '休' || seasonState === '囚' || seasonState === '死') {
    periods.push(`体卦月令${seasonState}，可作应期偏缓的盘内参考`);
  }
  return periods;
}

type Trigram = { name: string; element: string };
const xiantianNumbers = Object.fromEntries(Object.entries(trigrams).map(([number, gua]) => [gua.name, Number(number)]));

export function estimateYingQi(params: Parameters<typeof estimateYingQiText>[0] & {
  ti: Trigram;
  yong: Trigram;
  changedTi: Trigram;
  changedYong: Trigram;
  interTi: Trigram;
  interYong: Trigram;
  directionTiming?: { totalWithTime: number; timeZhiIndex: number };
}) {
  const { ti, yong, changedTi, changedYong, interTi, interYong, movingYaoIndex, directionTiming } = params;
  const scale = '动事先验较近的时日，静事先验较远的月度；实际单位按事项期限核验';
  const base = directionTiming?.totalWithTime ?? xiantianNumbers[ti.name] + xiantianNumbers[yong.name] + movingYaoIndex;
  const numberTrigger = directionTiming
    ? { kind: '方位数基数' as const, base, scale, timeZhiIndex: directionTiming.timeZhiIndex,
        condition: `物象卦数、方位卦数加时支序${directionTiming.timeZhiIndex}得${base}。${scale}` }
    : { kind: '先天数基数' as const, base, scale, condition: `${ti.name}${yong.name}先天卦数加动爻位得${base}。${scale}` };
  const windows = ([['主卦', ti, yong], ['变卦', changedTi, changedYong]] as const).flatMap(([stage, body, use]) => {
    const window = (kind: '用卦当令' | '制克护体', elements: readonly string[]) => {
      const branches = EARTHLY_BRANCHES.filter((branch) => elements.includes(BRANCH_WUXING[branch]));
      return { kind, stage, elements, branches, condition: stage + kind + '可观察' + elements.join('、') + '气的' + branches.join('、') + '月日' };
    };
    const windows = [window('用卦当令', [use.element])];
    if (isKe(use.element, body.element)) {
      windows.push(window('制克护体', [...new Set(Object.values(BRANCH_WUXING))].filter((element) => isKe(element, use.element) || isSheng(element, body.element))));
    }
    return windows;
  });
  const interElements = [interTi.element, interYong.element];
  const interPressure = interElements.some((element) => isKe(element, ti.element) || isSheng(ti.element, element));
  return {
    description: estimateYingQiText(params),
    candidateTriggers: [
      numberTrigger,
      ...windows,
      { kind: '互卦转折' as const, elements: interElements, condition: '体互' + interTi.name + '、用互' + interYong.name
        + (interPressure ? '见克泄，观察中程约束是否解除或投入是否下降' : '观察中程配合、资源或外部条件是否实际接续') },
    ],
    boundary: '以上均为条件窗口，卦数与支月支日不确定应验日期。',
  };
}
