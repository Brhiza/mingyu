import type { z } from 'zod';
import { inputError } from '../../core/domain-error-base';
import type { liuyaoInput } from '../../schemas/index';
import { trueSolarTime } from '../astronomy/true-solar';
import { EARTHLY_BRANCHES, getProlepticGregorianSolarDay } from '../calendar';
import { resolveLiuyaoZiHourMode } from '../defaults';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { createLunarDateReader } from '../lunar-calendar';
import { randomContext } from '../random';
import { getCivilDateTimeAtFixedOffset } from '../shared/civil-time';
import { positiveOneBased } from '../shared/cyclic-count';
import { projectTrueSolarClock } from '../shared/divination-clock';
import { trigrams } from '../trigrams';

type Options = NonNullable<z.infer<typeof liuyaoInput>['liuyao']>;
type Coin = 2 | 3;
type Yao = 6 | 7 | 8 | 9;
export type CoinThrow = { coins: [Coin, Coin, Coin]; total: Yao };
type Change = { initial: number; left: number; right: number; hanging: 1; leftRemainder: number; rightRemainder: number; removed: number; remaining: number };
type YarrowSplitSource = NonNullable<Options['yarrowSplitSource']>;

export const yarrowSamplingModels = {
  'user-record': '手工分堆',
  simulated: '余数等概率，类内分堆等概率',
  mixed: '手工与程序模拟混合分堆',
} as const satisfies Record<YarrowSplitSource, string>;
type Yarrow = {
  lines: { changes: Change[]; value: Yao }[];
  yaos: Yao[];
  samplingModel: typeof yarrowSamplingModels[YarrowSplitSource];
  splitSource: YarrowSplitSource;
};
export interface LiuyaoTimeCast {
  yearZhi: string;
  yearZhiIndex: number;
  lunarMonth: number;
  lunarDay: number;
  isLeapMonth: boolean;
  timeZhi: string;
  timeZhiIndex: number;
  upperSum: number;
  totalSum: number;
  upperTrigramIndex: number;
  upperTrigramName: string;
  lowerTrigramIndex: number;
  lowerTrigramName: string;
  movingYaoIndex: number;
}
type Generation = { method: 'time' | 'manual' | 'coins' | 'yarrow'; coinSource?: 'user-record' | 'simulated'; coinThrows?: CoinThrow[]; yarrow?: Yarrow; timeCast?: LiuyaoTimeCast };

const readLunarDate = createLunarDateReader();

