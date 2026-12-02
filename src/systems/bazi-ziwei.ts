import type { z } from 'zod';
import type { baziZiweiIndependentInput } from '../schema';
import type { RuntimeContext } from '../runtime-context';
import { calculateBaziIndependentData, projectLegacyBaziFortune } from './bazi';
import { calculateUnknownBaziTime, resolveUnknownBaziSegments } from './bazi/unknown-time';
import { resolveBaziDayHour } from './bazi/pillars';
import { resolveBaziRules } from './defaults';
import { sameJsonValue } from '../json-value';
import { sameSavedBaziData } from './bazi/natal-facts';
import { calculateZiweiIndependentData, formatZiweiStarLabel, legacyZiweiSnapshotOptions, type ZiweiCalculationOptions, type ZiweiExactData, selectZiweiClassicsForPalaces } from './ziwei';
import { birthSolarDateLineDays, correctBirthClock, isChinaHistoricalDstZone, chinaDstAdvisoryText, legacyChinaDstAdvisoryText, legacyUnwrappedBirthClock, isLunarDateDiscrepancyWarning } from './birth-time';
import { civilDateTimeToUtcTimestamp, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './huangji/civil-time';
import { buildZiweiAstrolabe, buildZiweiHoroscope } from './ziwei/chart';
import { dedupeExcerpts, formatClassicExcerpts, selectBaziClassics } from './classics';
import { baziSchools } from './bazi/prompt-options';
import { summarizeClimate } from './bazi/climate';
import { summarizeClimateDecision } from './bazi/climate-decision';
import { summarizeUsefulStrategy } from './bazi/useful-strategy';
import { formatUsefulGod } from './bazi/useful-god';
import { formatPatternEvidence } from './bazi/pattern-evidence';
import { formatFortuneShensha } from './bazi/fortune-shensha';
import { formatBaziShensha, formatBaziShenshaHits, partitionBaziShensha } from './bazi/shensha';
import { formatNatalFlying, formatScopeMutagens, locateScopeMutagens } from './ziwei-flying';
import { evaluateBaziZiweiCorroboration, evaluateBaziZiweiTiming, formatCorroborationSection, formatCrossSystemBalanceSection, type BaziZiweiCorroborationResult } from './bazi-ziwei-corroboration';
import { assertAlignedBaziZiweiCharts } from './bazi-ziwei-alignment';
import { buildMethodSituationDigest } from './situation-digest';
import { DomainError } from '../domain-error';

type Input = z.infer<typeof baziZiweiIndependentInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'referenceTime' | 'ziweiRules' | 'prompt'>;
export const baziZiweiThemes = [
  { id: 'overview', label: '命局总纲', pillars: ['year', 'month', 'day', 'hour'], palaces: ['命宫', '福德', '迁移'] },
  { id: 'character', label: '性情与能力', pillars: ['month', 'day', 'hour'], palaces: ['命宫', '福德'] },
  { id: 'career', label: '事业与发展', pillars: ['month', 'day', 'hour'], palaces: ['官禄', '命宫', '迁移', '财帛'] },
  { id: 'wealth', label: '财帛与资源', pillars: ['month', 'day', 'hour'], palaces: ['财帛', '田宅', '官禄'] },
  { id: 'relationships', label: '感情与关系', pillars: ['day', 'hour'], palaces: ['夫妻', '福德', '命宫'] },
  { id: 'family', label: '家庭与六亲', pillars: ['year', 'month', 'day', 'hour'], palaces: ['父母', '兄弟', '子女', '田宅'] },
  { id: 'wellbeing', label: '身心与健康', pillars: ['month', 'day', 'hour'], palaces: ['疾厄', '福德', '命宫'] },
  { id: 'mobility', label: '迁移与环境', pillars: ['year', 'month', 'day'], palaces: ['迁移', '田宅', '官禄'] },
  { id: 'inner-world', label: '内在状态', pillars: ['month', 'day', 'hour'], palaces: ['福德', '命宫'] },
  { id: 'timing', label: '大运与流年', pillars: ['year', 'month', 'day', 'hour'], palaces: ['命宫', '官禄', '财帛'] },
] as const;
type Position = 'year' | 'month' | 'day' | 'hour';
const labels: Record<Position, string> = { year: '年', month: '月', day: '日', hour: '时' };
const ziweiSchools = { sanhe: '三合：核对命身宫与三方四正所列星曜及吉煞成败。', feixing: '飞星：核对本命宫干化星、落宫与离心/向心自化，以及已列运限四化落点（逐宫运限飞化按本命宫干映射参断）。', sihua: '四化：分别核对生年和所列运限的四化及我宫/他宫归属。', zhongzhou: '中州：核对对宫借星、双星组合、邻宫夹辅与运限流曜。' } as const;

type UnwrappedClock = {
  wall: ReturnType<typeof getCivilDateTimeAtFixedOffset>;
  correction: NonNullable<Awaited<ReturnType<typeof correctBirthClock>>['correction']>;
};
type UnwrappedExactClock = UnwrappedClock & {
  birth: Source['birth'];
  originalBaziBasis: NonNullable<Awaited<ReturnType<typeof calculateBaziIndependentData>>['chart']>['basis'];
  originalZiwei: ZiweiExactData;
};

function hasDateLineReference(ziwei: ZiweiExactData, longitude: number) {
  return Boolean(ziwei.reference && birthSolarDateLineDays(longitude, ziwei.reference.timezone));
}

async function unwrappedZiweiReference(ziwei: ZiweiExactData, original: ZiweiExactData, natalWall: UnwrappedClock['wall'], options?: ZiweiCalculationOptions): Promise<ZiweiExactData['reference']> {
  const { reference } = original;
  if (!reference) return null;
  const { utcTimestamp, timezone, localDateTime, lunarDateWarning } = reference;
  const { birth, gender } = original.input;
  const birthTimestamp = Date.parse(original.basis.utcDateTime);
  const corrected = legacyUnwrappedBirthClock(await correctBirthClock({ ...birth, ...natalWall }, { utcTimestamp, timezone }));
  const wall = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), timezone);
  const timeIndex = Math.floor((wall.hour + 1) / 2);
  const { rules, timeIndex: birthIndex } = ziwei.basis;
  const mutagenTable = options?.legacyQuanshu && rules.mutagenSchool === 'quanshu' ? 'legacy-quanshu' : rules.mutagenSchool;
  const chart = buildZiweiAstrolabe({ solarDate: natalWall, timeIndex: birthIndex, gender, rules,
    solarTermTimestamp: birthTimestamp, mutagenTable, legacyPrimaryVoidOnly: options?.legacyPrimaryVoidOnly });
  const horoscope = buildZiweiHoroscope(chart, wall, timeIndex, {
    solarTermTimestamp: utcTimestamp, mutagenTable,
    birthCivilDate: getCivilDateTimeAtFixedOffset(new Date(birthTimestamp), original.basis.timezone),
    referenceCivilDate: getCivilDateTimeAtFixedOffset(new Date(utcTimestamp), timezone),
  });
  const layers = Object.fromEntries((['decadal', 'yearly', 'monthly', 'daily', 'hourly', 'age'] as const).map((scope) => {
    const { index, name, heavenlyStem, earthlyBranch, palaceNames, mutagen, stars } = horoscope[scope];
    return [scope, { index, name, heavenlyStem, earthlyBranch, palaceNames, mutagen,
      mutagenPlacements: locateScopeMutagens(ziwei.natal.palaces, horoscope[scope]),
      ...(scope === 'age' ? { nominalAge: horoscope.age.nominalAge } : {}),
      ...(stars ? { stars: stars.map((group) => group.map(({ name, type, scope, brightness, mutagen }) => ({
        name, type, scope, ...(brightness ? { brightness } : {}), ...(mutagen ? { mutagen } : {}),
      }))) } : {}) }];
  })) as typeof reference.layers;
  return { utcTimestamp, timezone, localDateTime, timeIndex,
    calculationIndex: rules.dayDivide === 'current' && timeIndex === 12 ? 0 : timeIndex,
    lunarDate: horoscope.lunarDate, layers, decadalPeriod: { kind: horoscope.decadal.kind, range: horoscope.decadal.range },
    monthLabel: horoscope.monthly.monthLabel, ...(lunarDateWarning ? { lunarDateWarning } : {}) };
}

