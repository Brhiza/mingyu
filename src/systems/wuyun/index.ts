import { fillTemplate, mod } from '../shared/declarative';
// Annual model migrated from the repository's Wuyun implementation.
// The V2 entry point owns input validation, prompting and saved-result verification.
import tables from './data/annual-model.json';

import { inputError } from '../../core/domain-error-base';
import { getSolarTermBoundary, getSolarTermIndex } from '../calendar';
import { addCivilDays, formatCivilDateTime, getCivilDateTimeAtFixedOffset, type CivilDateParts } from '../shared/civil-time';
import { getStemMovement, getQiProfile, getBranchSitianZaiquan, getSuihuiBranchElement } from './annual-data';
import { assertSixtyCycle, getYearSixtyCycle, isKe, isSheng } from '../ganzhi-foundation';
import { evaluateWuyunLiuqiPathomechanism } from './pathomechanism';
import { buildWuyunNarrative, formatWuyunLiuqiFacts } from './prompt';
import type {
  AnnualConformities,
  AnnualConformityFact,
  AnnualConformityName,
  AnnualMovement,
  AnnualQiMovementRelation,
  AnnualQiMovementRelationKind,
  HostGuestRelationKind,
  LiuqiName,
  LiuqiProfile,
  LiuqiStep,
  WuyunElement,
  WuyunLiuqiCalculation,
  WuyunLiuqiInput,
  WuyunMovementProfile,
  WuyunMovementStep,
  WuyunStrength,
  WuyunTone,
  WuyunToneStrength,
} from './types';

export type * from './types';
export { formatWuyunLiuqiFacts };

const CANONICAL_HOST_MOVEMENT_ORDER = tables.CANONICAL_HOST_MOVEMENT_ORDER as readonly WuyunElement[];
const MOVEMENT_TONE = tables.MOVEMENT_TONE as Record<WuyunElement, WuyunTone>;
const MOVEMENT_CLIMATE_QI = tables.MOVEMENT_CLIMATE_QI as Record<WuyunElement, WuyunMovementProfile['climateQi']>;
const MOVEMENT_STEP_LABELS = tables.MOVEMENT_STEP_LABELS as WuyunMovementStep['label'][];

// 《运气要诀》的五运交司序日以日期计，六气节令另按交节时刻计。
const MOVEMENT_BOUNDARIES = tables.CANONICAL_MOVEMENT_STEP_BOUNDARIES as Array<
  Omit<WuyunMovementStep['startBoundary'], 'precision'> & { periodRule: string }
>;
// 主气的少阳、太阴次序与客气轮转不同。
const HOST_QI_ORDER = tables.CANONICAL_HOST_QI_ORDER as readonly LiuqiName[];
const GUEST_QI_ORDER = tables.CANONICAL_GUEST_QI_ORDER as readonly LiuqiName[];
const QI_STEP_LABELS = tables.QI_STEP_LABELS as LiuqiStep['label'][];

function padDatePart(value: number) {
  return String(value).padStart(2, '0');
}

function solarTermBoundary(year: number, name: string) {
  const index = getSolarTermIndex(name);
  if (index < 0) throw new Error(`五运六气缺少节气序号：${name}`);
  const { utcTimestamp: timestamp } = getSolarTermBoundary(year, index);
  const wall = getCivilDateTimeAtFixedOffset(new Date(timestamp));
  const { year: civilYear, month, day } = wall;
  return { date: { year: civilYear, month, day }, timestamp, beijing: formatCivilDateTime(wall).replace('T', ' ') };
}

function solarTermCivilDate(year: number, name: string) {
  return solarTermBoundary(year, name).date;
}

function formatCivilDate(date: CivilDateParts) {
  return `${date.year}-${padDatePart(date.month)}-${padDatePart(date.day)}`;
}

export const ANNUAL_CONFORMITY_SOURCE_RECONCILIATION = Object.freeze(tables.sourceReconciliation as AnnualConformities['sourceReconciliation']);

function normalizeYear(year: number): number {
  if (!Number.isSafeInteger(year) || year < 1 || year > 9999) {
    throw inputError('公历年必须是 1-9999 之间的整数。', 'year');
  }
  return year;
}

/** 公历年中对应的年柱；1984 年为甲子年。 */
export function getWuyunLiuqiYearGanZhi(year: number): string {
  return getYearSixtyCycle(normalizeYear(year));
}