/** 时间起卦按传统农历年月日时取数（先天八卦 1-8 与六爻 1-6 取余）。 */
function castByTime(timestamp: number, options: Options): { yaos: Yao[]; generation: Generation } {
  if (!Number.isFinite(timestamp)) throw inputError('起卦时间无效。', 'divinationTime');
  const offsetMinutes = options.timezoneOffsetMinutes ?? 480;
  if (!Number.isInteger(offsetMinutes) || offsetMinutes < -720 || offsetMinutes > 840) {
    throw inputError('时区偏移必须是 -720 至 840 分钟的整数。', 'liuyao.timezoneOffsetMinutes');
  }
  const ziHourMode = options.ziHourMode === undefined ? resolveLiuyaoZiHourMode() : options.ziHourMode;
  if (ziHourMode !== '23:00' && ziHourMode !== '00:00') {
    throw inputError(`未知的早晚子时换日口径：${String(ziHourMode)}`, 'liuyao.ziHourMode');
  }
  const useTrueSolar = options.timeStandard === 'true-solar' && options.longitude !== undefined;
  const local = useTrueSolar
    ? (() => {
        const correction = trueSolarTime(new Date(timestamp), options.longitude!);
        return projectTrueSolarClock(timestamp, correction.longitude, correction.equationOfTimeMinutes);
      })()
    : getCivilDateTimeAtFixedOffset(new Date(timestamp), offsetMinutes / 60);
  const solarDay = getProlepticGregorianSolarDay(local);
  const effectiveSolarDay = ziHourMode === '23:00' && local.hour === 23 ? solarDay.next(1) : solarDay;
  const lunar = readLunarDate(effectiveSolarDay);
  const yearZhi = getYearSixtyCycle(lunar.year)[1]!;
  const yearZhiIndex = EARTHLY_BRANCHES.indexOf(yearZhi) + 1;
  const lunarMonth = Math.abs(lunar.signedMonth);
  const isLeapMonth = lunar.signedMonth < 0;
  const lunarDay = lunar.day;
  const timeBranchIndex = Math.floor(((local.hour + 1) % 24) / 2);
  const timeZhi = EARTHLY_BRANCHES[timeBranchIndex]!;
  const timeZhiIndex = timeBranchIndex + 1;
  const upperSum = yearZhiIndex + lunarMonth + lunarDay;
  const totalSum = upperSum + timeZhiIndex;
  const upperTrigramIndex = positiveOneBased(upperSum, 8);
  const lowerTrigramIndex = positiveOneBased(totalSum, 8);
  const movingYaoIndex = positiveOneBased(totalSum, 6);
  const upperTrigram = trigrams[upperTrigramIndex]!;
  const lowerTrigram = trigrams[lowerTrigramIndex]!;
  const lines = [...lowerTrigram.lines, ...upperTrigram.lines];
  const yaos = lines.map((line, index) => {
    const moving = index + 1 === movingYaoIndex;
    return (line === 1 ? (moving ? 9 : 7) : (moving ? 6 : 8)) as Yao;
  });
  return {
    yaos,
    generation: {
      method: 'time',
      timeCast: {
        yearZhi,
        yearZhiIndex,
        lunarMonth,
        lunarDay,
        isLeapMonth,
        timeZhi,
        timeZhiIndex,
        upperSum,
        totalSum,
        upperTrigramIndex,
        upperTrigramName: upperTrigram.name,
        lowerTrigramIndex,
        lowerTrigramName: lowerTrigram.name,
        movingYaoIndex,
      },
    },
  };
}

/** 按左堆记录演算一爻，缺少的分堆由蓍草抽样模型补齐。 */
export function castYarrowLine(splits: readonly number[] = [], source?: () => number, line = 0): Yarrow['lines'][number] {
  const random = randomContext(source);
  let remaining = 49;
  const changes: Change[] = [];
  for (let turn = 0; turn < 3; turn++) {
    let left = splits[turn];
    if (turn >= splits.length) {
      const remainder = random.integer(4) + 1;
      const count = Math.floor((remaining - 2 - remainder) / 4) + 1;
      left = remainder + 4 * random.integer(count);
    }
    if (!Number.isInteger(left) || left < 1 || left > remaining - 2) throw inputError(`第${line + 1}爻第${turn + 1}变左堆须为1至${remaining - 2}的整数。`, 'liuyao.yarrowSplits');
    const right = remaining - left;
    const leftRemainder = positiveOneBased(left, 4);
    const rightRemainder = positiveOneBased(right - 1, 4); // 右堆先挂一
    const removed = 1 + leftRemainder + rightRemainder;
    changes.push({ initial: remaining, left, right, hanging: 1, leftRemainder, rightRemainder, removed, remaining: remaining - removed });
    remaining -= removed;
  }
  return { changes, value: remaining / 4 as Yao };
}

