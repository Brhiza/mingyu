import { getBranchIndex, isKe } from '../calendar';
import { isBranchKe, getGanZhiWuxing, DAY_STEM_RESIDENCE_MAP, DIZHI, TIANGAN } from './plate';
import type { LiurenLesson } from './types';
import type { InitialTransmissionResult, ResolveTransmissionContext } from './lessons';
import type { PlateIndex } from './lesson-input';
import ruleData from './data/lesson-rules.json';

const yangStems = new Set(ruleData.yangStems);
const yangBranches = new Set(ruleData.yangBranches);
const bazhuanDays = new Set(ruleData.bazhuanDays);
const branchOrder: string[] = [...DIZHI];
const branchClassRank: Record<string, number> = ruleData.branchClassRank;

export function isYangStem(stem: string) { return yangStems.has(stem); }
export function isBazhuanDay({ dayStem, dayBranch }: ResolveTransmissionContext) {
  return bazhuanDays.has(dayStem + dayBranch);
}
// Both direct and remote candidates use the same five-element control table.
const branchesAndStems = [...DIZHI, ...TIANGAN];
const controlledBy = new Map(branchesAndStems.map((symbol) => [
  symbol, new Set(branchesAndStems.filter((other) => isBranchKe(symbol, other))),
]));
function controls(source: string, target: string) {
  return controlledBy.get(source)?.has(target) ?? isBranchKe(source, target);
}

const housedStemElements = new Map<string, string[]>();
for (const [stem, branch] of Object.entries(DAY_STEM_RESIDENCE_MAP)) {
  const elements = housedStemElements.get(branch) ?? [];
  elements.push(getGanZhiWuxing(stem));
  housedStemElements.set(branch, elements);
}


export interface KeCandidate {
  lesson: LiurenLesson;
  type: '下贼上' | '上克下';
  index?: number;
}

export type TaggedTransmissionResult = InitialTransmissionResult & { subPattern?: '见机' | '察微' | '缀瑕' | '独足' };

export function isSameYinYangAsDayStem(branch: string, dayStem: string) {
  return yangBranches.has(branch) === yangStems.has(dayStem);
}

function uniqueCandidatesByUpper(candidates: KeCandidate[]) {
  const unique = new Map<string, KeCandidate>();
  for (const candidate of candidates) {
    const { upper } = candidate.lesson;
    if (!unique.has(upper)) unique.set(upper, candidate);
  }
  return [...unique.values()];
}

function getBranchAt(rawIndex: number) {
  return branchOrder[((rawIndex % branchOrder.length) + branchOrder.length) % branchOrder.length];
}

export function shiftBranch(branch: string, steps: number) {
  const index = getBranchIndex(branch);
  if (index < 0) {
    throw new Error(`无法移动非法地支 "${branch}"。`);
  }
  return getBranchAt(index + steps);
}

function walkBranches(start: string, end: string) {
  const startIndex = getBranchIndex(start);
  const endIndex = getBranchIndex(end);
  if (startIndex < 0 || endIndex < 0) {
    throw new Error(`涉害深度计算收到非法地支：${start} -> ${end}。`);
  }

  // 《大六壬大全·涉害课》：自所临地盘本位起（含起点与终点本家地支及其所寄天干），顺归上神本家止。
  const length = branchOrder.length;
  const distance = ((endIndex - startIndex + length) % length) + 1;
  return Array.from({ length: distance }, (_, index) => getBranchAt(startIndex + index));
}

type HarmAssessment = { walkedBranches: string[]; depth: number };
export type IndexedTransmissionContext = ResolveTransmissionContext & PlateIndex & {
  harmAssessments: Map<string, HarmAssessment>;
};