function resolveYearInput(input: WuyunLiuqiInput): WuyunLiuqiCalculation['input'] {
  const { year: inputYear, yearGanZhi: inputYearGanZhi } = input;
  const hasYear = inputYear !== undefined;
  const hasGanZhi = inputYearGanZhi !== undefined;
  if (!hasYear && !hasGanZhi) {
    throw inputError('必须提供 year 或 yearGanZhi。', 'wuyun');
  }

  const year = hasYear ? normalizeYear(inputYear as number) : undefined;
  if (inputYearGanZhi !== undefined) {
    const yearGanZhi = inputYearGanZhi.trim();
    assertSixtyCycle(yearGanZhi, '年干支');
    if (year !== undefined) {
      const derived = getWuyunLiuqiYearGanZhi(year);
      if (derived !== yearGanZhi) {
        throw inputError(`year 与 yearGanZhi 不一致：${year} 年年中为 ${derived}。`, 'yearGanZhi');
      }
    }
    return { year, yearGanZhi, yearGanZhiSource: '明确年干支' };
  }

  const yearGanZhi = getWuyunLiuqiYearGanZhi(year as number);
  return { year, yearGanZhi, yearGanZhiSource: '公历年年中换算' };
}

function hostGuestKind(host: WuyunElement, guest: WuyunElement): HostGuestRelationKind | undefined {
  if (host === guest) return '同气';
  if (isSheng(guest, host)) return '客生主';
  if (isSheng(host, guest)) return '主生客';
  if (isKe(guest, host)) return '客克主';
  if (isKe(host, guest)) return '主克客';
}

function buildAnnualRelation(movementElement: WuyunElement, sitianElement: WuyunElement): AnnualQiMovementRelation {
  const relation = hostGuestKind(movementElement, sitianElement);
  if (!relation) throw new Error(`无法判定中运${movementElement}与司天${sitianElement}的生克关系。`);
  const { kind, basis } = tables.annualRelation[relation];
  return {
    kind: kind as AnnualQiMovementRelationKind, movementElement, sitianElement,
    basis: fillTemplate(basis, { host: movementElement, guest: sitianElement }),
  };
}

function buildHostGuestRelation(host: WuyunElement, guest: WuyunElement, layer: '气' | '运') {
  const kind = hostGuestKind(host, guest);
  if (!kind) throw new Error(`无法判定主${layer}${host}与客${layer}${guest}的生克关系。`);
  return { kind, basis: fillTemplate(tables.hostGuestBasis[kind], { layer, host, guest }) };
}

function buildQiRelation(host: LiuqiProfile, guest: LiuqiProfile): LiuqiStep['hostGuestRelation'] {
  if ((host.qi === '相火' && guest.qi === '君火') || (host.qi === '君火' && guest.qi === '相火')) {
    return { ...tables.fireOrder[guest.qi] } as LiuqiStep['hostGuestRelation'];
  }
  return buildHostGuestRelation(host.element, guest.element, '气');
}

function toToneStrength(strength: WuyunStrength): WuyunToneStrength {
  return strength === '太过' ? '太' : '少';
}

function movementProfile(
  element: WuyunElement,
  toneStrength: WuyunToneStrength,
): WuyunMovementProfile {
  const tone = MOVEMENT_TONE[element];
  return {
    element,
    tone,
    toneStrength,
    toneName: `${toneStrength}${tone}`,
    strength: toneStrength === '太' ? '太过' : '不及',
    climateQi: MOVEMENT_CLIMATE_QI[element],
  };
}

/**
 * 主运木火土金水年年不变；各音太少由本年中运所在五音向前后相生推定。
 * 客运以中运为初运，按五行相生轮转，并沿五音太少相生次序逐步交替。
 */
