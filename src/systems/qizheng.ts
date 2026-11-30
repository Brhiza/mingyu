import type { z } from 'zod';
import type { qizhengInput } from '../schema';
import { sameJsonValue } from '../json-value';
import { resolveQizhengOptions } from './defaults';
import { correctBirthClock, resolveBirthClock } from './birth-time';
import { getTwentyEightStarSevenStar, getYearSixtyCycle } from './ganzhi-foundation';
import { EARTHLY_BRANCHES, getVoidBranches } from './calendar';
import { inferFortuneScope } from '../router-model/fortune-scope';
import { getCivilDateTimeAtFixedOffset } from './huangji/civil-time';
import { mansionBoundaries, locateMansion } from './qizheng/mansions';
import { ascendantLongitude, positionsAt, skyAt } from './qizheng/positions';
import { resolveFlowTime, resolveFlowWindow } from './qizheng/flow-time';
import { timeLords } from './qizheng/time-lords';
import { browserQizhengPeriodDataset, qizhengPeriodShardName } from '../qizheng-period-data';
import type { RuntimeContext } from '../runtime-context';
import { scanPeriodEvents, unpackPrecomputedYearlyWindow } from './qizheng/period-events';
import { solarIllumination } from './astronomy/solar-illumination';
import { QIZHENG_PALACE_RULERS as masters, qizhengEnNan, qizhengShensha, qizhengStarName, qizhengStarElement, qizhengTenStemTransforms } from './qizheng/tradition';
import { detectQizhengPatterns } from './qizheng/patterns';
import { qizhengMoonPhase } from './qizheng/moon-phase';
import { qizhengFocus } from './qizheng/prompt-focus';
import { renderQizhengStarMeanings } from './qizheng/star-meanings';
import topics from './qizheng/prompt-topics.json';
import { formatSchoolGuidance, type SchoolGuidanceEntry } from '../prompt-selection';
import { evaluateQizhengSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { buildMethodSituationDigest } from './situation-digest';
import { formatClassicExcerpts, selectQizhengClassics } from './classics';

export const QIZHENG_ELEVEN_STARS = ['太阳', '太阴', '木星', '火星', '土星', '金星', '水星', '紫气', '月孛', '罗睺', '计都'] as const;
const qizhengSchools: Record<'guolao' | 'qintang', SchoolGuidanceEntry> = {
  guolao: {
    label: '果老星宗',
    task: '以命宫、命主及十一曜经纬庙旺为主，结合神煞、恩难仇用与限度生克核对吉凶。',
    basis: '《张果星宗》十一曜定局与限度法',
  },
  qintang: {
    label: '琴堂派',
    task: '重度主、命主与日月昼夜生克，兼察四余化气、五星朝拱与宫分清浊。',
    basis: '《琴堂指金》《五星集腋》论星度清浊',
  },
};

type Input = z.infer<typeof qizhengInput>;
type Source = Pick<Input, 'birth' | 'gender' | 'flow' | 'periodEvents' | 'options' | 'prompt'>;
const signs = [...'戌酉申未午巳辰卯寅丑子亥'];
const palaces = ['命宫', '财帛', '兄弟', '田宅', '男女', '奴仆', '妻妾', '疾厄', '迁移', '官禄', '福德', '相貌'];
const dignities: Record<string, readonly [string, string, string, string]> = {
  日: ['戌', '巳', '寅', '午'], 月: ['戌', '酉', '亥', '未'], 水: ['午', '子巳', '辰', '巳申'],
  金: ['辰', '午亥', '午', '辰酉'], 火: ['卯', '丑', '申', '卯戌'], 木: ['亥', '未亥', '未', '亥寅'], 土: ['丑', '卯辰', '午', '子丑'],
};
const aspects = [{ type: '同宫', angle: 0, orb: 8 }, { type: '六合', angle: 60, orb: 4 }, { type: '四正', angle: 90, orb: 6 }, { type: '三方', angle: 120, orb: 6 }, { type: '对照', angle: 180, orb: 8 }] as const;
const labels: Record<string, string> = { general: '通用', relationship: '感情', career: '事业', wealth: '财运', health: '身心', family: '家庭', academic: '学业', timing: '时机' };

type Palace = { palace: string; signIndex: number; signBranch: string };
function starsAt(timestamp: number, natalPalaces: Palace[], positions = positionsAt(timestamp), boundaries = mansionBoundaries(new Date(timestamp))) {
  const stars = positions.map((star) => {
    const signIndex = Math.floor(star.longitude / 30), signBranch = signs[signIndex], mansion = locateMansion(star.longitude, boundaries);
    const labels = ['庙', '旺', '喜', '乐'];
    const states = star.key ? dignities[star.key].flatMap((branches, index) => branches.includes(signBranch) ? [labels[index]] : []) : [];
    return { ...star, ...mansion, sevenStar: getTwentyEightStarSevenStar(mansion.xiu), signIndex, signBranch,
      palace: natalPalaces.find((palace) => palace.signIndex === signIndex)!.palace, dignity: star.key ? states.join('/') || '平' : '—' };
  });
  return { boundaries, stars };
}
type Star = ReturnType<typeof starsAt>['stars'][number];
function matchAspect(first: Star, second: Star, cross: boolean) {
  const raw = Math.abs(first.longitude - second.longitude), angle = Math.min(raw, 360 - raw);
  const rule = aspects.map((item) => ({ ...item, deviation: Math.abs(angle - item.angle) })).filter((item) => item.deviation <= item.orb).sort((a, b) => a.deviation / a.orb - b.deviation / b.orb)[0];
  if (!rule) return [];
  const ratio = rule.deviation / rule.orb;
  return [{ star1: `${cross ? '流曜' : ''}${first.name}`, star2: `${cross ? '本命' : ''}${second.name}`, type: rule.type, exactAngle: rule.angle,
    actualAngle: Number(angle.toFixed(4)), orb: Number(rule.deviation.toFixed(4)), allowedOrb: rule.orb, orbRatio: Number(ratio.toFixed(4)),
    closeness: ratio <= 1 / 3 ? '紧密' as const : ratio <= 2 / 3 ? '中等' as const : '宽松' as const,
    precisionClass: first.precision === '现代天文计算' && second.precision === '现代天文计算' ? '同层现代天文' as const : '混合模型' as const }];
}
const sortAspects = (items: ReturnType<typeof matchAspect>) => items.sort((a, b) => a.orbRatio - b.orbRatio || a.orb - b.orb);

type FlowSky = { positions: ReturnType<typeof positionsAt>; boundaries: ReturnType<typeof mansionBoundaries> };
type CalculationContext = Pick<RuntimeContext, 'qizhengPeriodData'> & {
  solarIllumination?: typeof solarIllumination;
  moonPhase?: typeof qizhengMoonPhase;
  flowSky?: Map<string, FlowSky>;
};
export async function calculateQizhengData(source: Source, context?: CalculationContext) {
  const input = { birth: source.birth, ...(source.gender ? { gender: source.gender } : {}), ...(source.flow ? { flow: source.flow } : {}), ...(source.periodEvents !== undefined ? { periodEvents: source.periodEvents } : {}), ...(source.options ? { options: source.options } : {}), ...(source.prompt ? { prompt: source.prompt } : {}) }, birth = input.birth;
  const clock = { year: birth.year, month: birth.month, day: birth.day, hour: birth.hour, minute: birth.minute, second: birth.second ?? 0,
    timezone: birth.timezone, timeZoneId: birth.timeZoneId, timeStandard: birth.timeStandard, ...(birth.timeStandard === 'true-solar' ? { longitude: birth.longitude } : {}) };
  const resolved = resolveBirthClock(clock), corrected = await correctBirthClock(clock, resolved), timestamp = resolved.utcTimestamp;
  const wall = getCivilDateTimeAtFixedOffset(new Date(corrected.timestamp), resolved.timezone);
  const timeBranchIndex = Math.floor((wall.hour + 1) / 2) % 12;
  const resolvedOptions = resolveQizhengOptions(source.options);
  const locations = positionsAt(timestamp, resolvedOptions);
  const sunSign = Math.floor(locations[0].longitude / 30), moonSign = Math.floor(locations[1].longitude / 30);
  const useAscendant = resolvedOptions.mingGongMethod === 'ascendant';
  const ascLon = useAscendant ? ascendantLongitude(timestamp, birth.latitude, birth.longitude) : undefined;
  const mingGong = useAscendant ? Math.floor(ascLon! / 30) % 12 : (sunSign - 3 + timeBranchIndex + 12) % 12;
  const shenGong = (moonSign - timeBranchIndex + 9 + 12) % 12;
  const twelvePalaces = palaces.map((palace, index) => ({ palace, signIndex: (mingGong + index) % 12, signBranch: signs[(mingGong + index) % 12] }));
  const { boundaries, stars } = starsAt(timestamp, twelvePalaces, locations);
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
  const illumination = (context?.solarIllumination ?? solarIllumination)({ timestamp, year: birth.year, month: birth.month, day: birth.day, latitude: birth.latitude, longitude: birth.longitude, timezone: resolved.timezone, timeZoneId: birth.timeZoneId });
  const moonPhase = (context?.moonPhase ?? qizhengMoonPhase)(timestamp);
  const mingZhu = masters[signs[mingGong]];
  const shensha = qizhengShensha(timestamp, resolved.timezone, { hourBranch: EARTHLY_BRANCHES[timeBranchIndex] });
  const enNan = qizhengEnNan({ daylight: illumination.daylight, mingZhu, stars, aspects: relations });
  const tenStemTransforms = qizhengTenStemTransforms({ yearStem: shensha.basis.yearGanZhi[0], mingZhu, mingDu, stars, palaces: twelvePalaces });
  const patterns = detectQizhengPatterns({
    stars, palaces: twelvePalaces, daylight: illumination.daylight, monthBranch: shensha.douBiaoBasis?.monthBranch,
    mingZhu, mingDu, transforms: tenStemTransforms.transforms, shensha: [...shensha.stars, ...shensha.extendedStars],
    voidBranches: getVoidBranches(shensha.basis.dayGanZhi),
  }).filter((pattern) => pattern.matched);
  const flowTime = input.flow ? resolveFlowTime(input.flow, birth) : null;
  const limits = input.gender ? timeLords({
    gender: input.gender, birthYear: birth.year, flowYear: flowTime?.flowYear ?? birth.year,
    birthTimestamp: timestamp, flowTimestamp: flowTime?.timestamp ?? timestamp, palaces: twelvePalaces,
    mingDu: { degreeInSign: mingDuDegreeInSign }, mansionBoundaries: boundaries,
  }) : null;
  const flowing = flowTime ? await (async () => {
    const key = `${resolvedOptions.nodeModel}:${flowTime.timestamp}`;
    let sky = context?.flowSky?.get(key);
    if (!sky) {
      sky = { positions: positionsAt(flowTime.timestamp, resolvedOptions), boundaries: mansionBoundaries(new Date(flowTime.timestamp)) };
      context?.flowSky?.set(key, sky);
    }
    const result = starsAt(flowTime.timestamp, twelvePalaces, sky.positions, sky.boundaries);
    let period: ReturnType<typeof scanPeriodEvents> | null = null;
    if (input.periodEvents && input.flow) {
      const window = resolveFlowWindow(input.flow, birth, flowTime);
      const { nodeModel } = resolvedOptions;
      let precomputedWindow: ReturnType<typeof unpackPrecomputedYearlyWindow> | undefined;
      if (input.flow.kind === 'year') {
        const { year } = input.flow;
        const shard = qizhengPeriodShardName(year);
        if (shard) {
          let load = context?.qizhengPeriodData;
          if (!load && typeof __MINGYU_WORKER_ASSETS__ !== 'undefined' && __MINGYU_WORKER_ASSETS__) {
            throw new Error('七政周期资源加载器未配置。');
          }
          if (!load && typeof __MINGYU_BROWSER_ASSETS__ !== 'undefined' && __MINGYU_BROWSER_ASSETS__) {
            load = browserQizhengPeriodDataset;
          }
          if (load) precomputedWindow = unpackPrecomputedYearlyWindow(await load(shard), year, nodeModel, window.startUtcMs, window.endUtcMs);
        }
      }
      period = scanPeriodEvents({ ...window, timezone: birth.timezone ?? flowTime.timezone, timeZoneId: birth.timeZoneId, nodeModel, natalStars: stars, palaces: twelvePalaces, precomputedWindow });
    }
    return { time: flowTime, mansionBoundaries: context?.flowSky ? result.boundaries.map((boundary) => ({ ...boundary })) : result.boundaries, stars: result.stars,
      transits: sortAspects(result.stars.flatMap((first) => stars.flatMap((second) => matchAspect(first, second, true)))), period,
      limitation: period ? '流曜盘为单点；周期事件仅覆盖所列星曜与相位。' : '仅列目标时刻流曜与本命吊照，不代表整个周期；未启用周期事件扫描。' }; })() : null;
  return { input, basis: { utcTimestamp: timestamp, utcDateTime: new Date(timestamp).toISOString(), localDateTime: resolved.localDateTime, timezone: resolved.timezone,
    timeZoneId: birth.timeZoneId ?? null, latitude: birth.latitude, longitude: birth.longitude, palaceTimeStandard: birth.timeStandard ?? 'civil', palaceClock: wall,
    trueSolarCorrection: corrected.correction ?? null, timeBranchIndex },
    mansionModel: { epoch: 'J2000 / ICRS', source: 'SIMBAD 距星坐标和自行；Astronomy Engine J2000 到目标日期真黄道变换', limitation: '现代距星坐标复原不等于某一历史历元的古赤道距度表；距宿界 1e-9° 内按边界处理。' },
    mansionBoundaries: boundaries, stars, mingGong, shenGong, mingZhu, mingDu, twelvePalaces, aspects: relations, shensha, enNan, tenStemTransforms, patterns,
    illumination, moonPhase, flowing, timeLords: limits,
    sky: { ...skyAt(timestamp, birth.latitude, birth.longitude), moonPhaseDegrees: moonPhase.phaseAngleDegrees, moonIlluminationFraction: moonPhase.illuminationFraction },
    limitations: ['洞微交限采用命度三度折一年；童限岁数及化曜格局按所列规则解释。', '紫炁为传统均速模型，罗睺/计都取北交点（升交点）/南交点（降交点）；安身宫依《星平会海》逆数法（《果老星宗》另重太阴所躔之宫），庙旺与吊照为传统规则，不证明现实结果。', ...(useAscendant && Math.abs(birth.latitude) > 66.5 ? ['纬度绝对值超过66.5度时，地平真上升点存在拱极跳变风险，立命度仅供参考。'] : []), '真太阳时仅用于命身宫与斗杓的生时，不改变天体计算瞬时或神煞的民用日干。'] };
}
type Data = Awaited<ReturnType<typeof calculateQizhengData>>;
const qizhengWeakPalaces: Record<string, string> = {
  日: '子辰', 月: '卯丑', 水: '寅亥', 金: '卯戌', 火: '辰酉', 木: '巳申', 土: '午未',
};
const elementSheng: Record<string, string> = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
const elementKe: Record<string, string> = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };

