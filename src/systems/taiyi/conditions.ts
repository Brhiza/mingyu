import tables from './data/conditions-data.json';
/**
 * 太乙三门、五将与阴阳和条件。
 *
 * 这些条件只描述盘面中可以由现有宫位、算数和积数直接复算的关系，
 * 不把条件命中数转换成分数、概率或现实成败。
 */

import { getNayin, getNayinWuxing, isKe, isSheng } from '../ganzhi-foundation';
import type { TaiyiResult } from './types';

import { buildGateCondition, taiyiGatePalaceIndices, type TaiyiThreeGateCondition } from './gate-conditions';

export { TAIYI_GATE_ORDER, TAIYI_GATE_PALACE_ORDER, type TaiyiGateName, type TaiyiGateRoleFact, type TaiyiThreeGateCondition } from './gate-conditions';

/** 太乙本宫的阴阳：八三四九为阳，二七六一为阴。 */
const TAIYI_YANG_PALACES = new Set(tables.TAIYI_YANG_PALACES);

/** 十六神中八个正宫位为阳，其余八个间辰为阴。 */
const TAIYI_YANG_POINTS = new Set(tables.TAIYI_YANG_POINTS);

export type TaiyiPalaceRelation = '同宫' | '击' | '迫' | '格' | '对';
export type TaiyiPolarity = '阳' | '阴';
export type TaiyiWuxing = '木' | '火' | '土' | '金' | '水';

/** 十六神所在神名的五行，取《古今图书集成·太乙淘金歌·定胜负》所列二目五行。 */
const CANONICAL_TAIYI_POINT_WUXING: Readonly<Partial<Record<string, TaiyiWuxing>>> = tables.CANONICAL_TAIYI_POINT_WUXING as Record<string, TaiyiWuxing>;

export type TaiyiHostGuestElementRelation =
  '客关主' | '主关客' | '同类' | '未形成五行相制' | '未判定';

export interface TaiyiFiveGeneralsRelation {
  relation: TaiyiPalaceRelation;
  left: string;
  leftPalace: number;
  right: string;
  rightPalace: number;
  kind: '始击掩/击' | '文昌囚/迫' | '主客同宫关' | '客目/客将格' | '文昌对' | '四将囚' | '四将迫' | '主将格';
}

/** 卷四“推主客相关法”的二目五行与日计纳音事实；不冒充卷三同宫关。 */
export interface TaiyiHostGuestElementFact {
  hostPosition: string;
  hostElement?: TaiyiWuxing;
  guestPosition: string;
  guestElement?: TaiyiWuxing;
  dayNayin?: string;
  dayNayinElement?: TaiyiWuxing;
  dayNayinSummary?: string;
  relation: TaiyiHostGuestElementRelation;
  /** 卷四称“皆用日计纳音以决之”；日计可结合日柱纳音与二目五行完成判层，非日计保留未判定。 */
  complete: boolean;
  usedForFiveGeneralsLaunch: false;
  basis: string;
}

export interface TaiyiFiveGeneralsCondition {
  shiJiNoCoverOrHit: boolean;
  shiJiRelationToTaiyi?: TaiyiPalaceRelation;
  wenChangNoImprisonOrPressure: boolean;
  wenChangRelationToTaiyi?: TaiyiPalaceRelation;
  /** 卷三“推关法”同宫关；中宫同宫也计入，只有邻/对关系跳过中宫。 */
  hostGuestNoSamePalaceRelation: boolean;
  /** 卷三格、对另列：客目/客将对太乙为格，文昌对太乙为对。 */
  noGuestOppositionOrWenChangOpposition: boolean;
  /** 主客四将均未入中五宫（「杜塞」则无门可出，阻断五将发）。 */
  noCenterBlockage: boolean;
  blockedInCenterPalace?: Array<{ role: string; palace: number }>;
  /** 定算将（定大将/定参将）复审提示，不影响五将发否与主客比较。 */
  setGeneralReview?: Array<{ role: '定大将' | '定参将'; palace: number; issue: '同宫' | '迫' | '格' | '杜塞' }>;
  hostGuestElementRelation: TaiyiHostGuestElementFact;
  relations: TaiyiFiveGeneralsRelation[];
  launched: boolean;
  launchRule: string;
  basis: string;
}

