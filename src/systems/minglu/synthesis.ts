import tables from '../data/minglu-tables.json';
import rules from '../data/minglu-copy.json';
import { indexBy } from '../shared/declarative';
import { asStr } from '../hecan/read-chart';
import { QIZHENG_PALACE_RULERS, qizhengStarName } from '../qizheng/tradition';
import { indexAstrolabeNatal } from '../shared/natal-summary';
import { baziZiweiThemes } from '../bazi-ziwei';
import { describeQimenLifetimeTiming } from '../qimen-lifetime';
import { parseIsoTimestamp } from '../shared/fixed-offset-time';
import { collectZiweiMajorStars } from '../ziwei';
import { evaluateHecanCorroborations } from '../hecan/corroboration';
import {
  extractCompactTimingLine,
  extractHumanDesignDepth,
  extractMayaDepth,
  extractQizhengDepth,
  extractSuyaoDepth,
  extractVedicDepth,
  joinHecanAnchors,
} from '../hecan/evidence';
import type { HecanComputedEntry, HecanSystemId } from '../hecan/meta';
import { selectMingluGlossary, type MingluGlossaryEntry } from '../minglu-glossary';
import { chapters, topicLabels, type MingluComputed, type MingluInput } from './chart-cache';

const directions: Record<string, { include?: string; exclude?: string[]; includeAny?: string[] }> = rules.directionRules;
function dirMatchesWuxing(direction: string, wuxing: string): boolean {
  const rule = directions[wuxing];
  return Boolean(rule && (rule.includeAny?.some((name) => direction.includes(name))
    || (rule.include && direction.includes(rule.include) && !rule.exclude?.some((name) => direction.includes(name)))));
}

export function extractMingluDepth(computed: MingluComputed) {
  return {
    qizheng: extractQizhengDepth(computed.qizhengResult?.data),
    vedic: extractVedicDepth(computed.vedicResult?.data),
    suyao: extractSuyaoDepth(computed.suyaoResult?.data),
    humanDesign: extractHumanDesignDepth(computed.humanDesignResult?.data),
    maya: extractMayaDepth(computed.mayaResult?.data),
  };
}

const emptyFocus = tables.emptyFocus;
type SynthesisFocus = Partial<Record<keyof typeof emptyFocus, string | null>>;
const synthesisDimension = (id: string, label: string, focus: SynthesisFocus) =>
  ({ id, label, ...emptyFocus, ...focus });

