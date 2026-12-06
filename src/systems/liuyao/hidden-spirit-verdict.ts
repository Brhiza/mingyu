import { getBranchWuxing, getSeasonState, isChong, isKe, isSheng } from '../calendar';
import { isLiuhai } from '../ganzhi-foundation';
import { getShiErGong } from './life-stage';
import { indexLiuyaoLines } from './line-index';
import type { LiuyaoData } from './types';

/** 《增删卜易·飞伏神章》六项得用、五项不出合参。 */
export function adjudicateHiddenSpirits(data: LiuyaoData) {
  const hiddenSpirits = data.hiddenSpirits;
  if (!hiddenSpirits?.length) return [];
  const month = data.ganzhi.month[1], day = data.ganzhi.day[1];
  const clocks = [
    { name: '月建', branch: month, element: getBranchWuxing(month) },
    { name: '日辰', branch: day, element: getBranchWuxing(day) },
  ];
  const active = data.yaosDetail.filter((line) => (line.isChanging || line.isHiddenMove) &&
    !line.isVoid && !line.isMonthBreak && !line.isDayBreak &&
    !line.changeRelations?.includes('回头克') && line.changeDirection !== '化退神');
  const { byPosition } = indexLiuyaoLines(data.yaosDetail);
  return hiddenSpirits.map((hidden) => {
    const { position, najiaDizhi: branch, wuxing: element, underYao: flying } = hidden;
    const fly = byPosition.get(position);
    const season = getSeasonState(element, month);
    const traps: string[] = [], conditions: string[] = [], counters: string[] = [], pending: string[] = [];
    if (season === '旺' || season === '相') conditions.push(`伏神月令${season}`);
    else counters.push(`伏神月令${season}`);
    const flySuppression = clocks.filter((item) => isChong(item.branch, flying.najiaDizhi) || isKe(item.element, flying.wuxing))
      .map((item) => `${item.name}${item.branch}冲克飞神`);
    for (const item of clocks) {
      const label = `${item.name}${item.branch}`;
      if (item.element === element || isSheng(item.element, element)) conditions.push(`${label}生扶伏神`);
      if (isChong(item.branch, branch) || isKe(item.element, element)) traps.push(`${label}冲克伏神`);
      if (isLiuhai(item.branch, branch)) counters.push(`${label}与伏神相害`);
      const stage = getShiErGong(element, item.branch);
      if (stage === '墓' || stage === '绝') traps.push(`伏神于${label}临${stage}`);
      if (stage === '长生') conditions.push(`伏神于${label}得长生`);
    }
    const flyStage = getShiErGong(element, flying.najiaDizhi);
    if (flyStage === '墓' || flyStage === '绝') traps.push(`伏神于飞神${flying.najiaDizhi}临${flyStage}`);
    if (flyStage === '长生') conditions.push('伏神于飞神得长生');
    for (const line of active) {
      if (line.position === position) continue;
      if (isSheng(line.wuxing, element)) conditions.push(`第${line.position}爻发动生伏`);
      if (isKe(line.wuxing, element) || isChong(line.najiaDizhi, branch)) counters.push(`第${line.position}爻发动冲克伏神`);
      if (isKe(line.wuxing, flying.wuxing) || isChong(line.najiaDizhi, flying.najiaDizhi)) flySuppression.push(`第${line.position}爻发动冲克飞神`);
    }
    if (fly?.isVoid) flySuppression.push('飞神旬空');
    if (fly?.isMonthBreak) flySuppression.push('飞神月破');
    if (fly?.seasonState && ['休', '囚', '死'].includes(fly.seasonState)) flySuppression.push(`飞神月令${fly.seasonState}`);
    if (fly?.isRiMu || fly?.isDongMu || fly?.isHuaMu || fly?.isRuMu) flySuppression.push('飞神入墓');
    if (fly?.dayLifeStage === '绝' || fly?.changedLifeStage === '绝') flySuppression.push('飞神临绝');
    // 飞神受制时分别记录生源削弱与覆盖力减弱。
    if (isSheng(flying.wuxing, element)) {
      if (!flySuppression.length) conditions.push('飞神生伏');
      else counters.push(`飞神生伏受限（${flySuppression.join('、')}）`);
    }
    conditions.push(...flySuppression);
    if (isKe(flying.wuxing, element) || isLiuhai(flying.najiaDizhi, branch)) {
      if (flySuppression.length) counters.push('飞神克害伏神，现有制飞条件');
      else if (fly?.seasonState === '旺' || fly?.seasonState === '相') traps.push('旺相飞神克害伏神');
      else counters.push('飞神克害伏神');
      if (!flySuppression.length) pending.push('待飞神受冲克或失势');
    } else if (isSheng(element, flying.wuxing)) {
      counters.push('伏神生飞而泄气');
    }
    if (hidden.isVoid) {
      counters.push('伏神旬空');
      pending.push('待伏神出空、填实或冲实');
    }
    const monthBreak = isChong(month, branch);
    if (monthBreak) {
      counters.push('伏神月破');
      pending.push('待伏神出月或逢合填实');
    }
    counters.push(...traps);
    const hasVitality = conditions.some((condition) => !flySuppression.includes(condition));
    const canEmerge = hasVitality || (flySuppression.length > 0 && traps.length === 0);
    if (!canEmerge) pending.push('待伏神得日月或有效动爻生扶');
    if (traps.length) pending.push('待解除伏神所受冲克、墓绝或飞神压制');
    const verdict = !canEmerge ? '难出或无用' : pending.length ? '待时出用' : '有用';
    return { position, sixRelative: hidden.sixRelative, branch, verdict, conditions, counters, pending };
  });
}
