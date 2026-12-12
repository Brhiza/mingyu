import { normalizeDegrees } from '../astronomy/circle-math';
import { ASHTAKAVARGA_PLANETS, type AshtakavargaPlanet } from './ashtakavarga';
import { GRAHA_NAMES, RASHIS, type GrahaKey } from './constants';
import { wholeSignHouse, type VedicPlacement } from './analysis';

export type CharaKaraka7Role = 'AK' | 'AmK' | 'BK' | 'MK' | 'PK' | 'GK' | 'DK';
export type CharaKaraka8Role = 'AK' | 'AmK' | 'BK' | 'MK' | 'PiK' | 'PK' | 'GK' | 'DK';

const KARAKA_7_ROLES: readonly CharaKaraka7Role[] = ['AK', 'AmK', 'BK', 'MK', 'PK', 'GK', 'DK'];
const KARAKA_8_ROLES: readonly CharaKaraka8Role[] = ['AK', 'AmK', 'BK', 'MK', 'PiK', 'PK', 'GK', 'DK'];

const KARAKA_ROLE_ZH: Record<CharaKaraka8Role, string> = {
  AK: '灵魂星',
  AmK: '辅政星',
  BK: '手足星',
  MK: '母亲星',
  PiK: '父亲星',
  PK: '子女星',
  GK: '磨难星',
  DK: '伴侣星',
};

export interface CharaKarakaEntry<R extends string = CharaKaraka7Role | CharaKaraka8Role> {
  role: R;
  roleZh: string;
  key: Exclude<GrahaKey, 'ketu'>;
  zhName: string;
  signDeg: number;
  effectiveDeg: number;
  signIndex: number;
  signZh: string;
  houseD1: number;
  d9SignIndex: number;
  d9SignZh: string;
  d9House: number;
}

export interface ArudhaPadaResult {
  bhavaHouse: number;
  baseSignIndex: number;
  baseSignZh: string;
  lord: AshtakavargaPlanet;
  lordZh: string;
  lordSignIndex: number;
  lordHouseD1: number;
  stepCount: number;
  rawSignIndex: number;
  rawSignZh: string;
  rawHouseFromBase: number;
  exceptionApplied: boolean;
  exceptionRule: 'first_to_tenth' | 'seventh_to_fourth' | null;
  signIndex: number;
  signZh: string;
  houseD1: number;
  houseFromBase: number;
  aspectingSigns: number[];
}

export interface KarakamshaResult {
  akKey: AshtakavargaPlanet;
  akZhName: string;
  signIndex: number;
  signZh: string;
  houseFromD1Lagna: number;
  d9HouseFromD9Lagna: number;
  occupantsInD9: GrahaKey[];
  twelfthFromKarakamshaSignIndex: number;
  twelfthFromKarakamshaSignZh: string;
  aspectingSigns: number[];
}

export interface JaiminiProfile {
  charakarakas7: CharaKarakaEntry<CharaKaraka7Role>[];
  charakarakas8: CharaKarakaEntry<CharaKaraka8Role>[];
  eightKarakaDiffersFromSeven: boolean;
  karakamsha: KarakamshaResult;
  arudhaLagna: ArudhaPadaResult;
  upapadaLagna: ArudhaPadaResult;
}

/** 计算 Jaimini 星座相位（Rashi Drishti）：本位↔非邻固定，固定↔非邻本位，变动互视。 */
export function rashiDrishtiSigns(signIndex: number): number[] {
  const s = ((signIndex % 12) + 12) % 12;
  const mod = s % 3;
  if (mod === 0) {
    const adjacent = (s + 1) % 12;
    return [1, 4, 7, 10].filter((target) => target !== adjacent);
  }
  if (mod === 1) {
    const adjacent = (s + 11) % 12;
    return [0, 3, 6, 9].filter((target) => target !== adjacent);
  }
  return [2, 5, 8, 11].filter((target) => target !== s);
}

function rankKarakas<R extends string>(
  keys: readonly Exclude<GrahaKey, 'ketu'>[],
  roles: readonly R[],
  grahas: Record<GrahaKey, VedicPlacement>,
  rawGrahas: Record<GrahaKey, { lon: number }>,
): CharaKarakaEntry<R>[] {
  const withDeg = keys.map((key, order) => {
    const signDeg = normalizeDegrees(rawGrahas[key].lon) % 30;
    const effectiveDeg = key === 'rahu' ? 30 - signDeg : signDeg;
    return { key, order, signDeg, effectiveDeg };
  });
  withDeg.sort((a, b) => b.effectiveDeg - a.effectiveDeg || a.order - b.order);
  return withDeg.map(({ key, signDeg, effectiveDeg }, idx) => {
    const g = grahas[key];
    const role = roles[idx]!;
    return {
      role,
      roleZh: KARAKA_ROLE_ZH[role as CharaKaraka8Role] ?? role,
      key,
      zhName: g.zhName,
      signDeg: Number(signDeg.toFixed(4)),
      effectiveDeg: Number(effectiveDeg.toFixed(4)),
      signIndex: g.signIndex,
      signZh: g.signZh,
      houseD1: g.houseD1,
      d9SignIndex: g.d9SignIndex,
      d9SignZh: g.d9SignZh,
      d9House: g.d9House,
    };
  });
}

