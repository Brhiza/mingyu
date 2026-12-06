import { asArr, asNum, asRec, asStr, field, records } from './read-chart';
import tables from './data/corroboration-tables.json';
import { bulletList, matchRules } from '../shared/declarative';
import pairing from './data/pair-rules.json';
import { shortestArcDegrees } from '../astronomy/circle-math';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import type { calculateBaziIndependentData } from '../bazi';
import type { ZiweiExactData } from '../ziwei';
import type { QimenLifetimeData } from '../qimen-lifetime';
import { locateQimenLifetimeStage } from '../qimen/lifetime/stages';
import { evaluateQimenStagePalaceFacts } from '../qimen/lifetime/palace-facts';
import {
  alignBaziZiweiCharts,
  type BaziAlignmentLike,
  type BaziZiweiAlignmentOutcome,
  type ZiweiAlignmentLike,
} from '../bazi-ziwei-alignment';
import {
  evaluateBaziZiweiCorroboration,
  evaluateBaziZiweiTiming,
  type BaziZiweiCorroborationResult,
} from '../bazi-ziwei-corroboration';
import { extractHumanDesignDepth, extractQizhengDepth, extractSuyaoDepth, extractVedicDepth, joinHecanAnchors } from './evidence';
import type {
  BaziZiweiCrossBalanceSummary,
  HecanComputedEntry,
  HecanCorroborationBundle,
  HecanPairedCorroboration,
  HecanPairedFactItem,
  HecanSystemId,
} from './meta';

const { pairMetadata, comparisonDomains, factCopy } = pairing;
const classicalPointIds = new Set(tables.ASTRO_CLASSICAL_IDS);
const classicalQizhengKeys = new Set(['日', '月', '水', '金', '火', '木', '土']);
const skyLabels: Partial<Record<HecanSystemId, string>> = tables.labels;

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

function pairedResult(id: keyof typeof pairMetadata, items: HecanPairedFactItem[], selected?: HecanSystemId[]): HecanPairedCorroboration {
  const { title, basis, boundary } = pairMetadata[id];
  const systems = selected ?? ('systems' in pairMetadata[id] ? pairMetadata[id].systems as HecanSystemId[] : []);
  return { id, title, systems: [...systems], basis, items, boundary };
}

type FactMeta = Omit<HecanPairedFactItem, 'signals'>;
type FactCopy = Pick<FactMeta, 'topic'> & Partial<Omit<FactMeta, 'topic'>>;
const factCatalog = factCopy as Record<keyof typeof factCopy, FactCopy>;

function fact(id: keyof typeof factCopy, signals: string[], overrides?: Partial<FactMeta>): HecanPairedFactItem {
  const copy = factCatalog[id];
  return {
    topic: overrides?.topic ?? copy.topic,
    signals,
    condition: overrides?.condition ?? copy.condition ?? '',
    kind: overrides?.kind ?? copy.kind ?? 'complement',
  };
}

function mansionMatch(id: 'siderealMansion' | 'lunarMansion', signals: string[], matches: boolean,
  mismatchReason?: string): HecanPairedFactItem {
  const copy = factCopy[id];
  return fact(id, signals, {
    condition: matches ? copy.conditionYes : mismatchReason || copy.conditionNo,
    kind: matches ? 'corroboration' : 'divergence',
  });
}

