import { getProlepticGregorianDaySixtyCycle, getSolarTermBoundary } from '../calendar';
import { getCivilDateTimeAtFixedOffset, getHistoricalTimezoneOffsetAt, resolveCivilDayStart, type resolveCivilTime } from '../shared/civil-time';
import { SIXTY_CYCLE } from '../ganzhi-foundation';

const sixtyCycleIndices = new Map(SIXTY_CYCLE.map((name, index) => [name, index]));

function getSixtyCycleIndex(value: string) {
  const index = sixtyCycleIndices.get(value);
  if (index === undefined) throw new Error(`干支组合无效：${value}`);
  return index;
}

function resolveWinterSolstice(termYear: number) {
  // 索引 0 是节气年的起点，对应上一历年的冬至。
  const { utcTimestamp } = getSolarTermBoundary(termYear, 0);
  const date = new Date(utcTimestamp);
  return {
    termYear,
    civilTime: getCivilDateTimeAtFixedOffset(date),
    utcTimestamp,
    utcDateTime: date.toISOString(),
  };
}

function resolveWinterSolsticeDayStart(
  term: ReturnType<typeof resolveWinterSolstice>,
  target: ReturnType<typeof resolveCivilTime>
) {
  const dayStartTimezone = target.timeZoneId
    ? getHistoricalTimezoneOffsetAt(new Date(term.utcTimestamp), target.timeZoneId)
    : target.timezone;
  const localTermTime = getCivilDateTimeAtFixedOffset(new Date(term.utcTimestamp), dayStartTimezone);
  const zone = target.timeZoneId ? { timeZoneId: target.timeZoneId } : { timezone: dayStartTimezone };
  const dayStart = resolveCivilDayStart({ ...localTermTime, ...zone });
  const dayGanZhi = getProlepticGregorianDaySixtyCycle({ ...localTermTime, hour: 0 });
  const { hour, minute, second } = dayStart.localTime;
  const dayBoundary = hour === 0 && minute === 0 && second === 0 ? '当地子半' : '当地日首个实际时刻';
  return {
    ...term, localTermTime, localTermTimezone: dayStartTimezone, dayStart, dayGanZhi,
    dayIndex: getSixtyCycleIndex(dayGanZhi), dayBoundary,
  } as const;
}

export function resolveWinterSolsticeAnchors(
  target: ReturnType<typeof resolveCivilTime>,
  targetTimestamp: number
) {
  const year = target.localTime.year;
  const terms = [year, year + 1, year + 2]
    .filter((termYear) => termYear >= 2 && termYear <= 10000)
    .map((termYear) => resolveWinterSolstice(termYear));
  const firstAfterTarget = terms.findIndex((term) => term.utcTimestamp > targetTimestamp);
  const anchor = firstAfterTarget < 0 ? terms.at(-1) : terms[firstAfterTarget - 1];
  const nextAnchor = terms[firstAfterTarget];
  if (!anchor) throw new Error('六日逐爻冬至岁周比例模型缺少前冬至锚（历表下界）。');
  if (!nextAnchor) throw new Error('六日逐爻冬至岁周比例模型缺少后冬至锚（历表上界）。');
  return {
    anchor: resolveWinterSolsticeDayStart(anchor, target),
    nextAnchor: resolveWinterSolsticeDayStart(nextAnchor, target),
  };
}
