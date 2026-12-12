import catalog from './data/evidence-lesson-transmission-catalog.json';
import descriptorData from './data/evidence-descriptors.json';
import type { LiurenData, LiurenLesson, LiurenTransmission } from './types';
import { isKe } from '../calendar';
import { getGanZhiWuxing, isBranchKe } from './plate';
import { RELATION_FACT_LIMITATION, LESSON_FACT_LIMITATION, TRANSMISSION_FACT_LIMITATION, TRANSITION_FACT_LIMITATION } from './evidence-types';
import type { LiurenRelationEvidenceFact, LiurenLessonEvidence, LiurenTransmissionEvidence, LiurenTransitionFact } from './evidence-types';

function transmissionSupport(item: LiurenTransmission) {
  return [
    item.seasonState === '旺' || item.seasonState === '相' ? `月令${item.seasonState}` : '',
    item.dayRelation === '比和' || item.dayRelation?.includes('生')
      ? `与日支${item.dayRelation}`
      : '',
    item.relation === '比和' || item.relation.includes('生') ? item.relation : '',
  ].filter(Boolean);
}

function transmissionConstraints(item: LiurenTransmission) {
  return [
    item.isVoid ? `${item.stage}${item.branch}空亡` : '',
    item.seasonState === '休' || item.seasonState === '囚' || item.seasonState === '死'
      ? `月令${item.seasonState}`
      : '',
    item.dayRelation?.includes('克') || item.dayRelation?.includes('冲')
      ? `与日支${item.dayRelation}`
      : '',
    item.relation.includes('克') || item.relation.includes('冲') ? item.relation : '',
  ].filter(Boolean);
}

function classifyRelationStatus(value: string): LiurenRelationEvidenceFact['status'] {
  if (/克|冲|刑|害|破|空亡|休|囚|死/.test(value)) return '限制';
  if (/生|比和|合|旺|相|不空/.test(value)) return '支持';
  return '中性';
}

function relationFact(
  ownerKey: string,
  scope: LiurenRelationEvidenceFact['scope'],
  suffix: string,
  basis: LiurenRelationEvidenceFact['basis'],
  value: string,
  promptText: string,
  sources: string[],
  status = classifyRelationStatus(value),
): LiurenRelationEvidenceFact {
  return {
    key: `${ownerKey}:${suffix}`,
    scope,
    ownerKey,
    basis,
    status,
    value,
    promptText,
    sources,
    limitation: RELATION_FACT_LIMITATION,
  };
}

const lessonPositions = catalog.lessonPositions as { position: 'upper' | 'lower'; label: string }[];

export function buildLessonEvidence(
  lesson: LiurenLesson,
  index: number,
  isInitialSource: boolean,
  xunKong: string[],
): LiurenLessonEvidence {
  const { name, upper, lower, relation, god } = lesson;
  const key = `liuren:lesson:${index + 1}:${name}`;
  const isDayControlsUpper = index === 0 && isBranchKe(lower, upper);
  const isFirstLessonYuanShou = index === 0 && isInitialSource && isBranchKe(upper, lower);
  const isExemptFirstKe = isDayControlsUpper || isFirstLessonYuanShou;
  const relationFacts = [relationFact(
    key, '四课', 'relation', '上下神关系', relation,
    `${name}${upper}临${lower}，上下神关系${relation}`,
    ['日干寄宫、日支与天地盘逐课推导', '五行生克与地支关系'],
    isExemptFirstKe ? '中性' : undefined,
  )];
  const constraints: string[] = [];
  let voidText = '';
  const lessonOrdinal = ['第一课', '第二课', '第三课', '第四课'][index] ?? name;
  for (const { position, label } of lessonPositions) {
    const branch = lesson[position];
    if (!xunKong.includes(branch)) continue;
    const value = `${label}${branch}空亡`;
    constraints.push(value);
    voidText += `（${label}空亡）`;
    const godNote = position === 'upper' ? `(乘${god})` : '';
    relationFacts.push(relationFact(
      key, '四课', `void:${position}`, '旬空', value,
      `${lessonOrdinal}${label}「${branch}」落日柱旬空${godNote}`, [`日柱旬空与四课${label}核验`], '限制',
    ));
  }
  if (relation.includes('克') && !isExemptFirstKe) constraints.push(`${relation}形成牵制`);
  return {
    ...lesson,
    key,
    index: index + 1,
    isInitialSource,
    constraints,
    relationFacts,
    promptText: `${name}${upper}临${lower}，乘${god}，关系${relation}${voidText}`,
    sources: [...descriptorData.sources.lessonEvidence],
    limitation: LESSON_FACT_LIMITATION,
  };
}

