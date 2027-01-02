import { normalizeDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { GRAHA_NAMES, RASHIS, type GrahaKey } from './constants';
import { locateNakshatraPada } from './nakshatra';

const TRIMSAMSA_ODD = [[5, 0], [10, 10], [18, 8], [25, 2], [30, 6]] as const;
const TRIMSAMSA_EVEN = [[5, 1], [12, 5], [20, 11], [25, 9], [30, 7]] as const;

export const SUPPORTED_VARGA_DIVISIONS = [1, 2, 3, 4, 7, 9, 10, 12, 16, 20, 24, 27, 30, 40, 45, 60] as const;
export const SHODASHAVARGA_DIVISIONS = SUPPORTED_VARGA_DIVISIONS;
export type SupportedVarga = (typeof SUPPORTED_VARGA_DIVISIONS)[number];
export const HIGHER_VARGA_DIVISIONS = [4, 7, 12, 16, 24, 60] as const;
export type HigherVargaKey = `d${(typeof HIGHER_VARGA_DIVISIONS)[number]}`;
export type ShodashavargaKey = `d${SupportedVarga}`;

function trimsamsaSignIndex(rasi: number, within: number): number {
  const bands = rasi % 2 === 0 ? TRIMSAMSA_ODD : TRIMSAMSA_EVEN;
  for (const [upper, sign] of bands) {
    if (within < upper) return sign;
  }
  return bands[bands.length - 1][1];
}

function vargaDivision(siderealLon: number, n: SupportedVarga): { div: number; signIndex: number } {
  const lon = normalizeDegrees(siderealLon);
  if (n === 9) return { div: 0, signIndex: locateNakshatraPada(lon).d9SignIndex };
  const rasi = zodiacSignIndex(lon);
  if (n === 30) return { div: 0, signIndex: trimsamsaSignIndex(rasi, lon - rasi * 30) };
  let total = Math.min(12 * n - 1, Math.floor((lon * n) / 30));
  if (lon < (total * 30) / n) total--;
  else if (total + 1 < 12 * n && lon >= ((total + 1) * 30) / n) total++;
  const div = total % n;
  let signIndex: number;
  switch (n) {
    case 1: signIndex = rasi; break;
    case 2: signIndex = ((rasi % 2 === 0) === (div === 0)) ? 4 : 3; break;
    case 3: signIndex = (rasi + 4 * div) % 12; break;
    case 4: signIndex = (rasi + 3 * div) % 12; break;
    case 7: signIndex = (rasi + (rasi % 2) * 6 + div) % 12; break;
    case 10: signIndex = (rasi + (rasi % 2) * 8 + div) % 12; break;
    case 12: signIndex = (rasi + div) % 12; break;
    case 16: signIndex = ((rasi % 3) * 4 + div) % 12; break;
    case 20: signIndex = (([0, 8, 4] as const)[rasi % 3] + div) % 12; break;
    case 24: signIndex = ((rasi % 2 === 0 ? 4 : 3) + div) % 12; break;
    case 27: signIndex = ((rasi % 4) * 3 + div) % 12; break;
    case 40: signIndex = ((rasi % 2) * 6 + div) % 12; break;
    case 45: signIndex = ((rasi % 3) * 4 + div) % 12; break;
    case 60: signIndex = (rasi + div) % 12; break;
  }
  return { div, signIndex };
}

/** 计算指定恒星黄经在波罗奢罗分盘 D-n 中的星座索引（0–11，白羊=0）。 */
export function vargaSignIndex(siderealLon: number, n: SupportedVarga): number {
  return vargaDivision(siderealLon, n).signIndex;
}

export interface VargaPlacement {
  signIndex: number;
  signZh: string;
  house: number;
  part?: number;
}

export interface VargaChartSummary<D extends SupportedVarga = (typeof HIGHER_VARGA_DIVISIONS)[number]> {
  division: D;
  lagna: { signIndex: number; signZh: string; part?: number };
  grahas: Record<GrahaKey, VargaPlacement>;
}

export const SHODASHAVARGA_LABELS: Record<ShodashavargaKey, string> = {
  d1: 'D1本命盘(Rashi)',
  d2: 'D2二分盘(Hora财富)',
  d3: 'D3三分盘(手足勇气)',
  d4: 'D4四分盘(田宅福分)',
  d7: 'D7七分盘(子嗣创造)',
  d9: 'D9九分盘(婚姻根基)',
  d10: 'D10十分盘(事业成就)',
  d12: 'D12十二分盘(父母宗族)',
  d16: 'D16十六分盘(车马享乐)',
  d20: 'D20二十分盘(灵性修行)',
  d24: 'D24二十四分盘(学业智慧)',
  d27: 'D27二十七分盘(体能强弱)',
  d30: 'D30三十分盘(灾厄隐疾)',
  d40: 'D40四十分盘(母系福泽)',
  d45: 'D45四十五分盘(父系德行)',
  d60: 'D60六十分盘(精微宿命)',
};

export function buildVargaChart<D extends SupportedVarga>(
  division: D,
  lagnaLon: number,
  grahaLongitudes: Readonly<Record<GrahaKey, number>>,
): VargaChartSummary<D> {
  const keys = Object.keys(GRAHA_NAMES) as GrahaKey[];
  const lagnaCalc = vargaDivision(lagnaLon, division);
  const lagnaSign = lagnaCalc.signIndex;
  const lagnaPart = division === 60 ? lagnaCalc.div + 1 : undefined;
  const grahas = {} as Record<GrahaKey, VargaPlacement>;
  for (const key of keys) {
    const { signIndex, div } = vargaDivision(grahaLongitudes[key], division);
    const part = division === 60 ? div + 1 : undefined;
    grahas[key] = {
      signIndex,
      signZh: RASHIS[signIndex].zhCN,
      house: ((signIndex - lagnaSign + 12) % 12) + 1,
      ...(part !== undefined ? { part } : {}),
    };
  }
  return {
    division,
    lagna: { signIndex: lagnaSign, signZh: RASHIS[lagnaSign].zhCN, ...(lagnaPart !== undefined ? { part: lagnaPart } : {}) },
    grahas,
  };
}

export function buildShodashvargaCharts(
  lagnaLon: number,
  grahaLongitudes: Readonly<Record<GrahaKey, number>>,
): Record<ShodashavargaKey, VargaChartSummary<SupportedVarga>> {
  return Object.fromEntries(
    SHODASHAVARGA_DIVISIONS.map((division) => [`d${division}`, buildVargaChart(division, lagnaLon, grahaLongitudes)]),
  ) as Record<ShodashavargaKey, VargaChartSummary<SupportedVarga>>;
}

export function formatHigherVargaSummary(
  vargas: Record<ShodashavargaKey, VargaChartSummary<SupportedVarga>> | Record<HigherVargaKey, VargaChartSummary>,
  keys: readonly ShodashavargaKey[] = HIGHER_VARGA_DIVISIONS.map((n) => `d${n}` as HigherVargaKey),
): string {
  const table = vargas as Record<ShodashavargaKey, VargaChartSummary<SupportedVarga>>;
  return keys.map((k) => {
    const v = table[k];
    const core = (['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const)
      .map((g) => `${GRAHA_NAMES[g].zh[0]}${v.grahas[g].house}宫${v.grahas[g].signZh}`)
      .join(' ');
    return `- ${SHODASHAVARGA_LABELS[k]}：命宫${v.lagna.signZh}${v.lagna.part ? `(第${v.lagna.part}分)` : ''}｜${core}`;
  }).join('\n');
}
