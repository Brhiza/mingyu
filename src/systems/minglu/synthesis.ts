import tables from '../data/minglu-tables.json';
import rules from '../data/minglu-copy.json';
import { indexBy } from '../shared/declarative';
import { asStr } from '../hecan/read-chart';
import { QIZHENG_PALACE_RULERS, qizhengStarName } from '../qizheng/tradition';
import { indexAstrolabeNatal } from '../shared/natal-summary';
import { describeQimenLifetimeTiming } from '../qimen-lifetime';
import { lunarToCivilDate } from '../birth-time';
import { civilDateAtReference, parseIsoTimestamp } from '../shared/civil-time';
import { resolveIsMinor } from '../minor-guard';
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
import { buildMingluBaseTimingFocus, buildMingluExplicitTopicDimension } from './topic-synthesis';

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

export function resolveMingluSubjectAge(computed: MingluComputed, question = ''): { age: number | null; isMinor: boolean } {
  const refIso = computed.subsystemSources.timingReference ?? computed.subsystemSources.currentTime;
  if (!refIso || !Number.isFinite(parseIsoTimestamp(refIso))) {
    return { age: null, isMinor: resolveIsMinor({ question }) };
  }
  const birth = computed.baziResult.data.input?.birth;
  const tzOpt = birth?.timeZoneId
    ? { timeZoneId: birth.timeZoneId }
    : { timezone: birth?.timezone ?? 8 };
  const ref = civilDateAtReference(refIso, tzOpt, 8);
  let birthYmd: { year: number; month: number; day: number } | null = null;
  if (birth?.calendar === 'lunar') {
    const civil = lunarToCivilDate(birth.year, birth.month, birth.day, birth.leapMonth);
    birthYmd = { year: civil.year, month: civil.month, day: civil.day };
  } else if (birth) {
    birthYmd = { year: birth.year, month: birth.month, day: birth.day };
  } else {
    const localMatch = computed.baziResult.data.chart?.basis.localDateTime?.match(/^(-?\d+)-(\d{2})-(\d{2})/u);
    if (localMatch) {
      birthYmd = { year: Number(localMatch[1]), month: Number(localMatch[2]), day: Number(localMatch[3]) };
    }
  }
  if (!birthYmd) return { age: null, isMinor: resolveIsMinor({ question }) };
  let age = ref.year - birthYmd.year;
  if (ref.month < birthYmd.month || (ref.month === birthYmd.month && ref.day < birthYmd.day)) age -= 1;
  age = Math.max(0, age);
  return { age, isMinor: resolveIsMinor({ birth: birthYmd, ref, question }) };
}

