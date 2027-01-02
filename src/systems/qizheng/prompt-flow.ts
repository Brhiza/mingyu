import { TROPICAL_YEAR_MS } from '../astronomy/ephemeris';
import { formatCappedList } from '../shared/list-format';
import { solarContactLabel } from './solar-state';
import { aspectOrbText, qizhengMotionText } from './degree-text';
import { comparisonText } from '../shared/comparison-text';
import { formatSlowIngresses } from './annual-ingress';
import { extraSextileFacts, isSlowAnnualStar, precessionContrast, slowSampleAt, visibleQizhengTransits } from './transit-evidence';
import type { z } from 'zod';
import type { qizhengInput } from '../../schemas/index';
import { getDivinationTime } from '../calendar';
import { qizhengStarName, qizhengTenStemTransforms } from './tradition';
import type { QizhengData } from '../qizheng';
import { fmtCrossSafeAspect, formatQizhengClock } from './prompt-relations';
import { buildQizhengCompactFortune, isNodeOppositionPair } from './prompt-compact-fortune';

export { buildQizhengCompactFortune, isNodeOppositionPair };

type Input = z.infer<typeof qizhengInput>;
type Data = QizhengData;
type Star = Data['stars'][number];
type PeriodEvent = NonNullable<NonNullable<Data['flowing']>['period']>['events'][number];

export { isSlowAnnualStar };

const isNodeStation = (event: PeriodEvent) =>
  event.kind === '停逆' && /罗睺|计都/u.test(event.movingStar);

