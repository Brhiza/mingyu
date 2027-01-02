import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { zodiacSignIndex } from '../astronomy/circle-math';
import { transitArc } from '../astrology/transit-arc';
import { DAY_MS, timestampToJulianDay } from '../shared/julian-day';
import { evaluateAspectContact } from '../astrology/aspects';
import { WESTERN_SIGNS_ZH as signs, WESTERN_PLANET_NAMES_ZH } from '../astrology/constants';
import { embeddedEphemeris, getEmbeddedEphemerisEpoch, refineStationMotion } from '../astrology/ephemeris';
import { majorAspectRules } from '../astrology/natal-aspects';
import { calendarProfectionAge, profectionPlacement } from '../astrology/profection';
import { allowsAstroSupplement, resolveAstroTimingWindow } from './annual-window';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { AstrolabeIndependentData } from '../astrolabe';
import { classicalRulers } from './compact-basics';

const OUTER_TRANSIT_BODIES = ['jupiter', 'saturn', 'uranus', 'neptune', 'pluto'] as const;
const NATAL_TRANSIT_BODIES = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', ...OUTER_TRANSIT_BODIES]);

type TransitFacts = { signLine: string; transitLine: string };

let transitCacheEpoch = -1;
const recentTransitFacts = new Map<string, TransitFacts>();

function ensureTransitCacheEpoch() {
  const epoch = getEmbeddedEphemerisEpoch();
  if (transitCacheEpoch !== epoch) {
    recentTransitFacts.clear();
    transitCacheEpoch = epoch;
  }
}

function rememberTransit<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
  if (cache.size >= limit) cache.delete(cache.keys().next().value!);
  cache.set(key, value);
  return value;
}

/** 推运提问未显式传 flow 时，纯渲染期补充轻量木土天海冥行运落座与本命紧密过境，不动序列化 data。 */
export function buildLightweightOuterTransitSection(
  data: AstrolabeIndependentData,
  question: string,
  referenceTime?: string,
  timingMode?: FortuneTimingMode,
  hasExistingFlow = false,
): string {
  const facts = readOuterTransitFacts(data, question, referenceTime, timingMode, hasExistingFlow);
  return facts ? [
    hasExistingFlow ? '【外行星过境】' : '【推运参考】',
    facts.signLine,
    facts.transitLine,
  ].join('\n') : '';
}

