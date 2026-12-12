import copy from './qizheng-interpretation.json';
import qizhengData from './qizheng-tables.json';
import type { z } from 'zod';
import type { qizhengInput } from '../../schemas/index';
import { getTwentyEightStarSevenStar, getYearSixtyCycle } from '../ganzhi-foundation';
import { civilDateAtReference, formatCivilDate } from '../shared/civil-time';
import { angularSeparation } from '../astrology/aspects';
import { locateInCyclicIntervals, normalizeDegrees, shortestArcDegrees } from '../astronomy/circle-math';
import { resolveFlowWindow } from './flow-time';
import { sampleLongitudes, slowPositionsAt } from './positions';
import { QIZHENG_PALACE_RULERS as masters, qizhengDignityLabels, qizhengDignityStates, qizhengStarName, qizhengTenStemTransforms } from './tradition';
import type { QizhengData } from '../qizheng';
import { fmtCrossSafeAspect, formatQizhengClock } from './prompt-relations';
import { buildQizhengCompactFortune, isNodeOppositionPair } from './prompt-compact-fortune';

export { buildQizhengCompactFortune, isNodeOppositionPair };

type Input = z.infer<typeof qizhengInput>;
type Data = QizhengData;
type Star = Data['stars'][number];
type PeriodEvent = NonNullable<NonNullable<Data['flowing']>['period']>['events'][number];

const signs = [...copy.signOrder];
const SLOW_ANNUAL_STARS = new Set(['木星', '土星', '罗睺', '计都', '紫炁', '月孛']);

export const isSlowAnnualStar = (name: string) => SLOW_ANNUAL_STARS.has(qizhengStarName(name) ?? name);

const isTrueNodeStationNoise = (event: PeriodEvent) =>
  /罗睺|计都/u.test(event.movingStar ?? event.text) && /由(?:顺|逆)转(?:逆|顺)/u.test(event.text);

