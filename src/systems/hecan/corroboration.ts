import { shortestArcDegrees } from '../astronomy/circle-math';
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

function asRec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function asNum(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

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
  const lines = [
    ...resonances.map((r) => `- ${r}`),
    ...divergences.map((d) => `- ${d}`),
  ];
  return {
    resonances,
    divergences,
    formattedText: lines.join('\n'),
  };
}

/** 插件 2：印度占星 × 宿曜占星（恒星二十七宿天球同源核对） */
function evaluateVedicSuyaoPair(
  vedicData: Record<string, unknown> | undefined,
  suyaoData: Record<string, unknown> | undefined,
): HecanPairedCorroboration | undefined {
  if (!vedicData || !suyaoData) return undefined;
  const vNak = asRec(asRec(vedicData.dashas)?.birthMoonNakshatra);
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
    {
      topic: '恒星月亮本命宿同源核验',
      signals: [
        `印占月宿：${vSuyaoName || asStr(vNak.sanskrit)}${vPada !== undefined ? ` Pada ${vPada}` : ''}（宿主 ${asStr(vNak.lordZh) || '-'}）`,
        `宿曜恒星真宿：${sSidName}${sPada !== undefined ? ` Pada ${sPada}` : ''}${asNum(sSid.moonSiderealLon) !== undefined ? `（黄经 ${asNum(sSid.moonSiderealLon)!.toFixed(2)}°）` : ''}`,
      ],
      condition: siderealMatch
        ? '双方采用同一 Lahiri 恒星黄道实测月亮宿位，星宿索引完全重合'
        : '两盘所传月亮星宿索引不一致，请核对两盘参考出生时刻或岁差参数是否一致',
      kind: siderealMatch ? 'corroboration' : 'divergence',
    },
  ];

  const lunarIdx = asNum(sLun.index27);
  const sidIdx27 = asNum(sSid.index27);
  const dualMatch = lunarIdx !== undefined && sidIdx27 !== undefined ? lunarIdx === sidIdx27 : sLunName === sSidName;
  items.push({
    topic: '东亚农历查表宿 vs 天文恒星真宿口径',
    signals: [
      `宿曜农历查表：${sLunName}（${asStr(sLun.quadrant)}·${asStr(sLun.category7)}）`,
      `宿曜/印占恒星实测：${sSidName}`,
    ],
    condition: dualMatch
      ? '农历望宿查表法与天文实测月亮宿位恰好一致，古典三九与大运月宿无口径切换误差'
      : asStr(p1?.mismatchReason) || '因《宿曜经》卷下月望略算与天文实测月行速差存在跨宿偏移；社会交互与三九关系参考农历宿，印占大运起算严格取恒星实测月宿',
    kind: dualMatch ? 'corroboration' : 'divergence',
  });
  const suyao = extractSuyaoDepth(suyaoData);
  if (suyao.natal && sSidName) {
    items.push({
      topic: '恒星本命月宿与演禽值日对照',
      signals: [`Lahiri 恒星真宿：${sSidName}`, suyao.natal],
      condition: '恒星真宿按出生瞬时月亮黄经定位，演禽本命值日宿按出生日期查黄历。两项分别陈述。',
      kind: 'complement',
    });
  }

  return {
    id: 'vedic-suyao',
    title: '印度占星 × 宿曜占星（恒星二十七宿天球同源核对）',
    systems: ['vedic', 'suyao'],
    basis: '两者共用古印度二十七星宿（Nakshatra）黄道划分与月亮所躔宿度',
    items,
    boundary: '仅核对月亮实测星宿与东亚农历查表法口径一致/差异，不将印占 D1/D9 宫主强行换算为宿曜三九秘法。',
  };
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

  const astroPoints = asArr(astroData?.points).map(asRec);
  const astroAngles = asArr(astroData?.angles).map(asRec);
  const qzStars = (asArr(qizhengData?.stars).length
    ? asArr(qizhengData?.stars)
    : asArr(qizhengData?.starPlacements)
  ).map(asRec);
  const qzTwelve = asArr(qizhengData?.twelvePalaces).map(asRec);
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

  const items: HecanPairedFactItem[] = [
    {
      topic: '立命坐标基线（回归黄道 vs 恒星黄道）',
      signals: ascSignals,
      condition: present.includes('vedic')
        ? '西占/七政使用回归黄道，印占使用恒星黄道（两者天然相差约 24° 岁差），不能直接按同名星座相等比较'
        : '西占与七政均基于同一出生瞬时真太阳/回归天球历算，区分象限宫位制（Placidus 等）与十二地支整宫',
      kind: 'complement',
    },
  ];

  // 同域宫位实体主星对照（事业 10/官禄、合作 7/妻妾、资源 2&8/财帛）
  const domainSpecs: Array<{
    domain: string;
    astroHouses: number[];
    qizhengPalaces: string[];
    vedicHouses: number[];
  }> = [
    { domain: '事业名望域（十宫 / 官禄）', astroHouses: [10], qizhengPalaces: ['官禄'], vedicHouses: [10] },
    { domain: '伴侣合作域（七宫 / 妻妾）', astroHouses: [7], qizhengPalaces: ['妻妾'], vedicHouses: [7] },
    { domain: '资源财富域（二八宫 / 财帛）', astroHouses: [2, 8], qizhengPalaces: ['财帛'], vedicHouses: [2, 11] },
  ];

  const ASTRO_CLASSICAL_IDS = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn']);
  const QZ_EXCLUDED_NOISE = new Set<string>();
  for (const spec of domainSpecs) {
    const signals: string[] = [];
    if (present.includes('astrolabe')) {
      const hits = astroPoints
        .filter((p) => ASTRO_CLASSICAL_IDS.has(asStr(p?.id)) && spec.astroHouses.includes(Number(p?.house)))
        .map((p) => `${asStr(p?.name)}(${asNum(p?.house)}宫)`);
      if (hits.length > 0) signals.push(`西占[${hits.join('、')}]`);
    }
    if (present.includes('qizheng')) {
      const hits = qzStars
        .filter((s) => !QZ_EXCLUDED_NOISE.has(asStr(s?.name)) && spec.qizhengPalaces.includes(asStr(s?.palace)))
        .map((s) => `${asStr(s?.name)}(${asStr(s?.dignity)})`);
      if (hits.length > 0) signals.push(`七政[${hits.join('、')}]`);
    }
    if (present.includes('vedic')) {
      const hits = vGrahas
        .filter((g) => spec.vedicHouses.includes(Number(g?.houseD1)))
        .map((g) => `${asStr(g?.zhName)}(${asStr(g?.dignityZh)})`);
      if (hits.length > 0) signals.push(`印占[${hits.join('、')}]`);
    }
    if (signals.length >= 2) {
      items.push({
        topic: `星历同域实星聚焦：${spec.domain}`,
        signals,
        condition: '多套天文星历均在该生活主题宫位出现实体主星落入；仍须各自结合宫主星状态、庙旺与宫位分界权衡',
        kind: 'corroboration',
      });
    }
  }

  if (present.includes('qizheng') && present.includes('vedic')) {
    const qizheng = extractQizhengDepth(qizhengData);
    const vedic = extractVedicDepth(vedicData);
    if (qizheng.patterns && vedic.sav) {
      items.push({
        topic: '同一本命星历的古典结构对照',
        signals: [qizheng.patterns, vedic.sav],
        condition: '七政按古典成格条件取象，印占按本命落点计算宫位吉点。各自核对成立条件。',
        kind: 'complement',
      });
    }
    const reference = Date.parse(qizheng.referenceTime);
    if (qizheng.limit && vedic.transit && Number.isFinite(reference) && reference === Date.parse(vedic.referenceTime)) {
      items.push({
        topic: '同一参考瞬时的洞微与 Gochara',
        signals: [qizheng.limit, vedic.transit],
        condition: '参考瞬时一致。洞微按命度与年分行限，Gochara 按恒星黄道过境，各自保留原有时间尺度。',
        kind: 'complement',
      });
    }
  }

  return {
    id: 'astro-trinity',
    title: '天文星历体系（立命坐标与同域主星对照）',
    systems: present,
    basis: '基于真实出生瞬时的天球行星黄经实算，区分回归黄道与恒星黄道及不同宫位分割方式',
    items,
    boundary: '禁止强行将西占象限宫、七政神煞化曜与印占 Yoga 混为一谈或合并打分。',
  };
}