function buildMovementSteps(annualMovement: AnnualMovement, year?: number): WuyunMovementStep[] {
  const annualIndex = CANONICAL_HOST_MOVEMENT_ORDER.indexOf(annualMovement.element);
  if (annualIndex < 0) throw new Error(`中运五行数据缺失：${annualMovement.element}`);

  const annualToneStrength = annualMovement.toneStrength;
  const oppositeToneStrength: WuyunToneStrength = annualToneStrength === '太' ? '少' : '太';
  const hostMovements = CANONICAL_HOST_MOVEMENT_ORDER.map((element, index) =>
    movementProfile(
      element,
      mod(index - annualIndex, 2) === 0 ? annualToneStrength : oppositeToneStrength,
    ),
  );
  const steps: WuyunMovementStep[] = MOVEMENT_STEP_LABELS.map((label, index) => {
    const boundary = MOVEMENT_BOUNDARIES[index];
    const guestIndexInHost = mod(annualIndex + index, 5);
    const guestElement = CANONICAL_HOST_MOVEMENT_ORDER[guestIndexInHost];
    const hostMovement = hostMovements[index];
    const guestHostMatch = hostMovements[guestIndexInHost];
    if (!boundary || !hostMovement || !guestElement || !guestHostMatch) {
      throw new Error(`五步主客运数据缺失：第${index + 1}步`);
    }
    const guestToneStrength = guestHostMatch.toneStrength;
    const guestMovement = movementProfile(guestElement, guestToneStrength);
    return {
      order: index + 1,
      label,
      startBoundary: {
        solarTerm: boundary.solarTerm,
        offsetDays: boundary.offsetDays,
        description: boundary.description,
        precision: '传统日期序号' as const,
      },
      periodRule: boundary.periodRule,
      hostMovement,
      guestMovement,
      hostGuestRelation: buildHostGuestRelation(hostMovement.element, guestMovement.element, '运'),
      guestRole: index === 0 ? ('中运起点' as const) : undefined,
    } satisfies WuyunMovementStep;
  });

  if (year !== undefined) {
    const starts = steps.map((step) =>
      addCivilDays(
        solarTermCivilDate(year, step.startBoundary.solarTerm),
        step.startBoundary.offsetDays,
      ),
    );
    const nextYearStart = addCivilDays(solarTermCivilDate(year + 1, '大寒'), 0);
    for (let index = 0; index < steps.length; index += 1) {
      const start = starts[index];
      const end = addCivilDays(index + 1 < starts.length ? starts[index + 1] : nextYearStart, -1);
      steps[index].gregorianStart = formatCivilDate(start);
      steps[index].gregorianEnd = formatCivilDate(end);
    }
  }

  const firstGuest = steps[0]?.guestMovement;
  if (
    firstGuest?.element !== annualMovement.element ||
    firstGuest.toneStrength !== annualMovement.toneStrength
  ) {
    throw new Error(`客运初运与中运不一致：${annualMovement.toneName}`);
  }
  return steps;
}

