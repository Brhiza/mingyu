import { inputError } from '../core/domain-error-base';
import { fillTemplate } from './shared/declarative';
import copy from './data/xiaoliuren-interpretation.json';

import tables from './data/xiaoliuren.json';
import { makeSnapshotTimeBasis } from '../prompt/reprompt/snapshot-verifier';
import { SolarTime } from 'tyme4ts';
import { trueSolarTime } from './astronomy/true-solar';
import { buildTrueSolarTimeContext } from './shared/divination-clock';
import { getProlepticGregorianDaySixtyCycle, getSeasonState, getSolarTermPillarsAt, getVoidBranches } from './calendar';
import { BRANCH_WUXING, getHourSixtyCycle, tryGetElementRelation } from './ganzhi-foundation';
import { getLunarDayAt } from './lunar-calendar';
import { getCivilDateTimeAtFixedOffset, shiftUtcTimestampByTimezone } from './shared/civil-time';
import type { z } from 'zod';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { evaluateXiaoliurenSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';
import { buildXiaoliurenTopicFocusBlock } from './xiaoliuren/topic-focus';
import { XIAOLIUREN_REFERENCE_CLASSICS, selectXiaoliurenClassics } from './classics/xiaoliuren';
import { formatClassicExcerpts, formatReferenceClassics } from './classics/types';
import { beijingLunarDateDiscrepancy } from './birth-time';
import { resolveXiaoliurenZiHourMode } from './defaults';
import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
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
  const numbers = settings?.numbers;
  if (numbers && numbers.some((n) => !Number.isInteger(n) || n < 1)) {
    throw inputError('三数起课须提供三个正整数。', 'xiaoliuren.numbers');
  }
  const useTrueSolar =
    settings?.timeStandard === 'true-solar' && settings.longitude !== undefined;
  const correction = useTrueSolar ? trueSolarTime(instant, settings.longitude!) : undefined;
  const effectiveTimestamp = correction?.effectiveTimestamp ?? instant.getTime();
  const wall = getCivilDateTimeAtFixedOffset(new Date(effectiveTimestamp));
  const { hour } = wall;
  const lateZi = hour === 23;
  const dayTimestamp = ziHourMode === '23:00' && lateZi ? shiftUtcTimestampByTimezone(effectiveTimestamp, 1) : effectiveTimestamp;
  const dayWall = getCivilDateTimeAtFixedOffset(new Date(dayTimestamp));
  const lunar = getLunarDayAt(dayTimestamp);
  const { year, month } = getSolarTermPillarsAt(instant.getTime());
  const pillars = {
    year, month,
    // 晚子时干按五鼠遁取次日子干，零点换日只约束农历日及日柱。
    day: getProlepticGregorianDaySixtyCycle({ ...dayWall, hour: 12 }),
    hour: getHourSixtyCycle(getProlepticGregorianDaySixtyCycle(wall), hour),
  };
  const lunarMonth = Math.abs(lunar.getMonth());
  const lunarDay = lunar.getDay();
  const isLeapMonth = lunar.getMonth() < 0;
  const usesNextMonth = isLeapMonth && (leapMonthMode === 'next' || (leapMonthMode === 'split-15' && lunarDay > 15));
  const effectiveMonth = lunarMonth + Number(usesNextMonth);
  const hourIndex = Math.floor((hour + 1) / 2);
  const hourNumber = (hourIndex % 12) + 1;
  const offset = rule === 'duoneng' ? 1 : 0;
  const [monthSteps, daySteps, hourSteps] = (numbers ?? [effectiveMonth, lunarDay, hourNumber]).map(BigInt);
  const monthCount = monthSteps;
  const dayCount = monthSteps + daySteps - 1n + BigInt(offset);
  const hourCount = monthSteps + daySteps + hourSteps - 2n + BigInt(offset);
  const dayBoundaryPrefix = correction ? `真太阳时（经度 ${correction.longitude.toFixed(2)}°）· ` : '';
  const dayBoundary = `${dayBoundaryPrefix}${ziHourMode === '23:00' ? '东八区晚子时（23:00）换日' : '东八区民用日零点换日'}`;
  const leapMonthRule = copy.leapMonthRule[leapMonthMode];
  const exactCount = (count: bigint) => count <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(count) : count.toString();
  const calculation = {
    lunarMonth, lunarDay, hourNumber,
    monthCount: exactCount(monthCount), dayCount: exactCount(dayCount), hourCount: exactCount(hourCount),
    monthPalaceIndex: Number((monthCount - 1n) % 6n),
    dayPalaceIndex: Number((dayCount - 1n) % 6n),
    hourPalaceIndex: Number((hourCount - 1n) % 6n),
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
        source: copy.source[rule],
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
          `${dayBoundary}，${leapMonthRule}；晚子时干按次日日干起子。`,
          '通行掌诀与隔宫起日（《多能鄙事》口径）起日口径不同，不能混用。',
          '歌诀与三宫体用生克为传统分类模型，应结合问题选取句义，不能直接当作现实必然事件。',
          ...(beijingLunarDateDiscrepancy(effectiveTimestamp) ? [beijingLunarDateDiscrepancy(effectiveTimestamp)!] : []),
        ],
        interpretationOrder: [...copy.interpretationOrder],
      };
    })(),
  };
}

