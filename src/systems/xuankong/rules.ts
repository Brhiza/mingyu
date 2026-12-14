import tables from './rules-data.json';
import { EARTHLY_BRANCHES, getYearSixtyCycle, type EarthlyBranch } from '../ganzhi-foundation';
import { monthFlyingStarSegments, solarYearPlate } from './flow';
import { LUOSHU_DIR_BY_EARTH, LUOSHU_GRID_ORDER, xuankongPeriod, TRIGRAM_BY_EARTH } from './foundation';
export { LUOSHU_DIR_BY_EARTH, LUOSHU_GRID_ORDER, TRIGRAM_BY_EARTH, xuankongCycleIndex } from './foundation';
export { BAZHAI_LUCKY_SET } from '../bazhai/dayounian';

export const HOURLY_STAR_SCOPE = '流时星单列参考，不计入方位仲裁。仲裁依原局与已列流年、流月、流日。';

export const EARTH_BY_LUOSHU_DIR: Record<string, number> = Object.fromEntries(
  Object.entries(LUOSHU_DIR_BY_EARTH).map(([earth, dir]) => [dir, Number(earth)]),
);

export const NINE_STAR_SHORT: Record<number, string> = tables.NINE_STAR_SHORT;

type ZhengLingFields<T> = { zheng: T; ling: T; zhao: T };
type ZhengLingEntry = ZhengLingFields<number> | {
  compact: ZhengLingFields<string>;
  detailed: ZhengLingFields<string>;
};

// 各运正神、零神、照神所落的洛书宫。照神采用三元玄空「零神先天位」口径（零神卦所居先天八卦方位对应的后天洛书宫）；五运前后十年寄艮坤。
export const ZHENG_LING_TABLE: Readonly<Partial<Record<number, ZhengLingEntry>>> = tables.ZHENG_LING_TABLE;

export function formatZhengLing(yun: number, detailed = false): ZhengLingFields<string> {
  const entry = ZHENG_LING_TABLE[yun] ?? ZHENG_LING_TABLE[9]!;
  if ('compact' in entry) return detailed ? entry.detailed : entry.compact;

  const { zheng, ling, zhao } = entry;
  const format = (earth: number, guidance: string) => {
    const direction = LUOSHU_DIR_BY_EARTH[earth];
    const cardinal = direction.length === 1 ? `正${direction}` : direction;
    return `${TRIGRAM_BY_EARTH[earth]}（${cardinal}${detailed ? `，${guidance}` : ''}）`;
  };
  return {
    zheng: format(zheng, '宜收山忌见水'),
    ling: format(ling, '宜见水见门'),
    zhao: format(zhao, yun === 1 ? '零神先天位·照神催官辅水' : '零神先天位·照神辅水'),
  };
}

export const DOUBLE_STAR_REMEDY_GUIDANCE = tables.DOUBLE_STAR_REMEDY_GUIDANCE;

interface DoubleStarMeta {
  label: string;
  kind: 'good' | 'bad';
  remedy?: string;
  residentialLabel?: string;
  remedyElement?: keyof typeof DOUBLE_STAR_REMEDY_GUIDANCE;
  highRisk?: true;
}

export const DOUBLE_STAR_META: Readonly<Partial<Record<string, DoubleStarMeta>>> = tables.DOUBLE_STAR_META as typeof DOUBLE_STAR_META;

export function starTimeliness(star: number, yun: number): string {
  if (star === yun) return '旺';
  const next1 = (yun % 9) + 1;
  const next2 = ((yun + 1) % 9) + 1;
  const prev1 = ((yun - 2 + 9) % 9) + 1;
  if (star === next1 && star !== 5) return '生';
  if (star === next2 && star !== 5) return '进气';
  if (star === prev1 && star !== 5) return '退';
  if (star === 5) return '五黄煞';
  if (star === 2) return '二黑病';
  return '失令';
}

export function isGoodStarTime(t: string): boolean {
  return t === '旺' || t === '生' || t === '进气';
}

interface PalaceStars {
  mountain: number;
  water: number;
}

interface PalaceShaOptions {
  yun?: number;
  flow?: readonly (number | undefined)[];
}

// 运期豁免只用于山向星，流星按调用方采用的流年、流月或流日判断。
export function hasFiveSha(
  { mountain, water }: PalaceStars,
  { yun, flow = [] }: PalaceShaOptions = {},
): boolean {
  return (yun !== 5 && (mountain === 5 || water === 5)) || flow.includes(5);
}

