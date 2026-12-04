import copy from './qizheng/qizheng-interpretation.json';
import qizhengData from './qizheng/qizheng-tables.json';
import { formatSections, indexBy, kvLine, matchRules } from './shared/declarative';
import { type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import type { z } from 'zod';
import type { qizhengInput } from '../schemas/index';
import { sameJsonValue } from '../core/json-value';
import { resolveQizhengOptions } from './defaults';
import { birthTimezoneMinutes, correctBirthClock, isChinaHistoricalDstZone, resolveBirthClock } from './birth-time';
import { getTwentyEightStarSevenStar, getYearSixtyCycle, isKe, isSheng } from './ganzhi-foundation';
import { EARTHLY_BRANCHES, getVoidBranches } from './calendar';
import { inferFortuneScope } from '../router-model/fortune-scope';
import { locateInCyclicIntervals, normalizeDegrees, shortestArcDegrees } from './astronomy/circle-math';
import { civilDateAtReference, civilDateTimeToUtcTimestamp, formatCivilDateTime, getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { mansionBoundaries, locateMansion } from './qizheng/mansions';
import { ascendantLongitude, positionsAt, skyAt } from './qizheng/positions';
import { resolveFlowTime, resolveFlowWindow } from './qizheng/flow-time';
import { qizhengBirthdayMinorLimit, timeLords } from './qizheng/time-lords';
import { decodeBrowserQizhengPeriodDataset, qizhengPeriodDataVersion, qizhengPeriodShardName, type QizhengPeriodShard } from '../data/loaders/qizheng-period-data';
import type { RuntimeContext } from '../core/runtime-context';
import { scanPeriodEvents, unpackPrecomputedYearlyWindow } from './qizheng/period-events';
import { createSolarIlluminationCalculator, solarIllumination } from './astronomy/solar-illumination';
import { QIZHENG_PALACE_RULERS as masters, qizhengDignityLabels, qizhengDignityStates, qizhengEnNan, qizhengShensha, qizhengStarName, qizhengStarElement, qizhengTenStemTransforms } from './qizheng/tradition';
import { detectQizhengPatterns } from './qizheng/patterns';
import { qizhengMoonPhase } from './qizheng/moon-phase';
import { qizhengFocus } from './qizheng/prompt-focus';
import { renderQizhengStarMeanings } from './qizheng/star-meanings';
import topics from './qizheng/prompt-topics.json';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../prompt/prompt-selection';
import { evaluateQizhengSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';
import { formatClassicExcerpts, selectQizhengClassics } from './classics/index';

export const QIZHENG_ELEVEN_STARS = ['太阳', '太阴', '木星', '火星', '土星', '金星', '水星', '紫气', '月孛', '罗睺', '计都'] as const;
const qizhengSchools: Record<'guolao' | 'qintang', SchoolGuidanceEntry> = qizhengData.qizhengSchools as Record<'guolao' | 'qintang', SchoolGuidanceEntry>;

type Input = z.infer<typeof qizhengInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'flow' | 'periodEvents' | 'options' | 'prompt'>;
const signs = [...copy.signOrder];
const palaces = qizhengData.palaces;
const aspects = qizhengData.aspects as readonly { type: '同宫' | '六合' | '四正' | '三方' | '对照'; angle: 0 | 60 | 90 | 120 | 180; orb: number }[];
const labels: Record<string, string> = qizhengData.labels;
const supportContacts = new Set(copy.supportContacts);
const controlContacts = new Set(copy.controlContacts);
const hostileContacts = new Set(copy.hostileContacts);
const immediateContacts = new Set(copy.immediateContacts);

type Palace = { palace: string; signIndex: number; signBranch: string };
function starsAt(natalPalaces: ReadonlyMap<number, Palace>, { positions, boundaries, mansionLongitudes }: FlowSky) {
  return positions.map((star) => {
    // These longitudes come from the sorted, continuous mansion model. Share
    // the longitude table across every star in this sample.
    const target = normalizeDegrees(star.longitude);
    const mansion = boundaries[locateInCyclicIntervals(target, mansionLongitudes, 1, 1e-9)];
    const xiuDegree = shortestArcDegrees(target, mansion.longitude) <= 1e-9 ? 0 : normalizeDegrees(target - mansion.longitude);
    const signIndex = Math.floor(star.longitude / 30), signBranch = signs[signIndex];
    const dignityStates = star.key ? qizhengDignityStates(star.key, signBranch) : [];
    return { ...star, xiu: mansion.mansion, xiuDegree, sevenStar: getTwentyEightStarSevenStar(mansion.mansion), signIndex, signBranch,
      palace: natalPalaces.get(signIndex)!.palace, dignityStates, dignity: star.key ? dignityStates.map((state) => qizhengDignityLabels[state]).join('/') || '平' : '—' };
  });
}
type Star = ReturnType<typeof starsAt>[number];
function matchAspect(first: Star, second: Star, cross: boolean) {
  const raw = Math.abs(first.longitude - second.longitude), angle = Math.min(raw, 360 - raw);
  // The aspect windows are disjoint, so at most one rule can match.
  const rule = aspects.find(({ angle: exact, orb }) => Math.abs(angle - exact) <= orb);
  if (!rule) return [];
  const deviation = Math.abs(angle - rule.angle);
  const ratio = deviation / rule.orb;
  return [{ star1: `${cross ? '流曜' : ''}${first.name}`, star2: `${cross ? '本命' : ''}${second.name}`, type: rule.type, exactAngle: rule.angle,
    actualAngle: Number(angle.toFixed(4)), orb: Number(deviation.toFixed(4)), allowedOrb: rule.orb, orbRatio: Number(ratio.toFixed(4)),
    closeness: ratio <= 1 / 3 ? '紧密' as const : ratio <= 2 / 3 ? '中等' as const : '宽松' as const,
    precisionClass: first.precision === '现代天文计算' && second.precision === '现代天文计算' ? '同层现代天文' as const : '混合模型' as const }];
}
const sortAspects = (items: ReturnType<typeof matchAspect>) => items.sort((a, b) => a.orbRatio - b.orbRatio || a.orb - b.orb);

type FlowSky = {
  positions: ReturnType<typeof positionsAt>;
  boundaries: ReturnType<typeof mansionBoundaries>;
  mansionLongitudes: number[];
};
const recentSky = new Map<string, FlowSky>();

function exactSky(timestamp: number, options: ReturnType<typeof resolveQizhengOptions>) {
  // Geocentric samples depend only on the instant and node model. They contain
  // no palaces or request-specific data, and starsAt copies them for each chart.
  const key = `${options.nodeModel}:${timestamp}`;
  let sky = recentSky.get(key);
  if (!sky) {
    const boundaries = mansionBoundaries(new Date(timestamp));
    sky = { positions: positionsAt(timestamp, options), boundaries, mansionLongitudes: boundaries.map(({ longitude }) => longitude) };
    if (recentSky.size >= 128) recentSky.delete(recentSky.keys().next().value!);
    recentSky.set(key, sky);
  }
  return sky;
}

const recentSolarDays = new Map<string, ReturnType<typeof createSolarIlluminationCalculator>>();

function natalIllumination(input: Parameters<typeof solarIllumination>[0]) {
  const { year, month, day, latitude, longitude, timeZoneId, timezone } = input;
  const key = JSON.stringify([year, month, day, latitude, longitude, timeZoneId ?? timezone]);
  let calculate = recentSolarDays.get(key);
  if (!calculate) {
    calculate = createSolarIlluminationCalculator();
    if (recentSolarDays.size >= 32) recentSolarDays.delete(recentSolarDays.keys().next().value!);
    recentSolarDays.set(key, calculate);
  }
  return calculate(input);
}
type CalculationContext = Pick<RuntimeContext, 'qizhengPeriodData'> & {
  solarIllumination?: typeof solarIllumination;
  moonPhase?: typeof qizhengMoonPhase;
  flowSky?: Map<string, FlowSky>;
  resolvedFlowTime?: ReturnType<typeof resolveFlowTime>;
};
function qizhengBirthBasis(
  birth: Source['birth'],
  resolved: Pick<ReturnType<typeof resolveBirthClock>, 'utcTimestamp' | 'localDateTime' | 'timezone'>,
  civilTimezone: number,
  palaceClock: ReturnType<typeof getCivilDateTimeAtFixedOffset>,
  trueSolarCorrection: Awaited<ReturnType<typeof correctBirthClock>>['correction'],
  timeBranchIndex: number,
) {
  const { utcTimestamp, localDateTime, timezone } = resolved;
  return { utcTimestamp, utcDateTime: new Date(utcTimestamp).toISOString(), localDateTime, timezone,
    ...(civilTimezone !== timezone ? { civilTimezone } : {}),
    timeZoneId: birth.timeZoneId ?? null, latitude: birth.latitude, longitude: birth.longitude, palaceTimeStandard: birth.timeStandard ?? 'civil',
    palaceClock, trueSolarCorrection: trueSolarCorrection ?? null, timeBranchIndex };
}

type QizhengCalculationOptions = {
  resolvedInstant?: { timestamp: number; civilTimezone: number };
  verifyNatal?: (basis: ReturnType<typeof qizhengBirthBasis>, stars: Star[]) => void;
};

export async function calculateQizhengData(source: Source, context?: CalculationContext, options?: QizhengCalculationOptions) {
  const { resolvedInstant } = options ?? {};
  const input = { birth: source.birth, ...(source.gender ? { gender: source.gender } : {}), ...(source.flow ? { flow: source.flow } : {}), ...(source.periodEvents !== undefined ? { periodEvents: source.periodEvents } : {}), ...(source.options ? { options: source.options } : {}), ...(source.prompt ? { prompt: source.prompt } : {}) }, birth = input.birth;
  const clock = { year: birth.year, month: birth.month, day: birth.day, hour: birth.hour, minute: birth.minute, second: birth.second ?? 0,
    timezone: birth.timezone, timeZoneId: birth.timeZoneId, timeStandard: birth.timeStandard, ...(birth.timeStandard === 'true-solar' ? { longitude: birth.longitude } : {}) };
  const resolved = resolvedInstant ? (() => {
    const { timestamp: utcTimestamp, civilTimezone } = resolvedInstant;
    const timezone = isChinaHistoricalDstZone(birth.timeZoneId) && civilTimezone === 9
      ? 8 : birth.timeZoneId ? civilTimezone : birthTimezoneMinutes(civilTimezone) / 60;
    const localTime = getCivilDateTimeAtFixedOffset(new Date(utcTimestamp), timezone);
    return { utcTimestamp, utcDateTime: new Date(utcTimestamp).toISOString(), localTime,
      localDateTime: formatCivilDateTime(localTime), timezone, civilTimezone };
  })() : resolveBirthClock(clock);
  const corrected = await correctBirthClock(clock, resolved), timestamp = resolved.utcTimestamp;
  const civilTimezone = ('civilTimezone' in resolved ? resolved.civilTimezone : undefined) ?? resolved.timezone;
  const wall = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), resolved.timezone);
  const timeBranchIndex = Math.floor((wall.hour + 1) / 2) % 12;
  const resolvedOptions = resolveQizhengOptions(source.options);
  const natalSky = exactSky(timestamp, resolvedOptions);
  const { positions: locations, boundaries } = natalSky;
  const sunSign = Math.floor(locations[0].longitude / 30), moonSign = Math.floor(locations[1].longitude / 30);
  const useAscendant = resolvedOptions.mingGongMethod === 'ascendant';
  const ascLon = useAscendant ? ascendantLongitude(timestamp, birth.latitude, birth.longitude) : undefined;
  const mingGong = useAscendant ? Math.floor(ascLon! / 30) % 12 : (sunSign - 3 + timeBranchIndex + 12) % 12;
  const shenGong = (moonSign - timeBranchIndex + 9 + 12) % 12;
  const twelvePalaces = palaces.map((palace, index) => ({ palace, signIndex: (mingGong + index) % 12, signBranch: signs[(mingGong + index) % 12] }));
  const palacesBySign = indexBy(twelvePalaces, (palace) => palace.signIndex);
  const stars = starsAt(palacesBySign, natalSky);
  const basis = qizhengBirthBasis(birth, resolved, civilTimezone, wall, corrected.correction, timeBranchIndex);
  options?.verifyNatal?.(basis, stars);
  const sunDegreeInSign = locations[0].longitude % 30;
  const mingDuDegreeInSign = useAscendant ? ascLon! % 30 : sunDegreeInSign;
  const mingDuLongitude = useAscendant ? ascLon! : (mingGong * 30 + sunDegreeInSign) % 360;
  const mingDuMansion = locateMansion(mingDuLongitude, boundaries);
  const mingDu = {
    method: useAscendant ? ('地平真上升点（ASC）立命' as const) : ('太阳同度立命' as const),
    longitude: Number(mingDuLongitude.toFixed(6)),
    degreeInSign: Number(mingDuDegreeInSign.toFixed(6)),
    signBranch: signs[mingGong],
    xiu: mingDuMansion.xiu,
    xiuDegree: Number(mingDuMansion.xiuDegree.toFixed(6)),
    duZhu: getTwentyEightStarSevenStar(mingDuMansion.xiu),
  };
  const relations = sortAspects(stars.flatMap((first, index) => stars.slice(index + 1).flatMap((second) => matchAspect(first, second, false))));
  const solarInput = { timestamp, year: birth.year, month: birth.month, day: birth.day, latitude: birth.latitude, longitude: birth.longitude, timezone: resolved.timezone, timeZoneId: birth.timeZoneId };
  const illumination = (context?.solarIllumination ?? natalIllumination)(solarInput);
  const moonPhase = (context?.moonPhase ?? qizhengMoonPhase)(timestamp);
  const mingZhu = masters[signs[mingGong]];
  const shensha = qizhengShensha(timestamp, civilTimezone, { hourBranch: EARTHLY_BRANCHES[timeBranchIndex] }, birth.timeZoneId);
  const enNan = qizhengEnNan({ daylight: illumination.daylight, mingZhu, stars, aspects: relations });
  const tenStemTransforms = qizhengTenStemTransforms({ yearStem: shensha.basis.yearGanZhi[0], mingZhu, mingDu, stars, palaces: twelvePalaces });
  const patterns = detectQizhengPatterns({
    stars, palaces: twelvePalaces, daylight: illumination.daylight, monthBranch: shensha.douBiaoBasis?.monthBranch,
    mingZhu, mingDu, transforms: tenStemTransforms.transforms, shensha: [...shensha.stars, ...shensha.extendedStars],
    voidBranches: getVoidBranches(shensha.basis.dayGanZhi),
  }).filter((pattern) => pattern.matched);
  const flowTime = input.flow ? context?.resolvedFlowTime ?? resolveFlowTime(input.flow, birth) : null;
  const limits = input.gender ? timeLords({
    gender: input.gender, birthYear: birth.year, flowYear: flowTime?.flowYear ?? birth.year,
    birthTimestamp: timestamp, flowTimestamp: flowTime?.timestamp ?? timestamp, palaces: twelvePalaces,
    birthTimezone: civilTimezone, flowTimezone: flowTime?.timezone ?? civilTimezone, timeZoneId: birth.timeZoneId,
    mingDu: { degreeInSign: mingDuDegreeInSign }, mansionBoundaries: boundaries,
  }) : null;
  const flowing = flowTime ? await (async () => {
    const key = `${resolvedOptions.nodeModel}:${flowTime.timestamp}`;
    let sky = context?.flowSky?.get(key);
    if (!sky) {
      sky = exactSky(flowTime.timestamp, resolvedOptions);
      context?.flowSky?.set(key, sky);
    }
    const flowStars = starsAt(palacesBySign, sky);
    let period: ReturnType<typeof scanPeriodEvents> | null = null;
    if (input.periodEvents && input.flow) {
      const window = resolveFlowWindow(input.flow, birth, flowTime);
      const { nodeModel } = resolvedOptions;
      let precomputedWindow: ReturnType<typeof unpackPrecomputedYearlyWindow> | undefined;
      if (input.flow.kind === 'year') {
        const { year } = input.flow;
        const shard = qizhengPeriodShardName(year);
        if (shard) {
          const load = context?.qizhengPeriodData;
          const decode = (data: QizhengPeriodShard) =>
            unpackPrecomputedYearlyWindow(data, year, nodeModel, window.startUtcMs, window.endUtcMs, qizhengPeriodDataVersion);
          if (load) {
            precomputedWindow = decode(await load(shard));
          } else if (typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) {
            throw new Error('七政周期资源加载器未配置。');
          } else if (typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__) {
            precomputedWindow = await decodeBrowserQizhengPeriodDataset(shard, decode);
          }
        }
      }
      period = scanPeriodEvents({ ...window, timezone: birth.timezone ?? flowTime.timezone, timeZoneId: birth.timeZoneId, nodeModel, natalStars: stars, palaces: twelvePalaces, precomputedWindow });
    }
    return { time: { ...flowTime }, mansionBoundaries: sky.boundaries.map((boundary) => ({ ...boundary })), stars: flowStars,
      transits: sortAspects(flowStars.flatMap((first) => stars.flatMap((second) => matchAspect(first, second, true)))), period,
      limitation: period ? '流曜盘为单点；周期事件仅覆盖所列星曜与相位。' : '仅列目标时刻流曜与本命吊照，不代表整个周期；未启用周期事件扫描。' }; })() : null;
  return { input, basis,
    mansionModel: { epoch: 'J2000 / ICRS', source: 'SIMBAD 距星坐标和自行；Astronomy Engine J2000 到目标日期真黄道变换', limitation: '现代距星坐标复原不等于某一历史历元的古赤道距度表；距宿界 1e-9° 内按边界处理。' },
    mansionBoundaries: boundaries.map((boundary) => ({ ...boundary })), stars, mingGong, shenGong, mingZhu, mingDu, twelvePalaces, aspects: relations, shensha, enNan, tenStemTransforms, patterns,
    illumination, moonPhase, flowing, timeLords: limits,
    sky: { ...skyAt(timestamp, birth.latitude, birth.longitude), moonPhaseDegrees: moonPhase.phaseAngleDegrees, moonIlluminationFraction: moonPhase.illuminationFraction },
    limitations: ['洞微命宫年分采用近似式 10 + 宫内命度 / 3；童限岁数及化曜格局按所列规则解释。', '紫炁为传统均速模型，罗睺/计都取北交点（升交点）/南交点（降交点）；安身宫依《星平会海》逆数法（《果老星宗》另重太阴所躔之宫），庙旺与吊照为传统规则，不证明现实结果。', ...(useAscendant && Math.abs(birth.latitude) > 66.5 ? ['纬度绝对值超过66.5度时，地平真上升点存在拱极跳变风险，立命度仅供参考。'] : []), '真太阳时仅用于命身宫与斗杓的生时，不改变天体计算瞬时或神煞的民用日干。'] };
}
export type QizhengData = Awaited<ReturnType<typeof calculateQizhengData>>;
type Data = QizhengData;

function buildQizhengPatternRelations(data: Data): string {
  const starByName = indexBy(data.stars, ({ name }) => qizhengStarName(name) ?? name);
  const resolveStar = (name: string) => starByName.get(qizhengStarName(name) ?? name);

  const starState = (s: Star): { strong: boolean; weak: boolean; label: string } => {
    const isStrong = s.dignityStates.some((state) => state !== 'fall');
    const isFall = s.dignityStates.includes('fall');
    const dignity = isStrong ? s.dignity : isFall ? '参考失陷(西占)' : s.dignity === '—' ? '余奴' : '平';
    return { strong: isStrong && !s.retrograde, weak: isFall || Boolean(s.retrograde),
      label: s.retrograde ? `${dignity}·逆行` : dignity };
  };
  const palaceRelations: Readonly<Partial<Record<number, string>>> = qizhengData.palaceRelations;
  const palaceRelation = (first: number, second: number) => {
    const diff = Math.abs(first - second);
    return palaceRelations[Math.min(diff, 12 - diff)] ?? null;
  };

  const pairKey = (first: string, second: string) => first < second ? `${first}:${second}` : `${second}:${first}`;
  const aspectsByPair = new Map<string, Data['aspects'][number]>();
  for (const aspect of data.aspects) {
    const key = pairKey(aspect.star1, aspect.star2);
    if (!aspectsByPair.has(key)) aspectsByPair.set(key, aspect);
  }
  const aspectBetween = (first: Star, second: Star) => aspectsByPair.get(pairKey(first.name, second.name));

  const lines: string[] = [];
  const mingStar = resolveStar(data.mingZhu);
  const duStar = resolveStar(data.mingDu.duZhu);

  if (mingStar && duStar) {
    const mingElem = qizhengStarElement(data.mingZhu) ?? data.enNan.mingElement;
    const duElem = qizhengStarElement(data.mingDu.duZhu) ?? '';
    const mSt = starState(mingStar);
    const dSt = starState(duStar);
    const [rel = qizhengData.masterRelations.controls] = matchRules(null, [
      { when: () => mingStar.name === duStar.name, produce: qizhengData.masterRelations.sameStar },
      { when: () => mingElem === duElem, produce: qizhengData.masterRelations.sameElement },
      { when: () => isSheng(duElem, mingElem), produce: qizhengData.masterRelations.supported },
      { when: () => isSheng(mingElem, duElem), produce: qizhengData.masterRelations.supports },
      { when: () => isKe(duElem, mingElem), produce: qizhengData.masterRelations.controlled },
    ]);
    const asp = mingStar.name === duStar.name ? null : aspectBetween(mingStar, duStar);
    lines.push(
      `命主与度主协同：命主${mingStar.name}（${mingStar.palace}·${mSt.label}）、度主${duStar.name}（${duStar.palace}·${dSt.label}），${rel}${asp ? `，且成${asp.type}吊照` : ''}。`,
    );
  }

  const resolveStars = (names: readonly string[]) => names.flatMap((name) => {
    const star = resolveStar(name);
    return star ? [star] : [];
  });
  const { enStars, yongStars, nanStars, chouStars, yuNuStars } = data.enNan;
  const enObjs = resolveStars(enStars), yongObjs = resolveStars(yongStars);
  const contactsWithMing = (star: Star, includeSelf = true) => ({
    toMingGong: palaceRelation(star.signIndex, data.mingGong),
    toMingStar: mingStar && (includeSelf || mingStar.name !== star.name) ? aspectBetween(star, mingStar) : null,
  });
  const contactLabels = (contact: ReturnType<typeof contactsWithMing>, verb: string) =>
    [contact.toMingGong && `${contact.toMingGong}${verb}命宫`,
      contact.toMingStar && `${contact.toMingStar.type}${verb === '照' ? '' : verb}命主`].filter(Boolean);

  const describeSupport = (role: string, list: Star[]) =>
    list.map((s) => {
      const st = starState(s);
      const links = contactLabels(contactsWithMing(s, false), '照');
      const power = st.strong ? '得位有力' : st.weak ? '失陷/逆行减力' : '中平';
      return `${role}${s.name}（${s.palace}·${st.label}·${power}${links.length ? `；${links.join('、')}` : ''}）`;
    });

  lines.push(`恩星助益：${describeSupport('恩', enObjs).join('；') || '无'}。`);
  lines.push(`用星生发：${describeSupport('用', yongObjs).join('；') || '无'}。`);

  // 3. 难星与仇星克制及同宫/三方解救链
  const threats: string[] = [];
  for (const nan of resolveStars(nanStars)) {
    const st = starState(nan);
    const contact = contactsWithMing(nan);
    if (!contact.toMingGong && !contact.toMingStar) continue;

    const describeRescue = (stars: Star[], role: '恩星' | '用星') => stars.flatMap((star) => {
      const position = palaceRelation(star.signIndex, nan.signIndex) ?? '';
      const aspect = aspectBetween(star, nan);
      const applies = role === '恩星'
        ? [position, aspect?.type ?? '', palaceRelation(star.signIndex, data.mingGong) ?? ''].some((contact) => supportContacts.has(contact))
        : controlContacts.has(position) || Boolean(aspect);
      if (!applies) return [];
      const labels = copy.rescueLabels[role];
      const tag = position === '同宫' || position === '三方' ? labels[position] : labels.other;
      return [`${role}${star.name}（${starState(star).label}·${tag}）`];
    });
    const hitTags = contactLabels(contact, '克').join('、');
    const rescueText = [...describeRescue(enObjs, '恩星'), ...describeRescue(yongObjs, '用星')].join('、') || copy.noRescue;
    threats.push(`难星${nan.name}（${nan.palace}·${st.label}，${hitTags}）→解救：${rescueText}`);
  }

  for (const chou of resolveStars(chouStars)) {
    const st = starState(chou);
    const hitEns = enObjs
      .map((en) => {
        const rel = palaceRelation(chou.signIndex, en.signIndex);
        const asp = aspectBetween(chou, en);
        return (hostileContacts.has(rel ?? '') || asp) ? `${en.name}（${asp?.type ?? rel}）` : null;
      })
      .filter((x): x is string => Boolean(x));
    const toMingGong = palaceRelation(chou.signIndex, data.mingGong);
    const confrontsMing = immediateContacts.has(toMingGong ?? '');
    if (!hitEns.length && !confrontsMing) continue;
    const mingCheck = mingStar && (supportContacts.has(palaceRelation(mingStar.signIndex, chou.signIndex) ?? '') || aspectBetween(mingStar, chou))
      ? `命主${mingStar.name}可制仇`
      : '';
    const hitDesc = [hitEns.length ? `伤恩星${hitEns.join('、')}` : '', confrontsMing ? `${toMingGong}临命` : ''].filter(Boolean).join('、');
    threats.push(`仇星${chou.name}（${chou.palace}·${st.label}，${hitDesc}）→制衡：${mingCheck || '须防恩星受克减力'}`);
  }

  lines.push(`难仇克制与解救链：${threats.join('；') || copy.noThreats}。`);
  if (yuNuStars?.length) {
    const yuNuHits = resolveStars(yuNuStars).flatMap((star) => {
      const links = contactLabels(contactsWithMing(star), '照');
      return links.length ? [`${star.name}（${star.palace}·${links.join('、')}）`] : [];
    });
    lines.push(`余奴犯主核验：${yuNuHits.length ? `${yuNuHits.join('、')}与命主/命宫交会，防同气余奴夺主减力` : `${yuNuStars.join('、')}未直接同宫或三方对照交会命主`}。`);
  }
  return lines.join('\n');
}

function buildQizhengCoreRulers(data: Data): string {
  const huaYaoLabels = copy.huaYaoLabels;
  const starByName = indexBy(data.stars, ({ name }) => qizhengStarName(name) ?? name);
  const formatMaster = (role: string, key: string) => {
    const name = qizhengStarName(key) ?? key;
    const star = starByName.get(name);
    return star ? `${role}${name}落${star.palace}，${star.signBranch}宫${star.xiu}宿${star.xiuDegree.toFixed(2)}度，${star.dignity}${star.retrograde ? '、逆行' : ''}` : `${role}${name}`;
  };
  const threeMasters = [
    formatMaster('命主', data.mingZhu),
    formatMaster('身主', masters[signs[data.shenGong]]),
    formatMaster('度主', data.mingDu.duZhu),
  ];
  const palaceRulers = data.twelvePalaces.map((palace) => {
    const ruler = masters[palace.signBranch];
    const star = starByName.get(qizhengStarName(ruler) ?? ruler);
    return `${palace.palace}${palace.signBranch}宫主${ruler}${star ? `飞${star.palace}［${star.dignity}］` : ''}`;
  });
  const huaLine = `生年（${data.shensha.basis.yearGanZhi}年·${data.tenStemTransforms.yearStem}干）十干化曜：${data.tenStemTransforms.transforms.map((item, idx) => `${huaYaoLabels[idx]}＝${item.star}（入${item.palace}）`).join('、')}。`;
  return `三主定位：${threeMasters.join('；')}。\n十二宫主飞宫：${palaceRulers.join('；')}。\n${huaLine}`;
}

function formatQizhengClock(value: string) {
  return value.replace(/(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})(?:\.000)?Z?/g,
    (_, year, month, day, clock) => `${year}年${Number(month)}月${Number(day)}日 ${clock}`);
}

