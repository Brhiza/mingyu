import { civilShichenIndex } from './shared/shichen';
import { instantSchoolApplies } from './shared/instant-schools';
import { instantSkyRules } from './shared/instant-sky-rules';
import { instantEvidence } from './instant-evidence';
import { promptInlineValue } from '../prompt/prompt-question';
import { formatBaziRuleSummary } from './bazi/rule-summary';
import { formatZodiacDegree } from './astronomy/circle-math';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { z } from 'zod';
import type { instantInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import type { StaticDatasetLoader } from '../data/loaders/static-data';
import { createTimezoneOffsetReader, formatCivilDateTime, formatCompactUtcOffset, getCivilDateTimeAtFixedOffset, parseIsoTimestamp } from './shared/civil-time';
import { formatZiweiRulesSummary } from './ziwei/rule-summary';
import { formatNatalFlying } from './ziwei-flying';
import { formatZiweiStarLabel } from './ziwei/palace-utils';
import { astroDignityLabels } from './astrology/constants';
import { digestInstant } from './situation-digest/instant';
import type { DigestRecord } from './situation-digest/types';
import { formatAstroChartWarnings, formatAstroHouseSystem, formatBeijingTimestamp } from './prompt-format';
import { summarizeUsefulStrategy } from './bazi/useful-strategy';
import { normalizeFixedOffsetMinutes as timezoneOffsetMinutes, trueSolarClockTimestamp } from './shared/resolved-instant';
import { birthSolarDateLineDays, correctBirthClock, lunarDateDiscrepancy, resolveBirthClock } from './birth-time';
import { buildNatalPalaceBaseRecords, buildZiweiAstrolabe, resolveZiweiEffectiveCalendar } from './ziwei/index';
import { resolveZiweiRules } from './defaults';

type Input = z.infer<typeof instantInput>;
type Source = Pick<Input, 'type' | 'at' | 'timeStandard' | 'observer' | 'astroOptions' | 'qizhengOptions' | 'baziRules' | 'ziweiRules'>;
const labels = { bazi: '八字', ziwei: '紫微', 'bazi-ziwei': '八字紫微', astrolabe: '西洋星盘', qizheng: '七政四余' } as const;

async function calculateData(source: Source, currentTime: string, context?: RuntimeContext) {
  const timestamp = source.at ? parseIsoTimestamp(source.at) : Math.floor(parseIsoTimestamp(currentTime) / 1000) * 1000;
  const at = new Date(timestamp).toISOString(), observer = source.observer, standard = source.timeStandard ?? 'beijing';
  const useObserverClock = standard === 'true-solar' || source.type === 'astrolabe' || source.type === 'qizheng';
  const actualOffset = observer?.timeZoneId ? createTimezoneOffsetReader(observer.timeZoneId)(timestamp) : observer?.timezone;
  if (observer?.timeZoneId && observer.timezone !== undefined && Math.abs(actualOffset! - observer.timezone) > 1e-6) throw inputError('观测地点固定偏移与起盘时刻的 IANA 时区不一致。', 'observer.timezone');
  const timezone = !useObserverClock ? 8
    : observer?.timeZoneId ? actualOffset!
      : timezoneOffsetMinutes(actualOffset!, '即时盘仅支持整分钟 UTC 偏移。') / 60;
  const wall = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
  if (wall.year < 1900 || wall.year > 2100) throw inputError('即时盘支持当地 1900 至 2100 年。', 'at');
  const zone = { timezone, ...(useObserverClock && observer?.timeZoneId ? { timeZoneId: observer.timeZoneId } : {}) };
  const birth = { year: wall.year, month: wall.month, day: wall.day, clock: { kind: 'exact' as const, hour: wall.hour, minute: wall.minute, second: wall.second }, ...zone,
    ...(standard === 'true-solar' ? { timeStandard: 'true-solar' as const, longitude: observer!.longitude } : {}) };
  let bazi: Awaited<ReturnType<typeof neutralBazi>> | undefined, ziwei: Awaited<ReturnType<typeof neutralZiwei>> | undefined;
  let astrolabe: Awaited<ReturnType<typeof neutralAstrolabe>> | undefined, qizheng: Awaited<ReturnType<typeof neutralQizheng>> | undefined;
  if (source.type === 'bazi' || source.type === 'bazi-ziwei') bazi = await neutralBazi(birth, source.baziRules, context?.staticDataset);
  if (source.type === 'ziwei' || source.type === 'bazi-ziwei') ziwei = await neutralZiwei(birth, source.ziweiRules);
  if (source.type === 'astrolabe' || source.type === 'qizheng') {
    const location = { ...wall, ...zone, longitude: observer!.longitude, latitude: observer!.latitude! };
    if (source.type === 'astrolabe') astrolabe = await neutralAstrolabe(location, standard === 'true-solar', source.astroOptions, context);
    else qizheng = await neutralQizheng(location, standard === 'true-solar', source.qizhengOptions, context);
  }
  const correction = astrolabe?.basis.trueSolarTimeCorrection;
  const trueSolarDateTime = standard !== 'true-solar' ? undefined
    : bazi ? formatCivilDateTime(bazi.calculationClock)
      : ziwei ? ziwei.correctedLocalDateTime
        : qizheng ? formatCivilDateTime(qizheng.basis.palaceClock)
          : astrolabe && correction ? formatCivilDateTime(getCivilDateTimeAtFixedOffset(new Date(
            trueSolarClockTimestamp(timestamp, correction.longitude, correction.equationOfTimeMinutes)
            + birthSolarDateLineDays(correction.longitude, astrolabe.basis.timezone) * 86_400_000,
          ), 0))
            : undefined;
  return { input: { type: source.type, at, timeStandard: standard, ...(observer ? { observer } : {}),
      ...(source.astroOptions ? { astroOptions: source.astroOptions } : {}),
      ...(source.qizhengOptions ? { qizhengOptions: source.qizhengOptions } : {}),
      ...(source.baziRules ? { baziRules: source.baziRules } : {}), ...(source.ziweiRules ? { ziweiRules: source.ziweiRules } : {}) },
    basis: { utcDateTime: at, localDateTime: formatCivilDateTime(wall), timezone, clockSource: useObserverClock ? 'observer' as const : 'beijing' as const, ...(trueSolarDateTime ? { trueSolarDateTime } : {}) },
    ...(bazi ? { bazi } : {}), ...(ziwei ? { ziwei } : {}), ...(astrolabe ? { astrolabe } : {}), ...(qizheng ? { qizheng } : {}),
    limitation: `即时盘记录起盘时刻，不是个人出生盘；不提供个人性别、大运、岁限或个人命理结论。真太阳时只调整有关排盘口径，不改变天体计算的真实瞬时。${ziwei?.lunarDateWarning ? `\n${ziwei.lunarDateWarning}` : ''}` };
}

type Birth = { year: number; month: number; day: number; clock: { kind: 'exact'; hour: number; minute: number; second: number }; timezone: number; timeZoneId?: string; timeStandard?: 'true-solar'; longitude?: number };
async function neutralBazi(birth: Birth, rules: Input['baziRules'], staticDataset?: StaticDatasetLoader) {
  const { calculateBaziPillars } = await import('./bazi/pillars');
  const chart = await calculateBaziPillars(birth, undefined, { ...rules, includeExtraPalaces: false }, staticDataset);
  return { pillars: chart.pillars, monthCommander: chart.monthCommander, natalFacts: chart.natalFacts, strength: chart.strength,
    ordinaryPattern: chart.ordinaryPattern, transformation: chart.transformation, quzhi: chart.quzhi, conger: chart.conger, extreme: chart.extreme,
    patternOverview: chart.patternOverview, patternEvidence: chart.patternEvidence, usefulBaseline: chart.usefulBaseline, climate: chart.climate, climateDecision: chart.climateDecision, usefulStrategy: chart.usefulStrategy,
    calculationClock: chart.basis.calculationClock, trueSolar: chart.basis.trueSolar ?? null };
}
async function neutralZiwei(birth: Birth, options: Input['ziweiRules']) {
  const clock = { year: birth.year, month: birth.month, day: birth.day, ...birth.clock, timezone: birth.timezone, timeZoneId: birth.timeZoneId, timeStandard: birth.timeStandard, longitude: birth.longitude };
  const resolved = resolveBirthClock(clock), corrected = await correctBirthClock(clock, resolved);
  const wall = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), resolved.timezone);
  const rules = resolveZiweiRules(options);
  const originalIndex = civilShichenIndex(wall.hour);
  const { effectiveDate } = resolveZiweiEffectiveCalendar(
    { year: wall.year, month: wall.month, day: wall.day },
    originalIndex,
    rules.dayDivide,
  );
  const chart = buildZiweiAstrolabe({
    solarDate: { year: wall.year, month: wall.month, day: wall.day },
    timeIndex: originalIndex,
    gender: 'neutral',
    rules,
    solarTermTimestamp: resolved.utcTimestamp,
  });
  const palaces = buildNatalPalaceBaseRecords(chart.palaces, rules.mutagenSchool);
  const warning = lunarDateDiscrepancy(effectiveDate);
  return {
    solarDate: chart.solarDate,
    lunarDate: chart.lunarDate,
    chineseDate: chart.chineseDate,
    time: chart.time,
    timeRange: chart.timeRange,
    soulBranch: chart.earthlyBranchOfSoulPalace,
    bodyBranch: chart.earthlyBranchOfBodyPalace,
    soul: chart.soul,
    body: chart.body,
    fiveElementsClass: chart.fiveElementsClass,
    palaces,
    omitted: chart.omittedGenderStars ?? [],
    rules,
    correctedLocalDateTime: formatCivilDateTime(wall),
    trueSolarCorrection: corrected.correction ?? null,
    ...(warning ? { lunarDateWarning: warning } : {}),
  };
}
type Location = { year: number; month: number; day: number; hour: number; minute: number; second: number; timezone: number; timeZoneId?: string; latitude: number; longitude: number };
async function neutralAstrolabe(location: Location, trueSolar: boolean, options: Source['astroOptions'], context?: RuntimeContext) {
  const { buildAstrolabeInstantLimitations, calculateAstrolabeIndependentData } = await import('./astrolabe');
  const chart = await calculateAstrolabeIndependentData({ birth: { ...location, useTrueSolarTime: trueSolar, coordinateAccuracy: 'user-provided' }, options }, context);
  const fallbackReason = chart.limitations.find((item) => item !== '未提供推运参考时间，当前只计算本命盘。'
    && item !== '默认未计算谷神、智神、婚神和灶神；如需查看可在小行星选项中开启。'
    && !item.startsWith('出生时间范围') && !item.startsWith('本命相位') && !item.startsWith('元素、模式') && !item.startsWith('出生地坐标'));
  return { basis: chart.basis, points: chart.points, derived: chart.derived, angles: chart.angles, houses: chart.houses, aspects: chart.aspects,
    distributions: chart.distributions, patterns: chart.patterns, warnings: chart.warnings,
    limitations: buildAstrolabeInstantLimitations(chart.input.options, {
      houseSystem: chart.basis.houseSystem,
      houseSystemRequested: chart.basis.requestedHouseSystem,
      fallbackReason,
    }) };
}
async function neutralQizheng(location: Location, trueSolar: boolean, options: Source['qizhengOptions'], context?: RuntimeContext) {
  const { calculateQizhengData } = await import('./qizheng');
  const chart = await calculateQizhengData({ birth: { ...location, ...(trueSolar ? { timeStandard: 'true-solar' as const } : {}) }, options }, context);
  return { basis: chart.basis, mansionModel: chart.mansionModel, mansionBoundaries: chart.mansionBoundaries, stars: chart.stars, mingGong: chart.mingGong, shenGong: chart.shenGong,
    mingZhu: chart.mingZhu, mingDu: chart.mingDu, twelvePalaces: chart.twelvePalaces, aspects: chart.aspects, shensha: chart.shensha, enNan: chart.enNan, illumination: chart.illumination, moonPhase: chart.moonPhase, sky: chart.sky, limitations: chart.limitations };
}
export type InstantData = Awaited<ReturnType<typeof calculateData>>;
function render(data: InstantData, question: string, options?: Input['prompt']) {
  if (options?.schools?.some(id => !instantSchoolApplies(data.input.type, id))) throw inputError('解读流派须与即时盘类型匹配。', 'prompt.schools');
  const pNames: Record<string, string> = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' };
  const pillars = data.bazi ? Object.entries(data.bazi.pillars).map(([position, p]) => `${pNames[position]}${p.ganZhi}（十神${p.tenGod}，藏干${p.hiddenStems.map((s) => s.stem).join('、')}）`).join('；') : '';
  const ziweiOmitted = data.ziwei?.omitted.length ? `\n排除男女不同的星曜：${data.ziwei.omitted.map((p) => `${p.palace}${p.stars.join('、')}`).join('；')}` : '';
  const ziwei = data.ziwei ? `排盘日：${data.ziwei.solarDate}（${data.ziwei.lunarDate}）${data.ziwei.time}；${data.ziwei.chineseDate}。\n${formatZiweiRulesSummary(data.ziwei.rules, 'instant')}。\n五行局：${data.ziwei.fiveElementsClass}；命主：${data.ziwei.soul}；身主：${data.ziwei.body}；命宫：${data.ziwei.soulBranch}；身宫：${data.ziwei.bodyBranch}\n${data.ziwei.palaces.map((p, idx, arr) => {
    const opp = arr[(idx + 6) % 12];
    const emptyNote = p.majorStars.length === 0 && opp && opp.majorStars.length > 0 ? `［空宫，借对宫${opp.name}${opp.majorStars.map((s) => formatZiweiStarLabel(s, { parenBrightness: true })).join('、')}］` : p.majorStars.length === 0 ? '［空宫］' : '';
    return `${p.name}${p.heavenlyStem}${p.earthlyBranch}${emptyNote}：${[...p.majorStars, ...p.minorStars, ...p.adjectiveStars].map((s) => formatZiweiStarLabel(s, { parenBrightness: true })).join('、') || '无所列星曜'}`;
  }).join('\n')}\n【即时宫干四化】\n${formatNatalFlying(data.ziwei.palaces)}${ziweiOmitted}` : '';
  const baziEvidence = data.bazi ? `月令司权${data.bazi.monthCommander.stem}；旺衰${data.bazi.strength.status}；普通取格候选${data.bazi.ordinaryPattern.candidate}；已核算路线${data.bazi.patternOverview.pattern}。\n柱间关系：${data.bazi.natalFacts.relations.map((item) => `${item.positions.map((pos) => pNames[pos]).join('、')}${item.values.join('、')}${item.name}${item.element ?? ''}`).join('；') || '未命中所列关系'}。\n取用参考：${summarizeUsefulStrategy(data.bazi.usefulStrategy)}。` : '';
  const astro = data.astrolabe ? (() => {
    const chart = data.astrolabe, names = Object.fromEntries(chart.points.map((p) => [p.id, p.name]));
    const points = [...chart.points, ...chart.derived, ...chart.angles].map((p) => {
      const dignity = 'dignities' in p && Array.isArray(p.dignities) && p.dignities.length
        ? `（${p.dignities.map((kind: keyof typeof astroDignityLabels) => astroDignityLabels[kind] ?? kind).join('、')}）` : '';
      const retro = 'retrograde' in p && p.retrograde ? '（逆行）' : '';
      return `${p.name} ${p.sign}${formatZodiacDegree(p.degreeInSign, 2)}°${retro}${dignity} 第${p.house}宫`;
    }).join('\n');
    const houses = chart.houses.map((p) => `${p.house}宫${p.sign}${formatZodiacDegree(p.degreeInSign, 2)}°`).join('；');
    const aspects = chart.aspects.map((a) => `${names[a.first]}与${names[a.second]}${a.name}，偏差${a.deviation.toFixed(2)}°`).join('；') || '未命中所列相位';
    const patterns = chart.patterns.map((p) => `${p.label}（${p.members.map((m) => m.name).join('、')}）`).join('；') || '未见所列格局';
    const warnings = formatAstroChartWarnings(chart.warnings);
    const filteredLimits = chart.limitations.filter((item) =>
      item !== '未提供推运参考时间，当前只计算本命盘。'
      && item !== '默认未计算谷神、智神、婚神和灶神；如需查看可在小行星选项中开启。'
      && !item.startsWith('出生时间范围')
      && !item.startsWith('本命相位')
      && !item.startsWith('元素、模式')
      && !item.startsWith('出生地坐标'));
    const astroNotes = [...warnings, ...filteredLimits];
    return `${instantSkyRules(data)}\n${points}\n${formatAstroHouseSystem(chart.basis.houseSystem)}宫位制：${houses}\n相位：${aspects}\n星体格局：${patterns}${astroNotes.length ? `\n星历提醒：${astroNotes.join('；')}` : ''}`;
  })() : '';
  const qizheng = data.qizheng ? `${instantSkyRules(data)}\n${data.qizheng.stars.map((s) => `${s.name} 黄经${s.longitude.toFixed(4)}° ${s.xiu}宿${s.xiuDegree.toFixed(4)}° ${s.palace} ${s.dignity}${'retrograde' in s && s.retrograde ? ' 逆行' : ''}`).join('\n')}\n十二宫：${data.qizheng.twelvePalaces.map((p) => `${p.palace}${p.signBranch}`).join('、')}\n吊照：${data.qizheng.aspects.map((a) => `${a.star1}与${a.star2}${a.type}（偏差${a.orb}°）`).join('；') || '未命中所列相位'}\n神煞：${data.qizheng.shensha.stars.map((s) => `${s.name}${s.value}`).join('、')}。\n恩难仇用：${data.qizheng.enNan.sect}，命宫主宰星${data.qizheng.enNan.mingZhu}；恩${data.qizheng.enNan.enStars.join('、')}、难${data.qizheng.enNan.nanStars.join('、')}、仇${data.qizheng.enNan.chouStars.join('、')}、用${data.qizheng.enNan.yongStars.join('、')}。\n月相：${data.qizheng.moonPhase.eightPhaseName}，照明约${(data.qizheng.moonPhase.illuminationFraction * 100).toFixed(1)}%${data.qizheng.moonPhase.trueMoonAgeDays !== undefined ? `，真实月龄${data.qizheng.moonPhase.trueMoonAgeDays.toFixed(2)}日（近似${data.qizheng.moonPhase.approximateMoonAgeDays.toFixed(2)}日）` : ''}` : '';
  const termBasis = data.input.baziRules?.solarTermMode === 'civil-day' ? '交节所在民用日整日换节' : '交节按真实瞬时确定';
  const solarUse = {
    bazi: `四柱日时按真太阳时，${termBasis}，年界依八字排盘口径。`,
    ziwei: '紫微排盘使用校正后的钟表，晚子换日另依所选规则。',
    'bazi-ziwei': `四柱日时及紫微排盘使用校正钟表，四柱${termBasis}，年界依八字排盘口径。`,
    astrolabe: '西洋星盘仍按真实瞬时计算，真太阳时仅作参考。',
    qizheng: data.input.qizhengOptions?.mingGongMethod === 'ascendant'
      ? '真太阳时用于身宫时辰，上升点与星位按真实瞬时计算。'
      : '真太阳时用于命身宫时辰，星位仍按真实瞬时计算。',
  }[data.input.type];
  const digestLines = digestInstant(data as unknown as DigestRecord);
  const calendarWarnings = /香港天文台|历表|相差一天/u.test(data.limitation)
    ? data.limitation.split(/(?<=[。；])\s*/u).filter((s) => /香港天文台|历表|相差一天/u.test(s)).join('')
    : '';
  const timeHeader = data.basis.clockSource === 'beijing'
    ? `起盘：北京时间 ${formatBeijingTimestamp(data.basis.utcDateTime)}`
    : `起盘：观测地民用时间 ${data.basis.localDateTime.replace('T', ' ')} ${formatCompactUtcOffset(data.basis.timezone)}`;
  const observer = data.basis.clockSource === 'observer' ? data.input.observer : undefined;
  const coordinates = observer ? [promptInlineValue(observer.locationName), `经度${observer.longitude}°`,
    observer.latitude !== undefined && `纬度${observer.latitude}°`, observer.timeZoneId].filter(Boolean).join('，') : '';
  const text = [`【${labels[data.input.type]}即时盘】\n${timeHeader}。${data.basis.trueSolarDateTime ? `真太阳时钟表 ${data.basis.trueSolarDateTime}；${solarUse}` : ''}`,
    coordinates ? `观测地：${coordinates}。` : '',
    '仅解读起盘当刻，不作个人出生盘或个人运限推断。',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    data.bazi && data.ziwei ? (() => {
      const favEls = data.bazi.usefulStrategy?.favorable ?? [];
      const wuxingMatch = data.ziwei.fiveElementsClass.match(/[木火土金水]/u)?.[0] ?? '';
      const lifePalace = data.ziwei.palaces.find((p) => p.name === '命宫');
      const allMutagens = data.ziwei.palaces.flatMap((p) =>
        [...p.majorStars, ...p.minorStars]
          .filter((s) => s.mutagen)
          .map((s) => ({ kind: s.mutagen!, text: `${s.name}化${s.mutagen}@${p.name}` })),
      );
      const jiMutagens = allMutagens.filter((m) => m.kind === '忌').map((m) => m.text);
      const otherMutagens = allMutagens.filter((m) => m.kind !== '忌').map((m) => m.text);
      const selfFlying = lifePalace?.flyingTransformations
        .filter((f) => f.relation === 'self')
        .map((f) => `自化${f.mutagen}(${f.star})`) ?? [];
      const lifeMajors = lifePalace?.majorStars.map((s) => formatZiweiStarLabel(s)).join('、') || '';
      const lifeDesc = lifePalace
        ? `命宫${lifePalace.earthlyBranch}${lifeMajors ? `(${lifeMajors})` : '(空宫借对)'}${selfFlying.length ? `·${selfFlying.join('/')}` : ''}`
        : '';
      const bureauFit = wuxingMatch && favEls.length
        ? (favEls.includes(wuxingMatch) ? `紫微${data.ziwei.fiveElementsClass}顺应八字喜用(${favEls.join('、')})` : `紫微${data.ziwei.fiveElementsClass}非八字主喜用(${favEls.join('、')})`)
        : '';
      const strengthNote = data.bazi.strength?.status ? `八字${data.bazi.strength.status}` : '';
      return `【双盘即时互证】\n${[
        strengthNote,
        bureauFit,
        lifeDesc,
        otherMutagens.length ? `生年禄权科：${otherMutagens.join('、')}` : '',
        jiMutagens.length ? `生年化忌：${jiMutagens.join('、')}` : '',
      ].filter(Boolean).join('；')}。`;
    })() : '',
    calendarWarnings ? `【历法差异】\n${calendarWarnings}` : '',
    data.bazi && (data.input.baziRules || options?.schools?.length) ? `【八字排盘口径】\n${formatBaziRuleSummary(data.input.baziRules, 'natal')}。` : '',
    pillars ? `【即时四柱】\n${pillars}\n【四柱条件证据】\n${baziEvidence}` : '', ziwei ? `【即时紫微】\n${ziwei}` : '', astro ? `【即时星位】\n${astro}` : '', qizheng ? `【即时七政星位】\n${qizheng}` : '',
    instantEvidence(data, options?.schools),
    `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export function buildInstantPromptMeta(): PromptMeta {
  return {
    uncertainTime: false,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}
export async function instant(input: Input, currentTime: string, context?: RuntimeContext) {
  const data = await calculateData(input, currentTime, context);
  const timeLabel = `${data.basis.clockSource === 'beijing' ? '北京时间' : '当地时间'} ${data.basis.localDateTime.replace('T', ' ')}`;
  return { data, summary: { title: `${labels[input.type]}即时盘`, lines: [timeLabel, '即时盘不代表个人出生盘'] }, prompt: render(data, input.question, input.prompt), promptMeta: buildInstantPromptMeta() };
}
export async function promptForSavedInstant(data: unknown, source: Source, question: string, context?: RuntimeContext, options?: Input['prompt']) {
  if (!source.at) throw snapshotTampered('即时盘结果缺少原始起盘时刻。');
  const expected = await calculateData(source, source.at, context);
  assertSavedSnapshotMatch(data, expected, '即时盘与起盘时刻或观测资料不一致，请重新排盘。', 1e-9);
  return render(expected, question, options);
}
