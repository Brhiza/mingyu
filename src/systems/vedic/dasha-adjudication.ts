import { YOGINI_LORDS } from 'caelus';
import { dashaSubdivisions, visibleVimAntars } from './dasha-intervals';
import { formatCappedList } from '../shared/list-format';
import { timingQuestion } from '../../router-model/question-clean';
import { mentionedYears, normalizeChineseYears, stripBirthYearMentions } from '../../router-model/date-range-parser';
import { isVedicEphemerisYear, VEDIC_EPHEMERIS_RANGE, vedicEphemerisYears } from './ephemeris-range';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { formatSkyInstant } from '../shared/sky-clock';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { computeAuxDashasAtJd, dashaPeriodIso } from './analysis';
import { extendDashaTimeline, formatVimTimeline } from './dashas';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, RASHIS, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, type GrahaKey } from './constants';
import type { VedicChartData } from './gochara-adjudication';
import shadbalaTables from './shadbala-tables.json';

const NATURAL_FRIENDS = shadbalaTables.NATURAL_FRIENDS as Partial<Record<GrahaKey, readonly string[]>>;
const NATURAL_ENEMIES = shadbalaTables.NATURAL_ENEMIES as Partial<Record<GrahaKey, readonly string[]>>;

export function evaluateD9DignityState(g: VedicChartData['grahas'][GrahaKey]) {
  const rule = GRAHA_DIGNITY_RULES[g.key as GrahaKey];
  if (rule.exaltation.sign === g.d9SignIndex) return '曜升' as const;
  if (rule.debilitation.sign === g.d9SignIndex) return '落陷' as const;
  if (rule.ownSigns.includes(g.d9SignIndex)) return '入庙' as const;
  if (g.key !== 'rahu' && g.key !== 'ketu') {
    const signLord = RASHIS[g.d9SignIndex]?.lord;
    if (signLord && NATURAL_FRIENDS[g.key as GrahaKey]?.includes(signLord)) return '友' as const;
    if (signLord && NATURAL_ENEMIES[g.key as GrahaKey]?.includes(signLord)) return '敌' as const;
  }
  return '平' as const;
}

export function describeVedicGrahaRuleRole(data: VedicChartData, g: VedicChartData['grahas'][GrahaKey], compact = false): string {
  if (g.key === 'rahu' || g.key === 'ketu') {
    const targetKey: GrahaKey = g.key;
    const dispKey = RASHIS[g.signIndex].lord;
    const dispZh = GRAHA_NAMES[dispKey].zh;
    const dispRuled = data.houses.filter((h) => h.lordZh === dispZh).map((h) => h.house);
    const conj = Object.values(data.grahas).filter((o) => o.key !== g.key && o.houseD1 === g.houseD1).map((o) => o.zhName);
    const drishti = [...new Set(
      (data.drishtiNetwork ?? [])
        .filter((edge) => edge.from !== 'rahu' && edge.from !== 'ketu' && edge.targetsInHouse.includes(targetKey))
        .map((edge) => edge.fromZh),
    )];
    const drishtiCompact = drishti.length ? `·受${drishti.join('/')}照` : '';
    const drishtiFull = drishti.length ? `，受${drishti.join('、')}直照` : '';
    return compact
      ? `影星代${dispZh}(管${dispRuled.join('/')})${conj.length ? `·合${conj.join('、')}` : ''}${drishtiCompact}`
      : `影星·代落座主${dispZh}(管第${dispRuled.join('/')}宫)${conj.length ? `兼同宫${conj.join('、')}` : ''}${drishtiFull}`;
  }
  const ruled = data.houses.filter((h) => h.lordZh === g.zhName).map((h) => h.house);
  return compact
    ? `管${ruled.length ? ruled.join('/') : '—'}`
    : `管${ruled.length ? ruled.map((h) => `第${h}宫`).join('/') : '—'}`;
}