/** 插件 2：印度占星 × 宿曜占星（恒星二十七宿天球同源核对） */
function evaluateVedicSuyaoPair(
  vedicData: Record<string, unknown> | undefined,
  suyaoData: Record<string, unknown> | undefined,
): HecanPairedCorroboration | undefined {
  if (!vedicData || !suyaoData) return undefined;
  const vNak = asRec(field(vedicData.dashas, 'birthMoonNakshatra'));
  const p1 = asRec(suyaoData.person1);
  const sSid = asRec(p1?.siderealMansion);
  const sLun = asRec(p1?.lunarMansion);
  if (!vNak || !sSid || !sLun) return undefined;

  const vIdx = asNum(vNak.index);
  const sIdx = asNum(sSid.nakshatraIndex);
  const vPada = asNum(vNak.pada);
  const sPada = asNum(sSid.pada);
  const vSuyaoName = asStr(vNak.suyaoZh) || asStr(vNak.zhCN);
  const sSidName = asStr(sSid.fullName);
  const sLunName = asStr(sLun.fullName);
  const siderealMatch =
    vIdx !== undefined && sIdx !== undefined
      ? vIdx === sIdx
      : Boolean(vSuyaoName && sSidName && sSidName.startsWith(vSuyaoName));

  const items: HecanPairedFactItem[] = [
    mansionMatch('siderealMansion', [
      `印占月宿：${vSuyaoName || asStr(vNak.sanskrit)}${vPada !== undefined ? ` Pada ${vPada}` : ''}（宿主 ${asStr(vNak.lordZh) || '-'}）`,
      `宿曜恒星真宿：${sSidName}${sPada !== undefined ? ` Pada ${sPada}` : ''}${asNum(sSid.moonSiderealLon) !== undefined ? `（黄经 ${asNum(sSid.moonSiderealLon)!.toFixed(2)}°）` : ''}`,
    ], siderealMatch),
  ];

  const lunarIdx = asNum(sLun.index27);
  const sidIdx27 = asNum(sSid.index27);
  const dualMatch = lunarIdx !== undefined && sidIdx27 !== undefined ? lunarIdx === sidIdx27 : sLunName === sSidName;
  items.push(mansionMatch('lunarMansion', [
    `宿曜农历查表：${sLunName}（${asStr(sLun.quadrant)}·${asStr(sLun.category7)}）`,
    `宿曜/印占恒星实测：${sSidName}`,
  ], dualMatch, asStr(p1?.mismatchReason)));
  const suyao = extractSuyaoDepth(suyaoData);
  if (suyao.natal && sSidName) {
    items.push(fact('mansionAndDuty', [`Lahiri 恒星真宿：${sSidName}`, suyao.natal]));
  }

  return pairedResult('vedic-suyao', items);
}

