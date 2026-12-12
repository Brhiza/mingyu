import tables from '../data/minglu-tables.json';
import { indexBy } from '../shared/declarative';
import { asStr } from '../hecan/read-chart';
import { QIZHENG_PALACE_RULERS, qizhengStarName } from '../qizheng/tradition';
import { indexAstrolabeNatal } from '../shared/natal-summary';
import { baziZiweiThemes } from '../bazi-ziwei';
import { describeQimenLifetimeTiming } from '../qimen-lifetime';
import { parseIsoTimestamp } from '../shared/civil-time';
import { extractCompactTimingLine, joinHecanAnchors } from '../hecan/evidence';
import type { HecanComputedEntry, HecanSystemId } from '../hecan/meta';
import { chapters, topicLabels, type MingluComputed, type MingluInput } from './chart-cache';
import type { extractMingluDepth } from './synthesis';

type MingluDepth = ReturnType<typeof extractMingluDepth>;
type SynthesisFocus = Partial<Record<keyof typeof tables.emptyFocus, string | null>>;
const makeDimension = (id: string, label: string, focus: SynthesisFocus) => ({ id, label, ...tables.emptyFocus, ...focus });
export const wavespellText = (nameZh: string, day: number) => `${nameZh.endsWith('波符') ? nameZh : `${nameZh}波符`}第${day}天`;
export const tenGodCount = (chart: NonNullable<MingluComputed['baziResult']['data']['chart']>, gods: readonly string[]) =>
  gods.map((god) => {
    const item = chart.natalFacts.tenGodDistribution.find((d) => d.tenGod === god);
    return `${god}${(item?.visible.length ?? 0) + (item?.hidden.length ?? 0)}`;
  }).join('/');

function createCtx(computed: MingluComputed, depth: MingluDepth, isMinor: boolean) {
  const baziData = computed.baziResult.data, baziChart = baziData.chart ?? null;
  const ziweiData = computed.ziweiResult?.data;
  const ziweiExact = ziweiData && !('unknown' in ziweiData) ? ziweiData : null;
  const astroData = computed.astrolabeResult?.data ?? null, bazhaiData = computed.bazhaiResult?.data ?? null;
  const qizhengData = computed.qizhengResult?.data ?? null, qimenData = computed.qimenLifetimeResult?.data ?? null;
  const vedicData = computed.vedicResult?.data ?? null, suyaoData = computed.suyaoResult?.data ?? null;
  const humanDesignData = computed.humanDesignResult?.data ?? null, mayaData = computed.mayaResult?.data ?? null;
  const ziweiPalaces = indexBy(ziweiExact?.natal.palaces ?? [], (p) => p.name);
  const qizhengPalaceByName = indexBy(qizhengData?.twelvePalaces ?? [], (p) => p.palace);
  const qizhengStarByName = new Map([...(qizhengData?.stars ?? [])].reverse().map((s) => [qizhengStarName(s.name), s]));
  const { pointById: astroPoints, angleById: astroAngles, houseStars: astroHouseStars } = indexAstrolabeNatal(astroData as Record<string, unknown> | undefined);

  const ziweiPalaceSummary = (names: readonly string[], withBrightness = false) => ziweiExact
    ? names.map((name) => {
        const palace = ziweiPalaces.get(name);
        if (!palace) return '';
        const stars = palace.majorStars.map((s) => (withBrightness ? `${s.name}${s.brightness ?? ''}` : s.name)).join('、') || '借对宫';
        const display = isMinor && name === '夫妻' ? '人际互动位' : (name.endsWith('宫') ? name : `${name}宫`);
        return `${display}${withBrightness ? palace.earthlyBranch : ''}（${stars}）`;
      }).filter(Boolean).join('、') || null
    : null;
  const qizhengPalaces = (names: readonly string[]) => qizhengData
    ? names.flatMap((name) => {
        const palace = qizhengPalaceByName.get(name);
        if (!palace) return [];
        const ruler = QIZHENG_PALACE_RULERS[palace.signBranch];
        const rulerStar = qizhengStarByName.get(qizhengStarName(ruler));
        const occupants = qizhengData.stars.filter((s) => s.palace === name).map((s) => s.name);
        const display = isMinor && name === '妻妾' ? '人际互动位' : name;
        return [`${display}（${palace.signBranch}宫）主${ruler}${rulerStar ? `落${rulerStar.palace}` : ''}·守宫${occupants.join('、') || '无'}`];
      }).join('；') || null
    : null;
  const bazhaiDirs = (labels: readonly string[]) => {
    if (!bazhaiData?.mingPalaces.length) return null;
    const parts = labels.map((label) => {
      const dirs = [...new Set(bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === label)?.direction).filter(Boolean))];
      return dirs.length ? `${label}方:${dirs.join('/')}` : '';
    }).filter(Boolean);
    return parts.length ? `${bazhaiData.mingPalaces.map((m) => `${m.gua}卦`).join('/')}·${parts.join('、')}` : null;
  };
  const qimenTopic = (topics: readonly string[]) => {
    if (!qimenData?.topicCandidates?.length) return null;
    const gongs = new Map((qimenData.baseChart?.jiuGongGe ?? []).map((g) => [g.gong, g.name]));
    return topics.flatMap((id) => {
      const found = qimenData.topicCandidates.find((c) => c.topic === id);
      return found ? [`${found.topicName}:${found.primaryPalaces.slice(0, 2).map((n) => gongs.get(n) ?? `${n}宫`).join('、') || '待查'}`] : [];
    }).join('；') || null;
  };
  const savAt = (house: number) => vedicData?.ashtakavarga?.savByHouse?.[house - 1];
  const varga = (key: 'd4' | 'd7' | 'd9' | 'd10' | 'd24') =>
    (vedicData?.vargas as Record<string, { lagna?: { signZh?: string }; grahas?: Record<string, { house?: number }> }> | undefined)?.[key];
  const sanitizeMinor = (text: string | null) => sanitizeMinorMingluText(text, isMinor);
  const hdAuth = (hd: NonNullable<typeof humanDesignData>) => hd.authority.nameZh.replace(/（[^）]+）/gu, '');
  const astroPt = (id: string) => asStr(astroPoints.get(id)?.sign);
  const astroAng = (id: string) => asStr(astroAngles.get(id)?.sign);
  return {
    baziData, baziChart, ziweiExact, astroData, bazhaiData, qizhengData, qimenData, vedicData, suyaoData, humanDesignData, mayaData, depth,
    astroPoints, astroHouseStars, ziweiPalaceSummary, qizhengPalaces, bazhaiDirs, qimenTopic, savAt, varga, sanitizeMinor, hdAuth, astroPt, astroAng,
  };
}

