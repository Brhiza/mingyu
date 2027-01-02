import { inputError } from '../core/domain-error-base';
import { fillTemplate } from './shared/declarative';
import { positiveOneBased } from './shared/cyclic-count';
import { civilShichenIndex, hourBranchIndex } from './shared/shichen';
import copy from './data/xiaoliuren-interpretation.json';

import tables from './data/xiaoliuren.json';
import { makeSnapshotTimeBasis } from '../prompt/reprompt/snapshot-verifier';
import { trueSolarTime } from './astronomy/true-solar';
import { buildTrueSolarTimeContext, divinationLunarDayTimestamp, effectiveDivinationTimestamp } from './shared/divination-clock';
import { getSeasonState, getSolarTermPillarsAt, getVoidBranches } from './calendar';
import { BRANCH_WUXING, LIUCHONG_MAP, tryGetElementRelation } from './ganzhi-foundation';
import { findNearestGanzhiDates, formatNearestGanzhiMatches } from './shared/ganzhi-date-scan';
import { civilDayGanZhi, dayHourFromCivilDay } from './shared/day-cycle';
import { getLunarDayAt } from './lunar-calendar';
import { formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import type { z } from 'zod';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { formatSchoolAlgorithmSection } from './school-algorithms/format';
import { evaluateXiaoliurenSchoolAlgorithms } from './school-algorithms/xiaoliuren';
import { digestXiaoliuren } from './situation-digest/xiaoliuren';
import type { DigestRecord } from './situation-digest/types';
import { buildXiaoliurenTopicFocusBlock } from './xiaoliuren/topic-focus';
import { XIAOLIUREN_REFERENCE_CLASSICS, matchesXiaoliurenClassic, selectXiaoliurenClassics } from './classics/xiaoliuren';
import { formatClassicExcerpts, formatReferenceClassics } from './classics/types';
import { beijingLunarDateDiscrepancy } from './birth-time';
import { resolveXiaoliurenZiHourMode } from './defaults';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import { xiaoliurenInput } from '../schemas/divination';

type Input = z.infer<typeof xiaoliurenInput>;
type Rule = 'common' | 'duoneng';
type Palace = { index: number; name: string; verse: string };
type PalaceName = '大安' | '留连' | '速喜' | '赤口' | '小吉' | '空亡';
type PalaceMetaEntry = {
  deity: string;
  element: string;
  direction: string;
  yinYang: string;
   numbers: readonly number[];
  nature: string;
};
type Data = ReturnType<typeof createData>;
const names = ['大安', '留连', '速喜', '赤口', '小吉', '空亡'] as const;
const palaceMeta: Record<PalaceName, PalaceMetaEntry> = tables.palaceMeta as typeof palaceMeta;
const branchElements: Record<string, string> = BRANCH_WUXING;
function classifyDirectedElementRelation(from: string, to: string) {
  return tryGetElementRelation(from, to) ?? 'unknown';
}

function describeWuxingRelation(aEl: string, bEl: string, aName: string, bName: string) {
  const first = `${aName}（${aEl}）`, second = `${bName}（${bEl}）`;
  return fillTemplate(copy.elementRelation[classifyDirectedElementRelation(aEl, bEl)], { first, second });
}

type XiaoliurenValence = '吉' | '迟滞' | '凶阻';
const palaceValence = tables.palaceValence as Record<PalaceName, XiaoliurenValence>;

export function analyzeXiaoliurenRelations(params: {
  month: PalaceName;
  day: PalaceName;
  hour: PalaceName;
  hourBranch: string;
}) {
  const mMeta = palaceMeta[params.month];
  const dMeta = palaceMeta[params.day];
  const hMeta = palaceMeta[params.hour];
  const hourBranchElement = branchElements[params.hourBranch] ?? '水';

  const [mVal, dVal, hVal] = [params.month, params.day, params.hour].map((name) => palaceValence[name]);
  const favorablePalaces = [mVal, dVal, hVal].map((valence) => valence === '吉' ? '1' : '0').join('');
  const trend = tables.progression[favorablePalaces as keyof typeof tables.progression];

  const repeats: string[] = [];
  if (params.month === params.day && params.day === params.hour) repeats.push(`三宫同落${params.month}（同象叠重）`);
  else {
    if (params.month === params.day) repeats.push(`初/中同落${params.month}`);
    if (params.day === params.hour) repeats.push(`中/末同落${params.day}`);
    if (params.month === params.hour) repeats.push(`初/末同落${params.month}`);
  }

  const yangCount = [mMeta, dMeta, hMeta].filter((m) => m.yinYang === '阳').length;
  const yinYangBalance = tables.yangBalance[yangCount];

  const r1 = classifyDirectedElementRelation(mMeta.element, dMeta.element);
  const r2 = classifyDirectedElementRelation(dMeta.element, hMeta.element);
  const monthToDay = describeWuxingRelation(mMeta.element, dMeta.element, `初宫${params.month}`, `中宫${params.day}`);
  const dayToHour = describeWuxingRelation(dMeta.element, hMeta.element, `中宫${params.day}`, `末宫${params.hour}`);
  const monthToHour = describeWuxingRelation(mMeta.element, hMeta.element, `初宫${params.month}`, `末宫${params.hour}`);

  const represses = (relation: typeof r1) => relation === '克' || relation === '被克';
  const chain = `${represses(r1)},${represses(r2)}` as const;
  const repeating = copy.repeatingChain as Partial<Record<typeof r1, string>>;
  const chainFlow = (r1 === r2 ? repeating[r1] : undefined) ?? copy.mixedChain[chain];
  const { code: tiYongCode, detail: tiYongDetail } = describeTiYong(hMeta.element, hourBranchElement, params.hour, params.hourBranch);

  const innerSupporters: string[] = [];
  const innerRestrainers: string[] = [];
  for (const [label, el] of [
    [`初宫${params.month}`, mMeta.element],
    [`中宫${params.day}`, dMeta.element],
  ] as const) {
    const rel = classifyDirectedElementRelation(el, hMeta.element);
    if (rel === '比和' || rel === '生') {
      innerSupporters.push(`${label}（${el}${rel}）`);
    } else if (rel === '克') {
      innerRestrainers.push(`${label}（${el}克）`);
    }
  }

  const lines = [
    `三宫递进走势：初宫${params.month}（${mVal}）→中宫${params.day}（${dVal}）→末宫${params.hour}（${hVal}），走势定性：${trend}；阴阳配比：${yinYangBalance}${repeats.length ? `；重宫：${repeats.join('、')}` : ''}。`,
    `五行生克：${chainFlow}；初→中：${monthToDay}；中→末：${dayToHour}；初↔末照应：${monthToHour}。`,
    `体用制衡：${tiYongCode}（${tiYongDetail}）；初/中宫对末宫（体）生扶：${innerSupporters.join('、') || '无'}；克制：${innerRestrainers.join('、') || '无'}。`,
  ];

  return {
    trend,
    yinYangBalance,
    repeats,
    chainFlow,
    monthToHour,
    tiYongCode,
    innerSupporters,
    innerRestrainers,
    text: lines.join('\n'),
  };
}

function describeTiYong(tiEl: string, yongEl: string, tiName: string, hourBranch: string) {
  const ti = `时宫${tiName}（${tiEl}）`, yong = `时支${hourBranch}（${yongEl}）`;
  const { code, text } = copy.tiYong[classifyDirectedElementRelation(tiEl, yongEl)];
  return { code, detail: fillTemplate(text, { ti, yong }) };
}

const hours = tables.hours;
// Preserved traditional source material; provenance and variant are shown with each result.
const verses: Record<Rule, readonly string[]> = tables.verses;

function palace(index: number, rule: Rule): Palace {
  return { index, name: names[index], verse: verses[rule][index] };
}

function createData(instant: Date, rule: Rule, settings?: NonNullable<Input['xiaoliuren']>) {
  if (!Number.isFinite(instant.getTime())) throw inputError('起课时间无效。', 'divinationTime');
  const ziHourMode = resolveXiaoliurenZiHourMode(settings?.ziHourMode);
  const leapMonthMode = settings?.leapMonthMode ?? 'same';
  const rawNumbers = settings?.numbers;
  if (rawNumbers && (rawNumbers.length !== 3 || rawNumbers.some((n) => !Number.isSafeInteger(n) || n < 1))) {
    throw inputError('三数起课须提供三个正整数。', 'xiaoliuren.numbers');
  }
  const numbers = rawNumbers ? ([rawNumbers[0]!, rawNumbers[1]!, rawNumbers[2]!] as [number, number, number]) : undefined;
  const useTrueSolar =
    settings?.timeStandard === 'true-solar' && settings.longitude !== undefined;
  const correction = useTrueSolar ? trueSolarTime(instant, settings.longitude!) : undefined;
  const effectiveTimestamp = correction?.effectiveTimestamp ?? instant.getTime();
  const wall = getCivilDateTimeAtFixedOffset(new Date(effectiveTimestamp));
  const { hour } = wall;
  const dayTimestamp = divinationLunarDayTimestamp(effectiveTimestamp, ziHourMode);
  const discrepancy = beijingLunarDateDiscrepancy(dayTimestamp);
  const lunar = getLunarDayAt(dayTimestamp);
  const { year, month } = getSolarTermPillarsAt(instant.getTime());
  const pillars = {
    year, month,
    // 晚子时干按五鼠遁取次日子干，零点换日只约束农历日及日柱。
    ...dayHourFromCivilDay(civilDayGanZhi(wall), hour, ziHourMode, 'next-day'),
  };
  const lunarMonth = Math.abs(lunar.getMonth());
  const lunarDay = lunar.getDay();
  const isLeapMonth = lunar.getMonth() < 0;
  const usesNextMonth = isLeapMonth && (leapMonthMode === 'next' || (leapMonthMode === 'split-15' && lunarDay > 15));
  const effectiveMonth = lunarMonth + Number(usesNextMonth);
  const hourIndex = civilShichenIndex(hour);
  const hourNumber = hourBranchIndex(hour) + 1;
  const offset = rule === 'duoneng' ? 1 : 0;
  const [monthSteps, daySteps, hourSteps] = (numbers ?? [effectiveMonth, lunarDay, hourNumber]).map(BigInt);
  const monthCount = monthSteps;
  const dayCount = monthSteps + daySteps - 1n + BigInt(offset);
  const hourCount = monthSteps + daySteps + hourSteps - 2n + BigInt(offset);
  const dayBoundaryPrefix = correction ? `真太阳时（经度 ${correction.longitude}°）· ` : '东八区';
  const dayBoundary = `${dayBoundaryPrefix}${ziHourMode === '23:00' ? '晚子时（23:00）换日' : '零点换日'}`;
  const leapMonthRule = copy.leapMonthRule[leapMonthMode];
  const exactCount = (count: bigint) => count <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(count) : count.toString();
  const calculation = {
    lunarMonth, lunarDay, hourNumber,
    monthCount: exactCount(monthCount), dayCount: exactCount(dayCount), hourCount: exactCount(hourCount),
    monthPalaceIndex: positiveOneBased(monthCount, 6) - 1,
    dayPalaceIndex: positiveOneBased(dayCount, 6) - 1,
    hourPalaceIndex: positiveOneBased(hourCount, 6) - 1,
    dayBoundary, leapMonthRule,
  };
  return {
    rule, ruleLabel: rule === 'duoneng' ? '隔宫起日（《多能鄙事》口径）' : '通行掌诀',
    method: numbers ? ('numbers' as const) : ('time' as const),
    methodLabel: numbers ? '三数起课' : '时间起课',
    timestamp: instant.getTime(),
    ...(ziHourMode !== '00:00' ? { ziHourMode } : {}),
    ...(leapMonthMode !== 'same' ? { leapMonthMode } : {}),
    ...(numbers ? { numbers } : {}),
    lunarMonth, lunarDay, isLeapMonth, hourIndex, hourLabel: hours[hourIndex],
    ganzhi: pillars,
    calculation,
    sequence: {
      month: palace(calculation.monthPalaceIndex, rule),
      day: palace(calculation.dayPalaceIndex, rule),
      hour: palace(calculation.hourPalaceIndex, rule),
    },
    primary: palace(calculation.hourPalaceIndex, rule),
    palaceOrder: names.map((_, index) => palace(index, rule)),
    ...(correction ? { timeContext: buildTrueSolarTimeContext(correction, instant.getTime()) } : {}),
    evidenceAnalysis: (() => {
      const mName = names[calculation.monthPalaceIndex];
      const dName = names[calculation.dayPalaceIndex];
      const hName = names[calculation.hourPalaceIndex];
      const mMeta = palaceMeta[mName], dMeta = palaceMeta[dName], hMeta = palaceMeta[hName];
      const hourBranch = pillars.hour.slice(-1);
      const hourBranchElement = branchElements[hourBranch] ?? '水';
      const monthToDay = describeWuxingRelation(mMeta.element, dMeta.element, `月宫${mName}`, `日宫${dName}`);
      const dayToHour = describeWuxingRelation(dMeta.element, hMeta.element, `日宫${dName}`, `时宫${hName}`);
      const tiYongRelation = describeTiYong(hMeta.element, hourBranchElement, hName, hourBranch).detail;
      const combinationSummary = `三宫递推（月宫起因${mName}［${mMeta.nature}］→日宫过程${dName}［${dMeta.nature}］→时宫落点${hName}［${hMeta.nature}］）；${monthToDay}，${dayToHour}。`;
      return {
        source: numbers ? `三数起课（${rule === 'common' ? '通行顺数' : '隔宫起日'}，项目报数法）` : copy.source[rule],
        steps: copy.steps.map(({ stage, role, count, index }) => ({
          stage, count: calculation[count as 'monthCount' | 'dayCount' | 'hourCount'],
          index: calculation[index as 'monthPalaceIndex' | 'dayPalaceIndex' | 'hourPalaceIndex'],
          palace: names[calculation[index as 'monthPalaceIndex' | 'dayPalaceIndex' | 'hourPalaceIndex']], role,
        })),
        palaceDetails: {
          month: { name: mName, ...mMeta },
          day: { name: dName, ...dMeta },
          hour: { name: hName, ...hMeta },
        },
        sanGongAnalysis: {
          monthToDay,
          dayToHour,
          hourBranchElement,
          tiYongRelation,
          combinationSummary,
        },
        limitations: [
          '月宫（初/起因）和日宫（中/过程）反映顺数轨迹，时宫（末/结果）是本次主占得宫。',
          `${dayBoundary}，${numbers ? '三数独立取宫，历日仅作背景' : leapMonthRule}；晚子时干按次日日干起子。`,
          '通行掌诀与隔宫起日（《多能鄙事》口径）起日口径不同，不能混用。',
          '歌诀与三宫体用生克为传统分类模型，应结合问题选取句义，不能直接当作现实必然事件。',
          ...(discrepancy ? [discrepancy] : []),
        ],
        interpretationOrder: [...copy.interpretationOrder],
      };
    })(),
  };
}

export { createData as createXiaoliurenData, buildPrompt as buildXiaoliurenPrompt };
export type { Data as XiaoliurenData };

function lunarWarning(data: Data) {
  return beijingLunarDateDiscrepancy(divinationLunarDayTimestamp(effectiveDivinationTimestamp(data), data.ziHourMode ?? '00:00'));
}

export function calculateXiaoliuren(input: Input, now: string) {
  const data = createData(new Date(input.divinationTime ?? now), input.xiaoliuren?.rule ?? 'common', input.xiaoliuren);
  const discrepancy = lunarWarning(data);
  const summary = {
    title: '小六壬起课结果',
    tags: [`起课口径：${data.ruleLabel}`, `占得宫：${data.primary.name}`, `时辰：${data.hourLabel}`],
    lines: [`顺数轨迹：月宫${data.sequence.month.name}；日宫${data.sequence.day.name}；时宫${data.primary.name}`, `${data.calculation.dayBoundary}；${data.numbers ? '三数独立取宫，历日仅作背景' : data.calculation.leapMonthRule}`, ...(discrepancy ? [discrepancy] : [])],
  };
  return { timeBasis: makeSnapshotTimeBasis(now, input.divinationTime, '起盘时间无效。').timeBasis, data, summary, prompt: buildPrompt(data, input.question, input.prompt) };
}

const schoolGuidance = tables.schoolGuidance;

export function promptForXiaoliuren(value: unknown, question: string, options: Input['prompt'], _now: string) {
  const data = (value && typeof value === 'object' ? value : undefined) as (Data & { pointSnapshotTime?: unknown }) | undefined;
  if (!data || !['common', 'duoneng'].includes(data.rule) || typeof data.timestamp !== 'number' || !Number.isFinite(data.timestamp)) throw snapshotTampered('小六壬盘面缺少起课时间或口径。');
  const settings = xiaoliurenInput.shape.xiaoliuren.parse({
    rule: data.rule,
    ziHourMode: data.ziHourMode,
    leapMonthMode: data.leapMonthMode,
    numbers: data.numbers,
    ...(data.timeContext !== undefined ? { timeStandard: data.timeContext?.standard, longitude: data.timeContext?.longitude } : {}),
  });
  const canonical = createData(new Date(data.timestamp), settings?.rule ?? 'common', settings);
  const { pointSnapshotTime: _time, ...chart } = data;
  assertSavedSnapshotMatch(chart, canonical, '小六壬盘面与起课时间或口径不一致。');
  return buildPrompt(canonical, question, options);
}

function buildPrompt(data: Data, question: string, options: Input['prompt'], includeQuestion = true) {
  const selection = resolvePromptSelection('xiaoliuren', options);
  const schools = formatSchoolGuidance(options?.schools, data.numbers ? {
    ...schoolGuidance,
    shunshu: '六宫顺数法：按所报三数及本盘起日口径复核三宫，以所得时宫回答问题。日历与时支不参与报数顺推。',
  } : schoolGuidance, {
    heading: '断法',
    multiNote: '多口径合参：分别依据各口径判断，再比较共同点、分歧与对应盘面依据。',
  });
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        XIAOLIUREN_REFERENCE_CLASSICS,
        (entry) => {
          if (entry.id === 'xiaoliuren-yuxiaji-recursion') {
            const matched = matchesXiaoliurenClassic(data);
            return {
              matched,
              matchedCondition: `本次为通行掌诀（common）农历时间起课（${data.isLeapMonth ? '闰' : ''}${data.lunarMonth}月${data.lunarDay}日${data.hourLabel}），月宫${data.sequence.month.name}→日宫${data.sequence.day.name}→时宫${data.primary.name}`,
            };
          }
          return false;
        },
        '经典依据',
        {
          emptyNote: copy.classicsEmptyNote[data.rule],
        },
      )
    : '';
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(selectXiaoliurenClassics(data.primary.name, data), '典籍片段')
    : '';
  const mDetail = data.evidenceAnalysis.palaceDetails.month;
  const hDetail = data.evidenceAnalysis.palaceDetails.hour;
  const dDetail = data.evidenceAnalysis.palaceDetails.day;
  const hourBranch = data.ganzhi.hour.slice(-1);
  const monthBranch = data.ganzhi.month.slice(-1);
  const dayVoids = getVoidBranches(data.ganzhi.day);
  const monthSeason = getSeasonState(mDetail.element, monthBranch);
  const daySeason = getSeasonState(dDetail.element, monthBranch);
  const hourSeason = getSeasonState(hDetail.element, monthBranch);
  const effTs = effectiveDivinationTimestamp(data);
  const isHourVoid = dayVoids.includes(hourBranch);
  const hourClash = LIUCHONG_MAP[hourBranch as keyof typeof LIUCHONG_MAP];
  const ziHourMode = data.ziHourMode ?? '00:00';
  const hourFillNear = isHourVoid
    ? formatNearestGanzhiMatches(findNearestGanzhiDates(effTs, { branches: [hourBranch], requireNextXun: true, dayGanZhi: data.ganzhi.day, ziHourMode, maxDays: 30, limit: 1 }))
    : '';
  const hourClashNear = isHourVoid && hourClash
    ? formatNearestGanzhiMatches(findNearestGanzhiDates(effTs, { branches: [hourClash], ziHourMode, maxDays: 30, limit: 1 }))
    : '';
  const voidNearNote = [hourFillNear && `填实${hourFillNear}`, hourClashNear && `冲实${hourClashNear}`].filter(Boolean).join('、');
  const relAnalysis = analyzeXiaoliurenRelations({
    month: data.sequence.month.name as PalaceName,
    day: data.sequence.day.name as PalaceName,
    hour: data.primary.name as PalaceName,
    hourBranch,
  });
  const methodNote = data.numbers ? `起课方式：三数起课（${data.numbers.join('、')}）；` : '';
  const digestLines = digestXiaoliuren(data as unknown as DigestRecord);
  const discrepancy = lunarWarning(data);
  const wall = getCivilDateTimeAtFixedOffset(new Date(effTs));
  const clock = `${data.timeContext ? '真太阳钟表' : '北京时间'} ${formatCivilDateTime(wall).replace('T', ' ')}`;
  const lateZi = wall.hour === 23 && (data.ziHourMode ?? '00:00') === '00:00' ? '；晚子时干取次日' : '';
  const steps = [data.calculation.monthCount, data.calculation.dayCount, data.calculation.hourCount];
  const solarNote = `${data.calculation.dayBoundary}；${data.numbers ? '三数独立取宫，历日仅作背景' : data.calculation.leapMonthRule}；`;
  const midPalaceLine = data.sequence.day.name !== data.primary.name
    ? `过程宫（日宫${data.sequence.day.name}）：${dDetail.nature}（${data.sequence.day.verse.split('，').slice(0, 2).join('，')}）。`
    : '';
  const voidSeasonLine = `时空旺衰与旬空：${monthBranch}月·月宫${data.sequence.month.name}(${mDetail.element}${monthSeason})、日宫${data.sequence.day.name}(${dDetail.element}${daySeason})、时宫${data.primary.name}(${hDetail.element}${hourSeason})；${isHourVoid ? `用支${hourBranch}时落日旬空（${dayVoids.join('、')}空${voidNearNote ? `；最近${voidNearNote}` : ''}）` : `日旬空${dayVoids.join('、') || '无'}，用支${hourBranch}不空`}。`;
  const sections = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【占卜资料】\n${clock}${lateZi}；${methodNote}${solarNote}起课口径：${data.rule === 'duoneng' ? '隔宫起日递推（《多能鄙事》口径）' : '通行掌诀'}；农历${data.isLeapMonth ? '闰' : ''}${data.lunarMonth}月${data.lunarDay}日，${data.hourLabel}；干支：${[data.ganzhi.year, data.ganzhi.month, data.ganzhi.day, data.ganzhi.hour].join(' ')}。\n月、日、时宫累计步数：${steps.join(' → ')}（从大安起一，六宫循环）。\n月宫（初/起因）：${data.sequence.month.name}（${mDetail.deity}·${mDetail.direction}·${mDetail.yinYang}${mDetail.element}）；日宫（中/过程）：${data.sequence.day.name}（${dDetail.deity}·${dDetail.direction}·${dDetail.yinYang}${dDetail.element}）；时宫（末/主占）：${data.primary.name}（${hDetail.deity}、${hDetail.direction}、${hDetail.yinYang}${hDetail.element}、成数 ${hDetail.numbers.join('/')}）。\n掌诀：${data.primary.verse}`,
    `【三宫与体用生克】\n${relAnalysis.text}\n${voidSeasonLine}${midPalaceLine ? `\n${midPalaceLine}` : ''}`,
    buildXiaoliurenTopicFocusBlock({ ...data, timestamp: effTs, timezoneOffsetMinutes: 480, ziHourMode }, question, selection?.focusTopic),
    discrepancy ? `【历法差异】\n${discrepancy}` : '',
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateXiaoliurenSchoolAlgorithms(data, options?.schools)),
    schools,
    classics,
    classicExcerpts,
    includeQuestion ? `【问题】\n${question}` : '',
  ].filter(Boolean);
  const user = sections.join('\n\n');
  return { text: user };
}
