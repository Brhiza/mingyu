import { fillTemplate } from '../shared/declarative';
/**
 * @file 五运六气平气条件与司天淫胜资料
 * @传统依据 《素问·至真要大论》司天所胜段与《古今医统大全》论纪运。
 */
import tables from './pathomechanism-data.json';

import type { AnnualConformities, AnnualMovement, LiuqiProfile, WuyunElement } from './index';
import { isKe, isSheng } from '../ganzhi-foundation';

export interface WuyunLiuqiPathomechanismResult {
  /** 年度资料不足以确认实际气候是否为平气。 */
  isPingQi: null;
  pingQiType: '具平气条件' | '不具平气条件';
  pingQiConditions: string[];
  movementRegime: string;
  pingQiBasis: string;
  affectedZangFu: string;
  climaticPathology: string;
  treatmentGuideline: string;
  classicalReference: {
    source: string;
    url: string;
    condition: string;
    conditionEstablished: null;
  };
  summary: string;
}

/** 《运气要诀》五运平气太过不及歌，依次为太过、不及、平气之纪。 */
const MOVEMENT_REGIMES: Record<WuyunElement, readonly string[]> = tables.MOVEMENT_REGIMES;

/** 《素问·至真要大论》司天所胜段摘录；所胜条件须另据气候与病候核定。 */
const SITIAN_PATHOLOGY: Record<
  string,
  { condition: string; zangfu: string; pathology: string; guideline: string }
> = tables.SITIAN_PATHOLOGY;
const yearSupport: Partial<Record<string, string>> = tables.yearSupport;

/**
 * 根据一致的年层资料整理平气条件与具名古籍摘录。
 */
export function evaluateWuyunLiuqiPathomechanism(params: {
  annualMovement: AnnualMovement;
  sitian: LiuqiProfile;
  zaiquan?: LiuqiProfile;
  yearGanZhi: string;
  annualConformities: AnnualConformities;
}): WuyunLiuqiPathomechanismResult {
  const { annualMovement, sitian, zaiquan, yearGanZhi, annualConformities } = params;

  // 《古今医统大全》卷五论纪运：年层条件与交气日时、气候应期分别核对。
  const pingQiConditions: string[] = [];
  if (annualMovement.strength === '太过' && isKe(sitian.element, annualMovement.element)) {
    pingQiConditions.push(`${sitian.name}司天制约${annualMovement.element}运太过`);
  }
  if (annualMovement.strength === '不及') {
    if (sitian.element === annualMovement.element) {
      pingQiConditions.push(`${sitian.name}司天与${annualMovement.element}运同气，资助岁运不及`);
    } else if (isSheng(sitian.element, annualMovement.element)) {
      pingQiConditions.push(`${sitian.name}司天生${annualMovement.element}运，资助岁运不及`);
    }
    if (annualConformities.suihui) pingQiConditions.push('岁运不及而逢岁会');
    if (annualConformities.tongSuihui) pingQiConditions.push('岁运不及而逢同岁会');
    const support = Object.hasOwn(yearSupport, yearGanZhi) && yearSupport[yearGanZhi];
    if (support) pingQiConditions.push(fillTemplate(support, { year: yearGanZhi }));
    if (zaiquan && isSheng(zaiquan.element, annualMovement.element)) {
      const sitianRestraint = isKe(sitian.element, annualMovement.element)
        ? `（上半年${sitian.name}司天克${annualMovement.element}，岁半后在泉资助参考）`
        : '（岁半后在泉资助参考）';
      pingQiConditions.push(
        `${yearGanZhi}${annualMovement.element}运不及，下半年${zaiquan.name}在泉生${annualMovement.element}${sitianRestraint}`,
      );
    }
  }
  const names = MOVEMENT_REGIMES[annualMovement.element];
  const movementRegime = `${names[annualMovement.strength === '太过' ? 0 : 1]}之纪`;
  const pingQiType = pingQiConditions.length ? '具平气条件' : '不具平气条件';
  const pingQiBasis = `${yearGanZhi}${annualMovement.element}运${annualMovement.strength}，按年干推得${movementRegime}为基准${pingQiConditions.length ? `；${pingQiConditions.join('；')}。平气成立时称${names[2]}之纪，仍须结合交气日时干德符及气候应期核定。` : `；年层无抑运或助运条件，不按${names[2]}（平气）论。`}`;

  const pathology = SITIAN_PATHOLOGY[sitian.name];

  const summary = pingQiConditions.length
    ? `岁运纪：${movementRegime}（按年干太过不及推得的基准）；平气参考条件：${pingQiConditions.join('；')}；平气核定：${pingQiType}，待结合交气日时与气候应期核定；平气成立时称${names[2]}之纪`
    : `岁运纪：${movementRegime}（按年干太过不及推得的基准）；平气核定：不具平气条件（年层无抑运/助运条件，不作${names[2]}之纪论）`;

  return {
    isPingQi: null,
    pingQiType,
    pingQiConditions,
    movementRegime,
    pingQiBasis,
    affectedZangFu: `${pathology.condition}时，原文称“${pathology.zangfu}”。`,
    climaticPathology: `${pathology.condition}的病候摘录：“${pathology.pathology}”。`,
    treatmentGuideline: `${pathology.condition}的传统治则摘录：“${pathology.guideline}”。`,
    classicalReference: {
      source: '《素问·至真要大论》司天所胜段',
      url: 'https://www.shidianguji.com/book/SBCK072/chapter/1j7xq448ka915_98',
      condition: pathology.condition,
      conditionEstablished: null,
    },
    summary,
  };
}