export function sanitizeMinorMingluText(text: string | null, isMinor: boolean): string | null {
  return text && isMinor
    ? text.replace(/夫妻宫?/gu, '人际互动位').replace(/妻妾/gu, '人际互动位').replace(/婚恋|配偶|姻缘|夫星|妻星/gu, '人际互动')
    : text;
}

function compactHdTiming(raw: string): string {
  return raw
    .replace(/(\d{4}-\d{2}-\d{2}) \d{2}:\d{2}:\d{2}/gu, '$1')
    .replace(/｜土星回归[^｜]+｜天王星对分[^｜]+｜凯龙星回归[^｜]+/gu, '')
    .replace(/（(?:心中心|脾中心|阿贾那|太阳神经丛)）/gu, '')
    .replace(/；临时定义[^｜]+/gu, '')
    .replace(/（\d{4}-\d{2}-\d{2}）/gu, '')
    .replace(/临时类型由([^｜]+)变为/u, '$1→')
    .replace(/过境叠盘：/u, '过境');
}

export function buildMingluBaseTimingFocus(
  computed: MingluComputed,
  depth: MingluDepth,
  timingForArg?: (id: HecanSystemId) => string | null,
): SynthesisFocus {
  const timingFor = timingForArg ?? ((id: HecanSystemId) => {
    const result = computed[chapters[id].result];
    const entry: HecanComputedEntry | null = result && 'input' in result.data ? { systemId: id, payload: { ...result.data.input }, result } : null;
    return entry ? extractCompactTimingLine(id, entry) : null;
  });
  const astroData = computed.astrolabeResult?.data;
  const qimenData = computed.qimenLifetimeResult?.data;
  const astroFlow = astroData?.flow;
  const annual = astroFlow?.profection?.status === 'calculated' ? astroFlow.profection.annual : null;
  const solarReturn = astroFlow?.solarReturn?.status === 'calculated' ? astroFlow.solarReturn.previousUtcDateTime : null;
  const transit = astroFlow?.transit?.aspects[0];
  const hdRaw = joinHecanAnchors(depth.humanDesign.returns, depth.humanDesign.transit);
  const qimenFlow = qimenData
    ? describeQimenLifetimeTiming(qimenData, parseIsoTimestamp(computed.subsystemSources.timingReference ?? ''))
        ?.replace(/，主导宫/u, '·').replace(/；岁干[^\s；]+/u, '') ?? null
    : null;
  return {
    baziFocus: timingFor('bazi'),
    ziweiFocus: timingFor('ziwei'),
    astrolabeFocus: joinHecanAnchors(
      annual && `年小限${annual.house}宫${annual.signZh}(年主${annual.lordZh})`,
      solarReturn && `太阳返照${solarReturn.slice(0, 10)}`,
      transit && `${transit.movingName}${transit.label}${transit.natalName}`,
    ) || null,
    qizhengFocus: depth.qizheng.limit || null,
    qimenFocus: qimenFlow,
    vedicFocus: depth.vedic.transit
      ? timingFor('vedic')
          ?.replace(/（\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}）/gu, '')
          .replace(/｜行运过境：/u, '｜')
          .replace(/｜土星未处萨迪或小滞运/u, '')
          .replace(/过境月亮起第(\d+)宫（([^）]+)）/u, '$1宫($2)')
          .replace(/ \/ /gu, '/') ?? null
      : null,
    suyaoFocus: depth.suyao.timing
      ? depth.suyao.timing
          .replace(/^\d{4}-\d{2}-\d{2}：/u, '')
          .replace(/，参考日在期外/u, '(期外)')
          .replace(/农历\d+年流年宿/u, '流年')
      : null,
    humanDesignFocus: hdRaw ? compactHdTiming(hdRaw) : null,
    mayaFocus: joinHecanAnchors(depth.maya.annual, depth.maya.castle)
      ?.replace(/，个人流年/u, '·').replace(/生日换年/u, '换年').replace(/52年四城堡：/u, '') ?? null,
  };
}

