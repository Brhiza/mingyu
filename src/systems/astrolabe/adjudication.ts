import { formatOrb } from '../astronomy/circle-math';
import copy from './astrolabe-interpretation.json';
import { formatCivilDate, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { isMinorAge } from '../minor-guard';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { allowsAstroSupplement, resolveAstroTimingWindow } from './annual-window';
import { calendarProfectionAge, profectionPlacement } from '../astrology/profection';
import { formatZodiacDegree, shortestArcDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { evaluateAspectContact } from '../astrology/aspects';
import { WESTERN_PLANETS, WESTERN_SIGNS_ZH } from '../astrology/constants';
import { evaluateNatalAngleAspects, MAJOR_ASPECT_TYPES, majorAspectRules } from '../astrology/natal-aspects';
import { CLASSICAL_PLANETS, summarizeCoreHouseRulers } from '../astrology/dignities';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { DEG } from 'caelus';
import { chartAxesAt } from '../astrology/geometry';
import { embeddedEphemeris } from '../astrology/ephemeris';
import { timestampToJulianDay } from '../shared/julian-day';
import { formatAstroHouseSystem } from '../prompt-format';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../../schemas/index';
import type { AstrolabeIndependentData, AstrolabeClassicalDignities } from '../astrolabe';
import { astroHouseDomains, classicalRulers, houseDomains, natalSignPlacement } from './compact-basics';
import { buildAstrolabePatternRelations } from './pattern-relations';

export { buildAstrolabePatternRelations };

type Input = z.infer<typeof astrolabeIndependentInput>;
export type Data = AstrolabeIndependentData;
export type ClassicalDignities = AstrolabeClassicalDignities;

export const MAIN_PLANET_SET = new Set<string>(WESTERN_PLANETS);
export { MAJOR_ASPECT_TYPES };
export const PERSONAL_PLANET_IDS = new Set(copy.personalPlanets);

export function classicalPlacements(data: Data) {
  const points = new Map<string, Data['points'][number]>();
  for (const point of data.points) {
    if (!points.has(point.id)) points.set(point.id, point);
  }
  return CLASSICAL_PLANETS.map((id) => ({ id, longitude: points.get(id)!.longitude }));
}

export function buildHouseRulerLines(
  houses: Data['houses'],
  byId: ReadonlyMap<string, Data['points'][number]>,
  domains: readonly string[] = houseDomains,
): string {
  const items = houses.map((h) => {
    const rule = classicalRulers[h.signIndex];
    const rulerPt = byId.get(rule.id);
    const classicalPlacement = rulerPt ? `${rule.name}飞第${rulerPt.house}宫（${rulerPt.sign}）` : rule.name;
    const modernPt = rule.modernId ? byId.get(rule.modernId) : undefined;
    const modernPlacement = modernPt ? `，现代共管${rule.modernName}飞第${modernPt.house}宫（${modernPt.sign}）` : '';
    return `第${h.house}宫（${domains[h.house - 1].split('/')[0]}·${h.sign}）：${classicalPlacement}${modernPlacement}`;
  });
  return [items.slice(0, 6).join('；'), items.slice(6, 12).join('；')].filter(Boolean).join('\n');
}

/** 筛选核心本命相位，并生成宽容许度主相位补充、四轴紧密相位与空相提示。 */
export function evaluateNatalAspectAdjudication(
  data: Data,
  names: Record<string, string>,
  ascRulerId: string | undefined,
  isFullFlow: boolean,
) {
  const prioritizedAspects = isFullFlow || data.aspects.length <= 14
    ? data.aspects
    : (() => {
        const aspectTier = (x: Data['aspects'][number]) => {
          const bothMain = MAIN_PLANET_SET.has(x.first) && MAIN_PLANET_SET.has(x.second);
          const isMajor = MAJOR_ASPECT_TYPES.has(x.type);
          const hasAscRuler = Boolean(ascRulerId && (x.first === ascRulerId || x.second === ascRulerId));
          if (bothMain && isMajor && (x.deviation <= 2.0 || (hasAscRuler && x.deviation <= 3.5))) return 7;
          if (bothMain && isMajor && x.deviation <= 3.5) return 6;
          if (bothMain && isMajor && x.deviation <= 5.0) return 5;
          if (bothMain && isMajor) return 4;
          if (isMajor) return 3;
          if (bothMain) return 2;
          return 1;
        };
        const sorted = [...data.aspects].sort((a, b) => {
          const pCount = (x: typeof a) => Number(PERSONAL_PLANET_IDS.has(x.first)) + Number(PERSONAL_PLANET_IDS.has(x.second));
          return aspectTier(b) - aspectTier(a) || pCount(b) - pCount(a) || a.deviation - b.deviation;
        });
        const majors = sorted.filter((a) => MAJOR_ASPECT_TYPES.has(a.type));
        const minors = sorted.filter((a) => !MAJOR_ASPECT_TYPES.has(a.type));
        const minorQuota = Math.min(2, Math.max(0, 14 - majors.length));
        return [...majors, ...minors.slice(0, minorQuota)].slice(0, 14);
      })();

  const mainPoints = data.points.filter((p) => MAIN_PLANET_SET.has(p.id));
  // 原盘 JSON 不带非枚举相位扩展。复盘按同一分层容许度还原，空相判定用截取前的全部命中。
  const angleHits = (data.angleAspects ?? evaluateNatalAngleAspects(mainPoints, data.angles))
    .filter(({ point }) => MAIN_PLANET_SET.has(point));
  const angleContacts = angleHits.slice(0, 4)
    .map((h) => `${h.pointName}${h.name}${h.angleName}(${formatOrb(h.deviation, 2)}°)`);

  const keyFeralCandidates = [...new Set(['sun', 'moon', ...(ascRulerId ? [ascRulerId] : []), ...WESTERN_PLANETS])];
  const wideMajorNotes: string[] = [];
  const feralNotes = keyFeralCandidates.flatMap((id) => {
    const pt = mainPoints.find((p) => p.id === id);
    const hasShownMajor = prioritizedAspects.some((a) =>
      MAJOR_ASPECT_TYPES.has(a.type) && MAIN_PLANET_SET.has(a.first) && MAIN_PLANET_SET.has(a.second) && (a.first === id || a.second === id));
    if (hasShownMajor) return [];
    let bestWide: { otherName: string; label: string; deviation: number } | undefined;
    if (pt) {
      for (const other of mainPoints) {
        if (other.id === id) continue;
        for (const { label, angle: targetAngle, orb } of majorAspectRules) {
          const luminaryBoost = (id === 'sun' || id === 'moon' || other.id === 'sun' || other.id === 'moon')
            && (targetAngle === 0 || targetAngle === 120 || targetAngle === 180) ? 2 : 0;
          const maxOrb = orb + luminaryBoost;
          const c = evaluateAspectContact(pt.longitude, other.longitude, targetAngle, maxOrb);
          if (c.deviation <= maxOrb && (!bestWide || c.deviation < bestWide.deviation)) {
            bestWide = { otherName: other.name, label, deviation: c.deviation };
          }
        }
      }
    }
    if (bestWide) {
      if (id === 'sun' || id === 'moon' || id === ascRulerId) {
        const role = id === ascRulerId ? '（第1宫主）' : '';
        wideMajorNotes.push(`${names[id] ?? id}${role}与${bestWide.otherName}${bestWide.label}（偏差${formatOrb(bestWide.deviation, 2)}°）`);
      }
      return [];
    }
    const hasAngleContact = angleHits.some(({ point }) => point === id);
    const role = id === ascRulerId ? '（第1宫主）' : '';
    return [hasAngleContact
      ? `${names[id] ?? id}${role}与其余九大星体间无容许度内托勒密主相位［空相（无紧主相位）；另见与四轴相位］`
      : `${names[id] ?? id}${role}与其余九大星体及四轴间无容许度内托勒密主相位［空相（无紧主相位）］`];
  });
  for (let i = 0; i < mainPoints.length; i++) {
    for (let j = i + 1; j < mainPoints.length; j++) {
      const a = mainPoints[i]!;
      const b = mainPoints[j]!;
      if (!['sun', 'moon', ascRulerId].includes(a.id) && !['sun', 'moon', ascRulerId].includes(b.id)) continue;
      if (data.aspects.some((x) => (x.first === a.id && x.second === b.id) || (x.first === b.id && x.second === a.id))) continue;
      const isLuminary = a.id === 'sun' || a.id === 'moon' || b.id === 'sun' || b.id === 'moon';
      for (const { type, label, angle: targetAngle } of majorAspectRules) {
        const maxOrb = type === 'sextile'
          ? (isLuminary ? 5.0 : 4.2)
          : type === 'square'
            ? (isLuminary ? 7.0 : 5.5)
            : (isLuminary ? 8.0 : 6.0);
        const c = evaluateAspectContact(a.longitude, b.longitude, targetAngle, maxOrb);
        if (c.deviation <= maxOrb) {
          const role = a.id === ascRulerId ? '（第1宫主）' : '';
          const entry = `${a.name}${role}与${b.name}${label}（偏差${formatOrb(c.deviation, 2)}°）`;
          if (!wideMajorNotes.some((w) => w.includes(`${a.name}`) && w.includes(`${b.name}${label}`))) {
            wideMajorNotes.push(entry);
          }
          break;
        }
      }
    }
  }
  const aspectNote = !isFullFlow && data.aspects.length > prioritizedAspects.length
    ? `（共${data.aspects.length}条，列核心${prioritizedAspects.length}条）`
    : '';
  const aspectItems = prioritizedAspects.map((a) => `${names[a.first]}与${names[a.second]}${a.name}（偏差${formatOrb(a.deviation, 2)}°${a.applying === null ? '' : a.applying ? '，入相' : '，出相'}）`);
  const aspectBody = aspectItems.length > 6
    ? `${aspectItems.map((item) => `- ${item}`).join('\n')}${aspectNote ? `\n${aspectNote}` : ''}`
    : `${aspectItems.join('；')}${aspectNote}`;
  const aspectText = [
    aspectBody,
    wideMajorNotes.length ? `主星宽容许度主相位补充：${wideMajorNotes.join('；')}` : '',
    angleContacts.length ? `四轴紧密相位：${angleContacts.join('；')}` : '',
    feralNotes.length ? `空相提示：${feralNotes.join('；')}` : '',
  ].filter(Boolean).join('\n');
  return { prioritizedAspects, aspectText };
}

const ASTRO_QUESTION_TOPIC_HOUSES: Partial<Record<QuestionTopic | NonNullable<NonNullable<Input['prompt']>['topic']>, readonly number[]>> = {
  ganqing: [1, 5, 7, 8, 11],
  relationship: [1, 5, 7, 8, 11],
  caifu: [1, 2, 5, 8, 10, 11],
  wealth: [1, 2, 5, 8, 10, 11],
  shiye: [1, 2, 6, 10, 11],
  career: [1, 2, 6, 10, 11],
  guaishen: [1, 4, 6, 8, 12],
  health: [1, 4, 6, 8, 12],
  academic: [1, 3, 5, 9, 10],
  study: [1, 3, 5, 9, 10],
  family: [1, 4, 5, 10],
  house: [1, 4, 5, 10],
  travel: [1, 3, 9, 12],
  lost: [1, 2, 4, 8, 11],
  litigation: [1, 6, 7, 8, 12],
  social: [1, 3, 7, 11],
  decision: [1, 5, 9, 10],
};

/** 计算本命焦点宫位、年度小限聚焦宫与主事宫位定位链。 */
export function resolveAstrolabeFocusHouses(
  data: Data,
  dignities: ClassicalDignities | undefined,
  byId: ReadonlyMap<string, Data['points'][number]>,
  question: string,
  options: Input['prompt'] | undefined,
  renderOptions: { referenceTime?: string; timingMode?: FortuneTimingMode } | undefined,
  isFullFlow: boolean,
) {
  const inferred = parseQuestionContext(question).inferredTopic;
  const topic = options?.topic && options.topic !== 'life' ? options.topic : inferred;
  const baseFocusHouses = ASTRO_QUESTION_TOPIC_HOUSES[topic] ?? [1, 2, 5, 7, 10];
  const timing = resolveAstroTimingWindow(data, question, renderOptions?.referenceTime, renderOptions?.timingMode);
  const refYmd = timing ? formatCivilDate(timing.refDate) : '';
  const profectionHouseIds: number[] = [];
  if (timing?.canSupplement && timing.scope.granularity !== 'natal' && allowsAstroSupplement(data, 'profection')) {
    const natalTs = parseIsoTimestamp(data.basis.utcDateTime);
    const ageAt = (ts: number) => calendarProfectionAge(natalTs, ts, data.input.birth).years;
    const ascSign = zodiacSignIndex(data.angles.find(({ id }) => id === 'asc')!.longitude);
    if (timing.intervals) {
      for (const { from, until } of timing.intervals) {
        const last = ageAt(until - 1);
        for (let age = ageAt(from); age <= last; age++) profectionHouseIds.push(profectionPlacement(ascSign, age).house);
      }
    } else {
      const age = ageAt(timing.refTs);
      profectionHouseIds.push(profectionPlacement(ascSign, age).house, profectionPlacement(ascSign, age + 1).house);
    }
  }
  const focusHouses = [...new Set([...baseFocusHouses, ...profectionHouseIds])].sort((a, b) => a - b);
  const remainingHouseRulersLine = !isFullFlow && data.houses.length > focusHouses.length
    ? `其余宫主：${data.houses.filter((h) => !focusHouses.includes(h.house)).map((h) => {
        const r = classicalRulers[h.signIndex];
        const pt = byId.get(r.id);
        return pt ? `${h.house}宫${h.sign}(主${r.name}→${pt.house})` : `${h.house}宫${h.sign}(主${r.name})`;
      }).join('｜')}`
    : '';
  const effectiveDomains = astroHouseDomains(isMinorAge(data.input.birth, timing?.refDate));
  const houseRulerText = isFullFlow
    ? buildHouseRulerLines(data.houses, byId, effectiveDomains)
    : summarizeCoreHouseRulers(data.houses, data.points, data.aspects, dignities?.planets, effectiveDomains, focusHouses);
  const PRIMARY_TOPIC_HOUSE: Partial<Record<QuestionTopic | NonNullable<NonNullable<Input['prompt']>['topic']>, number>> = {
    ganqing: 7, relationship: 7, caifu: 2, wealth: 2, shiye: 10, career: 10,
    guaishen: 6, health: 6, academic: 9, study: 9, family: 4, house: 4,
    travel: 9, lost: 2, litigation: 7, social: 11, decision: 10,
  };
  const primaryTopicHouse = PRIMARY_TOPIC_HOUSE[topic] ?? baseFocusHouses.find((h) => h !== 1) ?? 10;
  const focusHouse = data.houses.find((h) => h.house === primaryTopicHouse);
  const focusHouseChainLine = focusHouse && !isFullFlow
    ? (() => {
        const path: string[] = [];
        const seen = new Set<string>();
        let curId = classicalRulers[focusHouse.signIndex].id;
        while (curId && !seen.has(curId)) {
          seen.add(curId);
          const pt = byId.get(curId);
          if (!pt) break;
          path.push(`${pt.name}(${pt.house}宫${pt.sign})`);
          const nextId = classicalRulers[pt.signIndex].id;
          if (nextId === curId) break;
          curId = nextId;
        }
        return path.length ? `第${focusHouse.house}宫主（${focusHouse.sign}·${classicalRulers[focusHouse.signIndex].name}）定位链：${path.join('→')}。` : '';
      })()
    : '';
  const periods = timing?.scope.calendarPeriods;
  const ageWindows = timing?.intervals?.filter(w => w.age !== undefined) ?? [];
  const windowNote = [
    periods?.note,
    ageWindows.length && !allowsAstroSupplement(data, 'profection')
      ? '年龄窗：' + ageWindows.slice(0, 5).map(w => w.label).join('；') + (ageWindows.length > 5 ? '（仅列前五段）' : '') : '',
    ageWindows.length && timing?.requested.some(year => year > 2099)
      ? '年龄依当地历法推算。返照补排止于2099年，过境补排止于2100年，超出部分不据此推断。' : '',
    timing?.beforeBirth ? '参考时刻早于出生，不据此补排小限或行运。' : '',
    timing?.intervals?.length === 0 && periods?.ranges.length !== 0 ? '所问区间内无出生后的有效时刻，不补排推运。' : '',
    timing?.intervals ? '仅取出生后的有效区间。原盘参考时刻和整年返照仅供背景，不能代作所问区间的逐日推运。' : '',
  ].filter(Boolean).join(' ');
  return { refYmd, remainingHouseRulersLine, houseRulerText, focusHouseChainLine, windowNote, allowZrBackground: timing?.canSupplement ?? true };
}

/** 只报同一热带黄道能实际复算出的相邻整秒反例。极区可反向或退化，不外推恒速或宣称全局最近。 */
function ascChangeEvidence(data: Data, original: number) {
  const birth = parseIsoTimestamp(data.basis.utcDateTime);
  const { latitude, longitude } = data.basis.coordinates;
  if (!Number.isFinite(birth)) return '';
  const at = (seconds: number) => {
    const jd = timestampToJulianDay(birth + seconds * 1000);
    const { axes } = chartAxesAt(embeddedEphemeris, jd, latitude, longitude);
    return axes ? zodiacSignIndex(axes[0] / DEG) : undefined;
  };
  if (at(0) !== original) return '';
  const examples = [-1, 1].flatMap(direction => {
    let left = 0;
    for (let step = 1; left < 1800; step = Math.min(1800, step * 2)) {
      const sign = at(direction * step);
      if (sign === undefined) break;
      if (sign === original) { left = step; continue; }
      let right = step, changed = sign;
      while (right - left > 1) {
        const mid = Math.floor((right + left) / 2);
        const next = at(direction * mid);
        if (next === undefined) return [];
        if (next === original) left = mid;
        else { right = mid; changed = next; }
      }
      return [{ direction, seconds: right, changed }];
    }
    return [];
  });
  const example = examples.sort((a, b) => a.seconds - b.seconds)[0];
  return example ? `出生时刻${example.direction < 0 ? '提前' : '推迟'}${example.seconds}秒即为${WESTERN_SIGNS_ZH[example.changed]}。` : '';
}

/** 评估上升临界斜升换座、昼夜盘地平临界翻转、劫夺星座与混合宫制协调提示。 */
export function evaluateAstrolabeNatalBoundaries(
  data: Data,
  dignities: ClassicalDignities | undefined,
  byId: ReadonlyMap<string, Data['points'][number]>,
) {
  const ascAngle = data.angles.find((a) => a.id === 'asc');
  const sunForSect = data.points.find((p) => p.id === 'sun');
  const sectDist = ascAngle && sunForSect
    ? Math.min(
        shortestArcDegrees(sunForSect.longitude, ascAngle.longitude),
        shortestArcDegrees(sunForSect.longitude, (ascAngle.longitude + 180) % 360),
      )
    : Infinity;
  const ascEdgeWarning = ascAngle && (ascAngle.degreeInSign < 1 || ascAngle.degreeInSign > 29)
    ? `\n⚠️ 上升点处于星座临界（${ascAngle.sign}${formatZodiacDegree(ascAngle.degreeInSign, 2)}°）。${ascChangeEvidence(data, ascAngle.signIndex)}换座会改变上升主星与小限起宫。`
    : '';
  const sectImpacts = [
    '福点与昼夜星体阵营',
    ...(dignities ? ['三分主星'] : []),
    ...(data.flow?.firdaria ? ['法达顺次'] : []),
  ];
  const sectEdgeWarning = sectDist <= 3
    ? `\n⚠️ 太阳距地平轴（ASC/DSC）仅 ${sectDist.toFixed(2)}°，出生时刻或出生地微差即可能翻转昼夜盘定式，影响${sectImpacts.join('、')}。`
    : '';
  const intercepted: string[] = [], duplicated: string[] = [], interceptedDetails: string[] = [];
  if (data.houses.length === 12) WESTERN_SIGNS_ZH.forEach((sign, signIdx) => {
    const { cusps, holder } = natalSignPlacement(data.houses, sign, signIdx);
    if (cusps.length > 1) duplicated.push(sign);
    if (!holder) return;
    intercepted.push(sign);
    const rule = classicalRulers[signIdx];
    const rulerPt = byId.get(rule.id);
    const modernPt = rule.modernId ? byId.get(rule.modernId) : undefined;
    const rulerFly = rulerPt ? `${rule.name}飞第${rulerPt.house}宫·${rulerPt.sign}` : rule.name;
    const modernFly = modernPt ? `，现代共管${rule.modernName}飞第${modernPt.house}宫·${modernPt.sign}` : '';
    interceptedDetails.push(`劫夺${sign}［藏第${holder}宫内·守护${rulerFly}${modernFly}］`);
  });
  const interceptionNotice = intercepted.length
    ? `\n劫夺星座：${intercepted.join('、')}${duplicated.length ? `（复现宫首星座：${duplicated.join('、')}）` : ''}。` : '';
  const dualHouseCoord = data.basis.houseSystem !== 'whole_sign' && data.flow?.profection?.status === 'calculated'
    ? `\n宫位基准协调：本命落宫及宫主飞宫按${formatAstroHouseSystem(data.basis.houseSystem)}宫首为准，四轴取盘中实值；流年小限按整宫顺推年主宫次，双制各司其职而不混同。`
    : '';
  return { ascEdgeWarning, sectEdgeWarning, interceptedDetails, interceptionNotice, dualHouseCoord };
}
