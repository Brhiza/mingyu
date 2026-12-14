import { normalizeDegrees } from '../astronomy/circle-math';
import { GRAHA_NAMES, NAKSHATRAS_27, RASHIS, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, type GrahaKey } from './constants';

export interface Kp249Slot {
  number: number;
  subStartNinths: number;
  startNinths: number;
  endNinths: number;
  startDeg: number;
  endDeg: number;
  signIndex: number;
  signLord: Exclude<GrahaKey, 'rahu' | 'ketu'>;
  nakshatraIndex: number;
  starLord: GrahaKey;
  subLord: GrahaKey;
}

export interface KpPointInfo {
  kpNumber: number;
  lon: number;
  signIndex: number;
  signZh: string;
  signDeg: number;
  signLord: Exclude<GrahaKey, 'rahu' | 'ketu'>;
  signLordZh: string;
  nakshatraIndex: number;
  nakshatraZh: string;
  starLord: GrahaKey;
  starLordZh: string;
  subLord: GrahaKey;
  subLordZh: string;
  subSubLord: GrahaKey;
  subSubLordZh: string;
}

export interface KpCuspInfo extends KpPointInfo {
  house: number;
}

export interface KpChartProfile {
  cuspSystem: 'placidus' | 'equal_polar_fallback';
  lagna: KpPointInfo;
  grahas: Record<GrahaKey, KpPointInfo>;
  cusps: KpCuspInfo[];
}

function generateKp249Table(): readonly Kp249Slot[] {
  const slots: Kp249Slot[] = [];
  let num = 1;
  for (let nak = 0; nak < 27; nak++) {
    const starLord = NAKSHATRAS_27[nak]!.lord;
    const startIdx = VIMSHOTTARI_ORDER.indexOf(starLord);
    let cum = 0;
    for (let i = 0; i < VIMSHOTTARI_ORDER.length; i++) {
      const subLord = VIMSHOTTARI_ORDER[(startIdx + i) % VIMSHOTTARI_ORDER.length]!;
      const years = VIMSHOTTARI_YEARS[subLord];
      const startNinths = nak * 120 + cum;
      const endNinths = startNinths + years;
      cum += years;

      // 星座界只拆 KP 编号。细分主仍从未拆分的原始分主起点累计。
      for (let start = startNinths; start < endNinths;) {
        const signIndex = Math.floor(start / 270);
        const end = Math.min(endNinths, (signIndex + 1) * 270);
        slots.push({
          number: num++, subStartNinths: startNinths,
          startNinths: start, endNinths: end, startDeg: start / 9, endDeg: end / 9,
          signIndex, signLord: RASHIS[signIndex]!.lord, nakshatraIndex: nak, starLord, subLord,
        });
        start = end;
      }
    }
  }
  return slots;
}

export const KP_249_TABLE = generateKp249Table();

/** 按 Vimshottari 年数比例再分九段。以 1/1080 度为整数单位，只在最后比较时做一次除法。 */
function locateSubSubLord(slot: Kp249Slot, lon: number) {
  const first = VIMSHOTTARI_ORDER.indexOf(slot.subLord);
  const width = VIMSHOTTARI_YEARS[slot.subLord];
  let start = slot.subStartNinths * 120;
  for (let i = 0; i < VIMSHOTTARI_ORDER.length; i++) {
    const lord = VIMSHOTTARI_ORDER[(first + i) % VIMSHOTTARI_ORDER.length]!;
    const end = start + width * VIMSHOTTARI_YEARS[lord];
    if (lon < end / 1080) return { lord, start: start / 1080, end: end / 1080 };
    start = end;
  }
  throw new RangeError('KP 细分主区间未覆盖输入黄经。');
}

/** 原始恒星黄经按左闭右开区间落位。显示舍入不能越过宫界或任一级分界。 */
export function locateKpSubLord(longitude: number): KpPointInfo {
  if (!Number.isFinite(longitude)) throw new RangeError('KP 黄经必须为有限数值。');
  const lon = normalizeDegrees(longitude);
  let left = 0, right = KP_249_TABLE.length - 1;
  while (left < right) {
    const mid = (left + right) >>> 1;
    if (lon < KP_249_TABLE[mid]!.endDeg) right = mid;
    else left = mid + 1;
  }
  const matched = KP_249_TABLE[left]!;
  const { signIndex, nakshatraIndex } = matched;
  const fine = locateSubSubLord(matched, lon);
  const nak = NAKSHATRAS_27[nakshatraIndex]!;
  const sign = RASHIS[signIndex]!;
  return {
    kpNumber: matched.number,
    lon,
    signIndex,
    signZh: sign.zhCN,
    signDeg: lon % 30,
    signLord: matched.signLord,
    signLordZh: GRAHA_NAMES[matched.signLord].zh,
    nakshatraIndex,
    nakshatraZh: nak.zhCN,
    starLord: matched.starLord,
    starLordZh: GRAHA_NAMES[matched.starLord].zh,
    subLord: matched.subLord,
    subLordZh: GRAHA_NAMES[matched.subLord].zh,
    subSubLord: fine.lord,
    subSubLordZh: GRAHA_NAMES[fine.lord].zh,
  };
}

/** 构建九曜与十二宫头（Placidus 优先，极区回退等宫）的 KP 分主全表。 */
export function buildKpChartProfile(
  lagnaLon: number,
  grahaLongitudes: Readonly<Record<GrahaKey, number>>,
  placidusCusps?: readonly number[],
): KpChartProfile {
  const validPlacidus = Boolean(placidusCusps && placidusCusps.length === 12 && placidusCusps.every(Number.isFinite));
  const cuspLons = validPlacidus
    ? placidusCusps!
    : Array.from({ length: 12 }, (_, idx) => normalizeDegrees(lagnaLon + idx * 30));

  const grahas = {} as Record<GrahaKey, KpPointInfo>;
  for (const key of Object.keys(GRAHA_NAMES) as GrahaKey[]) {
    grahas[key] = locateKpSubLord(grahaLongitudes[key]);
  }
  const cusps: KpCuspInfo[] = cuspLons.map((lon, idx) => ({
    house: idx + 1,
    ...locateKpSubLord(lon),
  }));

  return {
    cuspSystem: validPlacidus ? 'placidus' : 'equal_polar_fallback',
    lagna: locateKpSubLord(lagnaLon),
    grahas,
    cusps,
  };
}