export function buildCrossSynthesis(
  computed: MingluComputed,
  topic: NonNullable<NonNullable<MingluInput['prompt']>['topic']>,
  depth: ReturnType<typeof extractMingluDepth>,
  question = '',
) {
  const { isMinor } = resolveMingluSubjectAge(computed, question);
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
    const occupants = qizhengData.stars.filter((star) => star.palace === name).map((star) => star.name);
    return [name + '（' + palace.signBranch + '宫）主' + ruler
      + (rulerStar ? '落' + rulerStar.palace : '')
      + '·守宫' + (occupants.join('、') || '无')];
  }).join('；') : null;
  const timing = synthesisDimension('timing', rules.synthesisLabels['timing'], buildMingluBaseTimingFocus(computed, depth, timingFor));
  const topicDimension = buildMingluExplicitTopicDimension(computed, topic, depth, isMinor, timing);
  const mergedTiming = topic === 'timing' && topicDimension
    ? {
        ...timing,
        ...Object.fromEntries(Object.entries(topicDimension).filter(([, value]) => value !== null)),
        id: 'timing',
        label: topicDimension.label,
      }
    : timing;
  const timingFields = [mergedTiming.baziFocus, mergedTiming.ziweiFocus, mergedTiming.astrolabeFocus, mergedTiming.qizhengFocus, mergedTiming.qimenFocus, mergedTiming.vedicFocus].filter((v): v is string => Boolean(v));
  const posTimingCount = timingFields.filter((v) => /喜用|禄|科|合|顺|旺|助/.test(v) && !/无|期外/.test(v)).length;
  const negTimingCount = timingFields.filter((v) => /忌|冲|克|破|迫|刑|空|煞/.test(v)).length;
  if (mergedTiming.baziFocus && timingFields.length >= 2) {
    mergedTiming.baziFocus = `${mergedTiming.baziFocus}［多盘共振：${posTimingCount}顺/${negTimingCount}压］`;
  }
  const hasTiming = topic === 'timing' || (Object.keys(emptyFocus) as (keyof SynthesisFocus)[]).some((key) => timing[key]);
  const dstHouseWarn = '';
  const careerWealthDim = synthesisDimension('career-wealth', isMinor ? '学业志向与日常用度' : rules.synthesisLabels['career-wealth'], {
    baziFocus: baziChart
      ? `月${baziChart.pillars.month.ganZhi}(${baziChart.pillars.month.tenGod})、时${baziChart.pillars.hour.ganZhi}(${baziChart.pillars.hour.tenGod})；喜${baziChart.usefulGod.favorableWuxing.join('') || '待定'}${baziChart.usefulGod.unfavorableWuxing.length ? `·忌${baziChart.usefulGod.unfavorableWuxing.join('')}` : ''}`
      : '需先确定出生时辰以核对时柱与最终用神落位',
    ziweiFocus: ziweiExact
      ? `官禄（${ziweiMajorStars('官禄')}）、财帛（${ziweiMajorStars('财帛')}）`
      : null,
    astrolabeFocus: astroData
      ? `天顶${asStr(astroAngles.get('mc')?.sign)}；10宫:${astroHouseStars(10) || '无'}·9宫:${astroHouseStars(9) || '无'}·2宫:${astroHouseStars(2) || '无'}`
      : null,
    qizhengFocus: qizhengData ? qizhengPalaces(['官禄', '财帛']) : null,
    qimenFocus: qimenData?.stages ? `终身局分 ${qimenData.stages.length} 阶段` : null,
    bazhaiFocus: bazhaiData && bazhaiData.houses?.length
      ? `生气方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '生气')?.direction ?? '').join('/')}；延年方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '延年')?.direction ?? '').join('/')}`
      : null,
    vedicFocus: vedicData
      ? `灵魂星${vedicData.atmakaraka.zhName}（D1 第${vedicData.atmakaraka.houseD1}宫）`
      : null,
    mayaFocus: mayaData ? `${mayaData.wavespell.nameZh.endsWith('波符') ? mayaData.wavespell.nameZh : `${mayaData.wavespell.nameZh}波符`}第${mayaData.wavespell.day}天` : null,
  });
  const relationshipsDim = synthesisDimension('relationships', isMinor ? '同伴协作与长幼沟通' : rules.synthesisLabels['relationships'], {
    baziFocus: baziChart
      ? (() => {
          if (isMinor) {
            return `日支人际互动位${baziChart.pillars.day.zhi}（藏${baziChart.pillars.day.hiddenStems.map((h) => `${h.stem}${h.tenGod}`).join('、')}）`;
          }
          const spouseGodSet = computed.baziResult.data.input?.gender === 'female'
            ? new Set(['正官', '七杀'])
            : computed.baziResult.data.input?.gender === 'male'
              ? new Set(['正财', '偏财'])
              : null;
          const hasSpouseStar = spouseGodSet
            ? (['year', 'month', 'day', 'hour'] as const).some((pos) => {
                const p = baziChart.pillars[pos];
                return (pos !== 'day' && spouseGodSet.has(p.tenGod)) || p.hiddenStems.some((h) => spouseGodSet.has(h.tenGod));
              })
            : true;
          const missingNote = spouseGodSet && !hasSpouseStar
            ? `；${computed.baziResult.data.input?.gender === 'female' ? '夫星（官杀）' : '财星（妻星）'}原局明暗皆缺`
            : '';
          return `日支夫妻宫${baziChart.pillars.day.zhi}（藏${baziChart.pillars.day.hiddenStems.map((h) => `${h.stem}${h.tenGod}`).join('、')}）${missingNote}`;
        })()
      : `日支候选：${computed.baziResult.data.unknown?.possible.day.map((gz) => gz[1]).join('、') ?? '跨日界多候选'}`,
    ziweiFocus: ziweiExact
      ? (isMinor
        ? `人际互动位（${ziweiMajorStars('夫妻')}）、福德宫（${ziweiMajorStars('福德')}）`
        : `夫妻宫（${ziweiMajorStars('夫妻')}）、福德宫（${ziweiMajorStars('福德')}）`)
      : null,
    astrolabeFocus: astroData
      ? `下降点${asStr(astroAngles.get('desc')?.sign)}；金星${asStr(astroPoints.get('venus')?.sign)}（第${String(astroPoints.get('venus')?.house ?? '')}宫）、第7宫星体：${astroHouseStars(7) || '无'}`
      : null,
    qizhengFocus: isMinor
      ? qizhengPalaces(['妻妾'])?.replace(/妻妾/gu, '人际互动位') ?? null
      : qizhengPalaces(['妻妾']),
    vedicFocus: vedicData ? joinHecanAnchors(`D9升${vedicData.lagna.d9SignZh.replace(/座/u, '')}·金${vedicData.grahas.venus.d9SignZh.replace(/座/u, '')}`, !isMinor ? depth.vedic.dosha : null) : null,
    suyaoFocus: depth.suyao.natal ? depth.suyao.natal.replace(/^二十八宿演禽本命值日宿/u, '演禽') : null,
    humanDesignFocus: humanDesignData
      ? `${humanDesignData.profile.code}·${humanDesignData.definition.nameZh}·${humanDesignData.definedChannels.length}通道`
      : null,
  });
  const extraTopicDim = (topic === 'family' || topic === 'health') && topicDimension ? [topicDimension] : [];
  const dimensions = [
    synthesisDimension('temperament', rules.synthesisLabels['temperament'], {
      baziFocus: baziChart
        ? `日主${baziChart.pillars.day.gan}${baziChart.pillars.day.stemElement}·${baziChart.strength.status}·${baziChart.patternOverview.pattern}·用${baziChart.usefulGod.useful}`
        : '出生时段未定（见各候选四柱与用神方向）',
      ziweiFocus: ziweiExact
        ? `命${ziweiExact.natal.soulBranch}（${ziweiMajorStars('命宫', '无主星')}）·身${ziweiExact.natal.bodyBranch}·${ziweiExact.natal.fiveElementsClass}`
        : null,
      astrolabeFocus: astroData
        ? `日${asStr(astroPoints.get('sun')?.sign)}·月${asStr(astroPoints.get('moon')?.sign)}·升${asStr(astroAngles.get('asc')?.sign)}${dstHouseWarn}（${astroData.distributions.elements.map((e) => `${e.label}${e.members.length}`).join('/')}）`
        : null,
      qizhengFocus: qizhengData
        ? `命宫${qizhengPalaceByName.get('命宫')?.signBranch ?? ''}宫（命主${qizhengData.mingZhu}，度主${qizhengData.mingDu.duZhu}）${dstHouseWarn}`
        : null,
      qimenFocus: qimenData?.baseChart
        ? `${qimenData.baseChart.isYangDun ? '阳遁' : '阴遁'}${qimenData.baseChart.juShu}局（值符${qimenData.baseChart.zhiFu}、值使${qimenData.baseChart.zhiShi}）`
        : null,
      bazhaiFocus: bazhaiData
        ? `命卦${bazhaiData.mingPalaces.map((m) => `${m.gua}卦`).join(' / ')}`
        : null,
      vedicFocus: vedicData
        ? `升${vedicData.lagna.signZh.replace(/座/u, '')}·月宿${vedicData.dashas.birthMoonNakshatra.suyaoZh}`
        : null,
      suyaoFocus: suyaoData
        ? `农历${suyaoData.lunarMansion.fullName}${suyaoData.clockProvided ? `·真宿${suyaoData.siderealMansion.fullName}` : ''}`
        : null,
      humanDesignFocus: humanDesignData
        ? `${humanDesignData.type.nameZh} · ${humanDesignData.type.strategyZh.replace(/（Wait for the Invitation）/gu, '')} · ${humanDesignData.authority.nameZh.replace(/（太阳神经丛）/gu, '')}`
        : null,
      mayaFocus: mayaData ? `Kin ${mayaData.kin} ${mayaData.fullName}` : null,
    }),
    (topic === 'career' || topic === 'wealth') && topicDimension ? topicDimension : careerWealthDim,
    topic === 'relationships' && topicDimension ? topicDimension : relationshipsDim,
    ...extraTopicDim,
    ...(hasTiming ? [mergedTiming] : []),
  ];

  const directionConflicts: string[] = [];
  if (baziChart && bazhaiData) {
    const unfavorable = baziChart.usefulGod.unfavorableWuxing;
    for (const m of bazhaiData.mingPalaces) {
      const goodDirs = m.palaces.filter((p) => p.label === '生气' || p.label === '延年' || p.label === '天医');
      for (const p of goodDirs) {
        const hitUnfavorable = unfavorable.filter((el) => dirMatchesWuxing(p.direction, el));
        if (hitUnfavorable.length > 0) {
          directionConflicts.push(
            `八宅${m.gua}卦「${p.label}」吉方（${p.direction}）属宅内命卦空间理气，八字五行忌「${hitUnfavorable.join('、')}」属命局平衡参数，二者分属不同范式、无共同量纲，严禁以八字五行喜忌否决或改选八宅吉方`,
          );
          break;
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
