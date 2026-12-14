import data from './data/liuyao.json';
import { liuyaoAliases } from './data/matching.json';
import { createClassicMatcher } from './selectors';
import { godRelatives } from '../liuyao/god-roles';
import type { LiuyaoLineFact } from '../liuyao/evidence-types';
import { fillTemplate } from '../shared/declarative';
import { dedupeExcerpts, type ClassicExcerpt } from './types';
import { selectYilinClassic } from './yilin';
import { selectZhouyiWingClassics, type ZhouyiEdition } from '../zhouyi-text';

const classic = createClassicMatcher('liuyao');
const aliases: Record<string, string> = liuyaoAliases;
const categories = new Map(data.liuyaoCategories.map((entry) => {
  const roles = 'target' in entry && entry.target && { target: entry.target, ...godRelatives(entry.target) };
  return [entry.category, roles ? {
    ...entry, verse: fillTemplate(entry.verse, roles), explanation: fillTemplate(entry.explanation, roles),
  } : entry] as const;
}));

interface LiuyaoClassicsInput {
  movingCount?: number; hasFuShen?: boolean; category?: string; changeTypes?: readonly string[];
  selectedRelative?: string;
  isSixClash?: boolean; isSixHarmony?: boolean; fanFuYin?: string; originalHexagram?: string;
  changedHexagram?: string;
  lineFacts?: readonly Pick<LiuyaoLineFact, 'position' | 'voidAssessment' | 'monthBreakAssessment'>[];
  hasTabooClash?: boolean; tabooMitigation?: string;
  schools?: readonly string[]; zhouyiEdition?: ZhouyiEdition; yilinEntries?: readonly string[];
}

export function selectLiuyaoClassics({
  movingCount, hasFuShen, category, selectedRelative, changeTypes, isSixClash, isSixHarmony, fanFuYin,
  originalHexagram, changedHexagram, lineFacts = [],
  hasTabooClash, tabooMitigation, schools, zhouyiEdition, yilinEntries,
}: LiuyaoClassicsInput = {}): ClassicExcerpt[] {
  const results: ClassicExcerpt[] = [];
  const schoolLabel = schools?.length ? schools.join(' / ') : '京房纳甲 / 《增删卜易》《黄金策》通论';
  const key = category?.trim() ?? '';
  const matched = categories.get(aliases[key] ?? key);
  if (matched && (!selectedRelative || !('target' in matched) || !matched.target || matched.target === selectedRelative)) {
    results.push(classic('category', { matched, schoolLabel, condition: matched.title.replace('黄金策 · ', '') }));
  }

  const moves = changeTypes?.join(' ');
  if (moves !== undefined || (typeof movingCount === 'number' && movingCount > 0)) {
    for (const rule of data.liuyaoMovementChanges) {
      if (moves !== undefined && !moves.includes(rule.trigger.replace(/^动化/, ''))) continue;
      results.push(classic(moves === undefined ? 'movementCount' : 'movement', { rule, schoolLabel, movingCount }));
    }
  }
  // 同章同文在引用层会去重，须先汇入每一爻的独立结论，不能用首爻代表全卦或用神。
  const vacancies = lineFacts.flatMap(({ position, voidAssessment: item }) => item ? [{ position, item }] : []);
  const breaks = lineFacts.flatMap(({ position, monthBreakAssessment: item }) => item ? [{ position, item }] : []);
  if (vacancies.length) {
    const key = vacancies.every(({ item }) => item.status === '真空') ? 'trueVoid'
      : vacancies.every(({ item }) => item.status === '假空') ? 'falseVoid' : 'void';
    const detail = vacancies.map(({ position, item }) =>
      `第${position}爻本爻空亡（${item.status}，${item.reasons.join('、')}）`).join('；');
    results.push(classic(key, { schoolLabel, conditionDetail: `（当前核验：${detail}）` }, {
      counterCondition: vacancies.map(({ position, item }) => `第${position}爻：${item.condition}`).join('；'),
    }));
  }
  if (breaks.length) {
    results.push(classic(breaks.every(({ item }) => item.hasRescue) ? 'monthBreakRescued' : 'monthBreak', { schoolLabel }, {
      condition: `本卦命中月破（${breaks.map(({ position, item }) =>
        `第${position}爻${item.hasRescue ? '有救应' : '未见救应'}`).join('；')}）`,
      counterCondition: breaks.map(({ position, item }) => `第${position}爻：${item.condition}`).join('；'),
    }));
  }
  results.push(...classic.match([
    [hasTabooClash, 'tabooClash', { counterCondition: tabooMitigation ?? '须分别核验原神能否生用、忌神是否受制。' }],
    [isSixClash, 'sixClash', { rule: data.liuyaoStructureRules.六冲卦, label: '六冲' }],
    [isSixHarmony, 'sixHarmony', { rule: data.liuyaoStructureRules.六合卦, label: '六合' }],
    [fanFuYin?.includes('反吟'), 'fanYin', { rule: data.liuyaoStructureRules.反吟, label: '反吟' }],
    [fanFuYin?.includes('伏吟'), 'fuYin', { rule: data.liuyaoStructureRules.伏吟, label: '伏吟' }],
    [hasFuShen, 'hiddenSpirit'],
  ], { schoolLabel }));
  const yilin = selectYilinClassic({ baseHexagram: originalHexagram, targetHexagram: changedHexagram, entries: yilinEntries });
  if (yilin) results.push(yilin);
  return dedupeExcerpts(results.concat(selectZhouyiWingClassics({
    originalHexagram, changedHexagram, movingCount, edition: zhouyiEdition,
  })));
}
