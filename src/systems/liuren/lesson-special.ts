import { LIUCHONG_MAP, SANXING_MAP, TIAN_GAN_HE } from '../ganzhi-foundation';
import { getYiMa } from '../shared/shensha-tables';
import { DAY_STEM_RESIDENCE_MAP } from './plate';
import { getDirectKeCandidates, isBazhuanDay, isYangStem, resolveKeCandidates, shiftBranch, type IndexedTransmissionContext, type TaggedTransmissionResult } from './lesson-candidates';
import type { InitialTransmissionResult } from './lessons';
import type { LiurenLesson, LiurenPlateItem } from './types';

export function isFuyinPlate(plate: LiurenPlateItem[]) {
  return plate.length === 12 && plate.every((item) => item.branch === item.under);
}

export function isFanyinPlate(plate: LiurenPlateItem[]) {
  return (
    plate.length === 12 &&
    plate.every((item) => (LIUCHONG_MAP as Record<string, string>)[item.under] === item.branch)
  );
}

function getLessonPairKey(lesson: LiurenLesson) {
  return `${lesson.upper}/${lesson.lower}`;
}

/**
 * 《六壬指南》把“不备”限定为四课首尾相同，或二、三课相同。
 * 只比较上神会把不同的课对误合并，进而把昴星误判为别责。
 */
function isThreeLessonPattern(lessons: LiurenLesson[], dayStemResidence: string) {
  // 一课下位写日干，比较重复课时须还原为日干寄宫。
  const first = `${lessons[0].upper}/${dayStemResidence}`;
  const second = getLessonPairKey(lessons[1]);
  const third = getLessonPairKey(lessons[2]);
  const fourth = getLessonPairKey(lessons[3]);
  return first === fourth || second === third;
}

function getPunishment(branch: string) {
  const punishment = (SANXING_MAP as Record<string, string>)[branch];
  if (!punishment) {
    throw new Error(`地支 ${branch} 的三刑映射缺失。`);
  }
  return punishment;
}

function buildFuyinBranches(initial: string, yiKeUpper: string, sanKeUpper: string) {
  let middle = getPunishment(initial);

  // 初传自刑时，中传取日辰另一侧；这条规则同样适用于乙、癸日有克发用。
  if (middle === initial) {
    middle = initial === yiKeUpper ? sanKeUpper : yiKeUpper;
    if (middle === initial) {
      middle = (LIUCHONG_MAP as Record<string, string>)[initial];
    }
  }

  let final = getPunishment(middle);
  // 中传再次自刑，或子卯互刑回传初传（杜传），末传不再论刑而改取中传之冲。
  if (final === middle || final === initial) {
    const opposite = (LIUCHONG_MAP as Record<string, string>)[middle];
    if (!opposite) {
      throw new Error(`地支 ${middle} 的六冲映射缺失。`);
    }
    final = opposite;
  }

  return [initial, middle, final];
}

export function resolveFuyinTransmission(
  lessons: LiurenLesson[],
  context: IndexedTransmissionContext,
): InitialTransmissionResult {
  const yiKeUpper = lessons[0].upper;
  const sanKeUpper = lessons[2].upper;
  const isYangDay = isYangStem(context.dayStem);
  // 伏吟先核验四课本身的上下克。古籍明确指出只有乙、癸日会在
  // 干上神形成直接克，不能把这两日一概按“阴日从支上”处理。
  const { lowerKeUpper, upperKeLower } = getDirectKeCandidates(lessons);
  const keResult = resolveKeCandidates(lowerKeUpper, upperKeLower, context, '伏吟')?.result;
  if (keResult) {
    return {
      ...keResult,
      branches: buildFuyinBranches(keResult.initial, yiKeUpper, sanKeUpper),
    };
  }

  const useDayStemSide = isYangDay;
  const initial = useDayStemSide ? yiKeUpper : sanKeUpper;

  return {
    initial,
    branches: buildFuyinBranches(initial, yiKeUpper, sanKeUpper),
    rule: '伏吟法',
    tag: isYangDay ? '自任' : '自信',
  };
}

export function resolveFanyinTransmission(
  lessons: LiurenLesson[],
  context: IndexedTransmissionContext,
): InitialTransmissionResult {
  const { lowerKeUpper, upperKeLower } = getDirectKeCandidates(lessons);
  const keResult = resolveKeCandidates(lowerKeUpper, upperKeLower, context, '返吟')?.result;
  if (keResult) {
    return keResult;
  }

  const yiKeUpper = lessons[0].upper;
  const sanKeUpper = lessons[2].upper;
  const initial = getYiMa(context.dayBranch);
  if (!initial) {
    throw new Error(`日支 ${context.dayBranch} 的驿马映射缺失。`);
  }

  return {
    initial,
    branches: [initial, sanKeUpper, yiKeUpper],
    rule: '返吟法',
    tag: '无依',
  };
}

export function resolveSpecialTransmission(
  lessons: LiurenLesson[],
  context: IndexedTransmissionContext,
): TaggedTransmissionResult {
  const yiKeUpper = lessons[0].upper;
  const sanKeUpper = lessons[2].upper;
  const siKeUpper = lessons[3].upper;
  const isYangDay = isYangStem(context.dayStem);

  if (isBazhuanDay(context)) {
    const initial = isYangDay ? shiftBranch(yiKeUpper, 2) : shiftBranch(siKeUpper, -2);
    return {
      initial,
      branches: [initial, yiKeUpper, yiKeUpper],
      rule: '八专法',
      tag: '八专',
      // 《大六壬探原》以八专三传同支为独足。
      ...(initial === yiKeUpper ? { subPattern: '独足' as const } : {}),
    };
  }

  const hasThreeLessons = isThreeLessonPattern(lessons, context.dayStemResidence);
  if (!hasThreeLessons) {
    const initial = isYangDay
      ? context.upperByUnder.get('酉')!
      : context.underByUpper.get('酉')!;
    return {
      initial,
      branches: isYangDay ? [initial, sanKeUpper, yiKeUpper] : [initial, yiKeUpper, sanKeUpper],
      rule: '昴星法',
      tag: isYangDay ? '虎视' : '冬蛇掩目',
    };
  }

  let initial: string;
  if (isYangDay) {
    const heStem = (TIAN_GAN_HE as Record<string, { partner: string; wuxing: string }>)[context.dayStem]?.partner;
    if (!heStem) throw new Error(`日干 ${context.dayStem} 的天干五合映射缺失。`);
    const heStemResidence = DAY_STEM_RESIDENCE_MAP[heStem];
    if (!heStemResidence) throw new Error(`合干 ${heStem} 的寄宫映射缺失。`);
    initial = context.upperByUnder.get(heStemResidence)!;
  } else {
    initial = shiftBranch(context.dayBranch, 4);
  }
  return { initial, branches: [initial, yiKeUpper, yiKeUpper], rule: '别责法', tag: '别责' };
}
