import referenceData from './data/timing-data.json';
import { BRANCH_WUXING, EARTHLY_BRANCHES, HEAVENLY_STEMS, STEM_WUXING, isKe, isSheng } from '../ganzhi-foundation';
import { findNearestGanzhiDates, formatNearestGanzhiMatches } from '../shared/ganzhi-date-scan';

/** 动爻、体用与月令只给相对触发条件，不换算固定日期。 */
export function estimateYingQiText(params: {
  movingYaoIndex: number;
  tiElement: string;
  yongElement: string;
  seasonState: '旺' | '相' | '休' | '囚' | '死' | '平';
}): string[] {
  const periods: string[] = [];
  const { movingYaoIndex, tiElement, yongElement, seasonState } = params;
  const yaoPeriodMap: Record<number, string> = referenceData.yaoPeriodMap;
  periods.push(yaoPeriodMap[movingYaoIndex] || '触发层位须结合实际事件再验');

  if (yongElement === tiElement) {
    periods.push('体用比和，关系同气，可优先观察条件同步时的进展');
  } else if (isSheng(yongElement, tiElement)) {
    periods.push('用生体，外部条件对体卦有生扶，可观察助力实际出现时的进展');
  } else if (isKe(yongElement, tiElement)) {
    periods.push('用克体，外部事项对体卦形成压力，须先观察阻力是否缓解');
  } else if (isKe(tiElement, yongElement)) {
    periods.push(seasonState === '旺' || seasonState === '相'
      ? '体克用，体卦能够制约事项，但须核验投入和消耗是否可承受'
      : '体克用而体失令，制用耗力，先观察生扶条件能否到位');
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
export function estimateYingQi(params: Parameters<typeof estimateYingQiText>[0] & {
  ti: Trigram;
  yong: Trigram;
  changedTi: Trigram;
  changedYong: Trigram;
  interTi: Trigram;
  interYong: Trigram;
  directionTiming?: { totalWithTime: number; timeZhiIndex: number };
  midStrained: boolean;
  timestamp?: number;
  timezoneOffsetMinutes?: number;
  ziHourMode?: '23:00' | '00:00';
}) {
  const { ti, yong, changedTi, changedYong, interTi, interYong, directionTiming, midStrained, timestamp, timezoneOffsetMinutes, ziHourMode } = params;
  const nearText = (options: Parameters<typeof findNearestGanzhiDates>[1]) =>
    timestamp !== undefined && Number.isFinite(timestamp)
      ? formatNearestGanzhiMatches(findNearestGanzhiDates(timestamp, {
          timezoneOffsetMinutes: timezoneOffsetMinutes ?? 480,
          ziHourMode: ziHourMode ?? '23:00',
          maxDays: 30,
          limit: 2,
          ...options,
        }))
      : '';
  const scale = '动事先验较近的时日，静事先验较远的月度；实际单位按事项期限核验';
  // 《梅花易数·先天后天论》：先天取卦气，后天方位用卦数加时数。
  const methodTriggers = directionTiming
    ? [{ kind: '方位数基数' as const, base: directionTiming.totalWithTime, scale, timeZhiIndex: directionTiming.timeZhiIndex,
        condition: `物象卦数、方位卦数加时支序${directionTiming.timeZhiIndex}得${directionTiming.totalWithTime}。${scale}` }]
    : [...new Map([ti, yong, changedYong].map((gua) => [gua.name, gua])).values()].map(({ name, element }) => {
      const stems = HEAVENLY_STEMS.filter((stem) => STEM_WUXING[stem] === element);
      const branches = EARTHLY_BRANCHES.filter((branch) => BRANCH_WUXING[branch] === element);
      const near = nearText({ stems, branches });
      return { kind: '先天卦气' as const, trigram: name, elements: [element], stems, branches,
        condition: `${name}卦${element}气，可观察${stems.join('、')}干或${branches.join('、')}支值临之时${near ? `（最近：${near}）` : ''}` };
    });
  const windows = ([['主卦', ti, yong], ['变卦', changedTi, changedYong]] as const).flatMap(([stage, body, use]) => {
    const window = (kind: '用卦当令' | '制克护体', elements: readonly string[]) => {
      const branches = EARTHLY_BRANCHES.filter((branch) => elements.includes(BRANCH_WUXING[branch]));
      const near = nearText({ branches });
      return { kind, stage, elements, branches, condition: stage + kind + '可观察' + elements.join('、') + '气的' + branches.join('、') + '月日' + (near ? `（最近：${near}）` : '') };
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
      ...methodTriggers,
      ...windows,
      { kind: '互卦转折' as const, elements: interElements, condition: '体互' + interTi.name + '、用互' + interYong.name
        + (interPressure ? '见克泄，观察中程约束是否解除或投入是否下降'
          : midStrained ? '见体弱制互耗力，观察中程生扶能否接续' : '观察中程配合、资源或外部条件是否实际接续') },
    ],
    boundary: '以上均为条件窗口，卦数与支月支日不确定应验日期。',
  };
}