const patternGrades = qizhengData.patternGrades;

function describeMeasuredLimit(limit: NonNullable<NonNullable<Data['timeLords']>['currentMajorLimit']>) {
  const ruler = qizhengStarName(limit.limitDuZhu) ?? limit.limitDuZhu;
  return `${limit.signBranch}宫${limit.palace}，限度${limit.limitXiu}宿${limit.limitXiuDegree.toFixed(2)}度，限度主星${ruler}${limit.isPostCycle ? `，第${limit.cycleNumber}轮` : ''}`;
}

function qizhengUpgradeHighlights(data: Data, limit: NonNullable<Data['timeLords']>['currentMajorLimit'] | null, hasFlow: boolean) {
  const transformations = data.tenStemTransforms.transforms.filter(({ role, protectsMing, harmsMing, turnsDifficult }) =>
    role === '天禄' || role === '天刑' || protectsMing || harmsMing || turnsDifficult);
  return [
    `${data.tenStemTransforms.yearStem}干化曜：${transformations.map((item) => `${item.role}${item.star}${item.harmsMing ? '克命' : item.turnsDifficult ? '转难' : item.protectsMing ? '护命' : ''}`).join('、')}。`,
    `古典格局：${data.patterns.map((pattern) => pattern.name).join('、') || '所核格局未见成格'}。`,
    limit ? `${hasFlow ? '流曜参考' : '出生基准'}洞微大限：${describeMeasuredLimit(limit)}。` : '',
  ].filter(Boolean);
}

