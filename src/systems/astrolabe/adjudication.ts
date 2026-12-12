import copy from './astrolabe-interpretation.json';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { isMinorAge } from '../minor-guard';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { inferFortuneScope } from '../../router-model/fortune-scope';
import { calendarProfectionAge, profectionCivilClock } from '../astrology/advanced';
import { shortestArcDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { evaluateAspectContact } from '../astrology/aspects';
import { WESTERN_PLANETS, WESTERN_SIGNS_ZH } from '../astrology/constants';
import { natalAspectRules, tieredAngleAspectOrb } from '../astrology/natal-aspects';
import { CLASSICAL_PLANETS, summarizeCoreHouseRulers } from '../astrology/dignities';
import { parseQuestionContext, type QuestionTopic } from '../question-context';
import { ascendantLongitude } from '../qizheng/positions';
import { formatAstroHouseSystem } from '../prompt-format';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../../schemas/index';
import type { AstrolabeIndependentData, AstrolabeClassicalDignities } from '../astrolabe';
import { classicalRulers, houseDomains } from './compact-fortune';
import { buildAstrolabePatternRelations } from './pattern-relations';

export { buildAstrolabePatternRelations };

type Input = z.infer<typeof astrolabeIndependentInput>;
export type Data = AstrolabeIndependentData;
export type ClassicalDignities = AstrolabeClassicalDignities;

export const MAIN_PLANET_SET = new Set<string>(WESTERN_PLANETS);
export const MAJOR_ASPECT_TYPES = new Set(['conjunction', 'opposition', 'square', 'trine', 'sextile']);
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

  const majorAngleRules = natalAspectRules.filter(([type]) => MAJOR_ASPECT_TYPES.has(type));
  const mainPoints = data.points.filter((p) => MAIN_PLANET_SET.has(p.id));
  const targetAnglesForFeral = data.angles.filter((a) => a.id === 'asc' || a.id === 'mc');
  const angleOrbForRule = tieredAngleAspectOrb;
  const angleContacts = (() => {
    const hits: Array<{ text: string; deviation: number }> = [];
    for (const pt of data.points) {
      if (!MAIN_PLANET_SET.has(pt.id)) continue;
      for (const ang of targetAnglesForFeral) {
        let best: { label: string; deviation: number } | undefined;
        for (const [, label, targetAngle] of majorAngleRules) {
          const maxOrb = angleOrbForRule(pt.id, targetAngle);
          const c = evaluateAspectContact(pt.longitude, ang.longitude, targetAngle, maxOrb);
          if (c.deviation <= maxOrb && (!best || c.deviation < best.deviation)) {
            best = { label, deviation: c.deviation };
          }
        }
        if (best) hits.push({ text: `${pt.name}${best.label}${ang.name}(${best.deviation.toFixed(2)}°)`, deviation: best.deviation });
      }
    }
    return hits.sort((a, b) => a.deviation - b.deviation).slice(0, 4).map((h) => h.text);
  })();

  const keyFeralCandidates = [...new Set(['sun', 'moon', ...(ascRulerId ? [ascRulerId] : []), ...WESTERN_PLANETS])];
  const wideMajorNotes: string[] = [];
  const feralNotes = keyFeralCandidates.flatMap((id) => {
    const pt = mainPoints.find((p) => p.id === id);
    const hasShownMajor = prioritizedAspects.some((a) =>
      MAJOR_ASPECT_TYPES.has(a.type) && MAIN_PLANET_SET.has(a.first) && MAIN_PLANET_SET.has(a.second) && (a.first === id || a.second === id));
    const hasMajor = data.aspects.some((a) =>
      MAJOR_ASPECT_TYPES.has(a.type) && MAIN_PLANET_SET.has(a.first) && MAIN_PLANET_SET.has(a.second) && (a.first === id || a.second === id));
    if (hasMajor && hasShownMajor) return [];
    let bestWide: { otherName: string; label: string; deviation: number } | undefined;
    if (pt) {
      for (const other of mainPoints) {
        if (other.id === id) continue;
        for (const [, label, targetAngle, orb] of majorAngleRules) {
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
      if (!hasShownMajor && (id === 'sun' || id === 'moon' || id === ascRulerId)) {
        const role = id === ascRulerId ? '（第1宫主）' : '';
        wideMajorNotes.push(`${names[id] ?? id}${role}与${bestWide.otherName}${bestWide.label}（偏差${bestWide.deviation.toFixed(2)}°）`);
      }
      return [];
    }
    const hasAngleContact = pt ? targetAnglesForFeral.some((ang) => majorAngleRules.some(([, , targetAngle]) => {
      const angOrb = angleOrbForRule(id, targetAngle);
      return evaluateAspectContact(pt.longitude, ang.longitude, targetAngle, angOrb).deviation <= angOrb;
    })) : false;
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
      for (const [type, label, targetAngle] of majorAngleRules) {
        const maxOrb = type === 'sextile'
          ? (isLuminary ? 5.0 : 4.2)
          : type === 'square'
            ? (isLuminary ? 7.0 : 5.5)
            : (isLuminary ? 8.0 : 6.0);
        const c = evaluateAspectContact(a.longitude, b.longitude, targetAngle, maxOrb);
        if (c.deviation <= maxOrb) {
          const role = a.id === ascRulerId ? '（第1宫主）' : '';
          const entry = `${a.name}${role}与${b.name}${label}（偏差${c.deviation.toFixed(2)}°）`;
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
  const aspectItems = prioritizedAspects.map((a) => `${names[a.first]}与${names[a.second]}${a.name}（偏差${a.deviation.toFixed(2)}°${a.applying === null ? '' : a.applying ? '，入相' : '，出相'}）`);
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
  const baseFocusHouses = options?.topic && options.topic !== 'life'
    ? (ASTRO_QUESTION_TOPIC_HOUSES[options.topic] ?? [1, 2, 5, 7, 10])
    : (ASTRO_QUESTION_TOPIC_HOUSES[parseQuestionContext(question).inferredTopic] ?? [1, 2, 5, 7, 10]);
  const parsedRefForHouses = parseIsoTimestamp(renderOptions?.referenceTime ?? data.flow?.reference.utcDateTime ?? '');
  const refYmd = Number.isFinite(parsedRefForHouses)
    ? new Date(profectionCivilClock(data.input.birth).toWall(parsedRefForHouses)).toISOString().slice(0, 10)
    : '';
  const profectionHouseIds = Number.isFinite(parsedRefForHouses)
    ? (() => {
        const natalTs = parseIsoTimestamp(data.basis.utcDateTime);
        const ageNow = Math.max(0, calendarProfectionAge(natalTs, parsedRefForHouses, data.input.birth).years);
        const refYear = new Date(profectionCivilClock(data.input.birth).toWall(parsedRefForHouses)).getUTCFullYear();
        const scope = inferFortuneScope(question, refYear, parsedRefForHouses, data.input.birth.year, renderOptions?.timingMode);
        if (scope.granularity === 'natal') return [];
        return [(ageNow % 12) + 1, ((ageNow + 1) % 12) + 1];
      })()
    : [];
  const focusHouses = [...new Set([...baseFocusHouses, ...profectionHouseIds])].sort((a, b) => a - b);
  const remainingHouseRulersLine = !isFullFlow && data.houses.length > focusHouses.length
    ? `其余宫主：${data.houses.filter((h) => !focusHouses.includes(h.house)).map((h) => {
        const r = classicalRulers[h.signIndex];
        const pt = byId.get(r.id);
        return pt ? `${h.house}宫${h.sign}(主${r.name}→${pt.house})` : `${h.house}宫${h.sign}(主${r.name})`;
      }).join('｜')}`
    : '';
  const refYmdForMinor = Number.isFinite(parsedRefForHouses)
    ? (() => {
        const d = new Date(profectionCivilClock(data.input.birth).toWall(parsedRefForHouses));
        return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
      })()
    : undefined;
  const isMinor = isMinorAge(data.input.birth, refYmdForMinor);
  const effectiveDomains = isMinor
    ? houseDomains.map((d, i) => (i === 4 ? '创造·兴趣' : i === 6 ? '合作·人际' : d))
    : houseDomains;
  const houseRulerText = isFullFlow
    ? buildHouseRulerLines(data.houses, byId, effectiveDomains)
    : summarizeCoreHouseRulers(data.houses, data.points, data.aspects, dignities?.planets, effectiveDomains, focusHouses);
  const primaryTopicHouse = options?.topic === 'career' || parseQuestionContext(question).inferredTopic === 'shiye'
    ? 10
    : options?.topic === 'relationship' || parseQuestionContext(question).inferredTopic === 'ganqing'
      ? 7
      : options?.topic === 'wealth' || parseQuestionContext(question).inferredTopic === 'caifu'
        ? 2
        : 10;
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
  return { refYmd, remainingHouseRulersLine, houseRulerText, focusHouseChainLine };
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
  const birthTsForAsc = parseIsoTimestamp(data.basis.utcDateTime);
  const ascDegPerMin = ascAngle && Number.isFinite(birthTsForAsc)
    ? (() => {
        const a0 = ascendantLongitude(birthTsForAsc, data.basis.coordinates.latitude, data.basis.coordinates.longitude);
        const a10 = ascendantLongitude(birthTsForAsc + 600_000, data.basis.coordinates.latitude, data.basis.coordinates.longitude);
        const rate = shortestArcDegrees(a0, a10) / 10;
        return rate > 0.05 ? rate : 0.25;
      })()
    : 0.25;
  const ascEdgeDeg = ascAngle ? Math.min(ascAngle.degreeInSign, 30 - ascAngle.degreeInSign) : 99;
  const ascEdgeMins = Math.max(1, Math.round(ascEdgeDeg / ascDegPerMin));
  const ascEdgeDir = ascAngle
    ? (ascAngle.degreeInSign < 1
        ? `退入上一座${WESTERN_SIGNS_ZH[(zodiacSignIndex(ascAngle.longitude) + 11) % 12]}`
        : `进入下一座${WESTERN_SIGNS_ZH[(zodiacSignIndex(ascAngle.longitude) + 1) % 12]}`)
    : '换座';
  const ascEdgeWarning = ascAngle && (ascAngle.degreeInSign < 1 || ascAngle.degreeInSign > 29)
    ? `\n⚠️ 上升点处于星座临界（${ascAngle.sign}${ascAngle.degreeInSign.toFixed(2)}°），出生时刻若偏差约${ascEdgeMins}分钟即可能换座（按当地斜升速率将${ascEdgeDir}）并改变上升主星与小限起宫。`
    : '';
  const sectImpacts = [
    '福点与昼夜星体阵营',
    ...(dignities ? ['三分主星'] : []),
    ...(data.flow?.firdaria ? ['法达顺次'] : []),
  ];
  const sectEdgeWarning = sectDist <= 3
    ? `\n⚠️ 太阳距地平轴（ASC/DSC）仅 ${sectDist.toFixed(2)}°，出生时刻或出生地微差即可能翻转昼夜盘定式，影响${sectImpacts.join('、')}。`
    : '';
  const interceptedDetails = (() => {
    if (data.houses.length !== 12) return [] as string[];
    const cuspCounts = new Map<string, number>();
    for (const h of data.houses) cuspCounts.set(h.sign, (cuspCounts.get(h.sign) ?? 0) + 1);
    const cuspsSorted = [...data.houses].sort((a, b) => a.house - b.house);
    const houseAtLon = (lon: number) => {
      for (let i = 0; i < 12; i++) {
        const cur = cuspsSorted[i]!.longitude;
        const next = cuspsSorted[(i + 1) % 12]!.longitude;
        const span = ((next - cur + 360) % 360) || 360;
        if ((lon - cur + 360) % 360 < span) return cuspsSorted[i]!.house;
      }
      return undefined;
    };
    return WESTERN_SIGNS_ZH.flatMap((sign, signIdx) => {
      if (cuspCounts.has(sign)) return [];
      const holder = houseAtLon(signIdx * 30 + 15);
      const rule = classicalRulers[signIdx];
      const rulerPt = byId.get(rule.id);
      const modernPt = rule.modernId ? byId.get(rule.modernId) : undefined;
      const rulerFly = rulerPt ? `${rule.name}飞第${rulerPt.house}宫·${rulerPt.sign}` : rule.name;
      const modernFly = modernPt ? `，现代共管${rule.modernName}飞第${modernPt.house}宫·${modernPt.sign}` : '';
      return [`劫夺${sign}［藏第${holder ?? '?'}宫内·守护${rulerFly}${modernFly}］`];
    });
  })();
  const interceptionNotice = (() => {
    if (data.houses.length !== 12) return '';
    const cuspCounts = new Map<string, number>();
    for (const h of data.houses) cuspCounts.set(h.sign, (cuspCounts.get(h.sign) ?? 0) + 1);
    const intercepted = WESTERN_SIGNS_ZH.filter((s) => !cuspCounts.has(s));
    if (!intercepted.length) return '';
    const duplicated = WESTERN_SIGNS_ZH.filter((s) => (cuspCounts.get(s) ?? 0) >= 2);
    return `\n劫夺星座：${intercepted.join('、')}${duplicated.length ? `（复现宫首星座：${duplicated.join('、')}）` : ''}。`;
  })();
  const dualHouseCoord = data.basis.houseSystem !== 'whole_sign' && data.flow?.profection?.status === 'calculated'
    ? `\n宫位基准协调：本命各宫落宫、四轴及宫主飞宫按${formatAstroHouseSystem(data.basis.houseSystem)}宫首为准；流年小限按整宫顺推年主宫次，双制各司其职而不混同。`
    : '';
  return { ascEdgeWarning, sectEdgeWarning, interceptedDetails, interceptionNotice, dualHouseCoord };
}