export function hasTwoSha(
  { mountain, water }: PalaceStars,
  { yun, flow = [], ignoreNineYunNatal = false }: PalaceShaOptions & { ignoreNineYunNatal?: boolean } = {},
): boolean {
  const countNatal = yun !== 2 && !(ignoreNineYunNatal && yun === 9);
  return (countNatal && (mountain === 2 || water === 2)) || flow.includes(2);
}

export interface AnnualFengShuiSha {
  year: number;
  ganZhi: string;
  yearBranch: string;
  taiSui: { branch: string; direction: string; trigram: string; earth: number };
  suiPo: { branch: string; direction: string; trigram: string; earth: number };
  sanSha: { groupLabel: string; direction: string; mountains: string; earth: number };
  annualCenterStar: number;
  annualPlate: number[];
  annualPalaces: Array<{
    earth: number;
    direction: string;
    palaceName: string;
    star: number;
    starName: string;
    tag: string;
    tone: 'good' | 'warn' | 'neutral';
    avoidDigging: boolean;
  }>;
  monthlyPlates: Array<ReturnType<typeof monthFlyingStarSegments>[number] & {
    month: number;
    starName: string;
    fiveEarth: number;
    twoEarth: number;
    overlapAlerts: string[];
  }>;
}

const BRANCH_TO_PLACE: Record<EarthlyBranch, { direction: string; trigram: string; earth: number }> = tables.BRANCH_TO_PLACE as typeof BRANCH_TO_PLACE;

function resolveSanShaByBranch(branch: string) {
  if ('申子辰'.includes(branch)) {
    return { groupLabel: '申子辰年', direction: '南', mountains: '巳午未', earth: 9 };
  }
  if ('寅午戌'.includes(branch)) {
    return { groupLabel: '寅午戌年', direction: '北', mountains: '亥子丑', earth: 1 };
  }
  if ('巳酉丑'.includes(branch)) {
    return { groupLabel: '巳酉丑年', direction: '东', mountains: '寅卯辰', earth: 3 };
  }
  return { groupLabel: '亥卯未年', direction: '西', mountains: '申酉戌', earth: 7 };
}

const ANNUAL_STAR_EFFECT = tables.ANNUAL_STAR_EFFECT as Record<number, {
  tag: string; tone: 'good' | 'warn' | 'neutral'; avoidDigging: boolean;
}>;

/** 大运、太岁及动土提示均按同一立春年盘生成。 */
export function annualFengShuiOverview(yearStarRes: ReturnType<typeof solarYearPlate>) {
  const safeYear = yearStarRes.year;
  const ganZhi = getYearSixtyCycle(safeYear);
  const yearBranch = ganZhi[1] as EarthlyBranch;
  const branchIdx = EARTHLY_BRANCHES.indexOf(yearBranch);
  const oppBranch = EARTHLY_BRANCHES[(branchIdx + 6) % 12]!;

  const taiSuiPlace = BRANCH_TO_PLACE[yearBranch]!;
  const suiPoPlace = BRANCH_TO_PLACE[oppBranch]!;
  const sanSha = resolveSanShaByBranch(yearBranch);
  const currentYun = xuankongPeriod(safeYear).yun;

  const annualPalaces = LUOSHU_GRID_ORDER.map((earth) => {
    const star = yearStarRes.plate[earth - 1]!;
    const meta = ANNUAL_STAR_EFFECT[star]!;
    const trigram = TRIGRAM_BY_EARTH[earth]!;
    const tag = star === currentYun
      ? (star === 9 ? '九紫当运·喜庆旺财' : `${meta.tag}（当运旺星）`)
      : meta.tag;
    return {
      earth,
      direction: LUOSHU_DIR_BY_EARTH[earth]!,
      palaceName: trigram === '中' ? '中宫' : `${trigram}宫`,
      star,
      starName: NINE_STAR_SHORT[star] ?? `${star}`,
      tag,
      tone: meta.tone,
      avoidDigging:
        meta.avoidDigging ||
        earth === taiSuiPlace.earth ||
        earth === suiPoPlace.earth ||
        earth === sanSha.earth,
    };
  });

  return {
    ganZhi,
    yearBranch,
    taiSui: { branch: yearBranch, ...taiSuiPlace },
    suiPo: { branch: oppBranch, ...suiPoPlace },
    sanSha,
    annualCenterStar: yearStarRes.centerStar,
    annualPlate: yearStarRes.plate,
    annualPalaces,
  };
}

