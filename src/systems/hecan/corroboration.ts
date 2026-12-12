import { asArr, asNum, asRec, asStr, field, records } from './read-chart';
import { bulletList } from '../shared/declarative';
import pairing from './data/pair-rules.json';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { calculateBaziIndependentData } from '../bazi';
import type { ZiweiExactData } from '../ziwei';
import type { QimenLifetimeData } from '../qimen-lifetime';
import { locateQimenLifetimeStage } from '../qimen/lifetime/stages';
import { evaluateQimenStagePalaceFacts } from '../qimen/lifetime/palace-facts';
import { alignBaziZiweiCharts, type BaziAlignmentLike, type BaziZiweiAlignmentOutcome, type ZiweiAlignmentLike, } from '../bazi-ziwei-alignment';
import { evaluateBaziZiweiCorroboration, evaluateBaziZiweiTiming, type BaziZiweiCorroborationResult, } from '../bazi-ziwei-corroboration';
import { formatPairedCorroborationSection } from './corroboration-format';
import type { BaziZiweiCrossBalanceSummary, HecanComputedEntry, HecanCorroborationBundle, HecanPairedCorroboration, HecanPairedFactItem, HecanSystemId, } from './meta';
import { fact, pairedResult } from './pair-facts';
import { evaluateAstroTrinity, evaluateHumanDesignAstrolabe, evaluateVedicSuyaoPair } from './sky-corroboration';

export { formatPairedCorroborationSection };

const { factCopy } = pairing;

/** 仅由八字×紫微既有结构化 crossSystemBalance 派生摘要。 */
export function buildCrossResonanceFromBaziZiwei(
  corroboration: BaziZiweiCorroborationResult | undefined,
): BaziZiweiCrossBalanceSummary | undefined {
  if (!corroboration) return undefined;
  const bal = corroboration.crossSystemBalance;
  const resonances = bal.resonances.map(
    (item) =>
      `[八字×紫微相互印证·${item.topic}] ${item.baziSignal}｜${item.ziweiSignal}｜成立条件：${item.condition}`,
  );
  const divergences = bal.tensions.map(
    (item) =>
      `[八字×紫微冲突/张力·${item.topic}] ${item.baziSignal}｜${item.ziweiSignal}｜成立条件：${item.condition}`,
  );
  if (resonances.length === 0 && divergences.length === 0) return undefined;
  return { resonances, divergences, formattedText: bulletList([...resonances, ...divergences]).join('\n') };
}