export function buildQizhengFlowAndLimits(params: {
  data: Data;
  flowing: Data['flowing'];
  limits: Data['timeLords'];
  measuredLimit: NonNullable<Data['timeLords']>['currentMajorLimit'] | null;
  minorAdvanceNote: string;
  isYearlyAtRef: boolean;
  parsedRefTs?: number;
  refDateStr: string;
  options?: Input['prompt'];
  detailedStars: boolean;
  fmtStarDig: (star: Star) => string;
  natalStarSignByName: Map<string, number>;
  isRange?: boolean;
}) {
  const {
    data, flowing, limits, measuredLimit, minorAdvanceNote,
    isYearlyAtRef, parsedRefTs, refDateStr, options, detailedStars, fmtStarDig, natalStarSignByName, isRange = false,
  } = params;

  const annualSlowIngresses = formatSlowIngresses(data, flowing);

  const refSlowSample = isYearlyAtRef && parsedRefTs !== undefined && flowing ? slowSampleAt(data, parsedRefTs) : null;

  const formatFlowStarsBlock = (stars: Data['stars']) => {
    const isYear = flowing?.time.kind === 'year';
    const fmt = (star: Star) => {
      const motion = qizhengMotionText(star);
      const retroTag = motion || star.retrograde === false ? '，' + (motion || '顺') : '';
      return `- ${isYear ? '' : '流曜'}${star.name}：${star.xiu}宿${star.xiuDegree.toFixed(detailedStars ? 2 : 1)}°${isYear ? `·入${star.signBranch}宫${star.palace}` : `，入本命${star.signBranch}宫${star.palace}`}，${fmtStarDig(star)}${retroTag}${solarContactLabel(star) ? '·' + solarContactLabel(star) : ''}`;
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

  const annual = flowing?.time.kind === 'year';
  const transitSource = refSlowSample?.transits ?? flowing?.transits ?? [];
  const rawFlowTransits = visibleQizhengTransits(transitSource, annual);
  const coreNames = new Set([data.mingZhu, data.mingDu.duZhu, '太阳', '太阴', ...data.enNan.enStars, ...data.enNan.nanStars]);
  const visibleFlowTransits = detailedStars || rawFlowTransits.length <= 12
    ? rawFlowTransits
    : rawFlowTransits.filter((t) => {
        const s2 = qizhengStarName(t.star2.replace(/^本命/u, '')) ?? t.star2;
        return t.orb <= 3 || coreNames.has(s2);
      }).slice(0, 12);

  const precessionNote = flowing ? precessionContrast(data, refSlowSample ? parsedRefTs! : flowing.time.timestamp,
    refSlowSample?.stars ?? flowing.stars, rawFlowTransits, annual) : '';
  const flowStarSignByName = new Map((refSlowSample?.stars ?? flowing?.stars ?? []).map((s) => [`流曜${s.name}`, s.signIndex]));
  const yearFlowAnchorHint = flowing?.time.kind === 'year' && refDateStr
    ? `（注：年度流曜快照锚定立春交节 ${flowing.time.localDateTime.slice(0, 10)}，全年阶段演变请依下方年度慢星过宫移位分段对照，勿与参考日 ${refDateStr} 混同）`
    : '';
  const flowTransitLines = visibleFlowTransits.map((item) =>
    `- ${item.star1}与${item.star2}${fmtCrossSafeAspect(item.type, flowStarSignByName.get(item.star1), natalStarSignByName.get(item.star2.replace(/^本命/u, '')), item.closeness)}(${comparisonText(item.actualAngle, 1, item.exactAngle)}°·偏${aspectOrbText(item.orb, item.allowedOrb)}°·${item.closeness})`,
  );
  if (!detailedStars && rawFlowTransits.length > visibleFlowTransits.length) {
    flowTransitLines.push(`（共${rawFlowTransits.length}条，列紧密及核心恩难命度${visibleFlowTransits.length}条）`);
  }
  const extra = extraSextileFacts(transitSource, detailedStars, annual);
  if (extra) flowTransitLines.push(extra);
  const annualStemLine = flowing
    ? (() => {
        const yearGz = limits?.annualGanZhi ?? getDivinationTime(new Date(flowing.time.timestamp)).ganzhi.year;
        const annualTf = qizhengTenStemTransforms({
          yearStem: yearGz[0]!,
          mingZhu: data.mingZhu,
          mingDu: data.mingDu,
          stars: data.stars,
          palaces: data.twelvePalaces,
        });
        const hits = (isRange
          ? annualTf.transforms.filter((t) => ['天禄', '天贵', '天印', '天权', '天刑', '天囚'].includes(t.role)).slice(0, 6)
          : annualTf.transforms)
          .map((t) => `${t.role}(${t.star}->${t.palace ?? '待定'})`)
          .join('、');
        const limitPalace = measuredLimit?.palace;
        const minorPalace = limits?.currentMinorLimit?.palace;
        const annualPalace = limits?.annualPalace?.palace;
        const mingCanonical = qizhengStarName(data.mingZhu) ?? data.mingZhu;
        const duCanonical = qizhengStarName(data.mingDu.duZhu) ?? data.mingDu.duZhu;
        const limitRisks = annualTf.transforms
          .filter((t) => ['天刑', '天囚', '天暗', '天耗'].includes(t.role))
          .flatMap((t) => {
            const tags = [
              limitPalace && t.palace === limitPalace ? `入大限${limitPalace}` : '',
              minorPalace && t.palace === minorPalace ? `入小限${minorPalace}` : '',
              annualPalace && t.palace === annualPalace ? `入太岁${annualPalace}` : '',
              t.star === mingCanonical ? '临命主' : '',
              t.star === duCanonical ? '临度主' : '',
              data.enNan.enStars.includes(t.star) ? '临恩星' : '',
            ].filter(Boolean);
            return tags.length ? [`${t.role}${t.star}(${tags.join('·')})`] : [];
          });
        return hits ? `\n- 流年太岁十干化曜（${yearGz}年·${yearGz[0]}干）：${hits}${limitRisks.length ? `\n  · 预警：${formatCappedList(limitRisks, 8, { sep: '、', unit: '项' })}` : ''}。` : '';
      })()
    : '';
  const flowTextWithAnchor = flowing
    ? `【流曜取样】${yearFlowAnchorHint ? `\n${yearFlowAnchorHint}` : ''}\n${annual ? '全年慢星走势主轴' : '目标时点流曜'}：当地${formatQizhengClock(flowing.time.localDateTime)}（UTC${flowing.time.timezone >= 0 ? '+' : ''}${flowing.time.timezone}）。${flowing.time.note}\n${formatFlowStarsBlock(flowing.stars)}${annualStemLine}\n【流曜与本命吊照${refSlowSample ? '（参考日实时在轨状态，非全年静态快照）' : ''}】\n${flowTransitLines.join('\n') || '未命中所列相位。'}\n${precessionNote ? precessionNote + '\n' : ''}${flowing.limitation}`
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
  const handoverYm = (elapsedAge: number) => {
    if (isRange) return '';
    const ts = data.basis.utcTimestamp + elapsedAge * TROPICAL_YEAR_MS;
    return Number.isFinite(ts) ? new Date(ts).toISOString().slice(0, 7) : '';
  };
  const nextHandoverLine = nextHandover
    ? (() => {
        const ym = handoverYm(nextHandover.handoverElapsedAge);
        return `下一交限：虚岁${nextHandover.handoverNominalAge.toFixed(1)}岁(${nextHandover.handoverElapsedAge.toFixed(1)}周岁${ym ? `·约${ym}` : ''})交${nextHandover.signBranch}宫${nextHandover.palace}。`;
      })()
    : '';
  const dongweiTwelveLine = handovers?.length
    ? (() => {
        const items = handovers.map((h) => {
          const startYm = handoverYm(h.handoverElapsedAge);
          const endYm = handoverYm(h.endElapsedAge);
          const cal = startYm && endYm ? `/${startYm}~${endYm}` : '';
          return `${h.signBranch}${h.palace}${Number(h.years.toFixed(1))}年[${Number(h.handoverNominalAge.toFixed(1))}–${Number(h.endNominalAge.toFixed(1))}${detailedStars ? `/${Number(h.handoverElapsedAge.toFixed(1))}–${Number(h.endElapsedAge.toFixed(1))}${cal}` : cal ? `·${startYm}` : ''}]`;
        });
        const label = `括号起讫虚岁${detailedStars ? `/周岁${isRange ? '' : '/公历年月'}` : isRange ? '' : '·公历起始'}`;
        return isRange
          ? `洞微十二宫：${items.join('、')}（${label}）。`
          : `洞微十二宫：${label}\n- ${items.slice(0, 6).join('、')}\n- ${items.slice(6).join('、')}。`;
      })()
    : limits
      ? `洞微十二宫：${limits.majorLimits.map((item) => `${item.signBranch}${item.palace}${Number(item.years.toFixed(1))}年`).join('、')}。`
      : '';
  const limitText = limits && measuredLimit ? [
        '【行限】',
        refSlowSample ? `行限取参考日${refDateStr}的实龄，立春流曜盘另列。${minorAdvanceNote}` : '',
        flowing ? `${limits.ageNote}\n小限${limits.currentMinorLimit.signBranch}宫${limits.currentMinorLimit.palace}（${limits.currentMinorLimit.completedAge}周岁）；流年太岁${limits.annualBranch}入${limits.annualPalace.palace}，年支对照小限${limits.lichunMinorLimit.signBranch}宫${limits.lichunMinorLimit.palace}。` : '按出生时点列洞微大限基准。',
        `实测洞微大限：${measuredLimit.signBranch}宫${measuredLimit.palace}，限度${measuredLimit.limitXiu}宿${measuredLimit.limitXiuDegree.toFixed(2)}度（虚岁${measuredLimit.startNominalAge.toFixed(1)}–${measuredLimit.endNominalAge.toFixed(1)}岁交下限）。`,
        nextHandoverLine,
        dongweiTwelveLine,
      ].filter(Boolean).join('\n') : flowing ? '【行限】\n流曜时刻早于出生时刻，未计算行限。' : '';

  const period = flowing?.period;
  const events = period?.events ?? [];
  const foldNodeStations = options?.eventDetail !== 'full';
  const displayed = foldNodeStations ? events.filter(e => !isNodeStation(e)) : events;
  const foldedNodeCount = events.length - displayed.length;
  const eventItems = foldNodeStations ? displayed.slice(0, 20) : displayed;
  const windowLines = period?.windows.map((window) =>
    `${new Date(window.startUtcMs).toISOString().slice(0, 10)}至${new Date(window.endUtcMs).toISOString().slice(0, 10)}（${window.count}项：${window.kinds.map((kind) => `${kind.kind}${kind.count}`).join('、')}）`,
  ) ?? [];
  const windowsBlock = windowLines.length > 2
    ? `事件聚集：\n${windowLines.map((w) => `- ${w}`).join('\n')}`
    : `事件聚集：${windowLines.join('；') || '未形成多个事件的聚集窗口'}。`;
  const eventText = period ? `【流曜周期事件】\n协调世界时 ${formatQizhengClock(new Date(period.startUtcMs).toISOString())} 至 ${formatQizhengClock(new Date(period.endUtcMs).toISOString())}（终点不含）。扫描流曜：${period.movingStars.join('、')}；本命：${period.natalStars.join('、')}；相位：${period.aspectTypes.join('、')}。共${events.length}项，提示词列出${eventItems.length}项${eventItems.length < events.length ? `，其余${events.length - eventItems.length}项见结构化结果` : ''}${foldedNodeCount > 0 ? `（已折叠${foldedNodeCount}条交点停逆，计入总数及聚集窗口）` : ''}。\n${windowsBlock}\n${eventItems.map((event) => formatQizhengClock(event.text).replace(' UTC', ' 时区偏移')).join('\n') || (events.length ? '本档仅列聚集统计，停逆明细见完整档。' : '所列范围未见事件。')}\n${period.limitation}` : '';

  return { refSlowSample, flowTextWithAnchor, limitText, eventText, rawFlowTransits };
}
