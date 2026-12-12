import { embeddedEphemeris } from '../astrology/ephemeris';
import { zodiacSignIndex } from '../astronomy/circle-math';
import { timestampToJulianDay } from '../astronomy/ephemeris';
import { formatPromptInstant } from '../shared/fixed-offset-time';
import type { calculateVedicData } from '../vedic';
import { GRAHA_NAMES, RASHIS } from './constants';
import {
  DHAIYA_LABELS,
  SADE_SATI_LABELS,
  TRANSIT_OUTLOOK_LABELS,
  TRANSIT_WEIGHT_LABELS,
  relativeHouse,
} from './dosha';

export type VedicChartData = Awaited<ReturnType<typeof calculateVedicData>>;

export function buildVedicGocharaSection(
  data: VedicChartData,
  refYear: number,
  explicitYears: readonly number[],
  hasNextYear: boolean,
  futureTargetYears: readonly number[],
  antarWindows: ReadonlyArray<{ startMs: number; endMs: number; mahaZh: string; antarKey: string; antarZh: string }>,
): string {
  const { referenceTime, saturn, jupiter, dasha } = data.gochara;
  const isLagKantaka = saturn.houseFromLagna === 1 || saturn.houseFromLagna === 4 || saturn.houseFromLagna === 7 || saturn.houseFromLagna === 10;
  const isLagAshtama = saturn.houseFromLagna === 8;
  const saturnStage = saturn.sadeSatiPhase ? `土星七年半期${SADE_SATI_LABELS[saturn.sadeSatiPhase]}`
    : saturn.dhaiyaType ? DHAIYA_LABELS[saturn.dhaiyaType]
      : isLagKantaka ? `未处于月亮起七年半/小土星期，惟自上升起第${saturn.houseFromLagna}宫涉KantakaShani（四正土煞）`
        : isLagAshtama ? '未处于月亮起七年半/小土星期，惟自上升起第8宫涉AshtamaShani（八宫土煞）'
          : '未处于七年半期或小土星期';
  const jupiterOutlook = jupiter.effectiveOutlook;
  const dashaVedhaNote = jupiter.vedhaActive && dasha.dashaTransitSynergy !== 'none'
    ? '木星阻滞削弱大运联动。'
    : '';
  const doubleTransitEvidence = dasha.doubleTransitTargets ? [
    ...(dasha.doubleTransitTargets.maha?.active ? [`大运主星${GRAHA_NAMES[dasha.doubleTransitTargets.maha.lord].zh}`] : []),
    ...(dasha.doubleTransitTargets.antar?.active ? [`分运主星${GRAHA_NAMES[dasha.doubleTransitTargets.antar.lord].zh}`] : []),
    ...dasha.doubleTransitTargets.houses.filter(({ active }) => active).map(({ house }) => `本命第${house}宫`),
  ] : [];
  const dashaEvidence = dasha.lord
    ? `- 大运联动：当前主星为${GRAHA_NAMES[dasha.lord].zh}。${dasha.natalActivation
      ? (dasha.aspectFromJupiter === 1 ? '过境木星与大运主星本命同宫。' : `过境木星以${dasha.aspectFromJupiter}位眼照大运主星本命。`)
      : '未见过境木星照临大运主星本命。'}${dasha.dashaTransitSynergy === 'strong_auspicious' ? '木星月宫与分盘吉点支持较强。' : ''}${dashaVedhaNote}`
    : '';
  const savLabel = (sav: number) => (sav <= 25 ? '弱宫' : sav >= 30 ? '强宫' : '中平');
  const forwardIngressNote = (explicitYears.some((y) => y > refYear) || hasNextYear)
    ? (() => {
        const targetEnd = Math.min(2099, Math.max(refYear + 1, ...explicitYears));
        const startTs = Date.parse(referenceTime);
        const endTs = Date.UTC(targetEnd, 11, 31, 12);
        if (!Number.isFinite(startTs) || endTs <= startTs) return '';
        const zodiac = data.basis.zodiacId;
        const nodeBody = data.basis.nodeModel === 'mean' ? 'mean_node' : 'true_node';
        const moonSign = data.grahas.moon.signIndex;
        const lagnaSign = data.lagna.signIndex;
        const bodies = [
          { key: 'saturn' as const, body: 'saturn' as const, label: '土星' },
          { key: 'jupiter' as const, body: 'jupiter' as const, label: '木星' },
          { key: 'rahu' as const, body: nodeBody, label: '罗睺/计都' },
        ];
        const curSigns = new Map(bodies.map((b) => [b.key, zodiacSignIndex(embeddedEphemeris.longitude(b.body, timestampToJulianDay(startTs), { zodiac }))]));
        const ingresses: string[] = [];
        for (let t = startTs + 15 * 86_400_000; t <= endTs; t += 15 * 86_400_000) {
          const jd = timestampToJulianDay(t);
          for (const b of bodies) {
            const si = zodiacSignIndex(embeddedEphemeris.longitude(b.body, jd, { zodiac }));
            const prevSi = curSigns.get(b.key);
            if (prevSi !== undefined && si !== prevSi) {
              curSigns.set(b.key, si);
              let lo = t - 15 * 86_400_000;
              let hi = t;
              for (let s = 0; s < 7; s++) {
                const mid = (lo + hi) / 2;
                const mSi = zodiacSignIndex(embeddedEphemeris.longitude(b.body, timestampToJulianDay(mid), { zodiac }));
                if (mSi === prevSi) lo = mid;
                else hi = mid;
              }
              const ym = new Date(hi).toISOString().slice(0, 7);
              const signStep = (si - prevSi + 12) % 12;
              if (b.key === 'rahu') {
                const verb = signStep === 11 ? '逆行移入' : signStep === 1 ? '顺行回入' : '移入';
                const ki = (si + 6) % 12;
                const returnTag = si === data.grahas.rahu.signIndex ? '【罗计回归本命轴线】' : '';
                ingresses.push(`${ym}罗睺${verb}${RASHIS[si].zhCN}(月${relativeHouse(si, moonSign)}/命${relativeHouse(si, lagnaSign)})·计都${verb}${RASHIS[ki].zhCN}(月${relativeHouse(ki, moonSign)}/命${relativeHouse(ki, lagnaSign)})${returnTag}`);
              } else {
                const verb = signStep === 11 ? '逆行回入' : '进';
                const moonH = relativeHouse(si, moonSign);
                const lagnaH = relativeHouse(si, lagnaSign);
                const bav = data.ashtakavarga.bavBySign[b.key]?.[si];
                const sav = data.ashtakavarga.savByHouse[lagnaH - 1];
                const KAKSHYA_LORDS = ['saturn', 'jupiter', 'mars', 'sun', 'venus', 'mercury', 'moon', 'asc'] as const;
                const exactDeg = ((embeddedEphemeris.longitude(b.body, timestampToJulianDay(hi), { zodiac }) % 30) + 30) % 30;
                const kakshyaLord = KAKSHYA_LORDS[Math.min(7, Math.floor(exactDeg / 3.75))]!;
                const kakshyaName = kakshyaLord === 'asc' ? '上升' : GRAHA_NAMES[kakshyaLord].zh;
                const akTag = sav !== undefined
                  ? `·${bav !== undefined ? `BAV${bav}/` : ''}SAV${sav}${sav <= 25 ? '弱' : sav >= 30 ? '强' : ''}(Kakshya:${kakshyaName})`
                  : '';
                const debTag = (b.key === 'saturn' && si === 0) || (b.key === 'jupiter' && si === 9) ? '·落陷' : '';
                const shaniTag = b.key === 'saturn'
                  ? ([12, 1, 2].includes(moonH) ? '·SadeSati' : (moonH === 8 || lagnaH === 8) ? '·AshtamaShani' : (moonH === 4 || [1, 4, 7, 10].includes(lagnaH)) ? '·KantakaShani' : '')
                  : '';
                const overlap = antarWindows.find((w) => hi >= w.startMs && hi < w.endMs);
                const overlapTag = overlap ? `·叠${overlap.mahaZh}/${overlap.antarZh}分运` : '';
                ingresses.push(`${ym}${b.label}${verb}${RASHIS[si].zhCN}(月${moonH}/命${lagnaH}${debTag}${shaniTag}${akTag}${overlapTag})`);
              }
            }
          }
        }
        const nodeExactHits: string[] = [];
        const natalNodeTargets = (['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const).map((k) => ({
          k,
          name: GRAHA_NAMES[k].zh,
          sign: data.grahas[k].signIndex,
          lon: data.grahas[k].signIndex * 30 + data.grahas[k].signDeg,
        }));
        const nodeSeen = new Set<string>();
        for (const ty of futureTargetYears) {
          const yStart = Date.UTC(ty, 0, 15, 12);
          const yEnd = Date.UTC(ty, 11, 20, 12);
          for (let t = Math.max(startTs, yStart); t <= yEnd; t += 15 * 86_400_000) {
            const rLon = embeddedEphemeris.longitude(nodeBody, timestampToJulianDay(t), { zodiac });
            const kLon = (rLon + 180) % 360;
            const ym = new Date(t).toISOString().slice(0, 7);
            for (const [nLabel, nLon] of [['罗', rLon], ['计', kLon]] as const) {
              const nSign = zodiacSignIndex(nLon);
              for (const nt of natalNodeTargets) {
                if (nt.sign !== nSign) continue;
                const diff = Math.abs(((nLon - nt.lon + 540) % 360) - 180);
                if (diff <= 1.5 && !nodeSeen.has(`${ty}:${nLabel}:${nt.k}`)) {
                  nodeSeen.add(`${ty}:${nLabel}:${nt.k}`);
                  nodeExactHits.push(`${ym}${nLabel}合本命${nt.name}`);
                }
              }
            }
          }
        }
        const midTargetTs = Date.UTC(targetEnd, 6, 15, 12);
        let midSnapshot = '';
        if (targetEnd > refYear && midTargetTs > startTs) {
          const midJd = timestampToJulianDay(midTargetTs);
          const midSat = zodiacSignIndex(embeddedEphemeris.longitude('saturn', midJd, { zodiac }));
          const midJup = zodiacSignIndex(embeddedEphemeris.longitude('jupiter', midJd, { zodiac }));
          const midRahu = zodiacSignIndex(embeddedEphemeris.longitude(nodeBody, midJd, { zodiac }));
          const midKetu = (midRahu + 6) % 12;
          const midSatLagnaH = relativeHouse(midSat, lagnaSign);
          const midJupLagnaH = relativeHouse(midJup, lagnaSign);
          const satBav = data.ashtakavarga.bavBySign.saturn?.[midSat];
          const satSav = data.ashtakavarga.savByHouse[midSatLagnaH - 1];
          const jupBav = data.ashtakavarga.bavBySign.jupiter?.[midJup];
          const jupSav = data.ashtakavarga.savByHouse[midJupLagnaH - 1];
          const satAsp = new Set([0, 2, 6, 9].map((d) => (midSat + d) % 12));
          const jupAsp = new Set([0, 4, 6, 8].map((d) => (midJup + d) % 12));
          const dtLagna = [...satAsp].filter((s) => jupAsp.has(s)).map((s) => `命${relativeHouse(s, lagnaSign)}`).sort();
          const dtMoon = [...satAsp].filter((s) => jupAsp.has(s)).map((s) => `月${relativeHouse(s, moonSign)}`).sort();
          const dtSegments: Array<{ startM: number; endM: number; satSign: number; jupSign: number }> = [];
          for (let m = 0; m < 12; m++) {
            const mt = Date.UTC(targetEnd, m, 15, 12);
            if (mt < startTs) continue;
            const mJd = timestampToJulianDay(mt);
            const mSat = zodiacSignIndex(embeddedEphemeris.longitude('saturn', mJd, { zodiac }));
            const mJup = zodiacSignIndex(embeddedEphemeris.longitude('jupiter', mJd, { zodiac }));
            const last = dtSegments.at(-1);
            if (last && last.satSign === mSat && last.jupSign === mJup) {
              last.endM = m + 1;
            } else {
              dtSegments.push({ startM: m + 1, endM: m + 1, satSign: mSat, jupSign: mJup });
            }
          }
          const dtWindowText = dtSegments.map((seg) => {
            const sAsp = new Set([0, 2, 6, 9].map((d) => (seg.satSign + d) % 12));
            const jAsp = new Set([0, 4, 6, 8].map((d) => (seg.jupSign + d) % 12));
            const shared = [...sAsp].filter((s) => jAsp.has(s));
            const lagnaHits = shared.map((s) => relativeHouse(s, lagnaSign)).sort((a, b) => a - b);
            const moonHits = shared.map((s) => relativeHouse(s, moonSign)).sort((a, b) => a - b);
            const span = seg.startM === seg.endM ? `${seg.endM}月` : `${seg.startM}-${seg.endM}月`;
            return `${span}(土${RASHIS[seg.satSign].zhCN}/木${RASHIS[seg.jupSign].zhCN}→${shared.length ? `命${lagnaHits.join('·')}/月${moonHits.join('·')}` : '无双照'})`;
          }).join('；');
          const midSatMoonH = relativeHouse(midSat, moonSign);
          const midSatShani = [12, 1, 2].includes(midSatMoonH)
            ? '·SadeSati'
            : (midSatMoonH === 8 || midSatLagnaH === 8)
              ? '·AshtamaShani'
              : (midSatMoonH === 4 || [1, 4, 7, 10].includes(midSatLagnaH))
                ? '·KantakaShani'
                : '';
          midSnapshot = `\n- ${targetEnd}年中过境快照：${targetEnd}-07-15，土${RASHIS[midSat].zhCN}(月${midSatMoonH}/命${midSatLagnaH}${midSat === 0 ? '·落陷' : ''}${midSatShani}·BAV${satBav}/SAV${satSav})、木${RASHIS[midJup].zhCN}(月${relativeHouse(midJup, moonSign)}/命${midJupLagnaH}${midJup === 9 ? '·落陷' : ''}·BAV${jupBav}/SAV${jupSav})、罗${RASHIS[midRahu].zhCN}/计${RASHIS[midKetu].zhCN}(命${relativeHouse(midRahu, lagnaSign)}/${relativeHouse(midKetu, lagnaSign)})；木土双照${[...dtLagna, ...dtMoon].join('/') || '无'}。${dtWindowText ? `\n- ${targetEnd}年木土双照窗口：${dtWindowText}。` : ''}`;
        }
        const nodeExactLine = nodeExactHits.length ? `\n- 目标年交点精确合本命：${nodeExactHits.slice(0, 4).join('、')}。` : '';
        return `${ingresses.length ? `- 未来换座过境摘要：${ingresses.slice(0, 8).join('；')}。` : ''}${midSnapshot}${nodeExactLine}`;
      })()
    : '';
  const jupDesc = jupiter.vedhaActive
    ? '原属吉位（受过境阻滞降为调整位）'
    : jupiterOutlook === 'mixed'
      ? '中性磨合位'
      : `为${TRANSIT_OUTLOOK_LABELS[jupiterOutlook]}`;
  const baseSnapshotLines = [
    `参考时刻（排盘基准日快照）：${formatPromptInstant(referenceTime, { timezone: data.input.birth.timezone, timeZoneId: data.input.birth.timeZoneId })}。以下当前过境以${data.partner ? '甲方' : '本命'}月亮与上升为基准${futureTargetYears.length ? `（已按提问年份优先前置未来过境节点与当年年中快照，下方基准日位置仅作对照）` : ''}。`,
    `- 土星：${saturn.signZh}，月亮起第${saturn.houseFromMoon}宫、上升起第${saturn.houseFromLagna}宫。${saturnStage}。单星吉点 ${saturn.bavBindus}(${TRANSIT_WEIGHT_LABELS[saturn.weight]})、宫位总吉点 ${saturn.savBindus}(${savLabel(saturn.savBindus)})。`,
    `- 木星：${jupiter.signZh}，月亮起第${jupiter.houseFromMoon}宫、上升起第${jupiter.houseFromLagna}宫，${jupDesc}。单星吉点 ${jupiter.bavBindus}(${TRANSIT_WEIGHT_LABELS[jupiter.weight]})、宫位总吉点 ${jupiter.savBindus}(${savLabel(jupiter.savBindus)})。${jupiter.vedhaActive ? `第${jupiter.vedhaHouse}宫见${jupiter.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}形成过境阻滞。` : ''}`,
    dashaEvidence,
    doubleTransitEvidence.length ? `- 双重过境：土星与木星同时照临${doubleTransitEvidence.join('、')}。` : '',
    saturn.vedhaActive ? `- 土星${saturn.vedhaKind === 'reverse' ? '反向阻滞' : '过境阻滞'}：月亮起第${saturn.vedhaHouse}宫见${saturn.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}。` : '',
    data.gochara.nodes
      ? `- 罗睺／计都轴：罗睺${RASHIS[data.gochara.nodes.rahu.signIndex].zhCN}、计都${RASHIS[data.gochara.nodes.ketu.signIndex].zhCN}，月亮起第${data.gochara.nodes.rahu.houseFromMoon}／${data.gochara.nodes.ketu.houseFromMoon}宫，上升起第${data.gochara.nodes.rahu.houseFromLagna}／${data.gochara.nodes.ketu.houseFromLagna}宫。`
      : '',
  ];
  const allPlanetsVedhaLine = data.gochara.planets
    ? `- 全九曜月宫过境Vedha：${(['sun', 'moon', 'mars', 'mercury', 'jupiter', 'venus', 'saturn', 'rahu', 'ketu'] as const).map((k) => {
        const p = data.gochara.planets[k];
        if (!p) return '';
        const shortName = k === 'sun' ? '日' : p.zhName[0]!;
        const status = p.isBeneficFromMoon
          ? (p.vedhaActive ? `吉受${p.vedhaPlanets.map((vp) => GRAHA_NAMES[vp].zh).join('·')}阻${p.vedhaHouse}宫` : '吉')
          : '平';
        return `${shortName}${p.houseFromMoon}(${status})`;
      }).filter(Boolean).join('｜')}（日月/土日/月水免Vedha）。`
    : '';
  return (futureTargetYears.length && forwardIngressNote
    ? [
        forwardIngressNote,
        `参考日基准(${referenceTime.slice(0, 10)})：土${saturn.signZh}(月${saturn.houseFromMoon}/命${saturn.houseFromLagna})、木${jupiter.signZh}(月${jupiter.houseFromMoon}/命${jupiter.houseFromLagna})${data.gochara.nodes ? `、罗${RASHIS[data.gochara.nodes.rahu.signIndex].zhCN}/计${RASHIS[data.gochara.nodes.ketu.signIndex].zhCN}` : ''}；${saturnStage}。`,
        allPlanetsVedhaLine,
      ]
    : [...baseSnapshotLines, allPlanetsVedhaLine, forwardIngressNote]
  ).filter(Boolean).join('\n');
}