/** 按 BPHS 第29章计算指定本命宫位的 Arudha Pada，含第1/7宫落点取第10宫例外修正。 */
export function calculateArudhaPada(
  bhavaHouse: number,
  lagnaSignIndex: number,
  grahas: Record<GrahaKey, Pick<VedicPlacement, 'signIndex' | 'houseD1'>>,
): ArudhaPadaResult {
  const baseSignIndex = (((lagnaSignIndex + bhavaHouse - 1) % 12) + 12) % 12;
  const lord = RASHIS[baseSignIndex]!.lord;
  const lordPlacement = grahas[lord];
  const lordSignIndex = lordPlacement.signIndex;
  const stepCount = (lordSignIndex - baseSignIndex + 12) % 12;
  const rawSignIndex = (lordSignIndex + stepCount) % 12;
  const rawHouseFromBase = wholeSignHouse(rawSignIndex, baseSignIndex);

  let signIndex = rawSignIndex;
  let exceptionApplied = false;
  let exceptionRule: ArudhaPadaResult['exceptionRule'] = null;
  if (rawHouseFromBase === 1 || rawHouseFromBase === 7) {
    // BPHS 例外修正：若落本宫（1宫）或对宫（7宫），自该落点顺推第10宫（1→10、7→4）。
    signIndex = (rawSignIndex + 9) % 12;
    exceptionApplied = true;
    exceptionRule = rawHouseFromBase === 1 ? 'first_to_tenth' : 'seventh_to_fourth';
  }

  return {
    bhavaHouse,
    baseSignIndex,
    baseSignZh: RASHIS[baseSignIndex]!.zhCN,
    lord,
    lordZh: GRAHA_NAMES[lord].zh,
    lordSignIndex,
    lordHouseD1: lordPlacement.houseD1,
    stepCount,
    rawSignIndex,
    rawSignZh: RASHIS[rawSignIndex]!.zhCN,
    rawHouseFromBase,
    exceptionApplied,
    exceptionRule,
    signIndex,
    signZh: RASHIS[signIndex]!.zhCN,
    houseD1: wholeSignHouse(signIndex, lagnaSignIndex),
    houseFromBase: wholeSignHouse(signIndex, baseSignIndex),
    aspectingSigns: rashiDrishtiSigns(signIndex),
  };
}

/** 构建完整 Jaimini 盘面核心参数：7/8-Karaka、Karakamsha、AL、UL。 */
export function buildJaiminiProfile(
  lagnaSignIndex: number,
  grahas: Record<GrahaKey, VedicPlacement>,
  rawGrahas: Record<GrahaKey, { lon: number }>,
): JaiminiProfile {
  const charakarakas7 = rankKarakas(ASHTAKAVARGA_PLANETS, KARAKA_7_ROLES, grahas, rawGrahas);
  const charakarakas8 = rankKarakas([...ASHTAKAVARGA_PLANETS, 'rahu'], KARAKA_8_ROLES, grahas, rawGrahas);
  const eightKarakaDiffersFromSeven = charakarakas8[0]!.key !== charakarakas7[0]!.key
    || charakarakas8[charakarakas8.length - 1]!.key !== charakarakas7[charakarakas7.length - 1]!.key;

  const ak = charakarakas7[0]!;
  const twelfthSign = (ak.d9SignIndex + 11) % 12;
  const occupantsInD9 = (Object.keys(GRAHA_NAMES) as GrahaKey[])
    .filter((k) => grahas[k].d9SignIndex === ak.d9SignIndex);

  const karakamsha: KarakamshaResult = {
    akKey: ak.key as AshtakavargaPlanet,
    akZhName: ak.zhName,
    signIndex: ak.d9SignIndex,
    signZh: ak.d9SignZh,
    houseFromD1Lagna: wholeSignHouse(ak.d9SignIndex, lagnaSignIndex),
    d9HouseFromD9Lagna: ak.d9House,
    occupantsInD9,
    twelfthFromKarakamshaSignIndex: twelfthSign,
    twelfthFromKarakamshaSignZh: RASHIS[twelfthSign]!.zhCN,
    aspectingSigns: rashiDrishtiSigns(ak.d9SignIndex),
  };

  return {
    charakarakas7,
    charakarakas8,
    eightKarakaDiffersFromSeven,
    karakamsha,
    arudhaLagna: calculateArudhaPada(1, lagnaSignIndex, grahas),
    upapadaLagna: calculateArudhaPada(12, lagnaSignIndex, grahas),
  };
}