/** 插件 5：八字 × 奇门终身局（同源四柱干支 × 宫位空亡制约对照） */
function evaluateBaziQimenPair(
  baziChart: Record<string, unknown> | undefined,
  qimenData: Record<string, unknown> | undefined,
  located: Awaited<ReturnType<typeof calculateBaziIndependentData>>['located'],
): HecanPairedCorroboration | undefined {
  if (!baziChart || baziChart.isThreePillars === true || !qimenData) return undefined;
  const base = asRec(qimenData.baseChart);
  if (!base) return undefined;
  const markers = records(qimenData.personalMarkers);
  const dayMarkers = markers.filter((m) => asStr(m?.markerType) === 'dayStem');
  const yearMarkers = markers.filter((m) => asStr(m?.markerType) === 'yearStem');
  if (dayMarkers.length === 0 && yearMarkers.length === 0) return undefined;

  const voidPalaces = new Set(
    asArr(base.voidPalaces).map((v) => {
      const rec = asRec(v);
      return rec ? Number(rec.palace) : Number(v);
    }).filter((n) => Number.isFinite(n)),
  );
  const zhiFu = asStr(base.zhiFu);
  const zhiShi = asStr(base.zhiShi);

  const pillars = asRec(baziChart.pillars);
  const dayPillar = asRec(pillars?.day);
  const yearPillar = asRec(pillars?.year);
  const ug = asRec(baziChart.usefulGod);
  const clarity = asRec(ug?.clarityProfile);
  const strength = asStr(field(baziChart.strength, 'status'));

  const fmtMarker = (label: string, list: Array<Record<string, unknown> | undefined>) => {
    const tian = list.find((m) => asStr(m?.layer) === 'tianPan') ?? list[0];
    if (!tian) return '';
    const palaceNum = Number(tian.palace);
    return `${label}${asStr(tian.value)}落${asStr(tian.palaceName)}${voidPalaces.has(palaceNum) ? '（逢空亡）' : ''}`;
  };

  const dayText = fmtMarker('日干', dayMarkers);
  const yearText = fmtMarker('年干', yearMarkers);
  const anyDayVoid = dayMarkers.some((m) => asStr(m?.layer) === 'tianPan' && voidPalaces.has(Number(m?.palace)));
  const clarityTag = asStr(clarity?.truthStatus) ? `·${asStr(clarity?.truthStatus)}` : '';

  const items: HecanPairedFactItem[] = [
    fact('qimenMarkers', [
      `八字：年${asStr(yearPillar?.ganZhi)}、日${asStr(dayPillar?.ganZhi)}（${strength || '-'}，主用${asStr(ug?.useful) || '-'}${clarityTag}）`,
      `奇门终身局（${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局 · 值符${zhiFu} · 值使${zhiShi}）：${[dayText, yearText].filter(Boolean).join('；')}`,
    ], {
      condition: anyDayVoid ? factCopy.qimenMarkers.conditionYes : factCopy.qimenMarkers.conditionNo,
      kind: anyDayVoid ? 'divergence' : 'complement',
    }),
  ];

  if (Array.isArray(base.jiuGongGe) && base.ganzhi && Array.isArray(qimenData.stages)) {
    const qimen = qimenData as unknown as QimenLifetimeData;
    const markerPalaces = [...new Set([...dayMarkers, ...yearMarkers].flatMap((marker) => {
      const palace = asNum(marker?.palace);
      return asStr(marker?.layer) === 'tianPan' && palace !== undefined && qimen.baseChart.jiuGongGe.some((p) => p.gong === palace) ? [palace] : [];
    }))];
    const natalFacts = evaluateQimenStagePalaceFacts(qimen.baseChart, markerPalaces);
    const selectedFacts = [...natalFacts.constraintFacts, ...natalFacts.supportFacts]
      .filter((item) => /门迫|击刑|入墓|吉格|凶格|旬空/.test(item));
    if (selectedFacts.length) items.push(fact('qimenPalaces', selectedFacts));
    const stage = located ? locateQimenLifetimeStage(qimen, located.timestamp) : undefined;
    if (located && stage && qimen.basis.stagePolicy.model === 'decadalGanzhi' && 'ganzhi' in stage && typeof stage.ganzhi === 'string') {
      const cycle = located.cycle?.pillar.ganZhi;
      const matched = cycle === stage.ganzhi;
      const facts = evaluateQimenStagePalaceFacts(qimen.baseChart, stage.dominantPalaces.map((p) => p.palace), stage.ganzhi);
      items.push(fact('qimenTiming', [
        '八字大运' + (cycle ?? '童限') + '、流年' + located.year.ganZhi + '，奇门' + stage.title,
        ...[...facts.supportFacts, ...facts.constraintFacts].filter((item) => item.startsWith('运干')),
        ...facts.constraintFacts.filter((item) => /门迫|击刑|入墓|凶格/.test(item)).slice(0, 3),
      ], { kind: matched ? 'corroboration' : 'divergence' }));
    }
  }

  return pairedResult('bazi-qimen', items);
}

