import { resolveSaturnCycleWindow, sharedSigns, vedicTransitYear } from './gochara-events';
import { BAV_RULES, type AshtakavargaRef } from './ashtakavarga';
import { isVedicEphemerisYear } from './ephemeris-range';
import { normalizeDegrees } from '../astronomy/circle-math';
import { formatSkyInstant } from '../shared/sky-clock';
import type { calculateVedicData } from '../vedic';
import { GRAHA_NAMES, RASHIS } from './constants';
import {
  DHAIYA_LABELS,
  SADE_SATI_LABELS,
  TRANSIT_OUTLOOK_LABELS,
  TRANSIT_WEIGHT_LABELS,
  relativeHouse,
  vedicDoubleTransitEvidence,
} from './dosha';

export type VedicChartData = Awaited<ReturnType<typeof calculateVedicData>>;

const KAKSHYA_ORDER: readonly AshtakavargaRef[] = ['saturn', 'jupiter', 'mars', 'sun', 'venus', 'mercury', 'moon', 'lagna'];

function formatCurrentKakshya(data: VedicChartData, key: 'saturn' | 'jupiter', lon: number, signIndex: number): string {
  const degInSign = normalizeDegrees(lon) % 30;
  const slot = Math.min(7, Math.floor(degInSign / 3.75));
  const kakshyaLord = KAKSHYA_ORDER[slot]!;
  const refSign = kakshyaLord === 'lagna' ? data.lagna.signIndex : data.grahas[kakshyaLord].signIndex;
  const houseFromRef = relativeHouse(signIndex, refSign);
  const hasBindu = BAV_RULES[key][kakshyaLord].includes(houseFromRef);
  const lordZh = kakshyaLord === 'lagna' ? '上升' : GRAHA_NAMES[kakshyaLord].zh;
  return `Kakshya:${lordZh}${hasBindu ? '(献1点)' : '(0点)'}`;
}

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
  const doubleTransitEvidence = vedicDoubleTransitEvidence(dasha);
  const dashaEvidence = dasha.lord
    ? `- 大运联动：当前主星为${GRAHA_NAMES[dasha.lord].zh}。${dasha.natalActivation
      ? (dasha.aspectFromJupiter === 1 ? '过境木星与大运主星本命同宫。' : `过境木星以${dasha.aspectFromJupiter}位眼照大运主星本命。`)
      : '未见过境木星照临大运主星本命。'}${dasha.dashaTransitSynergy === 'strong_auspicious' ? '木星月宫与分盘吉点支持较强。' : ''}${dashaVedhaNote}`
    : '';
  const savLabel = (sav: number) => (sav <= 25 ? '弱宫' : sav >= 30 ? '强宫' : '中平');
  const forwardIngressNote = (explicitYears.some((y) => y > refYear) || hasNextYear)
    ? (() => {
        const candidates = futureTargetYears.filter(isVedicEphemerisYear);
        if (!candidates.length) return '- 所问年份超出过境星历范围，不补推换座。';
        // 每个目标年独立建立天体轨迹，远年问题不扫描中间无关年份。
        const covered = candidates.map(y => vedicTransitYear(data, y));
        const omitted = futureTargetYears.filter(year => !covered.some(c => c.year === year));
        const moonSign = data.grahas.moon.signIndex, lagnaSign = data.lagna.signIndex;
        const stamp = (t: number) => new Date(Math.floor(t)).toISOString().slice(0, 19).replace('T', ' ');
        const shani = (si: number) => {
          const moonH = relativeHouse(si, moonSign), lagnaH = relativeHouse(si, lagnaSign);
          return [12, 1, 2].includes(moonH) ? '·SadeSati'
            : moonH === 8 || lagnaH === 8 ? '·AshtamaShani'
            : moonH === 4 || [1, 4, 7, 10].includes(lagnaH) ? '·KantakaShani' : '';
        };
        const hits = covered.flatMap(c => c.ingresses.map(({ at, direction, key, sign: si }) => {
          const moonH = relativeHouse(si, moonSign), lagnaH = relativeHouse(si, lagnaSign);
          if (key === 'rahu') {
            const ki = (si + 6) % 12;
            const verb = direction < 0 ? '逆行移入' : '顺行回入';
            const tag = si === data.grahas.rahu.signIndex ? '【罗计同本命轴星座】' : '';
            return `${stamp(at)}罗睺${verb}${RASHIS[si].zhCN}(月${moonH}/命${lagnaH})·计都${verb}${RASHIS[ki].zhCN}(月${relativeHouse(ki, moonSign)}/命${relativeHouse(ki, lagnaSign)})${tag}`;
          }
          const bav = data.ashtakavarga.bavBySign[key]?.[si];
          const sav = data.ashtakavarga.savByHouse[lagnaH - 1];
          // 换座后的首个 Kakshya，顺行由0°入，逆行由30°下侧入。
          const kakshya = direction < 0 ? '上升' : GRAHA_NAMES.saturn.zh;
          const akTag = sav === undefined ? '' : `·${bav === undefined ? '' : `BAV${bav}/`}SAV${sav}${sav <= 25 ? '弱' : sav >= 30 ? '强' : ''}(Kakshya:${kakshya})`;
          const deb = (key === 'saturn' ? si === 0 : si === 9) ? '·落陷' : '';
          const overlap = antarWindows.find(w => at >= w.startMs && at < w.endMs);
          const tag = overlap ? `·叠${overlap.mahaZh}/${overlap.antarZh}分运` : '';
          return `${stamp(at)}${GRAHA_NAMES[key].zh}${direction < 0 ? '逆行回入' : '进'}${RASHIS[si].zhCN}(月${moonH}/命${lagnaH}${deb}${key === 'saturn' ? shani(si) : ''}${akTag}${tag})`;
        }));
        const near = covered.flatMap(c => c.nodeHits).sort((a, b) => Number(b.exact) - Number(a.exact) || a.at - b.at);
        const nodes = near.slice(0, 4).map(h => h.exact ? `${stamp(h.at)}${h.label}`
          : `${stamp(h.at)}${h.label}（偏差${h.deviation < 0.005 ? '<0.005' : h.deviation.toFixed(3)}°）`);
        const describeDouble = (shared: number[]) => {
          const houses = (sign: number) => shared.map(s => relativeHouse(s, sign)).sort((a, b) => a - b).join('·');
          return shared.length ? `命${houses(lagnaSign)}/月${houses(moonSign)}` : '无双照';
        };
        const segments = covered.map(c => {
          const entries = c.doubleTransit.map(s =>
            `${stamp(s.from).slice(5)}起(土${RASHIS[s.satSign].zhCN}/木${RASHIS[s.jupSign].zhCN}→${describeDouble(s.shared)})`);
          return `- ${c.year}年木土双照（至下次换座或年末）：${entries.join('；')}。`;
        });
        const last = covered.at(-1)!;
        const { saturn: sat, jupiter: jup, rahu } = last.reference;
        const ketu = (rahu + 6) % 12;
        const snapshot = (key: 'saturn' | 'jupiter', si: number) => {
          const lagnaH = relativeHouse(si, lagnaSign);
          const deb = (key === 'saturn' ? si === 0 : si === 9) ? '·落陷' : '';
          return `${GRAHA_NAMES[key].zh}${RASHIS[si].zhCN}(月${relativeHouse(si, moonSign)}/命${lagnaH}${deb}${key === 'saturn' ? shani(si) : ''}·BAV${data.ashtakavarga.bavBySign[key]?.[si]}/SAV${data.ashtakavarga.savByHouse[lagnaH - 1]})`;
        };
        return [
          '- 过境按 UTC，换座及合相由星历分停逆段数值求根，时间显示至秒。双照按木土换座分界。没有精确合相时列同座且偏差≤1.5°的最紧时点。',
          omitted.length ? `- 超出星历范围，未补算${omitted.join('、')}年。` : '',
          hits.length ? `- 目标年换座过境摘要（共${hits.length}条列${Math.min(8, hits.length)}条）：${hits.slice(0, 8).join('；')}。` : '- 目标年未检出木土与罗计换座。',
          ...segments,
          `- ${last.year}年中过境快照：${last.year}-07-15 12:00 UTC，${snapshot('saturn', sat)}、${snapshot('jupiter', jup)}、罗${RASHIS[rahu].zhCN}/计${RASHIS[ketu].zhCN}(命${relativeHouse(rahu, lagnaSign)}/${relativeHouse(ketu, lagnaSign)})；木土双照${describeDouble(sharedSigns(sat, jup))}。`,
          nodes.length ? `- 目标年交点合相或近合（共${near.length}次列${nodes.length}次，精确成相优先）：${nodes.join('、')}。` : '- 目标年未检出罗计同座近合。',
        ].filter(Boolean).join('\n');
      })()
    : '';
  const jupDesc = jupiter.vedhaActive
    ? '原属吉位（受过境阻滞降为调整位）'
    : jupiterOutlook === 'mixed'
      ? '中性磨合位'
      : `为${TRANSIT_OUTLOOK_LABELS[jupiterOutlook]}`;
  const refMs = Date.parse(referenceTime);
  const cycleWindow = Number.isFinite(refMs)
    ? resolveSaturnCycleWindow(
        refMs, data.grahas.moon.signIndex, saturn.signIndex, data.basis.zodiacId,
        Boolean(saturn.sadeSatiPhase), Boolean(saturn.dhaiyaType),
      )
    : null;
  const dipTag = cycleWindow?.hasRetrogradeDip ? '·含逆行暂离' : '';
  const cycleWindowNote = cycleWindow
    ? (cycleWindow.endDate
        ? `（${cycleWindow.label}窗口：${cycleWindow.startDate ?? '1900前'}~${cycleWindow.endDate}${dipTag}）`
        : cycleWindow.startDate
          ? `（${cycleWindow.label}：${cycleWindow.startDate} 起${cycleWindow.endDate === null && (saturn.sadeSatiPhase || saturn.dhaiyaType) ? '，止于2100后' : ''}${dipTag}）`
          : '')
    : (!saturn.sadeSatiPhase && !saturn.dhaiyaType ? '（未来3年内未入七年半期或小土星期）' : '');
  const satKakshya = formatCurrentKakshya(data, 'saturn', saturn.lon, saturn.signIndex);
  const jupKakshya = formatCurrentKakshya(data, 'jupiter', jupiter.lon, jupiter.signIndex);
  const baseSnapshotLines = [
    `参考时刻（排盘基准日快照）：${formatSkyInstant(referenceTime, { timezone: data.input.birth.timezone, timeZoneId: data.input.birth.timeZoneId })}。以下当前过境以${data.partner ? '甲方' : '本命'}月亮与上升为基准${futureTargetYears.length ? `（已按提问年份优先前置未来过境节点与当年年中快照，下方基准日位置仅作对照）` : ''}。`,
    `- 土星：${saturn.signZh}，月亮起第${saturn.houseFromMoon}宫、上升起第${saturn.houseFromLagna}宫。${saturnStage}${cycleWindowNote}。单星吉点 ${saturn.bavBindus}(${TRANSIT_WEIGHT_LABELS[saturn.weight]})、宫位总吉点 ${saturn.savBindus}(${savLabel(saturn.savBindus)})，${satKakshya}。`,
    `- 木星：${jupiter.signZh}，月亮起第${jupiter.houseFromMoon}宫、上升起第${jupiter.houseFromLagna}宫，${jupDesc}。单星吉点 ${jupiter.bavBindus}(${TRANSIT_WEIGHT_LABELS[jupiter.weight]})、宫位总吉点 ${jupiter.savBindus}(${savLabel(jupiter.savBindus)})，${jupKakshya}。${jupiter.vedhaActive ? `第${jupiter.vedhaHouse}宫见${jupiter.vedhaPlanets.map((planet) => GRAHA_NAMES[planet].zh).join('、')}形成过境阻滞。` : ''}`,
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
      }).filter(Boolean).join('｜')}（土日/月水免Vedha）。`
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
