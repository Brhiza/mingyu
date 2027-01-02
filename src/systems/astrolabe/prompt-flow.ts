import { formatOrb } from '../astronomy/circle-math';
import { formatSkyInstant } from '../shared/sky-clock';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { formatZodiacDegree, normalizeDegrees, zodiacSignIndex } from '../astronomy/circle-math';
import { calendarProfectionAge, profectionCivilClock, profectionPlacement } from '../astrology/profection';
import { calculateFirdaria, firdariaOrderNote, resolveFirdariaDates } from '../astrology/firdaria';
import { DEFAULT_ACG_CITIES } from '../astrology/astrocartography';
import { selectWindowLoosingOfBond } from './natal-extras';
import { solarReturnAscBoundary, solarReturnYearBoundary } from './solar-return-boundaries';
import { WESTERN_SIGNS_ZH } from '../astrology/constants';
import { astroEventLabels, astroEventDirections, astroEclipseLabels, nodeTurnPrecision } from '../astrology/event-labels';
import { timingQuestion } from '../../router-model/question-clean';
import { formatAstroChartWarnings, formatAstroHouseSystem, formatAstroReferenceKind, } from '../prompt-format';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../../schemas/index';
import { detailedAstroFlow, findNatalHouseByCusps } from './compact-basics';
import { buildExtendedSolarReturnAnchors, classicalRulers } from './compact-fortune';
import { type Data } from './adjudication';
import { uniqueFlowAxisContacts } from './synastry-axes';

type Input = z.infer<typeof astrolabeIndependentInput>;

