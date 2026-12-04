import reference from './data/tradition-reference.json';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS } from '../calendar';

const dayStemTaboos = reference.dayStemTaboos;
const dayBranchTaboos = reference.dayBranchTaboos;
const directions = reference.directions;
const annualGods = reference.annualGods;
const zodiacs = reference.zodiacs;
const starNames = reference.starNames;
const starAnimals = reference.starAnimals;
export function almanacStarAnimal(name: string) {
  const animal = starAnimals[starNames.indexOf(name)];
  if (!animal) throw new Error('二十八宿资料缺少对应动物。');
  return animal;
}

/** 原有彭祖百忌和岁支起十二方位神，仅提供传统资料。 */
export function almanacTradition(yearBranch: string, dayGanZhi: string) {
  const year = EARTHLY_BRANCHES.indexOf(yearBranch), stem = HEAVENLY_STEMS.indexOf(dayGanZhi[0]), branch = EARTHLY_BRANCHES.indexOf(dayGanZhi[1]);
  if (year < 0 || stem < 0 || branch < 0) throw new Error('黄历传统资料需要有效年支与日干支。');
  return { zodiac: zodiacs[year], pengzu: { stem: dayStemTaboos[stem], branch: dayBranchTaboos[branch] },
    annualDirections: annualGods.map((name, offset) => { const index = (year + offset) % 12; return { name, branch: EARTHLY_BRANCHES[index], direction: directions[index] }; }),
    limitation: '仅列传统择日文字与年支方位；不作为现实结果的确定判断。' };
}
