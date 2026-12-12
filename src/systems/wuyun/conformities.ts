import { fillTemplate } from '../shared/declarative';
import tables from './data/annual-model.json';
import { getSuihuiBranchElement } from './annual-data';
import type {
  AnnualConformities,
  AnnualConformityFact,
  AnnualConformityName,
  AnnualMovement,
  LiuqiProfile,
} from './types';

export const ANNUAL_CONFORMITY_SOURCE_RECONCILIATION = Object.freeze(
  tables.sourceReconciliation as AnnualConformities['sourceReconciliation'],
);

export function buildAnnualConformities(
  yearGanZhi: string,
  movement: AnnualMovement,
  sitian: LiuqiProfile,
  zaiquan: LiuqiProfile,
): AnnualConformities {
  const branch = yearGanZhi[1];
  const suihuiBranchElement = getSuihuiBranchElement(branch);
  const tianfu = movement.element === sitian.element;
  const suihui = suihuiBranchElement === movement.element;
  const zaiquanMatches = movement.element === zaiquan.element;
  const matches = {
    tianfu,
    suihui,
    taiyiTianfu: tianfu && suihui,
    tongTianfu: movement.yinYang === '阳' && zaiquanMatches,
    tongSuihui: movement.yinYang === '阴' && zaiquanMatches,
  };
  const facts: AnnualConformityFact[] = tables.conformities.map(({ key, name, rule, basis }) => {
    const matched = matches[key as keyof typeof matches];
    return {
      name: name as AnnualConformityName,
      matched,
      rule,
      basis: fillTemplate(basis, {
        name,
        branch,
        movement: movement.element,
        sitian: sitian.element,
        zaiquan: zaiquan.element,
        yinYang: movement.yinYang,
        sameQi: tianfu ? '两者同气' : '两者不同气',
        position: suihuiBranchElement ? `本位五行为${suihuiBranchElement}` : '不属于岁会所列本位',
        aligns: suihui ? '相合' : '不相合',
        tianfu: tianfu ? '成立' : '不成立',
        suihui: suihui ? '成立' : '不成立',
        applicable: matched ? '符合' : '不符合',
      }),
    };
  });
  return {
    names: facts.filter(({ matched }) => matched).map(({ name }) => name),
    ...matches,
    facts,
    sourceReconciliation: { ...ANNUAL_CONFORMITY_SOURCE_RECONCILIATION },
  };
}
