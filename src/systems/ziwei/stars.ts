import rules from './data/star-rules.json';
import {
  BOSHI_12_STARS,
  BRANCH_META,
  CHANGSHENG_12_STARS,
  EARTHLY_BRANCHES,
  FIVE_ELEMENTS_CLASS_BY_SUM,
  FIVE_ELEMENTS_CLASS_VALUE,
  HEAVENLY_STEMS,
  HOROSCOPE_STAR_META,
  JIANGQIAN_12_STARS,
  MUTAGEN_LABELS,
  PALACE_NAMES,
  STAR_BRIGHTNESS,
  STAR_BRIGHTNESS_OVERRIDES,
  STEM_MUTAGENS_BY_SCHOOL,
  SUIQIAN_12_STARS_DEFAULT,
  SUIQIAN_12_STARS_ZHONGZHOU,
  TIGER_RULE,
  type HoroscopeStarKey,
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
  GenderLabel,
  HeavenlyStem,
  KuiYueMode,
  LeapMonthMode,
  Mutagen,
  MutagenTable,
  ScopeName,
  ShangShiMode,
  StarType,
  TianmaMode,
  ZiweiAlgorithm,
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
  const table = STAR_BRIGHTNESS[starName];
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
  const soulIndex = fixIndex(monthIndex - hourBranchOffset);
  const bodyIndex = fixIndex(monthIndex + hourBranchOffset);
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

export function getLuanXiIndex(yearBranch: EarthlyBranch) {
  const hongluanIndex = fixIndex(earthlyBranchToPalaceIndex('卯') - EARTHLY_BRANCHES.indexOf(yearBranch));
  const tianxiIndex = fixIndex(hongluanIndex + 6);
  return { hongluanIndex, tianxiIndex };
}

const branchAt = (table: readonly string[], index: number) => earthlyBranchToPalaceIndex(table[index] as EarthlyBranch);

export function getNianjieIndex(yearBranch: EarthlyBranch): number {
  return branchAt(rules.nianjieBranches, EARTHLY_BRANCHES.indexOf(yearBranch));
}

export function getTianshiTianshangIndex(
  gender: GenderLabel,
  yearBranch: EarthlyBranch,
  soulIndex: number,
  algorithm: ZiweiAlgorithm,
  shangShiMode: ShangShiMode = 'auto',
) {
  const branchYinYang = EARTHLY_BRANCHES.indexOf(yearBranch) % 2; // 0 = 阳, 1 = 阴
  const genderYinYang = gender === '男' ? 0 : 1;
  const sameYinYang = branchYinYang === genderYinYang;
  let tianshangIndex = fixIndex(5 + soulIndex); // 仆役宫 (index 5 in PALACE_NAMES)
  let tianshiIndex = fixIndex(7 + soulIndex); // 疾厄宫 (index 7 in PALACE_NAMES)
  const swapForOppositePolarity = shangShiMode === 'zhongzhou' || (shangShiMode === 'auto' && algorithm === 'zhongzhou');
  if (swapForOppositePolarity && !sameYinYang) {
    [tianshiIndex, tianshangIndex] = [tianshangIndex, tianshiIndex];
  }
  return { tianshangIndex, tianshiIndex };
}

function placeCycle(names: readonly string[], startIndex: number, direction = 1): string[] {
  const result: string[] = Array(12).fill('');
  for (let i = 0; i < 12; i++) result[fixIndex(startIndex + direction * i)] = names[i];
  return result;
}

export function getYearly12(yearBranch: EarthlyBranch, algorithm: ZiweiAlgorithm) {
  const suiqian = algorithm === 'zhongzhou' ? SUIQIAN_12_STARS_ZHONGZHOU : SUIQIAN_12_STARS_DEFAULT;
  return {
    suiqian12: placeCycle(suiqian, earthlyBranchToPalaceIndex(yearBranch)),
    jiangqian12: placeCycle(JIANGQIAN_12_STARS, earthlyBranchToPalaceIndex(trineStart(yearBranch)?.general)),
  };
}

function cycleDirection(gender: GenderLabel, yearBranch: EarthlyBranch): number {
  return (gender === '男' ? '阳' : '阴') === BRANCH_META[yearBranch].yinYang ? 1 : -1;
}

export function getChangsheng12(params: { fiveElementsClass: FiveElementsClass; gender: GenderLabel; yearBranch: EarthlyBranch }): string[] {
  const startBranches = rules.startBranches as Record<number, EarthlyBranch>;
  const start = earthlyBranchToPalaceIndex(startBranches[FIVE_ELEMENTS_CLASS_VALUE[params.fiveElementsClass]]);
  return placeCycle(CHANGSHENG_12_STARS, start, cycleDirection(params.gender, params.yearBranch));
}

export function getBoshi12(params: { yearStem: HeavenlyStem; yearBranch: EarthlyBranch; gender: GenderLabel }): string[] {
  const { luIndex } = getLuYangTuoMaIndex(params.yearStem, params.yearBranch);
  return placeCycle(BOSHI_12_STARS, luIndex, cycleDirection(params.gender, params.yearBranch));
}

type StarOffset = 'yearStem' | 'yearBranch' | 'month' | 'monthPair' | 'day' | 'hour';
type StarPosition = 'hongluan' | 'tianxi' | 'xianchi' | 'huagai' | 'soul' | 'body' | 'year'
  | 'zuo' | 'you' | 'chang' | 'qu' | 'xunkong' | 'secondaryVoid' | 'guchen' | 'guasu';
type AdjectiveRule = {
  name: string; type?: StarType; start?: EarthlyBranch; position?: StarPosition;
  offset?: StarOffset; period?: number; direction?: number; adjustment?: number;
  lookup?: 'tianwuBranches' | 'yuejieBranches' | 'tianguanBranches' | 'tianfuBranches' | 'tianchuBranches'
    | 'tianyueBranches' | 'feilianBranches' | 'posuiBranches' | 'yinshaBranches';
};

export function getAdjectiveStars(params: {
  solarDate: SimpleSolarDate;
  timeIndex: number;
  dayDivide?: DayDivideMode;
  leapMonthMode: LeapMonthMode | boolean;
  gender: GenderLabel;
  algorithm: ZiweiAlgorithm;
  shangShiMode?: ShangShiMode;
  soulIndex: number;
  bodyIndex: number;
  natalYearBranch: EarthlyBranch;
  horoscopeYearStem: HeavenlyStem;
  horoscopeYearBranch: EarthlyBranch;
  suiqian12: string[];
}): ZiweiStar[][] {
  const stars = createEmptyStarBuckets();
  const { effectiveDate, effectiveTimeIndex } = resolveZiweiEffectiveCalendar(
    params.solarDate,
    params.timeIndex,
    params.dayDivide ?? 'forward',
  );
  const lunar = solarToLunarInfo(effectiveDate);
  const monthIndex = fixLunarMonthIndex(effectiveDate, effectiveTimeIndex, params.leapMonthMode);

  const { hongluanIndex, tianxiIndex } = getLuanXiIndex(params.natalYearBranch);

  const { horoscopeYearBranch: yearBranch, algorithm, gender, soulIndex, bodyIndex } = params;
  const stemIndex = HEAVENLY_STEMS.indexOf(params.horoscopeYearStem);
  const branchIndex = EARTHLY_BRANCHES.indexOf(yearBranch);
  const yearIndex = earthlyBranchToPalaceIndex(yearBranch);
  const trine = trineStart(yearBranch);
  const [solitary, widow] = rules.guGuaBranches[Math.floor(fixIndex(branchIndex - 2) / 3)];
  const { zuoIndex, youIndex } = getZuoYouIndex(monthIndex + 1);
  const { changIndex, quIndex } = getChangQuIndex(effectiveTimeIndex);

  // 旬空 is the primary void with the same polarity as the year branch.
  const firstVoid = fixIndex(yearIndex + 10 - stemIndex);
  const secondVoid = fixIndex(firstVoid + 1);
  const samePolarity = branchIndex % 2 === firstVoid % 2;
  const positions: Record<StarPosition, number> = {
    year: yearIndex, soul: soulIndex, body: bodyIndex, hongluan: hongluanIndex, tianxi: tianxiIndex,
    huagai: earthlyBranchToPalaceIndex(trine.canopy), xianchi: earthlyBranchToPalaceIndex(trine.peach),
    zuo: zuoIndex, you: youIndex, chang: changIndex, qu: quIndex,
    xunkong: samePolarity ? firstVoid : secondVoid, secondaryVoid: samePolarity ? secondVoid : firstVoid,
    guchen: earthlyBranchToPalaceIndex(solitary as EarthlyBranch), guasu: earthlyBranchToPalaceIndex(widow as EarthlyBranch),
  };
  const offsets: Record<StarOffset, number> = {
    yearStem: stemIndex, yearBranch: branchIndex, month: monthIndex, monthPair: Math.floor(monthIndex / 2),
    day: lunar.lunarDay - 1, hour: fixIndex(effectiveTimeIndex),
  };
  const add = (index: number, name: string, type: StarType = 'adjective') => {
    stars[index].push({ name, type, scope: 'origin' });
  };
  const place = (catalog: readonly AdjectiveRule[]) => {
    for (const spec of catalog) {
      const offset = spec.offset ? offsets[spec.offset] : 0;
      const index = spec.lookup ? branchAt(rules[spec.lookup], spec.period ? offset % spec.period : offset)
        : fixIndex((spec.position ? positions[spec.position] : earthlyBranchToPalaceIndex(spec.start!))
          + offset * (spec.direction ?? 1) + (spec.adjustment ?? 0));
      add(index, spec.name, spec.type);
    }
  };
  place(rules.natalAdjectiveStars as AdjectiveRule[]);

  const jielu = branchAt(rules.jieluBranches, stemIndex % 5);
  const kongwang = branchAt(rules.kongwangBranches, stemIndex % 5);
  if (algorithm === 'default') {
    add(jielu, '截路');
    add(kongwang, '空亡');
  } else {
    if (algorithm !== 'beipai') add(params.suiqian12.indexOf('龙德'), '龙德');
    add(branchIndex % 2 === 0 ? jielu : kongwang, '截空');
    if (algorithm !== 'beipai') {
      add(trine.robbery, '劫杀');
      add(branchAt(rules.dahaoBranches, branchIndex), '大耗');
    }
  }
  place(rules.lateAdjectiveStars as AdjectiveRule[]);
  const useZhongzhouShangShi = (params.shangShiMode ?? 'auto') === 'zhongzhou'
    || ((params.shangShiMode ?? 'auto') === 'auto' && algorithm === 'zhongzhou');
  if (!(gender === '中性' && useZhongzhouShangShi)) {
    const { tianshiIndex, tianshangIndex } = getTianshiTianshangIndex(gender, yearBranch, soulIndex, algorithm, params.shangShiMode);
    add(tianshiIndex, '天使');
    add(tianshangIndex, '天伤');
  }
  add(getNianjieIndex(yearBranch), '年解', 'helper');
  return stars;
}

export function getHoroscopeStars(
  stem: HeavenlyStem,
  branch: EarthlyBranch,
  scope: Exclude<ScopeName, 'origin'>,
  kuiYueMode: KuiYueMode = 'default',
): ZiweiStar[][] {
  const stars = createEmptyStarBuckets();
  const meta = HOROSCOPE_STAR_META[scope];
  const { kuiIndex, yueIndex } = getKuiYueIndex(stem, kuiYueMode);
  const { changIndex, quIndex } = getChangQuIndexByStem(stem);
  const { luIndex, yangIndex, tuoIndex, maIndex } = getLuYangTuoMaIndex(stem, branch);
  const { hongluanIndex, tianxiIndex } = getLuanXiIndex(branch);

  if (scope === 'yearly') {
    stars[getNianjieIndex(branch)].push({ name: '年解', type: 'helper', scope: 'yearly' });
  }

  const indices: Record<HoroscopeStarKey, number> = {
    tiankui: kuiIndex,
    tianyue: yueIndex,
    wenchang: changIndex,
    wenqu: quIndex,
    lucun: luIndex,
    qingyang: yangIndex,
    tuoluo: tuoIndex,
    tianma: maIndex,
    hongluan: hongluanIndex,
    tianxi: tianxiIndex,
  };

  for (const [key, entry] of Object.entries(meta)) {
    stars[indices[key as HoroscopeStarKey]].push({ ...entry, scope });
  }
  return stars;
}
