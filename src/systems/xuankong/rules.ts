import { EARTHLY_BRANCHES, getYearSixtyCycle, type EarthlyBranch } from '../ganzhi-foundation';
import { monthFlyingStar, yearFlyingStar } from './flow';

export const LUOSHU_GRID_ORDER = [4, 9, 2, 3, 5, 7, 8, 1, 6] as const;

export const LUOSHU_DIR_BY_EARTH: Record<number, string> = {
  4: '东南',
  9: '南',
  2: '西南',
  3: '东',
  5: '中',
  7: '西',
  8: '东北',
  1: '北',
  6: '西北',
};

export const TRIGRAM_BY_EARTH: Record<number, string> = {
  4: '巽',
  9: '离',
  2: '坤',
  3: '震',
  5: '中',
  7: '兑',
  8: '艮',
  1: '坎',
  6: '乾',
};

export const NINE_STAR_SHORT: Record<number, string> = {
  1: '一白贪狼',
  2: '二黑巨门',
  3: '三碧禄存',
  4: '四绿文曲',
  5: '五黄廉贞',
  6: '六白武曲',
  7: '七赤破军',
  8: '八白左辅',
  9: '九紫右弼',
};

export const BAZHAI_LUCKY_SET: ReadonlySet<string> = new Set(['生气', '延年', '天医', '伏位']);

type ZhengLingFields<T> = { zheng: T; ling: T; zhao: T };
type ZhengLingEntry = ZhengLingFields<number> | {
  compact: ZhengLingFields<string>;
  detailed: ZhengLingFields<string>;
};

// 各运正神、零神、照神所落的洛书宫。五运前后十年寄艮坤，采用惯用表述。
export const ZHENG_LING_TABLE: Readonly<Partial<Record<number, ZhengLingEntry>>> = {
  1: { zheng: 1, ling: 9, zhao: 2 },
  2: { zheng: 2, ling: 8, zhao: 4 },
  3: { zheng: 3, ling: 7, zhao: 6 },
  4: { zheng: 4, ling: 6, zhao: 3 },
  5: {
    compact: { zheng: '坤艮（前艮后坤）', ling: '坤艮互参', zhao: '坎离互参' },
    detailed: { zheng: '中五寄坤艮（前十年艮、后十年坤）', ling: '前十年坤、后十年艮', zhao: '坎离互参' },
  },
  6: { zheng: 6, ling: 4, zhao: 7 },
  7: { zheng: 7, ling: 3, zhao: 9 },
  8: { zheng: 8, ling: 2, zhao: 1 },
  9: { zheng: 9, ling: 1, zhao: 8 },
};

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
    zhao: format(zhao, yun === 1 ? '照神催官辅水' : '照神辅水'),
  };
}

export const DOUBLE_STAR_REMEDY_GUIDANCE = {
  火: {
    xuankong: '二三斗牛煞（木克土）：宜火通关（暖光/红色点缀泄木生土）',
    residential: '二三斗牛煞化解：以暖光/红色火气通关泄木生土',
  },
  水: {
    xuankong: '三七穿途/六七交剑（金木相战或金刃相交）：宜水通关（静水/黑蓝色泄金生木）',
    residential: '三七/六七金木相战化解：以静水/黑蓝色水气通关泄金',
  },
  土: {
    xuankong: '七九火煞（火克金）：宜土通关（陶瓷/米黄色泄火生金）',
    residential: '七九火煞化解：以陶瓷/米黄色土气通关泄火生金',
  },
} as const;

interface DoubleStarMeta {
  label: string;
  kind: 'good' | 'bad';
  remedy?: string;
  residentialLabel?: string;
  remedyElement?: keyof typeof DOUBLE_STAR_REMEDY_GUIDANCE;
  highRisk?: true;
}

