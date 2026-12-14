import { shortestArcDegrees as separation, zodiacSignIndex } from '../astronomy/circle-math';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import {
  CLASSICAL_EXALTATION_BY_SIGN,
  CLASSICAL_PLANETS,
  TRADITIONAL_RULER_BY_SIGN,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import type { TermsMode } from '../astrology/dignities';
import { horaryRulersAt } from './radicality-dignity';
import {
  DEFAULT_HORARY_ORBS,
  evaluateReceptionBetween,
  queryPairAspect,
  type HoraryAspectRecord,
  type HoraryHouseSystem,
  type LightTransferRecord,
  type MoonAspectScanItem,
  type MutualReceptionResult,
  type PlanetHoraryStatus,
  type ReceptionDetail,
  type RulersByPlanet,
  type StrictureItem,
} from './ephemeris-events';

export type RenderableHoraryMoonItem = Omit<MoonAspectScanItem, 'julianDay'> & { julianDay?: number };
export interface RenderableHoraryData {
  solarProjection?: string[];
  input?: { horary?: { termsMode?: TermsMode; aspectOrbs?: Partial<typeof DEFAULT_HORARY_ORBS>; timeZoneId?: string; timezone?: number } };
  planetaryHour?: { kind: string; hour: number; ruler: string; dayRuler: string; start: number; end: number } | null;
  utcIso: string;
  location: { lat: number; lon: number };
  houseSystem: HoraryHouseSystem | null;
  houseSystemFallbackReason?: string;
  axisDegeneracyReason?: string;
  sect: 'day' | 'night';
  asc: { lon?: number; formattedDeg: string; viaCombusta: boolean; lord: ClassicalPlanet | null } | null;
  mc: { lon?: number; formattedDeg: string } | null;
  cusps?: number[];
  quesitedHouse?: number;
  querentLord: ClassicalPlanet | null;
  quesitedLord: ClassicalPlanet | null;
  quesitedHouseLabelZh: string;
  sameSignificatorFallbackToMoon: boolean;
  radicality: { reasonZh: string };
  strictures: StrictureItem[];
  planets: Record<ClassicalPlanet, PlanetHoraryStatus>;
  voidOfCourse: { isVoid: boolean };
  moonEvents?: Array<Partial<RenderableHoraryMoonItem> & { phase?: string; kind?: string; body?: ClassicalPlanet; sign?: string }>;
  moonFlow: {
    lastAspect: RenderableHoraryMoonItem | null;
    nextAspectBeforeSignExit: RenderableHoraryMoonItem | null;
  };
  significatorAspects: {
    querentToQuesited: HoraryAspectRecord | null;
    moonToQuesited: HoraryAspectRecord | null;
    moonToQuerent: HoraryAspectRecord | null;
  };
  lightTransfers: LightTransferRecord[];
  mutualReceptions: MutualReceptionResult[];
  receptions: ReceptionDetail[];
  significatorAntiscia?: Record<'antiscia' | 'contraAntiscia', Array<{ source: ClassicalPlanet; target: ClassicalPlanet; deviation: number }>>;
  limitations: string[];
}

// 核心三组优先用未舍入黄经算出的结果，空值也保留。其余星对使用同一套容许度。
export function horaryAspectLookup(data: RenderableHoraryData) {
  const orbs = { ...DEFAULT_HORARY_ORBS, ...data.input?.horary?.aspectOrbs };
  return (a: ClassicalPlanet, b: ClassicalPlanet) => {
    const pair = (x: ClassicalPlanet | null, y: ClassicalPlanet | null) =>
      (a === x && b === y) || (a === y && b === x);
    if (pair(data.querentLord, data.quesitedLord)) return data.significatorAspects.querentToQuesited;
    if (pair('moon', data.quesitedLord)) return data.significatorAspects.moonToQuesited;
    if (pair('moon', data.querentLord)) return data.significatorAspects.moonToQuerent;
    return queryPairAspect(a, b, data.planets, orbs);
  };
}

export function buildSignificatorReceptionLines(data: RenderableHoraryData, question = ''): string[] {
  if (!data.planets) return [];
  const roleGroups = new Map<ClassicalPlanet, string[]>();
  const addRole = (role: string, p: ClassicalPlanet | null) => {
    if (!p) return;
    const list = roleGroups.get(p) ?? [];
    if (!list.includes(role)) list.push(role);
    roleGroups.set(p, list);
  };
  addRole('1宫主', data.querentLord);
  addRole('事体主', data.quesitedLord);
  addRole('月亮', 'moon');
  const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
  const isSubsidiary = /子公司|派生|分支|附属/u.test(semanticQ);
  const isCompliance = /合规|资质|审批|复议|申诉|裁决|监管|牌照|执照|备案/u.test(semanticQ);
  if (data.cusps?.length === 12) {
    for (const h of [4, ...(isSubsidiary ? [5] : []), ...(isCompliance ? [] : [7]), 9, 10]) {
      const ruler = TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(data.cusps[h - 1]!)];
      addRole(`${h}宫主`, ruler);
    }
  }
  const aspectFor = horaryAspectLookup(data);
  const termsMode = data.input?.horary?.termsMode ?? 'egyptian';
  const daySect = data.sect === 'day';
  const rulersMap = Object.fromEntries(CLASSICAL_PLANETS.map((pl) =>
    [pl, horaryRulersAt(data.planets[pl].lon, daySect, termsMode)])) as RulersByPlanet;

  // 合并单向接纳权重大项（含三分/界），避免独立大段重复
  const mutualKeys = new Set(data.mutualReceptions.map((m) => [m.planetA, m.planetB].sort().join(':')));
  const extraRecByFrom = new Map<ClassicalPlanet, Map<ClassicalPlanet, ReceptionDetail>>();
  for (const r of data.receptions) {
    if (mutualKeys.has([r.from, r.to].sort().join(':'))) continue;
    const m = extraRecByFrom.get(r.from) ?? new Map<ClassicalPlanet, ReceptionDetail>();
    m.set(r.to, r);
    extraRecByFrom.set(r.from, m);
  }
  const pool = [...roleGroups.keys()];
  for (const a of pool) {
    const isCoreA = a === data.querentLord || a === data.quesitedLord || a === 'moon';
    const hosts = isCoreA ? CLASSICAL_PLANETS : pool;
    for (const b of hosts) {
      if (a === b || mutualKeys.has([a, b].sort().join(':')) || extraRecByFrom.get(a)?.has(b)) continue;
      const r = evaluateReceptionBetween(a, b, rulersMap);
      if (r && (r.isMajorReception || (isCoreA && r.dignitiesHeld.includes('term') && r.totalWeight >= 2))) {
        const m = extraRecByFrom.get(a) ?? new Map<ClassicalPlanet, ReceptionDetail>();
        m.set(b, r);
        extraRecByFrom.set(a, m);
      }
    }
  }

  const sigPlanets = [...roleGroups.keys()];
  const entries: string[] = [];
  for (const [p, rolesList] of roleGroups.entries()) {
    const st = data.planets[p];
    if (!st) continue;
    const opp = (st.signIndex + 6) % 12;
    const dom = TRADITIONAL_RULER_BY_SIGN[st.signIndex];
    const ex = CLASSICAL_EXALTATION_BY_SIGN[st.signIndex];
    const termRuler = rulersMap[p].term;
    const det = TRADITIONAL_RULER_BY_SIGN[opp];
    const fall = CLASSICAL_EXALTATION_BY_SIGN[opp];
    const others = sigPlanets.filter((x) => x !== p);
    const hasAsp = (o: ClassicalPlanet) => Boolean(aspectFor(p, o));
    const aspectHint = (o: ClassicalPlanet) => {
      const ost = data.planets[o];
      if (!ost || hasAsp(o)) return '';
      const sep = separation(st.lon, ost.lon);
      return Math.abs(sep - 150) <= 6 ? '[150°不照·无相位]' : '[无相位]';
    };
    const detSet = new Set([det]);
    const fallSet = new Set([fall]);
    const isCoreSig = p === data.querentLord || p === data.quesitedLord || p === 'moon';
    const allowTerm = (o: ClassicalPlanet) => o === termRuler && (isCoreSig || hasAsp(o));
    const recMap = extraRecByFrom.get(p);
    const extraHosts = CLASSICAL_PLANETS.filter((o) => o !== p && !sigPlanets.includes(o)
      && (o === dom || o === ex || allowTerm(o) || recMap?.has(o))
      && (isCoreSig || hasAsp(o)));
    const acceptHosts = [...new Set([...others.filter((o) => o === dom || o === ex || allowTerm(o) || recMap?.has(o)), ...extraHosts])];
    const pos = acceptHosts.map((o) => {
      const dLabel = o === dom ? (hasAsp(o) ? '入庙' : '庙') : o === ex ? (hasAsp(o) ? '曜升' : '旺') : o === termRuler ? '界'
        : recMap?.get(o)?.dignitiesHeld.includes('triplicity') ? '三分' : '面';
      return hasAsp(o)
        ? `受${PLANET_ZH[o]}${dLabel}接纳`
        : `单向落位于${PLANET_ZH[o]}${dLabel}位${aspectHint(o)}`;
    });
    const given = others.filter((o) => {
      const ost = data.planets[o];
      return Boolean(ost && (TRADITIONAL_RULER_BY_SIGN[ost.signIndex] === p || CLASSICAL_EXALTATION_BY_SIGN[ost.signIndex] === p));
    }).map((o) => {
      const ost = data.planets[o];
      const rulesDom = Boolean(ost && TRADITIONAL_RULER_BY_SIGN[ost.signIndex] === p);
      return detSet.has(o) || fallSet.has(o)
        ? `主宰${PLANET_ZH[o]}主权(古典主权受制·非示好)${aspectHint(o)}`
        : hasAsp(o)
          ? `正向接纳${PLANET_ZH[o]}`
          : rulesDom
            ? `主宰${PLANET_ZH[o]}所落星座${aspectHint(o)}`
            : `以曜升主接纳${PLANET_ZH[o]}所落星座${aspectHint(o)}`;
    });
    const neg = others.filter((o) => o === det || o === fall).map((o) => {
      const ost = data.planets[o];
      const isDualHost = Boolean(ost && (TRADITIONAL_RULER_BY_SIGN[ost.signIndex] === p || CLASSICAL_EXALTATION_BY_SIGN[ost.signIndex] === p));
      return `${isDualHost ? '态位偏排斥' : `对${PLANET_ZH[o]}呈排斥/不利态位`}（处于${PLANET_ZH[o]}${o === det ? '失势' : '落陷'}之地）${aspectHint(o)}`;
    });
    const selfNeg = [
      p === det ? '自身失势' : p === fall ? '自身落陷' : '',
      st.viaCombusta ? '落燃烧之路' : '',
    ].filter(Boolean).join('·');
    const acceptParts = [...pos, ...given].sort((a, b) => Number(a.includes('无相位')) - Number(b.includes('无相位')));
    const postureParts = [...neg, ...(selfNeg ? [selfNeg] : [])].sort((a, b) => Number(a.includes('无相位')) - Number(b.includes('无相位')));
    const sections: string[] = [];
    if (acceptParts.length) sections.push(`古典主权/接纳：${acceptParts.join('、')}`);
    if (postureParts.length) sections.push(`现代态位好恶(Frawley)：${postureParts.join('、')}`);
    if (!sections.length && others.length) sections.push('与其余主征象星无庙旺接纳亦无失陷冷淡');
    const mergedRole = rolesList.length === 1 && rolesList[0] === st.nameZh ? st.nameZh : `${rolesList.join('/')}${st.nameZh}`;
    entries.push(`- 主征象接纳与排斥：${mergedRole}(${st.signZh})：${sections.join('；')}`);
  }
  if (entries.length) {
    entries.push('  （注：凡标[无相位]者仅指尊贵落位或态度，不作托勒密成事相位）');
  }
  return entries;
}
