import { jdToUtcIso, timestampToJulianDay } from '../astronomy/ephemeris';
import { zodiacSignIndex } from '../astronomy/circle-math';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import {
  CLASSICAL_PLANETS,
  TRADITIONAL_RULER_BY_SIGN,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import { formatPromptInstant } from '../shared/fixed-offset-time';
import {
  ASPECT_NAME_ZH,
  DEFAULT_HORARY_ORBS,
  queryPairAspect,
  type PlanetHoraryStatus,
  type PlanetPositions,
} from './ephemeris-events';
import type { RenderableHoraryData } from './reception-render';

export function adjudicateHoraryPerfectionPath(data: RenderableHoraryData, question = ''): string {
  const sigPairs = [
    { key: '1宫主↔事体主', asp: data.significatorAspects.querentToQuesited },
    { key: '月亮↔事体主', asp: data.significatorAspects.moonToQuesited },
    { key: '月亮↔1宫主', asp: data.significatorAspects.moonToQuerent },
  ];
  const applying = sigPairs.filter((x) => x.asp?.phase === 'applying' || x.asp?.phase === 'exact');
  const directPerfect = applying.find((x) => !x.asp?.perfection || x.asp.perfection.status === 'perfects');
  const blocked = applying.find((x) => x.asp?.perfection && ['prohibited', 'frustrated', 'refranation', 'sign_exit_before_perfection'].includes(x.asp.perfection.status));
  const hasTransfer = data.lightTransfers.length > 0;
  const fallbackPairs = data.significatorAspects.querentToQuesited
    ? [data.significatorAspects.querentToQuesited.from, data.significatorAspects.querentToQuesited.to]
    : [];
  const coreSigs = new Set<ClassicalPlanet>(
    [
      ...(data.querentLord || data.quesitedLord ? [data.querentLord, data.quesitedLord] : fallbackPairs),
      'moon' as const,
      ...data.lightTransfers.map((t) => t.carrier),
    ].filter((x): x is ClassicalPlanet => Boolean(x)),
  );
  const relevantMutuals = data.mutualReceptions.filter((m) => coreSigs.has(m.planetA) && coreSigs.has(m.planetB));
  const hasMutual = relevantMutuals.length > 0;
  const ql = data.querentLord && data.planets ? data.planets[data.querentLord] : undefined;
  const qs = data.quesitedLord && data.planets ? data.planets[data.quesitedLord] : undefined;
  const isDebilitated = (st: PlanetHoraryStatus | undefined) =>
    Boolean(st && (st.retrograde || st.dignityBreakdown.total < 0 || st.solarCondition === 'combust'));
  const isSevereDebilitation = (st: PlanetHoraryStatus | undefined) => Boolean(
    st && (st.dignityBreakdown.fall < 0 || st.dignityBreakdown.detriment < 0 || st.house === 6 || st.house === 8 || st.house === 12),
  );
  const quesitedHasPositive = hasMutual || (data.receptions ?? []).some((r) =>
    (r.from === data.quesitedLord && (r.to === data.querentLord || r.to === 'moon'))
    || (r.to === data.quesitedLord && (r.from === data.querentLord || r.from === 'moon') && r.isMajorReception));
  const lillyRejection = Boolean(
    directPerfect?.asp
    && !quesitedHasPositive
    && !hasMutual
    && isSevereDebilitation(ql)
    && isSevereDebilitation(qs)
    && (directPerfect.asp.aspect === 'opposition' || directPerfect.asp.aspect === 'square' || directPerfect.asp.aspect === 'conjunction'),
  );
  const parts: string[] = [];
  if (directPerfect?.asp) {
    if (lillyRejection) {
      parts.push(`${directPerfect.key}虽呈${ASPECT_NAME_ZH[directPerfect.asp.aspect] ?? directPerfect.asp.aspect}入相（容许度${directPerfect.asp.orb}°），但主征象星失势落陷/居弱宫且全无正向接纳互容——依 Lilly 断法属「无力承接、阻滞难成或退回整改」`);
    } else if (directPerfect.asp.aspect === 'opposition' && (isDebilitated(ql) || isDebilitated(qs))) {
      parts.push(`${directPerfect.key}有对冲入相路径（容许度${directPerfect.asp.orb}°，主阻力偏大、拉扯折耗或成而后悔）`);
    } else {
      parts.push(`${directPerfect.key}有入相成事路径（${ASPECT_NAME_ZH[directPerfect.asp.aspect] ?? directPerfect.asp.aspect}，容许度${directPerfect.asp.orb}°）`);
    }
    if (!lillyRejection) {
      parts.push(`象征应期参考：入相容许度${directPerfect.asp.orb}°可依征象星落宫（角快/续中/果缓）与星座（本位快/固定慢/变动居中）折算天/周/月级节点`);
    }
  } else if (hasTransfer) {
    parts.push(`主征象无直成入相，由光线传递/收集间接牵线（${data.lightTransfers.length}条）`);
  } else if (blocked?.asp) {
    const perf = blocked.asp.perfection!;
    const blockNote = perf.status === 'prohibited'
      ? `被${PLANET_ZH[perf.blocker]}阻挠（成相前先与${PLANET_ZH[perf.intervened]}形成${ASPECT_NAME_ZH[perf.aspect] ?? perf.aspect}）`
      : perf.status === 'frustrated'
        ? `被${PLANET_ZH[perf.blocker]}另行成相挫败（${PLANET_ZH[perf.intervened]}先与第三方形成${ASPECT_NAME_ZH[perf.aspect] ?? perf.aspect}）`
        : perf.status === 'refranation'
          ? `因${PLANET_ZH[perf.blocker]}逆行停驻撤回失约`
          : `因${'blocker' in perf ? PLANET_ZH[perf.blocker] : '征象星'}成相前先行换座出界`;
    parts.push(`${blocked.key}虽呈入相但遇阻断（${blockNote}）`);
  } else {
    parts.push('主征象星间未见容许度内托勒密入相');
  }
  if (qs && qs.retrograde && qs.solarCondition === 'combust' && !quesitedHasPositive) {
    parts.push('但事体主逆行且焦伤、无正向接纳（防退缩反悔或隐瞒实情）');
  } else if (qs?.retrograde || (data.planets?.saturn?.retrograde && (data.querentLord === 'saturn' || data.quesitedLord === 'saturn' || data.planets.saturn.house === 1 || data.planets.saturn.house === 7 || data.planets.saturn.house === 10))) {
    parts.push('关键征象/土星逆行℞（主回撤、复议拉锯或退回重审，防拖延反复）');
  }
  if (hasMutual) parts.push(`含${relevantMutuals.length}组互容缓和`);
  if (data.voidOfCourse.isVoid) parts.push('月亮空亡（进展易搁置或变化有限）');
  if (data.planets) {
    const pos = Object.fromEntries(CLASSICAL_PLANETS.map((pl) => [pl, { lon: data.planets[pl].lon, speed: data.planets[pl].speed }])) as PlanetPositions;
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
      .filter(([pl]) => !CLASSICAL_PLANETS.some((o) => o !== pl && queryPairAspect(pl, o, pos, DEFAULT_HORARY_ORBS)))
      .map(([pl, rList]) => `${rList.join('/')}${PLANET_ZH[pl]}`);
    if (unaspected.length) {
      parts.push(`${unaspected.join('、')}全盘无托勒密主相位（孤悬无援）`);
    }
  }
  return `${parts.join('；')}。`;
}

export function buildMoonBridgeNote(data: RenderableHoraryData, question: string): string {
  const last = data.moonFlow.lastAspect;
  const next = data.moonFlow.nextAspectBeforeSignExit;
  if (!last || !next || last.other === next.other) return '';
  const alreadyListed = data.lightTransfers.some((t) =>
    t.carrier === 'moon' && ((t.planetA === last.other && t.planetB === next.other) || (t.planetB === last.other && t.planetA === next.other)));
  if (alreadyListed) return '';
  const lastJd = last.julianDay;
  const nextJd = next.julianDay;
  const blockers = typeof lastJd === 'number' && typeof nextJd === 'number' && data.moonEvents?.length
    ? data.moonEvents.filter((e) => typeof e.julianDay === 'number' && e.julianDay > lastJd + 1e-6 && e.julianDay < nextJd - 1e-6
        && ((e.kind === 'exact_aspect' && e.other !== last.other && e.other !== next.other) || e.kind === 'ingress' || e.kind === 'station'))
    : [];
  const blockDesc = blockers.length
    ? `（⚠️中间先遇${blockers.slice(0, 2).map((b) => b.kind === 'exact_aspect' ? `${ASPECT_NAME_ZH[b.aspect!] ?? b.aspect}${PLANET_ZH[b.other!]}` : b.kind === 'ingress' ? `${b.body ? PLANET_ZH[b.body] : '星'}换座` : `${b.body ? PLANET_ZH[b.body] : '星'}停逆`).join('、')}，谨防桥接中阻）`
    : '（期间无他星插队/换座停逆阻断）';
  const subSig = /子公司|派生|分支|附属/u.test(stripNegatedClauses(stripQuestionBackground(question))) && data.cusps?.length === 12
    ? TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(data.cusps[4]!)]
    : null;
  const sigTargets = new Set<ClassicalPlanet>([data.querentLord, data.quesitedLord, subSig].filter((x): x is ClassicalPlanet => Boolean(x)));
  const isCoreBridge = sigTargets.has(last.other) && sigTargets.has(next.other) && last.other !== next.other;
  const bridgeHead = isCoreBridge ? '月亮辅助传光链' : '月亮过境转承（非主征象传光，防他宫介入干扰）';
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
      && e.julianDay > lowerBoundJd + 1e-6)
    .slice(0, 5)
    .map((e) => `${ASPECT_NAME_ZH[e.aspect!] ?? e.aspect}${PLANET_ZH[e.other!]}(${formatPromptInstant(jdToUtcIso(e.julianDay))})`);
  return futureExact.length ? `- 出座前月亮后续精确成相序：${futureExact.join(' → ')}［物理成相时刻，非现实事件日期］` : '';
}
