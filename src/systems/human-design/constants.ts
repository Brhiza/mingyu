import { freezeJsonValue } from '../../core/json-value';
import constantsData from './data/constants.json';
export type CenterId = keyof typeof constantsData.centersMeta;

export type HumanDesignTypeId = keyof typeof constantsData.typeMeta;

export type InnerAuthorityId = keyof typeof constantsData.authorityMeta;

export type DefinitionId = keyof typeof constantsData.DEFINITION_META;

export type QuarterId = keyof typeof constantsData.QUARTER_META;

export type CircuitGroupId = 'individual' | 'collective' | 'tribal' | 'integration';

export type SubCircuitId = 'knowing' | 'centering' | 'integration' | 'understanding' | 'sensing' | 'ego' | 'defense';

export type CrossAngleId = 'rightAngle' | 'juxtaposition' | 'leftAngle';

export type ProfileCode = keyof typeof constantsData.PROFILES_META;

export type HdBodyKey = keyof typeof constantsData.PLANET_META;

export const RAVE_MANDALA_START_DEG = 302.0; // 水瓶座 02°00'00" (Gate 41 Line 1 起点)
export const GATE_WIDTH_DEG = 5.625;         // 360 / 64 = 5°37'30"
export const LINE_WIDTH_DEG = 0.9375;        // 5.625 / 6 = 56'15"
export const COLOR_WIDTH_DEG = 0.15625;      // 0.9375 / 6
export const TONE_WIDTH_DEG = 0.15625 / 6;   // ~0.0260416667°
export const BASE_WIDTH_DEG = TONE_WIDTH_DEG / 5;

export const RAVE_MANDALA_ORDER: readonly number[] = Object.freeze(constantsData.RAVE_MANDALA_ORDER);

export const PLANET_ORDER: readonly HdBodyKey[] = Object.freeze(constantsData.PLANET_ORDER as HdBodyKey[]);

export const PLANET_META: Record<
  HdBodyKey,
  { symbol: string; nameZh: string; nameEn: string }
> = constantsData.PLANET_META;

export interface CenterMeta {
  id: CenterId;
  nameZh: string;
  nameEn: string;
  isMotor: boolean;
  isAwareness: boolean;
  isPressure: boolean;
  shape: 'triangle-up' | 'triangle-down' | 'triangle-left' | 'triangle-right' | 'square' | 'diamond';
  /** SVG 400x560 画布推荐中心坐标 */
  svg: { x: number; y: number; r: number };
  definedThemeZh: string;
  undefinedThemeZh: string;
}

export const MOTOR_CENTERS: ReadonlySet<CenterId> = new Set(constantsData.MOTOR_CENTERS as CenterId[]);

export const CENTERS_META = constantsData.centersMeta as Record<CenterId, CenterMeta>;

export interface GateMeta {
  gate: number;
  center: CenterId;
  hexagramZh: string;
  nameZh: string;
  nameEn: string;
  keywordZh: string;
  quarter: QuarterId;
}

export const GATES_META = freezeJsonValue<Record<number, GateMeta>>(constantsData.gatesMeta as Record<number, GateMeta>);

export interface ChannelMeta {
  id: string; // 统一按小号在前: "1-8"
  gates: readonly [number, number];
  centers: readonly [CenterId, CenterId];
  nameEn: string;
  nameZh: string;
  circuitGroup: CircuitGroupId;
  subCircuit: SubCircuitId;
}

export const CHANNELS = freezeJsonValue(constantsData.channels as unknown as readonly ChannelMeta[]);

export function copyChannelMeta<T extends ChannelMeta>(channel: T) {
  return {
    ...channel,
    gates: [...channel.gates] as [number, number],
    centers: [...channel.centers] as [CenterId, CenterId],
  };
}

export const TYPE_META = constantsData.typeMeta;
export const AUTHORITY_META = constantsData.authorityMeta;
export const DEFINITION_META = constantsData.DEFINITION_META;

export interface ProfileMeta {
  code: ProfileCode;
  nameZh: string;
  nameEn: string;
  angle: CrossAngleId;
  line1Zh: string;
  line2Zh: string;
}

export const PROFILES_META: Record<ProfileCode, ProfileMeta> = constantsData.PROFILES_META as Record<ProfileCode, ProfileMeta>;

export interface GateCrossEntry {
  rightAngle: { en: string; zh: string };
  juxtaposition: { en: string; zh: string };
  leftAngle: { en: string; zh: string };
}

/**
 * 完整 64 闸门（按个性太阳闸门编号 1..64）对应的 192 轮回交叉名称映射表
 */
export const CROSSES_BY_SUN_GATE: Record<number, GateCrossEntry> = constantsData.crossesBySunGate;

export const QUARTER_META: Record<QuarterId, { nameZh: string; nameEn: string; themeZh: string }> = constantsData.QUARTER_META;

export const PHS_COLORS = freezeJsonValue(constantsData.PHS_COLORS) as Readonly<Record<
  keyof typeof constantsData.PHS_COLORS, readonly string[]
>>;

export function validateHumanDesignConstants(): void {
  if (RAVE_MANDALA_ORDER.length !== 64) {
    throw new Error(`RAVE_MANDALA_ORDER length must be 64, got ${RAVE_MANDALA_ORDER.length}`);
  }
  const uniqueGates = new Set(RAVE_MANDALA_ORDER);
  if (uniqueGates.size !== 64) {
    throw new Error(`RAVE_MANDALA_ORDER contains duplicate gates`);
  }
  for (let g = 1; g <= 64; g++) {
    if (!uniqueGates.has(g)) throw new Error(`Missing gate ${g} in RAVE_MANDALA_ORDER`);
    if (!GATES_META[g]) throw new Error(`Missing gate ${g} in GATES_META`);
    if (!CROSSES_BY_SUN_GATE[g]) throw new Error(`Missing gate ${g} in CROSSES_BY_SUN_GATE`);
  }
  if (CHANNELS.length !== 36) {
    throw new Error(`CHANNELS length must be 36, got ${CHANNELS.length}`);
  }
  for (const ch of CHANNELS) {
    const [g1, g2] = ch.gates;
    const c1 = GATES_META[g1].center;
    const c2 = GATES_META[g2].center;
    const expected = new Set([c1, c2]);
    if (!expected.has(ch.centers[0]) || !expected.has(ch.centers[1]) || c1 === c2) {
      throw new Error(`Channel ${ch.id} center mismatch`);
    }
  }
}
