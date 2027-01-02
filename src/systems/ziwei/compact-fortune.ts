import { sanitizeMinorRomanceWording } from '../minor-guard';
import { natalCivilDay } from '../shared/natal-age';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import { annualYearsForCivilScope, requestedCivilMonthsNote } from '../bazi/fortune-compact';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { getLunarDayForSolarDate } from '../lunar-calendar';
import { parseSolarDate } from './calendar';
import type { CivilDateParts } from '../shared/civil-time';
import { requestedZiweiDays, ziweiAgeWindows, ziweiAnnualPeriods, type ZiweiPromptFlow } from './horoscope-range';
import { restoreZiweiFlowChart } from './horoscope-sampler';
import { annualAgeParts, formatBeijingInterval, personalFlowScope } from '../shared/flow-window';
import { ziweiDailyText } from '../daily-range';
import type { ZiweiCalculationOptions, ZiweiExactData } from '../ziwei';
import { resolveOppositePalaceIndex } from './palace-utils';
import { getLuYangTuoMaIndex, getMutagensByStem, getPalaceNames } from './stars';
import type { EarthlyBranch, HeavenlyStem } from './types';

const lunarBirthYearCache = new Map<string, number>();
function getCachedLunarBirthYear(effectiveDate: string): number {
  let year = lunarBirthYearCache.get(effectiveDate);
  if (year === undefined) {
    year = getLunarDayForSolarDate(parseSolarDate(effectiveDate)).getYear();
    if (lunarBirthYearCache.size >= 256) lunarBirthYearCache.delete(lunarBirthYearCache.keys().next().value!);
    lunarBirthYearCache.set(effectiveDate, year);
  }
  return year;
}

export interface ZiweiPromptFlowRuntime {
  resolveCompactReference: (data: ZiweiExactData, refTs: number, confirmedAt?: number) => Promise<ZiweiPromptFlow | undefined>;
  formatRequestedFlowMonths: typeof import('./flow-months').formatRequestedFlowMonths;
}