/** 四十九策、十八变；传入分堆即按实际记录计算。 */
export function castYarrow(splits?: readonly number[], splitSource?: YarrowSplitSource): Yarrow {
  if (splitSource !== undefined && (!splits || !Object.hasOwn(yarrowSamplingModels, splitSource))) {
    throw inputError('蓍草分堆来源须随有效的十八变分堆记录一起提供。', 'liuyao.yarrowSplitSource');
  }
  if (splits !== undefined && (!Array.isArray(splits) || splits.length !== 18)) throw inputError('蓍草分堆记录必须恰好包含十八变。', 'liuyao.yarrowSplits');
  const lines = Array.from({ length: 6 }, (_, line) => castYarrowLine(splits?.slice(line * 3, line * 3 + 3), undefined, line));
  const source = splitSource ?? (splits ? 'user-record' : 'simulated');
  return {
    lines, yaos: lines.map((line) => line.value),
    samplingModel: yarrowSamplingModels[source],
    splitSource: source,
  };
}

function coinThrow(coins: CoinThrow['coins']): CoinThrow {
  return { coins, total: (coins[0] + coins[1] + coins[2]) as Yao };
}

export function castThreeCoins(random: ReturnType<typeof randomContext>): CoinThrow {
  const coin = (): Coin => random.integer(2) === 0 ? 2 : 3;
  return coinThrow([coin(), coin(), coin()]);
}

export function castLiuyao(timestamp: number, options: Options = {}): { yaos: Yao[]; generation: Generation } {
  const method = options.method ?? (options.yaos !== undefined ? 'manual' : 'time');
  if (method === 'yarrow') {
    if (options.yaos !== undefined || options.coinThrows !== undefined) throw inputError('蓍草起卦不能同时提供手工爻值或铜钱记录。', 'liuyao');
    const yarrow = castYarrow(options.yarrowSplits, options.yarrowSplitSource);
    return { yaos: yarrow.yaos, generation: { method, yarrow } };
  }
  if (options.yarrowSplits !== undefined || options.yarrowSplitSource !== undefined) throw inputError('蓍草分堆记录只适用于蓍草起卦。', 'liuyao');
  if (method === 'manual') {
    if (options.coinThrows !== undefined) throw inputError('六爻手工起卦不能同时提供手摇记录。', 'liuyao');
    if (!Array.isArray(options.yaos) || options.yaos.length !== 6 || !options.yaos.every((n) => Number.isInteger(n) && n >= 6 && n <= 9)) throw inputError('六爻手工爻值必须是六个 6、7、8、9。', 'liuyao.yaos');
    return { yaos: [...options.yaos] as Yao[], generation: { method } };
  }
  if (method !== 'coins' && method !== 'time') throw inputError(`未知的六爻起卦方式：${method}`, 'liuyao.method');
  if (options.yaos !== undefined) throw inputError('时间或三钱起卦不能同时提供手工爻值。', 'liuyao.yaos');
  if (method === 'time' && options.coinThrows !== undefined) throw inputError('六爻时间起卦不能同时提供手摇记录。', 'liuyao.coinThrows');
  if (method === 'time') return castByTime(timestamp, options);
  const coinThrows: CoinThrow[] = [];
  if (options.coinThrows !== undefined) {
    if (!Array.isArray(options.coinThrows) || options.coinThrows.length !== 6) throw inputError('六爻手摇记录必须恰好包含 6 爻。', 'liuyao.coinThrows');
    for (const [index, item] of options.coinThrows.entries()) {
      if (!item || !Array.isArray(item.coins) || item.coins.length !== 3 || !item.coins.every((coin) => coin === 2 || coin === 3)) throw inputError(`第${index + 1}爻必须包含三枚有效铜钱。`, 'liuyao.coinThrows');
      const recorded = coinThrow([...item.coins] as CoinThrow['coins']);
      if (recorded.total !== item.total) throw inputError(`第${index + 1}爻的铜钱合计与爻值不一致。`, 'liuyao.coinThrows');
      coinThrows.push(recorded);
    }
  } else {
    const random = randomContext();
    for (let i = 0; i < 6; i++) coinThrows.push(castThreeCoins(random));
  }
  const yaos = coinThrows.map((item) => item.total);
  return { yaos, generation: { method, coinSource: options.coinThrows === undefined ? 'simulated' : 'user-record', coinThrows } };
}