function buildAnnualConformities(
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
    tianfu, suihui, taiyiTianfu: tianfu && suihui,
    tongTianfu: movement.yinYang === '阳' && zaiquanMatches,
    tongSuihui: movement.yinYang === '阴' && zaiquanMatches,
  };
  const facts: AnnualConformityFact[] = tables.conformities.map(({ key, name, rule, basis }) => {
    const matched = matches[key as keyof typeof matches];
    return {
      name: name as AnnualConformityName, matched, rule,
      basis: fillTemplate(basis, {
        name, branch, movement: movement.element, sitian: sitian.element,
        zaiquan: zaiquan.element, yinYang: movement.yinYang,
        sameQi: tianfu ? '两者同气' : '两者不同气',
        position: suihuiBranchElement ? '本位五行为' + suihuiBranchElement : '不属于岁会所列本位',
        aligns: suihui ? '相合' : '不相合', tianfu: tianfu ? '成立' : '不成立', suihui: suihui ? '成立' : '不成立',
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

function buildQiSteps(sitianName: LiuqiName, year?: number): LiuqiStep[] {
  const sitianIndex = GUEST_QI_ORDER.indexOf(sitianName);
  if (sitianIndex < 0) throw new Error(`司天气序数据缺失：${sitianName}`);

  const steps: LiuqiStep[] = QI_STEP_LABELS.map((label, index) => {
    const guestName = GUEST_QI_ORDER[mod(sitianIndex + index - 2, 6)];
    const hostQi = getQiProfile(HOST_QI_ORDER[index]);
    const guestQi = getQiProfile(guestName);
    return {
      order: index + 1,
      label,
      solarTerms: [...tables.CANONICAL_QI_STEP_SOLAR_TERMS[index]],
      hostQi,
      guestQi,
      hostGuestRelation: buildQiRelation(hostQi, guestQi),
      guestRole: index === 2 ? ('司天' as const) : index === 5 ? ('在泉' as const) : undefined,
    } satisfies LiuqiStep;
  });
  if (year !== undefined) {
    // 1899 仅补录终之气，覆盖支持范围首年大寒前的日期。
    const datedSteps = year === 1899 ? steps.slice(-1) : steps;
    const starts = datedSteps.map((step) => solarTermBoundary(year, step.solarTerms[0]));
    const nextYearStart = solarTermBoundary(year + 1, '大寒');
    for (const [index, step] of datedSteps.entries()) {
      const start = starts[index];
      const next = index + 1 < starts.length ? starts[index + 1] : nextYearStart;
      step.gregorianStart = formatCivilDate(start.date);
      step.gregorianEnd = formatCivilDate(getCivilDateTimeAtFixedOffset(new Date(next.timestamp - 1)));
      step.gregorianDateRole = 'display-only';
      step.boundaryTime = {
        startTimestamp: start.timestamp,
        endTimestampExclusive: next.timestamp,
        startBeijing: start.beijing,
        endBeijingExclusive: next.beijing,
      };
    }
  }
  return steps;
}

/** 通过交节瞬时确定六气归属，起点包含、终点排除。 */
export function findLiuqiStepAt(steps: readonly LiuqiStep[], timestamp: number) {
  return steps.find(({ boundaryTime }) => boundaryTime
    && timestamp >= boundaryTime.startTimestamp && timestamp < boundaryTime.endTimestampExclusive);
}

function buildAnnualMovement(yearGanZhi: string): AnnualMovement {
  const stem = yearGanZhi[0];
  const { element, strength, yinYang } = getStemMovement(stem);
  const tone = MOVEMENT_TONE[element], toneStrength = toToneStrength(strength);
  const toneName = `${toneStrength}${tone}`;
  return {
    stem, element, name: `${element}运`, tone, toneStrength, toneName, yinYang, strength,
    basis: `${stem}干化${element}运；${yinYang}干为${strength}，五音为${toneName}。`,
  };
}

function buildAnnualClassification(
  yearGanZhi: string,
): WuyunLiuqiCalculation['annualClassification'] {
  return {
    sitianTransformation: '寅午未酉戌亥'.includes(yearGanZhi[1]) ? '正化' : '对化',
    governance: yearGanZhi[0] === '甲' || yearGanZhi[0] === '己' ? '南政' : '北政',
    basis: [...tables.annualClassificationBasis],
  };
}

export function calculateWuyunLiuqi(input: WuyunLiuqiInput): WuyunLiuqiCalculation {
  if (!input || typeof input !== 'object') throw inputError('五运六气输入不能为空。', 'wuyun');
  const resolved = resolveYearInput(input);
  const stem = resolved.yearGanZhi[0];
  const branch = resolved.yearGanZhi[1];
  const pair = getBranchSitianZaiquan(branch);
  const annualMovement = buildAnnualMovement(resolved.yearGanZhi);
  const sitian = getQiProfile(pair[0]);
  const zaiquan = getQiProfile(pair[1]);
  // 全年末步延续至下一年大寒，公历日期因此最多支持到 2199 年。
  const calendarYear =
    resolved.year !== undefined && resolved.year >= 1900 && resolved.year <= 2199
      ? resolved.year
      : undefined;
  const movementSteps = buildMovementSteps(annualMovement, calendarYear);
  const qiSteps = buildQiSteps(pair[0], resolved.year === 1899 ? resolved.year : calendarYear);
  if (qiSteps[2].guestQi.name !== sitian.name || qiSteps[5].guestQi.name !== zaiquan.name) {
    throw new Error(`客气轮转与司天在泉不一致：${resolved.yearGanZhi}`);
  }
  const annualRelation = buildAnnualRelation(annualMovement.element, sitian.element);
  const annualClassification = buildAnnualClassification(resolved.yearGanZhi);
  const annualConformities = buildAnnualConformities(
    resolved.yearGanZhi,
    annualMovement,
    sitian,
    zaiquan,
  );

  const pathomechanism = evaluateWuyunLiuqiPathomechanism({
    annualMovement,
    sitian,
    zaiquan,
    yearGanZhi: resolved.yearGanZhi,
    annualConformities,
  });

  // 十干太少直替：客运从中运起，沿相生次序逐步交替太、少。
  const guestMovementDivergentSteps = movementSteps.filter(({ order, guestMovement }) =>
    (guestMovement.toneStrength === annualMovement.toneStrength) !== (order % 2 === 1),
  ).map(({ order }) => order);

  const calculation: WuyunLiuqiCalculation = {
    input: resolved,
    calendarDateStatus: calendarYear === undefined ? '节令边界' : '公历日期已换算',
    annualMovement,
    sitian,
    zaiquan,
    annualRelation,
    annualClassification,
    annualConformities,
    movementSteps,
    guestMovementDivergentSteps,
    qiSteps,
    pathomechanism,
    ...buildWuyunNarrative({
      yearGanZhi: resolved.yearGanZhi,
      stem,
      branch,
      annualMovement,
      sitian,
      zaiquan,
      annualRelation,
      annualConformities,
      guestMovementDivergentSteps,
      sourceReconciliationHandling: ANNUAL_CONFORMITY_SOURCE_RECONCILIATION.handling,
    }),
  };

  return calculation;
}