function getHarmAssessment(candidate: KeCandidate, context: IndexedTransmissionContext): HarmAssessment {
  const { upper } = candidate.lesson;
  const key = candidate.type + upper;
  const existing = context.harmAssessments.get(key);
  if (existing) return existing;

  const upperElement = getGanZhiWuxing(upper);
  const startUnder = context.underByUpper.get(upper)!;
  const walkedBranches = walkBranches(startUnder, upper);
  const lowerControls = candidate.type === '下贼上';
  let depth = 0;
  for (const branch of walkedBranches) {
    const branchElement = getGanZhiWuxing(branch);
    if (lowerControls ? isKe(branchElement, upperElement) : isKe(upperElement, branchElement)) depth++;
    for (const element of housedStemElements.get(branch) ?? []) {
      if (lowerControls ? isKe(element, upperElement) : isKe(upperElement, element)) depth++;
    }
  }
  const assessment = { walkedBranches, depth };
  context.harmAssessments.set(key, assessment);
  return assessment;
}

export function rankHarmCandidates(candidates: KeCandidate[], context: IndexedTransmissionContext) {
  if (!candidates.length) throw new Error('涉害法没有可供比较的候选课。');

  const ranked = candidates.map((candidate) => {
    const under = context.underByUpper.get(candidate.lesson.upper)!;
    return {
      candidate,
      assessment: getHarmAssessment(candidate, context),
      branchRank: branchClassRank[under],
    };
  });
  const classFirst = context.shehaiMode === 'meng-zhong-ji';
  const bestClass = (pool: typeof ranked) => Math.min(...pool.map((item) => item.branchRank));
  const bestDepth = (pool: typeof ranked) => Math.max(...pool.map((item) => item.assessment.depth));

  // 《六壬指南》见机察微先取孟仲季再比深度；《大六壬大全》涉害深浅法仅比涉害深度，不混入孟仲季。
  const firstClass = classFirst ? bestClass(ranked) : undefined;
  const firstDepth = classFirst ? undefined : bestDepth(ranked);
  const firstPool = ranked.filter((item) => classFirst
    ? item.branchRank === firstClass
    : item.assessment.depth === firstDepth);
  const classRank = firstClass ?? bestClass(firstPool);
  const depth = firstDepth ?? bestDepth(firstPool);
  const finalists = classFirst
    ? firstPool.filter((item) => item.branchRank === classRank && item.assessment.depth === depth)
    : firstPool;
  const yangDay = yangStems.has(context.dayStem);
  const lesson1 = context.upperByUnder.get(context.dayStemResidence);
  const lesson2 = lesson1 ? context.upperByUnder.get(lesson1) : undefined;
  const lesson3 = context.upperByUnder.get(context.dayBranch);
  const lesson4 = lesson3 ? context.upperByUnder.get(lesson3) : undefined;
  const preferredEntries = yangDay
    ? ([['一课干上神', lesson1], ['二课干阴上神', lesson2]] as const)
    : ([['三课支上神', lesson3], ['四课支阴上神', lesson4]] as const);
  const matchedPref = preferredEntries
    .map(([label, upper]) => ({
      label,
      upper,
      hit: upper ? finalists.find(({ candidate }) => candidate.lesson.upper === upper) : undefined,
    }))
    .find((entry) => entry.hit);
  const preference = matchedPref?.label ?? (yangDay ? '干上一二课' : '支上三四课');
  const preferredUpper = matchedPref?.upper;
  const preferred = matchedPref?.hit;
  return { ranked, firstPool, finalists, classFirst, classRank, depth, preference, preferredUpper, preferred };
}

function resolveMultipleCandidatePlan(
  plan: ReturnType<typeof buildCandidateSelectionPlan>,
  context: IndexedTransmissionContext,
  prefix: string,
  directionTag?: string,
): TaggedTransmissionResult {
  if (plan.method === 'biYong') {
    const name = `${prefix}比用`;
    return { initial: plan.biYongCandidates[0].lesson.upper, rule: `${name}法`, tag: directionTag ?? name };
  }

  const { preferred, finalists, firstPool, classFirst, classRank } = rankHarmCandidates(plan.sheHaiCandidates, context);
  const initial = (preferred ?? finalists[0]).candidate.lesson.upper;
  const name = `${prefix}涉害`;
  // 《大六壬探原》推演篇：孟仲季优先模式下唯一按孟仲定者为见机/察微；深度模式下复等按阳日一二课、阴日三四课取缀瑕。
  const categoryDecided = classFirst && firstPool.length === 1;
  const subPattern = directionTag ? undefined
    : finalists.length > 1 && preferred ? '缀瑕'
      : categoryDecided && classRank === 0 ? '见机'
        : categoryDecided && classRank === 1 ? '察微' : undefined;
  return { initial, rule: `${name}法`, tag: directionTag ?? name, ...(subPattern ? { subPattern } : {}) };
}