export const DOUBLE_STAR_META: Readonly<Partial<Record<string, DoubleStarMeta>>> = {
  '14': { label: '一四同宫（文昌科名）', kind: 'good' },
  '41': { label: '四一同宫（文昌显达）', kind: 'good' },
  '16': { label: '一六共宗（水天官贵）', kind: 'good' },
  '61': { label: '六一官星（文武皆利）', kind: 'good' },
  '68': { label: '六八同宫（武科富贵）', kind: 'good' },
  '86': { label: '八六同宫（地产功名）', kind: 'good' },
  '89': { label: '八九相生（婚喜庆典）', kind: 'good' },
  '98': { label: '九八辅弼（添丁进财）', kind: 'good' },
  '23': { label: '二三斗牛煞（口舌争执）', kind: 'bad', remedy: '宜暖光/红色点缀泄木生土', residentialLabel: '二三斗牛煞', remedyElement: '火' },
  '32': { label: '三二斗牛煞（是非兴讼）', kind: 'bad', remedy: '宜暖光/红色点缀泄木生土', residentialLabel: '三二斗牛煞', remedyElement: '火' },
  '25': { label: '二五交加（病符重煞）', kind: 'bad', remedy: '宜铜铃/金属/白色静置泄土，忌红黄火土与动土', residentialLabel: '二五交加', highRisk: true },
  '52': { label: '五二交加（灾病损耗）', kind: 'bad', remedy: '宜铜铃/金属/白色静置泄土，忌红黄火土与动土', residentialLabel: '五二交加', highRisk: true },
  '37': { label: '三七穿途（劫盗争端）', kind: 'bad', remedy: '宜静水/黑蓝色水气泄金生木', residentialLabel: '三七穿途', remedyElement: '水' },
  '73': { label: '七三穿途（口舌官非）', kind: 'bad', remedy: '宜静水/黑蓝色水气泄金生木', residentialLabel: '七三穿途', remedyElement: '水' },
  '67': { label: '六七交剑煞（金刃争斗）', kind: 'bad', remedy: '宜静水/黑蓝色水气泄金', residentialLabel: '六七交剑煞', remedyElement: '水' },
  '76': { label: '七六交剑煞（竞争伤损）', kind: 'bad', remedy: '宜静水/黑蓝色水气泄金', residentialLabel: '七六交剑煞', remedyElement: '水' },
  '79': { label: '七九穿途（回禄火患）', kind: 'bad', remedy: '宜陶瓷/米黄色土气泄火生金', residentialLabel: '七九火煞', remedyElement: '土' },
  '97': { label: '九七合辙（祝融火煞）', kind: 'bad', remedy: '宜陶瓷/米黄色土气泄火生金', residentialLabel: '九七火煞', remedyElement: '土' },
  '59': { label: '五九相聚（火生五黄毒煞）', kind: 'bad', remedy: '严忌红火动土，宜金属器物静泄土气', residentialLabel: '五九毒煞', highRisk: true },
  '95': { label: '九五相聚（廉贞烈火顽疾）', kind: 'bad', remedy: '严忌红火动土，宜金属器物静泄土气', residentialLabel: '九五毒煞', highRisk: true },
};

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
  monthlyPlates: Array<{
    month: number;
    monthBranch: string;
    centerStar: number;
    starName: string;
    plate: number[];
    fiveEarth: number;
    twoEarth: number;
    overlapAlerts: string[];
  }>;
}

const BRANCH_TO_PLACE: Record<EarthlyBranch, { direction: string; trigram: string; earth: number }> = {
  子: { direction: '北', trigram: '坎', earth: 1 },
  丑: { direction: '东北', trigram: '艮', earth: 8 },
  寅: { direction: '东北', trigram: '艮', earth: 8 },
  卯: { direction: '东', trigram: '震', earth: 3 },
  辰: { direction: '东南', trigram: '巽', earth: 4 },
  巳: { direction: '东南', trigram: '巽', earth: 4 },
  午: { direction: '南', trigram: '离', earth: 9 },
  未: { direction: '西南', trigram: '坤', earth: 2 },
  申: { direction: '西南', trigram: '坤', earth: 2 },
  酉: { direction: '西', trigram: '兑', earth: 7 },
  戌: { direction: '西北', trigram: '乾', earth: 6 },
  亥: { direction: '西北', trigram: '乾', earth: 6 },
};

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