export function getInitialSourceLessonPositions(data: LiurenData): Set<number> {
  const adjudication = data.ordinaryTransmissionAdjudication;
  if (adjudication?.status === 'selected' && adjudication.selectedCandidateKey) {
    const selected = adjudication.candidates.find(
      (candidate) => candidate.key === adjudication.selectedCandidateKey,
    );
    return new Set(selected?.sourceLessons.map((lesson) => lesson.position) ?? []);
  }

  const rule = data.transmissionRule ?? '';
  if (rule === '伏吟法') {
    return new Set([['甲', '丙', '戊', '庚', '壬'].includes(data.ganzhi.day.charAt(0)) ? 1 : 3]);
  }
  if (rule.startsWith('伏吟') || rule.startsWith('返吟')) {
    const isLowerKeUpper = rule.includes('重审');
    const isUpperKeLower = rule.includes('元首');
    if (isLowerKeUpper || isUpperKeLower) {
      return new Set(
        data.fourLessons.flatMap((lesson, index) => {
          const matches = isLowerKeUpper
            ? isKe(getGanZhiWuxing(lesson.lower), getGanZhiWuxing(lesson.upper))
            : isKe(getGanZhiWuxing(lesson.upper), getGanZhiWuxing(lesson.lower));
          return lesson.upper === data.threeTransmissions[0].branch && matches ? [index + 1] : [];
        }),
      );
    }
    if (rule.startsWith('返吟') && rule !== '返吟法') {
      const lowerKe = data.fourLessons.flatMap((lesson, index) =>
        isKe(getGanZhiWuxing(lesson.lower), getGanZhiWuxing(lesson.upper)) ? [{ lesson, position: index + 1 }] : [],
      );
      const upperKe = data.fourLessons.flatMap((lesson, index) =>
        isKe(getGanZhiWuxing(lesson.upper), getGanZhiWuxing(lesson.lower)) ? [{ lesson, position: index + 1 }] : [],
      );
      const pool = lowerKe.length ? lowerKe : upperKe;
      return new Set(
        pool
          .filter(({ lesson }) => lesson.upper === data.threeTransmissions[0].branch)
          .map(({ position }) => position),
      );
    }
  }
  return new Set();
}

const stageLabels = catalog.stageLabels as LiurenTransmissionEvidence['label'][];
const transmissionRelationRules = descriptorData.transmissionRelationRules as ReadonlyArray<{ field: 'relation' | 'seasonState' | 'dayRelation'; key: string; basis: LiurenRelationEvidenceFact['basis']; prefix: string; source: string; fallback?: string }>;

export function buildTransmissionEvidence(
  item: LiurenTransmission,
  index: number,
  xunKong: string[],
): LiurenTransmissionEvidence {
  const normalized = { ...item, isVoid: xunKong.includes(item.branch) };
  const key = `liuren:transmission:${item.stage}:${item.branch}`;
  const formattedTransmission = `${normalized.stage}${normalized.branch}乘${normalized.god}（${normalized.wuxing || '五行未列'}、月令${normalized.seasonState || '未定'}${normalized.isVoid ? '、空亡' : ''}）`;
  const stageBranch = item.stage + item.branch;
  const relationFacts = transmissionRelationRules.map((rule) => {
    const value = rule.field === 'relation' ? item.relation : item[rule.field] ?? rule.fallback!;
    const relPrefix = index === 0 && rule.field === 'relation' ? '定传关系' : rule.prefix;
    return relationFact(
      key, '三传', rule.key, rule.basis, value, stageBranch + relPrefix + value, [rule.source],
    );
  });
  relationFacts.push(relationFact(
    key, '三传', 'void', '旬空', normalized.isVoid ? '空亡' : '不空',
    `${item.stage}「${item.branch}」${normalized.isVoid ? '落日柱旬空' : '不在日柱旬空内'}`,
    ['日柱旬空与三传地支逐项核验'],
  ));
  const prevRelText = index === 0 ? `定传：${item.relation}` : `与前位关系${item.relation}`;
  return {
    ...normalized,
    key,
    index: index + 1,
    label: stageLabels[index],
    support: transmissionSupport(normalized),
    constraints: transmissionConstraints(normalized),
    relationFacts,
    promptText: `${formattedTransmission}；${prevRelText}；与日支关系${item.dayRelation || '未列'}`,
    sources: [...descriptorData.sources.transmissionEvidence],
    limitation: TRANSMISSION_FACT_LIMITATION,
  };
}

export function buildTransitionFacts(transmissions: LiurenTransmissionEvidence[]): LiurenTransitionFact[] {
  return transmissions.slice(1).map((item, index) => {
    const previous = transmissions[index];
    return {
      key: `liuren:transition:${previous.stage}:${item.stage}`,
      fromTransmissionKey: previous.key,
      toTransmissionKey: item.key,
      fromStage: previous.stage,
      toStage: item.stage,
      fromBranch: previous.branch,
      toBranch: item.branch,
      relation: item.relation,
      status: classifyRelationStatus(item.relation),
      promptText: `${previous.stage}${previous.branch} → ${item.stage}${item.branch}：${item.relation}`,
      sources: [...descriptorData.sources.transitionFacts],
      limitation: TRANSITION_FACT_LIMITATION,
    };
  });
}