export { createData as createXiaoliurenData, buildPrompt as buildXiaoliurenPrompt };
export type { Data as XiaoliurenData };

export function calculateXiaoliuren(input: Input, now: string) {
  const data = createData(new Date(input.divinationTime ?? now), input.xiaoliuren?.rule ?? 'common', input.xiaoliuren);
  const effectiveTs = data.timeContext
    ? Math.floor((data.timestamp + data.timeContext.totalCorrectionMinutes * 60_000) / 1000) * 1000
    : data.timestamp;
  const summary = {
    title: '小六壬起课结果',
    tags: [`起课口径：${data.ruleLabel}`, `占得宫：${data.primary.name}`, `时辰：${data.hourLabel}`],
    lines: [`顺数轨迹：月宫${data.sequence.month.name}；日宫${data.sequence.day.name}；时宫${data.primary.name}`, `${data.calculation.dayBoundary}；${data.calculation.leapMonthRule}`, ...(beijingLunarDateDiscrepancy(effectiveTs) ? [beijingLunarDateDiscrepancy(effectiveTs)!] : [])],
  };
  return { timeBasis: makeSnapshotTimeBasis(now, input.divinationTime, '起盘时间无效。').timeBasis, data, summary, prompt: buildPrompt(data, input.question, input.prompt, now) };
}

const schoolGuidance = tables.schoolGuidance;

export function promptForXiaoliuren(value: unknown, question: string, options: Input['prompt'], now: string) {
  const data = (value && typeof value === 'object' ? value : undefined) as Data | undefined;
  if (!data || !['common', 'duoneng'].includes(data.rule) || typeof data.timestamp !== 'number' || !Number.isFinite(data.timestamp)) throw snapshotTampered('小六壬盘面缺少起课时间或口径。');
  const settings = xiaoliurenInput.shape.xiaoliuren.parse({
    rule: data.rule,
    ziHourMode: data.ziHourMode,
    leapMonthMode: data.leapMonthMode,
    numbers: data.numbers,
    ...(data.timeContext !== undefined ? { timeStandard: data.timeContext?.standard, longitude: data.timeContext?.longitude } : {}),
  });
  const canonical = createData(new Date(data.timestamp), settings?.rule ?? 'common', settings);
  const fields = ['ruleLabel', 'method', 'methodLabel', 'lunarMonth', 'lunarDay', 'isLeapMonth', 'hourIndex', 'hourLabel', 'ganzhi', 'calculation', 'sequence', 'primary', 'palaceOrder'] as const;
  const matchesTarget = (target: Data) => fields.every((field) => sameJsonValue(data[field], target[field]));
  if (!matchesTarget(canonical)) throw snapshotTampered('小六壬盘面与起课时间或口径不一致。');
  if ((data.ziHourMode ?? '00:00') !== (canonical.ziHourMode ?? '00:00') ||
      (data.leapMonthMode ?? 'same') !== (canonical.leapMonthMode ?? 'same') ||
      !sameJsonValue(data.numbers ?? null, canonical.numbers ?? null)) {
    throw snapshotTampered('小六壬盘面起课设置与重算结果不一致。');
  }
  if (!sameJsonValue(data.timeContext ?? null, canonical.timeContext ?? null)) {
    throw snapshotTampered('小六壬盘面真太阳时口径与起课时间不一致。');
  }
  return buildPrompt(canonical, question, options, now);
}