function buildQizhengPatternRelations(data: Data): string {
  const starByName = new Map(data.stars.map((star) => [qizhengStarName(star.name), star]));
  const resolveStar = (name: string) => starByName.get(qizhengStarName(name));

  const starState = (s: Star): { strong: boolean; weak: boolean; label: string } => {
    const isStrong = /庙|旺|喜|乐/.test(s.dignity);
    const isFall = Boolean(s.key && qizhengWeakPalaces[s.key]?.includes(s.signBranch));
    const tags: string[] = [];
    if (isStrong) tags.push(s.dignity);
    else if (isFall) tags.push('参考失陷(西占)');
    else tags.push(s.dignity === '—' ? '余奴' : '平');
    if (s.retrograde) tags.push('逆行');
    return { strong: isStrong && !s.retrograde, weak: isFall || Boolean(s.retrograde), label: tags.join('·') };
  };

  const palaceRelation = (idxA: number, idxB: number): string | null => {
    const diff = Math.abs(idxA - idxB);
    const dist = Math.min(diff, 12 - diff);
    if (dist === 0) return '同宫';
    if (dist === 4) return '三方';
    if (dist === 6) return '对照';
    if (dist === 3) return '四正';
    return null;
  };

  const aspectBetween = (s1: Star, s2: Star) =>
    data.aspects.find((a) => (a.star1 === s1.name && a.star2 === s2.name) || (a.star1 === s2.name && a.star2 === s1.name));

  const lines: string[] = [];
  const mingStar = resolveStar(data.mingZhu);
  const duStar = resolveStar(data.mingDu.duZhu);

  // 1. 命宫主与命度主协同
  if (mingStar && duStar) {
    const mingElem = qizhengStarElement(data.mingZhu) ?? data.enNan.mingElement;
    const duElem = qizhengStarElement(data.mingDu.duZhu) ?? '';
    const mSt = starState(mingStar);
    const dSt = starState(duStar);
    const rel = mingStar.name === duStar.name
      ? '命主与度主同星（气脉归一）'
      : mingElem === duElem
        ? '命主与度主五行比和'
        : elementSheng[duElem] === mingElem
          ? '度主生命主（得度相扶）'
          : elementSheng[mingElem] === duElem
            ? '命主生度主（气泄于度）'
            : elementKe[duElem] === mingElem
              ? '度主克命主（内耗受制）'
              : '命主克度主（以主制用）';
    const asp = mingStar.name === duStar.name ? null : aspectBetween(mingStar, duStar);
    lines.push(
      `命主与度主协同：命主${mingStar.name}（${mingStar.palace}·${mSt.label}）、度主${duStar.name}（${duStar.palace}·${dSt.label}），${rel}${asp ? `，且成${asp.type}吊照` : ''}。`,
    );
  }

  // 2. 恩星与用星得位助益
  const enObjs = data.enNan.enStars.map(resolveStar).filter((s): s is Star => Boolean(s));
  const yongObjs = data.enNan.yongStars.map(resolveStar).filter((s): s is Star => Boolean(s));
  const nanObjs = data.enNan.nanStars.map(resolveStar).filter((s): s is Star => Boolean(s));
  const chouObjs = data.enNan.chouStars.map(resolveStar).filter((s): s is Star => Boolean(s));

  const describeSupport = (role: string, list: Star[]) =>
    list.map((s) => {
      const st = starState(s);
      const toMingGong = palaceRelation(s.signIndex, data.mingGong);
      const toMingStar = mingStar && mingStar.name !== s.name ? aspectBetween(s, mingStar) : null;
      const links = [toMingGong ? `${toMingGong}照命宫` : '', toMingStar ? `${toMingStar.type}命主` : ''].filter(Boolean);
      const power = st.strong ? '得位有力' : st.weak ? '失陷/逆行减力' : '中平';
      return `${role}${s.name}（${s.palace}·${st.label}·${power}${links.length ? `；${links.join('、')}` : ''}）`;
    });

  lines.push(`恩星助益：${describeSupport('恩', enObjs).join('；') || '无'}。`);
  lines.push(`用星生发：${describeSupport('用', yongObjs).join('；') || '无'}。`);

  // 3. 难星与仇星克制及同宫/三方解救链
  const threats: string[] = [];
  for (const nan of nanObjs) {
    const st = starState(nan);
    const toMingGong = palaceRelation(nan.signIndex, data.mingGong);
    const toMingStar = mingStar ? aspectBetween(nan, mingStar) : null;
    if (!toMingGong && !toMingStar) continue;

    // 检查同宫/三方/对照解救：恩星通关化难生主、用星制难护主
    const enRescues = enObjs.flatMap((en) => {
      const relToNan = palaceRelation(en.signIndex, nan.signIndex);
      const relToMing = palaceRelation(en.signIndex, data.mingGong);
      const aspToNan = aspectBetween(en, nan);
      const enSt = starState(en);
      if (relToNan === '同宫' || relToNan === '三方' || aspToNan?.type === '同宫' || aspToNan?.type === '三方' || relToMing === '同宫' || relToMing === '三方') {
        const tag = relToNan === '同宫' ? '同宫化难' : relToNan === '三方' ? '三方化难' : '照命解救';
        return [`恩星${en.name}（${enSt.label}·${tag}）`];
      }
      return [];
    });
    const yongChecks = yongObjs.flatMap((yong) => {
      const relToNan = palaceRelation(yong.signIndex, nan.signIndex);
      const aspToNan = aspectBetween(yong, nan);
      const ySt = starState(yong);
      if (relToNan === '同宫' || relToNan === '三方' || relToNan === '对照' || aspToNan) {
        const tag = relToNan === '同宫' ? '同宫制难' : relToNan === '三方' ? '三方制难' : '吊照制难';
        return [`用星${yong.name}（${ySt.label}·${tag}）`];
      }
      return [];
    });
    const hitTags = [toMingGong ? `${toMingGong}克命宫` : '', toMingStar ? `${toMingStar.type}克命主` : ''].filter(Boolean).join('、');
    const rescueText = [...enRescues, ...yongChecks].join('、') || '无同宫/三方恩用明救，难星克制直接';
    threats.push(`难星${nan.name}（${nan.palace}·${st.label}，${hitTags}）→解救：${rescueText}`);
  }

  for (const chou of chouObjs) {
    const st = starState(chou);
    const hitEns = enObjs
      .map((en) => {
        const rel = palaceRelation(chou.signIndex, en.signIndex);
        const asp = aspectBetween(chou, en);
        return (rel === '同宫' || rel === '对照' || rel === '四正' || asp) ? `${en.name}（${asp?.type ?? rel}）` : null;
      })
      .filter((x): x is string => Boolean(x));
    const toMingGong = palaceRelation(chou.signIndex, data.mingGong);
    if (!hitEns.length && toMingGong !== '同宫' && toMingGong !== '对照') continue;
    const mingCheck = mingStar && (palaceRelation(mingStar.signIndex, chou.signIndex) === '同宫' || palaceRelation(mingStar.signIndex, chou.signIndex) === '三方' || aspectBetween(mingStar, chou))
      ? `命主${mingStar.name}可制仇`
      : '';
    const hitDesc = [hitEns.length ? `伤恩星${hitEns.join('、')}` : '', toMingGong === '同宫' || toMingGong === '对照' ? `${toMingGong}临命` : ''].filter(Boolean).join('、');
    threats.push(`仇星${chou.name}（${chou.palace}·${st.label}，${hitDesc}）→制衡：${mingCheck || '须防恩星受克减力'}`);
  }

  lines.push(`难仇克制与解救链：${threats.join('；') || '难星与仇星未与命宫、命主或恩星形成直接同宫/三方/四正/对照冲克'}。`);
  if (data.enNan.yuNuStars?.length) {
    const yuNuObjs = data.enNan.yuNuStars.map(resolveStar).filter((s): s is Star => Boolean(s));
    const yuNuHits = yuNuObjs.flatMap((y) => {
      const toMingGong = palaceRelation(y.signIndex, data.mingGong);
      const toMingStar = mingStar ? aspectBetween(y, mingStar) : null;
      if (!toMingGong && !toMingStar) return [];
      const link = [toMingGong ? `${toMingGong}照命宫` : '', toMingStar ? `${toMingStar.type}命主` : ''].filter(Boolean).join('、');
      return [`${y.name}（${y.palace}·${link}）`];
    });
    lines.push(`余奴犯主核验：${yuNuHits.length ? `${yuNuHits.join('、')}与命主/命宫交会，防同气余奴夺主减力` : `${data.enNan.yuNuStars.join('、')}未直接同宫或三方对照交会命主`}。`);
  }
  return lines.join('\n');
}

