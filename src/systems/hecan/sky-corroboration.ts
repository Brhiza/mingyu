import { siderealDisplayLongitude } from '../vedic/nakshatra';
import { asArr, asNum, asRec, asStr, field, records } from './read-chart';
import tables from './data/corroboration-tables.json';
import { matchRules } from '../shared/declarative';
import pairing from './data/pair-rules.json';
import { shortestArcDegrees } from '../astronomy/circle-math';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { extractHumanDesignDepth, extractQizhengDepth, extractSuyaoDepth, extractVedicDepth, joinHecanAnchors } from './evidence';
import type { HecanComputedEntry, HecanPairedCorroboration, HecanPairedFactItem, HecanSystemId } from './meta';
import { fact, pairedResult } from './pair-facts';

const { comparisonDomains, factCopy } = pairing;
const classicalPointIds = new Set(tables.ASTRO_CLASSICAL_IDS);
const classicalQizhengKeys = new Set(['日', '月', '水', '金', '火', '木', '土']);
const skyLabels: Partial<Record<HecanSystemId, string>> = tables.labels;

function mansionMatch(id: 'siderealMansion' | 'lunarMansion', signals: string[], matches: boolean,
  mismatchReason?: string): HecanPairedFactItem {
  const copy = factCopy[id];
  return fact(id, signals, {
    condition: matches ? copy.conditionYes : mismatchReason || copy.conditionNo,
    kind: matches ? 'corroboration' : 'divergence',
  });
}

/** 插件 2：印度占星 × 宿曜占星（恒星二十七宿天球同源核对） */
export function evaluateVedicSuyaoPair(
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
      `宿曜恒星真宿：${sSidName}${sPada !== undefined ? ` Pada ${sPada}` : ''}${asNum(sSid.moonSiderealLon) !== undefined ? `（黄经 ${siderealDisplayLongitude(asNum(sSid.moonSiderealLon), 2)}°）` : ''}`,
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
  const vVara = asStr(field(vedicData.panchanga, 'vara', 'zhName') ?? field(vedicData.panchanga, 'vara', 'lordZh'));
  const sYao = asStr(field(p1, 'weekday', 'yaoName'));
  if ((suyao.natal && sSidName) || (vVara && sYao)) {
    items.push(fact('mansionAndDuty', [
      ...(sSidName ? [`Lahiri 恒星真宿：${sSidName}`] : []),
      ...(suyao.natal ? [suyao.natal] : []),
      ...(vVara && sYao ? [`七曜同源：印占${vVara} × 宿曜${sYao}`] : []),
    ]));
  }

  return pairedResult('vedic-suyao', items);
}

/** 插件 3：西洋星盘 × 七政四余 × 印度占星（实测星历立命与同域宫位聚焦） */
export function evaluateAstroTrinity(
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>,
): HecanPairedCorroboration | undefined {
  const astroData = asRec(computedMap.astrolabe?.result.data);
  const qizhengData = asRec(computedMap.qizheng?.result.data);
  const vedicData = asRec(computedMap.vedic?.result.data);

  const present: HecanSystemId[] = [];
  if (astroData && asArr(astroData.points).length > 0 && asArr(astroData.angles).length > 0) present.push('astrolabe');
  if (qizhengData && asArr(qizhengData.twelvePalaces).length > 0
    && (asArr(qizhengData.stars).length > 0 || asArr(qizhengData.starPlacements).length > 0)) present.push('qizheng');
  if (vedicData && asRec(vedicData.lagna) && asRec(vedicData.grahas)) present.push('vedic');
  if (present.length < 2) return undefined;

  const astroPoints = records(astroData?.points);
  const astroAngles = records(astroData?.angles);
  const qzStars = (asArr(qizhengData?.stars).length ? asArr(qizhengData?.stars) : asArr(qizhengData?.starPlacements)).map(asRec);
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
    ascSignals.push(`印占上升：${asStr(vLagna.signZh)} ${asNum(vLagna.signDeg)?.toFixed(1) ?? ''}°（恒星黄道·D9 ${asStr(vLagna.d9SignZh)}）`);
  }

  const items = [fact('ascendant', ascSignals, {
    condition: present.includes('vedic') ? factCopy.ascendant.conditionYes : factCopy.ascendant.conditionNo,
  })];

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
    if (signals.length >= 2) items.push(fact('domain', signals, { topic: factCopy.domain.topic + spec.domain }));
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
export function evaluateHumanDesignAstrolabe(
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