export interface TaiyiYinYangPairFact {
  role: '太乙-主算' | '太乙-客算' | '文昌-主算' | '始击-客算';
  position?: string;
  palace: number;
  polarity: TaiyiPolarity;
  count: number;
  countPolarity: TaiyiPolarity;
  matched: boolean;
  basis: string;
}

export interface TaiyiYinYangCondition {
  matched: boolean;
  pairFacts: TaiyiYinYangPairFact[];
  basis: string;
}

export interface TaiyiRuleConditions {
  threeGates: TaiyiThreeGateCondition;
  fiveGenerals: TaiyiFiveGeneralsCondition;
  yinYangHarmony: TaiyiYinYangCondition;
}

export interface TaiyiConditionInput extends Partial<Pick<TaiyiResult, 'scope' | 'ganZhi' | 'setGeneral' | 'setAssistant'>>, Pick<TaiyiResult,
  | 'accumulatedValue' | 'taiyiPosition' | 'taiyiPalace' | 'wenChangPosition' | 'wenChangPalace'
  | 'shiJiPosition' | 'shiJiPalace' | 'lordCount' | 'guestCount' | 'lordGeneral' | 'lordAssistant'
  | 'guestGeneral' | 'guestAssistant'
> {}

const palaceDistanceRelations: Partial<Record<number, TaiyiPalaceRelation>> = tables.palaceDistanceRelations as Partial<Record<number, TaiyiPalaceRelation>>;

function ringDistance(left: number, right: number, length: number) {
  const distance = Math.abs(left - right);
  return Math.min(distance, length - distance);
}

function relationBetweenPalaces(leftPalace: number, rightPalace: number): TaiyiPalaceRelation | undefined {
  // 两将同入中宫仍成关；中宫没有邻宫或对宫。
  if (leftPalace === rightPalace) return '同宫';
  const left = taiyiGatePalaceIndices.get(leftPalace);
  const right = taiyiGatePalaceIndices.get(rightPalace);
  return left === undefined || right === undefined ? undefined :
    palaceDistanceRelations[ringDistance(left, right, taiyiGatePalaceIndices.size)];
}

export const TAIYI_EYE_RING = tables.TAIYI_EYE_RING;
const eyeIndices = new Map([...TAIYI_EYE_RING].map((point, index) => [point, index]));
export const TAIYI_EYE_PRESSURE_BASIS =
  tables.TAIYI_EYE_PRESSURE_BASIS;
export const TAIYI_GUEST_EYE_HIT_BASIS = tables.TAIYI_GUEST_EYE_HIT_BASIS;

/** 二目按十六神原位环距统一判同宫、迫/击与格/对（不先把间辰折入相邻八宫）。 */
function relationBetweenEyeAndTaiyi(
  eyePosition: string,
  taiyiPosition: string,
  adjacentRelation: '击' | '迫',
  oppositeRelation: '格' | '对',
): TaiyiPalaceRelation | undefined {
  const positions = TAIYI_EYE_RING;
  const eyeIndex = eyeIndices.get(eyePosition) ?? positions.indexOf(eyePosition);
  const taiyiIndex = eyeIndices.get(taiyiPosition) ?? positions.indexOf(taiyiPosition);
  if (eyeIndex < 0 || taiyiIndex < 0) return undefined;
  const circularDistance = ringDistance(eyeIndex, taiyiIndex, positions.length);
  if (circularDistance === 0) return '同宫';
  if (circularDistance <= 2) return adjacentRelation;
  if (circularDistance === 8) return oppositeRelation;
  return undefined;
}

function describeElementContact(source: TaiyiWuxing, target: TaiyiWuxing, sourceLabel: string, targetLabel: string): string {
  if (source === target) return `${sourceLabel}（${source}）与${targetLabel}（${target}）比和`;
  if (isSheng(source, target)) return `${sourceLabel}（${source}）生${targetLabel}（${target}）`;
  if (isSheng(target, source)) return `${targetLabel}（${target}）生${sourceLabel}（${source}）`;
  if (isKe(source, target)) return `${sourceLabel}（${source}）克${targetLabel}（${target}）`;
  if (isKe(target, source)) return `${targetLabel}（${target}）克${sourceLabel}（${source}）`;
  return `${sourceLabel}（${source}）与${targetLabel}（${target}）无直接生克`;
}