/** 计算并汇总全术数合参中的全部第一性原理同源结构化互证结果。 */
export function evaluateHecanCorroborations(params: {
  computedSystems: readonly HecanSystemId[];
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
}): HecanCorroborationBundle {
  const { computedSystems, computedMap } = params;
  const has = (id: HecanSystemId) => computedSystems.includes(id) && Boolean(computedMap[id]);

  const baziRaw = has('bazi') ? asRec(computedMap.bazi?.result.data) : undefined;
  const ziweiRaw = has('ziwei') ? asRec(computedMap.ziwei?.result.data) : undefined;
  const baziData = baziRaw as unknown as Awaited<ReturnType<typeof calculateBaziIndependentData>> | undefined;
  const baziChart = asRec(baziRaw?.chart);
  const ziweiExact = ziweiRaw && !('unknown' in ziweiRaw) ? ziweiRaw : undefined;

  const alignment: BaziZiweiAlignmentOutcome | undefined =
    baziRaw && ziweiRaw
      ? alignBaziZiweiCharts(baziRaw as unknown as BaziAlignmentLike, ziweiRaw as unknown as ZiweiAlignmentLike)
      : undefined;

  let baziZiweiError: string | undefined;
  let baziZiwei: BaziZiweiCorroborationResult | undefined;
  if (alignment?.kind === 'exact' && baziChart && baziChart.isThreePillars !== true && ziweiExact) {
    try {
      baziZiwei = evaluateBaziZiweiCorroboration(
        baziChart as unknown as Parameters<typeof evaluateBaziZiweiCorroboration>[0],
        ziweiExact as unknown as Parameters<typeof evaluateBaziZiweiCorroboration>[1],
        baziData?.located ? evaluateBaziZiweiTiming(baziData, ziweiExact as unknown as ZiweiExactData) : undefined,
      );
    } catch (error) {
      baziZiweiError = error instanceof Error ? error.message : String(error);
    }
  }
  const crossResonance = alignment?.kind === 'exact' ? buildCrossResonanceFromBaziZiwei(baziZiwei) : undefined;

  const pairedCorroborations: HecanPairedCorroboration[] = [];
  const pairedSet = new Set<HecanSystemId>();
  if (alignment?.kind === 'exact' && baziZiwei) {
    pairedSet.add('bazi');
    pairedSet.add('ziwei');
  }

  const dataFor = (id: HecanSystemId) => has(id) ? asRec(computedMap[id]?.result.data) : undefined;
  const vedic = dataFor('vedic'), suyao = dataFor('suyao'), astro = dataFor('astrolabe');
  const humanDesign = dataFor('human-design'), qimen = dataFor('qimen-lifetime');
  const qizheng = dataFor('qizheng');
  const basis = (data: Record<string, unknown> | undefined) => asRec(data?.basis);
  const isoTimestamp = (value: unknown) => parseIsoTimestamp(asStr(value));
  const sameInstant = (a: number | undefined, b: number | undefined) => Number.isFinite(a) && a === b;
  const astroTime = isoTimestamp(basis(astro)?.utcDateTime);
  const vedicTime = isoTimestamp(basis(vedic)?.utcDateTime);
  const qizhengTime = asNum(basis(qizheng)?.utcTimestamp);
  const suyaoBirth = asRec(suyao?.person1);
  const trinityByTime = new Map<number, Partial<Record<HecanSystemId, HecanComputedEntry>>>();
  for (const [id, timestamp] of [['astrolabe', astroTime], ['qizheng', qizhengTime], ['vedic', vedicTime]] as const) {
    if (timestamp === undefined || !Number.isFinite(timestamp)) continue;
    const group = trinityByTime.get(timestamp) ?? {};
    group[id] = computedMap[id];
    trinityByTime.set(timestamp, group);
  }
  const pairs = [
    suyaoBirth?.clockProvided === true && sameInstant(vedicTime, isoTimestamp(suyaoBirth.utcDateTime))
      ? evaluateVedicSuyaoPair(vedic, suyao) : undefined,
    ...[...trinityByTime.values()].map(evaluateAstroTrinity),
    sameInstant(astroTime, isoTimestamp(basis(humanDesign)?.natalUtcIso))
      ? evaluateHumanDesignAstrolabe(humanDesign, astro) : undefined,
    sameInstant(asNum(basis(baziChart)?.utcTimestamp), asNum(basis(qimen)?.birthTimestamp))
      ? evaluateBaziQimenPair(baziChart, qimen, baziData?.located ?? null) : undefined,
  ];
  for (const pair of pairs) {
    if (!pair) continue;
    pairedCorroborations.push(pair);
    for (const id of pair.systems) pairedSet.add(id);
  }

  return {
    alignment,
    baziZiwei,
    ...(baziZiweiError ? { baziZiweiError } : {}),
    crossResonance,
    pairedCorroborations,
    pairedSystems: computedSystems.filter((id) => pairedSet.has(id)),
    unpairedSystems: computedSystems.filter((id) => !pairedSet.has(id)),
  };
}
