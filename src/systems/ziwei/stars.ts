import rules from './data/star-rules.json';
import { ziweiSoulBodyOffsets } from './birth-offsets';
import {
  AUXILIARY_STAR_BRIGHTNESS,
  EARTHLY_BRANCHES,
  FIVE_ELEMENTS_CLASS_BY_SUM,
  FIVE_ELEMENTS_CLASS_VALUE,
  HEAVENLY_STEMS,
  MUTAGEN_LABELS,
  PALACE_NAMES,
  STAR_BRIGHTNESS,
  STAR_BRIGHTNESS_OVERRIDES,
  STEM_MUTAGENS_BY_SCHOOL,
  TIGER_RULE,
} from './constants';
import {
  earthlyBranchToPalaceIndex,
  fixIndex,
  fixLunarMonthIndex,
  resolveZiweiEffectiveCalendar,
  solarToLunarInfo,
  type SimpleSolarDate,
} from './calendar';
import type {
  BrightnessSchool,
  DayDivideMode,
  EarthlyBranch,
  FiveElementsClass,
  HeavenlyStem,
  KuiYueMode,
  LeapMonthMode,
  Mutagen,
  MutagenTable,
  ScopeName,
  StarType,
  TianmaMode,
  ZiweiStar,
} from './types';

function createEmptyStarBuckets(): ZiweiStar[][] {
  return Array.from({ length: 12 }, () => []);
}

function makeStar(
  name: string,
  type: StarType,
  scope: ScopeName,
  palaceIndex?: number,
  yearStem?: HeavenlyStem,
  withMutagen = false,
  mutagenSchool: MutagenTable = 'default',
  brightnessSchool: BrightnessSchool = 'default',
): ZiweiStar {
  const star: ZiweiStar = { name, type, scope };
  if (palaceIndex !== undefined) {
    const brightness = getStarBrightness(name, palaceIndex, brightnessSchool);
    if (brightness) star.brightness = brightness;
  }
  if (withMutagen && yearStem) {
    const mutagen = getStarMutagen(name, yearStem, mutagenSchool);
    if (mutagen) star.mutagen = mutagen;
  }
  return star;
}

export function getStarBrightness(
  starName: string,
  palaceIndex: number,
  brightnessSchool: BrightnessSchool = 'default',
): string {
  const idx = fixIndex(palaceIndex);
  if (brightnessSchool !== 'default') {
    const override = STAR_BRIGHTNESS_OVERRIDES[brightnessSchool]?.[starName]?.[idx];
    if (override !== undefined) return override;
  }
  const table = STAR_BRIGHTNESS[starName] ?? AUXILIARY_STAR_BRIGHTNESS[starName];
  if (!table) return '';
  return table[idx] ?? '';
}

export function getMutagensByStem(stem: HeavenlyStem, mutagenSchool: MutagenTable = 'default'): string[] {
  return [...STEM_MUTAGENS_BY_SCHOOL[mutagenSchool][stem]];
}

export function getStarMutagen(
  starName: string,
  stem: HeavenlyStem,
  mutagenSchool: MutagenTable = 'default',
): Mutagen | undefined {
  const idx = STEM_MUTAGENS_BY_SCHOOL[mutagenSchool][stem].indexOf(starName);
  return idx >= 0 ? MUTAGEN_LABELS[idx] : undefined;
}

export function getPalaceNames(soulIndex: number): string[] {
  return Array.from({ length: 12 }, (_, i) => PALACE_NAMES[fixIndex(i - soulIndex)]);
}

export function getFiveElementsClass(stem: HeavenlyStem, branch: EarthlyBranch): FiveElementsClass {
  const stemNumber = Math.floor(HEAVENLY_STEMS.indexOf(stem) / 2) + 1;
  const branchNumber = Math.floor(fixIndex(EARTHLY_BRANCHES.indexOf(branch), 6) / 2) + 1;
  let sum = stemNumber + branchNumber;
  if (sum > 5) sum -= 5;
  return FIVE_ELEMENTS_CLASS_BY_SUM[sum - 1];
}