function buildHostGuestElementRelation(data: TaiyiConditionInput): TaiyiHostGuestElementFact {
  const hostElement = CANONICAL_TAIYI_POINT_WUXING[data.wenChangPosition];
  const guestElement = CANONICAL_TAIYI_POINT_WUXING[data.shiJiPosition];
  const eyes = { hostPosition: data.wenChangPosition, hostElement, guestPosition: data.shiJiPosition, guestElement };
  let relation: TaiyiHostGuestElementRelation = '未判定';
  if (hostElement && guestElement) {
    if (isKe(guestElement, hostElement)) relation = '客关主';
    else if (isKe(hostElement, guestElement)) relation = '主关客';
    else if (guestElement === hostElement) relation = '同类';
    else relation = '未形成五行相制';
  }
  if (data.scope === 'day' && data.ganZhi) {
    const dayNayin = getNayin(data.ganZhi);
    const dayNayinElement = getNayinWuxing(data.ganZhi) as TaiyiWuxing;
    const summaryParts = [
      `日计${data.ganZhi}纳音${dayNayin}（${dayNayinElement}）`,
      ...(hostElement ? [describeElementContact(dayNayinElement, hostElement, '日纳音', `文昌${data.wenChangPosition}`)] : []),
      ...(guestElement ? [describeElementContact(dayNayinElement, guestElement, '日纳音', `始击${data.shiJiPosition}`)] : []),
    ];
    return {
      ...eyes,
      dayNayin,
      dayNayinElement,
      dayNayinSummary: summaryParts.join('；'),
      relation,
      complete: true,
      usedForFiveGeneralsLaunch: false,
      basis:
        tables.nayinBasis,
    };
  }
  return {
    ...eyes,
    relation,
    complete: false,
    usedForFiveGeneralsLaunch: false,
    basis:
      tables.nonDayBasis,
  };
}

function buildFiveGeneralsCondition(data: TaiyiConditionInput): TaiyiFiveGeneralsCondition {
  const shiJiRelationToTaiyi = relationBetweenEyeAndTaiyi(
    data.shiJiPosition,
    data.taiyiPosition,
    '击',
    '格',
  );
  const wenChangRelationToTaiyi = relationBetweenEyeAndTaiyi(
    data.wenChangPosition,
    data.taiyiPosition,
    '迫',
    '对',
  );
  const shiJiNoCoverOrHit = shiJiRelationToTaiyi !== '同宫' && shiJiRelationToTaiyi !== '击';
  const wenChangNoImprisonOrPressure =
    wenChangRelationToTaiyi !== '同宫' && wenChangRelationToTaiyi !== '迫';
  const relations: TaiyiFiveGeneralsRelation[] = [];
  const addToTaiyi = (
    left: string, leftPalace: number, relation: TaiyiPalaceRelation, kind: TaiyiFiveGeneralsRelation['kind'],
  ) => relations.push({ relation, left, leftPalace, right: '太乙', rightPalace: data.taiyiPalace, kind });
  if (!shiJiNoCoverOrHit) addToTaiyi('始击', data.shiJiPalace, shiJiRelationToTaiyi!, '始击掩/击');
  if (!wenChangNoImprisonOrPressure) addToTaiyi('文昌', data.wenChangPalace, wenChangRelationToTaiyi!, '文昌囚/迫');
  if (wenChangRelationToTaiyi === '对') addToTaiyi('文昌', data.wenChangPalace, wenChangRelationToTaiyi, '文昌对');

  const hostGenerals = [['主大将', data.lordGeneral], ['主参将', data.lordAssistant]] as const;
  const guestGenerals = [['客大将', data.guestGeneral], ['客参将', data.guestAssistant]] as const;
  for (const [left, leftPalace] of hostGenerals) {
    for (const [right, rightPalace] of guestGenerals) {
      if (leftPalace === rightPalace) {
        relations.push({ relation: '同宫', left, leftPalace, right, rightPalace, kind: '主客同宫关' });
      }
    }
  }
  const guestPoints = [['始击', data.shiJiPalace, shiJiRelationToTaiyi], ...guestGenerals.map(([role, palace]) =>
    [role, palace, relationBetweenPalaces(palace, data.taiyiPalace)] as const,
  )] as const;
  for (const [role, palace, relation] of guestPoints) {
    if (relation === '格') addToTaiyi(role, palace, relation, '客目/客将格');
  }
  for (const [role, palace] of [...hostGenerals, ...guestGenerals]) {
    const relation = relationBetweenPalaces(palace, data.taiyiPalace);
    const kind = relation === '格' && role.startsWith('主') ? '主将格' :
      relation === '同宫' ? '四将囚' : relation === '迫' ? '四将迫' : undefined;
    if (kind && relation) addToTaiyi(role, palace, relation, kind);
  }
  const blockedInCenterPalace = [...hostGenerals, ...guestGenerals]
    .filter(([, palace]) => palace === 5)
    .map(([role, palace]) => ({ role, palace }));
  const setGeneralReview: NonNullable<TaiyiFiveGeneralsCondition['setGeneralReview']> = [];
  for (const [role, palace] of [['定大将', data.setGeneral], ['定参将', data.setAssistant]] as const) {
    if (palace === undefined) continue;
    if (palace === 5) setGeneralReview.push({ role, palace, issue: '杜塞' });
    const rel = relationBetweenPalaces(palace, data.taiyiPalace);
    if (rel === '同宫' || rel === '迫' || rel === '格') setGeneralReview.push({ role, palace, issue: rel });
  }
  const noCenterBlockage = blockedInCenterPalace.length === 0;
  const hostGuestNoSamePalaceRelation = !relations.some((item) => item.kind === '主客同宫关');
  const noGuestOppositionOrWenChangOpposition = !relations.some(
    (item) => item.kind === '客目/客将格' || item.kind === '文昌对',
  );
  const hostGuestElementRelation = buildHostGuestElementRelation(data);
  const launchRule =
    tables.launchRule;
  const centerNote = blockedInCenterPalace.length
    ? `（本局${blockedInCenterPalace.map(({ role }) => role).join('、')}落中五宫杜塞，依《太乙秘书》无门可出）`
    : '';
  return {
    shiJiNoCoverOrHit,
    shiJiRelationToTaiyi,
    wenChangNoImprisonOrPressure,
    wenChangRelationToTaiyi,
    hostGuestNoSamePalaceRelation,
    noGuestOppositionOrWenChangOpposition,
    noCenterBlockage,
    ...(blockedInCenterPalace.length ? { blockedInCenterPalace } : {}),
    ...(setGeneralReview.length ? { setGeneralReview } : {}),
    hostGuestElementRelation,
    relations,
    launched:
      shiJiNoCoverOrHit &&
      wenChangNoImprisonOrPressure &&
      hostGuestNoSamePalaceRelation &&
      noCenterBlockage,
    launchRule,
    basis:
      tables.generalsBasis.replace('{centerNote}', () => centerNote),
  };
}

