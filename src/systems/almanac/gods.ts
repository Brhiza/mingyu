import { inputError } from '../../core/domain-error-base';
import { positiveOneBased } from '../shared/cyclic-count';
import reference from './data/gods-reference.json';
import { SolarDay, SolarTime } from 'tyme4ts';
import { getSolarTermTime, getSolarYmdHmsPillars } from '../calendar';
import { getBranchIndex, getSixtyCycleIndex, getStemIndex } from '../ganzhi-foundation';
import { getBaseDayGods, getGodLuck } from './rules';

export type AlmanacGodSource = 'xiejibianfang' | 'tongshu-folk';

export interface AlmanacGodEntry {
  name: string;
  luck: '吉' | '凶';
  source?: AlmanacGodSource;
  adjacentTerm?: string;
}

const stemRules = Object.entries(reference.stemRules);
const branchRules = Object.entries(reference.branchRules);
const SHIE_DABAI_DAYS = new Set(reference.SHIE_DABAI_DAYS);
const SANIANG_SHA_DAYS = new Set(reference.SANIANG_SHA_DAYS);
const YANG_GONG_JI_DAYS = new Set(reference.YANG_GONG_JI_DAYS);

/** 民俗常见忌日神煞（十恶大败、三娘煞、杨公忌）。 */
export function collectFolkTabooGods(lunarMonth: number, lunarDay: number, dayGanZhi: string): AlmanacGodEntry[] {
  const items: AlmanacGodEntry[] = [];
  if (SHIE_DABAI_DAYS.has(dayGanZhi)) items.push({ name: '十恶大败', luck: '凶', source: 'tongshu-folk' });
  if (SANIANG_SHA_DAYS.has(lunarDay)) items.push({ name: '三娘煞', luck: '凶', source: 'tongshu-folk' });
  if (lunarMonth > 0 && YANG_GONG_JI_DAYS.has(`${lunarMonth}-${lunarDay}`)) items.push({ name: '杨公忌', luck: '凶', source: 'tongshu-folk' });
  return items;
}

const FOLK_TABOO_GOD_NAMES = new Set(reference.FOLK_TABOO_GOD_NAMES);

/** 区分《协纪辨方书》正统值日神煞与民间通书补充忌神，默认全量返回，供流派分层展示。 */
export function classifyAlmanacGodSource(name: string): 'xiejibianfang' | 'tongshu-folk' {
  return FOLK_TABOO_GOD_NAMES.has(name) ? 'tongshu-folk' : 'xiejibianfang';
}

/** 黄历神煞按月日干支自研规则表与修正起例计算；不用于判定现实结果。 */
export function getAlmanacDayGods(monthGanZhi: string, dayGanZhi: string): AlmanacGodEntry[] {
  const monthBranchIndex = getBranchIndex(monthGanZhi[1]);
  if (monthBranchIndex < 0) throw new Error(`月柱无效：${monthGanZhi}`);
  const monthIndex = (monthBranchIndex - 2 + 12) % 12;
  const dayIndex = getSixtyCycleIndex(dayGanZhi);
  const dayStem = dayGanZhi[0];
  const dayBranch = dayGanZhi[1];
  const dayBranchIndex = getBranchIndex(dayBranch);
  const matches: Record<string, boolean> = {};
  for (const [name, stems] of stemRules) {
    const match = stems[monthIndex];
    matches[name] = match === dayStem || match === dayBranch;
  }
  for (const [name, branches] of branchRules) matches[name] = branches[monthIndex] === dayBranch;
  Object.assign(matches, {
    月厌: dayBranchIndex === (22 - monthIndex) % 12,
    六合: (13 - monthBranchIndex) % 12 === dayBranchIndex,
    五合: '寅卯'.includes(dayBranch),
    除神: '申酉'.includes(dayBranch),
    五虚: reference.fiveVoid[Math.floor(monthIndex / 3)].includes(dayBranch),
    鸣吠: dayBranch === '酉' || ('午申'.includes(dayBranch) && '甲丙庚壬'.includes(dayStem)),
    鸣吠对: ('子' === dayBranch && '丙庚壬'.includes(dayStem)) ||
      ('寅' === dayBranch && '甲丙庚壬'.includes(dayStem)) || ('卯' === dayBranch && '乙丁辛癸'.includes(dayStem)),
    月刑: dayBranch === '巳子辰申午丑寅酉未亥卯戌'[monthIndex],
    天恩: dayIndex < 5 || (dayIndex >= 15 && dayIndex < 20) || (dayIndex >= 45 && dayIndex < 50),
    不将: reference.nonGeneralStems[monthIndex].includes(dayStem) && (dayBranchIndex + monthIndex + 1) % 12 < 5,
    大会: reference.assembly[monthIndex] === dayGanZhi,
    阳破阴冲: (monthIndex === 5 && dayGanZhi === '癸丑') || (monthIndex === 11 && dayGanZhi === '丁未'),
    八专: reference.eightSpecial.includes(dayGanZhi),
    重日: '巳亥'.includes(dayBranch),
    // 四离交由下方精确节气前一日补算；阳错阴冲/成日/解除在基础表为噪声占位或建除冲突项，显式屏蔽。
    四离: false, 阳错阴冲: false, 成日: false, 解除: false,
    孤辰: reference.solitude[monthIndex].includes(dayGanZhi),
  });
  const gods = getBaseDayGods(monthIndex, dayGanZhi).filter(
    (god) => !Object.hasOwn(matches, god.name) || matches[god.name],
  );
  for (const [name, matched] of Object.entries(matches)) {
    if (matched && !gods.some((god) => god.name === name)) {
      gods.push({ name, luck: getGodLuck(name) });
    }
  }
  return gods;
}