/** 插件 4：人类图 × 西洋星盘（回归太阳黄经同源核对 × 决策机制互补） */
function evaluateHumanDesignAstrolabe(
  hdData: Record<string, unknown> | undefined,
  astroData: Record<string, unknown> | undefined,
): HecanPairedCorroboration | undefined {
  if (!hdData || !astroData) return undefined;
  const personality = asArr(hdData.personality).map(asRec);
  const hdSun = personality.find((p) => asStr(p?.body) === 'sun');
  const astroPoints = asArr(astroData.points).map(asRec);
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

  const astroAngles = asArr(astroData.angles).map(asRec);
  const astroAsc = astroAngles.find((a) => asStr(a?.id) === 'asc');
  const astroMoon = astroPoints.find((p) => asStr(p?.id) === 'moon');

  const items: HecanPairedFactItem[] = [
    {
      topic: '回归太阳黄经同源核验',
      signals: [
        `西洋星盘太阳：${asStr(astroSun.sign)}${asNum(astroSun.degreeInSign) !== undefined ? ` ${asNum(astroSun.degreeInSign)!.toFixed(2)}°` : ''}${astroSunLon !== undefined ? `（${astroSunLon.toFixed(2)}°）` : ''}`,
        `人类图个性(黑)太阳：闸门 ${asStr(hdSun.gateLine)}（${asStr(hdSun.nameZh)}）${hdSunLon !== undefined ? `（${hdSunLon.toFixed(2)}°）` : ''}`,
      ],
      condition: diff !== undefined
        ? aligned
          ? `两盘回归太阳黄经实测误差 ${diff.toFixed(3)}°（共用同一热带黄道瞬时；设计盘红字另有 -88.0° 太阳回溯）`
          : `两盘太阳黄经相差 ${diff.toFixed(2)}°，请核对真太阳时或出生时刻输入是否一致`
        : '共用同一热带黄道本命时刻',
      kind: aligned ? 'corroboration' : 'divergence',
    },
    {
      topic: '人格驱动 × 行动决策机制互补',
      signals: [
        `星盘核心：太阳${asStr(astroSun.sign)} · 月亮${asStr(astroMoon?.sign)} · 上升${asStr(astroAsc?.sign)}`,
        `人类图机械：${asStr(hdType?.nameZh)} · 策略「${asStr(hdType?.strategyZh)}」· ${asStr(hdAuth?.nameZh)} · ${asStr(hdProfile?.code)}（${asStr(hdDef?.nameZh)}，${definedChannels.length}条通道）`,
      ],
      condition: '星盘侧重心理动机与生活领域相位，人类图侧重能量流向与做决定的内在权威信号，二者在行为落地层面互补',
      kind: 'complement',
    },
  ];

  const { returns, transit } = extractHumanDesignDepth(hdData);
  if (aligned && astroSunLon !== undefined && returns) {
    items.push({
      topic: '回归与过境的热带黄道坐标参考',
      signals: [`星盘本命太阳黄经 ${astroSunLon.toFixed(2)}°`, joinHecanAnchors(returns, transit)],
      condition: '本命太阳黄经可参照太阳回归的目标位置。土星回归、天王星对分、凯龙星回归与临时通道依人类图所列时点分别读取。',
      kind: 'complement',
    });
  }

  return {
    id: 'human-design-astrolabe',
    title: '人类图 × 西洋星盘（热带黄道太阳同源 × 决策机制互补）',
    systems: ['astrolabe', 'human-design'],
    basis: '人类图黑字（个性盘）与西洋星盘采用完全相同的热带黄道星历基准',
    items,
    boundary: '禁止把人类图 64 闸门/中心直接等同于星座或行星庙旺，只对比同源太阳度与决策策略互补。',
  };
}