function buildQizhengCoreRulers(data: Data): string {
  const huaYaoLabels = ['天禄（爵禄主）', '天暗（暗昧耗）', '天福（福德救）', '天耗（破耗散）', '天荫（庇荫贵）', '天贵（清贵显）', '天刑（刑煞克）', '天印（权印信）', '天囚（羁绊困）', '天权（威权柄）'] as const;
  const starByName = new Map(data.stars.map((star) => [qizhengStarName(star.name), star]));
  const formatMaster = (role: string, key: string) => {
    const name = qizhengStarName(key) ?? key;
    const star = starByName.get(qizhengStarName(key));
    return star ? `${role}${name}落${star.palace}，${star.signBranch}宫${star.xiu}宿${star.xiuDegree.toFixed(2)}度，${star.dignity}${star.retrograde ? '、逆行' : ''}` : `${role}${name}`;
  };
  const threeMasters = [
    formatMaster('命主', data.mingZhu),
    formatMaster('身主', masters[signs[data.shenGong]]),
    formatMaster('度主', data.mingDu.duZhu),
  ];
  const palaceRulers = data.twelvePalaces.map((palace) => {
    const ruler = masters[palace.signBranch];
    const star = starByName.get(qizhengStarName(ruler));
    return `${palace.palace}${palace.signBranch}宫主${ruler}${star ? `飞${star.palace}［${star.dignity}］` : ''}`;
  });
  const huaLine = `生年（${data.shensha.basis.yearGanZhi}年·${data.tenStemTransforms.yearStem}干）十干化曜：${data.tenStemTransforms.transforms.map((item, idx) => `${huaYaoLabels[idx]}＝${item.star}（入${item.palace}）`).join('、')}。`;
  return `三主定位：${threeMasters.join('；')}。\n十二宫主飞宫：${palaceRulers.join('；')}。\n${huaLine}`;
}