export function buildQizhengFlowAndLimits(params: {
  data: Data;
  flowing: Data['flowing'];
  limits: Data['timeLords'];
  measuredLimit: NonNullable<Data['timeLords']>['currentMajorLimit'] | null;
  minorAdvanceNote: string;
  compactFortune: string;
  isYearlyAtRef: boolean;
  parsedRefTs?: number;
  refDateStr: string;
  options?: Input['prompt'];
  detailedStars: boolean;
  fmtStarDig: (star: Star) => string;
  natalStarSignByName: Map<string, number>;
}) {
  const {
    data, flowing, limits, measuredLimit, minorAdvanceNote, compactFortune,
    isYearlyAtRef, parsedRefTs, refDateStr, options, detailedStars, fmtStarDig, natalStarSignByName,
  } = params;

  const annualSlowIngresses = (() => {
    if (flowing?.time.kind !== 'year' || !flowing.time.flowYear) return '';
    const win = resolveFlowWindow({ kind: 'year', year: flowing.time.flowYear }, data.input.birth, flowing.time);
    const nodeOpt = { nodeModel: data.input.options?.nodeModel };
    const signOfLon = (lon: number) => Math.floor((((lon % 360) + 360) % 360) / 30);
    const palaceBySignIdx = new Map(data.twelvePalaces.map((p) => [signs.indexOf(p.signBranch), p.palace] as const));
    const fmtHitYmd = (ts: number) => {
      const crossYmd = civilDateAtReference(new Date(ts).toISOString(), data.input.birth, 8);
      return formatCivilDate(crossYmd);
    };
    const canReusePeriodNodes = Boolean(
      flowing.period?.mode === 'yearly'
      && flowing.period.startUtcMs === win.startUtcMs
      && flowing.period.endUtcMs === win.endUtcMs
      && nodeOpt.nodeModel !== 'mean'
      && flowing.period.movingStars.includes('罗睺(火余)'),
    );
    const sampledStarNames = canReusePeriodNodes
      ? (['岁星(木)', '镇星(土)', '紫炁(木余)', '月孛(水余)'] as const)
      : (['岁星(木)', '镇星(土)', '罗睺(火余)', '计都(土余)', '紫炁(木余)', '月孛(水余)'] as const);
    const gridCount = 31;
    const stepMs = (win.endUtcMs - win.startUtcMs) / (gridCount - 1);
    const samples = Array.from({ length: gridCount }, (_, i) => {
      const ts = i === gridCount - 1 ? win.endUtcMs : Math.round(win.startUtcMs + i * stepMs);
      const lonMap = new Map(sampleLongitudes(ts, sampledStarNames, nodeOpt).map((item) => [item.name, item.longitude] as const));
      return { ts, lonMap };
    });
    const hitsByStar = new Map<string, string[]>();
    for (const starName of sampledStarNames) {
      const list: string[] = [];
      for (let i = 0; i < samples.length - 1; i++) {
        const s0 = signOfLon(samples[i]!.lonMap.get(starName)!);
        const s1 = signOfLon(samples[i + 1]!.lonMap.get(starName)!);
        if (s0 === s1) continue;
        let lo = samples[i]!.ts;
        let hi = samples[i + 1]!.ts;
        for (let iter = 0; iter < 7; iter++) {
          const mid = Math.round((lo + hi) / 2);
          const sm = signOfLon(sampleLongitudes(mid, [starName], nodeOpt)[0]!.longitude);
          if (sm === s0) lo = mid;
          else hi = mid;
        }
        list.push(`${fmtHitYmd(hi)} ${starName}${signs[s0]}→${signs[s1]}宫(${palaceBySignIdx.get(s1) ?? ''})`);
      }
      hitsByStar.set(starName, list);
    }
    if (canReusePeriodNodes && flowing.period) {
      let curRahuSign = signOfLon(sampleLongitudes(win.startUtcMs, ['罗睺(火余)'], nodeOpt)[0]!.longitude);
      const rahuHits: string[] = [];
      const ketuHits: string[] = [];
      for (const ev of flowing.period.events) {
        if (ev.kind !== '换宫' || ev.movingStar !== '罗睺(火余)' || !ev.signBranch) continue;
        const s1 = signs.indexOf(ev.signBranch);
        if (s1 < 0 || s1 === curRahuSign) continue;
        const ymd = fmtHitYmd(ev.utcTimestamp);
        rahuHits.push(`${ymd} 罗睺(火余)${signs[curRahuSign]}→${signs[s1]}宫(${palaceBySignIdx.get(s1) ?? ''})`);
        const k0 = (curRahuSign + 6) % 12;
        const k1 = (s1 + 6) % 12;
        ketuHits.push(`${ymd} 计都(土余)${signs[k0]}→${signs[k1]}宫(${palaceBySignIdx.get(k1) ?? ''})`);
        curRahuSign = s1;
      }
      hitsByStar.set('罗睺(火余)', rahuHits);
      hitsByStar.set('计都(土余)', ketuHits);
    }
    const orderedNames = ['岁星(木)', '镇星(土)', '罗睺(火余)', '计都(土余)', '紫炁(木余)', '月孛(水余)'];
    const hits = orderedNames.flatMap((name) => hitsByStar.get(name) ?? []);
    if (!hits.length) return '';
    return hits.length > 2
      ? `年度慢星过宫移位：\n${hits.map((h) => `- ${h}`).join('\n')}`
      : `年度慢星过宫移位：${hits.join('；')}。`;
  })();

  const precessionDeg = flowing
    ? ((flowing.time.timestamp - data.basis.utcTimestamp) / (365.25 * 86_400_000)) * (50.28796 / 3600)
    : 0;
  const alignFlowTransits = (flowStars: Data['stars']): Data['aspects'] => {
    const allowedRules = qizhengData.aspects.filter((r) => r.type !== '六合');
    const out: Data['aspects'] = [];
    for (const first of flowStars) {
      for (const second of data.stars) {
        if (isNodeOppositionPair(first.name, second.name)) continue;
        const alignedNatalLon = normalizeDegrees(second.longitude + precessionDeg);
        const angle = angularSeparation(first.longitude, alignedNatalLon);
        const rule = allowedRules.find(({ angle: exact, orb }) => Math.abs(angle - exact) <= orb);
        if (!rule) continue;
        const deviation = Math.abs(angle - rule.angle);
        const ratio = deviation / rule.orb;
        out.push({
          star1: `流曜${first.name}`,
          star2: `本命${second.name}`,
          type: rule.type as Data['aspects'][number]['type'],
          exactAngle: rule.angle as Data['aspects'][number]['exactAngle'],
          actualAngle: Number(angle.toFixed(2)),
          orb: Number(deviation.toFixed(2)),
          allowedOrb: rule.orb,
          orbRatio: Number(ratio.toFixed(3)),
          closeness: ratio <= 1 / 3 ? '紧密' : ratio <= 2 / 3 ? '中等' : '宽松',
          precisionClass: first.precision === '现代天文计算' && second.precision === '现代天文计算' ? '同层现代天文' : '混合模型',
        });
      }
    }
    return out.sort((a, b) => a.orbRatio - b.orbRatio || a.orb - b.orb);
  };

  const refSlowSample = (() => {
    if (!isYearlyAtRef || !parsedRefTs || !flowing) return null;
    const palacesBySignIdx = new Map(data.twelvePalaces.map((p) => [p.signIndex, p.palace] as const));
    const bounds = flowing.mansionBoundaries;
    const mansionLons = bounds.map((b) => b.longitude);
    const baseSlowByName = new Map(flowing.stars.filter((s) => isSlowAnnualStar(s.name)).map((s) => [s.name, s] as const));
    const slowNames = [...baseSlowByName.keys()];
    const refSunLon = sampleLongitudes(parsedRefTs, ['太阳'])[0]?.longitude;
    const refPosMap = new Map(slowPositionsAt(parsedRefTs, { nodeModel: data.input.options?.nodeModel }).map((pos) => [pos.name, pos] as const));
    const refStars: Data['stars'] = slowNames.flatMap((name) => {
      const pos = refPosMap.get(name);
      const star = baseSlowByName.get(name);
      if (!pos || !star) return [];
      const longitude = pos.longitude;
      const target = normalizeDegrees(longitude);
      const mansion = bounds[locateInCyclicIntervals(target, mansionLons, 1, 1e-9)]!;
      const xiuDegree = shortestArcDegrees(target, mansion.longitude) <= 1e-9 ? 0 : normalizeDegrees(target - mansion.longitude);
      const signIndex = Math.floor(target / 30) % 12;
      const signBranch = signs[signIndex]!;
      const dignityStates = star.key ? qizhengDignityStates(star.key, signBranch) : [];
      const sunSeparationDeg = refSunLon !== undefined ? Number(shortestArcDegrees(longitude, refSunLon).toFixed(3)) : star.sunSeparationDeg;
      const solarState = sunSeparationDeg !== undefined && (star.key === 'wood' || star.key === 'earth')
        ? (sunSeparationDeg <= 3 ? ('伏日焦伤' as const) : sunSeparationDeg <= 5 ? ('伏日' as const) : ('显明' as const))
        : undefined;
      return [{
        ...star,
        longitude,
        retrograde: pos.retrograde,
        ...('speedDegPerDay' in pos && pos.speedDegPerDay !== undefined ? { speedDegPerDay: pos.speedDegPerDay } : {}),
        ...('motionState' in pos && pos.motionState !== undefined ? { motionState: pos.motionState } : {}),
        ...(sunSeparationDeg !== undefined ? { sunSeparationDeg } : {}),
        ...(solarState !== undefined ? { solarState } : {}),
        xiu: mansion.mansion,
        xiuDegree,
        sevenStar: getTwentyEightStarSevenStar(mansion.mansion),
        signIndex,
        signBranch,
        palace: palacesBySignIdx.get(signIndex) ?? '',
        dignityStates,
        dignity: star.key ? dignityStates.map((st) => qizhengDignityLabels[st]).join('/') || '平' : '—',
      }];
    });
    return { stars: refStars, transits: alignFlowTransits(refStars) };
  })();

  const formatFlowStarsBlock = (stars: Data['stars']) => {
    const isYear = flowing?.time.kind === 'year';
    const fmt = (star: Star) => {
      const retroTag = star.retrograde === undefined
        ? ''
        : star.retrograde
          ? '，逆'
          : (star.name.startsWith('罗睺') || star.name.startsWith('计都'))
            ? '，常逆（瞬微顺）'
            : '，顺';
      return `- ${isYear ? '' : '流曜'}${star.name}：${star.xiu}宿${star.xiuDegree.toFixed(detailedStars ? 2 : 1)}°${isYear ? `·入${star.signBranch}宫${star.palace}` : `，入本命${star.signBranch}宫${star.palace}`}，${fmtStarDig(star)}${retroTag}`;
    };
    if (!isYear) return stars.map(fmt).join('\n');
    const slow = stars.filter((s) => isSlowAnnualStar(s.name)).map(fmt);
    const refLine = refSlowSample ? `参考日实时慢星：\n${refSlowSample.stars.map(fmt).join('\n')}` : '';
    return [
      slow.length ? `年度慢星（立春基准·木土罗计炁孛）：\n${slow.join('\n')}` : '',
      refLine,
      annualSlowIngresses,
      '说明：立春瞬时日月水金火快星变动极频，年度盘不作全年固定驻宫吊照。',
    ].filter(Boolean).join('\n');
  };

  const rawFlowTransits = flowing
    ? (refSlowSample
        ? refSlowSample.transits
        : alignFlowTransits(
            flowing.time.kind === 'year'
              ? flowing.stars.filter((s) => isSlowAnnualStar(s.name))
              : flowing.stars,
          ))
        .filter((t) => t.type !== '六合' && !isNodeOppositionPair(t.star1, t.star2))
    : [];
  const coreNames = new Set([data.mingZhu, data.mingDu.duZhu, '太阳', '太阴', ...data.enNan.enStars, ...data.enNan.nanStars]);
  const visibleFlowTransits = detailedStars || rawFlowTransits.length <= 12
    ? rawFlowTransits
    : rawFlowTransits.filter((t) => {
        const s2 = qizhengStarName(t.star2.replace(/^本命/u, '')) ?? t.star2;
        return t.orb <= 3 || coreNames.has(s2);
      }).slice(0, 12);

  const precessionNote = Math.abs(precessionDeg) >= 0.05
    ? `·跨历元岁差校正Δψ=${precessionDeg >= 0 ? '+' : ''}${precessionDeg.toFixed(2)}°`
    : '';
  const flowStarSignByName = new Map((refSlowSample?.stars ?? flowing?.stars ?? []).map((s) => [`流曜${s.name}`, s.signIndex]));
  const yearFlowAnchorHint = flowing?.time.kind === 'year' && refDateStr
    ? `（注：年度流曜快照锚定立春交节 ${flowing.time.localDateTime.slice(0, 10)}，全年阶段演变请依下方年度慢星过宫移位分段对照，勿与参考日 ${refDateStr} 混同）`
    : '';
  const flowTransitLines = visibleFlowTransits.map((item) =>
    `- ${item.star1}与${item.star2}${fmtCrossSafeAspect(item.type, flowStarSignByName.get(item.star1), natalStarSignByName.get(item.star2.replace(/^本命/u, '')), item.closeness)}(${item.actualAngle.toFixed(1)}°·偏${item.orb.toFixed(2)}°·${item.closeness})`,
  );
  if (!detailedStars && rawFlowTransits.length > visibleFlowTransits.length) {
    flowTransitLines.push(`（共${rawFlowTransits.length}条，列紧密及核心恩难命度${visibleFlowTransits.length}条）`);
  }
  const annualStemLine = flowing
    ? (() => {
        const flowYear = Number(flowing.time.localDateTime.slice(0, 4));
        if (!Number.isFinite(flowYear)) return '';
        const yearGz = getYearSixtyCycle(flowYear);
        const annualTf = qizhengTenStemTransforms({
          yearStem: yearGz[0]!,
          mingZhu: data.mingZhu,
          mingDu: data.mingDu,
          stars: data.stars,
          palaces: data.twelvePalaces,
        });
        const hits = annualTf.transforms
          .filter((t) => ['天禄', '天贵', '天印', '天权', '天刑', '天囚'].includes(t.role))
          .slice(0, 6)
          .map((t) => `${t.role}(${t.star}->${t.palace ?? '待定'})`)
          .join('、');
        const limitPalace = measuredLimit?.palace;
        const limitRisks = annualTf.transforms
          .filter((t) => (t.role === '天刑' || t.role === '天囚' || t.role === '天暗' || t.role === '天耗')
            && (t.palace === limitPalace || data.enNan.enStars.includes(t.star)))
          .map((t) => `${t.role}${t.star}${t.palace === limitPalace ? `入大限${limitPalace}` : '临本命恩星'}`);
        return hits ? `\n- 流年太岁十干化曜（${yearGz}年·${yearGz[0]}干）：${hits}${limitRisks.length ? `；预警：${limitRisks.join('、')}` : ''}。` : '';
      })()
    : '';
  const flowTextWithAnchor = flowing
    ? `【流曜取样】${yearFlowAnchorHint ? `\n${yearFlowAnchorHint}` : ''}\n全年慢星走势主轴：当地${formatQizhengClock(flowing.time.localDateTime)}（UTC${flowing.time.timezone >= 0 ? '+' : ''}${flowing.time.timezone}）。${flowing.time.note}\n${formatFlowStarsBlock(flowing.stars)}${annualStemLine}\n【流曜与本命吊照${refSlowSample ? `（参考日实时在轨状态，非全年静态快照${precessionNote}）` : precessionNote ? `（${precessionNote.slice(1)}）` : ''}】\n${flowTransitLines.join('\n') || '年度慢星未命中所列紧密相位。'}\n${flowing.limitation}`
    : '';

  const handovers = (limits as { dongweiHandovers?: Array<{ signBranch: string; palace: string; years: number; handoverElapsedAge: number; endElapsedAge: number; handoverNominalAge: number; endNominalAge: number }> } | null)?.dongweiHandovers;
  const currentNextHandover = handovers && limits ? handovers.find((h) => h.handoverElapsedAge > limits.elapsedAgeYears) : undefined;
  const nextHandover = currentNextHandover ?? (handovers?.length && limits
    ? {
        ...handovers[0]!,
        handoverElapsedAge: limits.currentMajorLimit ? limits.currentMajorLimit.endAge : limits.elapsedAgeYears,
        handoverNominalAge: (limits.currentMajorLimit ? limits.currentMajorLimit.endAge : limits.elapsedAgeYears) + 1,
      }
    : undefined);
  const nextHandoverLine = nextHandover
    ? `下一交限：虚岁${nextHandover.handoverNominalAge.toFixed(1)}岁(${nextHandover.handoverElapsedAge.toFixed(1)}周岁)交${nextHandover.signBranch}宫${nextHandover.palace}。`
    : '';
  const dongweiTwelveLine = handovers?.length
    ? `洞微十二宫：${handovers.map((h) => `${h.signBranch}${h.palace}${Number(h.years.toFixed(1))}年[${Number(h.handoverNominalAge.toFixed(1))}–${Number(h.endNominalAge.toFixed(1))}${detailedStars ? `/${Number(h.handoverElapsedAge.toFixed(1))}–${Number(h.endElapsedAge.toFixed(1))}` : ''}]`).join('、')}（括号起讫虚岁${detailedStars ? '/周岁' : ''}）。`
    : limits
      ? `洞微十二宫：${limits.majorLimits.map((item) => `${item.signBranch}${item.palace}${Number(item.years.toFixed(1))}年`).join('、')}。`
      : '';
  const limitText = limits && measuredLimit ? (compactFortune
    ? [
        '【行限】',
        flowing && minorAdvanceNote ? `${limits.ageNote}${minorAdvanceNote}` : '',
        `实测洞微大限：${measuredLimit.signBranch}宫${measuredLimit.palace}（虚岁${measuredLimit.startNominalAge.toFixed(1)}–${measuredLimit.endNominalAge.toFixed(1)}岁交下限）。`,
        nextHandoverLine,
        dongweiTwelveLine,
      ].filter(Boolean).join('\n')
    : [
        '【行限】',
        flowing ? `${limits.ageNote}\n小限${limits.currentMinorLimit.signBranch}宫${limits.currentMinorLimit.palace}（${limits.currentMinorLimit.completedAge}周岁）；流年太岁${limits.annualBranch}入${limits.annualPalace.palace}，年支对照小限${limits.lichunMinorLimit.signBranch}宫${limits.lichunMinorLimit.palace}。` : '按出生时点列洞微大限基准。',
        `实测洞微大限：${measuredLimit.signBranch}宫${measuredLimit.palace}，限度${measuredLimit.limitXiu}宿${measuredLimit.limitXiuDegree.toFixed(2)}度（虚岁${measuredLimit.startNominalAge.toFixed(1)}–${measuredLimit.endNominalAge.toFixed(1)}岁交下限）。`,
        nextHandoverLine,
        dongweiTwelveLine,
      ].filter(Boolean).join('\n')) : flowing ? '【行限】\n流曜时刻早于出生时刻，未计算行限。' : '';

  const period = flowing?.period;
  const nonPairPeriodEvents = period
    ? period.events.filter((e) => !/六合|罗睺.*计都|计都.*罗睺/u.test(e.text))
    : [];
  const foldNodeStations = options?.eventDetail !== 'full';
  const filteredPeriodEvents = foldNodeStations
    ? nonPairPeriodEvents.filter((e) => !isTrueNodeStationNoise(e))
    : nonPairPeriodEvents;
  const foldedNodeCount = nonPairPeriodEvents.length - filteredPeriodEvents.length;
  const filteredPeriodAspectTypes = period ? period.aspectTypes.filter((t) => t !== '六合') : [];
  const eventItems = period ? (options?.eventDetail === 'full' ? filteredPeriodEvents : filteredPeriodEvents.slice(0, 20)) : [];
  const windowLines = period?.windows.map((window) =>
    `${new Date(window.startUtcMs).toISOString().slice(0, 10)}至${new Date(window.endUtcMs).toISOString().slice(0, 10)}（${window.count}项：${window.kinds.map((kind) => `${kind.kind}${kind.count}`).join('、')}）`,
  ) ?? [];
  const windowsBlock = windowLines.length > 2
    ? `事件聚集：\n${windowLines.map((w) => `- ${w}`).join('\n')}`
    : `事件聚集：${windowLines.join('；') || '未形成多个事件的聚集窗口'}。`;
  const eventText = period ? `【流曜周期事件】\n协调世界时 ${formatQizhengClock(new Date(period.startUtcMs).toISOString())} 至 ${formatQizhengClock(new Date(period.endUtcMs).toISOString())}（终点不含）。扫描流曜：${period.movingStars.join('、')}；本命：${period.natalStars.join('、')}；相位：${filteredPeriodAspectTypes.join('、')}。共${filteredPeriodEvents.length}项，提示词列出${eventItems.length}项${eventItems.length < filteredPeriodEvents.length ? `，其余${filteredPeriodEvents.length - eventItems.length}项见结构化结果` : ''}${foldedNodeCount > 0 ? `（已折叠${foldedNodeCount}条真交点短周期顺逆微震荡）` : ''}。\n${windowsBlock}\n${eventItems.map((event) => formatQizhengClock(event.text).replace(' UTC', ' 时区偏移')).join('\n') || '所列范围未见事件。'}\n${period.limitation}` : '';

  return { refSlowSample, flowTextWithAnchor, limitText, eventText };
}