const shortMasterToEnNanName: Record<string, string> = qizhengData.shortMasterToEnNanName;
const dongweiStandardPalaceYears: Record<string, number> = qizhengData.dongweiStandardPalaceYears;

function buildQizhengCompactFortune(
  data: Data,
  question: string,
  flowing: Data['flowing'],
  limits: Data['timeLords'],
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
): string {
  const birthYear = data.input.birth.year;
  const reference = flowing ? new Date(flowing.time.timestamp) : referenceTime;
  const civilReference = reference && Number.isFinite(new Date(reference).getTime())
    ? civilDateAtReference(reference, data.input.birth, 8) : undefined;
  // The question parser reads its reference timestamp as a Beijing civil date.
  const refTs = civilReference && civilDateTimeToUtcTimestamp(civilReference, 8);
  const maxYear = 2200;
  const fScope = inferFortuneScope(question, civilReference?.year, refTs, birthYear, timingMode, { minYear: 1900, maxYear });
  if (fScope.granularity === 'natal') return '';

  let targetYears = fScope.years.filter((y) => y >= birthYear);
  if (!targetYears.length) targetYears = [Math.max(fScope.referenceYear, birthYear)];
  while (targetYears.length < 3 && targetYears.at(-1)! < maxYear) targetYears.push(targetYears.at(-1)! + 1);
  if (targetYears.length > 5) targetYears = targetYears.slice(0, 5);

  const enNanRole = (shortMaster: string): string => {
    if (shortMaster === data.mingZhu) return '命主';
    const canonical = shortMasterToEnNanName[shortMaster] ?? shortMaster;
    if (data.enNan.enStars.includes(canonical)) return '恩';
    if (data.enNan.yongStars.includes(canonical)) return '用';
    if (data.enNan.chouStars.includes(canonical)) return '仇';
    if (data.enNan.nanStars.includes(canonical)) return '难';
    return '比';
  };

  let line1: string;
  const activeLimit = limits?.currentMajorLimit;
  if (limits && activeLimit) {
    const dwMaster = masters[activeLimit.signBranch];
    line1 = `洞微大限：${limits.nominalAge}虚岁行${activeLimit.signBranch}宫${activeLimit.palace}（${activeLimit.startNominalAge.toFixed(2)}–${activeLimit.endNominalAge.toFixed(2)}虚岁·主星${dwMaster}[${enNanRole(dwMaster)}]）${flowing ? `｜流年太岁${limits.annualBranch}入${limits.annualPalace.palace}` : '｜出生基准'}`;
  } else {
    const refNominalAge = Math.max(1, fScope.referenceYear - birthYear + 1);
    let cursor = 1;
    const stdLimits = Array.from({ length: 12 }, (_, step) => {
      const p = data.twelvePalaces[(12 - step) % 12];
      const span = dongweiStandardPalaceYears[p.palace] ?? 10;
      const startAge = cursor;
      const endAge = cursor + span;
      cursor = endAge;
      return { ...p, startAge, endAge };
    });
    const totalSpan = cursor - 1;
    const cycleAge = ((refNominalAge - 1) % totalSpan) + 1;
    const active = stdLimits.find((item) => cycleAge >= item.startAge && cycleAge < item.endAge) ?? stdLimits.at(-1)!;
    const dwMaster = masters[active.signBranch];
    line1 = `洞微大限：${refNominalAge}虚岁行${active.signBranch}宫${active.palace}（${active.startAge}–${active.endAge}岁·主星${dwMaster}[${enNanRole(dwMaster)}]·命宫十五年定式参考）｜命主${data.mingZhu}(${data.enNan.mingElement})`;
  }

  const yearEntries = [...new Set(targetYears)].map((y) => {
    const target = y === flowing?.time.flowYear ? flowing.time : resolveFlowTime({ kind: 'year', year: y }, data.input.birth);
    const minor = y === flowing?.time.flowYear && limits
      ? limits.currentMinorLimit
      : qizhengBirthdayMinorLimit(data.twelvePalaces, data.basis.utcTimestamp, Math.max(data.basis.utcTimestamp, target.timestamp),
        (data.basis.civilTimezone ?? data.basis.timezone), target.timestamp < data.basis.utcTimestamp ? (data.basis.civilTimezone ?? data.basis.timezone) : target.timezone, data.input.birth.timeZoneId);
    const gz = y === flowing?.time.flowYear && limits
      ? limits.annualGanZhi
      : target.timestamp < data.basis.utcTimestamp ? data.shensha.basis.yearGanZhi : getYearSixtyCycle(y);
    const masterShort = masters[minor.signBranch];
    const curTag = flowing && y === flowing.time.flowYear ? '·当前' : '';
    return `${y}${gz}(${minor.completedAge}周岁·小限${minor.signBranch}${minor.palace}·主星${masterShort}[${enNanRole(masterShort)}]${curTag})`;
  });
  const line2 = `流年小限：${yearEntries.join('｜')}（生日换岁，干支作立春对照）`;
  return `${line1}\n${line2}`;
}