export function computeAnnualFengShuiSha(year: number): AnnualFengShuiSha {
  // A valid January 1900 reading belongs to the preceding Li Chun year.
  const safeYear = Math.min(2100, Math.max(1899, Math.round(year)));
  const overview = annualFengShuiOverview(solarYearPlate(safeYear));

  const monthlyPlates = Array.from({ length: 12 }, (_, idx) => idx + 1).flatMap(month =>
    monthFlyingStarSegments(safeYear, month).map(mStar => {
    const fiveEarth = mStar.plate.indexOf(5) + 1;
    const twoEarth = mStar.plate.indexOf(2) + 1;
    const overlapAlerts: string[] = [];
    for (const earth of LUOSHU_GRID_ORDER) {
      const yStar = mStar.yearPlate.plate[earth - 1]!;
      const moStar = mStar.plate[earth - 1]!;
      const dir = LUOSHU_DIR_BY_EARTH[earth]!;
      if (yStar === 5 && moStar === 5) overlapAlerts.push(`${dir}双五黄叠煞`);
      else if ((yStar === 5 && moStar === 2) || (yStar === 2 && moStar === 5)) {
        overlapAlerts.push(`${dir}五黄二黑叠临`);
      } else if (yStar === 2 && moStar === 2) {
        overlapAlerts.push(`${dir}双二黑病符`);
      }
    }
    return {
      month,
      ...mStar,
      starName: mStar.starName ?? `${mStar.centerStar}`,
      fiveEarth,
      twoEarth,
      overlapAlerts,
    };
  }));

  return {
    year: safeYear,
    ...overview,
    monthlyPlates,
  };
}

/** 统一生成单宫五黄、二黑及双星凶煞标签与双星元数据，避免玄空与住宅各自拼装。 */
export function evaluatePalaceFiveTwoSha(
  stars: { mountain: number; water: number; year?: number; month?: number; day?: number },
  yun: number,
  style: 'short' | 'detailed',
  options?: { ignoreNineYunNatal?: boolean },
) {
  const pair = DOUBLE_STAR_META[`${stars.mountain}${stars.water}`];
  const hasFive = hasFiveSha(stars, { yun, flow: [stars.year, stars.month, stars.day] });
  const hasTwo = hasTwoSha(stars, { yun, flow: [stars.year, stars.month, stars.day], ignoreNineYunNatal: options?.ignoreNineYunNatal });
  const riskLabels: string[] = [];
  if (stars.mountain === 5 && yun !== 5) riskLabels.push(style === 'detailed' ? '山星五黄' : '山五黄');
  if (stars.water === 5 && yun !== 5) riskLabels.push(style === 'detailed' ? '向星五黄' : '向五黄');
  if (stars.year === 5) riskLabels.push(style === 'detailed' ? '流年五黄叠临' : '年五黄');
  if (style === 'detailed') {
    if (stars.month === 5) riskLabels.push('流月五黄叠临');
    if (stars.day === 5) riskLabels.push('流日五黄叠临');
    if (stars.mountain === 2 && yun !== 2) riskLabels.push(yun === 9 ? '山星二黑（九运进气仍防病符余气）' : '山星二黑');
    if (stars.water === 2 && yun !== 2) riskLabels.push(yun === 9 ? '向星二黑（九运进气仍防病符余气）' : '向星二黑');
    if (stars.year === 2) riskLabels.push('流年二黑叠临');
    if (stars.month === 2) riskLabels.push('流月二黑叠临');
    if (stars.day === 2) riskLabels.push('流日二黑叠临');
    if (pair?.kind === 'bad') riskLabels.push(pair.label);
  } else {
    if (stars.month === 5) riskLabels.push('月五黄');
    if (stars.day === 5) riskLabels.push('日五黄');
    if (stars.mountain === 2 && yun !== 2 && yun !== 9) riskLabels.push('山二黑');
    if (stars.water === 2 && yun !== 2 && yun !== 9) riskLabels.push('向二黑');
    if (stars.year === 2) riskLabels.push('年二黑');
    if (stars.month === 2) riskLabels.push('月二黑');
    if (stars.day === 2) riskLabels.push('日二黑');
  }
  return { pair, hasFive, hasTwo, riskLabels };
}