async function restoreUnwrappedZiweiClock(ziwei: ZiweiExactData, original: ZiweiExactData, clock: UnwrappedClock, options?: ZiweiCalculationOptions): Promise<ZiweiExactData> {
  const reference = await unwrappedZiweiReference(ziwei, original, clock.wall, options);
  return { ...ziwei, input: original.input,
    basis: { ...ziwei.basis, timezone: original.basis.timezone, localDateTime: original.basis.localDateTime, trueSolarCorrection: clock.correction },
    reference, limitations: [...new Set([...ziwei.limitations, ...(reference?.lunarDateWarning ? [reference.lunarDateWarning] : [])])] };
}

async function calculateData(input: Source, context?: RuntimeContext, options?: ZiweiCalculationOptions, unwrapped?: UnwrappedExactClock) {
  const source = { birth: input.birth, gender: input.gender, ...(input.referenceTime ? { referenceTime: input.referenceTime } : {}), ...(input.ziweiRules ? { ziweiRules: input.ziweiRules } : {}), ...(input.prompt ? { prompt: input.prompt } : {}) };
  const birth = unwrapped?.birth ?? source.birth;
  const exact = birth.clock.kind === 'exact';
  let bazi = await calculateBaziIndependentData({ birth, gender: source.gender, ...(exact && source.referenceTime ? { referenceTime: source.referenceTime } : {}) }, context, false, undefined, options);
  let ziwei = await calculateZiweiIndependentData({ birth, gender: source.gender, referenceTime: unwrapped ? undefined : source.referenceTime, rules: source.ziweiRules }, undefined, undefined, undefined, options);
  if (unwrapped && source.birth.clock.kind === 'exact' && bazi.chart && !('unknown' in ziwei)) {
    const { originalBaziBasis, originalZiwei, correction, wall } = unwrapped;
    bazi = { ...bazi, input: { ...bazi.input, birth: source.birth },
      chart: { ...bazi.chart, input: { ...source.birth, clock: source.birth.clock },
        basis: { ...originalBaziBasis, calculationClock: wall, trueSolar: correction } } };
    ziwei = await restoreUnwrappedZiweiClock(ziwei, originalZiwei, unwrapped, options);
  }
  return assembleData(source, bazi, ziwei);
}

