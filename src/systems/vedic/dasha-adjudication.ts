import { VIMSHOTTARI_ORDER, VIMSHOTTARI_YEARS, YOGINI_LORDS } from 'caelus';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { formatPromptInstant, parseIsoTimestamp } from '../shared/fixed-offset-time';
import { computeAuxDashasAtJd, dashaPeriodIso } from './analysis';
import { GRAHA_DIGNITY_RULES, GRAHA_NAMES, RASHIS, type GrahaKey } from './constants';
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
  const explicitYears = [...(question ?? '').matchAll(/\b(19\d{2}|20\d{2})\b/gu)].map((m) => Number(m[1]));
  const hasNextYear = /明年/u.test(question ?? '');
  const scanStartYear = Math.min(refYear - 1, ...(explicitYears.length ? explicitYears : [refYear]));
  const scanEndYear = Math.max(refYear + 2, ...(hasNextYear ? [refYear + 1] : []), ...(explicitYears.length ? explicitYears : [refYear]));
  const antarStartFloor = explicitYears.length || hasNextYear ? refYear : scanStartYear;
  const futureTargetYears = [...new Set([...explicitYears, ...(hasNextYear ? [refYear + 1] : [])].filter((y) => y > refYear))].sort((a, b) => a - b);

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
        for (const mahaPeriod of timeline) {
          const mahaStartYear = Number(mahaPeriod.startYearMonth.slice(0, 4));
          const mahaEndYear = Number(mahaPeriod.endYearMonth.slice(0, 4));
          if (mahaEndYear < antarStartFloor || mahaStartYear > scanEndYear) continue;
          const mKey = normalizeGrahaName(mahaPeriod.lord);
          const mGraha = data.grahas[mKey];
          const startIdx = VIMSHOTTARI_ORDER.indexOf(mahaPeriod.lord as (typeof VIMSHOTTARI_ORDER)[number]);
          const fullStartJd = mahaPeriod === timeline[0] && typeof data.dashas.firstMahaStartJd === 'number'
            ? data.dashas.firstMahaStartJd
            : mahaPeriod.startJd;
          const span = mahaPeriod.endJd - fullStartJd;
          let cumWeight = 0;
          let prevStart = fullStartJd;
          for (let i = 0; i < VIMSHOTTARI_ORDER.length; i++) {
            const subLord = VIMSHOTTARI_ORDER[(startIdx + i) % VIMSHOTTARI_ORDER.length];
            cumWeight += VIMSHOTTARI_YEARS[subLord];
            const nextEnd = i === VIMSHOTTARI_ORDER.length - 1 ? mahaPeriod.endJd : fullStartJd + span * cumWeight / 120;
            if (nextEnd <= mahaPeriod.startJd) {
              prevStart = nextEnd;
              continue;
            }
            const clampedStart = Math.max(prevStart, mahaPeriod.startJd);
            const { startIso, endIso } = dashaPeriodIso({ lord: subLord, start: clampedStart, end: nextEnd });
            const sY = Number(startIso.slice(0, 4));
            const eY = Number(endIso.slice(0, 4));
            const startMs = Date.parse(startIso);
            const endMs = Date.parse(endIso);
            const antarZh = GRAHA_NAMES[subLord].zh;
            if (Number.isFinite(startMs) && Number.isFinite(endMs)) {
              antarWindows.push({ startMs, endMs, mahaZh: mahaPeriod.lordZh, antarKey: subLord, antarZh });
            }
            if (eY >= antarStartFloor && sY <= scanEndYear) {
              const isCur = mahaPeriod.isActive && subLord === active.vimshottari.antarKey;
              const g = data.grahas[subLord as GrahaKey];
              const d9s = g ? evaluateD9DignityState(g) : '平';
              const isTargetWindow = explicitYears.some((y) => y >= sY && y <= eY) || (hasNextYear && refYear + 1 >= sY && refYear + 1 <= eY);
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
              hits.push(`${startIso.slice(0, 7)}–${endIso.slice(0, 7)} ${mahaPeriod.lordZh}/${antarZh}${isCur ? '〔当前〕' : ''}${subNote}`);
            }
            prevStart = nextEnd;
          }
        }
        return hits.length ? `- 当前大运分运节点：${hits.slice(0, 14).join(' → ')}` : '';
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

  const futureAntarFocus = futureTargetYears.length && antarWindows.length
    ? futureTargetYears.map((ty) => {
        const yStart = Date.UTC(ty, 0, 1);
        const yEnd = Date.UTC(ty, 11, 31, 23, 59, 59);
        const hits = antarWindows.filter((w) => w.endMs >= yStart && w.startMs <= yEnd);
        if (!hits.length) return '';
        const list = hits.map((w) => `${new Date(w.startMs).toISOString().slice(0, 7)}–${new Date(w.endMs).toISOString().slice(0, 7)} ${w.mahaZh}/${w.antarZh}`).join(' → ');
        return `- 目标年(${ty}年)主推分运聚焦：${list}（问及${ty}年运势须以此段分运为主轴，勿停留在起盘基准日旧分运）。`;
      }).filter(Boolean).join('\n')
    : '';
  const sookshma = active?.vimshottari.sookshma;
  const sookshmaSpan = active?.vimshottari.sookshmaPeriod
    ? `(${active.vimshottari.sookshmaPeriod.startIso.slice(0, 10)}–${active.vimshottari.sookshmaPeriod.endIso.slice(0, 10)})`
    : '';
  const activeDashaLine = active
    ? `- 推运起算基准：${formatPromptInstant(active.targetUtcDateTime, { timezone: data.input.birth.timezone, timeZoneId: data.input.birth.timeZoneId })}。当前基准大运${active.vimshottari.maha}｜中运${active.vimshottari.antar}｜小运${active.vimshottari.pratyantar}${sookshma && sookshma !== '未知' ? `｜微运${sookshma}${isDetailed ? sookshmaSpan : ''}` : ''}。\n${dashaAdjudication}${futureAntarFocus ? `\n${futureAntarFocus}` : ''}${antarWindowLine ? `\n${antarWindowLine}` : ''}`
    : '- 参考时刻无活跃大运记录。';

  const fmtIsoSpan = (p: { startIso: string; endIso: string } | null | undefined) =>
    p ? `(${p.startIso.slice(0, 7)}–${p.endIso.slice(0, 7)})` : '';
  const auxFutureLines = active && futureTargetYears.length
    ? futureTargetYears.flatMap((ty) => {
        const natalTs = parseIsoTimestamp(data.basis.utcDateTime);
        const natalJd = timestampToJulianDay(natalTs);
        const yPeriods: string[] = [];
        const seenYogini = new Set<string>();
        let aStr = '';
        for (const mIdx of [1, 4, 7, 10]) {
          const sampleJd = timestampToJulianDay(Date.UTC(ty, mIdx, 10, 12));
          if (sampleJd < natalJd) continue;
          const auxAt = computeAuxDashasAtJd({
            natalJdUt: natalJd,
            targetJdUt: sampleJd,
            afterBirth: true,
            firstYogini: active.yogini.startYogini as Parameters<typeof computeAuxDashasAtJd>[0]['firstYogini'],
            yoginiTimeline: data.dashas.yoginiTimeline as Parameters<typeof computeAuxDashasAtJd>[0]['yoginiTimeline'],
            ashtApplicable: active.ashtottari.applicable,
            ashtStartLord: active.ashtottari.startLord as Parameters<typeof computeAuxDashasAtJd>[0]['ashtStartLord'],
            ashtBalanceYears: active.ashtottari.balanceYears,
          });
          if (!auxAt) continue;
          const span = fmtIsoSpan(auxAt.yogini.antarPeriod);
          const yEntry = `${yoginiLord(auxAt.yogini.maha)}／${yoginiLord(auxAt.yogini.antar)}${span}`;
          if (!seenYogini.has(yEntry)) {
            seenYogini.add(yEntry);
            yPeriods.push(yEntry);
          }
          if (mIdx === 7 && auxAt.ashtottari.applicable && auxAt.ashtottari.maha) {
            aStr = `；Ashtottari：${auxAt.ashtottari.maha}／${auxAt.ashtottari.antar}${fmtIsoSpan(auxAt.ashtottari.antarPeriod)}`;
          }
        }
        if (!yPeriods.length) return [];
        return [`  - ${ty}年辅运参考：Yogini ${yPeriods.join(' → ')}${aStr}`];
      })
    : [];
  const activeAshtSpan = (active?.ashtottari as { antarPeriod?: { startIso: string; endIso: string } | null } | undefined)?.antarPeriod;
  const activeYoginiSpan = (active?.yogini as { antarPeriod?: { startIso: string; endIso: string } | null } | undefined)?.antarPeriod;
  const auxDashaSection = active
    ? [`- 主辅裁决：以Vimshottari 120年为主轴，Yogini/Ashtottari仅作交叉辅参，不覆写主运定性。\n- 三十六年制（Yogini）基准：${yoginiLord(active.yogini.maha)}／${yoginiLord(active.yogini.antar)}${fmtIsoSpan(activeYoginiSpan)}${ashtottariSummary ? `；一百零八年制（Ashtottari）基准：${ashtottariSummary}${fmtIsoSpan(activeAshtSpan)}` : ''}`, ...auxFutureLines].join('\n')
    : '';
  const targetYearDashaSummary = futureTargetYears.length && antarWindows.length
    ? (() => {
        const ty = futureTargetYears[0]!;
        const yStart = Date.UTC(ty, 0, 1);
        const yEnd = Date.UTC(ty, 11, 31, 23, 59, 59);
        const hits = antarWindows.filter((w) => w.endMs >= yStart && w.startMs <= yEnd).map((w) => `${w.mahaZh}/${w.antarZh}`);
        return hits.length ? `${ty}年主推分运 ${hits.join(' → ')}` : '';
      })()
    : '';

  return {
    activeDashaLine,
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