export function getSoulAndBody(params: {
  solarDate: SimpleSolarDate;
  timeIndex: number;
  leapMonthMode: LeapMonthMode | boolean;
  yearStem: HeavenlyStem;
  hourBranch: EarthlyBranch;
}) {
  const monthIndex = fixLunarMonthIndex(params.solarDate, params.timeIndex, params.leapMonthMode);
  const hourBranchOffset = EARTHLY_BRANCHES.indexOf(params.hourBranch);
  const { soulIndex, bodyIndex } = ziweiSoulBodyOffsets(monthIndex, hourBranchOffset);
  const startStem = TIGER_RULE[params.yearStem];
  const heavenlyStemOfSoul = HEAVENLY_STEMS[fixIndex(HEAVENLY_STEMS.indexOf(startStem) + soulIndex, 10)];
  const earthlyBranchOfSoul = EARTHLY_BRANCHES[fixIndex(soulIndex + 2)];
  return { soulIndex, bodyIndex, heavenlyStemOfSoul, earthlyBranchOfSoul };
}

export function getMajorStarStartIndices(params: {
  solarDate: SimpleSolarDate;
  timeIndex: number;
  dayDivide: DayDivideMode;
  fiveElementsClass: FiveElementsClass;
}) {
  const { effectiveDate } = resolveZiweiEffectiveCalendar(
    params.solarDate,
    params.timeIndex,
    params.dayDivide,
  );
  const lunar = solarToLunarInfo(effectiveDate);
  const classVal = FIVE_ELEMENTS_CLASS_VALUE[params.fiveElementsClass];
  const day = lunar.lunarDay;

  let offset = -1;
  let quotient = 0;
  let remainder = -1;
  do {
    offset++;
    const divisor = day + offset;
    quotient = Math.floor(divisor / classVal);
    remainder = divisor % classVal;
  } while (remainder !== 0);

  quotient %= 12;
  let ziweiIndex = quotient - 1;
  if (offset % 2 === 0) {
    ziweiIndex += offset;
  } else {
    ziweiIndex -= offset;
  }
  ziweiIndex = fixIndex(ziweiIndex);
  const tianfuIndex = fixIndex(12 - ziweiIndex);
  return { ziweiIndex, tianfuIndex };
}

export function getMajorStars(params: {
  ziweiIndex: number;
  tianfuIndex: number;
  yearStem: HeavenlyStem;
  mutagenSchool?: MutagenTable;
  brightnessSchool?: BrightnessSchool;
}): ZiweiStar[][] {
  const stars = createEmptyStarBuckets();
  const groups = [
    { names: rules.ziweiGroup, start: params.ziweiIndex, direction: -1 },
    { names: rules.tianfuGroup, start: params.tianfuIndex, direction: 1 },
  ];
  for (const { names, start, direction } of groups) {
    names.forEach((name, offset) => {
      if (!name) return;
      const index = fixIndex(start + direction * offset);
      stars[index].push(makeStar(name, 'major', 'origin', index, params.yearStem, true, params.mutagenSchool, params.brightnessSchool));
    });
  }
  return stars;
}

// Trines share the same branch index modulo four.
type TrineStart = Record<'horse' | 'fire' | 'bell' | 'canopy' | 'peach' | 'general', EarthlyBranch> & { robbery: number };
const trineStarts = rules.trineStarts as readonly TrineStart[];
const trineStart = (branch: EarthlyBranch) => trineStarts[EARTHLY_BRANCHES.indexOf(branch) % 4];
const luBranches: Record<HeavenlyStem, EarthlyBranch> = rules.luBranches as Record<HeavenlyStem, EarthlyBranch>;
const kuiYueBranches: Record<HeavenlyStem, readonly EarthlyBranch[]> = rules.kuiYueBranches as Record<HeavenlyStem, readonly EarthlyBranch[]>;
const changQuBranches: Record<HeavenlyStem, readonly EarthlyBranch[]> = rules.changQuBranches as Record<HeavenlyStem, readonly EarthlyBranch[]>;

export function getLuYangTuoMaIndex(stem: HeavenlyStem, branch: EarthlyBranch) {
  const horse = trineStart(branch)?.horse;
  const maIndex = horse ? earthlyBranchToPalaceIndex(horse) : 0;
  const luIndex = earthlyBranchToPalaceIndex(luBranches[stem] ?? '寅');
  return {
    luIndex,
    maIndex,
    yangIndex: fixIndex(luIndex + 1),
    tuoIndex: fixIndex(luIndex - 1),
  };
}

export function getKuiYueIndex(stem: HeavenlyStem, kuiYueMode: KuiYueMode = 'default') {
  if (kuiYueMode === 'quanshu' && stem === '辛') {
    return {
      kuiIndex: earthlyBranchToPalaceIndex('寅'),
      yueIndex: earthlyBranchToPalaceIndex('午'),
    };
  }
  const branches = kuiYueBranches[stem];
  if (branches) return { kuiIndex: earthlyBranchToPalaceIndex(branches[0]), yueIndex: earthlyBranchToPalaceIndex(branches[1]) };
  return undefined!;
}