export function renderQizhengData(data: Data, question: string, options: Input['prompt'], referenceTime?: string, timingMode?: FortuneTimingMode) {
  const topic = options?.topicId ?? 'general', subtopics = topics.subtopics as Record<string, { id: string; label: string }[]>;
  const subtopic = options?.subtopicId ? subtopics[topic]?.find((item) => item.id === options.subtopicId) : undefined;
  if (options?.subtopicId && !subtopic) throw new Error('所选子主题不属于当前主题。');
  const scope = options?.scope ?? (data.flowing ? 'full' : 'natal');
  if (scope !== 'natal' && !data.flowing) throw new Error('所选流曜范围需要原始流曜时点。');
  if (options?.eventDetail && (scope === 'natal' || !data.flowing?.period)) throw new Error('事件明细需要启用周期扫描并选择流曜范围。');
  const requiredKind = scope === 'yearly' ? 'year' : scope === 'monthly' ? 'month' : scope === 'daily' ? 'day' : undefined;
  if (requiredKind && data.flowing && (requiredKind === 'day' ? !['day', 'instant'].includes(data.flowing.time.kind) : data.flowing.time.kind !== requiredKind)) throw new Error('提示词范围与流曜时点类型不一致。');
  const starLines = data.stars.map((star) => `${star.name}：黄经${star.longitude.toFixed(4)}°，${star.xiu}宿${star.xiuDegree.toFixed(4)}°、${star.signBranch}宫、${star.palace}，${star.dignity}${star.retrograde === undefined ? '' : star.retrograde ? '，逆行' : '，顺行'}`);
  const relationLines = data.aspects.map((aspect) => `${aspect.star1}与${aspect.star2}${aspect.type}（夹角${aspect.actualAngle}°、偏差${aspect.orb}°、${aspect.closeness}）`);
  const flowing = scope !== 'natal' ? data.flowing : null;
  const limits = flowing || !data.flowing ? data.timeLords : null;
  const measuredLimit = limits?.currentMajorLimit ?? null;
  const compactFortune = options?.scope === 'natal' || (flowing && !limits)
    ? ''
    : buildQizhengCompactFortune(data, question, flowing, limits, referenceTime, timingMode);
  const flowText = flowing ? `【流曜取样】\n当地${formatQizhengClock(flowing.time.localDateTime)}（时区偏移${flowing.time.timezone >= 0 ? '+' : ''}${flowing.time.timezone}），协调世界时${formatQizhengClock(flowing.time.utcDateTime)}。${flowing.time.note}\n${flowing.stars.map((star) => `流曜${star.name}：${star.xiu}宿${star.xiuDegree.toFixed(4)}°，入本命${star.signBranch}宫${star.palace}，${star.dignity}`).join('；')}\n【流曜与本命吊照】\n${flowing.transits.map((item) => `${item.star1}与${item.star2}${item.type}（夹角${item.actualAngle}°、偏差${item.orb}°、${item.closeness}）`).join('；') || '未命中所列相位。'}\n${flowing.limitation}` : '';
  const limitText = limits && measuredLimit ? [
    '【行限】',
    flowing ? `${limits.ageNote}\n小限${limits.currentMinorLimit.signBranch}宫${limits.currentMinorLimit.palace}（${limits.currentMinorLimit.completedAge}周岁）；流年太岁${limits.annualBranch}入${limits.annualPalace.palace}，年支对照小限${limits.lichunMinorLimit.signBranch}宫${limits.lichunMinorLimit.palace}。` : '按出生时点列洞微大限基准。',
    `实测洞微大限：${describeMeasuredLimit(measuredLimit)}，自虚岁${measuredLimit.startNominalAge.toFixed(2)}起至${measuredLimit.endNominalAge.toFixed(2)}交入下一宫。`,
    `洞微十二宫：${limits.majorLimits.map((item) => `${item.signBranch}宫${item.palace}${Number(item.years.toFixed(2))}年`).join('、')}。`,
    limits.minorLimitBasis,
    '洞微百岁定式参考：以命宫十五年起限。',
    limits.limitation,
  ].join('\n') : flowing ? '【行限】\n未提供性别，不计算小限或洞微年分。' : '';
  const transformText = `【十干化曜】\n节气年干${data.tenStemTransforms.yearStem}。\n${data.tenStemTransforms.transforms.map((item) => {
    const effects = [item.protectsMing ? '护命' : '', item.harmsMing ? '克命' : '', item.turnsDifficult ? '吉化转难' : '',
      item.remainderOffends ? '余奴犯主' : '', item.controlledBy.length ? `同宫受${item.controlledBy.join('、')}制` : '',
      item.links.length ? item.links.map((link) => `${link.relation}${link.palace}`).join('、') : '',
      item.inGovernedPalace ? '入管库本宫' : '', item.inSensitivePalace ? '临忌宫' : '',
      item.favorsPalaces.length ? `关照${item.favorsPalaces.join('、')}` : ''].filter(Boolean);
    return `${item.role}${item.star}落${item.signBranch}宫${item.palace}，${item.palaceStrength}；对命主为${item.relToMingZhu}，对度主为${item.relToDuZhu}${effects.length ? `；${effects.join('、')}` : ''}。`;
  }).join('\n')}`;
  const patternText = `【古典格局】\n${data.patterns.map((pattern) =>
    `${pattern.name}，${pattern.category === 'auspicious' ? '吉格' : '凶格'}，${patternGrades[pattern.grade]}等：${pattern.evidence.join('；')}。`).join('\n') || '所核格局未见成格。'}`;
  const period = flowing?.period;
  const eventItems = period ? options?.eventDetail === 'full' ? period.events : period.events.slice(0, 20) : [];
  const eventText = period ? `【流曜周期事件】\n协调世界时 ${formatQizhengClock(new Date(period.startUtcMs).toISOString())} 至 ${formatQizhengClock(new Date(period.endUtcMs).toISOString())}（终点不含）。扫描流曜：${period.movingStars.join('、')}；本命：${period.natalStars.join('、')}；相位：${period.aspectTypes.join('、')}。共${period.events.length}项，提示词列出${eventItems.length}项${eventItems.length < period.events.length ? `，其余${period.events.length - eventItems.length}项见结构化结果` : ''}。\n事件聚集：${period.windows.map((window) => `${formatQizhengClock(new Date(window.startUtcMs).toISOString())}至${formatQizhengClock(new Date(window.endUtcMs).toISOString())}（${window.count}项：${window.kinds.map((kind) => `${kind.kind}${kind.count}项`).join('、')}）`).join('；') || '未形成多个事件的聚集窗口'}。\n${eventItems.map((event) => formatQizhengClock(event.text).replace(' UTC', ' 时区偏移')).join('\n') || '所列范围未见事件。'}\n${period.limitation}` : '';
  const crossingText = `${data.illumination.sunriseSunset.name}：${data.illumination.sunriseSunset.crossings.length ? data.illumination.sunriseSunset.crossings.map((event) => `${event.direction}${formatQizhengClock(event.localDateTime)}（时区偏移${event.timezone >= 0 ? '+' : ''}${event.timezone}）`).join('、') : data.illumination.sunriseSunset.status}`;
  const enNan = data.enNan;
  const focus = qizhengFocus[topic];
  const palacesByName = indexBy(data.twelvePalaces, (item) => item.palace);
  const starsByPalace = new Map<string, Star[]>();
  for (const star of data.stars) {
    const stars = starsByPalace.get(star.palace) ?? [];
    stars.push(star);
    starsByPalace.set(star.palace, stars);
  }
  const focusPalaces = focus.palaces.map((name) => {
    const palace = palacesByName.get(name)!;
    const stars = starsByPalace.get(name)?.map((star) => `${star.name}（${star.dignity}）`) ?? [];
    return `${name}${palace.signBranch}宫：${stars.join('、') || '无所列星曜'}`;
  });
  const subtask = options?.subtopicId ? focus.subtopics?.[options.subtopicId] : undefined;
  const genderLabel = data.input.gender === 'male' ? '男' : data.input.gender === 'female' ? '女' : '';
  const digestLines = [...buildMethodSituationDigest('qizheng', data, question), ...qizhengUpgradeHighlights(data, measuredLimit, Boolean(flowing))];
  const mingMethod = data.mingDu.method === '太阳同度立命' ? '太阳同度立命度' : '地平真上升点立命度';
  const text = formatSections([
    { title: '局势要点', lines: digestLines },
    { title: '七政四余本命', lines: [`${genderLabel ? `${kvLine('性别', genderLabel)}；` : ''}出生瞬时协调世界时${formatQizhengClock(data.basis.utcDateTime)}；时区偏移${data.basis.timezone >= 0 ? '+' : ''}${data.basis.timezone}；宫位取${data.basis.palaceTimeStandard === 'true-solar' ? '真太阳时' : '民用时间'}。\n命宫${signs[data.mingGong]}，身宫${signs[data.shenGong]}，命主${data.mingZhu}；${mingMethod}：${data.mingDu.xiu}宿${data.mingDu.xiuDegree.toFixed(2)}°（度主${data.mingDu.duZhu}）。\n${buildQizhengCoreRulers(data)}`] },
    { title: '十一星', lines: starLines },
    { lines: [options?.includeStarMeanings ? renderQizhengStarMeanings(data.stars) : ''] },
    { title: '吊照', lines: [relationLines.join('；') || '未命中所列相位。'] },
    { title: '神煞', lines: [`节气年${data.shensha.basis.yearGanZhi}、出生地民用日${data.shensha.basis.dayGanZhi}：${data.shensha.stars.map((star) => `${star.name}${star.value}`).join('、')}。\n扩展神煞：${data.shensha.extendedStars.map((star) => `${star.name}${star.value}`).join('、')}。${data.shensha.limitation}`] },
    { lines: [transformText] },
    { lines: [patternText] },
    { title: '恩难仇用', lines: [`${enNan.sect}（${enNan.sectSummary}），命主${enNan.mingZhu}${enNan.mingZhu === enNan.mingElement ? '' : `（五行${enNan.mingElement}）`}；恩${enNan.enStars.join('、')}，难${enNan.nanStars.join('、')}，仇${enNan.chouStars.join('、')}，用${enNan.yongStars.join('、')}。\n${enNan.interactions.map((item) => `${item.role}${item.star}与命主形成${item.aspect}吊照`).join('；') || '命主未见所列恩难交会。'}\n${enNan.limitation}`] },
    { title: '恩用仇难与星曜制衡关系', lines: [buildQizhengPatternRelations(data)] },
    { lines: [compactFortune ? `【行限与流年小限（压平精要）】\n${compactFortune}` : ''] },
    { lines: [flowText] },
    { lines: [limitText] },
    { lines: [eventText] },
    { title: '出生时天文背景', lines: [`太阳视高度${data.sky.sunAltitudeDegrees.toFixed(2)}°（${crossingText}）；${data.moonPhase.eightPhaseName}${data.moonPhase.waxing ? '盈' : '亏'}，月相角${data.moonPhase.phaseAngleDegrees.toFixed(2)}°，月面照明约${(data.moonPhase.illuminationFraction * 100).toFixed(1)}%，朔望月龄${data.moonPhase.approximateMoonAgeDays.toFixed(2)}日。\n前一四正${data.moonPhase.previous.name}：协调世界时 ${formatQizhengClock(new Date(data.moonPhase.previous.utcTimestamp).toISOString())}；${data.moonPhase.current ? `当前四正${data.moonPhase.current.name}；` : ''}下一四正${data.moonPhase.next.name}：协调世界时 ${formatQizhengClock(new Date(data.moonPhase.next.utcTimestamp).toISOString())}。`] },
    { lines: [formatSchoolAlgorithmSection(evaluateQizhengSchoolAlgorithms({ ...data, enNan }, options?.schools))] },
    { lines: [formatSchoolGuidance(options?.schools, qizhengSchools)] },
    { lines: [options?.includeClassics
      ? formatClassicExcerpts(
          selectQizhengClassics(
            [
              data.mingZhu,
              data.mingDu.duZhu,
              '太阳',
              '太阴',
              ...data.stars
                .filter((s) => s.palace === '命宫' || focus.palaces.includes(s.palace) || s.dignityStates.some((state) => state === 'temple' || state === 'exalted'))
                .map((s) => s.name),
              ...enNan.interactions.map((i) => i.star),
            ],
            {
              schools: options?.schools,
              scopeNote: `${labels[topic]}${scope === 'natal' ? '本命' : '本命与流曜'}`,
            },
          ).slice(0, 6),
          '典籍片段',
          { showEmptyNote: true },
        )
      : ''] },
    { title: '主题与任务', lines: [`主题：${labels[topic]}${subtopic ? `（${subtopic.label}）` : ''}；范围：${scope === 'natal' ? '本命' : '本命与指定流曜时点'}。\n${focusPalaces.length ? `建议优先核对：${focusPalaces.join('；')}。` : '建议结合问题核对全部宫位。'}\n${focus.task}${subtask ? ` ${subtask}` : ''}${topic === 'timing' && !flowing ? ' 当前未选择流曜资料，不能据此判断具体时机。' : ''}\n结合所列星宿、宫位与吊照解释传统取象，分开事实与推论，说明反证与触发边界。`] },
    { title: '限制', lines: [`${data.limitations.join('\n')}\n${data.mansionModel.limitation}`] },
    { lines: [`【问题】\n${question}`] },
  ]);
  return { text };
}
export async function qizheng(input: Input, context?: RuntimeContext, { timingMode }: FortuneTimingOptions = {}) {
  const data = await calculateQizhengData(input, context);
  const lines = [
    `命宫：${signs[data.mingGong]}，本命星曜${data.stars.length}颗。`,
    ...qizhengUpgradeHighlights(data, data.timeLords?.currentMajorLimit ?? null, Boolean(data.flowing)),
    `流曜：${data.flowing ? formatQizhengClock(data.flowing.time.localDateTime) : '未指定'}`,
  ];
  return { data, summary: { title: '七政四余', lines }, prompt: renderQizhengData(data, input.question, input.prompt, input.currentTime, timingMode) };
}

export async function promptForSavedQizheng(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext, referenceTime?: string, timingMode?: FortuneTimingMode) {
  const saved = data as Partial<Data> | null;
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  const mismatch = new Error('七政四余结果与出生资料不一致。');
  const expected = await calculateQizhengData(source, context, {
    verifyNatal(basis, stars) {
      if (!sameJsonValue(saved?.basis, basis, 1e-9) || !sameJsonValue(saved?.stars, stars, 1e-9)) throw mismatch;
    },
  });
  if (!sameJsonValue(data, expected, 1e-9)) throw mismatch;
  return renderQizhengData(expected, question, options ?? fallback, referenceTime, timingMode);
}