/** 插件 5：八字 × 奇门终身局（同源四柱干支 × 宫位空亡制约对照） */
function evaluateBaziQimenPair(
  baziChart: Record<string, unknown> | undefined,
  qimenData: Record<string, unknown> | undefined,
  located: Awaited<ReturnType<typeof calculateBaziIndependentData>>['located'],
  legacyEastern: boolean,
): HecanPairedCorroboration | undefined {
  if (!baziChart || baziChart.isThreePillars === true || !qimenData) return undefined;
  const base = asRec(qimenData.baseChart);
  if (!base) return undefined;
  const markers = asArr(qimenData.personalMarkers).map(asRec);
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
  const strength = asStr(asRec(baziChart.strength)?.status);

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
    {
      topic: '同源干支落宫与日主根基对照',
      signals: [
        `八字：年${asStr(yearPillar?.ganZhi)}、日${asStr(dayPillar?.ganZhi)}（${strength || '-'}，主用${asStr(ug?.useful) || '-'}）`,
        `奇门终身局（${base.isYangDun ? '阳遁' : '阴遁'}${String(base.juShu ?? '')}局 · 值符${zhiFu} · 值使${zhiShi}）：${[dayText, yearText].filter(Boolean).join('；')}`,
      ],
      condition: anyDayVoid
        ? '奇门日干天盘落宫逢空亡，提示执行载体或外显时机易先虚后实（须防空耗，以八字实盘用神与大运为准）'
        : '八字定命局喜用神与旺衰本质，奇门以九宫时空门星神补充行为着力方位，二者干支同源而职责不同',
      kind: anyDayVoid ? 'divergence' : 'complement',
    },
  ];

  if (!legacyEastern && Array.isArray(base.jiuGongGe) && base.ganzhi && Array.isArray(qimenData.stages)) {
    const qimen = qimenData as unknown as QimenLifetimeData;
    const markerPalaces = [...dayMarkers, ...yearMarkers].flatMap((marker) => {
      const palace = asNum(marker?.palace);
      return asStr(marker?.layer) === 'tianPan' && palace !== undefined && qimen.baseChart.jiuGongGe.some((p) => p.gong === palace) ? [palace] : [];
    });
    const natalFacts = evaluateQimenStagePalaceFacts(qimen.baseChart, markerPalaces);
    const selectedFacts = [...natalFacts.constraintFacts, ...natalFacts.supportFacts]
      .filter((fact) => /门迫|击刑|入墓|吉格|凶格|旬空/.test(fact));
    if (selectedFacts.length) items.push({
      topic: '日干与年干天盘宫格制约',
      signals: selectedFacts,
      condition: '按各落宫实见门迫、击刑、入墓、旬空及吉凶格核验行动约束。',
      kind: 'complement',
    });
    const stage = located ? locateQimenLifetimeStage(qimen, located.timestamp) : undefined;
    if (located && stage && qimen.basis.stagePolicy.model === 'decadalGanzhi' && 'ganzhi' in stage && typeof stage.ganzhi === 'string') {
      const cycle = located.cycle?.pillar.ganZhi;
      const matched = cycle === stage.ganzhi;
      const facts = evaluateQimenStagePalaceFacts(qimen.baseChart, stage.dominantPalaces.map((p) => p.palace), stage.ganzhi);
      items.push({
        topic: '同瞬大运干支与落宫',
        signals: [
          '八字大运' + (cycle ?? '童限') + '、流年' + located.year.ganZhi + '，奇门' + stage.title,
          ...[...facts.supportFacts, ...facts.constraintFacts].filter((fact) => fact.startsWith('运干')),
          ...facts.constraintFacts.filter((fact) => /门迫|击刑|入墓|凶格/.test(fact)).slice(0, 3),
        ],
        condition: '以同一参考瞬时定位分运；生克、格局和行动条件仍按各盘逐项核验。',
        kind: matched ? 'corroboration' : 'divergence',
      });
    }
  }

  return {
    id: 'bazi-qimen',
    title: '八字 × 奇门终身局（同源四柱干支 × 空间落宫对照）',
    systems: ['bazi', 'qimen-lifetime'],
    basis: '奇门终身局年命与日干源自同一四柱干支与六甲旬空（已处理六甲遁甲）',
    items,
    boundary: '奇门宫位只作行为节奏与空间象意补充，严禁替代八字月令格局与用神裁定。',
  };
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
  legacyEastern?: boolean;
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
        !params.legacyEastern && baziData?.located ? evaluateBaziZiweiTiming(baziData, ziweiExact as unknown as ZiweiExactData) : undefined,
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
  const isoTimestamp = (value: unknown) => Date.parse(asStr(value));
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
      ? evaluateBaziQimenPair(baziChart, qimen, baziData?.located ?? null, Boolean(params.legacyEastern)) : undefined,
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
