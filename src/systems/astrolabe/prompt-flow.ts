import { formatPromptInstant, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { type FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import { zodiacSignIndex } from '../astronomy/circle-math';
import { WESTERN_SIGNS_ZH } from '../astrology/constants';
import { astroEventLabels, astroEventDirections, astroEclipseLabels } from '../astrology/event-labels';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { formatAstroChartWarnings, formatAstroHouseSystem, formatAstroReferenceKind, } from '../prompt-format';
import type { z } from 'zod';
import type { astrolabeIndependentInput } from '../../schemas/index';
import { findNatalHouseByCusps } from './compact-basics';
import { buildExtendedSolarReturnAnchors, classicalRulers } from './compact-fortune';
import { type Data } from './adjudication';

type Input = z.infer<typeof astrolabeIndependentInput>;

export function renderAstrolabeFlowSection(
  data: Data,
  question: string,
  options: Input['prompt'] | undefined,
  renderOptions: { includePeriod?: boolean; timingMode?: FortuneTimingMode; referenceTime?: string } | undefined,
): string {
  const flow = data.flow;
  if (!flow) return '';
  const isDetailedFlow = Boolean(options?.eventDetail === 'full' || options?.schools?.some((s) => s === 'traditional' || s === 'hellenistic'));
  const tzOpts = { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId };
  const fmtLon = (lon: number) => {
    const idx = zodiacSignIndex(lon);
    return `${WESTERN_SIGNS_ZH[idx]}${(lon - 30 * idx).toFixed(2)}°`;
  };
  const formatAspects = (
    items: Array<{ moving?: string; natal?: string; movingName: string; natalName: string; angle?: number; label: string; deviation: number; phase?: string | null }>,
    target = '本命',
    opts?: { dropConstantSolarReturnSun?: boolean },
  ) => {
    const mirrorDrop = new Set(['desc', 'ic', 'south_node']);
    const seenKeys = new Set<string>();
    const filtered = items
      .filter((item) => {
        if (opts?.dropConstantSolarReturnSun && item.moving === 'sun') return false;
        if (target === '本命' && item.moving === 'sun' && item.natal === 'sun' && (item.angle === 0 || item.label.includes('合'))) return false;
        if (item.natal && mirrorDrop.has(item.natal)) return false;
        if (item.moving && mirrorDrop.has(item.moving)) return false;
        const a = item.moving ?? item.movingName;
        const b = item.natal ?? item.natalName;
        const key = target ? `${a}->${b}:${item.label}` : `${[a, b].sort().join('<->')}:${item.label}`;
        if (seenKeys.has(key)) return false;
        seenKeys.add(key);
        return true;
      })
      .sort((a, b) => a.deviation - b.deviation);
    const limit = isDetailedFlow ? 28 : 22;
    const shown = filtered.slice(0, limit);
    const itemsText = shown.map((item) => {
      const phaseTag = item.phase === 'applying' ? '·入相' : item.phase === 'separating' ? '·出相' : item.phase === 'exact' ? '·正合' : '';
      return `${item.movingName}与${target}${item.natalName}${item.label}（偏差${item.deviation.toFixed(2)}°${phaseTag}）`;
    });
    const tail = filtered.length > shown.length ? `（共${filtered.length}条去重相位，列最紧密${shown.length}条）` : '';
    if (!itemsText.length) return '无符合当前容许度的相位';
    return itemsText.length > 6
      ? `${itemsText.map((t) => `- ${t}`).join('\n')}${tail ? `\n${tail}` : ''}`
      : `${itemsText.join('；')}${tail}`;
  };
  const mirrorDrop = new Set(['desc', 'ic', 'south_node']);
  const chunkLines = (items: string[], size = 4) => {
    const rows: string[] = [];
    for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size).join('；'));
    return rows.join('\n');
  };
  const profectionLordName = flow.profection?.status === 'calculated' ? flow.profection.annual.lordZh : undefined;
  const transitFocusHits = flow.transit
    ? flow.transit.aspects
        .filter((a) => !(a.moving && mirrorDrop.has(a.moving)) && !(a.natal && mirrorDrop.has(a.natal)))
        .filter((a) => a.deviation <= 2 || (profectionLordName && a.natalName === profectionLordName))
        .slice(0, 6)
        .map((a) => `${a.movingName}${a.label}本命${a.natalName}${profectionLordName && a.natalName === profectionLordName ? '(当年小限主)' : ''}(${a.deviation.toFixed(1)}°)`)
    : [];
  const semanticQ = stripNegatedClauses(stripQuestionBackground(question));
  const isMultiYearSnapshot = flow.reference.kind === 'year' || /(?:两年|三年|未来\d*年|多年|中长线)/u.test(semanticQ);
  const transitHeader = isMultiYearSnapshot ? '【行运快照（单瞬时参考，内行星仅映当日/该瞬天象，多年走势见下方外行星扫描）】' : '【行运快照】';
  const transit = flow.transit ? `${transitHeader}\n${chunkLines(flow.transit.points.map((p) => `${p.name}${fmtLon(p.longitude)}，落本命第${p.natalHouse}宫${p.retrograde ? '，逆行' : ''}`), 4)}\n${formatAspects(flow.transit.aspects)}${transitFocusHits.length ? `\n当期紧触发：${transitFocusHits.join('；')}` : ''}` : '';
  const secondary = flow.secondary ? flow.secondary.status === 'calculated' ? `【次限】\n推进瞬时 ${formatPromptInstant(flow.secondary.progressedUtcDateTime, tzOpts)}；\n${chunkLines(flow.secondary.points.map((p) => `${p.name}${fmtLon(p.longitude)}`), 5)}${flow.secondary.angles?.length ? `\n推进四轴：${flow.secondary.angles.map((a) => `${a.name}${fmtLon(a.longitude)}`).join('；')}` : ''}\n${formatAspects(flow.secondary.aspects)}` : `【次限】\n${flow.secondary.reason}` : '';
  const tertiary = flow.tertiary
    ? flow.tertiary.status === 'calculated'
      ? `【三限（1日=1太阴月）】\n推进瞬时 ${formatPromptInstant(flow.tertiary.progressedUtcDateTime, tzOpts)}（已历 ${flow.tertiary.lunarMonthsElapsed.toFixed(2)} 太阴月）；\n${chunkLines(flow.tertiary.points.map((p) => `${p.name}${fmtLon(p.longitude)}`), 5)}${flow.tertiary.angles?.length ? `\n推进四轴：${flow.tertiary.angles.map((a) => `${a.name}${fmtLon(a.longitude)}`).join('；')}` : ''}\n${formatAspects(flow.tertiary.aspects)}`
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
  const returns = flow.solarReturn ? flow.solarReturn.status === 'calculated' ? `【太阳返照】\n当前周期起点 ${flow.solarReturn.previousUtcDateTime ? formatPromptInstant(flow.solarReturn.previousUtcDateTime, tzOpts) : '出生时点附近未找到上一返照'}，下次 ${flow.solarReturn.nextUtcDateTime ? formatPromptInstant(flow.solarReturn.nextUtcDateTime, tzOpts) : '未找到'}；地点为${flow.solarReturn.location.meaning}（纬度${flow.solarReturn.location.latitude}°，经度${flow.solarReturn.location.longitude}°）。\n${flow.solarReturn.charts.map((c, idx) => { const w = formatAstroChartWarnings(c.warnings); const srAxesInNatal = c.angles.filter((p) => p.id === 'asc' || p.id === 'mc').flatMap((p) => { const nh = natalHouseOf(p.longitude); const signIdx = zodiacSignIndex(p.longitude); const rulerName = classicalRulers[signIdx]?.name; const degInSign = ((p.longitude % 30) + 30) % 30; const isNearAscSign = p.id === 'asc' && (degInSign >= 29 || degInSign <= 1); const nhMinus = p.id === 'asc' ? natalHouseOf(((p.longitude - 1) % 360 + 360) % 360) : undefined; const nhPlus = p.id === 'asc' ? natalHouseOf(((p.longitude + 1) % 360 + 360) % 360) : undefined; const crossesNatalHouse = nhMinus !== undefined && nhPlus !== undefined && nhMinus !== nhPlus; const edgeTag = p.id !== 'asc' ? '' : isNearAscSign && crossesNatalHouse ? '·ASC临换座与跨宫边界' : crossesNatalHouse ? '·ASC临跨宫边界' : isNearAscSign ? '·ASC临换座边界(同本命宫内微差换主)' : ''; const roleTag = `${p.id === 'asc' ? 'ASC' : 'MC'}主${rulerName}${edgeTag}`; return [nh ? `返照${p.name}落本命第${nh}宫·${roleTag}` : roleTag]; }); const srWallTs = Date.parse(c.utcDateTime) + data.basis.timezone * 3_600_000; const srYear = Number.isFinite(srWallTs) ? new Date(srWallTs).getUTCFullYear() : 0; const daysLeftInSrYear = srYear ? Math.max(1, Math.round((Date.UTC(srYear + 1, 0, 1) - srWallTs) / 86_400_000)) : 365; const srGovernsNextTag = srYear && daysLeftInSrYear < 45 ? `（主辖${srYear + 1}年全年主段，约占90%）` : ''; if (compressExpiredPrevSr && idx === 0) { const daysDelta = Math.round((nextSrTs - flowRefTs) / 86_400_000); const statusNote = daysDelta <= 0 ? '已过期前盘' : `临近换盘·将于${daysDelta}天后切换`; const srMirrorDrop = new Set(['desc', 'ic', 'south_node']); const coreHits = c.natalAspects.filter((a) => a.moving !== 'sun' && !(a.moving && srMirrorDrop.has(a.moving)) && !(a.natal && srMirrorDrop.has(a.natal))).sort((a, b) => a.deviation - b.deviation).slice(0, 4); return `返照（${statusNote}） ${formatPromptInstant(c.utcDateTime, tzOpts)}：${c.angles.filter((p) => p.id === 'asc' || p.id === 'mc').map((p) => `${p.name}${fmtLon(p.longitude)}`).join('；')}${srAxesInNatal.length ? `（${srAxesInNatal.join('，')}）` : ''}；返照对本命核心：${coreHits.map((a) => `${a.movingName}${a.label}本命${a.natalName}(${a.deviation.toFixed(1)}°)`).join('、') || '无'}`; } const srPointsLines = chunkLines(c.points.map((p) => `${p.name}${fmtLon(p.longitude)}${p.house === undefined ? '' : `，第${p.house}宫`}${p.retrograde ? '·逆行' : ''}`), 4); return `返照 ${formatPromptInstant(c.utcDateTime, tzOpts)}${srGovernsNextTag}：${c.houseSystem ? `${formatAstroHouseSystem(c.houseSystem)}宫位${c.houseFallbackReason ? `（${c.houseFallbackReason}）` : ''}` : c.axisDegeneracyReason}\n${srPointsLines}\n四轴：${c.angles.map((p) => `${p.name}${fmtLon(p.longitude)}`).join('；')}${srAxesInNatal.length ? `（${srAxesInNatal.join('，')}）` : ''}\n盘内主要相位：\n${formatAspects(c.internalAspects, '')}\n返照对本命：\n${formatAspects(c.natalAspects, '本命', { dropConstantSolarReturnSun: true })}${w.length ? `\n星历提醒：${w.join('；')}` : ''}`; }).join('\n')}` : `【太阳返照】\n${flow.solarReturn.reason}` : '';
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
    if (!allPeriodEvents.length) return '';
    const activeLords = new Set<string>();
    if (profectionLordName) activeLords.add(profectionLordName);
    const firdariaMajor = (flow.firdaria as { current?: { major?: { planetZh?: string }; minor?: { planetZh?: string } } } | undefined)?.current;
    if (firdariaMajor?.major?.planetZh) activeLords.add(firdariaMajor.major.planetZh);
    if (firdariaMajor?.minor?.planetZh) activeLords.add(firdariaMajor.minor.planetZh);
    if (!activeLords.size) return '';
    const hitsByMonth = new Map<string, string[]>();
    for (const e of allPeriodEvents) {
      const hitTarget = e.targetName && activeLords.has(e.targetName);
      const hitMoving = e.movingName && activeLords.has(e.movingName);
      if (!hitTarget && !hitMoving) continue;
      const ym = e.localDateTime.slice(0, 7);
      const list = hitsByMonth.get(ym) ?? [];
      list.push(`${e.movingName ?? ''}${e.aspectName ?? e.kind}${e.targetName ?? ''}`);
      hitsByMonth.set(ym, list);
    }
    const topWindows = [...hitsByMonth.entries()]
      .sort((a, b) => b[1].length - a[1].length || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([ym, items]) => `${ym}(引动主星${items.length}次：${[...new Set(items)].slice(0, 2).join('、')})`);
    return topWindows.length ? `\n跨技法交汇高激活窗（小限/法达主星共鸣）：${topWindows.join('；')}。` : '';
  })();
  const shownPeriodEvents = options?.eventDetail === 'summary' ? allPeriodEvents.slice(0, 20) : allPeriodEvents;
  const period = flow.period && renderOptions?.includePeriod !== false ? `【周期事件】\n${formatPromptInstant(flow.period.page.start, tzOpts)} 至 ${formatPromptInstant(flow.period.page.end, tzOpts)}（不含终点）；${flow.period.page.nextCursor ? `后续游标 ${flow.period.page.nextCursor}` : '本次范围已扫描完毕'}；共 ${allPeriodEvents.length} 项，列出 ${shownPeriodEvents.length} 项。${confluenceLine}\n${shownPeriodEvents.map((e) => `${e.localDateTime} UTC${e.timezone >= 0 ? '+' : ''}${e.timezone} ${astroEventLabels[e.kind]} ${e.movingName ?? ''}${e.targetName ? `→${e.kind === 'transit_aspect' ? '本命' : ''}${e.targetName}` : ''}${e.aspectName ?? ''}${e.sign ? `进入${e.sign}` : ''}${e.house ? `进入第${e.house}宫` : ''}${e.direction ? `（${astroEventDirections[e.direction] ?? e.direction}）` : ''}${e.phase ?? ''}${e.eclipse ? astroEclipseLabels[e.eclipse] ?? e.eclipse : ''}${e.touches?.length ? `；触及本命${e.touches.map((t) => `${t.pointName}${t.aspect}（偏差${t.deviation.toFixed(2)}°）`).join('、')}` : ''}`).join('\n') || '本页无所选事件。'}${isDetailedFlow && flow.period.limitations.length ? `\n${flow.period.limitations.join('\n')}` : ''}` : '';
  const { firdaria } = flow;
  const firdariaText = firdaria ? `【古典法达星限】\n${firdaria.summaryText}。` : '';
  const profectionText = flow.profection
    ? flow.profection.status === 'calculated'
      ? `【年月小限（Profections）】\n${flow.profection.summaryText}`
      : `【年月小限（Profections）】\n${flow.profection.reason}`
    : '';
  const zrText = flow.zodiacalReleasing
    ? flow.zodiacalReleasing.status === 'calculated'
      ? (() => {
          const zr = flow.zodiacalReleasing;
          const sched = zr.schedule;
          const fmtActiveWindow = (label: string, lotSched?: { activeL1: { signZh: string; startDate: string; endDate: string } | null; activeL2: { signZh: string; startDate: string; endDate: string; isPostBond: boolean } | null }) => {
            if (!lotSched?.activeL1) return '';
            const l2Note = lotSched.activeL2
              ? ` / L2 ${lotSched.activeL2.signZh}(${lotSched.activeL2.startDate}~${lotSched.activeL2.endDate}${lotSched.activeL2.isPostBond ? '·解绑后段' : ''})`
              : '';
            return `\n${label}释放窗口：L1 ${lotSched.activeL1.signZh}(${lotSched.activeL1.startDate}~${lotSched.activeL1.endDate})${l2Note}`;
          };
          const lbLimit = isDetailedFlow ? 6 : 3;
          const spiritLb = zr.spirit.loosingOfBondEvents.length
            ? `\n精神点解绑转折（LB）：${zr.spirit.loosingOfBondEvents.slice(0, lbLimit).map((e) => `${e.lbJumpDate}（${e.l1SignZh}运中由${e.jumpFromSignZh}跃至${e.jumpToSignZh}）`).join('；')}`
            : '';
          const fortuneLb = zr.fortune.loosingOfBondEvents.length
            ? `\n福点解绑转折（LB）：${zr.fortune.loosingOfBondEvents.slice(0, lbLimit).map((e) => `${e.lbJumpDate}（${e.l1SignZh}运中由${e.jumpFromSignZh}跃至${e.jumpToSignZh}）`).join('；')}`
            : '';
          return `【黄道释放（Zodiacal Releasing）】\n${zr.summaryText}` +
            fmtActiveWindow('精神点', sched?.spirit) +
            fmtActiveWindow('福点', sched?.fortune) +
            `${zr.spirit.peakSummary.length ? `\n精神点巅峰：${zr.spirit.peakSummary.join('；')}` : ''}` +
            `${zr.fortune.peakSummary.length ? `\n福点巅峰：${zr.fortune.peakSummary.join('；')}` : ''}` +
            spiritLb +
            fortuneLb;
        })()
      : `【黄道释放（Zodiacal Releasing）】\n${flow.zodiacalReleasing.reason}`
    : '';
  const acgText = flow.astrocartography
    ? `【星图地理（Astrocartography）】\n${flow.astrocartography.summaryText}\n各星天顶/天底经度：${flow.astrocartography.bodyLines.map((b) => `${b.bodyZh}(MC ${b.mcLonEast}°/IC ${b.icLonEast}°)`).join('；')}`
    : '';
  const relevantLimits = isDetailedFlow
    ? flow.limitations
    : flow.limitations.filter((line) => /出生地时区|未找到|不足|超出|退化|改用/u.test(line));
  return [`【推运参考】\n${formatAstroReferenceKind(flow.reference.kind)}，${formatPromptInstant(flow.reference.utcDateTime, { timezone: data.basis.timezone, timeZoneId: data.input.birth.timeZoneId })}。`, firdariaText, profectionText, zrText, transit, returnsBlock, secondary, tertiary, arc, acgText, period, relevantLimits.length ? `【推运限制】\n${relevantLimits.join('\n')}` : ''].filter(Boolean).join('\n\n');
}