export function renderAstrolabeFlowSection(
  data: Data,
  question: string,
  options: Input['prompt'] | undefined,
  renderOptions: { includePeriod?: boolean; timingMode?: FortuneTimingMode; referenceTime?: string } | undefined,
): string {
  const flow = data.flow;
  if (!flow) return '';
  const isDetailedFlow = detailedAstroFlow(options);
  const tzOpts = { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId };
  const fmtLon = (lon: number) => {
    const idx = zodiacSignIndex(lon);
    return `${WESTERN_SIGNS_ZH[idx]}${formatZodiacDegree(normalizeDegrees(lon, 30), 2)}°`;
  };
  const formatAspects = (
    items: Array<{ moving?: string; natal?: string; movingName: string; natalName: string; angle?: number; label: string; deviation: number; phase?: string | null }>,
    target = '本命',
    opts?: { dropConstantSolarReturnSun?: boolean },
  ) => {
    const filtered = uniqueFlowAxisContacts(items)
      .filter((item) => !opts?.dropConstantSolarReturnSun || item.moving !== 'sun')
      .sort((a, b) => a.deviation - b.deviation);
    const limit = isDetailedFlow ? 28 : 22;
    const shown = filtered.slice(0, limit);
    const itemsText = shown.map((item) => {
      const phaseTag = item.phase === 'applying' ? '·入相' : item.phase === 'separating' ? '·出相' : item.phase === 'exact' ? '·正合' : '';
      return `${item.movingName}与${target}${item.natalName}${item.label}（偏差${formatOrb(item.deviation, 2)}°${phaseTag}）`;
    });
    const tail = filtered.length > shown.length ? `（共${filtered.length}条去重相位，列最紧密${shown.length}条）` : '';
    if (!itemsText.length) return '无符合当前容许度的相位';
    return itemsText.length > 6
      ? `${itemsText.map((t) => `- ${t}`).join('\n')}${tail ? `\n${tail}` : ''}`
      : `${itemsText.join('；')}${tail}`;
  };
  const chunkLines = (items: string[], size = 4) => {
    const rows: string[] = [];
    for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size).join('；'));
    return rows.join('\n');
  };
  const profectionLordName = flow.profection?.status === 'calculated' ? flow.profection.annual.lordZh : undefined;
  const transitFocusHits = flow.transit
    ? uniqueFlowAxisContacts(flow.transit.aspects)
        .filter((a) => a.deviation <= 2 || (profectionLordName && a.natalName === profectionLordName))
        .slice(0, 6)
        .map((a) => `${a.movingName}${a.label}本命${a.natalName}${profectionLordName && a.natalName === profectionLordName ? '(当年小限主)' : ''}(${formatOrb(a.deviation, 1)}°)`)
    : [];
  const semanticQ = timingQuestion(question);
  const isMultiYearSnapshot = flow.reference.kind === 'year' || /(?:两年|三年|未来\d*年|多年|中长线)/u.test(semanticQ);
  const transitHeader = isMultiYearSnapshot ? '【行运快照（单瞬时参考，内行星仅映当日/该瞬天象）】' : '【行运快照】';
  const transit = flow.transit ? `${transitHeader}\n${chunkLines(flow.transit.points.map((p) => `${p.name}${fmtLon(p.longitude)}，落本命第${p.natalHouse}宫${p.retrograde ? '，逆行' : ''}`), 4)}\n${formatAspects(flow.transit.aspects)}${transitFocusHits.length ? `\n当期紧触发：${transitFocusHits.join('；')}` : ''}` : '';
  const secondary = flow.secondary ? flow.secondary.status === 'calculated' ? `【次限】\n推进瞬时 ${formatSkyInstant(flow.secondary.progressedUtcDateTime, tzOpts)}；\n${chunkLines(flow.secondary.points.map((p) => `${p.name}${fmtLon(p.longitude)}`), 5)}${flow.secondary.angles?.length ? `\n推进四轴：${flow.secondary.angles.map((a) => `${a.name}${fmtLon(a.longitude)}`).join('；')}` : ''}\n${formatAspects(flow.secondary.aspects)}` : `【次限】\n${flow.secondary.reason}` : '';
  const tertiary = flow.tertiary
    ? flow.tertiary.status === 'calculated'
      ? `【三限（1日=1太阴月）】\n推进瞬时 ${formatSkyInstant(flow.tertiary.progressedUtcDateTime, tzOpts)}（已历 ${flow.tertiary.lunarMonthsElapsed.toFixed(2)} 太阴月）；\n${chunkLines(flow.tertiary.points.map((p) => `${p.name}${fmtLon(p.longitude)}`), 5)}${flow.tertiary.angles?.length ? `\n推进四轴：${flow.tertiary.angles.map((a) => `${a.name}${fmtLon(a.longitude)}`).join('；')}` : ''}\n${formatAspects(flow.tertiary.aspects)}`
      : `【三限（1日=1太阴月）】\n${flow.tertiary.reason}`
    : '';
  const arc = flow.solarArc ? flow.solarArc.status === 'calculated' ? `【太阳弧】\n推进弧${flow.solarArc.arcDegrees.toFixed(2)}°；\n${chunkLines(flow.solarArc.points.map((p) => `${p.name}${fmtLon(p.longitude)}`), 5)}\n${formatAspects(flow.solarArc.aspects)}` : `【太阳弧】\n${flow.solarArc.reason}` : '';
  const natalHouseOf = (lon: number) => findNatalHouseByCusps(data.houses, lon);
  const extendedReturns = buildExtendedSolarReturnAnchors(data, question, renderOptions?.referenceTime ?? flow.reference.utcDateTime, renderOptions?.timingMode);
  const flowRefTs = parseIsoTimestamp(renderOptions?.referenceTime ?? flow.reference.utcDateTime);
  const nextSrTs = flow.solarReturn?.status === 'calculated' && flow.solarReturn.nextUtcDateTime
    ? parseIsoTimestamp(flow.solarReturn.nextUtcDateTime) : NaN;
  const compressExpiredPrevSr = Boolean(
    !isDetailedFlow && flow.solarReturn?.status === 'calculated'
    && flow.solarReturn.charts.length >= 2 && Number.isFinite(flowRefTs) && Number.isFinite(nextSrTs)
    && (nextSrTs <= flowRefTs || nextSrTs - flowRefTs < 90 * 86_400_000 || Boolean(extendedReturns)),
  );
  const returns = (() => {
    const sr = flow.solarReturn;
    if (!sr) return '';
    if (sr.status !== 'calculated') return `【太阳返照】\n${sr.reason}`;
    const civil = profectionCivilClock(data.input.birth);
    const charts = sr.charts.map((c, idx) => {
      const axes = c.angles.filter((p) => p.id === 'asc' || p.id === 'mc');
      const srAxesInNatal = axes.map((p) => {
        const nh = natalHouseOf(p.longitude);
        const rulerName = classicalRulers[zodiacSignIndex(p.longitude)]?.name;
        const edgeTag = p.id === 'asc' ? solarReturnAscBoundary(p.longitude, natalHouseOf).tag : '';
        const roleTag = `${p.id === 'asc' ? 'ASC' : 'MC'}主${rulerName}${edgeTag}`;
        return nh ? `返照${p.name}落本命第${nh}宫·${roleTag}` : roleTag;
      });
      const axesNote = srAxesInNatal.length ? `（${srAxesInNatal.join('，')}）` : '';
      const time = formatSkyInstant(c.utcDateTime, tzOpts);
      const position = (p: { name: string; longitude: number }) => `${p.name}${fmtLon(p.longitude)}`;
      if (compressExpiredPrevSr && idx === 0) {
        const remaining = nextSrTs - flowRefTs;
        const statusNote = remaining <= 0 ? '已过期前盘' : remaining < 86_400_000 ? '临近换盘·不足一天'
          : `距换盘约${Math.round(remaining / 86_400_000)}天`;
        const coreHits = uniqueFlowAxisContacts(c.natalAspects).filter((a) => a.moving !== 'sun')
          .sort((a, b) => a.deviation - b.deviation).slice(0, 4);
        const hits = coreHits.map((a) => `${a.movingName}${a.label}本命${a.natalName}(${formatOrb(a.deviation, 1)}°)`).join('、');
        return `返照（${statusNote}） ${time}：${axes.map(position).join('；')}${axesNote}；返照对本命核心：${hits || '无'}`;
      }
      const { note } = solarReturnYearBoundary(civil.toWall(parseIsoTimestamp(c.utcDateTime)));
      const warnings = formatAstroChartWarnings(c.warnings);
      const srPointsLines = chunkLines(c.points.map((p) =>
        `${position(p)}${p.house === undefined ? '' : `，第${p.house}宫`}${p.retrograde ? '·逆行' : ''}`), 4);
      const basis = c.houseSystem ? `${formatAstroHouseSystem(c.houseSystem)}宫位${c.houseFallbackReason ? `（${c.houseFallbackReason}）` : ''}` : c.axisDegeneracyReason;
      return [
        `返照 ${time}${note}：${basis}`, srPointsLines,
        `四轴：${c.angles.map(position).join('；')}${axesNote}`,
        '盘内主要相位：', formatAspects(c.internalAspects, ''),
        '返照对本命：', formatAspects(c.natalAspects, '本命', { dropConstantSolarReturnSun: true }),
        ...(warnings.length ? [`星历提醒：${warnings.join('；')}`] : []),
      ].join('\n');
    });
    const previous = sr.previousUtcDateTime ? formatSkyInstant(sr.previousUtcDateTime, tzOpts) : '出生时点附近未找到上一返照';
    const next = sr.nextUtcDateTime ? formatSkyInstant(sr.nextUtcDateTime, tzOpts) : '未找到';
    return `【太阳返照】\n当前周期起点 ${previous}，下次 ${next}；地点为${sr.location.meaning}（纬度${sr.location.latitude}°，经度${sr.location.longitude}°）。\n${charts.join('\n')}`;
  })();
  const rawReturnsBlock = [returns, extendedReturns ? (returns ? extendedReturns : `【未来太阳返照补充】\n${extendedReturns}`) : ''].filter(Boolean).join('\n');
  const relocMatch = /(?:跨国|调动|迁居|移居|外迁|出国|定居|海外|异地)/u.test(semanticQ);
  const returnsBlock = rawReturnsBlock
    ? (rawReturnsBlock.includes('移居/异地年须按实际所在城市重算') && !relocMatch
      ? rawReturnsBlock
      : relocMatch
        ? `${rawReturnsBlock.replace(/\n（注：返照四轴与宫位依计算地经纬度而定[^）]*）/u, '')}\n（迁居/异地推运分界：返照盘行星星座/尊贵度及流年行运相位不随迁居变化；返照ASC/MC与12宫落点则完全取决于计算地经纬度，移居/异地年须按实际所在城市重算四轴与宫位）`
        : `${rawReturnsBlock}\n（注：返照四轴与宫位依计算地经纬度而定，移居/异地年须按实际所在城市重算）`)
    : '';
  const allPeriodEvents = flow.period?.events ?? [];
  const confluenceLine = (() => {
    if (renderOptions?.includePeriod === false || !allPeriodEvents.length || (!profectionLordName && !flow.firdaria)) return '';
    const natalMs = parseIsoTimestamp(data.basis.utcDateTime);
    if (!Number.isFinite(natalMs)) return '';
    const asc = data.angles.find(({ id }) => id === 'asc');
    const hitsByMonth = new Map<string, string[]>();
    for (const e of allPeriodEvents) {
      if (e.utcTimestamp < natalMs) continue;
      // 周期页可跨生日或法达换限，按事件本身的时刻定位，不把参考瞬时的年主套到整页。
      const matches: string[] = [];
      const note = (role: string, lord?: string | null) => {
        if (lord && (e.targetName === lord || e.movingName === lord)) matches.push(role + lord);
      };
      if (profectionLordName && asc) {
        const { years } = calendarProfectionAge(natalMs, e.utcTimestamp, data.input.birth);
        note('小限年主', classicalRulers[profectionPlacement(asc.signIndex, years).signIndex].name);
      }
      if (flow.firdaria) {
        const period = calculateFirdaria(data.basis.utcDateTime, e.utcDateTime, flow.firdaria.dayChart, flow.firdaria.school);
        note('法达主限', period?.majorRuler);
        note('法达副限', period?.subRuler);
      }
      if (!matches.length) continue;
      const ym = e.localDateTime.slice(0, 7);
      const list = hitsByMonth.get(ym) ?? [];
      list.push(`${e.movingName ?? ''}${e.aspectName ?? astroEventLabels[e.kind]}${e.targetName ?? ''}〔${matches.join('、')}〕`);
      hitsByMonth.set(ym, list);
    }
    const topWindows = [...hitsByMonth.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([ym, items]) => `${ym}(引动主星${items.length}次：${[...new Set(items)].slice(0, 2).join('、')})`);
    return topWindows.length ? `\n按本页事件时刻核对主星（每件只计一次）：${topWindows.join('；')}。` : '';
  })();
  const shownPeriodEvents = options?.eventDetail === 'summary' ? allPeriodEvents.slice(0, 20) : allPeriodEvents;
  const period = flow.period && renderOptions?.includePeriod !== false ? `【周期事件】\n${formatSkyInstant(flow.period.page.start, tzOpts)} 至 ${formatSkyInstant(flow.period.page.end, tzOpts)}（不含终点）；${flow.period.page.nextCursor ? `后续游标 ${flow.period.page.nextCursor}` : '本次范围已扫描完毕'}；共 ${allPeriodEvents.length} 项，列出 ${shownPeriodEvents.length} 项。${confluenceLine}\n${shownPeriodEvents.map((e) => `${e.localDateTime} UTC${e.timezone >= 0 ? '+' : ''}${e.timezone} ${astroEventLabels[e.kind]} ${e.movingName ?? ''}${e.targetName ? `→${e.kind === 'transit_aspect' ? '本命' : ''}${e.targetName}` : ''}${e.aspectName ?? ''}${e.sign ? `进入${e.sign}` : ''}${e.house ? `进入第${e.house}宫` : ''}${e.direction ? `（${astroEventDirections[e.direction] ?? e.direction}）` : ''}${e.phase ?? ''}${e.eclipse ? astroEclipseLabels[e.eclipse] ?? e.eclipse : ''}${e.touches?.length ? `；触及本命${e.touches.map((t) => `${t.pointName}${t.aspect}（偏差${formatOrb(t.deviation, 2)}°）`).join('、')}` : ''}`).join('\n') || '本页无所选事件。'}${isDetailedFlow && flow.period.limitations.length ? `\n${flow.period.limitations.join('\n')}` : flow.period.limitations.includes(nodeTurnPrecision) ? `\n${nodeTurnPrecision}` : ''}` : '';
  const { firdaria } = flow;
  const order = firdaria && data.input.flow?.firdariaSchool ? `${firdariaOrderNote(firdaria)}。` : '';
  const firdariaDates = firdaria ? resolveFirdariaDates(data.basis.utcDateTime, firdaria) : null;
  const firdariaDateNote = firdariaDates
    ? `公历区间：主限 ${firdariaDates.majorStartDate}~${firdariaDates.majorEndDate}${firdariaDates.subStartDate && firdariaDates.subEndDate ? `，副限 ${firdariaDates.subStartDate}~${firdariaDates.subEndDate}` : ''}${firdariaDates.nextSubRuler && firdariaDates.nextSubStartDate ? `，下段 ${firdariaDates.nextSubRuler} 自 ${firdariaDates.nextSubStartDate} 起` : ''}。`
    : '';
  const firdariaText = firdaria ? `【古典法达星限】\n${firdaria.summaryText}。${firdariaDateNote}${order}`
    : flow.selected?.includes('firdaria') ? '【古典法达星限】\n参考时刻早于出生或时刻资料无效，未取得主副限。' : '';
  const profectionText = flow.profection
    ? flow.profection.status === 'calculated'
      ? `【年月小限（Profections）】\n${flow.profection.summaryText}`
      : `【年月小限（Profections）】\n${flow.profection.reason}`
    : '';
  const refYmd = (renderOptions?.referenceTime ?? flow.reference.utcDateTime).slice(0, 10);
  const zrText = flow.zodiacalReleasing
    ? flow.zodiacalReleasing.status === 'calculated'
      ? (() => {
          const zr = flow.zodiacalReleasing;
          const sched = zr.schedule;
          const fmtActiveWindow = (label: string, lot: typeof zr.spirit, lotSched?: { activeL1: { signZh: string; startDate: string; endDate: string } | null; activeL2: { signZh: string; startDate: string; endDate: string; isPostBond: boolean } | null }) => {
            if (!lotSched?.activeL1) return '';
            const l2Note = lotSched.activeL2
              ? ` / L2 ${lotSched.activeL2.signZh}(${lotSched.activeL2.startDate}~${lotSched.activeL2.endDate}${lotSched.activeL2.isPostBond ? '·解绑后段' : ''})`
              : '';
            const deeper = lot.activeLevels.filter((lv) => lv.level >= 3)
              .map((lv) => `L${lv.level} ${lv.signZh}(${lv.startDate}~${lv.endDate})`)
              .join(' / ');
            return `\n${label}释放窗口：L1 ${lotSched.activeL1.signZh}(${lotSched.activeL1.startDate}~${lotSched.activeL1.endDate})${l2Note}${deeper ? ` / ${deeper}` : ''}`;
          };
          const afterCount = isDetailedFlow ? 4 : 3;
          const fmtLb = (label: string, events: typeof zr.spirit.loosingOfBondEvents) => {
            if (!events.length) return '';
            const { shown, total } = selectWindowLoosingOfBond(events, refYmd, 1, afterCount);
            const suffix = total > shown.length ? `（全周期共${total}处，列当前参考日前后）` : '';
            return `\n${label}解绑转折（LB）：${shown.map((e) => `${e.lbJumpDate}（${e.l1SignZh}运中由${e.jumpFromSignZh}跃至${e.jumpToSignZh}）`).join('；')}${suffix}`;
          };
          return `【黄道释放（Zodiacal Releasing）】\n${zr.summaryText}` +
            fmtActiveWindow('精神点', zr.spirit, sched?.spirit) +
            fmtActiveWindow('福点', zr.fortune, sched?.fortune) +
            `${zr.spirit.peakSummary.length ? `\n精神点巅峰：${zr.spirit.peakSummary.join('；')}` : ''}` +
            `${zr.fortune.peakSummary.length ? `\n福点巅峰：${zr.fortune.peakSummary.join('；')}` : ''}` +
            fmtLb('精神点', zr.spirit.loosingOfBondEvents) +
            fmtLb('福点', zr.fortune.loosingOfBondEvents);
        })()
      : `【黄道释放（Zodiacal Releasing）】\n${flow.zodiacalReleasing.reason}`
    : '';
  const fmtBand = (label: string, band: { minLon: number; maxLon: number; crossesAntimeridian: boolean } | null) =>
    band ? `${label}带${band.minLon.toFixed(1)}°~${band.maxLon.toFixed(1)}°${band.crossesAntimeridian ? '(跨日界线)' : ''}` : '';
  const acgMentioned = flow.astrocartography
    ? DEFAULT_ACG_CITIES.filter((c) => question.includes(c.nameZh) || question.includes(c.nameZh.replace(/市$/u, '')))
    : [];
  const acgMentionLine = flow.astrocartography && acgMentioned.length
    ? `\n问及城市线距：${acgMentioned.map((c) => {
        const hit = flow.astrocartography!.cityHits.find((h) => h.city === c.nameZh);
        if (hit) return `${c.nameZh}(${hit.hits.slice(0, 3).map((x) => `${x.bodyZh}-${x.angle}距${x.lonDeltaDeg.toFixed(2)}°`).join('、')})`;
        const nearestMc = flow.astrocartography!.bodyLines
          .map((b) => ({ name: `${b.bodyZh}-MC`, d: Math.min(Math.abs(c.lonEast - b.mcLonEast), 360 - Math.abs(c.lonEast - b.mcLonEast)) }))
          .sort((a, b) => a.d - b.d)[0];
        return `${c.nameZh}(未进紧命中带，最近子午线 ${nearestMc ? `${nearestMc.name}距${nearestMc.d.toFixed(1)}°` : '无'})`;
      }).join('；')}`
    : '';
  const acgText = flow.astrocartography
    ? `【星图地理（Astrocartography）】\n${flow.astrocartography.summaryText}\n各星四轴经度（纬带 ${flow.astrocartography.latBand[0]}°–${flow.astrocartography.latBand[1]}°）：${flow.astrocartography.bodyLines.map((b) => `${b.bodyZh}(MC ${b.mcLonEast.toFixed(1)}°/IC ${b.icLonEast.toFixed(1)}°${b.ascBandLonRange ? `/${fmtBand('ASC', b.ascBandLonRange)}` : ''}${b.dscBandLonRange ? `/${fmtBand('DSC', b.dscBandLonRange)}` : ''})`).join('；')}${acgMentionLine}`
    : '';
  const relevantLimits = isDetailedFlow
    ? flow.limitations
    : flow.limitations.filter((line) => /出生地时区|未找到|不足|超出|退化|改用/u.test(line));
  return [`【推运参考】\n${formatAstroReferenceKind(flow.reference.kind)}，${formatSkyInstant(flow.reference.utcDateTime, { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId })}。`, firdariaText, profectionText, zrText, transit, returnsBlock, secondary, tertiary, arc, acgText, period, relevantLimits.length ? `【推运限制】\n${relevantLimits.join('\n')}` : ''].filter(Boolean).join('\n\n');
}