const ANNUAL_STAR_EFFECT: Record<number, { tag: string; tone: 'good' | 'warn' | 'neutral'; avoidDigging: boolean }> = {
  1: { tag: '桃花人缘·远行', tone: 'good', avoidDigging: false },
  2: { tag: '二黑病符·宜静', tone: 'warn', avoidDigging: true },
  3: { tag: '三碧是非·防争', tone: 'warn', avoidDigging: false },
  4: { tag: '四绿文昌·学业', tone: 'good', avoidDigging: false },
  5: { tag: '五黄大煞·忌动土', tone: 'warn', avoidDigging: true },
  6: { tag: '六白武曲·贵人', tone: 'good', avoidDigging: false },
  7: { tag: '七赤破军·防破耗', tone: 'neutral', avoidDigging: false },
  8: { tag: '八白正财·置业', tone: 'good', avoidDigging: false },
  9: { tag: '九紫当运·喜庆旺财', tone: 'good', avoidDigging: false },
};

export function computeAnnualFengShuiSha(year: number): AnnualFengShuiSha {
  const safeYear = Math.min(2100, Math.max(1900, Math.round(year)));
  const ganZhi = getYearSixtyCycle(safeYear);
  const yearBranch = ganZhi[1] as EarthlyBranch;
  const branchIdx = EARTHLY_BRANCHES.indexOf(yearBranch);
  const oppBranch = EARTHLY_BRANCHES[(branchIdx + 6) % 12]!;

  const taiSuiPlace = BRANCH_TO_PLACE[yearBranch]!;
  const suiPoPlace = BRANCH_TO_PLACE[oppBranch]!;
  const sanSha = resolveSanShaByBranch(yearBranch);
  const yearStarRes = yearFlyingStar(safeYear);

  const annualPalaces = LUOSHU_GRID_ORDER.map((earth) => {
    const star = yearStarRes.plate[earth - 1]!;
    const meta = ANNUAL_STAR_EFFECT[star]!;
    const trigram = TRIGRAM_BY_EARTH[earth]!;
    return {
      earth,
      direction: LUOSHU_DIR_BY_EARTH[earth]!,
      palaceName: trigram === '中' ? '中宫' : `${trigram}宫`,
      star,
      starName: NINE_STAR_SHORT[star] ?? `${star}`,
      tag: meta.tag,
      tone: meta.tone,
      avoidDigging:
        meta.avoidDigging ||
        earth === taiSuiPlace.earth ||
        earth === suiPoPlace.earth ||
        earth === sanSha.earth,
    };
  });

  const monthlyPlates = Array.from({ length: 12 }, (_, idx) => {
    const month = idx + 1;
    const mStar = monthFlyingStar(safeYear, month, 15);
    const fiveEarth = mStar.plate.indexOf(5) + 1;
    const twoEarth = mStar.plate.indexOf(2) + 1;
    const overlapAlerts: string[] = [];
    for (const earth of LUOSHU_GRID_ORDER) {
      const yStar = yearStarRes.plate[earth - 1]!;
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
      monthBranch: mStar.monthBranch,
      centerStar: mStar.centerStar,
      starName: mStar.starName ?? `${mStar.centerStar}`,
      plate: mStar.plate,
      fiveEarth,
      twoEarth,
      overlapAlerts,
    };
  });

  return {
    year: safeYear,
    ganZhi,
    yearBranch,
    taiSui: { branch: yearBranch, ...taiSuiPlace },
    suiPo: { branch: oppBranch, ...suiPoPlace },
    sanSha,
    annualCenterStar: yearStarRes.centerStar,
    annualPlate: yearStarRes.plate,
    annualPalaces,
    monthlyPlates,
  };
}