function formatQizhengClock(value: string) {
  return value.replace(/(\d{4})-(\d{2})-(\d{2})T(\d{2}:\d{2}:\d{2})(?:\.000)?Z?/g,
    (_, year, month, day, clock) => `${year}年${Number(month)}月${Number(day)}日 ${clock}`);
}

const patternGrades = { high: '高', medium: '中', low: '低' } as const;

function describeMeasuredLimit(limit: NonNullable<NonNullable<Data['timeLords']>['currentMajorLimit']>) {
  const ruler = qizhengStarName(limit.limitDuZhu) ?? limit.limitDuZhu;
  return `${limit.signBranch}宫${limit.palace}，限度${limit.limitXiu}宿${limit.limitXiuDegree.toFixed(2)}度，限度主星${ruler}${limit.isPostCycle ? `，第${limit.cycleNumber}轮` : ''}`;
}

function qizhengUpgradeHighlights(data: Data, limit: NonNullable<Data['timeLords']>['currentMajorLimit'] | null, hasFlow: boolean) {
  const transformations = data.tenStemTransforms.transforms.filter(({ role, protectsMing, harmsMing, turnsDifficult }) =>
    role === '天禄' || role === '天刑' || protectsMing || harmsMing || turnsDifficult);
  return [
    `${data.tenStemTransforms.yearStem}干化曜：${transformations.map((item) => `${item.role}${item.star}${item.harmsMing ? '克命' : item.turnsDifficult ? '转难' : item.protectsMing ? '护命' : ''}`).join('、')}。`,
    `古典格局：${data.patterns.map((pattern) => pattern.name).join('、') || '所核十二格未见成格'}。`,
    limit ? `${hasFlow ? '流曜参考' : '出生基准'}洞微大限：${describeMeasuredLimit(limit)}。` : '',
  ].filter(Boolean);
}