export function buildCrossSynthesis(
  computed: MingluComputed,
  topic: NonNullable<NonNullable<MingluInput['prompt']>['topic']>,
  depth: ReturnType<typeof extractMingluDepth>,
) {
  const baziChart = computed.baziResult.data.chart;
  const ziweiData = computed.ziweiResult?.data;
  const ziweiExact = ziweiData && !('unknown' in ziweiData) ? ziweiData : null;
  const astroData = computed.astrolabeResult?.data ?? null;
  const bazhaiData = computed.bazhaiResult?.data ?? null;
  const qizhengData = computed.qizhengResult?.data ?? null;
  const qimenData = computed.qimenLifetimeResult?.data ?? null;
  const vedicData = computed.vedicResult?.data;
  const suyaoData = computed.suyaoResult?.data.person1;
  const humanDesignData = computed.humanDesignResult?.data;
  const mayaData = computed.mayaResult?.data;

  const computedSystems: HecanSystemId[] = [];
  const computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {};
  for (const id of rules.corroborationSystems as HecanSystemId[]) {
    const result = computed[chapters[id].result];
    if (!result || !('input' in result.data)) continue;
    computedSystems.push(id);
    computedMap[id] = { systemId: id, payload: { ...result.data.input }, result };
  }
  const corroborations = evaluateHecanCorroborations({ computedSystems, computedMap });
  const timingFor = (id: HecanSystemId) => {
    const entry = computedMap[id];
    return entry ? extractCompactTimingLine(id, entry) : null;
  };
  const ziweiPalaces = indexBy(ziweiExact?.natal.palaces ?? [], (palace) => palace.name);
  const qizhengPalaceByName = indexBy(qizhengData?.twelvePalaces ?? [], (palace) => palace.palace);
  const qizhengStarByName = new Map([...(qizhengData?.stars ?? [])].reverse()
    .map((star) => [qizhengStarName(star.name), star]));
  const { pointById: astroPoints, angleById: astroAngles, houseStars: astroHouseStars } = indexAstrolabeNatal(astroData as Record<string, unknown> | undefined);
  const ziweiMajorStars = (name: string, empty = '借对宫') =>
    ziweiPalaces.get(name)?.majorStars.map((star) => star.name).join('、') || empty;
  const qizhengPalaces = (names: readonly string[]) => qizhengData ? names.flatMap((name) => {
    const palace = qizhengPalaceByName.get(name);
    if (!palace) return [];
    const ruler = QIZHENG_PALACE_RULERS[palace.signBranch];
    const rulerStar = qizhengStarByName.get(qizhengStarName(ruler));
    const describe = (star: typeof qizhengData.stars[number]) => star.name + star.xiu + '宿' + star.xiuDegree.toFixed(2) + '°';
    const occupants = qizhengData.stars.filter((star) => star.palace === name).map(describe);
    return [name + '（' + palace.signBranch + '宫）主' + ruler
      + (rulerStar ? '落' + rulerStar.palace + '·' + describe(rulerStar) : '')
      + '，守宫' + (occupants.join('、') || '无曜')];
  }).join('；') : null;
  const astroFlow = astroData?.flow;
  const annual = astroFlow?.profection?.status === 'calculated' ? astroFlow.profection.annual : null;
  const solarReturn = astroFlow?.solarReturn?.status === 'calculated' ? astroFlow.solarReturn.previousUtcDateTime : null;
  const transit = astroFlow?.transit?.aspects[0];
  const baziTiming = timingFor('bazi');
  const timing = synthesisDimension('timing', rules.synthesisLabels['timing'], {
    baziFocus: baziTiming,
    ziweiFocus: timingFor('ziwei'),
    astrolabeFocus: joinHecanAnchors(
      annual && `年小限第${annual.house}宫${annual.signZh}·年主${annual.lordZh}`,
      solarReturn && `当前太阳返照 ${solarReturn}`,
      transit && `${transit.movingName}${transit.label}本命${transit.natalName}`,
    ) || null,
    qizhengFocus: depth.qizheng.limit || null,
    qimenFocus: qimenData ? describeQimenLifetimeTiming(qimenData, parseIsoTimestamp(computed.subsystemSources.timingReference ?? '')) : null,
    vedicFocus: depth.vedic.transit ? timingFor('vedic') : null,
    suyaoFocus: depth.suyao.timing || null,
    humanDesignFocus: joinHecanAnchors(depth.humanDesign.returns, depth.humanDesign.transit) || null,
    mayaFocus: joinHecanAnchors(depth.maya.annual, depth.maya.castle) || null,
  });

  const topicDimension = topic === 'family' || topic === 'health' ? (() => {
    const theme = topic === 'family' ? baziZiweiThemes.find(({ id }) => id === 'family')! : baziZiweiThemes.find(({ id }) => id === 'wellbeing')!;
    const labels = tables.labels;
    const pillars = baziChart && theme.pillars.map((position) => {
      const { ganZhi, tenGod, hiddenStems } = baziChart.pillars[position];
      return `${labels[position]}柱${ganZhi}（${tenGod}；藏${hiddenStems.map(({ stem, tenGod: god }) => stem + god).join('、')}）`;
    }).join('、');
    const ziweiFocus = ziweiExact && theme.palaces.map((name) => {
      const palace = ziweiPalaces.get(name);
      if (!palace) return '';
      const stars = palace.majorStars.map(({ name: starName, brightness }) => starName + (brightness ?? '')).join('、');
      const palaceLabel = name.endsWith('宫') ? name : `${name}宫`;
      return `${palaceLabel}${palace.earthlyBranch}（${stars || '借对宫'}）`;
    }).filter(Boolean).join('、');
    return synthesisDimension(topic, topicLabels[topic], {
      baziFocus: baziChart && joinHecanAnchors(
        pillars,
        topic === 'health' ? `月令${baziChart.pillars.month.zhi}、日主${baziChart.strength.status}；调候取向${baziChart.climateDecision.referenceOrder.join('、') || '未列'}` : null,
      ),
      ziweiFocus,
      qizhengFocus: qizhengPalaces(topic === 'family' ? ['父母', '兄弟', '男女', '田宅'] : ['疾厄', '福德']),
    });
  })() : null;
  const hasTiming = (Object.keys(emptyFocus) as (keyof SynthesisFocus)[]).some((key) => timing[key]);
  const dimensions = [
    synthesisDimension('temperament', rules.synthesisLabels['temperament'], {
      baziFocus: baziChart
        ? `日主${baziChart.pillars.day.gan}${baziChart.pillars.day.stemElement}（旺衰${baziChart.strength.status}，格局${baziChart.patternOverview.pattern}，主用${baziChart.usefulGod.useful}）`
        : '出生时段未定（见各候选四柱与用神方向）',
      ziweiFocus: ziweiExact
        ? `命宫${ziweiExact.natal.soulBranch}（${ziweiMajorStars('命宫', '无主星')}）、身宫${ziweiExact.natal.bodyBranch}、${ziweiExact.natal.fiveElementsClass}`
        : null,
      astrolabeFocus: astroData
        ? `太阳${asStr(astroPoints.get('sun')?.sign)}、月亮${asStr(astroPoints.get('moon')?.sign)}、上升${asStr(astroAngles.get('asc')?.sign)}；四元素分布${astroData.distributions.elements.map((e) => `${e.label}${e.members.length}`).join('/')}`
        : null,
      qizhengFocus: qizhengData
        ? `命宫${qizhengPalaceByName.get('命宫')?.signBranch ?? ''}宫（命主${qizhengData.mingZhu}，度主${qizhengData.mingDu.duZhu}）`
        : null,
      qimenFocus: qimenData?.baseChart
        ? `${qimenData.baseChart.isYangDun ? '阳遁' : '阴遁'}${qimenData.baseChart.juShu}局（值符${qimenData.baseChart.zhiFu}、值使${qimenData.baseChart.zhiShi}）`
        : null,
      bazhaiFocus: bazhaiData
        ? `命卦${bazhaiData.mingPalaces.map((m) => `${m.gua}卦`).join(' / ')}`
        : null,
      vedicFocus: vedicData
        ? joinHecanAnchors(`恒星黄道上升${vedicData.lagna.signZh}、本命月宿${vedicData.dashas.birthMoonNakshatra.suyaoZh}`, depth.vedic.sav)
        : null,
      suyaoFocus: suyaoData
        ? `农历宿${suyaoData.lunarMansion.fullName}${suyaoData.clockProvided ? `、天文真宿${suyaoData.siderealMansion.fullName}` : ''}`
        : null,
      humanDesignFocus: humanDesignData
        ? `${humanDesignData.type.nameZh} · 策略${humanDesignData.type.strategyZh} · ${humanDesignData.authority.nameZh}`
        : null,
      mayaFocus: mayaData ? `Kin ${mayaData.kin} ${mayaData.fullName}` : null,
    }),
    synthesisDimension('career-wealth', rules.synthesisLabels['career-wealth'], {
      baziFocus: baziChart
        ? `月柱${baziChart.pillars.month.ganZhi}（${baziChart.pillars.month.tenGod}）、时柱${baziChart.pillars.hour.ganZhi}（${baziChart.pillars.hour.tenGod}）；喜用五行${baziChart.usefulGod.favorableWuxing.join('、') || '待定'}`
        : '需先确定出生时辰以核对时柱与最终用神落位',
      ziweiFocus: ziweiExact
        ? `官禄宫（${ziweiMajorStars('官禄')}）、财帛宫（${ziweiMajorStars('财帛')}）`
        : null,
      astrolabeFocus: astroData
        ? `天顶${asStr(astroAngles.get('mc')?.sign)}；第10宫星体：${astroHouseStars(10) || '无'}；第2宫星体：${astroHouseStars(2) || '无'}`
        : null,
      qizhengFocus: qizhengData ? joinHecanAnchors(qizhengPalaces(['官禄', '财帛']), depth.qizheng.patterns) : null,
      qimenFocus: qimenData?.stages ? `终身局分 ${qimenData.stages.length} 个阶段（详见奇门终身局分节）` : null,
      bazhaiFocus: bazhaiData
        ? `生气方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '生气')?.direction ?? '').join('/')}；延年方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '延年')?.direction ?? '').join('/')}`
        : null,
      vedicFocus: vedicData
        ? joinHecanAnchors(`灵魂星${vedicData.atmakaraka.zhName}（D1 第${vedicData.atmakaraka.houseD1}宫），参考达莎大运`, depth.vedic.career)
        : null,
      mayaFocus: mayaData ? `${mayaData.wavespell.nameZh}波符第${mayaData.wavespell.day}天` : null,
    }),
    synthesisDimension('relationships', rules.synthesisLabels['relationships'], {
      baziFocus: baziChart
        ? `日支夫妻宫${baziChart.pillars.day.zhi}（藏${baziChart.pillars.day.hiddenStems.map((h) => `${h.stem}${h.tenGod}`).join('、')}）`
        : `日支候选：${computed.baziResult.data.unknown?.possible.day.map((gz) => gz[1]).join('、') ?? '跨日界多候选'}`,
      ziweiFocus: ziweiExact
        ? `夫妻宫（${ziweiMajorStars('夫妻')}）、福德宫（${ziweiMajorStars('福德')}）`
        : null,
      astrolabeFocus: astroData
        ? `下降点${asStr(astroAngles.get('desc')?.sign)}；金星${asStr(astroPoints.get('venus')?.sign)}（第${String(astroPoints.get('venus')?.house ?? '')}宫）、第7宫星体：${astroHouseStars(7) || '无'}`
        : null,
      qizhengFocus: qizhengPalaces(['妻妾']),
      vedicFocus: vedicData ? joinHecanAnchors(`D9 上升${vedicData.lagna.d9SignZh}、金星${vedicData.grahas.venus.d9SignZh}`, depth.vedic.relationship, depth.vedic.dosha) : null,
      suyaoFocus: depth.suyao.natal || null,
      humanDesignFocus: humanDesignData
        ? `人生角色${humanDesignData.profile.code}、${humanDesignData.definition.nameZh}、${humanDesignData.definedChannels.length} 条通道`
        : null,
    }),
    ...(topicDimension ? [topicDimension] : []),
    ...(hasTiming ? [timing] : []),
  ];

  const directionConflicts: string[] = [];
  if (baziChart && bazhaiData) {
    const unfavorable = baziChart.usefulGod.unfavorableWuxing;
    const favorable = baziChart.usefulGod.favorableWuxing;
    for (const m of bazhaiData.mingPalaces) {
      const goodDirs = m.palaces.filter((p) => p.label === '生气' || p.label === '延年' || p.label === '天医');
      for (const p of goodDirs) {
        const hitUnfavorable = unfavorable.filter((el) => dirMatchesWuxing(p.direction, el));
        if (hitUnfavorable.length > 0) {
          directionConflicts.push(
            `八宅${m.gua}卦「${p.label}」吉方在${p.direction}，与八字忌神「${hitUnfavorable.join('、')}」方位重叠；权衡边界：八字定行业/材质/人事主线，八宅仅作宅内动静参考，宜优先选用与八字喜用（${favorable.join('、') || '中和'}）一致的其它吉方`,
          );
        }
      }
    }
  }

  return {
    topic,
    topicLabel: topicLabels[topic],
    dimensions,
    baziZiweiAlignment: corroborations.alignment ?? null,
    baziZiweiCorroboration: corroborations.baziZiwei ?? null,
    pairedCorroborations: corroborations.pairedCorroborations,
    directionConflicts,
    note: rules.synthesisNote,
  };
}

