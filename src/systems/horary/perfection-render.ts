import { formatOrb } from '../astronomy/circle-math';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { zodiacSignIndex } from '../astronomy/circle-math';
import { addCivilDays, getUtcDateParts, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import {
  CLASSICAL_PLANETS,
  TRADITIONAL_RULER_BY_SIGN,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import { horaryPerfectionState } from './perfection-state';
import { blocksTransfer } from './moon-events';
import { horaryRoles } from './significator-roles';
import { formatHoraryTime } from './time-format';
import {
  ASPECT_NAME_ZH,
  type PlanetHoraryStatus,
} from './ephemeris-events';
import { horaryAspectLookup, type RenderableHoraryData } from './reception-render';

type SignModality = 'cardinal' | 'fixed' | 'mutable';
type HouseAngularity = NonNullable<PlanetHoraryStatus['angularity']>;

const MODALITY_ZH: Record<SignModality, string> = { cardinal: '本位', fixed: '固定', mutable: '变动' };
const ANGULARITY_SHORT_ZH: Record<HouseAngularity, string> = { angular: '角宫', succedent: '续宫', cadent: '果宫' };

/** William Lilly 经典 3×3 宫位×星座模式象征应期基准表（单位：度→日/周/月/年）。 */
const LILLY_SYMBOLIC_TIMING: Record<HouseAngularity, Record<SignModality, { unitZh: string; daysPerDeg: number }>> = {
  angular: {
    cardinal: { unitZh: '天', daysPerDeg: 1 },
    mutable: { unitZh: '周', daysPerDeg: 7 },
    fixed: { unitZh: '月', daysPerDeg: 30 },
  },
  succedent: {
    cardinal: { unitZh: '周', daysPerDeg: 7 },
    mutable: { unitZh: '月', daysPerDeg: 30 },
    fixed: { unitZh: '月', daysPerDeg: 30 },
  },
  cadent: {
    cardinal: { unitZh: '月', daysPerDeg: 30 },
    mutable: { unitZh: '月', daysPerDeg: 30 },
    fixed: { unitZh: '年', daysPerDeg: 365 },
  },
};

function signModality(signIndex: number): SignModality {
  const m = ((signIndex % 3) + 3) % 3;
  return m === 0 ? 'cardinal' : m === 1 ? 'fixed' : 'mutable';
}

function fmtCivilYmd(parts: { year: number; month: number; day: number }): string {
  return `${parts.year}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

/** 按 Lilly 3×3 表将入相容许度折算为候选象征应期（非物理成相，供流派参考）。 */
export function estimateHorarySymbolicTiming(
  orbDeg: number,
  utcIso: string,
  candidates: readonly (PlanetHoraryStatus | undefined)[],
): Array<{ planetZh: string; basisZh: string; amount: string; unitZh: string; approxDate: string | null }> {
  const orb = Math.abs(orbDeg);
  const castMs = parseIsoTimestamp(utcIso);
  const baseDate = Number.isFinite(castMs) ? getUtcDateParts(new Date(castMs)) : null;
  const amount = orb < 10 ? orb.toFixed(1) : String(Math.round(orb));
  const seen = new Set<string>();
  const out: Array<{ planetZh: string; basisZh: string; amount: string; unitZh: string; approxDate: string | null }> = [];
  for (const st of candidates) {
    if (!st || seen.has(st.planet)) continue;
    seen.add(st.planet);
    const mod = signModality(st.signIndex);
    const rule = st.angularity ? LILLY_SYMBOLIC_TIMING[st.angularity][mod] : LILLY_SYMBOLIC_TIMING.succedent[mod];
    const basisZh = st.angularity ? `${ANGULARITY_SHORT_ZH[st.angularity]}+${MODALITY_ZH[mod]}` : `宫退化+${MODALITY_ZH[mod]}`;
    const offsetDays = Math.round(orb * rule.daysPerDeg);
    const approxDate = baseDate ? fmtCivilYmd(addCivilDays(baseDate, offsetDays)) : null;
    out.push({ planetZh: st.nameZh, basisZh, amount, unitZh: rule.unitZh, approxDate });
  }
  return out;
}

export function adjudicateHoraryPerfectionPath(data: RenderableHoraryData, question = ''): string {
  if (data.houseSystem === null) return '宫头退化，无法确定主客征象星，不作成事判断。';
  const { gap } = horaryRoles(data.querentLord, data.quesitedLord);
  if (gap) return `${gap}，不据此断成败或应期。`;
  const { directPerfect, blocked, unresolved, relays, completed, relevantMutuals, quesitedHasPositive, lillyRejection }
    = horaryPerfectionState(data);
  const hasMutual = relevantMutuals.length > 0;
  const ql = directPerfect?.asp && data.planets ? data.planets[directPerfect.asp.from] : undefined;
  const qs = data.quesitedLord && data.planets ? data.planets[data.quesitedLord] : undefined;
  const isDebilitated = (st: PlanetHoraryStatus | undefined) =>
    Boolean(st && (st.retrograde || st.dignityBreakdown.total < 0 || st.solarCondition === 'combust'));
  const parts: string[] = [];
  if (directPerfect?.asp) {
    if (directPerfect.asp.phase === 'exact') {
      parts.push(`${directPerfect.key}起盘时已精确成相${lillyRejection ? '，双方失势且无正向接纳，难以承接' : ''}`);
    } else if (lillyRejection) {
      parts.push(`${directPerfect.key}虽呈${ASPECT_NAME_ZH[directPerfect.asp.aspect] ?? directPerfect.asp.aspect}入相（容许度${formatOrb(directPerfect.asp.orb)}°），但主征象星失势落陷/居弱宫且全无正向接纳互容——依 Lilly 断法属「无力承接、阻滞难成或退回整改」`);
    } else if (directPerfect.asp.aspect === 'opposition' && (isDebilitated(ql) || isDebilitated(qs))) {
      parts.push(`${directPerfect.key}有对冲入相路径（容许度${formatOrb(directPerfect.asp.orb)}°，主阻力偏大、拉扯折耗或成而后悔）`);
    } else {
      parts.push(`${directPerfect.key}有入相成事路径（${ASPECT_NAME_ZH[directPerfect.asp.aspect] ?? directPerfect.asp.aspect}，容许度${formatOrb(directPerfect.asp.orb)}°）`);
    }
    if (!lillyRejection && directPerfect.asp.phase !== 'exact') {
      const sym = estimateHorarySymbolicTiming(directPerfect.asp.orb, data.utcIso, [ql, qs]);
      if (sym.length) {
        const text = sym.map((s) => `${s.planetZh}[${s.basisZh}]≈${s.amount}${s.unitZh}${s.approxDate ? `(${s.approxDate})` : ''}`).join('／');
        parts.push(`象征应期参考：入相容许度${formatOrb(directPerfect.asp.orb)}°（非物理成相，流派口径参考）：${text}`);
      }
    }
  } else if (relays.length) {
    parts.push(`主征象无直成入相，由光线传递/收集间接牵线（${relays.length}条）`);
  } else if (blocked?.asp) {
    const perf = blocked.asp.perfection!;
    const blockNote = perf.status === 'prohibited'
      ? `被${PLANET_ZH[perf.blocker]}阻挠（成相前先与${PLANET_ZH[perf.intervened]}形成${ASPECT_NAME_ZH[perf.aspect] ?? perf.aspect}）`
      : perf.status === 'frustrated'
        ? `被${PLANET_ZH[perf.blocker]}另行成相挫败（${PLANET_ZH[perf.intervened]}先与第三方形成${ASPECT_NAME_ZH[perf.aspect] ?? perf.aspect}）`
        : perf.status === 'refranation'
          ? `相对速度反转（${PLANET_ZH[perf.blocker]}变速主导），未成相即转为出相`
          : `因${'blocker' in perf ? PLANET_ZH[perf.blocker] : '征象星'}成相前先行换座出界`;
    parts.push(`${blocked.key}虽呈入相但遇阻断（${blockNote}）`);
  } else if (unresolved) {
    parts.push(`${unresolved.key}入相，未检出成相或阻断时刻，成事待核`);
  } else {
    parts.push('主征象星间未见容许度内托勒密入相');
  }
  if (completed) parts.push(`已完成传光${completed}条，仅作前情`);
  if (qs && qs.retrograde && qs.solarCondition === 'combust' && !quesitedHasPositive) {
    parts.push('但事体主逆行且焦伤、无正向接纳（防退缩反悔或隐瞒实情）');
  } else if (qs?.retrograde || (data.planets?.saturn?.retrograde && (data.querentLord === 'saturn' || data.quesitedLord === 'saturn' || data.planets.saturn.house === 1 || data.planets.saturn.house === 7 || data.planets.saturn.house === 10))) {
    parts.push('关键征象/土星逆行℞（主回撤、复议拉锯或退回重审，防拖延反复）');
  }
  if (hasMutual) parts.push(`含${relevantMutuals.length}组互容缓和`);
  if (data.voidOfCourse.isVoid) parts.push('月亮空亡（进展易搁置或变化有限）');
  if (data.planets) {
    const aspectFor = horaryAspectLookup(data);
    const roleMap = new Map<ClassicalPlanet, string[]>();
    const addRoleLabel = (role: string, pl: ClassicalPlanet | null) => {
      if (!pl) return;
      const list = roleMap.get(pl) ?? [];
      if (!list.includes(role)) list.push(role);
      roleMap.set(pl, list);
    };
    addRoleLabel('1宫主', data.querentLord);
    addRoleLabel('事体主', data.quesitedLord);
    const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
    const isSub = /子公司|派生|分支|附属/u.test(semanticQ);
    const isComp = /合规|资质|审批|复议|申诉|裁决|监管|牌照|执照|备案/u.test(semanticQ);
    if (data.cusps?.length === 12) {
      for (const h of [4, ...(isSub ? [5] : []), ...(isComp ? [] : [7]), 9, 10]) {
        addRoleLabel(`${h}宫主`, TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(data.cusps[h - 1]!)]);
      }
    }
    const unaspected = [...roleMap.entries()]
      .filter(([pl]) => !CLASSICAL_PLANETS.some((o) => o !== pl && aspectFor(pl, o)))
      .map(([pl, rList]) => `${rList.join('/')}${PLANET_ZH[pl]}`);
    if (unaspected.length) {
      parts.push(`${unaspected.join('、')}全盘无托勒密主相位${relays.length ? '（起盘容许度内，后续转接另看）' : '（孤悬无援）'}`);
    }
  }
  return `${parts.join('；')}。`;
}

export function buildMoonBridgeNote(data: RenderableHoraryData, question: string): string {
  const last = data.moonFlow.lastAspect;
  const next = data.moonFlow.nextAspectBeforeSignExit;
  if (!last || last.phase === 'exact' || !next || last.other === next.other) return '';
  const alreadyListed = data.lightTransfers.some((t) =>
    t.carrier === 'moon' && ((t.planetA === last.other && t.planetB === next.other) || (t.planetB === last.other && t.planetA === next.other)));
  if (alreadyListed) return '';
  const lastJd = last.julianDay;
  const nextJd = next.julianDay;
  const blockers = typeof lastJd === 'number' && typeof nextJd === 'number' && data.moonEvents?.length
    ? data.moonEvents.filter((e) => typeof e.julianDay === 'number' && e.julianDay >= lastJd && e.julianDay <= nextJd
        && blocksTransfer(e, 'moon', last.other, next.other))
    : [];
  const blockDesc = blockers.length
    ? `（⚠️中间先遇${blockers.map((b) => b.kind === 'exact_aspect' ? `${ASPECT_NAME_ZH[b.aspect!] ?? b.aspect}${PLANET_ZH[b.other!]}` : b.kind === 'ingress' ? `${b.body ? PLANET_ZH[b.body] : '星'}换座` : `${b.body ? PLANET_ZH[b.body] : '星'}停逆`).join('、')}，谨防桥接中阻）`
    : '（仅据先后成相记录，未确认传光成立）';
  const subSig = /子公司|派生|分支|附属/u.test(stripNegatedClauses(stripQuestionBackground(question))) && data.cusps?.length === 12
    ? TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(data.cusps[4]!)]
    : null;
  const sigTargets = new Set<ClassicalPlanet>([data.querentLord, data.quesitedLord, subSig].filter((x): x is ClassicalPlanet => Boolean(x)));
  const isCoreBridge = sigTargets.has(last.other) && sigTargets.has(next.other) && last.other !== next.other;
  const bridgeHead = isCoreBridge ? '月亮与主征象先后成相' : '月亮过境转承（非主征象传光，防他宫介入干扰）';
  const hardAspectHint = isCoreBridge && (last.aspect === 'square' || last.aspect === 'opposition' || next.aspect === 'square' || next.aspect === 'opposition')
    ? '（硬相位传导·阻力与磨合偏重）'
    : '';
  return `- ${bridgeHead}${hardAspectHint}：月亮由${ASPECT_NAME_ZH[last.aspect] ?? last.aspect}${PLANET_ZH[last.other]}出离，继而入相${ASPECT_NAME_ZH[next.aspect] ?? next.aspect}${PLANET_ZH[next.other]}${blockDesc}`;
}

export function buildUpcomingMoonSeqLine(data: RenderableHoraryData): string {
  // 月亮空亡或无出座前下一入相时，禁止放行过去已出离相位
  if (data.voidOfCourse.isVoid || typeof data.moonFlow.nextAspectBeforeSignExit?.julianDay !== 'number') {
    return '';
  }
  const events = data.moonEvents ?? [];
  if (!events.length) return '';
  const castJd = timestampToJulianDay(Date.parse(data.utcIso));
  const refJd = data.moonFlow.nextAspectBeforeSignExit.julianDay;
  const lowerBoundJd = Number.isFinite(castJd) ? Math.max(castJd, refJd) : refJd;
  const futureExact = events
    .filter((e): e is typeof e & { julianDay: number } =>
      e.kind === 'exact_aspect'
      && Boolean(e.other && e.aspect)
      && typeof e.julianDay === 'number'
      && e.julianDay > lowerBoundJd)
    .map((e) => `${ASPECT_NAME_ZH[e.aspect!] ?? e.aspect}${PLANET_ZH[e.other!]}(${formatHoraryTime(data, e.julianDay)})`);
  return futureExact.length ? `- 出座前月亮后续精确成相序：${futureExact.join(' → ')}［物理成相时刻，非现实事件日期］` : '';
}