const shortMasterToEnNanName: Record<string, string> = {
  日: '太阳', 月: '太阴', 水: '水星', 金: '金星', 火: '火星', 木: '木星', 土: '土星',
};
const dongweiStandardPalaceYears: Record<string, number> = {
  命宫: 15, 相貌: 10, 福德: 11, 官禄: 15, 迁移: 8, 疾厄: 7, 妻妾: 11, 奴仆: 4.5, 男女: 4.5, 田宅: 4.5, 兄弟: 5, 财帛: 5,
};

function buildQizhengCompactFortune(
  data: Data,
  question: string,
  flowing: Data['flowing'],
  limits: Data['timeLords'],
): string {
  const birthYear = data.input.birth.year;
  const refYear = flowing?.time.flowYear;
  const refTs = flowing?.time.timestamp;
  const maxYear = 2200;
  const fScope = inferFortuneScope(question, refYear, refTs, birthYear, undefined, { minYear: 1900, maxYear });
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
  if (limits) {
    const active = limits.dongweiStandard.activeLimit;
    const dwMaster = masters[active.signBranch];
    line1 = `洞微大限：${limits.nominalAge}虚岁行${active.signBranch}宫${active.palace}（${active.startAge}–${active.endAge}岁·主星${dwMaster}[${enNanRole(dwMaster)}]）｜流年太岁${limits.annualBranch}入${limits.annualPalace.palace}`;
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
    line1 = `洞微大限：${refNominalAge}虚岁行${active.signBranch}宫${active.palace}（${active.startAge}–${active.endAge}岁·主星${dwMaster}[${enNanRole(dwMaster)}]·常法定式）｜命主${data.mingZhu}(${data.enNan.mingElement})`;
  }

  const yearEntries = [...new Set(targetYears)].flatMap((y) => {
    const gz = getYearSixtyCycle(y);
    let computed = y === flowing?.time.flowYear ? limits : null;
    if (!computed && flowing && data.input.gender) {
      const target = resolveFlowTime({ kind: 'year', year: y }, data.input.birth);
      if (target.timestamp < data.basis.utcTimestamp) return [];
      computed = timeLords({ gender: data.input.gender, birthYear, flowYear: y, birthTimestamp: data.basis.utcTimestamp, flowTimestamp: target.timestamp, palaces: data.twelvePalaces });
    }
    const nominalAge = computed?.nominalAge ?? y - birthYear + 1;
    const minor = computed?.currentMinorLimit ?? data.twelvePalaces[(nominalAge - 1) % 12];
    const masterShort = masters[minor.signBranch];
    const role = enNanRole(masterShort);
    const curTag = y === fScope.referenceYear ? '·当前' : '';
    return `${y}${gz}(${nominalAge}虚岁·小限${minor.signBranch}${minor.palace}·主星${masterShort}[${role}]${curTag})`;
  });
  const line2 = `流年小限：${yearEntries.join('｜')}`;
  return `${line1}\n${line2}`;
}