export const depthGlossary = rules.depthGlossary as { [K in keyof typeof rules.depthGlossary]: MingluGlossaryEntry };

export function collectMatchedGlossary(computed: MingluComputed, depth: ReturnType<typeof extractMingluDepth>) {
  const baziData = computed.baziResult.data;
  const dayStems = new Set<string>();
  const tenGods = new Set<string>();
  const shenshaNames = new Set<string>();
  let hasExternalPattern = Boolean(computed.patternRelations?.specialPatterns.length);
  for (const chart of baziData.chart ? [baziData.chart] : baziData.unknown?.segments ?? []) {
    dayStems.add(chart.pillars.day.gan);
    for (const item of chart.natalFacts.tenGodDistribution) {
      if (item.visible.length || item.hidden.length) tenGods.add(item.tenGod);
    }
    for (const item of chart.shensha.global) shenshaNames.add(item.name);
    for (const item of chart.shensha.entries) shenshaNames.add(item.name);
    hasExternalPattern ||= /从|专旺|化气|曲直/u.test(chart.patternOverview.pattern ?? '');
  }
  const ziweiData = computed.ziweiResult?.data;
  const ziweiStars = new Set<string>();
  if (ziweiData && 'unknown' in ziweiData) {
    for (const candidate of ziweiData.unknown.candidates) {
      for (const star of collectZiweiMajorStars(candidate.chart.natal.palaces)) ziweiStars.add(star);
      if (ziweiStars.has('紫微') && ziweiStars.has('天府')) break;
    }
  } else if (ziweiData) {
    for (const star of collectZiweiMajorStars(ziweiData.natal.palaces)) ziweiStars.add(star);
  }
  const qizheng = computed.qizhengResult?.data;
  const qimen = computed.qimenLifetimeResult?.data;
  const glossaryChecks = {
    extraPalaces: baziData.chart?.extraPalaces, externalPattern: hasExternalPattern,
    unknownTime: baziData.input.birth?.clock.kind === 'unknown' && baziData.unknown,
    qizheng, timeLords: qizheng?.timeLords, qimen: qimen?.baseChart,
    yearStem: qimen?.personalMarkers.some((marker) => marker.markerType === 'yearStem'),
    vedic: computed.vedicResult, suyao: computed.suyaoResult,
    humanDesign: computed.humanDesignResult, maya: computed.mayaResult,
  };
  const additionalTerms = (Object.keys(glossaryChecks) as (keyof typeof glossaryChecks)[])
    .flatMap((key) => glossaryChecks[key] ? rules.additionalGlossary[key] : []);
  const base = selectMingluGlossary({
    dayStems: [...dayStems],
    tenGods: [...tenGods],
    shenshaNames: [...shenshaNames],
    ziweiStars: [...ziweiStars],
    hasZiwei: !!computed.ziweiResult,
    hasAstrolabe: !!computed.astrolabeResult,
    hasBazhai: !!computed.bazhaiResult,
    additionalTerms,
  });
  const advancedMatches = {
    qizhengPatterns: depth.qizheng.patterns,
    measuredLimit: depth.qizheng.limit,
    sav: depth.vedic.sav,
    gochara: depth.vedic.transit,
    dosha: depth.vedic.dosha,
    suyaoNatal: depth.suyao.natal,
    suyaoTiming: depth.suyao.timing,
    hdReturns: depth.humanDesign.returns,
    hdTransit: depth.humanDesign.transit,
    mayaAnnual: depth.maya.annual,
    mayaCastle: depth.maya.castle,
  };
  return [...base, ...(Object.keys(advancedMatches) as Array<keyof typeof advancedMatches>)
    .filter((key) => advancedMatches[key])
    .map((key) => depthGlossary[key])];
}