export function buildVedicDashaAdjudication(
  data: VedicChartData,
  question: string,
  isDetailed: boolean,
  normalizeGrahaName: (raw: unknown) => GrahaKey,
) {
  const timeline = data.dashas.vimshottariTimeline;
  const activeIdx = timeline.findIndex((d) => d.isActive);
  const slicedTimeline = activeIdx < 0
    ? timeline.slice(0, isDetailed ? timeline.length : 4)
    : timeline.slice(
        Math.max(0, activeIdx - (isDetailed ? 1 : 0)),
        Math.min(timeline.length, activeIdx + (isDetailed ? 3 : 2)),
      );
  const vimLines = slicedTimeline
    .map((d) => `- ${d.startYearMonth}–${d.endYearMonth}：${d.lordZh}(${d.years}年)${d.isActive ? '〔当前〕' : ''}`)
    .join('\n');
  const active = data.dashas.active;
  const activeMahaPeriod = timeline.find((d) => d.isActive);
  const refYear = active ? new Date(active.targetUtcDateTime).getUTCFullYear() : new Date(data.gochara.referenceTime).getUTCFullYear();
  const timingText = stripBirthYearMentions(normalizeChineseYears(timingQuestion(question)), refYear);
  // 先按公共四位年解析完整区间，再裁剪星历覆盖；跨界问题不能只剩一个端点。
  const requested = mentionedYears(timingText, { minYear: 1000, maxYear: 2999 });
  const explicitYears = requested.filter(isVedicEphemerisYear);
  const hasNextYear = /明年/u.test(timingText);
  const outsideRange = requested.length > explicitYears.length || (hasNextYear && !isVedicEphemerisYear(refYear + 1));
  const scanStartYear = Math.max(vedicEphemerisYears.minYear, Math.min(refYear - 1, ...explicitYears));
  const scanEndYear = Math.min(vedicEphemerisYears.maxYear, Math.max(refYear + 2, ...explicitYears));
  const antarStartFloor = explicitYears.length || hasNextYear ? Math.min(refYear, ...explicitYears) : scanStartYear;
  const targetYears = [...new Set([...explicitYears, ...(hasNextYear && isVedicEphemerisYear(refYear + 1) ? [refYear + 1] : [])])].sort((a, b) => a - b);
  const futureTargetYears = targetYears.filter((year) => year > refYear);

  const shadowSubNote = (g: VedicChartData['grahas'][GrahaKey] | undefined) => {
    if (!g) return '影星引动';
    const d9s = evaluateD9DignityState(g);
    const lowSb = data.shadbala.ranking.find((e) => e.key === g.key)?.meetsMinimum === false;
    const issues = [
      lowSb ? '六力未达标' : '',
      d9s === '落陷' ? 'D9落陷' : '',
      g.dignityState === 'debilitated' ? '落陷' : '',
      g.isCombust ? '日灼' : '',
    ].filter(Boolean);
    return issues.length ? `影星牵动且${issues.join('/')}` : '影星引动(察落座与照临)';
  };

  const antarWindows: Array<{ startMs: number; endMs: number; mahaZh: string; antarKey: string; antarZh: string }> = [];
  const antarWindowLine = active && activeMahaPeriod
    ? (() => {
        const hits: string[] = [];
        // 排盘时仅延至参考瞬时。远年问期可能越过首轮 120 年制的尾端。
        const periods = timeline.map(({ lord, startJd, endJd }) => ({ lord, start: startJd, end: endJd }));
        const lastMs = Date.UTC(scanEndYear + 1, 0, 1) - 1;
        const extended = extendDashaTimeline(periods, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, timestampToJulianDay(lastMs), lastMs);
        const added = extended === periods ? [] : formatVimTimeline(extended, periods[0].start).slice(periods.length);
        for (const mahaPeriod of [...timeline, ...added]) {
          const mahaStartYear = Number(mahaPeriod.startYearMonth.slice(0, 4));
          const mahaEndYear = Number(mahaPeriod.endYearMonth.slice(0, 4));
          if (mahaEndYear < antarStartFloor || mahaStartYear > scanEndYear) continue;
          const mKey = normalizeGrahaName(mahaPeriod.lord);
          const mGraha = data.grahas[mKey];
          const fullStartJd = mahaPeriod === timeline[0] && typeof data.dashas.firstMahaStartJd === 'number'
            ? data.dashas.firstMahaStartJd
            : mahaPeriod.startJd;
          for (const { lord: subLord, startJd: clampedStart, endJd: nextEnd } of visibleVimAntars(mahaPeriod, fullStartJd)) {
            const { startIso, endIso } = dashaPeriodIso({ lord: subLord, start: clampedStart, end: nextEnd });
            const sY = Number(startIso.slice(0, 4));
            const startMs = Date.parse(startIso);
            const endMs = Date.parse(endIso);
            const eY = new Date(endMs - 1).getUTCFullYear();
            const antarZh = GRAHA_NAMES[subLord].zh;
            if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
              antarWindows.push({ startMs, endMs, mahaZh: mahaPeriod.lordZh, antarKey: subLord, antarZh });
            }
            const isTargetWindow = targetYears.some((year) => year >= sY && year <= eY);
            if (isTargetWindow || (eY >= (targetYears.length ? refYear : scanStartYear) && sY <= Math.min(refYear + 2, scanEndYear))) {
              const isCur = mahaPeriod.isActive && subLord === active.vimshottari.antarKey;
              const g = data.grahas[subLord as GrahaKey];
              const d9s = g ? evaluateD9DignityState(g) : '平';
              const relHouse = mGraha && g && isTargetWindow ? ((g.houseD1 - mGraha.houseD1 + 12) % 12) + 1 : null;
              const isShadowPair = mKey === 'rahu' || mKey === 'ketu' || subLord === 'rahu' || subLord === 'ketu';
              const isMutualNodeAxis = (mKey === 'rahu' && subLord === 'ketu') || (mKey === 'ketu' && subLord === 'rahu');
              const isSubWeak = Boolean(g && (g.dignityState === 'debilitated' || g.isCombust));
              const relTag = relHouse === null ? ''
                : isMutualNodeAxis && relHouse === 7
                  ? '·相对7位轴线对冲(罗计恒冲·变动与执念拉扯)'
                  : isShadowPair && relHouse === 1
                    ? '·相对1位同宫缠缚(食相/影星干涉及情绪波动，非纯顺位)'
                    : ([2, 6, 8, 12].includes(relHouse)
                        ? `·相对${relHouse}位摩擦`
                        : isShadowPair
                          ? `·相对${relHouse}位(${shadowSubNote(g)})`
                          : isSubWeak
                            ? `·相对${relHouse}位宫距尚顺(惟${g?.dignityState === 'debilitated' ? '落陷' : ''}${g?.isCombust ? '日灼' : ''}减力)`
                            : `·相对${relHouse}位顺位`);
              const subNote = g
                ? `(${describeVedicGrahaRuleRole(data, g, true)}·D1第${g.houseD1}宫${g.dignityZh !== '平' ? `·${g.dignityZh}` : ''}${g.isCombust ? '·灼' : ''}${d9s !== '平' ? `·D9${d9s}` : ''}${relTag})`
                : '';
              hits.push(`${startIso}–${endIso} ${mahaPeriod.lordZh}/${antarZh}${isCur ? '〔当前〕' : ''}${subNote}`);
            }
          }
        }
        return hits.length ? `- 指定年与基准附近的大运分运节点（UTC，止点不含）：${hits.join(' → ')}` : '';
      })()
    : '';

  const yoginiLord = (period: string | null) => {
    const lord = period ? YOGINI_LORDS[period as keyof typeof YOGINI_LORDS] : undefined;
    return lord ? GRAHA_NAMES[normalizeGrahaName(lord)].zh : '无';
  };
  const ashtottariSummary = active?.ashtottari.applicable
    ? `${active.ashtottari.maha}／${active.ashtottari.antar}`
    : isDetailed ? '不适用（不满足黑半月昼生/白半月夜生或罗睺条件）' : '';

  const dashaAdjudication = active ? (() => {
    const mKey = normalizeGrahaName(active.vimshottari.mahaKey ?? active.vimshottari.maha);
    const aKey = normalizeGrahaName(active.vimshottari.antarKey ?? active.vimshottari.antar);
    const mGraha = data.grahas[mKey];
    const aGraha = data.grahas[aKey];
    const relHouse = mGraha && aGraha ? ((aGraha.houseD1 - mGraha.houseD1 + 12) % 12) + 1 : null;
    const isShadowPair = mKey === 'rahu' || mKey === 'ketu' || aKey === 'rahu' || aKey === 'ketu';
    const isMutualNodeAxis = (mKey === 'rahu' && aKey === 'ketu') || (mKey === 'ketu' && aKey === 'rahu');
    const isSubWeak = Boolean(aGraha && (aGraha.dignityState === 'debilitated' || aGraha.isCombust));
    const relTag = relHouse === null ? ''
      : isMutualNodeAxis && relHouse === 7
        ? '相对7位轴线对冲(罗计恒冲·变动与执念拉扯)'
        : isShadowPair && relHouse === 1
          ? '相对1位同宫缠缚(食相/影星干涉及情绪波动，非纯顺位)'
          : (relHouse === 6 || relHouse === 8 || relHouse === 2 || relHouse === 12)
            ? `相对${relHouse}位(摩擦变数位)`
            : isShadowPair
              ? `相对${relHouse}位(${shadowSubNote(aGraha)})`
              : isSubWeak
                ? `相对${relHouse}位(宫距尚顺惟主星受克减力)`
                : `相对${relHouse}位(顺畅互助位)`;
    const pKey = normalizeGrahaName(active.vimshottari.pratyantarKey ?? active.vimshottari.pratyantar);
    const pGraha = data.grahas[pKey];
    const apRelHouse = aGraha && pGraha ? ((pGraha.houseD1 - aGraha.houseD1 + 12) % 12) + 1 : null;
    const apTag = apRelHouse === null ? ''
      : (apRelHouse === 6 || apRelHouse === 8 || apRelHouse === 2 || apRelHouse === 12)
        ? `中→小运相对${apRelHouse}位(细部摩擦)`
        : `中→小运相对${apRelHouse}位(顺畅)`;
    return `- 运主定性：大运主${mGraha.zhName}(${describeVedicGrahaRuleRole(data, mGraha)}，D1第${mGraha.houseD1}宫·${mGraha.dignityZh}${mGraha.isCombust ? '·日灼' : ''}) × 中运主${aGraha.zhName}(${describeVedicGrahaRuleRole(data, aGraha)}，D1第${aGraha.houseD1}宫·${aGraha.dignityZh}${aGraha.isCombust ? '·日灼' : ''})${relTag ? `，${relTag}` : ''}${pGraha ? ` × 小运主${pGraha.zhName}(D1第${pGraha.houseD1}宫·${pGraha.dignityZh}${apTag ? `，${apTag}` : ''})` : ''}。`;
  })() : '';

  const antarsInYear = (year: number) => antarWindows.filter((w) =>
    w.endMs > Date.UTC(year, 0, 1) && w.startMs < Date.UTC(year + 1, 0, 1));
  const futureAntarFocus = futureTargetYears.length && antarWindows.length
    ? futureTargetYears.map((ty) => {
        const hits = antarsInYear(ty);
        if (!hits.length) return '';
        const list = hits.map((w) => `[${new Date(w.startMs).toISOString()}, ${new Date(w.endMs).toISOString()}) ${w.mahaZh}/${w.antarZh}`).join(' → ');
        return `- 目标年(${ty}年)主推分运聚焦：${list}（问及${ty}年运势须以此段分运为主轴，勿停留在起盘基准日旧分运）。`;
      }).filter(Boolean).join('\n')
    : '';
  const fmtIsoSpan = (p: { startIso: string; endIso: string } | null | undefined) =>
    p ? `[${p.startIso}, ${p.endIso})` : '';
  const fmtDateSpan = (p: { startIso: string; endIso: string } | null | undefined) =>
    p ? `(${p.startIso.slice(0, 10)}~${p.endIso.slice(0, 10)})` : '';
  const pratyantarUpcoming = active ? (() => {
    const targetSpan = active.vimshottari.antarPeriod;
    const mKey = active.vimshottari.mahaKey;
    const aKey = active.vimshottari.antarKey;
    const mPeriod = timeline.find((d) => d.isActive);
    if (!mPeriod || !targetSpan) return '';
    const fullStartJd = mPeriod === timeline[0] && typeof data.dashas.firstMahaStartJd === 'number'
      ? data.dashas.firstMahaStartJd : mPeriod.startJd;
    const fullParent = { lord: mPeriod.lord, start: fullStartJd, end: mPeriod.endJd };
    const curAntar = [...dashaSubdivisions(fullParent, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS)].find((p) => p.lord === aKey);
    if (!curAntar) return '';
    const refMs = Date.parse(active.targetUtcDateTime);
    const items = [...dashaSubdivisions(curAntar, VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS)]
      .map((p) => {
        const clamped = { ...p, start: Math.max(p.start, mPeriod.startJd) };
        const span = dashaPeriodIso(clamped);
        return { lord: p.lord, ...span, endMs: Date.parse(span.endIso) };
      })
      .filter((p) => Number.isFinite(p.endMs) && p.endMs > refMs);
    if (!items.length) return '';
    const label = formatCappedList(items, isDetailed ? 9 : 4, {
      sep: ' → ',
      unit: '段',
      render: (p) => `${p.startIso.slice(0, 10)}~${p.endIso.slice(0, 10)} ${GRAHA_NAMES[mKey].zh}/${GRAHA_NAMES[aKey].zh}/${GRAHA_NAMES[p.lord].zh}`,
    });
    return `\n- 当前中运内三运（Pratyantardasha）起讫（UTC）：${label}`;
  })() : '';
  const sookshma = active?.vimshottari.sookshma;
  const sookshmaSpan = active?.vimshottari.sookshmaPeriod
    ? fmtIsoSpan(active.vimshottari.sookshmaPeriod)
    : '';
  const activeDashaLine = active
    ? `- 推运起算基准：${formatSkyInstant(active.targetUtcDateTime, { timezone: data.input.birth.timezone, timeZoneId: data.input.birth.timeZoneId })}。当前基准大运${active.vimshottari.maha}${fmtDateSpan(active.vimshottari.mahaPeriod)}｜中运${active.vimshottari.antar}${fmtDateSpan(active.vimshottari.antarPeriod)}｜小运${active.vimshottari.pratyantar}${fmtDateSpan(active.vimshottari.pratyantarPeriod)}${sookshma && sookshma !== '未知' ? `｜微运${sookshma}${isDetailed ? sookshmaSpan : ''}` : ''}。\n${dashaAdjudication}${pratyantarUpcoming}${futureAntarFocus ? `\n${futureAntarFocus}` : ''}${antarWindowLine ? `\n${antarWindowLine}` : ''}`
    : '- 参考时刻无活跃大运记录。';
  const auxTargetLines = active && targetYears.length
    ? targetYears.flatMap((ty) => {
        const natalTs = parseIsoTimestamp(data.basis.utcDateTime);
        const natalJd = timestampToJulianDay(natalTs);
        const yPeriods = new Set<string>(), aPeriods = new Set<string>();
        const limit = Date.UTC(ty + 1, 0, 1);
        // 两套分运各有边界。沿最早的下一个止点推进，止点恰是下一段的起点。
        for (let cursor = Math.max(natalTs, Date.UTC(ty, 0, 1)); cursor < limit;) {
          const auxAt = computeAuxDashasAtJd({
            natalJdUt: natalJd,
            targetJdUt: timestampToJulianDay(cursor),
            afterBirth: true,
            firstYogini: active.yogini.startYogini as Parameters<typeof computeAuxDashasAtJd>[0]['firstYogini'],
            yoginiTimeline: data.dashas.yoginiTimeline as Parameters<typeof computeAuxDashasAtJd>[0]['yoginiTimeline'],
            ashtApplicable: active.ashtottari.applicable,
            ashtStartLord: active.ashtottari.startLord as Parameters<typeof computeAuxDashasAtJd>[0]['ashtStartLord'],
            ashtBalanceYears: active.ashtottari.balanceYears,
          });
          if (!auxAt) break;
          const { yogini, ashtottari } = auxAt;
          let next = limit;
          if (yogini.antarPeriod) {
            yPeriods.add(`${yoginiLord(yogini.maha)}／${yoginiLord(yogini.antar)}${fmtIsoSpan(yogini.antarPeriod)}`);
            next = Math.min(next, Date.parse(yogini.antarPeriod.endIso));
          }
          if (ashtottari.applicable && ashtottari.antarPeriod) {
            aPeriods.add(`${ashtottari.maha}／${ashtottari.antar}${fmtIsoSpan(ashtottari.antarPeriod)}`);
            next = Math.min(next, Date.parse(ashtottari.antarPeriod.endIso));
          }
          if (!(next > cursor)) throw new Error('印占辅运分界未递增，无法确定下一段分运。');
          cursor = next;
        }
        const rows = [
          ...(yPeriods.size ? ['Yogini ' + [...yPeriods].join(' → ')] : []),
          ...(aPeriods.size ? ['Ashtottari ' + [...aPeriods].join(' → ')] : []),
        ];
        return rows.length ? [`  - ${ty}年辅运参考（UTC，列当年相交各分运，起含止不含）：${rows.join('；')}`] : [];
      })
    : [];
  const activeAshtSpan = (active?.ashtottari as { antarPeriod?: { startIso: string; endIso: string } | null } | undefined)?.antarPeriod;
  const activeYoginiSpan = (active?.yogini as { antarPeriod?: { startIso: string; endIso: string } | null } | undefined)?.antarPeriod;
  const auxDashaSection = active
    ? [`- 主辅裁决：以Vimshottari 120年为主轴，Yogini/Ashtottari仅作交叉辅参，不覆写主运定性。\n- 三十六年制（Yogini）基准：${yoginiLord(active.yogini.maha)}／${yoginiLord(active.yogini.antar)}${fmtIsoSpan(activeYoginiSpan)}${ashtottariSummary ? `；一百零八年制（Ashtottari）基准：${ashtottariSummary}${fmtIsoSpan(activeAshtSpan)}` : ''}`, ...auxTargetLines].join('\n')
    : '';
  const targetYearDashaSummary = futureTargetYears.length && antarWindows.length
    ? (() => {
        const ty = futureTargetYears[0]!;
        const hits = antarsInYear(ty).map((w) => `${w.mahaZh}/${w.antarZh}`);
        return hits.length ? `${ty}年主推分运 ${hits.join(' → ')}` : '';
      })()
    : '';

  return {
    activeDashaLine: outsideRange
      ? `- 所问年份超出 UTC ${VEDIC_EPHEMERIS_RANGE} 的部分未推算，以下只列覆盖范围内的问年及基准资料。\n${activeDashaLine}`
      : activeDashaLine,
    vimLines,
    auxDashaSection,
    refYear,
    explicitYears,
    hasNextYear,
    futureTargetYears,
    antarWindows,
    targetYearDashaSummary,
  };
}
