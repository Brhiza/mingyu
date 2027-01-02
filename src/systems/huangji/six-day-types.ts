import type { CivilDateTimeParts, CivilTimeZoneInput } from '../shared/civil-time';
import type { HuangjiDerivedHexagram } from './datetime';
import type { HuangjiHexagramSummary } from './standard';

export interface HuangjiSixDayCycleInput {
  /** 原例冬至甲子日子半起复后，已经过的完整日数，限本轮0至359。 */
  elapsedDays: number;
  /** 所求日内的整点小时，0至23；子半对应0时。 */
  hour: number;
}

export interface HuangjiSixDayCycleResult {
  model: '书绪言六日逐爻' | '书绪言六日逐爻·显式历元'
    | '书绪言六日逐爻·公历定位' | '书绪言六日逐爻·现代冬至岁周换算';
  elapsedDays: number;
  hour: number;
  dayOfCycle: number;
  jingIndex: number;
  dayLine: number;
  hourLine: number;
  hourRange: string;
  hexagrams: {
    jing: HuangjiHexagramSummary;
    daily: HuangjiDerivedHexagram;
    hourly: HuangjiDerivedHexagram;
  };
}

export const HUANGJI_SIX_DAY_CALENDAR_MODEL = 'six-day-explicit-epoch' as const;
/** 以冬至岁周实测跨度按三百六十逻辑日等分的现代比例换算模型。 */
export const HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL = 'six-day-seven-part' as const;
export type HuangjiSixDayCalendarModel =
  typeof HUANGJI_SIX_DAY_CALENDAR_MODEL | typeof HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL;

interface HuangjiSixDayDateInputBase extends CivilDateTimeParts, CivilTimeZoneInput {
  /** 可选毫秒；六日逐爻以秒作为传统时段的最小公开精度。 */
  millisecond?: number;
}

export interface HuangjiSixDayExplicitDateInput extends HuangjiSixDayDateInputBase {
  calendarModel: typeof HUANGJI_SIX_DAY_CALENDAR_MODEL;
  /** 经校定的当地公历子半；该时刻对应 elapsedDays=0、hour=0。 */
  epochDateTime: string;
}

export interface HuangjiSixDayProportionalDateInput extends HuangjiSixDayDateInputBase {
  calendarModel: typeof HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL;
  /** 现代比例模型由冬至岁周自动确定起点，不接受显式历元。 */
  epochDateTime?: never;
}

export type HuangjiSixDayDateInput =
  HuangjiSixDayExplicitDateInput | HuangjiSixDayProportionalDateInput;

export interface ZonedDateTime {
  dateTime: string;
  utcDateTime: string;
  timezone: number;
  timeZoneId?: string;
}

interface HuangjiSixDayDateResultBase extends HuangjiSixDayCycleResult {
  civilTime: ZonedDateTime & CivilDateTimeParts & { millisecond: number };
  calculationChain: string[];
  sources: Array<{ title: string; scope: string }>;
  limitations: string[];
}

interface SixDayCalendar {
  targetYear: number;
  actualElapsedDays: number;
  actualElapsedSeconds: number;
  logicalElapsedDays: number;
  logicalDayFraction: number;
  coordinateSpanDays: 360;
  cycleDay: number;
  nextSwitches?: {
    nextHourLineAt: string;
    nextDayLineAt: string;
    nextDayLineKind: 'civil' | 'proportional';
  };
}

export interface HuangjiSixDayExplicitDateResult extends HuangjiSixDayDateResultBase {
  model: '书绪言六日逐爻·显式历元';
  anchor: ZonedDateTime & { kind: 'explicit-epoch'; dayBoundary: '当地子半' };
  calendar: SixDayCalendar & {
    model: typeof HUANGJI_SIX_DAY_CALENDAR_MODEL;
    mapping: 'explicit-epoch-civil-days';
  };
}

export interface HuangjiSixDayProportionalDateResult extends HuangjiSixDayDateResultBase {
  model: '书绪言六日逐爻·现代冬至岁周换算';
  anchor: {
    kind: 'winter-solstice-civil-midnight';
    term: '冬至';
    winterSolsticeGregorianYear: number;
    // 节气瞬时以北京时间回显，比例岁周起点使用目标地点的当地日首点。
    dateTime: string;
    utcDateTime: string;
    timezone: 8;
    localDateTime: string;
    localTimezone: number;
    dayStartDateTime: string;
    dayStartUtcDateTime: string;
    dayStartTimezone: number;
    dayGanZhi: string;
    dayIndex: number;
    dayBoundary: '当地子半' | '当地日首个实际时刻';
  };
  calendar: SixDayCalendar & {
    model: typeof HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL;
    mapping: 'winter-solstice-proportional-360';
    actualElapsedMilliseconds: number;
    logicalPosition: number;
    // 下一冬至当地日首点至交节前仍属上一岁周，逻辑位置封顶。
    endpointClamped: boolean;
    yearLengthDays: number;
    yearLengthMilliseconds: number;
    yearLengthSeconds: number;
    logicalDayLengthSeconds: number;
    cardinalSeason: '冬' | '春' | '夏' | '秋';
    cardinalDay: number;
  };
}

export type HuangjiSixDayDateResult =
  HuangjiSixDayExplicitDateResult | HuangjiSixDayProportionalDateResult;