function buildPrompt(data: Data, question: string, options: Input['prompt'], now: string, includeQuestion = true) {
  const selection = resolvePromptSelection('xiaoliuren', options);
  const schools = formatSchoolGuidance(options?.schools, schoolGuidance, {
    heading: '断法',
    multiNote: '多口径合参：分别依据各口径判断，再比较共同点、分歧与对应盘面依据。',
  });
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        XIAOLIUREN_REFERENCE_CLASSICS,
        (entry) => {
          if (entry.id === 'xiaoliuren-yuxiaji-recursion') {
            const matched = data.rule === 'common' && data.method === 'time';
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
    ? formatClassicExcerpts(selectXiaoliurenClassics(data.primary.name), '典籍片段', { showEmptyNote: true })
    : '';
  const mDetail = data.evidenceAnalysis.palaceDetails.month;
  const hDetail = data.evidenceAnalysis.palaceDetails.hour;
  const dDetail = data.evidenceAnalysis.palaceDetails.day;
  const sanGong = data.evidenceAnalysis.sanGongAnalysis;
  const hourBranch = data.ganzhi.hour.slice(-1);
  const monthBranch = data.ganzhi.month.slice(-1);
  const dayVoids = getVoidBranches(data.ganzhi.day);
  const hourSeason = getSeasonState(hDetail.element, monthBranch);
  const relAnalysis = analyzeXiaoliurenRelations({
    month: data.sequence.month.name as PalaceName,
    day: data.sequence.day.name as PalaceName,
    hour: data.primary.name as PalaceName,
    hourBranch,
  });
  const methodNote = data.numbers ? `起课方式：三数起课（${data.numbers.join('、')}）；` : '';
  const digestLines = buildMethodSituationDigest('xiaoliuren', data, question);
  const solarNote = data.timeContext ? `真太阳时·经度${data.timeContext.longitude}°；` : '';
  const midPalaceLine = data.sequence.day.name !== data.primary.name
    ? `过程宫（日宫${data.sequence.day.name}）：${dDetail.nature}（${data.sequence.day.verse.split('，').slice(0, 2).join('，')}）。`
    : '';
  const voidSeasonLine = `时空旺衰与旬空：${monthBranch}月${data.primary.name}(${hDetail.element})月令${hourSeason}；${dayVoids.includes(hourBranch) ? `用支${hourBranch}时落日旬空（${dayVoids.join('、')}空）` : `日旬空${dayVoids.join('、') || '无'}，用支${hourBranch}不空`}。`;
  const sections = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【占卜资料】\n${methodNote}${solarNote}起课口径：${data.rule === 'duoneng' ? '隔宫起日递推（《多能鄙事》口径）' : '通行掌诀'}；农历${data.isLeapMonth ? '闰' : ''}${data.lunarMonth}月${data.lunarDay}日，${data.hourLabel}；干支：${Object.values(data.ganzhi).join(' ')}。\n月宫（初/起因）：${data.sequence.month.name}（${mDetail.deity}·${mDetail.direction}·${mDetail.yinYang}${mDetail.element}）；日宫（中/过程）：${data.sequence.day.name}（${dDetail.deity}·${dDetail.direction}·${dDetail.yinYang}${dDetail.element}）；时宫（末/主占）：${data.primary.name}（${hDetail.deity}、${hDetail.direction}、${hDetail.yinYang}${hDetail.element}、成数 ${hDetail.numbers.join('/')}）。\n掌诀：${data.primary.verse}`,
    `【三宫与体用生克】\n${relAnalysis.text}\n${voidSeasonLine}${midPalaceLine ? `\n${midPalaceLine}` : ''}`,
    buildXiaoliurenTopicFocusBlock(data, question),
    beijingLunarDateDiscrepancy(data.timeContext ? Math.floor((data.timestamp + data.timeContext.totalCorrectionMinutes * 60_000) / 1000) * 1000 : data.timestamp)
      ? `【历法差异】\n${beijingLunarDateDiscrepancy(data.timeContext ? Math.floor((data.timestamp + data.timeContext.totalCorrectionMinutes * 60_000) / 1000) * 1000 : data.timestamp)}`
      : '',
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
