import rules from './data/star-rules.json';
import {
  BRANCH_META,
  BOSHI_12_STARS,
  CHANGSHENG_12_STARS,
  EARTHLY_BRANCHES,
  FIVE_ELEMENTS_CLASS_VALUE,
  HEAVENLY_STEMS,
  HOROSCOPE_STAR_META,
  JIANGQIAN_12_STARS,
  SUIQIAN_12_STARS_DEFAULT,
  SUIQIAN_12_STARS_ZHONGZHOU,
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
import {
  getChangQuIndex,
  getChangQuIndexByStem,
  getKuiYueIndex,
  getLuYangTuoMaIndex,
  getZuoYouIndex,
} from './stars';
import type {
  DayDivideMode,
  EarthlyBranch,
  FiveElementsClass,
  GenderLabel,
  HeavenlyStem,
  KuiYueMode,
  LeapMonthMode,
  ScopeName,
  ShangShiMode,
  StarType,
  ZiweiAlgorithm,
  ZiweiStar,
} from './types';

type TrineStart = Record<'horse' | 'fire' | 'bell' | 'canopy' | 'peach' | 'general', EarthlyBranch> & { robbery: number };
const trineStarts = rules.trineStarts as readonly TrineStart[];
const trineStart = (branch: EarthlyBranch) => trineStarts[EARTHLY_BRANCHES.indexOf(branch) % 4];
const branchAt = (table: readonly string[], index: number) => earthlyBranchToPalaceIndex(table[index] as EarthlyBranch);

function createEmptyBuckets(): ZiweiStar[][] {
  return Array.from({ length: 12 }, () => []);
}

export function getLuanXiIndex(yearBranch: EarthlyBranch) {
  const hongluanIndex = fixIndex(earthlyBranchToPalaceIndex('卯') - EARTHLY_BRANCHES.indexOf(yearBranch));
  const tianxiIndex = fixIndex(hongluanIndex + 6);
  return { hongluanIndex, tianxiIndex };
}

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
  const stars = createEmptyBuckets();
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

  // 旬空：同阴阳年支者为正旬空，异阴阳者为副旬空。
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

  // 截空（截路/空亡）按年干五虎遁对应地支，并依年干阴阳分正空（同阴阳）与傍空（异阴阳）。
  const jielu = branchAt(rules.jieluBranches, stemIndex % 5);
  const kongwang = branchAt(rules.kongwangBranches, stemIndex % 5);
  if (algorithm === 'default') {
    const [jieluTarget, kongwangTarget] = stemIndex % 2 === 0 ? [jielu, kongwang] : [kongwang, jielu];
    add(jieluTarget, '截路');
    add(kongwangTarget, '空亡');
  } else {
    if (algorithm !== 'beipai') add(params.suiqian12.indexOf('龙德'), '龙德');
    add(stemIndex % 2 === 0 ? jielu : kongwang, '截空');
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
  const stars = createEmptyBuckets();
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

export const DECADAL_HOROSCOPE_STAR_NAMES = [
  '运禄', '运羊', '运陀', '运魁', '运钺', '运昌', '运曲', '运马',
] as const;

export const YEARLY_HOROSCOPE_STAR_NAMES = [
  '流禄', '流羊', '流陀', '流魁', '流钺', '流昌', '流曲', '流马', '流鸾', '流喜',
] as const;

const DECADAL_STAR_SET = new Set<string>(DECADAL_HOROSCOPE_STAR_NAMES);
const YEARLY_STAR_SET = new Set<string>(YEARLY_HOROSCOPE_STAR_NAMES);

export interface HoroscopeStarEntry {
  name: string;
  index: number;
  branch: string;
  natalPalace: string;
  scopePalace: string;
  basis?: string;
}

/** 从运限十二宫星曜桶中按公认次序提取结构化运曜（大限）或流曜（流年）。 */
export function collectScopeHoroscopeStarEntries(
  palaces: readonly { index: number; name: string; earthlyBranch: string }[],
  layer: { earthlyBranch: string; palaceNames: readonly string[]; stars?: ReadonlyArray<ReadonlyArray<Pick<ZiweiStar, 'name'>>> },
  scope: 'decadal' | 'yearly',
): HoroscopeStarEntry[] {
  if (!layer.stars || layer.stars.length !== 12) return [];
  const order = scope === 'decadal' ? DECADAL_HOROSCOPE_STAR_NAMES : YEARLY_HOROSCOPE_STAR_NAMES;
  const allowSet = scope === 'decadal' ? DECADAL_STAR_SET : YEARLY_STAR_SET;
  const orderRank = new Map<string, number>(order.map((name, idx) => [name, idx]));
  const entries: HoroscopeStarEntry[] = [];

  for (let i = 0; i < 12; i++) {
    const palace = palaces[i];
    if (!palace) continue;
    const scopePalace = layer.palaceNames[i] ?? '';
    for (const star of layer.stars[i] ?? []) {
      if (!allowSet.has(star.name)) continue;
      entries.push({
        name: star.name,
        index: i,
        branch: palace.earthlyBranch,
        natalPalace: palace.name,
        scopePalace,
        ...(scope === 'decadal' && star.name === '运马'
          ? { basis: `按大限地支${layer.earthlyBranch}三合驿马` }
          : {}),
      });
    }
  }
  return entries.sort((a, b) => (orderRank.get(a.name) ?? 99) - (orderRank.get(b.name) ?? 99));
}

/** 格式化运曜/流曜为紧凑按宫聚合串（如：巳(疾)流禄/午(财)流羊流曲）。 */
export function formatHoroscopeStarEntries(entries: readonly HoroscopeStarEntry[]): string {
  if (!entries.length) return '无';
  const grouped = new Map<number, { branch: string; natal: string; names: string[] }>();
  for (const entry of entries) {
    const bucket = grouped.get(entry.index) ?? {
      branch: entry.branch,
      natal: entry.natalPalace.replace(/宫$/, ''),
      names: [],
    };
    bucket.names.push(entry.name);
    grouped.set(entry.index, bucket);
  }
  return [...grouped.values()]
    .map((g) => `${g.branch}(${g.natal})${g.names.join('')}`)
    .join('/');
}