function assembleData(source: Source, bazi: Awaited<ReturnType<typeof calculateBaziIndependentData>>, ziwei: Awaited<ReturnType<typeof calculateZiweiIndependentData>>) {
  const alignment = assertAlignedBaziZiweiCharts(bazi, ziwei);
  const calendarWarnings = ('unknown' in ziwei ? ziwei.unknown.candidates.flatMap((item) => item.chart.limitations) : ziwei.limitations).filter(isLunarDateDiscrepancyWarning);
  let corroboration: BaziZiweiCorroborationResult | undefined;
  if (alignment.kind === 'exact' && bazi.chart && !('unknown' in ziwei)) {
    corroboration = evaluateBaziZiweiCorroboration(bazi.chart, ziwei, evaluateBaziZiweiTiming(bazi, ziwei));
  } else if (alignment.kind === 'candidates' && source.prompt?.candidateIndex !== undefined && bazi.unknown && 'unknown' in ziwei) {
    const chosen = alignment.candidates[source.prompt.candidateIndex];
    if (chosen) corroboration = evaluateBaziZiweiCorroboration(bazi.unknown.segments[chosen.baziIndex], ziwei.unknown.candidates[chosen.ziweiIndex].chart);
  }
  return { input: source, charts: { bazi, ziwei }, alignment, ...(corroboration ? { corroboration } : {}), themes: structuredClone(baziZiweiThemes),
    limitations: ['两套体系共用真实出生瞬时，但干支、历法与时区分界口径可能不同，不能强行认定结果相同。', '八字旺衰、化气、曲直、从儿及普通格局成败为所列条件模型；紫微本命宫干四化、本命格局及所列运限四化落点均已展开，跨层逐宫飞化按本命宫干映射参断。', '不确定出生时只比较真实时间有交集的候选；八字精确起运和岁运未计算，候选首秒不是确定出生时刻。', '跨体系并列证据不等于独立验证或对现实结果的保证。', ...new Set(calendarWarnings)] };
}
type Data = Awaited<ReturnType<typeof calculateData>>;

function unwrappedSnapshotClock(source: Source, saved: Partial<Data> | null, expected: Data): UnwrappedExactClock | undefined {
  const basis = expected.charts.bazi.chart?.basis;
  const ziwei = expected.charts.ziwei;
  const savedBazi = saved?.charts?.bazi?.chart?.basis;
  const savedZiwei = saved?.charts?.ziwei;
  if (source.birth.clock.kind !== 'exact' || !basis?.trueSolar || 'unknown' in ziwei || !savedZiwei || typeof savedZiwei !== 'object' || 'unknown' in savedZiwei
    || savedBazi?.utcTimestamp !== basis.utcTimestamp || savedZiwei.basis?.utcDateTime !== ziwei.basis.utcDateTime) return;
  const dateLineDays = birthSolarDateLineDays(basis.trueSolar.longitude, basis.timezone);
  if (!dateLineDays) return;
  const timestamp = civilDateTimeToUtcTimestamp(basis.calculationClock, basis.timezone);
  const legacy = legacyUnwrappedBirthClock({ timestamp, correction: basis.trueSolar, dateLineDays });
  const wall = getCivilDateTimeAtFixedOffset(new Date(legacy.timestamp), basis.timezone);
  if (!legacy.correction || !sameJsonValue(savedBazi.calculationClock, wall)
    || !sameJsonValue(savedBazi.trueSolar, legacy.correction, 1e-9)
    || savedZiwei.basis.correctedLocalDateTime !== formatCivilDateTime(wall)
    || !sameJsonValue(savedZiwei.basis.trueSolarCorrection, legacy.correction, 1e-9)) return;
  // Resolve the same UTC instant at a fixed offset that leaves the apparent solar date unwrapped.
  // Both engines use that solar date for natal facts; the result carries the original civil metadata.
  const birth = unwrappedExactBirth(basis.utcTimestamp, basis.trueSolar.longitude, dateLineDays);
  return { birth, wall, correction: legacy.correction, originalBaziBasis: basis, originalZiwei: ziwei };
}

function unwrappedExactBirth(timestamp: number, longitude: number, dateLineDays: number) {
  const timezone = dateLineDays > 0 ? 11 : -8;
  const { year, month, day, hour, minute, second } = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
  return { year, month, day, clock: { kind: 'exact' as const, hour, minute, second }, timezone, timeStandard: 'true-solar' as const, longitude };
}

function unwrappedCandidateWalls(saved: Partial<Data> | null, expected: Data) {
  const { ziwei } = expected.charts;
  const { longitude, timeStandard } = expected.input.birth;
  const savedZiwei = saved?.charts?.ziwei;
  if (timeStandard !== 'true-solar' || longitude === undefined || !('unknown' in ziwei)
    || !savedZiwei || typeof savedZiwei !== 'object' || !('unknown' in savedZiwei)) return;
  const archived = savedZiwei.unknown?.candidates;
  const { candidates } = ziwei.unknown;
  if (!Array.isArray(archived) || archived.length !== candidates.length) return;
  let changed = false;
  const walls = candidates.map(({ chart, correctedStart, timezone }) => {
    const days = birthSolarDateLineDays(longitude, timezone);
    changed ||= Boolean(days) || hasDateLineReference(chart, longitude);
    if (!days) return correctedStart;
    const timestamp = civilDateTimeToUtcTimestamp(correctedStart, timezone) - days * 86_400_000;
    return getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
  });
  if (changed && walls.every((wall, index) => sameJsonValue(wall, archived[index]?.correctedStart))) return walls;
}