/** 日期查询以中国标准时间正午取月令；土王用事取四立前十八日。 */
export function readAlmanacReference(
  solarDay: SolarDay,
  referenceTime = SolarTime.fromYmdHms(solarDay.getYear(), solarDay.getMonth(), solarDay.getDay(), 12, 0, 0),
  jieAt?: Parameters<typeof getSolarYmdHmsPillars>[6],
) {
  if (referenceTime.getSolarDay().toString() !== solarDay.toString()) {
    throw inputError('黄历参考时刻与查询日期必须是同一天。', 'referenceTime');
  }
  const pillars = getSolarYmdHmsPillars(solarDay.getYear(), solarDay.getMonth(), solarDay.getDay(),
    referenceTime.getHour(), referenceTime.getMinute(), referenceTime.getSecond(), jieAt);
  const { month, day, year } = pillars;
  const fromTerm = referenceTime.getTerm(), dayTerm = solarDay.getTerm();
  const seasonTerm = fromTerm.next(positiveOneBased(27 - fromTerm.getIndex(), 6));
  const seconds = getSolarTermTime(seasonTerm).subtract(referenceTime);
  const season = Math.floor(((getBranchIndex(month[1]) + 10) % 12) / 3);
  const earthActive = seconds > 0 && seconds <= 18 * 86400;
  const motherBranch = day[1];
  const gods = getAlmanacDayGods(month, day).filter((god) => god.name !== '母仓');
  if (reference.motherBranches[season].includes(motherBranch) || (earthActive && '巳午'.includes(motherBranch))) {
    gods.push({ name: '母仓', luck: '吉' });
  }
  if (earthActive && !gods.some((god) => god.name === '土王用事')) {
    gods.push({ name: '土王用事', luck: '凶', source: 'xiejibianfang' });
  }
  for (const [name, offset] of [['四离', 0], ['四绝', 3]] as const) {
    const next = dayTerm.next(positiveOneBased(24 + offset - dayTerm.getIndex(), 6));
    if (getSolarTermTime(next).getSolarDay().subtract(solarDay) === 1 && !gods.some((god) => god.name === name)) {
      gods.push({ name, luck: '凶', adjacentTerm: next.getName() });
    }
  }
  const stem = getStemIndex(year[0]) % 5, branch = getBranchIndex(year[1]);
  const dayStem = day[0], dayBranch = getBranchIndex(day[1]);
  const annual = [
    { name: '岁破', luck: '凶', applies: dayBranch === (branch + 6) % 12 },
    { name: '岁德', luck: '吉', applies: dayStem === reference.yearVirtue[stem] },
    { name: '岁德合', luck: '吉', applies: dayStem === reference.yearVirtueCombination[stem] },
  ] as const;
  for (const { name, luck, applies } of annual) {
    if (applies && !gods.some((god) => god.name === name)) gods.push({ name, luck });
  }
  return { pillars, gods };
}

/** 历表只取值日神煞，通书民俗另由择日与运势日表合并。 */
export function getAlmanacSolarDayGods(solarDay: SolarDay, referenceTime?: SolarTime): AlmanacGodEntry[] {
  return readAlmanacReference(solarDay, referenceTime).gods;
}

const MAJOR_TABOO_GODS = new Set(reference.MAJOR_TABOO_GODS);
const EARTHWORK_KEYWORD_RE = /动土|修造|起基|破土|竖柱|上梁|盖屋|修坟|安葬/u;

export interface AlmanacTabooEntry {
  name: string;
  appliesTo: '全部事项' | '动土修造';
  source: '四离四绝' | '主要大煞';
  strength: '明确限制' | '条件提示';
  basis: string;
}

/** 当前核心避忌适用于各预设与自定义事项，民俗大煞在标准初筛中按条件提示；土王用事仅对动土/修造类事项提示或限制。 */
export function assessAlmanacTaboos(
  gods: readonly AlmanacGodEntry[],
  strict: boolean,
  keywords?: readonly string[],
): AlmanacTabooEntry[] {
  const isEarthwork = Boolean(keywords?.some((keyword) => EARTHWORK_KEYWORD_RE.test(keyword)));
  const result: AlmanacTabooEntry[] = [];
  for (const god of gods) {
    if (god.luck !== '凶') continue;
    if (god.name === '土王用事') {
      if (isEarthwork) {
        result.push({
          name: god.name,
          appliesTo: '动土修造',
          source: '主要大煞',
          strength: strict ? '明确限制' : '条件提示',
          basis: '四立前十八日土旺，动土修造宜慎',
        });
      }
      continue;
    }
    if (!MAJOR_TABOO_GODS.has(god.name)) continue;
    const seasonal = god.name === '四离' || god.name === '四绝';
    const source = seasonal ? '四离四绝' : '主要大煞';
    const strength = seasonal || strict ? '明确限制' : '条件提示';
    const tradition = god.source ?? classifyAlmanacGodSource(god.name);
    const basis = god.adjacentTerm ? `${god.adjacentTerm}前一日`
      : tradition === 'tongshu-folk' ? '通书民俗避忌' : '协纪择日神煞';
    result.push({ name: god.name, appliesTo: '全部事项', source, strength, basis });
  }
  return result;
}
