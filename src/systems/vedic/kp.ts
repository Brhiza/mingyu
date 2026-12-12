import { normalizeDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { GRAHA_NAMES, NAKSHATRAS_27, RASHIS, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, type GrahaKey } from './constants';
import { locateNakshatraPada } from './nakshatra';

export interface Kp249Slot {
  number: number;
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

      const startSign = Math.floor(startNinths / 270);
      const endSign = Math.floor((endNinths - 1) / 270);
      if (startSign === endSign) {
        slots.push({
          number: num++,
          startNinths,
          endNinths,
          startDeg: startNinths / 9,
          endDeg: endNinths / 9,
          signIndex: startSign,
          signLord: RASHIS[startSign]!.lord,
          nakshatraIndex: nak,
          starLord,
          subLord,
        });
      } else {
        const boundaryNinths = endSign * 270;
        slots.push({
          number: num++,
          startNinths,
          endNinths: boundaryNinths,
          startDeg: startNinths / 9,
          endDeg: boundaryNinths / 9,
          signIndex: startSign,
          signLord: RASHIS[startSign]!.lord,
          nakshatraIndex: nak,
          starLord,
          subLord,
        });
        slots.push({
          number: num++,
          startNinths: boundaryNinths,
          endNinths,
          startDeg: boundaryNinths / 9,
          endDeg: endNinths / 9,
          signIndex: endSign,
          signLord: RASHIS[endSign]!.lord,
          nakshatraIndex: nak,
          starLord,
          subLord,
        });
      }
    }
  }
  return Object.freeze(slots);
}

/** 完整 KP 1–249 宿分主（Sign / Star / Sub-Lord）静态真值表。 */
export const KP_249_TABLE: readonly Kp249Slot[] = generateKp249Table();

const KP_SLOTS_BY_NAKSHATRA: readonly (readonly Kp249Slot[])[] = Array.from({ length: 27 }, (_, nak) =>
  KP_249_TABLE.filter((slot) => slot.nakshatraIndex === nak));

/** 按恒星黄经精确查定 Sign Lord / Star Lord / Sub-Lord 与 KP 1–249 编号。 */
export function locateKpSubLord(longitude: number): KpPointInfo {
  const lon = normalizeDegrees(longitude);
  const roundedLon = normalizeDegrees(Number(lon.toFixed(4)));
  const signIndex = zodiacSignIndex(roundedLon);
  const nakshatraIndex = locateNakshatraPada(roundedLon).index;
  const candidates = KP_SLOTS_BY_NAKSHATRA[nakshatraIndex]!.filter((slot) => slot.signIndex === signIndex);
  let matched = candidates[candidates.length - 1]!;
  for (const slot of candidates) {
    if (roundedLon < slot.endNinths / 9) {
      matched = slot;
      break;
    }
  }
  const nak = NAKSHATRAS_27[nakshatraIndex]!;
  const sign = RASHIS[signIndex]!;
  return {
    kpNumber: matched.number,
    lon: roundedLon,
    signIndex,
    signZh: sign.zhCN,
    signDeg: Number((roundedLon % 30).toFixed(4)),
    signLord: matched.signLord,
    signLordZh: GRAHA_NAMES[matched.signLord].zh,
    nakshatraIndex,
    nakshatraZh: nak.zhCN,
    starLord: matched.starLord,
    starLordZh: GRAHA_NAMES[matched.starLord].zh,
    subLord: matched.subLord,
    subLordZh: GRAHA_NAMES[matched.subLord].zh,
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