/** 插件 3：西洋星盘 × 七政四余 × 印度占星（实测星历立命与同域宫位聚焦） */
function evaluateAstroTrinity(
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>,
): HecanPairedCorroboration | undefined {
  const astroData = asRec(computedMap.astrolabe?.result.data);
  const qizhengData = asRec(computedMap.qizheng?.result.data);
  const vedicData = asRec(computedMap.vedic?.result.data);

  const present: HecanSystemId[] = [];
  if (astroData && asArr(astroData.points).length > 0 && asArr(astroData.angles).length > 0) {
    present.push('astrolabe');
  }
  if (
    qizhengData &&
    asArr(qizhengData.twelvePalaces).length > 0 &&
    (asArr(qizhengData.stars).length > 0 || asArr(qizhengData.starPlacements).length > 0)
  ) {
    present.push('qizheng');
  }
  if (vedicData && asRec(vedicData.lagna) && asRec(vedicData.grahas)) {
    present.push('vedic');
  }
  if (present.length < 2) return undefined;

  const astroPoints = records(astroData?.points);
  const astroAngles = records(astroData?.angles);
  const qzStars = (asArr(qizhengData?.stars).length
    ? asArr(qizhengData?.stars)
    : asArr(qizhengData?.starPlacements)
  ).map(asRec);
  const qzTwelve = records(qizhengData?.twelvePalaces);
  const vGrahas = Object.values(asRec(vedicData?.grahas) ?? {}).map(asRec);
  const vLagna = asRec(vedicData?.lagna);

  const ascSignals: string[] = [];
  if (present.includes('astrolabe')) {
    const asc = astroAngles.find((a) => asStr(a?.id) === 'asc');
    if (asc) ascSignals.push(`西占上升：${asStr(asc.sign)}${asNum(asc.degreeInSign) !== undefined ? `${asNum(asc.degreeInSign)!.toFixed(1)}°` : ''}`);
  }
  if (present.includes('qizheng')) {
    const mingBr = asStr(qzTwelve.find((p) => p?.palace === '命宫')?.signBranch);
    const mingDu = asRec(qizhengData?.mingDu);
    ascSignals.push(
      `七政命宫：${mingBr}宫（命主${asStr(qizhengData?.mingZhu)}·度主${asStr(mingDu?.duZhu)}${asStr(mingDu?.method) ? `·${asStr(mingDu?.method)}` : ''}）`,
    );
  }
  if (present.includes('vedic') && vLagna) {
    ascSignals.push(
      `印占上升：${asStr(vLagna.signZh)} ${asNum(vLagna.signDeg)?.toFixed(1) ?? ''}°（恒星黄道·D9 ${asStr(vLagna.d9SignZh)}）`,
    );
  }

  const items = [fact('ascendant', ascSignals, {
    condition: present.includes('vedic') ? factCopy.ascendant.conditionYes : factCopy.ascendant.conditionNo,
  })];

  // 同域宫位实体主星对照（事业 10/官禄、合作 7/妻妾、资源 2&8/财帛）
  type Domain = typeof comparisonDomains[number];
  const domainStars: Partial<Record<HecanSystemId, (spec: Domain) => string>> = {
    astrolabe: ({ astroHouses }) => astroPoints
      .filter((p) => classicalPointIds.has(asStr(p?.id)) && astroHouses.includes(Number(p?.house)))
      .map((p) => `${asStr(p?.name)}(${asNum(p?.house)}宫)`).join('、'),
    qizheng: ({ qizhengPalaces }) => qzStars
      .filter((star) => classicalQizhengKeys.has(asStr(star?.key)) && qizhengPalaces.includes(asStr(star?.palace)))
      .map((star) => `${asStr(star?.name)}(${asStr(star?.dignity)})`).join('、'),
    vedic: ({ vedicHouses }) => vGrahas
      .filter((graha) => classicalPointIds.has(asStr(graha?.key)) && vedicHouses.includes(Number(graha?.houseD1)))
      .map((graha) => `${asStr(graha?.zhName)}(${asStr(graha?.dignityZh)})`).join('、'),
  };
  for (const spec of comparisonDomains) {
    const signals = present.flatMap((id) => {
      const hits = domainStars[id]?.(spec);
      return hits ? [`${skyLabels[id]}[${hits}]`] : [];
    });
    if (signals.length >= 2) {
      items.push(fact('domain', signals, { topic: factCopy.domain.topic + spec.domain }));
    }
  }

  if (present.includes('qizheng') && present.includes('vedic')) {
    const qizheng = extractQizhengDepth(qizhengData);
    const vedic = extractVedicDepth(vedicData);
    const reference = parseIsoTimestamp(qizheng.referenceTime);
    items.push(...matchRules({ qizheng, vedic, reference }, [
      { when: ({ qizheng, vedic }) => Boolean(qizheng.patterns && vedic.sav),
        produce: ({ qizheng, vedic }) => fact('classicalStructure', [qizheng.patterns, vedic.sav]) },
      { when: ({ qizheng, vedic, reference }) => Boolean(qizheng.limit && vedic.transit)
          && Number.isFinite(reference) && reference === parseIsoTimestamp(vedic.referenceTime),
        produce: ({ qizheng, vedic }) => fact('gochara', [qizheng.limit, vedic.transit]) },
    ]));
  }

  return pairedResult('astro-trinity', items, present);
}