async function replayUnwrappedCandidates(expected: Data, walls: NonNullable<ReturnType<typeof unwrappedCandidateWalls>>,
  context?: RuntimeContext, options?: ZiweiCalculationOptions) {
  const { input: source, charts: { bazi, ziwei } } = expected;
  if (!bazi.unknown || !('unknown' in ziwei)) return;
  const rules = resolveBaziRules();
  const birth = bazi.unknown.input;
  const prepared = await resolveUnknownBaziSegments(birth, rules);
  const longitude = source.birth.longitude!;
  // Unwrapping shifts the day within each offset interval. The UTC, term and hour boundaries stay put.
  for (const state of prepared.states) {
    if (!birthSolarDateLineDays(longitude, state.timezone)) continue;
    const solar = legacyUnwrappedBirthClock(await correctBirthClock({ ...source.birth, ...state.localStart }, {
      utcTimestamp: state.startTimestamp, timezone: state.timezone,
    }));
    const wall = getCivilDateTimeAtFixedOffset(new Date(solar.timestamp), state.timezone);
    state.names = { ...state.names, ...resolveBaziDayHour(wall, rules) };
  }
  const unknown = await calculateUnknownBaziTime(birth, source.gender, context?.staticDataset, rules, prepared);
  const candidates = await Promise.all(ziwei.unknown.candidates.map(async (candidate, index) => {
    const { startTimestamp, chart: original } = candidate;
    const timezone = original.basis.timezone;
    const wall = walls[index];
    const days = birthSolarDateLineDays(longitude, timezone);
    const legacy = legacyUnwrappedBirthClock(await correctBirthClock({ ...source.birth, ...candidate.localStart }, { utcTimestamp: startTimestamp, timezone }));
    const birth = days ? unwrappedExactBirth(startTimestamp, longitude, days) : original.input.birth;
    const chart = await calculateZiweiIndependentData({ ...original.input, birth, referenceTime: undefined },
      undefined, undefined, undefined, options);
    if ('unknown' in chart || !legacy.correction) throw new Error('紫微出生候选缺少精确排盘钟表。');
    return { ...candidate, correctedStart: wall, chart: await restoreUnwrappedZiweiClock(chart, original, { wall, correction: legacy.correction }, options) };
  }));
  const possible = {
    soulBranch: [...new Set(candidates.map(({ chart }) => chart.natal.soulBranch))],
    bodyBranch: [...new Set(candidates.map(({ chart }) => chart.natal.bodyBranch))],
    fiveElementsClass: [...new Set(candidates.map(({ chart }) => chart.natal.fiveElementsClass))],
  };
  return assembleData(source, { ...bazi, unknown }, { ...ziwei, unknown: { ...ziwei.unknown, candidates, possible } });
}

async function replayUnwrappedReference(expected: Data, options?: ZiweiCalculationOptions) {
  const { input, charts: { bazi, ziwei } } = expected;
  if ('unknown' in ziwei || !bazi.chart) return;
  const { birth } = ziwei.input;
  if (birth.clock.kind !== 'exact') return;
  const { timezone } = ziwei.basis;
  const utcTimestamp = Date.parse(ziwei.basis.utcDateTime);
  const corrected = await correctBirthClock({ ...birth, ...birth.clock }, { utcTimestamp, timezone });
  const natalWall = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), timezone);
  const reference = await unwrappedZiweiReference(ziwei, ziwei, natalWall, options);
  return assembleData(input, bazi, { ...ziwei, reference });
}

export function resolveBaziZiweiCandidate(alignment: Data['alignment'], index: number | undefined) {
  if (index === undefined) return undefined;
  const invalid = (message: string) => new DomainError('INPUT_VALIDATION_ERROR', message, { path: 'prompt.candidateIndex' });
  if (alignment.kind === 'exact') throw invalid('精确出生不接受候选索引。');
  const candidate = alignment.candidates[index];
  if (!candidate) throw invalid('合参出生候选索引超出范围。');
  return candidate;
}