export function renderQizhengData(data: Data, question: string, options: Input['prompt']) {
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
    : buildQizhengCompactFortune(data, question, flowing, flowing ? limits : null);
  const flowText = flowing ? `【流曜取样】\n当地${formatQizhengClock(flowing.time.localDateTime)}（时区偏移${flowing.time.timezone >= 0 ? '+' : ''}${flowing.time.timezone}），协调世界时${formatQizhengClock(flowing.time.utcDateTime)}。${flowing.time.note}\n${flowing.stars.map((star) => `流曜${star.name}：${star.xiu}宿${star.xiuDegree.toFixed(4)}°，入本命${star.signBranch}宫${star.palace}，${star.dignity}`).join('；')}\n【流曜与本命吊照】\n${flowing.transits.map((item) => `${item.star1}与${item.star2}${item.type}（夹角${item.actualAngle}°、偏差${item.orb}°、${item.closeness}）`).join('；') || '未命中所列相位。'}\n${flowing.limitation}` : '';
  const limitText = limits && measuredLimit ? [
    '【行限】',
    flowing ? `${limits.ageNote}\n小限${limits.currentMinorLimit.signBranch}宫${limits.currentMinorLimit.palace}；流年太岁${limits.annualBranch}入${limits.annualPalace.palace}。` : '按出生时点列洞微大限基准。',
    `实测洞微大限：${describeMeasuredLimit(measuredLimit)}，自虚岁${measuredLimit.startNominalAge.toFixed(2)}起至${measuredLimit.endNominalAge.toFixed(2)}交入下一宫。`,
    `洞微十二宫：${limits.majorLimits.map((item) => `${item.signBranch}宫${item.palace}${Number(item.years.toFixed(2))}年`).join('、')}。`,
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
    `${pattern.name}，${pattern.category === 'auspicious' ? '吉格' : '凶格'}，${patternGrades[pattern.grade]}等：${pattern.evidence.join('；')}。`).join('\n') || '所核十二格未见成格。'}`;
  const period = flowing?.period;
  const eventItems = period ? options?.eventDetail === 'full' ? period.events : period.events.slice(0, 20) : [];
  const eventText = period ? `【流曜周期事件】\n协调世界时 ${formatQizhengClock(new Date(period.startUtcMs).toISOString())} 至 ${formatQizhengClock(new Date(period.endUtcMs).toISOString())}（终点不含）。扫描流曜：${period.movingStars.join('、')}；本命：${period.natalStars.join('、')}；相位：${period.aspectTypes.join('、')}。共${period.events.length}项，提示词列出${eventItems.length}项${eventItems.length < period.events.length ? `，其余${period.events.length - eventItems.length}项见结构化结果` : ''}。\n事件聚集：${period.windows.map((window) => `${formatQizhengClock(new Date(window.startUtcMs).toISOString())}至${formatQizhengClock(new Date(window.endUtcMs).toISOString())}（${window.count}项：${window.kinds.map((kind) => `${kind.kind}${kind.count}项`).join('、')}）`).join('；') || '未形成多个事件的聚集窗口'}。\n${eventItems.map((event) => formatQizhengClock(event.text).replace(' UTC', ' 时区偏移')).join('\n') || '所列范围未见事件。'}\n${period.limitation}` : '';
  const crossingText = `${data.illumination.sunriseSunset.name}：${data.illumination.sunriseSunset.crossings.length ? data.illumination.sunriseSunset.crossings.map((event) => `${event.direction}${formatQizhengClock(event.localDateTime)}（时区偏移${event.timezone >= 0 ? '+' : ''}${event.timezone}）`).join('、') : data.illumination.sunriseSunset.status}`;
  const enNan = data.enNan;
  const focus = qizhengFocus[topic];
  const focusPalaces = focus.palaces.map((name) => {
    const palace = data.twelvePalaces.find((item) => item.palace === name)!;
    const stars = data.stars.filter((star) => star.palace === name).map((star) => `${star.name}（${star.dignity}）`);
    return `${name}${palace.signBranch}宫：${stars.join('、') || '无所列星曜'}`;
  });
  const subtask = options?.subtopicId ? focus.subtopics?.[options.subtopicId] : undefined;
  const genderLabel = data.input.gender === 'male' ? '男' : data.input.gender === 'female' ? '女' : '';
  const digestLines = [...buildMethodSituationDigest('qizheng', data, question), ...qizhengUpgradeHighlights(data, measuredLimit, Boolean(flowing))];
  const mingMethod = data.mingDu.method === '太阳同度立命' ? '太阳同度立命度' : '地平真上升点立命度';
  const text = [`【局势要点】\n${digestLines.join('\n')}`,
    `【七政四余本命】\n${genderLabel ? `性别：${genderLabel}；` : ''}出生瞬时协调世界时${formatQizhengClock(data.basis.utcDateTime)}；时区偏移${data.basis.timezone >= 0 ? '+' : ''}${data.basis.timezone}；宫位取${data.basis.palaceTimeStandard === 'true-solar' ? '真太阳时' : '民用时间'}。\n命宫${signs[data.mingGong]}，身宫${signs[data.shenGong]}，命主${data.mingZhu}；${mingMethod}：${data.mingDu.xiu}宿${data.mingDu.xiuDegree.toFixed(2)}°（度主${data.mingDu.duZhu}）。\n${buildQizhengCoreRulers(data)}`,
    `【十一星】\n${starLines.join('\n')}`,
    options?.includeStarMeanings ? renderQizhengStarMeanings(data.stars) : '',
    `【吊照】\n${relationLines.join('；') || '未命中所列相位。'}`,
    `【神煞】\n节气年${data.shensha.basis.yearGanZhi}、出生地民用日${data.shensha.basis.dayGanZhi}：${data.shensha.stars.map((star) => `${star.name}${star.value}`).join('、')}。\n扩展神煞：${data.shensha.extendedStars.map((star) => `${star.name}${star.value}`).join('、')}。${data.shensha.limitation}`,
    transformText,
    patternText,
    `【恩难仇用】\n${enNan.sect}（${enNan.sectSummary}），命主${enNan.mingZhu}${enNan.mingZhu === enNan.mingElement ? '' : `（五行${enNan.mingElement}）`}；恩${enNan.enStars.join('、')}，难${enNan.nanStars.join('、')}，仇${enNan.chouStars.join('、')}，用${enNan.yongStars.join('、')}。\n${enNan.interactions.map((item) => `${item.role}${item.star}与命主形成${item.aspect}吊照`).join('；') || '命主未见所列恩难交会。'}\n${enNan.limitation}`,
    `【恩用仇难与星曜制衡关系】\n${buildQizhengPatternRelations(data)}`,
    compactFortune ? `【行限与流年小限（压平精要）】\n${compactFortune}` : '',
    flowText,
    limitText,
    eventText,
    `【出生时天文背景】\n太阳视高度${data.sky.sunAltitudeDegrees.toFixed(2)}°（${crossingText}）；${data.moonPhase.eightPhaseName}${data.moonPhase.waxing ? '盈' : '亏'}，月相角${data.moonPhase.phaseAngleDegrees.toFixed(2)}°，月面照明约${(data.moonPhase.illuminationFraction * 100).toFixed(1)}%，朔望月龄${data.moonPhase.approximateMoonAgeDays.toFixed(2)}日。\n前一四正${data.moonPhase.previous.name}：协调世界时 ${formatQizhengClock(new Date(data.moonPhase.previous.utcTimestamp).toISOString())}；${data.moonPhase.current ? `当前四正${data.moonPhase.current.name}；` : ''}下一四正${data.moonPhase.next.name}：协调世界时 ${formatQizhengClock(new Date(data.moonPhase.next.utcTimestamp).toISOString())}。`,
    formatSchoolAlgorithmSection(evaluateQizhengSchoolAlgorithms({ ...data, enNan }, options?.schools)),
    formatSchoolGuidance(options?.schools, qizhengSchools),
    options?.includeClassics
      ? formatClassicExcerpts(
          selectQizhengClassics(
            [
              data.mingZhu,
              data.mingDu.duZhu,
              '太阳',
              '太阴',
              ...data.stars
                .filter((s) => s.palace === '命宫' || focus.palaces.includes(s.palace) || /庙|旺/.test(s.dignity))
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
      : '',
    `【主题与任务】\n主题：${labels[topic]}${subtopic ? `（${subtopic.label}）` : ''}；范围：${scope === 'natal' ? '本命' : '本命与指定流曜时点'}。\n${focusPalaces.length ? `建议优先核对：${focusPalaces.join('；')}。` : '建议结合问题核对全部宫位。'}\n${focus.task}${subtask ? ` ${subtask}` : ''}${topic === 'timing' && !flowing ? ' 当前未选择流曜资料，不能据此判断具体时机。' : ''}\n结合所列星宿、宫位与吊照解释传统取象，分开事实与推论，说明反证与触发边界。`,
    `【限制】\n${data.limitations.join('\n')}\n${data.mansionModel.limitation}`,
    `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export async function qizheng(input: Input, context?: RuntimeContext) {
  const data = await calculateQizhengData(input, context);
  const lines = [
    `命宫：${signs[data.mingGong]}，本命星曜${data.stars.length}颗。`,
    ...qizhengUpgradeHighlights(data, data.timeLords?.currentMajorLimit ?? null, Boolean(data.flowing)),
    `流曜：${data.flowing ? formatQizhengClock(data.flowing.time.localDateTime) : '未指定'}`,
  ];
  return { data, summary: { title: '七政四余', lines }, prompt: renderQizhengData(data, input.question, input.prompt) };
}

