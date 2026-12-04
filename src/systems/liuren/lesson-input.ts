import { DIZHI, TIANGAN, TIANJIANG } from './plate';
import type { LiurenLesson, LiurenPlateItem } from './types';
import type { ResolveTransmissionContext } from './lessons';
const validStems = new Set<string>(TIANGAN);
const validBranches = new Set<string>(DIZHI);
const validGenerals = new Set<string>(TIANJIANG);
function isStem(value: string) {
  return validStems.has(value);
}

function isBranch(value: string) {
  return validBranches.has(value);
}

function assertStem(value: string | undefined, label: string): asserts value is string {
  if (!value || !isStem(value)) {
    throw new Error(`${label}必须是有效天干。`);
  }
}

function assertBranch(value: string | undefined, label: string): asserts value is string {
  if (!value || !isBranch(value)) {
    throw new Error(`${label}必须是有效地支。`);
  }
}

function assertStemOrBranch(value: string | undefined, label: string): asserts value is string {
  if (!value || (!isStem(value) && !isBranch(value))) {
    throw new Error(`${label}必须是有效天干或地支。`);
  }
}

function indexValidatedPlate(plate: LiurenPlateItem[]) {
  if (!Array.isArray(plate) || plate.length !== 12) {
    throw new Error('天盘必须包含完整 12 个地支。');
  }

  const underByUpper = new Map<string, string>();
  const upperByUnder = new Map<string, string>();
  plate.forEach((item, index) => {
    if (!item || typeof item !== 'object') {
      throw new Error(`天盘第 ${index + 1} 项必须是对象。`);
    }
    assertBranch(item.branch, `天盘第 ${index + 1} 项上神`);
    assertBranch(item.under, `天盘第 ${index + 1} 项地盘`);
    if (!validGenerals.has(item.god)) {
      throw new Error(`天盘第 ${index + 1} 项天将必须是有效十二天将。`);
    }
    underByUpper.set(item.branch, item.under);
    upperByUnder.set(item.under, item.branch);
  });

  if (underByUpper.size !== 12 || upperByUnder.size !== 12) {
    throw new Error('天盘上下地支必须各自完整且不重复。');
  }
  return { underByUpper, upperByUnder };
}

export function indexTransmissionInput(
  lessons: LiurenLesson[],
  context: ResolveTransmissionContext,
) {
  if (!Array.isArray(lessons) || lessons.length !== 4) {
    throw new Error('resolveInitialTransmission 调用时必须传入完整四课。');
  }
  if (!context || typeof context !== 'object') {
    throw new Error('resolveInitialTransmission 调用时缺少上下文。');
  }

  assertStem(context.dayStem, '日干');
  assertBranch(context.dayBranch, '日支');
  assertBranch(context.dayStemResidence, '日干寄宫');
  if (context.hourStem !== undefined) {
    assertStem(context.hourStem, '时干');
  }
  if (context.hourBranch !== undefined) {
    assertBranch(context.hourBranch, '时支');
  }
  const indexedPlate = indexValidatedPlate(context.heavenlyPlate);

  lessons.forEach((lesson, index) => {
    if (!lesson || typeof lesson !== 'object') {
      throw new Error(`第 ${index + 1} 课必须是对象。`);
    }
    assertBranch(lesson.upper, `第 ${index + 1} 课上神`);
    assertStemOrBranch(lesson.lower, `第 ${index + 1} 课下位`);
    if (!validGenerals.has(lesson.god)) {
      throw new Error(`第 ${index + 1} 课天将必须是有效十二天将。`);
    }
    if (typeof lesson.relation !== 'string' || !lesson.relation.trim()) {
      throw new Error(`第 ${index + 1} 课关系不能为空。`);
    }
  });
  return indexedPlate;
}

export type PlateIndex = ReturnType<typeof indexValidatedPlate>;