function buildTimingFallbackFocus(computed: MingluComputed, depth: MingluDepth, ctx: ReturnType<typeof createCtx>, baseTiming?: SynthesisFocus): SynthesisFocus {
  const base = baseTiming ?? buildMingluBaseTimingFocus(computed, depth);
  return {
    ...base,
    baziFocus: base.baziFocus ?? (ctx.baziChart ? `日主${ctx.baziChart.pillars.day.gan}·用${ctx.baziChart.usefulGod.useful}` : null),
    qimenFocus: base.qimenFocus ?? (ctx.qimenData?.stages ? `终身局分${ctx.qimenData.stages.length}阶段` : null),
    vedicFocus: base.vedicFocus ?? (ctx.vedicData ? `月宿${ctx.vedicData.dashas.birthMoonNakshatra.suyaoZh}` : null),
  };
}

export function buildMingluExplicitTopicDimension(
  computed: MingluComputed,
  topic: NonNullable<NonNullable<MingluInput['prompt']>['topic']>,
  depth: MingluDepth,
  isMinor: boolean,
  baseTiming?: SynthesisFocus,
) {
  if (topic === 'overview') return null;
  const ctx = createCtx(computed, depth, isMinor);
  const { baziData, baziChart, astroData, vedicData, suyaoData, humanDesignData, mayaData } = ctx;
  const baseLabel = isMinor && topic === 'career' ? '学业志向与成长方向'
    : isMinor && topic === 'wealth' ? '日常用度与家境基础'
    : isMinor && topic === 'relationships' ? '同伴协作与长幼沟通' : topicLabels[topic];
  const label = topic === 'health' ? `${baseLabel}（非医疗诊断）` : baseLabel;
  if (topic === 'timing') return makeDimension('timing', label, buildTimingFallbackFocus(computed, depth, ctx, baseTiming));

  const d4 = ctx.varga('d4'), d7 = ctx.varga('d7'), d10 = ctx.varga('d10'), d24 = ctx.varga('d24');
  if (topic === 'family' || topic === 'health') {
    const theme = baziZiweiThemes.find(({ id }) => id === (topic === 'family' ? 'family' : 'wellbeing'))!;
    const pillars = baziChart && theme.pillars.map((pos) => {
      const { ganZhi, tenGod, hiddenStems } = baziChart.pillars[pos];
      return `${tables.labels[pos]}柱${ganZhi}（${tenGod}；藏${hiddenStems.map(({ stem, tenGod: god }) => stem + god).join('、')}）`;
    }).join('、');
    return makeDimension(topic, label, {
      baziFocus: baziChart ? joinHecanAnchors(pillars, topic === 'health' ? `月令${baziChart.pillars.month.zhi}、日主${baziChart.strength.status}；调候取向${baziChart.climateDecision.referenceOrder.join('、') || '未列'}` : null) : null,
      ziweiFocus: ctx.ziweiPalaceSummary(theme.palaces, true),
      astrolabeFocus: astroData ? (topic === 'family'
        ? `天底${ctx.astroAng('ic')}；4宫:${ctx.astroHouseStars(4) || '无'}·月${ctx.astroPt('moon')}(${String(ctx.astroPoints.get('moon')?.house ?? '?')}宫)`
        : `6宫:${ctx.astroHouseStars(6) || '无'}·12宫:${ctx.astroHouseStars(12) || '无'}·火${ctx.astroPt('mars')}/土${ctx.astroPt('saturn')}`) : null,
      qizhengFocus: ctx.qizhengPalaces(topic === 'family' ? ['父母', '兄弟', '男女', '田宅'] : ['疾厄', '福德']),
      qimenFocus: ctx.qimenTopic(topic === 'family' ? ['family', 'children'] : ['health']),
      bazhaiFocus: ctx.bazhaiDirs(topic === 'family' ? ['延年', '天医'] : ['天医', '绝命']),
      vedicFocus: vedicData ? (topic === 'family'
        ? joinHecanAnchors(d4?.lagna?.signZh && `D4升${d4.lagna.signZh}(月${d4.grahas?.moon?.house ?? '?'}宫)`, d7?.lagna?.signZh && `D7升${d7.lagna.signZh}`, ctx.savAt(4) !== undefined ? `4宫SAV${ctx.savAt(4)}点` : null)
        : joinHecanAnchors(`1/6/8宫SAV(${ctx.savAt(1) ?? '?'}/${ctx.savAt(6) ?? '?'}/${ctx.savAt(8) ?? '?'}点)`, d24?.lagna?.signZh && `D24升${d24.lagna.signZh}`, depth.vedic.shadbala ? depth.vedic.shadbala.split('（')[0] : null)) : null,
      suyaoFocus: suyaoData?.person1 ? `${suyaoData.person1.lunarMansion.fullName}(${suyaoData.person1.lunarMansion.category7})${depth.suyao.natal ? `·${depth.suyao.natal.replace(/^二十八宿演禽本命值日宿/u, '演禽')}` : ''}` : null,
      humanDesignFocus: humanDesignData ? (topic === 'family' ? `${humanDesignData.profile.code}·${humanDesignData.definition.nameZh}` : `${humanDesignData.definedCenters.includes('spleen') ? '直觉中心有定义' : '直觉中心开放'}·${ctx.hdAuth(humanDesignData)}`) : null,
      mayaFocus: mayaData ? (topic === 'family' ? `地球家族:${mayaData.earthFamilyZh}·支持${mayaData.oracle.analog.fullName}` : `${mayaData.tone.nameZh}(${mayaData.tone.essenceZh})·${mayaData.seal.essenceZh}`) : null,
    });
  }

  if (topic === 'career' || topic === 'wealth') {
    const isCareer = topic === 'career';
    return makeDimension(topic, label, {
      baziFocus: baziChart ? (isCareer
        ? `月${baziChart.pillars.month.ganZhi}(${baziChart.pillars.month.tenGod})、时${baziChart.pillars.hour.ganZhi}(${baziChart.pillars.hour.tenGod})；${baziChart.patternOverview.pattern}·用${baziChart.usefulGod.useful}（${tenGodCount(baziChart, ['正官', '七杀', '正印'])}）`
        : `财星(${tenGodCount(baziChart, ['正财', '偏财'])})；日主${baziChart.strength.status}·喜${baziChart.usefulGod.favorableWuxing.join('') || '待定'}·日时支${baziChart.pillars.day.zhi}/${baziChart.pillars.hour.zhi}`) : '时辰未定，参月柱十神与候选格局',
      ziweiFocus: ctx.ziweiPalaceSummary(isCareer ? (isMinor ? ['官禄', '父母', '命宫'] : ['官禄', '迁移', '命宫']) : ['财帛', '田宅', '官禄']),
      astrolabeFocus: astroData ? (isCareer
        ? `天顶${ctx.astroAng('mc')}；10宫:${ctx.astroHouseStars(10) || '无'}·6宫:${ctx.astroHouseStars(6) || '无'}·土${ctx.astroPt('saturn')}`
        : `2宫:${ctx.astroHouseStars(2) || '无'}·8宫:${ctx.astroHouseStars(8) || '无'}·木${ctx.astroPt('jupiter')}·金${ctx.astroPt('venus')}`) : null,
      qizhengFocus: ctx.qizhengPalaces(isCareer ? ['官禄', '迁移'] : ['财帛', '田宅']),
      qimenFocus: ctx.qimenTopic(isCareer ? (isMinor ? ['academic', 'career'] : ['career']) : ['wealth']),
      bazhaiFocus: ctx.bazhaiDirs(isCareer ? ['生气', '延年'] : ['生气', '天医']),
      vedicFocus: vedicData ? (isCareer
        ? joinHecanAnchors(`D10升${vedicData.lagna.d10SignZh.replace(/座/u, '')}·十宫主${vedicData.dashamsha.tenthLord.nameZh}落D10第${vedicData.dashamsha.tenthLord.d10House}宫${vedicData.dashamsha.tenthLord.d10SignZh}`, isMinor && d24?.lagna?.signZh ? `D24升${d24.lagna.signZh}` : d10?.lagna?.signZh ? `D10(${d10.lagna.signZh})` : null, depth.vedic.career || null)
        : joinHecanAnchors(d4?.lagna?.signZh && `D4升${d4.lagna.signZh}(木${d4.grahas?.jupiter?.house ?? '?'}宫)`, `2/11宫SAV(${ctx.savAt(2) ?? '?'}/${ctx.savAt(11) ?? '?'}点)`, `灵魂星${vedicData.atmakaraka.zhName}`)) : null,
      suyaoFocus: suyaoData?.person1 ? `${suyaoData.person1.lunarMansion.fullName}(${suyaoData.person1.lunarMansion.category7})·${suyaoData.person1.weekday.yaoName}` : null,
      humanDesignFocus: humanDesignData ? `${humanDesignData.type.nameZh}·${ctx.hdAuth(humanDesignData)}·${humanDesignData.definedChannels.slice(0, 2).map((c) => c.nameZh).join('、') || '开放通道'}` : null,
      mayaFocus: mayaData ? `${wavespellText(mayaData.wavespell.nameZh, mayaData.wavespell.day)}·指引${mayaData.oracle.guide.fullName}` : null,
    });
  }

  // topic === 'relationships'
  const baziRel = baziChart ? (() => {
    if (isMinor) return `日支人际互动位${baziChart.pillars.day.zhi}（藏${baziChart.pillars.day.hiddenStems.map((h) => `${h.stem}${h.tenGod}`).join('、')}）`;
    const gender = baziData.input?.gender;
    const spouseGods = gender === 'female' ? new Set(['正官', '七杀']) : gender === 'male' ? new Set(['正财', '偏财']) : null;
    const hasSpouse = spouseGods ? (['year', 'month', 'day', 'hour'] as const).some((pos) => (pos !== 'day' && spouseGods.has(baziChart.pillars[pos].tenGod)) || baziChart.pillars[pos].hiddenStems.some((h) => spouseGods.has(h.tenGod))) : true;
    const missing = spouseGods && !hasSpouse ? `；${gender === 'female' ? '夫星（官杀）' : '财星（妻星）'}原局明暗皆缺` : '';
    return `日支夫妻宫${baziChart.pillars.day.zhi}（藏${baziChart.pillars.day.hiddenStems.map((h) => `${h.stem}${h.tenGod}`).join('、')}）${missing}`;
  })() : `日支候选：${baziData.unknown?.possible.day.map((gz) => gz[1]).join('、') ?? '跨日界多候选'}`;
  return makeDimension('relationships', label, {
    baziFocus: baziRel,
    ziweiFocus: ctx.ziweiPalaceSummary(isMinor ? ['夫妻', '福德', '交友'] : ['夫妻', '福德']),
    astrolabeFocus: astroData ? `下降点${ctx.astroAng('desc')}；金星${ctx.astroPt('venus')}（第${String(ctx.astroPoints.get('venus')?.house ?? '')}宫）、第7宫星体：${ctx.astroHouseStars(7) || '无'}` : null,
    qizhengFocus: ctx.qizhengPalaces(['妻妾']),
    qimenFocus: ctx.sanitizeMinor(ctx.qimenTopic(isMinor ? ['partnership'] : ['marriage', 'partnership'])),
    bazhaiFocus: ctx.bazhaiDirs(['延年', '伏位']),
    vedicFocus: vedicData ? joinHecanAnchors(`D9升${vedicData.lagna.d9SignZh.replace(/座/u, '')}·金${vedicData.grahas.venus.d9SignZh.replace(/座/u, '')}`, `7宫SAV(${ctx.savAt(7) ?? '?'}点)`, !isMinor ? depth.vedic.dosha : null) : null,
    suyaoFocus: depth.suyao.natal ? depth.suyao.natal.replace(/^二十八宿演禽本命值日宿/u, '演禽') : null,
    humanDesignFocus: humanDesignData ? `${humanDesignData.profile.code}·${humanDesignData.definition.nameZh}·${humanDesignData.definedChannels.length}通道` : null,
    mayaFocus: mayaData ? `支持${mayaData.oracle.analog.fullName}·推动${mayaData.oracle.occult.fullName}` : null,
  });
}

export { buildMingluQuestionTopicLens } from './question-topic-lens';