export function toLegacyQizhengChart(expected: Data) {
  const { tenStemTransforms: _transforms, patterns: _patterns, ...legacy } = expected;
  const { input, flowing, basis, twelvePalaces } = legacy;
  const oldLimits = flowing && input.gender ? timeLords({
    gender: input.gender, birthYear: input.birth.year, flowYear: flowing.time.flowYear,
    birthTimestamp: basis.utcTimestamp, flowTimestamp: flowing.time.timestamp, palaces: twelvePalaces,
  }) : null;
  const limitations = [...legacy.limitations];
  limitations[0] = '命宫宿度与洞微百岁定式已提供参考；实测交限童限岁数依各派校法不同，未作唯一裁定。';
  limitations[limitations.length - 1] = '真太阳时只校正命身宫的时辰，不改变天体实际计算瞬时或神煞的民用日干。';
  if (limitations.length === 4) limitations[2] = '高纬度（|纬度| > 66.5°）极圈范围内地平真上升点存在拱极跳变风险，立命度仅供参考。';
  return {
    ...legacy,
    timeLords: oldLimits,
    shensha: { basis: legacy.shensha.basis, stars: legacy.shensha.stars, limitation: '只列传统年支及日干对应，不直接推断现实结果。' },
    limitations,
  };
}

function matchesLegacyQizheng(data: unknown, expected: Data) {
  if (!data || typeof data !== 'object' || 'tenStemTransforms' in data || 'patterns' in data) return false;
  return sameJsonValue(data, toLegacyQizhengChart(expected), 1e-9);
}

export async function promptForSavedQizheng(data: unknown, source: Source, question: string, options?: Input['prompt'], context?: RuntimeContext) {
  const expected = await calculateQizhengData(source, context);
  // 天文库内部缓存导致末位浮点抖动；字段和文本仍严格一致，数值允许 1e-9 的绝对误差。
  if (!sameJsonValue(data, expected, 1e-9) && !matchesLegacyQizheng(data, expected)) throw new Error('七政四余结果与出生资料不一致。');
  const fallback = source.prompt ? { ...source.prompt, includeClassics: false } : undefined;
  return renderQizhengData(expected, question, options ?? fallback);
}