/** 插件 4：人类图 × 西洋星盘（回归太阳黄经同源核对 × 决策机制互补） */
function evaluateHumanDesignAstrolabe(
  hdData: Record<string, unknown> | undefined,
  astroData: Record<string, unknown> | undefined,
): HecanPairedCorroboration | undefined {
  if (!hdData || !astroData) return undefined;
  const personality = records(hdData.personality);
  const hdSun = personality.find((p) => asStr(p?.body) === 'sun');
  const astroPoints = records(astroData.points);
  const astroSun = astroPoints.find((p) => asStr(p?.id) === 'sun');
  if (!hdSun || !astroSun) return undefined;

  const hdSunLon = asNum(hdSun.lon);
  const astroSunLon = asNum(astroSun.longitude);
  const diff = hdSunLon !== undefined && astroSunLon !== undefined ? shortestArcDegrees(hdSunLon, astroSunLon) : undefined;
  const aligned = diff !== undefined ? diff < 0.5 : true;

  const hdType = asRec(hdData.type);
  const hdAuth = asRec(hdData.authority);
  const hdProfile = asRec(hdData.profile);
  const hdDef = asRec(hdData.definition);
  const definedChannels = asArr(hdData.definedChannels);

  const astroAngles = records(astroData.angles);
  const astroAsc = astroAngles.find((a) => asStr(a?.id) === 'asc');
  const astroMoon = astroPoints.find((p) => asStr(p?.id) === 'moon');

  const longitudeCopy = factCopy.solarLongitude;
  const longitudeCondition = diff === undefined ? longitudeCopy.conditionNo
    : (aligned ? longitudeCopy.condition : longitudeCopy.conditionMismatch).replace('{degrees}', diff.toFixed(aligned ? 3 : 2));
  const items = [
    fact('solarLongitude', [
      `西洋星盘太阳：${asStr(astroSun.sign)}${asNum(astroSun.degreeInSign) !== undefined ? ` ${asNum(astroSun.degreeInSign)!.toFixed(2)}°` : ''}${astroSunLon !== undefined ? `（${astroSunLon.toFixed(2)}°）` : ''}`,
      `人类图个性(黑)太阳：闸门 ${asStr(hdSun.gateLine)}（${asStr(hdSun.nameZh)}）${hdSunLon !== undefined ? `（${hdSunLon.toFixed(2)}°）` : ''}`,
    ], { condition: longitudeCondition, kind: aligned ? 'corroboration' : 'divergence' }),
    fact('decisions', [
      `星盘核心：太阳${asStr(astroSun.sign)} · 月亮${asStr(astroMoon?.sign)} · 上升${asStr(astroAsc?.sign)}`,
      `人类图机械：${asStr(hdType?.nameZh)} · 策略「${asStr(hdType?.strategyZh)}」· ${asStr(hdAuth?.nameZh)} · ${asStr(hdProfile?.code)}（${asStr(hdDef?.nameZh)}，${definedChannels.length}条通道）`,
    ]),
  ];

  const { returns, transit } = extractHumanDesignDepth(hdData);
  if (aligned && astroSunLon !== undefined && returns) {
    items.push(fact('returns', [`星盘本命太阳黄经 ${astroSunLon.toFixed(2)}°`, joinHecanAnchors(returns, transit)]));
  }

  return pairedResult('human-design-astrolabe', items);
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

  const voidList = asArr(base.voidPalaces);
  const voidPalaces = new Set(
    voidList.map((v) => {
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
  const strength = asStr(field(baziChart.strength, 'status'));

  const fmtMarker = (label: string, list: Array<Record<string, unknown> | undefined>) => {
    const tian = list.find((m) => asStr(m?.layer) === 'tianPan') ?? list[0];
    if (!tian) return '';
    const palaceNum = Number(tian.palace);
    const isVoid = voidPalaces.has(palaceNum);
    return `${label}${asStr(tian.value)}落${asStr(tian.palaceName)}${isVoid ? '（逢空亡）' : ''}`;
  };

  const dayText = fmtMarker('日干', dayMarkers);
  const yearText = fmtMarker('年干', yearMarkers);
  const anyDayVoid = dayMarkers.some((m) => asStr(m?.layer) === 'tianPan' && voidPalaces.has(Number(m?.palace)));

  const items: HecanPairedFactItem[] = [
    fact('qimenMarkers', [
      `八字：年${asStr(yearPillar?.ganZhi)}、日${asStr(dayPillar?.ganZhi)}（${strength || '-'}，主用${asStr(ug?.useful) || '-'}）`,
      `奇门终身局（${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局 · 值符${zhiFu} · 值使${zhiShi}）：${[dayText, yearText].filter(Boolean).join('；')}`,
    ], {
      condition: anyDayVoid ? factCopy.qimenMarkers.conditionYes : factCopy.qimenMarkers.conditionNo,
      kind: anyDayVoid ? 'divergence' : 'complement',
    }),
  ];

  if (Array.isArray(base.jiuGongGe) && base.ganzhi && Array.isArray(qimenData.stages)) {
    const qimen = qimenData as unknown as QimenLifetimeData;
    const markerPalaces = [...dayMarkers, ...yearMarkers].flatMap((marker) => {
      const palace = asNum(marker?.palace);
      return asStr(marker?.layer) === 'tianPan' && palace !== undefined && qimen.baseChart.jiuGongGe.some((p) => p.gong === palace) ? [palace] : [];
    });
    const natalFacts = evaluateQimenStagePalaceFacts(qimen.baseChart, markerPalaces);
    const selectedFacts = [...natalFacts.constraintFacts, ...natalFacts.supportFacts]
      .filter((fact) => /门迫|击刑|入墓|吉格|凶格|旬空/.test(fact));
    if (selectedFacts.length) items.push(fact('qimenPalaces', selectedFacts));
    const stage = located ? locateQimenLifetimeStage(qimen, located.timestamp) : undefined;
    if (located && stage && qimen.basis.stagePolicy.model === 'decadalGanzhi' && 'ganzhi' in stage && typeof stage.ganzhi === 'string') {
      const cycle = located.cycle?.pillar.ganZhi;
      const matched = cycle === stage.ganzhi;
      const facts = evaluateQimenStagePalaceFacts(qimen.baseChart, stage.dominantPalaces.map((p) => p.palace), stage.ganzhi);
      items.push(fact('qimenTiming', [
          '八字大运' + (cycle ?? '童限') + '、流年' + located.year.ganZhi + '，奇门' + stage.title,
          ...[...facts.supportFacts, ...facts.constraintFacts].filter((fact) => fact.startsWith('运干')),
          ...facts.constraintFacts.filter((fact) => /门迫|击刑|入墓|凶格/.test(fact)).slice(0, 3),
      ], { kind: matched ? 'corroboration' : 'divergence' }));
    }
  }

  return pairedResult('bazi-qimen', items);
}

export function formatPairedCorroborationSection(pair: HecanPairedCorroboration): string {
  const lines = [
    `▸ ${pair.title}（${pair.basis}）：`,
    ...pair.items.map((item) => {
      const tag =
        item.kind === 'corroboration'
          ? '同源印证'
          : item.kind === 'divergence'
            ? '口径/制约差异'
            : '同源互补';
      return `- [${tag}·${item.topic}] ${item.signals.join('｜')}｜边界与条件：${item.condition}`;
    }),
    `- 适用限制：${pair.boundary}`,
  ];
  return lines.join('\n');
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
      ? alignBaziZiweiCharts(
          baziRaw as unknown as BaziAlignmentLike,
          ziweiRaw as unknown as ZiweiAlignmentLike,
        )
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
  const crossResonance =
    alignment?.kind === 'exact' ? buildCrossResonanceFromBaziZiwei(baziZiwei) : undefined;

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
  const trinityCharts = [
    ['astrolabe', astroTime], ['qizheng', qizhengTime], ['vedic', vedicTime],
  ] as const;
  const trinityByTime = new Map<number, Partial<Record<HecanSystemId, HecanComputedEntry>>>();
  for (const [id, timestamp] of trinityCharts) {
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

  const pairedSystems = computedSystems.filter((id) => pairedSet.has(id));
  const unpairedSystems = computedSystems.filter((id) => !pairedSet.has(id));

  return {
    alignment,
    baziZiwei,
    ...(baziZiweiError ? { baziZiweiError } : {}),
    crossResonance,
    pairedCorroborations,
    pairedSystems,
    unpairedSystems,
  };
}