export function buildCandidateSelectionPlan(
  candidates: KeCandidate[],
  context: ResolveTransmissionContext,
) {
  const uniqueCandidates = uniqueCandidatesByUpper(candidates);
  const biYongCandidates = uniqueCandidates.filter((item) =>
    isSameYinYangAsDayStem(item.lesson.upper, context.dayStem),
  );
  return {
    uniqueCandidates,
    biYongCandidates,
    sheHaiCandidates: biYongCandidates.length > 1 ? biYongCandidates : uniqueCandidates,
    method: biYongCandidates.length === 1 ? ('biYong' as const) : ('sheHai' as const),
  };
}

export interface MatchedTransmission {
  result: TaggedTransmissionResult;
  selectionPlan: ReturnType<typeof buildCandidateSelectionPlan>;
}

function selectCandidates(
  candidates: KeCandidate[], context: IndexedTransmissionContext, single: { rule: string; tag: string },
  prefix = '', directionTag?: string,
): MatchedTransmission | null {
  if (!candidates.length) return null;
  const selectionPlan = buildCandidateSelectionPlan(candidates, context);
  const [first] = selectionPlan.uniqueCandidates;
  const result = selectionPlan.uniqueCandidates.length === 1
    ? { initial: first.lesson.upper, ...single }
    : resolveMultipleCandidatePlan(selectionPlan, context, prefix, directionTag);
  return { result, selectionPlan };
}

export function resolveKeCandidates(
  lowerKeUpper: KeCandidate[], upperKeLower: KeCandidate[], context: IndexedTransmissionContext, prefix = '',
) {
  const useLower = lowerKeUpper.length > 0;
  const name = prefix + (useLower ? ruleData.keNames.lower : ruleData.keNames.upper);
  return selectCandidates(useLower ? lowerKeUpper : upperKeLower, context, { rule: `${name}法`, tag: name }, prefix);
}

export function buildRemoteKeCandidates(lessons: LiurenLesson[], context: ResolveTransmissionContext) {
  const dayStem = context.dayStem;
  const upperKeDay: KeCandidate[] = [];
  const dayKeUpper: KeCandidate[] = [];
  // 遥克只查二、三、四课。
  for (let index = 1; index < lessons.length; index++) {
    const lesson = lessons[index];
    if (controls(lesson.upper, dayStem)) upperKeDay.push({ lesson, type: '上克下', index });
    if (controls(dayStem, lesson.upper)) dayKeUpper.push({ lesson, type: '下贼上', index });
  }
  return { upperKeDay, dayKeUpper };
}

export function resolveRemoteKe(
  { upperKeDay, dayKeUpper }: ReturnType<typeof buildRemoteKeCandidates>,
  context: IndexedTransmissionContext,
): MatchedTransmission | null {
  if (isBazhuanDay(context)) return null;
  const useUpper = upperKeDay.length > 0;
  const tag = useUpper ? ruleData.keNames.remoteUpper : ruleData.keNames.remoteLower;
  return selectCandidates(useUpper ? upperKeDay : dayKeUpper, context, { rule: '遥克法', tag }, '遥克', tag);
}

export function getDirectKeCandidates(lessons: LiurenLesson[]) {
  const lowerKeUpper: KeCandidate[] = [];
  const upperKeLower: KeCandidate[] = [];
  const firstPositions = new Map<LiurenLesson, number>();
  for (let position = 0; position < lessons.length; position++) {
    const lesson = lessons[position];
    if (!firstPositions.has(lesson)) firstPositions.set(lesson, position);
    const index = firstPositions.get(lesson);
    if (controls(lesson.lower, lesson.upper)) lowerKeUpper.push({ lesson, type: '下贼上', index });
    if (controls(lesson.upper, lesson.lower)) upperKeLower.push({ lesson, type: '上克下', index });
  }
  return { lowerKeUpper, upperKeLower };
}
