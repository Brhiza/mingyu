import data from './data/liuyao.json';
import { liuyaoAliases } from './data/matching.json';
import { createClassicMatcher } from './selectors';
import { dedupeExcerpts, type ClassicExcerpt } from './types';
import { selectYilinClassic } from './yilin';
import { selectZhouyiWingClassics, type ZhouyiEdition } from '../zhouyi-text';

const classic = createClassicMatcher('liuyao');
const aliases: Record<string, string> = liuyaoAliases;
const categories = new Map(data.liuyaoCategories.map((entry) => [entry.category, entry]));

interface LiuyaoClassicsInput {
  movingCount?: number; hasFuShen?: boolean; category?: string; changeTypes?: readonly string[];
  isSixClash?: boolean; isSixHarmony?: boolean; fanFuYin?: string; originalHexagram?: string;
  changedHexagram?: string; hasVoid?: boolean; voidStatus?: string; hasMonthBreak?: boolean;
  monthBreakRescued?: boolean; hasTabooClash?: boolean; tabooMitigation?: string;
  schools?: readonly string[]; zhouyiEdition?: ZhouyiEdition; yilinEntries?: readonly string[];
}

export function selectLiuyaoClassics({
  movingCount, hasFuShen, category, changeTypes, isSixClash, isSixHarmony, fanFuYin,
  originalHexagram, changedHexagram, hasVoid, voidStatus, hasMonthBreak, monthBreakRescued,
  hasTabooClash, tabooMitigation, schools, zhouyiEdition, yilinEntries,
}: LiuyaoClassicsInput = {}): ClassicExcerpt[] {
  const results: ClassicExcerpt[] = [];
  const schoolLabel = schools?.length ? schools.join(' / ') : '京房纳甲 / 《增删卜易》《黄金策》通论';
  const key = category?.trim() ?? '';
  const matched = categories.get(aliases[key] ?? key);
  if (matched) results.push(classic('category', { matched, schoolLabel, condition: matched.title.replace('黄金策 · ', '') }));

  const moves = changeTypes?.join(' ');
  if (moves !== undefined || (typeof movingCount === 'number' && movingCount > 0)) {
    for (const rule of data.liuyaoMovementChanges) {
      if (moves !== undefined && !moves.includes(rule.trigger.replace(/^动化/, ''))) continue;
      results.push(classic(moves === undefined ? 'movementCount' : 'movement', { rule, schoolLabel, movingCount }));
    }
  }
  const voidKey = voidStatus?.includes('真空') ? 'trueVoid' : voidStatus?.includes('假空') ? 'falseVoid' : 'void';
  results.push(...classic.match([
    [hasVoid, voidKey, { conditionDetail: voidStatus ? `（当前核验：${voidStatus}）` : '' }],
    [hasMonthBreak, monthBreakRescued ? 'monthBreakRescued' : 'monthBreak'],
    [hasTabooClash, tabooMitigation ? 'mitigatedClash' : 'tabooClash', { counterCondition: tabooMitigation }],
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