export function getZuoYouIndex(lunarMonth: number) {
  return {
    zuoIndex: fixIndex(earthlyBranchToPalaceIndex('辰') + (lunarMonth - 1)),
    youIndex: fixIndex(earthlyBranchToPalaceIndex('戌') - (lunarMonth - 1)),
  };
}

export function getChangQuIndex(timeIndex: number) {
  const fixed = fixIndex(timeIndex);
  return {
    changIndex: fixIndex(earthlyBranchToPalaceIndex('戌') - fixed),
    quIndex: fixIndex(earthlyBranchToPalaceIndex('辰') + fixed),
  };
}

export function getChangQuIndexByStem(stem: HeavenlyStem) {
  const branches = changQuBranches[stem];
  if (branches) return { changIndex: earthlyBranchToPalaceIndex(branches[0]), quIndex: earthlyBranchToPalaceIndex(branches[1]) };
  return undefined!;
}

export function getKongJieIndex(timeIndex: number) {
  const fixed = fixIndex(timeIndex);
  const haiIndex = earthlyBranchToPalaceIndex('亥');
  return {
    kongIndex: fixIndex(haiIndex - fixed),
    jieIndex: fixIndex(haiIndex + fixed),
  };
}

export function getHuoLingIndex(yearBranch: EarthlyBranch, timeIndex: number) {
  const fixed = fixIndex(timeIndex);
  const trine = trineStart(yearBranch);
  return {
    huoIndex: fixIndex(earthlyBranchToPalaceIndex(trine?.fire) + fixed),
    lingIndex: fixIndex(earthlyBranchToPalaceIndex(trine?.bell) + fixed),
  };
}

export function getMinorStars(params: {
  solarDate: SimpleSolarDate;
  timeIndex: number;
  leapMonthMode: LeapMonthMode | boolean;
  yearStem: HeavenlyStem;
  yearBranch: EarthlyBranch;
  mutagenSchool?: MutagenTable;
  brightnessSchool?: BrightnessSchool;
  kuiYueMode?: KuiYueMode;
  tianmaMode?: TianmaMode;
}): ZiweiStar[][] {
  const stars = createEmptyStarBuckets();
  const mutagenSchool = params.mutagenSchool ?? 'default';
  const monthIndex = fixLunarMonthIndex(params.solarDate, params.timeIndex, params.leapMonthMode);
  const { zuoIndex, youIndex } = getZuoYouIndex(monthIndex + 1);
  const { changIndex, quIndex } = getChangQuIndex(params.timeIndex);
  const { kuiIndex, yueIndex } = getKuiYueIndex(params.yearStem, params.kuiYueMode);
  const { huoIndex, lingIndex } = getHuoLingIndex(params.yearBranch, params.timeIndex);
  const { kongIndex, jieIndex } = getKongJieIndex(params.timeIndex);
  const maBranch = params.tianmaMode === 'month' ? EARTHLY_BRANCHES[fixIndex(2 + monthIndex)] : params.yearBranch;
  const { luIndex, yangIndex, tuoIndex } = getLuYangTuoMaIndex(params.yearStem, params.yearBranch);
  const { maIndex } = getLuYangTuoMaIndex(params.yearStem, maBranch);

  const indices = {
    left: zuoIndex, right: youIndex, chang: changIndex, qu: quIndex, kui: kuiIndex, yue: yueIndex,
    lu: luIndex, ma: maIndex, kong: kongIndex, jie: jieIndex, huo: huoIndex, ling: lingIndex,
    yang: yangIndex, tuo: tuoIndex,
  };
  const placements = rules.minorStars as [keyof typeof indices, string, StarType, boolean?][];
  for (const [position, name, type, mutates] of placements) {
    const index = indices[position];
    stars[index].push(makeStar(name, type, 'origin', index, params.yearStem, mutates, mutagenSchool, params.brightnessSchool));
  }
  return stars;
}

export {
  getAdjectiveStars,
  getBoshi12,
  getChangsheng12,
  getHoroscopeStars,
  getLuanXiIndex,
  getNianjieIndex,
  getTianshiTianshangIndex,
  getYearly12,
} from './adjective-stars';
