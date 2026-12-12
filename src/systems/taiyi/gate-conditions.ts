import tables from './data/conditions-data.json';
import { positiveOneBased } from './bureau';
import type { TaiyiConditionInput } from './conditions';

const CANONICAL_TAIYI_GATE_ORDER = tables.CANONICAL_TAIYI_GATE_ORDER as unknown as readonly ["开门", "休门", "生门", "伤门", "杜门", "景门", "死门", "惊门"];

export const TAIYI_GATE_ORDER: typeof CANONICAL_TAIYI_GATE_ORDER = [...CANONICAL_TAIYI_GATE_ORDER];

export type TaiyiGateName = (typeof TAIYI_GATE_ORDER)[number];

/** 太乙八宫左行顺序：乾一、坎八、艮三、震四、巽九、离二、坤七、兑六。 */
const CANONICAL_TAIYI_GATE_PALACE_ORDER = tables.CANONICAL_TAIYI_GATE_PALACE_ORDER as unknown as readonly [1, 8, 3, 4, 9, 2, 7, 6];

export const TAIYI_GATE_PALACE_ORDER: typeof CANONICAL_TAIYI_GATE_PALACE_ORDER = [
  ...CANONICAL_TAIYI_GATE_PALACE_ORDER,
];

const TAIYI_THREE_AUSPICIOUS_GATES = new Set<TaiyiGateName>(tables.TAIYI_THREE_AUSPICIOUS_GATES as TaiyiGateName[]);
const TAIYI_TWO_GATE_INCOMPLETE = new Set<TaiyiGateName>(tables.TAIYI_TWO_GATE_INCOMPLETE as TaiyiGateName[]);

export interface TaiyiGateRoleFact {
  role: '太乙' | '文昌（主目）' | '始击（客目）';
  position: string;
  palace: number;
  gate?: TaiyiGateName;
  /** 始击的门位保留展示，但不并入当前“太乙、文昌主目”三门具判定。 */
  usedForThreeGate: boolean;
}

export interface TaiyiThreeGateCondition {
  directGate: TaiyiGateName;
  /** 240 周期余数，余 0 以 240 表示。 */
  directGateRemainder: number;
  /** 直门在开、休、生、伤、杜、景、死、惊中的序号，1-8。 */
  directGateNumber: number;
  gateMethod: '积数240周起门' | '时计240周对照（卷一另有时节起门法）';
  gateByPalace: Record<number, TaiyiGateName>;
  roles: TaiyiGateRoleFact[];
  /** 当前三门具判定采用主门口径：太乙与文昌（主目）。 */
  gateScope: '太乙、文昌（主目）';
  complete: boolean;
  status: '三门具' | '两门不具' | '三门不具';
  missingGateCount: 0 | 2 | 3;
  blockedRoles: string[];
  basis: string;
}

export const taiyiGatePalaceIndices: ReadonlyMap<number, number> = new Map<number, number>(
  CANONICAL_TAIYI_GATE_PALACE_ORDER.map((palace, index) => [palace, index]),
);
const gateRoleSpecs = tables.gateRoleSpecs as unknown as ReadonlyArray<readonly [TaiyiGateRoleFact["role"], "taiyiPosition" | "wenChangPosition" | "shiJiPosition", "taiyiPalace" | "wenChangPalace" | "shiJiPalace", boolean]>;
const missingGates = Object.fromEntries(CANONICAL_TAIYI_GATE_PALACE_ORDER.map((palace) => [palace, undefined]));
const gateTable = CANONICAL_TAIYI_GATE_PALACE_ORDER.map((_, anchor) =>
  CANONICAL_TAIYI_GATE_ORDER.map((_, direct) => Object.fromEntries(
    CANONICAL_TAIYI_GATE_PALACE_ORDER.map((palace, index) => [
      palace, CANONICAL_TAIYI_GATE_ORDER[(direct + index - anchor + 8) % 8],
    ]),
  )),
);

export function buildGateCondition(data: TaiyiConditionInput): TaiyiThreeGateCondition {
  const directGateRemainder = positiveOneBased(data.accumulatedValue, 240);
  // 周内第 1 至 30 数为开门，第 31 数起换休门；第 240 数仍属惊门。
  const directGateIndex = Math.floor((directGateRemainder - 1) / 30);
  const directGate = CANONICAL_TAIYI_GATE_ORDER[directGateIndex]!;
  const directGateNumber = directGateIndex + 1;
  const anchorIndex = taiyiGatePalaceIndices.get(data.taiyiPalace);
  if (anchorIndex === undefined) throw new Error(`太乙直门无法加临中宫：第${data.taiyiPalace}宫`);
  const gateByPalace = { ...(gateTable[anchorIndex][directGateIndex] ?? missingGates) };
  const roles: TaiyiGateRoleFact[] = gateRoleSpecs.map(([role, positionKey, palaceKey, usedForThreeGate]) => ({
    role, position: data[positionKey], palace: data[palaceKey],
    gate: gateByPalace[data[palaceKey]], usedForThreeGate,
  }));
  const gateRoles = roles.filter((role) => role.usedForThreeGate);
  const blockedRoles = gateRoles.filter(({ gate }) => gate && TAIYI_THREE_AUSPICIOUS_GATES.has(gate))
    .map(({ role, gate }) => `${role}${gate}`);
  const hasRestGate = gateRoles.some(({ gate }) => gate === '休门');
  const hasOpenOrLifeGate = gateRoles.some(({ gate }) => gate && TAIYI_TWO_GATE_INCOMPLETE.has(gate));

  const missingGateCount: 0 | 2 | 3 = hasRestGate ? 3 : hasOpenOrLifeGate ? 2 : 0;
  const status =
    missingGateCount === 3 ? '三门不具' : missingGateCount === 2 ? '两门不具' : '三门具';
  const gateMethod: TaiyiThreeGateCondition['gateMethod'] =
    data.scope === 'hour' ? '时计240周对照（卷一另有时节起门法）' : '积数240周起门';
  return {
    directGate,
    directGateRemainder,
    directGateNumber,
    gateMethod,
    gateByPalace: gateByPalace as TaiyiThreeGateCondition['gateByPalace'],
    roles,
    gateScope: '太乙、文昌（主目）',
    complete: missingGateCount === 0,
    status,
    missingGateCount,
    blockedRoles,
    basis:
      tables.gateBasis.replace('{hourNote}', data.scope === 'hour' ? tables.hourGateNote : ''),
  };
}