function readOuterTransitFacts(
  data: AstrolabeIndependentData,
  question: string,
  referenceTime: string | undefined,
  timingMode: FortuneTimingMode | undefined,
  hasExistingFlow: boolean,
): TransitFacts | undefined {
  if (data.flow?.period || (data.flow && !data.flow.transit)) return;
  const timing = resolveAstroTimingWindow(data, question, referenceTime, timingMode);
  if (!timing?.canSupplement || timing.scope.granularity === 'natal') return;
  const { civil, refTs: parsedRefTs, refWall, refYear, scope, requested, intervals } = timing;
  if (intervals?.every(({ until }) => until <= parsedRefTs)) return;

  const multiYear = requested.some((y) => y >= refYear + 2);
  if (hasExistingFlow && !multiYear && !intervals) return;

  const natalTargets = [
    ...data.angles.filter((a) => a.id === 'asc' || a.id === 'mc').map((a) => ({ id: a.id, name: a.name, longitude: a.longitude })),
    ...data.points.filter((p) => NATAL_TRANSIT_BODIES.has(p.id))
      .map((p) => ({ id: p.id, name: p.name, longitude: p.longitude })),
  ];
  const candidates = (requested.length ? requested : scope.years).filter(year => year >= refYear);
  if (!candidates.length) return;
  // 限制真正计算的目标年数，不从基准日逐日扫过未提问的年份。
  const endLimit = Date.UTC(2101, 0, 1);
  if (parsedRefTs >= endLimit) return;
  const scanLimit = new Date(civil.toWall(endLimit - 1));
  const years = candidates.filter(year => year <= scanLimit.getUTCFullYear() && year <= 2100).slice(0, requested.length ? 3 : 2);
  const allowedYears = new Set(years);
  const omitted = requested.filter(year => !allowedYears.has(year));
  const limitNote = omitted.length
    ? `过境自参考时刻向后，限至2100年，最多补排三个所问年份；未扫描${omitted.join('、')}年。` : '';
  if (!years.length) return { signLine: '', transitLine: limitNote };
  const windows = years.flatMap(year => {
    const start = Math.max(parsedRefTs, civil.fromWall(Date.UTC(year, 0, 1)));
    const end = Math.min(endLimit, civil.fromWall(Date.UTC(year + 1, 0, 1)));
    const spans = (intervals ?? [{ from: start, until: end }]).flatMap(({ from, until }) => {
      const left = Math.max(from, start), right = Math.min(until, end);
      return left < right ? [{ year, left, right }] : [];
    }).sort((a, b) => a.left - b.left);
    // 并列年龄和年份可能描述同一段。先做并集，免得同一星历根因夹区不同而重复计数。
    const selected: typeof spans = [];
    for (const span of spans) {
      const prior = selected.at(-1);
      if (!prior || prior.right < span.left) selected.push(span);
      else prior.right = Math.max(prior.right, span.right);
    }
    return selected;
  });
  if (!windows.length) return { signLine: '', transitLine: '所问区间早于参考时刻或超出星历范围，未补推过境。' };
  const { birth } = data.input;
  const partialEnd = windows.some(w => w.right === endLimit) ? `（扫描至${scanLimit.toISOString().slice(0, 10)}）` : '';
  const yearLabel = years.length === 1 && years[0] === refYear ? `${refYear}年内`
    : requested.length ? `${years.join('、')}年` : '近两年';
  const windowLabel = intervals
    ? `所问区间（仅取参考时刻起的区间内过境${partialEnd}）`
    : `${yearLabel}${partialEnd}`;
  ensureTransitCacheEpoch();
  const useProfection = allowsAstroSupplement(data, 'profection');
  const key = JSON.stringify([parsedRefTs, birth.year, birth.timeZoneId, birth.timezone, data.basis.utcDateTime,
    natalTargets, windows, windowLabel, limitNote, useProfection]);
  const facts = recentTransitFacts.get(key);
  if (facts) return facts;

  const refYmd = new Date(refWall).toISOString().slice(0, 10);
  const refJd = timestampToJulianDay(parsedRefTs);
  const currentOuter = OUTER_TRANSIT_BODIES.map((id) => {
    const pos = refineStationMotion(embeddedEphemeris.position(id, refJd), embeddedEphemeris, id, refJd);
    return {
      id,
      name: WESTERN_PLANET_NAMES_ZH[id] ?? id,
      longitude: pos.lon,
      sign: signs[zodiacSignIndex(pos.lon)],
      retrograde: pos.retrograde,
    };
  });
  const signLine = `当期外行星落座（${refYmd}）：${currentOuter.map((p) => `${p.name}${p.sign}${p.retrograde ? '逆' : ''}`).join('、')}`;
  const ascSignIdx = zodiacSignIndex(data.angles.find(({ id }) => id === 'asc')!.longitude);
  const ascRulerName = classicalRulers[ascSignIdx]!.name;
  const annualRuler = (age: number) => classicalRulers[profectionPlacement(ascSignIdx, age).signIndex]!.name;
  const natalTs = parseIsoTimestamp(data.basis.utcDateTime);
  const currentProfLordName = useProfection ? annualRuler(calendarProfectionAge(natalTs, parsedRefTs, birth).years) : undefined;

  type TransitHit = { year: number; at: number; mid: string; nid: string; type: string; moving: string; label: string; target: string; deviation: number; isExact: boolean };
  const contacts = new Map<string, TransitHit[]>();
  for (const { left, right, year } of windows) {
    for (const moving of currentOuter) {
      // 同一民用年共享一条 UTC [-1, +1] 天外延轨道，消除跨月/跨日问法的缓存抖动；
      // 交点与驻点仍严格按当前半开窗 [left, right) 裁切。
      const trackStart = Date.UTC(year - 1, 11, 31);
      const trackEnd = Date.UTC(year + 1, 0, 2);
      const track = transitArc(moving.id, Math.min(trackStart, Math.floor(left / DAY_MS) * DAY_MS), Math.max(trackEnd, right));
      const extrema = [...new Set([left, ...track.extrema.filter(at => at > left && at < right), Math.max(left, right - 1)])];
      for (const nat of natalTargets) {
        for (const { type, label, angle } of majorAspectRules) {
          const maxOrb = angle === 60 || angle === 120 ? 1.5 : 2;
          const id = `${year}:${moving.id}:${nat.id}:${type}`;
          const add = (at: number, isExact: boolean) => {
            const { deviation } = evaluateAspectContact(track.sample(at), nat.longitude, angle, maxOrb);
            if (deviation > maxOrb) return;
            const matches = contacts.get(id) ?? [];
            if (!matches.some(hit => hit.at === at && hit.isExact === isExact)) {
              matches.push({ year, at, mid: moving.id, nid: nat.id, type, moving: moving.name, label, target: nat.name, deviation, isExact });
              contacts.set(id, matches);
            }
          };
          for (const offset of angle > 0 && angle < 180 ? [angle, -angle] : [angle]) {
            for (const { at } of track.crossings(nat.longitude + offset, left, right)) add(at, true);
          }
          // 没有精确成相时，最紧接触只能发生在停驻处或问期边界。
          if (!contacts.get(id)?.some(hit => hit.isExact)) for (const at of extrema) add(at, false);
        }
      }
    }
  }
  const stamp = (at: number) => new Date(civil.toWall(Math.floor(at))).toISOString().slice(0, 19).replace('T', ' ');
  const deduped: Array<TransitHit & { spanNote?: string }> = [...contacts.values()].map(list => {
    const exact = list.filter(hit => hit.isExact).sort((a, b) => a.at - b.at);
    if (!exact.length) return list.sort((a, b) => a.deviation - b.deviation || a.at - b.at)[0]!;
    const spanNote = exact.length > 1 ? `共${exact.length}次，另见${exact.slice(1).map(h => stamp(h.at).slice(5)).join('、')}` : undefined;
    return { ...exact[0]!, spanNote };
  });
  const byYear = new Map<number, Array<TransitHit & { spanNote?: string }>>();
  for (const hit of deduped) {
    const arr = byYear.get(hit.year) ?? [];
    arr.push(hit);
    byYear.set(hit.year, arr);
  }
  const yearsSorted = [...byYear.keys()].sort((a, b) => a - b);
  const perYearCap = 22;
  const picked: Array<TransitHit & { spanNote?: string }> = [];
  for (const y of yearsSorted) {
    const yearProfLords = new Set(currentProfLordName ? [
      annualRuler(Math.max(0, y - birth.year - 1)),
      annualRuler(Math.max(0, y - birth.year)),
      currentProfLordName,
    ] : []);
    const priorityScore = (h: TransitHit) => {
      const isHard = h.type === 'conjunction' || h.type === 'square' || h.type === 'opposition';
      const isSlowTarget = h.nid === 'uranus' || h.nid === 'neptune' || h.nid === 'pluto';
      const isSlowMover = h.mid === 'uranus' || h.mid === 'neptune' || h.mid === 'pluto';
      return h.deviation
        + (!h.isExact ? 2.5 : 0)
        + (isHard ? -0.4 : 0.25)
        + (isHard && isSlowTarget ? -0.35 : 0)
        + (h.isExact && h.mid === 'jupiter' && isSlowTarget ? -0.35 : 0)
        + (h.deviation <= 1.5 && isSlowMover ? -0.3 : 0)
        + (['sun', 'moon', 'asc', 'mc'].includes(h.nid) ? -0.25 : 0)
        + (h.mid === 'jupiter' || h.mid === 'saturn' ? -0.25 : 0)
        + (h.target === ascRulerName || yearProfLords.has(h.target) ? -0.4 : 0)
        + (h.nid === 'mercury' || h.nid === 'venus' ? -0.15 : 0);
    };
    const items = (byYear.get(y) ?? []).sort((a, b) => priorityScore(a) - priorityScore(b) || a.at - b.at);
    const yearPicked = items.slice(0, perYearCap);
    const hasSlowOuter = yearPicked.some((h) => h.mid === 'pluto' || h.mid === 'uranus' || h.mid === 'neptune');
    if (!hasSlowOuter && yearPicked.length) {
      const slowFallback = items.slice(perYearCap).find((h) => h.mid === 'pluto' && h.deviation <= 1.5)
        ?? items.slice(perYearCap).find((h) => (h.mid === 'uranus' || h.mid === 'neptune' || h.mid === 'pluto') && h.deviation <= 1.5);
      if (slowFallback) yearPicked[yearPicked.length - 1] = slowFallback;
    }
    picked.push(...yearPicked);
  }
  if (!picked.some((h) => h.mid === 'pluto')) {
    const tightPluto = deduped
      .filter((h) => h.mid === 'pluto' && h.deviation <= 1.5)
      .sort((a, b) => a.deviation - b.deviation || a.at - b.at)[0];
    if (tightPluto) {
      const index = picked.map(h => h.year).lastIndexOf(tightPluto.year);
      if (index >= 0) picked[index] = tightPluto;
    }
  }
  const cappedPicked = picked
    .slice(0, 66)
    .sort((a, b) => a.at - b.at);
  const topHits = cappedPicked.map((h) => {
    const devLabel = h.isExact ? '过境成相' : `最紧偏差${h.deviation < 0.005 ? '<0.005' : h.deviation.toFixed(3)}°`;
    return `${stamp(h.at)}${h.spanNote ? `(${h.spanNote})` : ''}行运${h.moving}${h.label}本命${h.target}(${devLabel})`;
  });
  let transitLine: string;
  if (!topHits.length) {
    transitLine = `${windowLabel}未检出外行星对上升、中天及本命十星的紧密主相位。`;
  } else if (topHits.length <= 4) {
    transitLine = `${windowLabel}重点过境触发：${topHits.join('；')}。`;
  } else {
    const chunks: string[] = [];
    for (let i = 0; i < topHits.length; i += 4) {
      const suffix = i + 4 >= topHits.length ? '。' : '';
      chunks.push(`${topHits.slice(i, i + 4).join('；')}${suffix}`);
    }
    transitLine = `${windowLabel}重点过境触发：\n${chunks.join('\n')}`;
  }
  if (deduped.length > cappedPicked.length) transitLine += `\n同年同相位合并后共${deduped.length}组，择列${cappedPicked.length}组。`;
  if (limitNote) transitLine += `\n${limitNote}`;
  return rememberTransit(recentTransitFacts, key, { signLine, transitLine: `出生地当地时间，按星历黄经分停逆段数值求根，未成相者列窗口内最紧偏差。\n${transitLine}` }, 96);
}