export async function buildCompactZiweiFortuneBlock(
  data: ZiweiExactData,
  question: string,
  includeDecadal: boolean,
  runtime: ZiweiPromptFlowRuntime,
  refTs: number,
  ref: CivilDateParts,
  flow?: ZiweiPromptFlow,
  calcOptions?: ZiweiCalculationOptions,
  isMinor = false,
): Promise<string> {
  const palaces = data.natal.palaces;
  if (!palaces.length || !palaces.every((p) => Array.isArray(p.decadal?.range) && p.decadal.range.length === 2 && p.decadal.range[0] > 0)) {
    return '';
  }
  const { effectiveDate } = data.basis;
  const currentNominalAge = flow?.nominalAge;
  const rawRefYear = ref.year;
  const refYear = flow?.year ?? rawRefYear;
  const civilBirthYear = natalCivilDay(data.basis.utcDateTime, data.input.birth).year;
  const birthYear = data.basis.rules.ageDivide === 'birthday'
    ? civilBirthYear
    : getCachedLunarBirthYear(effectiveDate);
  const preparedFlow = flow ? restoreZiweiFlowChart(data) : undefined;

  const starPalaceMap = new Map<string, string>();
  const starPalaceIndexMap = new Map<string, number>();
  for (const p of palaces) {
    for (const s of [...p.majorStars, ...p.minorStars]) {
      starPalaceMap.set(s.name, p.name);
      starPalaceIndexMap.set(s.name, p.index);
    }
  }
  const lines: string[] = [];
  const palacesByBranch = new Map(palaces.map((palace) => [palace.earthlyBranch, palace]));
  const luYangTuoNote = (stem: HeavenlyStem, branch: EarthlyBranch, prefix: '大' | '流') => {
    const { luIndex, yangIndex, tuoIndex } = getLuYangTuoMaIndex(stem, branch);
    const place = (index: number) => `${palaces[index].earthlyBranch}(${palaces[index].name})`;
    return `${prefix}禄${place(luIndex)}/${prefix}羊${place(yangIndex)}/${prefix}陀${place(tuoIndex)}`;
  };
  let currentDecadalBlock = '';
  let currentDecadalPalace: (typeof palaces)[number] | undefined;
  const firstAge = Math.min(...palaces.map((p) => p.decadal.range[0]));
  const cycleShift = currentNominalAge && currentNominalAge >= firstAge ? Math.floor((currentNominalAge - firstAge) / 120) * 120 : 0;
  const sortedPalaces = [...palaces].sort((a, b) => a.decadal.range[0] - b.decadal.range[0]);
  const shifted = (p: typeof palaces[number]) => p.decadal.range.map((age) => age + cycleShift);
  if (includeDecadal && flow?.kind === 'childhood') {
    const p = palaces[flow.decadal.index]!;
    lines.push(`当前童限：虚岁${currentNominalAge}岁·本命${p.name}${p.heavenlyStem}${p.earthlyBranch}（未起大限）`);
  }
  if (includeDecadal) {
    const currentIdx = flow?.kind === 'decadal' ? sortedPalaces.findIndex((p) => p.index === flow.decadal.index) : -1;
    if (currentIdx >= 0) currentDecadalPalace = sortedPalaces[currentIdx];
    const currentBounds = currentDecadalPalace ? shifted(currentDecadalPalace) : undefined;
    const currentSpans = currentBounds && flow ? await ziweiAgeWindows(data, flow.validFrom, [currentBounds[0]], false, birthYear,
      currentBounds[1] - currentBounds[0] + 1, preparedFlow?.clock) : [];
    const decadalLine = sortedPalaces
      .map((p) => {
        const [start, end] = shifted(p);
        const isCurrent = p === currentDecadalPalace;
        const dMut = isCurrent ? getMutagensByStem(p.heavenlyStem as HeavenlyStem, data.basis.rules.mutagenSchool) : undefined;
        const yearSpan = isCurrent && currentSpans.length
          ? `${data.basis.rules.ageDivide === 'birthday' ? '公历生日' : '农历正月初一'}换岁，${currentSpans.map(formatBeijingInterval).join('、')}${birthYear + end > 2500 ? '（仅列至2500年末）' : ''}` : '';
        const jiOppIdx = dMut?.[3] && starPalaceIndexMap.has(dMut[3])
          ? resolveOppositePalaceIndex(starPalaceIndexMap.get(dMut[3])!)
          : -1;
        const jiOppName = jiOppIdx >= 0 ? palaces[jiOppIdx]?.name : '';
        const decSelfClash = jiOppIdx === p.index ? '·大限命宫自冲' : '';
        const jiSuffix = jiOppName ? `(冲本${jiOppName}${decSelfClash})` : '';
        const mutPart = dMut && dMut[0] && dMut[1] && dMut[2] && dMut[3]
          ? `禄${dMut[0]}@${starPalaceMap.get(dMut[0]) ?? ''}/权${dMut[1]}@${starPalaceMap.get(dMut[1]) ?? ''}/科${dMut[2]}@${starPalaceMap.get(dMut[2]) ?? ''}/忌${dMut[3]}@${starPalaceMap.get(dMut[3]) ?? ''}${jiSuffix}`
          : dMut && dMut[0] && dMut[3]
            ? `禄${dMut[0]}${starPalaceMap.get(dMut[0]) ? `@${starPalaceMap.get(dMut[0])}` : ''}/忌${dMut[3]}${starPalaceMap.get(dMut[3]) ? `@${starPalaceMap.get(dMut[3])}` : ''}${jiSuffix}`
            : '';
        const lyt = isCurrent ? luYangTuoNote(p.heavenlyStem as HeavenlyStem, p.earthlyBranch as EarthlyBranch, '大') : '';
        const bracketContent = [yearSpan, mutPart, lyt].filter(Boolean).join('·');
        const dTag = bracketContent ? `[${bracketContent}]` : '';
        return `${p.name}${p.heavenlyStem}${p.earthlyBranch}(${start}-${end}${isCurrent ? '·当前' : ''})${dTag}`;
      })
      .join('｜');
    lines.push(`大限：${decadalLine}`);
    if ((currentIdx >= 1 || (currentIdx === 0 && cycleShift > 0)) && currentDecadalPalace) {
      const prevDec = sortedPalaces.at(currentIdx - 1)!;
      const prevAges = shifted(prevDec).map(age => age - (currentIdx === 0 ? 120 : 0));
      const [curStart] = shifted(currentDecadalPalace);
      if (currentNominalAge !== undefined && currentNominalAge <= curStart + 1) {
        lines.push(`大限交脱提示：虚岁${currentNominalAge}岁正值前限${prevDec.name}${prevDec.heavenlyStem}${prevDec.earthlyBranch}(${prevAges.join('-')}岁)→现限${currentDecadalPalace.name}${currentDecadalPalace.heavenlyStem}${currentDecadalPalace.earthlyBranch}(${shifted(currentDecadalPalace).join('-')}岁)交脱期（紫微大限以虚岁计，本盘按${data.basis.rules.ageDivide === 'birthday' ? '公历生日' : '农历正月初一'}换岁；交脱前后一年兼参前限余气）。`);
      }
    }
    if (currentDecadalPalace) {
      const decNames = getPalaceNames(currentDecadalPalace.index);
      const focusDecTargets = ['官禄', '财帛', '夫妻', '迁移', '田宅', '福德', '疾厄', '仆役', '父母', '兄弟', '子女'] as const;
      const decMapParts = focusDecTargets.flatMap((role) => {
        const idx = decNames.indexOf(role);
        const np = idx >= 0 ? palaces[idx] : undefined;
        return np ? [`大${role.slice(0, 1)}→本${np.name}${np.earthlyBranch}`] : [];
      });
      if (decMapParts.length) {
        currentDecadalBlock = `\n\n【当前大限十二宫(${currentDecadalPalace.name}${currentDecadalPalace.heavenlyStem}${currentDecadalPalace.earthlyBranch})】\n${decMapParts.join('、')}`;
      }
    }
  }

  const scopeBirthYear = civilBirthYear;
  // 紫微大限逐 120 岁循环，能排至 2500 年。超出具体生日上界的年龄仍由 ziweiAgeWindows 排除。
  const yearRange = { minYear: 1900, maxYear: 2500, maximumAge: Math.max(100, 2500 - birthYear + 1) };
  const firstDay = natalCivilDay(flow?.validFrom ?? data.basis.utcDateTime, data.input.birth);
  const civilScope = personalFlowScope(
    inferFortuneScope(question, rawRefYear, ref, scopeBirthYear, calcOptions?.timingMode, yearRange),
    firstDay, '出生地',
  );
  if (civilScope.calendarPeriods) {
    if (!civilScope.calendarPeriods.ranges.length) return civilScope.calendarPeriods.note;
    lines.push(`${civilScope.calendarPeriods.note}流月按出生地民用日期裁剪，排盘换月仍依所选规则，流年仅作整年背景。`);
  }
  if (civilScope.granularity === 'natal') return '';
  const requestedMonths = requestedCivilMonthsNote(civilScope);
  if (requestedMonths) lines.push(requestedMonths);
  if (civilScope.springFestival) {
    lines.push(`问期：${civilScope.reason}。春节以排盘日正月初一为界，流年仍依所选换年法，仅作整年背景。`);
  }
  const ages = civilScope.explicitAges ?? [];
  const fullAge = civilScope.explicitAgeSystem === 'fullYears';
  const ageSpans = flow && ages.length ? await ziweiAgeWindows(data, flow.validFrom, ages, fullAge, birthYear, 1, preparedFlow?.clock) : [];
  if (ages.length) {
    const rule = fullAge ? '周岁按出生地公历生日' : data.basis.rules.ageDivide === 'birthday' ? '虚岁按出生地公历生日' : '虚岁按排盘钟农历正月初一';
    lines.push(`${civilScope.reason}，${rule}换岁，与本盘流年及大限取交集。`);
    if (ages.some(age => !ageSpans.some(s => s.age === age))) lines.push('未能定位或超出排盘范围的年龄不作推断。');
  }
  const years = new Set(ages.length ? civilScope.explicitYears : annualYearsForCivilScope(civilScope, refYear, yearRange.maxYear));
  // 按每段已经排出的年柱补足年界另一侧，不把目标日的公历年误当成其流年。
  const daily = await requestedZiweiDays(data, civilScope.dates, flow?.validFrom, civilScope.springFestival, year => years.add(year), preparedFlow);
  const requestedYears = [...years].sort((a, b) => a - b);
  const targetYears = requestedYears.filter(year => !flow || year >= flow.firstFlowYear);
  const dayTokens = civilScope.dates.flatMap((d, index) => {
    const rows = daily[index];
    return rows?.length ? [`${d.year}/${d.month}/${d.day}：${rows.map(ziweiDailyText).join('、')}`] : [];
  });
  const months = civilScope.months.filter(m => m.year * 100 + m.month >= firstDay.year * 100 + firstDay.month);
  if (requestedYears.length !== targetYears.length || dayTokens.length !== civilScope.dates.length || months.length !== civilScope.months.length) {
    lines.push('已略去出生前的流运及没有有效区间的日期，出生所在年、月、日只论出生后时段。');
  }
  // 岁窗可能跨两个流年界，如正月初一先于立春、下一年又在立春后。
  const periodYears = [...new Set([...targetYears, ...ageSpans.flatMap(s => [s.year - 1, s.year, s.year + 1])])].sort((a, b) => a - b);
  const periods = flow ? await ziweiAnnualPeriods(data, flow.validFrom, periodYears, preparedFlow) : [];
  const ageLabels = ageSpans.map(s => ({ ...s, ageLabel: `${s.age}${fullAge ? '周岁' : '虚岁'}` }));
  const yearlyParts = periodYears.flatMap<{ year: number; span: string; limit?: typeof periods[number] }>(year => {
    const wholeYear = targetYears.includes(year);
    const matches = periods.filter(item => item.year === year).flatMap(period => annualAgeParts(period, ageLabels, wholeYear));
    if (!matches.length) return wholeYear ? [{ year, span: '' }] : [];
    return matches.map(limit => ({
      year, limit, span: limit.ageLabel || matches.length > 1 || limit.startTimestamp === flow?.validFrom || year === 2500
        ? limit.ageLabel + formatBeijingInterval(limit) : '',
    }));
  });
  const splitYearlyBullets = yearlyParts.length > 3;
  const yearlyItems = yearlyParts.map(({ year, limit, span }) => {
    const ganZhi = getYearSixtyCycle(year);
    const stem = ganZhi[0] as HeavenlyStem;
    const branch = ganZhi[1];
    const targetPalace = palacesByBranch.get(branch as EarthlyBranch);
    const annualPalaceNames = targetPalace ? getPalaceNames(targetPalace.index) : undefined;
    const mutagens = getMutagensByStem(stem, data.basis.rules.mutagenSchool);
    const [lu = '', quan = '', ke = '', ji = ''] = mutagens;
    const fmtPlace = (natalName: string, flowName: string) => flowName ? `本${natalName}·流${flowName}` : natalName;
    const placeOf = (star: string) => {
      const idx = starPalaceIndexMap.get(star);
      const nat = starPalaceMap.get(star) ?? '';
      const flow = idx !== undefined && annualPalaceNames ? annualPalaceNames[idx] ?? '' : '';
      return { idx, nat, flow };
    };
    const luP = placeOf(lu);
    const quanP = placeOf(quan);
    const keP = placeOf(ke);
    const jiP = placeOf(ji);
    const jiOppIdx = jiP.idx !== undefined ? resolveOppositePalaceIndex(jiP.idx) : undefined;
    const jiOppNatal = jiOppIdx !== undefined ? palaces[jiOppIdx]?.name ?? '' : '';
    const palHint = luP.nat && jiP.nat ? `[${fmtPlace(luP.nat, luP.flow)}/${fmtPlace(jiP.nat, jiP.flow)}]` : '';
    const quanKe = [
      quan && `权${quan}${quanP.nat ? '@本' + quanP.nat : ''}`,
      ke && `科${ke}${keP.nat ? '@本' + keP.nat : ''}`,
    ].filter(Boolean).join('/');
    const jiOppText = jiOppNatal ? `·忌冲本${jiOppNatal}` : '';
    const sihua = lu && ji ? `·禄${lu}/忌${ji}${palHint}${quanKe ? '·' + quanKe : ''}${jiOppText}` : '';
    const limitPalace = limit && palaces.find(p => p.index === limit.index);
    const yearDecadalPalace = limit?.kind === 'decadal' ? limitPalace : undefined;
    const decMutagens = yearDecadalPalace
      ? getMutagensByStem(yearDecadalPalace.heavenlyStem as HeavenlyStem, data.basis.rules.mutagenSchool)
      : undefined;
    const decJiOppIdx = decMutagens?.[3] && starPalaceIndexMap.has(decMutagens[3])
      ? resolveOppositePalaceIndex(starPalaceIndexMap.get(decMutagens[3])!)
      : -1;
    const decLuStar = decMutagens?.[0] ?? '';
    const decJiStar = decMutagens?.[3] ?? '';
    const hitByDecJi = Boolean(targetPalace && decJiOppIdx === targetPalace.index);
    const sameAsDecadal = Boolean(yearDecadalPalace && targetPalace && yearDecadalPalace.index === targetPalace.index);
    const sameStarDecLuYearJi = Boolean(decLuStar && ji && decLuStar === ji);
    const sameStarDecJiYearLu = Boolean(decJiStar && lu && decJiStar === lu);
    const battleNote = sameStarDecLuYearJi
      ? `·⚠️大限${decLuStar}禄×流年${ji}忌同星交战`
      : sameStarDecJiYearLu
        ? `·⚠️大限${decJiStar}忌×流年${lu}禄同星交战`
        : '';
    const palacePart = `${targetPalace ? `落${targetPalace.name}${branch}` : `落${branch}宫`}${sameAsDecadal ? '·岁限同宫' : ''}${hitByDecJi ? `·⚠️大限忌冲${year}流命` : ''}${battleNote}`;
    const yLyt = luYangTuoNote(stem, branch as EarthlyBranch, '流');
    const limitLabel = limitPalace ? `·${yearDecadalPalace ? '大限' : '童限'}叠本${limitPalace.name}${limitPalace.earthlyBranch}` : '';
    return `${year}${ganZhi}${span}(${palacePart}${limitLabel}${sihua}${yLyt ? `·${yLyt}` : ''})`;
  });
  const singleYearLine = `流年：${yearlyItems.join('｜')}`;
  if (yearlyItems.length) lines.push(splitYearlyBullets || singleYearLine.length > 350 ? `流年：\n${yearlyItems.map((item) => `- ${item}`).join('\n')}` : singleYearLine);

  const subParts: string[] = [];
  const flowMonths = await runtime.formatRequestedFlowMonths(data, months, refTs, {
    validFrom: flow?.validFrom, prepared: preparedFlow, springFestival: civilScope.springFestival, calendarPeriods: civilScope.calendarPeriods,
  });
  if (flowMonths) lines.push(`参考流月：\n${flowMonths}`);
  if (dayTokens.length > 0) {
    if (dayTokens.length > 8) {
      if (subParts.length > 0) {
        lines.push(subParts.join('；'));
        subParts.length = 0;
      }
      const rows: string[] = [];
      for (let i = 0; i < dayTokens.length; i += 3) {
        rows.push(dayTokens.slice(i, i + 3).join('｜'));
      }
      lines.push(`参考流日（出生地民用日期，按排盘钟分段，共${dayTokens.length}天）：\n${rows.join('\n')}`);
    } else {
      subParts.push(`参考流日（出生地民用日期，按排盘钟分段）：${dayTokens.join('｜')}`);
    }
  }
  if (subParts.length > 0) lines.push(subParts.join('；'));
  const output = `【运限动态与流年四化（压平精要）】\n${lines.join('\n')}${currentDecadalBlock}`;
  return isMinor ? sanitizeMinorRomanceWording(output.replace(/大夫|流夫/g, '互动位')) : output;
}