function render(data: Data, question: string, options?: Input['prompt']) {
  const { bazi, ziwei } = data.charts, selected = options?.candidateIndex;
  resolveBaziZiweiCandidate(data.alignment, selected);
  const topic = options?.topic, chosenThemes = topic ? baziZiweiThemes.filter((item) => item.id === topic) : baziZiweiThemes;
  const detail = options?.detailLevel ?? 'standard';
  const view = (index?: number) => {
    if (data.alignment.kind === 'exact') {
      if (!bazi.chart || 'unknown' in ziwei) throw new Error('合参缺少精确盘面。');
      return { pillars: bazi.chart.pillars, natalFacts: bazi.chart.natalFacts, shensha: bazi.chart.shensha, strength: bazi.chart.strength, ordinaryPattern: bazi.chart.ordinaryPattern, transformation: bazi.chart.transformation, quzhi: bazi.chart.quzhi, conger: bazi.chart.conger, patternOverview: bazi.chart.patternOverview, patternEvidence: bazi.chart.patternEvidence, usefulBaseline: bazi.chart.usefulBaseline, climate: bazi.chart.climate, climateDecision: bazi.chart.climateDecision, usefulStrategy: bazi.chart.usefulStrategy, usefulGod: bazi.chart.usefulGod, monthCommander: bazi.chart.monthCommander, ziwei: ziwei.natal, ziweiReference: ziwei.reference, baziLocated: bazi.located };
    }
    const item = data.alignment.candidates[index!];
    if (!bazi.unknown || !('unknown' in ziwei)) throw new Error('合参缺少出生候选。');
    const bz = bazi.unknown.segments[item.baziIndex], zw = ziwei.unknown.candidates[item.ziweiIndex].chart;
    return { pillars: bz.pillars, natalFacts: bz.natalFacts, shensha: bz.shensha, strength: bz.strength, ordinaryPattern: bz.ordinaryPattern, transformation: bz.transformation, quzhi: bz.quzhi, conger: bz.conger, patternOverview: bz.patternOverview, patternEvidence: bz.patternEvidence, usefulBaseline: bz.usefulBaseline, climate: bz.climate, climateDecision: bz.climateDecision, usefulStrategy: bz.usefulStrategy, usefulGod: bz.usefulGod, monthCommander: bz.monthCommander, ziwei: zw.natal, ziweiReference: zw.reference, baziLocated: null };
  };
  const describe = (index?: number) => {
    const value = view(index), pillarText = (Object.keys(labels) as Position[]).map((key) => `${labels[key]}柱${value.pillars[key].ganZhi}（${value.pillars[key].tenGod}）`).join('、');
    const ziweiDay = value.ziwei.chineseDate.split(/\s+/)[2];
    const difference = ziweiDay && ziweiDay !== value.pillars.day.ganZhi ? `八字日柱${value.pillars.day.ganZhi}与紫微排盘日柱${ziweiDay}不同，应核对各自分界口径。` : '两体系所列日柱相同，仍应分别核对分界口径。';
    const body = chosenThemes.map((theme) => {
      const baziFacts = theme.pillars.map((key) => `${labels[key]}${value.pillars[key].ganZhi}${value.pillars[key].tenGod}`).join('、');
      const palaceFacts = value.ziwei.palaces.filter((palace) => (theme.palaces as readonly string[]).includes(palace.name) || (palace.isBodyPalace && ['overview', 'character', 'inner-world'].includes(theme.id))).map((palace) => {
        const selectedStars = detail === 'concise' ? palace.majorStars : detail === 'standard' ? [...palace.majorStars, ...palace.minorStars] : [...palace.majorStars, ...palace.minorStars, ...palace.adjectiveStars];
        const opp = value.ziwei.palaces.find((p) => p.index === (palace.index + 6) % 12);
        const emptyBorrow = palace.majorStars.length === 0 && opp && opp.majorStars.length > 0
          ? `［空宫，借对宫${opp.name}${opp.majorStars.map((s) => formatZiweiStarLabel(s)).join('、')}］`
          : '';
        return `${palace.name}${palace.earthlyBranch}${palace.isBodyPalace ? '（身）' : ''}${emptyBorrow}：${selectedStars.map((star) => formatZiweiStarLabel(star)).join('、') || '未列星曜'}`;
      });
      const timing = theme.id === 'timing' ? `；八字${value.baziLocated ? `当前${value.baziLocated.cycle ? `大运${value.baziLocated.cycle.ganZhi}` : '童限'}、流年${value.baziLocated.year.ganZhi}` : '精确起运或岁运未计算'}；紫微${value.ziweiReference ? `大限${value.ziweiReference.layers.decadal.heavenlyStem}${value.ziweiReference.layers.decadal.earthlyBranch}（${formatScopeMutagens(value.ziweiReference.layers.decadal.mutagenPlacements)}）、流年${value.ziweiReference.layers.yearly.heavenlyStem}${value.ziweiReference.layers.yearly.earthlyBranch}（${formatScopeMutagens(value.ziweiReference.layers.yearly.mutagenPlacements)}）` : '未指定运限参考时刻'}` : '';
      const baziLine = chosenThemes.length > 1 && theme.id !== 'overview'
        ? `关联八字柱位：${theme.pillars.map((key) => `${labels[key]}柱`).join('、')}`
        : `八字：${baziFacts}；月令司权${value.monthCommander.stem}`;
      return chosenThemes.length > 1
        ? `【${theme.label}】${baziLine}｜紫微：${palaceFacts.join('；') || '未找到相应宫位'}${timing}。`
        : `【${theme.label}】\n${baziLine}。\n紫微：${palaceFacts.join('；') || '未找到相应宫位'}${timing}。`;
    }).join(chosenThemes.length > 1 ? '\n' : '\n\n');
    const relevantPalaces = value.ziwei.palaces.filter((palace) => !topic || chosenThemes.some((theme) => (theme.palaces as readonly string[]).includes(palace.name) || (palace.isBodyPalace && ['overview', 'character', 'inner-world'].includes(theme.id))));
    const specialParts = [
      value.transformation ? `化气${value.transformation.pattern}（${value.transformation.status}）` : detail === 'professional' ? '化气未见日干配合' : '',
      value.quzhi ? `曲直${value.quzhi.route}（${value.quzhi.status}）` : detail === 'professional' ? '曲直未命中' : '',
      value.conger?.route ? `从儿${value.conger.route}（${value.conger.status}）` : detail === 'professional' ? '从儿未命中' : '',
      value.conger?.competingWealth ? `从财优先${value.conger.competingWealth}` : detail === 'professional' ? '从财优先未命中' : '',
    ].filter(Boolean);
    const genderLabel = data.input.gender === 'male' ? '乾造（男）' : data.input.gender === 'female' ? '坤造（女）' : '';
    const baziHeaderLine = [
      genderLabel ? `性别：${genderLabel}` : '',
      `八字：${pillarText}`,
      `旺衰模型${value.strength.status}（月令${value.strength.tendencies.month}、根气${value.strength.tendencies.root}、结构${value.strength.tendencies.structure}）`,
      `主格取向「${value.patternOverview.pattern}」（候选${value.ordinaryPattern.candidate}·${value.ordinaryPattern.source}）`,
      ...(specialParts.length ? [specialParts.join('；')] : []),
    ].filter(Boolean).join('；');
    const climateLine = `取用与调候：基础有利${value.usefulBaseline.favorable.join('、') || '中和随运调衡'}、不利${value.usefulBaseline.unfavorable.join('、') || '随岁运偏颇防忌'}；${summarizeClimate(value.climate)}；${summarizeClimateDecision(value.climateDecision)}。`;
    const ziweiHeaderLine = `紫微骨架：命宫${value.ziwei.soulBranch}、身宫${value.ziwei.bodyBranch}、命主${value.ziwei.soul}、身主${value.ziwei.body}、${value.ziwei.fiveElementsClass}。${difference}`;
    return `【双系统盘面】\n${baziHeaderLine}\n${climateLine}\n${ziweiHeaderLine}\n\n${body}\n\n【紫微相关宫位的本命宫干四化】\n${formatNatalFlying(relevantPalaces)}`;
  };
  let facts: string;
  if (data.alignment.kind === 'exact') facts = describe();
  else if (selected !== undefined) {
    const item = data.alignment.candidates[selected];
    facts = `【合参出生候选 ${selected}】\nUTC ${new Date(item.startTimestamp).toISOString()} 至 ${new Date(item.endTimestamp).toISOString()}（不含终点）；八字候选 ${item.baziIndex}、紫微候选 ${item.ziweiIndex}。该区间并非确定出生时刻。\n\n${describe(selected)}`;
  } else {
    const rows = data.alignment.candidates.map((item, index) => {
      const value = view(index), pillars = (Object.keys(labels) as Position[]).map((key) => value.pillars[key].ganZhi).join(' ');
      return `候选 ${index}：UTC ${new Date(item.startTimestamp).toISOString()} 至 ${new Date(item.endTimestamp).toISOString()}（不含终点），UTC${item.timezone >= 0 ? '+' : ''}${item.timezone}；八字${pillars}，旺衰模型${value.strength.status}，普通取格候选${value.ordinaryPattern.candidate}，化气${value.transformation ? `${value.transformation.pattern}（${value.transformation.status}）` : '未见日干配合'}，曲直${value.quzhi ? `${value.quzhi.route}（${value.quzhi.status}）` : '未命中'}，从儿${value.conger?.route ? `${value.conger.route}（${value.conger.status}）` : '未命中'}，从财优先${value.conger?.competingWealth ?? '未命中'}，已核算路线优先${value.patternOverview.pattern}，基础有利${value.usefulBaseline.favorable.join('、') || '中和随运调衡'}、不利${value.usefulBaseline.unfavorable.join('、') || '随岁运偏颇防忌'}；${summarizeClimate(value.climate)}；${summarizeClimateDecision(value.climateDecision)}；紫微命宫${value.ziwei.soulBranch}、身宫${value.ziwei.bodyBranch}、${value.ziwei.fiveElementsClass}。${topic ? `\n${describe(index)}` : ''}`;
    });
    facts = `【出生时间交集】\n共 ${rows.length} 段，只组合实际时间重叠的八字与紫微候选；不能将任一候选当作确定出生时刻。\n${rows.join('\n')}\n完整双盘见结构化结果；用 candidateIndex 选择一个交集候选查看十项主题证据。`;
  }
  const bzSchools = options?.baziSchools?.map((school) => `${baziSchools[school].label}：${baziSchools[school].task}`).join('\n');
  const zwSchools = options?.ziweiSchools?.map((school) => ziweiSchools[school]).join('\n');
  const useful = data.alignment.kind === 'exact' ? `${summarizeUsefulStrategy(view().usefulStrategy)}\n${formatUsefulGod(view().usefulGod)}` : selected !== undefined ? `${summarizeUsefulStrategy(view(selected).usefulStrategy)}\n${formatUsefulGod(view(selected).usefulGod)}` : data.alignment.candidates.map((_, index) => `候选 ${index}：${summarizeUsefulStrategy(view(index).usefulStrategy)}；用神裁定${view(index).usefulGod.incrementStatus}（主用${view(index).usefulGod.useful}、喜${view(index).usefulGod.favorableWuxing.join('、') || '中和随运调衡'}、忌${view(index).usefulGod.unfavorableWuxing.join('、') || '随岁运偏颇防忌'}）`).join('\n');
  const patternEvidence = data.alignment.kind === 'exact' ? formatPatternEvidence(view().patternEvidence) : selected !== undefined ? formatPatternEvidence(view(selected).patternEvidence) : '格局透干根气按各出生候选分别保存在结构化结果；选择候选后可展开。';
  const formatShenshaCompact = (s: ReturnType<typeof view>['shensha']) =>
    detail === 'professional'
      ? formatBaziShensha(s)
      : `${formatBaziShenshaHits(s, false)}${s.unavailable.length ? `\n${s.unavailable.map((item) => item.name).join('、')}因未提供性别未计算。` : ''}`;
  let shensha: string;
  if (data.alignment.kind === 'exact') shensha = formatShenshaCompact(view().shensha);
  else if (selected !== undefined) shensha = formatShenshaCompact(view(selected).shensha);
  else {
    const parts = partitionBaziShensha(data.alignment.candidates.map((_, index) => view(index).shensha));
    const withBasis = detail === 'professional';
    shensha = `各候选共同：${formatBaziShenshaHits(parts.common, withBasis, '没有共同命中项')}\n各候选仅列与共同项的差异：\n${parts.differences.map((item, index) => `候选 ${index}：${formatBaziShenshaHits(item, withBasis, '无额外命中')}`).join('\n')}\n${withBasis ? `${parts.common.rule}\n` : ''}${parts.common.limitation}`;
  }
  const timingShensha = (!topic || topic === 'timing') && data.alignment.kind === 'exact' && bazi.located
    ? formatFortuneShensha(bazi.located.shensha, ['dayun', 'year', 'month', 'day', 'hour'], detail === 'professional') : '';
  const activeCorroboration = data.alignment.kind === 'exact'
    ? data.corroboration
    : selected !== undefined
      ? (selected === data.input.prompt?.candidateIndex && data.corroboration
          ? data.corroboration
          : evaluateBaziZiweiCorroboration(
              bazi.unknown!.segments[data.alignment.candidates[selected].baziIndex],
              ('unknown' in ziwei ? ziwei.unknown.candidates[data.alignment.candidates[selected].ziweiIndex].chart : ziwei),
            ))
      : undefined;
  const corroborationText = activeCorroboration
    ? formatCorroborationSection(activeCorroboration)
    : '跨盘互证条件按各出生候选分别核验；选择候选后可展开。';
  const crossSystemBalanceText = activeCorroboration
    ? formatCrossSystemBalanceSection(activeCorroboration)
    : '跨体系同向共振与分歧制衡按各出生候选分别核验；选择候选后可展开。';
  const classics = options?.includeClassics
    ? (() => {
        const views = data.alignment.kind === 'exact'
          ? [view()]
          : selected !== undefined
            ? [view(selected)]
            : data.alignment.candidates.map((_, index) => view(index));
        const listsByCandidate = views.map((v) => dedupeExcerpts([
          ...selectBaziClassics(
            v.pillars.day.gan,
            v.patternOverview.pattern || v.ordinaryPattern.candidate,
            v.pillars.month.zhi,
            {
              climateApplicability: v.climate.applicability,
              climateMissingInputs: [...new Set(v.climate.candidates.flatMap((c) => c.missingInputs))],
              climateConflicts: v.climateDecision.conflicts.map(
                (id) => v.climate.candidates.find((c) => c.id === id)?.label ?? '调候候选存在冲突',
              ),
              patternStatus: v.patternEvidence.decision?.status,
              patternReason: v.patternEvidence.decision?.reason,
              schools: options.baziSchools?.map((s) => baziSchools[s].label),
              isUnknownTime: data.alignment.kind !== 'exact',
            },
          ),
          ...selectZiweiClassicsForPalaces(v.ziwei.palaces, {
            schools: options.ziweiSchools,
            isUnknownTime: data.alignment.kind !== 'exact',
          }),
        ]));
        const selectedExcerpts = listsByCandidate.length <= 1
          ? (listsByCandidate[0] ?? [])
          : (() => {
              const keyOf = (e: { book: string; chapter?: string; title: string; quote: string }) =>
                `${e.book}::${e.chapter ?? ''}::${e.title}::${e.quote}`;
              const common = new Set(listsByCandidate[0].map(keyOf));
              for (const list of listsByCandidate.slice(1)) {
                const keys = new Set(list.map(keyOf));
                for (const k of common) {
                  if (!keys.has(k)) common.delete(k);
                }
              }
              return listsByCandidate[0].filter((e) => common.has(keyOf(e)));
            })();
        return formatClassicExcerpts(selectedExcerpts, '典籍片段', { showEmptyNote: true });
      })()
    : '';
  const digestPayload = activeCorroboration && activeCorroboration !== data.corroboration
    ? { ...data, corroboration: activeCorroboration, ...(selected !== undefined ? { selectedCandidateIndex: selected } : {}) }
    : selected !== undefined
      ? { ...data, selectedCandidateIndex: selected }
      : data;
  const situationLines = buildMethodSituationDigest('bazi-ziwei', digestPayload, question);
  const text = [
    situationLines.length ? `【局势要点】\n${situationLines.join('\n')}` : '',
    facts,
    `【八字本命神煞】\n${shensha}`,
    timingShensha ? `【八字岁运神煞】\n${timingShensha}` : '',
    `【八字取用条件候选】\n${useful}`,
    `【八字格局根气条件】\n${patternEvidence}`,
    `【跨盘互证条件】\n${corroborationText}`,
    `【跨体系同向共振与分歧制衡】\n${crossSystemBalanceText}`,
    bzSchools ? `【八字口径】\n${bzSchools}` : '',
    zwSchools ? `【紫微口径】\n${zwSchools}` : '',
    classics,
    `【合参任务】\n先分别说明两套体系实际列出的事实，再比较相同、不同和未提供前提之处；不要将不同方法的相似描述直接当作相互证明。${topic === 'wellbeing' ? '传统取象不能替代医疗判断。' : ''}`,
    `【限制】\n${data.limitations.join('\n')}`,
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
export async function baziZiweiIndependent(input: Input, context?: RuntimeContext) {
  const data = await calculateData(input, context);
  return { data, summary: { title: '八字紫微合参', lines: [data.alignment.kind === 'exact' ? '两盘共用精确出生瞬时' : `出生时间交集：${data.alignment.candidates.length} 段`, `主题：${baziZiweiThemes.length} 项`] }, prompt: render(data, input.question, input.prompt) };
}
export async function promptForSavedBaziZiweiIndependent(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const saved = data as Partial<Data> | null;
  const check = (expected: Data) => {
    const ziwei = saved?.charts?.ziwei;
    if (!saved || !sameSavedZiweiReference(ziwei, expected.charts.ziwei)) return false;
    const { corroboration: savedCorroboration, ...savedChartData } = saved;
    const { corroboration, ...expectedChartData } = expected;
    const { alignment, charts } = expected;
    const bazi = projectLegacyBaziFortune(saved.charts?.bazi, charts.bazi) ?? charts.bazi;
    if (!sameSavedBaziData(savedChartData, { ...expectedChartData, charts: { bazi, ziwei } }, 1e-9)) return false;

    const matchesCorroboration = (candidate: Data['corroboration']) => {
      if (sameSavedBaziData(savedCorroboration, candidate, 1e-9)) return true;
      if (!candidate?.timing) return false;
      const { timing: _timing, ...natal } = candidate;
      return sameSavedBaziData(savedCorroboration, natal, 1e-9);
    };
    if (matchesCorroboration(corroboration)) return true;
    if (!savedCorroboration || !corroboration) return false;
    if (alignment.kind === 'exact' && charts.bazi.chart && !('unknown' in charts.ziwei)) {
      return matchesCorroboration(evaluateBaziZiweiCorroboration(charts.bazi.chart, charts.ziwei, corroboration.timing, true));
    }
    const index = source.prompt?.candidateIndex;
    if (index === undefined || alignment.kind !== 'candidates' || !charts.bazi.unknown || !('unknown' in charts.ziwei)) return false;
    const chosen = alignment.candidates[index];
    if (!chosen) return false;
    return matchesCorroboration(evaluateBaziZiweiCorroboration(charts.bazi.unknown.segments[chosen.baziIndex],
      charts.ziwei.unknown.candidates[chosen.ziweiIndex].chart, undefined, true));
  };
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  const expected = await calculateData(source, context);
  if (check(expected)) return render(expected, question, options ?? fallback);
  const unwrapped = unwrappedSnapshotClock(source, saved, expected);
  const walls = unwrapped ? undefined : unwrappedCandidateWalls(saved, expected);
  const currentZiwei = expected.charts.ziwei;
  const referenceOnly = source.birth.timeStandard === 'true-solar' && source.birth.longitude !== undefined
    && !('unknown' in currentZiwei) && !birthSolarDateLineDays(source.birth.longitude, currentZiwei.basis.timezone)
    && hasDateLineReference(currentZiwei, source.birth.longitude);
  if (unwrapped || walls || referenceOnly) {
    const ziwei = saved?.charts?.ziwei;
    const palaces = ziwei && typeof ziwei === 'object'
      ? ('unknown' in ziwei ? ziwei.unknown?.candidates?.[0]?.chart : ziwei)?.natal?.palaces : undefined;
    const legacyRules = Array.isArray(palaces) && !palaces.some((palace) =>
      Array.isArray(palace?.adjectiveStars) && palace.adjectiveStars.some((star) => star?.name === '副旬空'));
    const variant = legacyRules ? legacyZiweiSnapshotOptions : undefined;
    const candidate = unwrapped ? await calculateData(source, context, variant, unwrapped)
      : walls ? await replayUnwrappedCandidates(expected, walls, context, variant)
        : await replayUnwrappedReference(variant ? await calculateData(source, context, variant) : expected, variant);
    if (candidate && check(candidate)) return render(candidate, question, options ?? fallback);
  }
  const legacyOptions: ZiweiCalculationOptions[] = [legacyZiweiSnapshotOptions];
  if (isChinaHistoricalDstZone(source.birth.timeZoneId)) {
    legacyOptions.push({ legacyAsiaShanghaiDst: true }, { ...legacyZiweiSnapshotOptions, legacyAsiaShanghaiDst: true });
  }
  for (const variant of legacyOptions) {
    const legacyExpected = await calculateData(source, context, variant);
    if (check(legacyExpected)) return render(legacyExpected, question, options ?? fallback);
  }
  throw new Error('八字紫微合参与出生资料不一致。');
}

/** a791a181 already stored both timelines, before their display labels were added. */
export function sameSavedZiweiReference(saved: unknown, expected: Awaited<ReturnType<typeof calculateZiweiIndependentData>> | null) {
  if (sameJsonValue(saved, expected)) return true;
  if (!expected) return false;
  const exact = (chart: Exclude<NonNullable<typeof expected>, { unknown: unknown }>, legacyWarning: boolean) => {
    const { reference, basis } = chart;
    const { decadalPeriod: _period, monthLabel: _label, ...facts } = reference ?? {};
    return { ...chart, reference: reference ? facts : null,
      ...(legacyWarning && basis.chinaDstWarning === chinaDstAdvisoryText ? {
        basis: { ...basis, chinaDstWarning: legacyChinaDstAdvisoryText },
        limitations: chart.limitations.map((line) => line === chinaDstAdvisoryText ? legacyChinaDstAdvisoryText : line),
      } : {}),
    };
  };
  return [false, true].some((legacyWarning) => sameJsonValue(saved, 'unknown' in expected
    ? { ...expected, unknown: {
      ...expected.unknown,
      candidates: expected.unknown.candidates.map((candidate) => ({ ...candidate, chart: exact(candidate.chart, legacyWarning) })),
    } }
    : exact(expected, legacyWarning)));
}