function buildPairFact(
  role: TaiyiYinYangPairFact['role'],
  position: string | undefined,
  palace: number,
  polarity: TaiyiPolarity,
  count: number,
): TaiyiYinYangPairFact {
  const countPolarity: TaiyiPolarity = count % 2 === 0 ? '阴' : '阳';
  return {
    role,
    position,
    palace,
    polarity,
    count,
    countPolarity,
    matched: polarity !== countPolarity,
    basis: tables.pairBasis,
  };
}

function buildYinYangCondition(data: TaiyiConditionInput): TaiyiYinYangCondition {
  const taiyiPolarity: TaiyiPolarity = TAIYI_YANG_PALACES.has(data.taiyiPalace) ? '阳' : '阴';
  const lordPolarity: TaiyiPolarity = TAIYI_YANG_POINTS.has(data.wenChangPosition) ? '阳' : '阴';
  const guestPolarity: TaiyiPolarity = TAIYI_YANG_POINTS.has(data.shiJiPosition) ? '阳' : '阴';
  const pairFacts = [
    buildPairFact('太乙-主算', data.taiyiPosition, data.taiyiPalace, taiyiPolarity, data.lordCount),
    buildPairFact('太乙-客算', data.taiyiPosition, data.taiyiPalace, taiyiPolarity, data.guestCount),
    buildPairFact('文昌-主算', data.wenChangPosition, data.wenChangPalace, lordPolarity, data.lordCount),
    buildPairFact('始击-客算', data.shiJiPosition, data.shiJiPalace, guestPolarity, data.guestCount),
  ];

  return {
    matched: pairFacts.every((item) => item.matched),
    pairFacts,
    basis:
      tables.harmonyBasis,
  };
}

export function evaluateTaiyiConditions(data: TaiyiConditionInput): TaiyiRuleConditions {
  return {
    threeGates: buildGateCondition(data),
    fiveGenerals: buildFiveGeneralsCondition(data),
    yinYangHarmony: buildYinYangCondition(data),
  };
}
