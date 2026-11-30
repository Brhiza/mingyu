import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import type { RuntimeContext } from '../runtime-context';
import type { mingluInput } from '../schemas/birth';
import { getOppositeSeasonBranch } from './ganzhi-foundation';
import { astrolabeIndependent } from './astrolabe';
import { bazhai } from './bazhai';
import { baziIndependent } from './bazi';
import { buildPatternRelations, formatPatternRelations } from './bazi/pattern-relations';
import { qizheng, toLegacyQizhengChart } from './qizheng';
import { qimenLifetime } from './qimen-lifetime';
import { collectZiweiMajorStars, selectZiweiClassicsForPalaces, ziweiIndependent } from './ziwei';
import {
  formatCorroborationSection,
  formatCrossSystemBalanceSection,
} from './bazi-ziwei-corroboration';
import { resolveBirthClock } from './birth-time';
import { evaluateHecanCorroborations, formatPairedCorroborationSection } from './hecan/corroboration';
import {
  extractCompactTimingLine,
  extractHumanDesignDepth,
  extractMayaDepth,
  extractQizhengDepth,
  extractSuyaoDepth,
  extractVedicDepth,
  joinHecanAnchors,
} from './hecan/evidence';
import type { HecanComputedEntry, HecanSystemId } from './hecan/meta';
import { ORIGINAL_MINGLU_GLOSSARY_ENTRIES, selectMingluGlossary, type MingluGlossaryEntry } from './minglu-glossary';
import { buildMethodSituationDigest } from './situation-digest';
import { dedupeExcerpts, formatClassicExcerpts, selectBaziClassics, selectBazhaiClassics } from './classics';

type Input = z.infer<typeof mingluInput>;
export type MingluSource = Omit<Input, 'question' | 'currentTime' | 'prompt'>;

const topicLabels: Record<NonNullable<NonNullable<Input['prompt']>['topic']>, string> = {
  overview: '综合命录总览',
  career: '事业与职业路径',
  wealth: '财富与资源配置',
  relationships: '情感与人际关系',
  family: '家庭与六亲结构',
  health: '身心状态与节律',
  timing: '岁运与阶段节奏',
};

function buildSections(
  computed: Awaited<ReturnType<typeof computeMinglu>>,
  detailMode: 'compact' | 'full',
) {
  const clip = (text: string, systemId: string) => {
    const remapSubHeader = (block: string) => {
      if (systemId === 'bazi') return block.replace(/^【八字命盘】/u, '【八字命盘概况】');
      if (systemId === 'ziwei') return block.replace(/^【紫微斗数】/u, '【紫微命盘概况】');
      if (systemId === 'astrolabe') return block.replace(/^【西洋星盘本命】/u, '【西洋星盘概况】');
      if (systemId === 'qizheng') return block.replace(/^【七政四余本命】/u, '【七政四余概况】');
      if (systemId === 'qimen-lifetime') return block.replace(/^【奇门终身局基础盘】/u, '【奇门终身局概况】');
      return block;
    };
    const blocks = text.split('\n\n').filter((block) => {
      if (/^【(?:局势要点|任务|限制与任务|限制|问题)】/u.test(block)) return false;
      if (systemId === 'bazhai' && /未提供住宅坐山|缺少住宅方向/u.test(block)) return false;
      if (detailMode !== 'full' && systemId === 'ziwei' && (block.startsWith('【本命宫干四化】') || block.startsWith('【计算口径】'))) return false;
      if (detailMode !== 'full' && systemId === 'bazhai' && block.startsWith('【八方六亲归宫与门主灶布局指引】')) return false;
      return true;
    }).map(remapSubHeader);
    return detailMode === 'full' ? blocks.join('\n\n') : blocks.slice(0, 4).join('\n\n');
  };
  const baziBase = clip(computed.baziResult.prompt.text, 'bazi');
  const baziPatternBlock = detailMode !== 'full' && computed.patternRelations && !baziBase.includes('【格局组合与互制关系】')
    ? `【格局组合与互制关系】\n${formatPatternRelations(computed.patternRelations)}`
    : '';
  const sections: Array<{ id: string; title: string; markdown: string }> = [
    { id: 'bazi', title: '一、八字资料', markdown: baziPatternBlock ? `${baziBase}\n\n${baziPatternBlock}` : baziBase },
  ];
  const additional = [
    ['ziwei', '二、紫微斗数资料', computed.ziweiResult],
    ['astrolabe', '三、西洋星盘资料', computed.astrolabeResult],
    ['bazhai', '四、八宅命卦资料', computed.bazhaiResult],
    ['qizheng', '五、七政四余资料', computed.qizhengResult],
    ['qimen-lifetime', '六、奇门终身局资料', computed.qimenLifetimeResult],
    ['vedic', '七、印度占星资料', computed.vedicResult],
    ['suyao', '八、宿曜占星资料', computed.suyaoResult],
    ['human-design', '九、人类图资料', computed.humanDesignResult],
    ['maya', '十、玛雅历资料', computed.mayaResult],
  ] as const;
  for (const [id, title, result] of additional) {
    if (result) sections.push({ id, title, markdown: clip(result.prompt.text, id) });
  }
  return sections;
}

function resolveLocalYear(isoWithOffset: string, timeZoneId?: string, offsetHours?: number): number {
  const m = /^(\d{4})-\d{2}-\d{2}/.exec(isoWithOffset.trim());
  if (m && (/[+-]\d{2}:\d{2}$/.test(isoWithOffset) || !isoWithOffset.endsWith('Z'))) {
    return Number(m[1]);
  }
  const ms = Date.parse(isoWithOffset);
  if (timeZoneId) {
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: timeZoneId, year: 'numeric' }).formatToParts(ms);
    const yr = parts.find((p) => p.type === 'year')?.value;
    if (yr) return Number(yr);
  }
  return new Date(ms + (offsetHours ?? 0) * 3600_000).getUTCFullYear();
}

function dirMatchesWuxing(direction: string, wuxing: string): boolean {
  if (wuxing === '木') return direction.includes('东') && !direction.includes('东北');
  if (wuxing === '火') return direction.includes('南') && !direction.includes('西南') && !direction.includes('东南');
  if (wuxing === '金') return direction.includes('西') && !direction.includes('西南');
  if (wuxing === '水') return direction.includes('北') && !direction.includes('东北') && !direction.includes('西北');
  if (wuxing === '土') return direction.includes('东北') || direction.includes('西南') || direction.includes('中');
  return false;
}

async function computeMinglu(
  source: MingluSource,
  question: string,
  context?: RuntimeContext,
  currentTime?: string,
  options?: { legacy?: boolean; legacyTiming?: boolean },
) {
  const omitted: Array<{ system: string; reason: string }> = [];
  const { birth, gender, location, referenceTime, include } = source;
  const timingReference = options?.legacyTiming ? currentTime : referenceTime ?? currentTime;
  const baziResult = await baziIndependent({
    question,
    birth,
    birthRange: source.birthRange,
    gender,
    referenceTime,
    timelineYear: source.timelineYear,
    rules: source.baziRules,
  }, context);
  const baziChart = baziResult.data.chart;
  const patternRelations = baziChart ? buildPatternRelations(baziChart) : undefined;

  const exactClock = birth?.clock.kind === 'exact' ? birth.clock : undefined;
  const resolved = birth && resolveBirthClock({
    ...birth,
    hour: exactClock?.hour ?? 12,
    minute: exactClock?.minute ?? 0,
    second: exactClock?.second ?? 0,
    timezone: exactClock || !birth.timeZoneId ? birth.timezone : undefined,
    applyChinaDst: exactClock ? birth.applyChinaDst : undefined,
  });
  const solarYmd = resolved && {
    year: resolved.localTime.year, month: resolved.localTime.month, day: resolved.localTime.day,
  };
  const zone = birth?.timeZoneId ? { timeZoneId: birth.timeZoneId } : {};
  const civilBirth = exactClock && resolved && {
    ...resolved.localTime, timezone: resolved.timezone, ...zone,
  };
  const dateBirth = civilBirth ?? (solarYmd && {
    ...solarYmd, ...(birth?.timeZoneId ? zone : { timezone: resolved?.timezone }),
  });
  const useTrueSolarTime = birth?.timeStandard === 'true-solar';
  const astronomicalBirth = civilBirth && location && {
    ...civilBirth,
    ...location,
    ...(useTrueSolarTime ? { useTrueSolarTime } : {}),
  };
  const chinaDstBasis = resolved && 'usedChinaDstCorrection' in resolved && resolved.usedChinaDstCorrection
    ? { usedChinaDstCorrection: true as const, localDateTime: resolved.localDateTime }
    : undefined;

  const legacy = options?.legacy === true;
  const legacyNewIds = new Set<keyof NonNullable<Input['include']>>(['vedic', 'suyao', 'humanDesign', 'maya']);
  const want = (id: keyof NonNullable<Input['include']>) =>
    legacy && legacyNewIds.has(id) ? false : (include?.[id] ?? (include?.all === true));
  const missingExact = '需提供精确出生时刻。';
  const missingLocation = '需提供出生地经纬度。';
  const missingDay = '仅提供 birthRange，需补充单一出生日期。';
  const disabled = (id: keyof NonNullable<Input['include']>, system: string) =>
    include?.[id] === false ? `调用方已关闭${system}。` : undefined;
  async function run<T>(system: string, reason: string | undefined, calculate: () => T): Promise<Awaited<T> | null> {
    if (reason) {
      omitted.push({ system, reason });
      return null;
    }
    return await calculate();
  }

  const [
    ziweiResult, astrolabeResult, bazhaiResult, qizhengResult, qimenLifetimeResult,
    vedicResult, suyaoResult, humanDesignResult, mayaResult,
  ] = await Promise.all([
    run('紫微斗数', disabled('ziwei', '紫微斗数')
      ?? (!birth ? '仅提供 birthRange 时暂不直接组装紫微盘面，请改用 ziwei。' : !gender ? '未提供性别，无法排定紫微大限顺逆。' : undefined),
    () => ziweiIndependent({ question, birth: birth!, gender: gender!, referenceTime, rules: source.ziweiRules })),
    run('西洋星盘', disabled('astrolabe', '西洋星盘')
      ?? (!civilBirth ? '未提供精确时分秒出生资料，不以候选首秒或中点冒充确定本命盘。'
        : legacy && birth?.calendar === 'lunar' ? '当前仅对公历精确出生直接组装西洋星盘。'
          : !location ? '未提供出生地经纬度，无法计算西洋星盘宫位与四轴。'
            : birth?.timezone === undefined && !birth?.timeZoneId ? '未提供固定时区偏移或 IANA 时区，无法组装西洋星盘。'
              : undefined),
    () => astrolabeIndependent({ question, birth: astronomicalBirth!, options: source.astroOptions }, context)),
    run('八宅命卦', disabled('bazhai', '八宅命卦')
      ?? (!solarYmd ? '仅提供 birthRange 时不推断单一年份命卦。'
        : !gender ? '未提供性别，无法计算八宅命卦。'
          : legacy && birth?.calendar === 'lunar' ? '命卦立春换年按公历出生资料核对；当前未直接换算农历。'
            : undefined),
    () => bazhai({
      question,
      person: {
        kind: 'birth',
        ...solarYmd!,
        gender: gender!,
        ...(exactClock ? { clock: { hour: exactClock.hour, minute: exactClock.minute, second: exactClock.second } } : birth?.clock.kind === 'shichen' ? { clock: birth.clock } : {}),
        ...(birth?.applyChinaDst ? { applyChinaDst: true } : {}),
        ...(birth?.timezone !== undefined ? { timezone: birth.timezone } : {}),
        ...(birth?.timeZoneId ? { timeZoneId: birth.timeZoneId } : {}),
      },
      ...(source.house ? { house: source.house } : {}),
    })),
    want('qizheng') ? run('七政四余',
      legacy
        ? (!birth || birth.clock.kind !== 'exact' ? '未提供精确时分秒出生资料，无法直接排定七政四余本命盘。'
          : birth.calendar === 'lunar' ? '当前仅对公历精确出生直接组装七政四余。'
            : !location ? '未提供出生地经纬度，无法计算七政四余命度与宫位。'
              : birth.timezone === undefined && !birth.timeZoneId ? '未提供固定时区偏移或 IANA 时区，无法组装七政四余。'
                : undefined)
        : (!civilBirth ? missingExact : !location ? missingLocation : undefined),
      () => qizheng({
        question,
        birth: {
          ...civilBirth!, latitude: location!.latitude, longitude: location!.longitude,
          ...(birth?.timeStandard ? { timeStandard: birth.timeStandard } : {}),
        },
        options: source.qizhengOptions,
        ...(referenceTime
          ? (legacy
            ? { flow: { kind: 'year' as const, year: resolveLocalYear(referenceTime, birth?.timeZoneId, birth?.timezone) } }
            : { flow: { kind: 'instant', at: referenceTime }, ...(gender ? { gender } : {}) })
          : {}),
      }, context)) : null,
    want('qimenLifetime') ? run('奇门终身局', !civilBirth ? (legacy ? '未提供精确时分秒出生资料，无法直接排定奇门终身局。' : missingExact) : undefined,
      () => qimenLifetime({
        question,
        birth: {
          ...civilBirth!,
          ...(birth?.timeStandard ? { timeStandard: birth.timeStandard } : {}),
          ...(useTrueSolarTime ? { longitude: birth?.longitude } : {}),
        },
        ...(gender ? { gender } : {}),
        ...(source.qimenJuMethod ? { juMethod: source.qimenJuMethod } : {}),
      }, referenceTime ?? currentTime ?? '2026-01-01T00:00:00.000Z')) : null,
    want('vedic') ? run('印度占星', !civilBirth ? missingExact : !location ? missingLocation : Math.abs(location.latitude) === 90 ? '地理极点无法确定完整印占命宫。' : undefined,
      async () => (await import('./vedic')).vedic({ question, birth: astronomicalBirth!, referenceTime }, currentTime)) : null,
    want('suyao') ? run('宿曜占星', !dateBirth ? missingDay : undefined,
      async () => (await import('./suyao')).suyao({ question, person1: dateBirth! }, timingReference)) : null,
    want('humanDesign') ? run('人类图', !civilBirth ? missingExact
      : useTrueSolarTime && location?.longitude === undefined && birth?.longitude === undefined ? '真太阳时需提供出生地经度。' : undefined,
      async () => (await import('./human-design')).humanDesign({
        question,
        birth: {
          ...civilBirth!,
          latitude: location?.latitude ?? 0,
          longitude: location?.longitude ?? birth?.longitude ?? 0,
          ...(location?.locationName ? { locationName: location.locationName } : {}),
          ...(useTrueSolarTime ? { useTrueSolarTime } : {}),
          coordinateAccuracy: location ? 'user-provided' : 'unspecified',
        },
      }, timingReference)) : null,
    want('maya') ? run('玛雅历', !solarYmd ? missingDay : undefined,
      async () => (await import('./maya')).maya({ question, person1: solarYmd! }, timingReference)) : null,
  ]);

  return {
    chinaDstBasis, baziResult, patternRelations, ziweiResult, bazhaiResult, qimenLifetimeResult, omitted,
    vedicResult, suyaoResult, humanDesignResult, mayaResult,
    astrolabeResult: astrolabeResult && {
      ...astrolabeResult, data: { ...astrolabeResult.data, basis: { ...astrolabeResult.data.basis, ...chinaDstBasis } },
    },
    qizhengResult: qizhengResult && {
      ...qizhengResult, data: { ...qizhengResult.data, basis: { ...qizhengResult.data.basis, ...chinaDstBasis } },
    },
  };
}

type MingluComputed = Awaited<ReturnType<typeof computeMinglu>>;

function extractMingluDepth(computed: MingluComputed) {
  return {
    qizheng: extractQizhengDepth(computed.qizhengResult?.data),
    vedic: extractVedicDepth(computed.vedicResult?.data),
    suyao: extractSuyaoDepth(computed.suyaoResult?.data),
    humanDesign: extractHumanDesignDepth(computed.humanDesignResult?.data),
    maya: extractMayaDepth(computed.mayaResult?.data),
  };
}

function buildCrossSynthesis(
  computed: MingluComputed,
  topic: NonNullable<NonNullable<Input['prompt']>['topic']>,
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

  const charts = [
    ['bazi', computed.baziResult],
    ['ziwei', computed.ziweiResult],
    ['astrolabe', computed.astrolabeResult],
    ['qizheng', computed.qizhengResult],
    ['qimen-lifetime', computed.qimenLifetimeResult],
    ['vedic', computed.vedicResult],
    ['suyao', computed.suyaoResult],
    ['human-design', computed.humanDesignResult],
  ] as const;
  const computedSystems: HecanSystemId[] = [];
  const computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>> = {};
  for (const [id, result] of charts) {
    if (!result) continue;
    computedSystems.push(id);
    computedMap[id] = { systemId: id, payload: { ...result.data.input }, result };
  }
  const corroborations = evaluateHecanCorroborations({ computedSystems, computedMap });
  const timingFor = (id: HecanSystemId) => {
    const entry = computedMap[id];
    return entry ? extractCompactTimingLine(id, entry) : null;
  };
  const timing = {
    id: 'timing',
    label: '流年大运与阶段节奏',
    baziFocus: timingFor('bazi') ?? '参见八字运限资料',
    ziweiFocus: timingFor('ziwei'),
    astrolabeFocus: null,
    qizhengFocus: depth.qizheng.limit || null,
    qimenFocus: null,
    bazhaiFocus: null,
    vedicFocus: depth.vedic.transit ? timingFor('vedic') : null,
    suyaoFocus: depth.suyao.timing || null,
    humanDesignFocus: joinHecanAnchors(depth.humanDesign.returns, depth.humanDesign.transit) || null,
    mayaFocus: joinHecanAnchors(depth.maya.annual, depth.maya.castle) || null,
  };

  const dimensions = [
    {
      id: 'temperament',
      label: '本命心性与能量分布',
      baziFocus: baziChart
        ? `日主${baziChart.pillars.day.gan}${baziChart.pillars.day.stemElement}（旺衰${baziChart.strength.status}，格局${baziChart.patternOverview.pattern}，主用${baziChart.usefulGod.useful}）`
        : '出生时段未定（见各候选四柱与用神方向）',
      ziweiFocus: ziweiExact
        ? `命宫${ziweiExact.natal.soulBranch}（${ziweiExact.natal.palaces.find((p) => p.name === '命宫')?.majorStars.map((s) => s.name).join('、') || '无主星'}）、身宫${ziweiExact.natal.bodyBranch}、${ziweiExact.natal.fiveElementsClass}`
        : null,
      astrolabeFocus: astroData
        ? `太阳${astroData.points.find((p) => p.id === 'sun')?.sign ?? ''}、月亮${astroData.points.find((p) => p.id === 'moon')?.sign ?? ''}、上升${astroData.angles.find((a) => a.id === 'asc')?.sign ?? ''}；四元素分布${astroData.distributions.elements.map((e) => `${e.label}${e.members.length}`).join('/')}`
        : null,
      qizhengFocus: qizhengData
        ? `命宫${qizhengData.twelvePalaces.find((p) => p.palace === '命宫')?.signBranch ?? ''}宫（命主${qizhengData.mingZhu}，度主${qizhengData.mingDu.duZhu}）`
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
    },
    {
      id: 'career-wealth',
      label: '事业与财富通道',
      baziFocus: baziChart
        ? `月柱${baziChart.pillars.month.ganZhi}（${baziChart.pillars.month.tenGod}）、时柱${baziChart.pillars.hour.ganZhi}（${baziChart.pillars.hour.tenGod}）；喜用五行${baziChart.usefulGod.favorableWuxing.join('、') || '待定'}`
        : '需先确定出生时辰以核对时柱与最终用神落位',
      ziweiFocus: ziweiExact
        ? `官禄宫（${ziweiExact.natal.palaces.find((p) => p.name === '官禄')?.majorStars.map((s) => s.name).join('、') || '借对宫'}）、财帛宫（${ziweiExact.natal.palaces.find((p) => p.name === '财帛')?.majorStars.map((s) => s.name).join('、') || '借对宫'}）`
        : null,
      astrolabeFocus: astroData
        ? `天顶${astroData.angles.find((a) => a.id === 'mc')?.sign ?? ''}；第10宫星体：${astroData.points.filter((p) => p.house === 10).map((p) => p.name).join('、') || '无'}；第2宫星体：${astroData.points.filter((p) => p.house === 2).map((p) => p.name).join('、') || '无'}`
        : null,
      qizhengFocus: qizhengData ? joinHecanAnchors('参考七政官禄宫/财帛宫星曜躔度与恩难', depth.qizheng.patterns) : null,
      qimenFocus: qimenData?.stages ? `终身局分 ${qimenData.stages.length} 个阶段（详见奇门终身局分节）` : null,
      bazhaiFocus: bazhaiData
        ? `生气方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '生气')?.direction ?? '').join('/')}；延年方：${bazhaiData.mingPalaces.map((m) => m.palaces.find((p) => p.label === '延年')?.direction ?? '').join('/')}`
        : null,
      vedicFocus: vedicData
        ? joinHecanAnchors(`灵魂星${vedicData.atmakaraka.zhName}（D1 第${vedicData.atmakaraka.houseD1}宫），参考达莎大运`, depth.vedic.career)
        : null,
      suyaoFocus: null,
      humanDesignFocus: null,
      mayaFocus: mayaData ? `${mayaData.wavespell.nameZh}波符第${mayaData.wavespell.day}天` : null,
    },
    {
      id: 'relationships',
      label: '情感与合作结构',
      baziFocus: baziChart
        ? `日支夫妻宫${baziChart.pillars.day.zhi}（藏${baziChart.pillars.day.hiddenStems.map((h) => `${h.stem}${h.tenGod}`).join('、')}）`
        : `日支候选：${computed.baziResult.data.unknown?.possible.day.map((gz) => gz[1]).join('、') ?? '跨日界多候选'}`,
      ziweiFocus: ziweiExact
        ? `夫妻宫（${ziweiExact.natal.palaces.find((p) => p.name === '夫妻')?.majorStars.map((s) => s.name).join('、') || '借对宫'}）、福德宫（${ziweiExact.natal.palaces.find((p) => p.name === '福德')?.majorStars.map((s) => s.name).join('、') || '借对宫'}）`
        : null,
      astrolabeFocus: astroData
        ? `下降点${astroData.angles.find((a) => a.id === 'desc')?.sign ?? ''}；金星${astroData.points.find((p) => p.id === 'venus')?.sign ?? ''}（第${astroData.points.find((p) => p.id === 'venus')?.house ?? ''}宫）、第7宫星体：${astroData.points.filter((p) => p.house === 7).map((p) => p.name).join('、') || '无'}`
        : null,
      qizhengFocus: qizhengData ? '参考七政夫妻宫主星与难星照临' : null,
      qimenFocus: null,
      bazhaiFocus: null,
      vedicFocus: vedicData ? joinHecanAnchors(`D9 上升${vedicData.lagna.d9SignZh}、金星${vedicData.grahas.venus.d9SignZh}`, depth.vedic.relationship, depth.vedic.dosha) : null,
      suyaoFocus: depth.suyao.natal || null,
      humanDesignFocus: humanDesignData
        ? `人生角色${humanDesignData.profile.code}、${humanDesignData.definition.nameZh}、${humanDesignData.definedChannels.length} 条通道`
        : null,
      mayaFocus: null,
    },
    ...(topic === 'timing' || [timing.qizhengFocus, timing.vedicFocus, timing.suyaoFocus, timing.humanDesignFocus, timing.mayaFocus].some(Boolean) ? [timing] : []),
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
    note: '跨体系对照整理各盘的同题观察点；同源互证按出生瞬时对齐，并保留各自计算口径。',
  };
}

const depthGlossary = {
  qizhengPatterns: { term: '七政古典格局', category: '七政四余', pinyin: 'gǔ diǎn gé jú', shortDesc: '按十一曜躔度、宫位、照会与制化条件检验的传统格局。', fullDesc: '以盘面实际命中的格局及证据为准，结合星曜状态和成立条件解读。', relatedTerms: ['恩用仇难', '命度'] },
  measuredLimit: { term: '实测洞微限度', category: '七政四余', pinyin: 'dòng wēi xiàn dù', shortDesc: '按本命命度、年分和宿界定位当前限宫、宫主与限度主星。', fullDesc: '限主由限宫地支定，限度主星由行限所躔星宿定。', relatedTerms: ['洞微大限', '命度'] },
  sav: { term: '八分盘（Ashtakavarga）', category: '印度占星', pinyin: 'bā fēn pán', shortDesc: '按七曜与上升的相对落点累加吉点，再按本命宫序列出各宫点数。', fullDesc: '总吉点为 Sarvashtakavarga，比较本命宫位强弱时仍需合看宫主与达莎。', relatedTerms: ['恒星黄道', '达莎大运'] },
  gochara: { term: 'Gochara 行运', category: '印度占星', pinyin: 'Gochara', shortDesc: '按参考瞬时定位恒星黄道过境，并以本命月亮或命宫起算相对宫位。', fullDesc: '土星按月亮起宫区分 Sade Sati 和 Dhaiya。木星结合所在宫位、受阻状态与吉点评估。', relatedTerms: ['恒星黄道', '八分盘（Ashtakavarga）'] },
  dosha: { term: 'Dosha 煞格', category: '印度占星', pinyin: 'Dosha', shortDesc: '按传统规则检验火星煞与时蛇煞，并列出豁免或成局状态。', fullDesc: '火星煞以命宫、月亮与金星为参照。时蛇煞检验七曜与交点轴的相对位置。', relatedTerms: ['D9九分盘'] },
  suyaoNatal: { term: '二十八宿演禽', category: '宿曜', pinyin: 'èr shí bā xiù yǎn qín', shortDesc: '按出生公历日期查黄历值日宿，使用中国传统二十八宿全表。', fullDesc: '演禽值日宿与宿曜农历查表宿、Lahiri 恒星月亮真宿各有独立口径。', relatedTerms: ['本命二十七宿', '农历宿与天文真宿'] },
  suyaoTiming: { term: '流年宿与凌犯', category: '宿曜', pinyin: 'liú nián xiù yǔ líng fàn', shortDesc: '流年宿按农历年查取，凌犯期间按当月朔日查表。', fullDesc: '参考日落入凌犯期间时，按流日三九关系检查六害宿及极性变化。', relatedTerms: ['本命二十七宿'] },
  hdReturns: { term: '四大生命回归', category: '人类图', pinyin: 'sì dà shēng mìng huí guī', shortDesc: '以太阳、土星、凯龙回归和天王星对分的精确交会标记阶段。', fullDesc: '交会发生在具体星历时刻，逆行可能造成多次交会。', relatedTerms: ['定义与通道'] },
  hdTransit: { term: '每日过境叠盘', category: '人类图', pinyin: 'měi rì guò jìng dié pán', shortDesc: '将过境闸门与本命闸门叠加，观察临时接通与中心定义变化。', fullDesc: '过境星体须以所列参考瞬时为准，临时变化与本命结构分别解读。', relatedTerms: ['定义与通道', '内在权威'] },
  mayaAnnual: { term: '个人流年 Kin', category: '玛雅历', pinyin: 'gè rén liú nián Kin', shortDesc: 'Dreamspell 中按生日换年推算的个人年度印记。', fullDesc: '二月二十九日出生按二月二十八日换年，个人印记与十三月亮历公共流年印记各自计算。', relatedTerms: ['卓尔金Kin', '波符'] },
  mayaCastle: { term: '52年四城堡', category: '玛雅历', pinyin: 'sì chéng bǎo', shortDesc: '个人 52 年周期内依序经历的四个 13 年阶段。', fullDesc: '以生日换年后的年龄确定城堡及阶段内年序。', relatedTerms: ['个人流年 Kin', '波符'] },
} satisfies Record<string, MingluGlossaryEntry>;

function collectMatchedGlossary(computed: MingluComputed, depth: ReturnType<typeof extractMingluDepth>) {
  const baziData = computed.baziResult.data;
  const dayStems = baziData.chart
    ? [baziData.chart.pillars.day.gan]
    : [...new Set(baziData.unknown?.segments.map((s) => s.pillars.day.gan) ?? [])];
  const tenGods = baziData.chart
    ? baziData.chart.natalFacts.tenGodDistribution.filter((t) => t.visible.length || t.hidden.length).map((t) => t.tenGod)
    : [...new Set(baziData.unknown?.segments.flatMap((s) => s.natalFacts.tenGodDistribution.filter((t) => t.visible.length || t.hidden.length).map((t) => t.tenGod)) ?? [])];
  const shenshaNames = baziData.chart
    ? [...baziData.chart.shensha.global.map((x) => x.name), ...baziData.chart.shensha.entries.map((x) => x.name)]
    : [...new Set(baziData.unknown?.segments.flatMap((s) => [...s.shensha.global.map((x) => x.name), ...s.shensha.entries.map((x) => x.name)]) ?? [])];
  const ziweiData = computed.ziweiResult?.data;
  const ziweiStars = !ziweiData
    ? []
    : 'unknown' in ziweiData
      ? [...new Set(ziweiData.unknown.candidates.flatMap((c) => collectZiweiMajorStars(c.chart.natal.palaces)))]
      : collectZiweiMajorStars(ziweiData.natal.palaces);
  const hasExternalPattern = computed.patternRelations?.specialPatterns.length
    || [baziData.chart, ...(baziData.unknown?.segments ?? [])]
      .some((chart) => /从|专旺|化气|曲直/.test(chart?.patternOverview.pattern ?? ''));
  const qizheng = computed.qizhengResult?.data;
  const qimen = computed.qimenLifetimeResult?.data;
  const additionalTerms = [
    ...(baziData.chart?.extraPalaces ? ['三垣'] : []),
    ...(hasExternalPattern ? ['外格'] : []),
    ...(baziData.input.birth?.clock.kind === 'unknown' && baziData.unknown ? ['三柱降级'] : []),
    ...(qizheng ? ['命度', '恩用仇难', '四余'] : []),
    ...(qizheng?.timeLords ? ['洞微大限'] : []),
    ...(qimen?.baseChart ? ['值符值使', '奇门空亡'] : []),
    ...(qimen?.personalMarkers.some((marker) => marker.markerType === 'yearStem') ? ['年命落宫'] : []),
    ...(computed.vedicResult ? ['恒星黄道', '纳沙特拉', '达莎大运', 'D9九分盘', '灵魂星'] : []),
    ...(computed.suyaoResult ? ['本命二十七宿', '农历宿与天文真宿'] : []),
    ...(computed.humanDesignResult ? ['能量类型与策略', '内在权威', '人生角色', '定义与通道'] : []),
    ...(computed.mayaResult ? ['卓尔金Kin', '银河音调', '波符'] : []),
  ];
  const base = selectMingluGlossary({
    dayStems,
    tenGods,
    shenshaNames,
    ziweiStars,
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

function renderMingluPrompt(
  source: MingluSource,
  computed: Awaited<ReturnType<typeof computeMinglu>>,
  question: string,
  options?: Input['prompt'],
) {
  const detailMode = options?.detailMode ?? 'compact';
  const topic = options?.topic ?? 'overview';
  const sections = buildSections(computed, detailMode);
  const omittedText = computed.omitted.map((item) => `- **${item.system}**：${item.reason}`).join('\n');
  const depth = extractMingluDepth(computed);
  const crossSynthesis = buildCrossSynthesis(computed, topic, depth);
  const matchedGlossary = collectMatchedGlossary(computed, depth);
  const hasOtherSystems = Boolean(
    computed.astrolabeResult
      || computed.qizhengResult
      || computed.qimenLifetimeResult
      || computed.vedicResult
      || computed.suyaoResult
      || computed.humanDesignResult
      || computed.mayaResult
      || computed.bazhaiResult,
  );
  const boundaryNotes: string[] = [];
  if (!crossSynthesis.baziZiweiCorroboration && computed.ziweiResult) {
    const alignmentReason = crossSynthesis.baziZiweiAlignment?.kind === 'incompatible'
      ? `${crossSynthesis.baziZiweiAlignment.reason}（不可强行并盘互证）`
      : '当前出生时刻未锁定单一确切瞬时或双盘资料不完整（无法比较/依据不足），不作单盘跨盘互证裁定。';
    boundaryNotes.push(`- 八字×紫微互证边界：${alignmentReason}`);
  }
  if (hasOtherSystems) {
    boundaryNotes.push(
      '- 多体系独立边界：西洋星盘、七政四余、奇门终身局、八宅命卦等与八字/紫微口径不同、无共同量纲（无法比较/依据不足），不生成跨术数投票、共振分数或合并结论，请仅按各体系独立盘面事实分别参考。',
    );
  }
  if (computed.bazhaiResult && !source.house) {
    boundaryNotes.push(
      '- 八宅资料边界：当前未提供住宅坐山或宅内方位测量，仅列出个人命卦与八方吉凶对照，不构成完整阳宅勘测结论。',
    );
  }
  if (crossSynthesis.directionConflicts.length) {
    for (const conflict of crossSynthesis.directionConflicts.slice(0, 3)) {
      boundaryNotes.push(`- 跨体系方位权衡提示：${conflict}。`);
    }
  }
  const synthesisText = [
    `【跨体系同题合参对照（${crossSynthesis.topicLabel}）】`,
    ...crossSynthesis.dimensions.map((dim) => [
      `- **${dim.label}**：`,
      `  - 八字：${dim.baziFocus}`,
      ...(dim.ziweiFocus ? [`  - 紫微：${dim.ziweiFocus}`] : []),
      ...(dim.astrolabeFocus ? [`  - 西洋星盘：${dim.astrolabeFocus}`] : []),
      ...(dim.qizhengFocus ? [`  - 七政四余：${dim.qizhengFocus}`] : []),
      ...(dim.qimenFocus ? [`  - 奇门终身局：${dim.qimenFocus}`] : []),
      ...(dim.bazhaiFocus ? [`  - 八宅命卦：${dim.bazhaiFocus}`] : []),
      ...(dim.vedicFocus ? [`  - 印度占星：${dim.vedicFocus}`] : []),
      ...(dim.suyaoFocus ? [`  - 宿曜占星：${dim.suyaoFocus}`] : []),
      ...(dim.humanDesignFocus ? [`  - 人类图：${dim.humanDesignFocus}`] : []),
      ...(dim.mayaFocus ? [`  - 玛雅历：${dim.mayaFocus}`] : []),
    ].join('\n')),
    ...(crossSynthesis.baziZiweiCorroboration
      ? [
          '【八字×紫微专用结构化互证（同确切出生时刻）】',
          formatCorroborationSection(crossSynthesis.baziZiweiCorroboration),
          formatCrossSystemBalanceSection(crossSynthesis.baziZiweiCorroboration),
        ]
      : []),
    ...(crossSynthesis.pairedCorroborations.length
      ? ['【同源互证】', ...crossSynthesis.pairedCorroborations.map(formatPairedCorroborationSection)]
      : []),
    ...boundaryNotes,
  ].join('\n');
  const glossaryText = detailMode === 'full' && matchedGlossary.length
    ? `【盘面命中核心术语释义（共 ${matchedGlossary.length} 条）】\n${matchedGlossary.map((g) => `- **${g.term}**（${g.category}）：${g.shortDesc}`).join('\n')}`
    : '';
  const markdown = [
    '# 命录综合资料',
    ...sections.map((section) => `## ${section.title}\n\n${section.markdown}`),
    ...(omittedText ? [`## 未计算项目与原因\n\n${omittedText}`] : []),
  ].join('\n\n');
  const classics = options?.includeClassics
    ? (() => {
        const baziData = computed.baziResult.data;
        const baziExcerpts = baziData.chart
          ? selectBaziClassics(
              baziData.chart.pillars.day.gan,
              baziData.chart.patternOverview.pattern || baziData.chart.ordinaryPattern.candidate,
              baziData.chart.pillars.month.zhi,
              {
                climateApplicability: baziData.chart.climate.applicability,
                climateMissingInputs: [...new Set(baziData.chart.climate.candidates.flatMap((c) => c.missingInputs))],
                climateConflicts: baziData.chart.climateDecision.conflicts.map(
                  (id) => baziData.chart!.climate.candidates.find((c) => c.id === id)?.label ?? '调候候选存在冲突',
                ),
                patternStatus: baziData.chart.patternEvidence.decision?.status,
                patternReason: baziData.chart.patternEvidence.decision?.reason,
              },
            )
          : baziData.unknown?.segments.flatMap((s) =>
              selectBaziClassics(
                s.pillars.day.gan,
                s.patternOverview.pattern || s.ordinaryPattern.candidate,
                s.pillars.month.zhi,
                {
                  climateApplicability: s.climate.applicability,
                  climateMissingInputs: [...new Set(s.climate.candidates.flatMap((c) => c.missingInputs))],
                  climateConflicts: s.climateDecision.conflicts.map(
                    (id) => s.climate.candidates.find((c) => c.id === id)?.label ?? '调候候选存在冲突',
                  ),
                  patternStatus: s.patternEvidence.decision?.status,
                  patternReason: s.patternEvidence.decision?.reason,
                  isUnknownTime: true,
                },
              ),
            ) ?? [];
        const ziweiData = computed.ziweiResult?.data;
        const ziweiExcerpts = !ziweiData
          ? []
          : 'unknown' in ziweiData
            ? ziweiData.unknown.candidates.flatMap((c) =>
                selectZiweiClassicsForPalaces(c.chart.natal.palaces, { isUnknownTime: true }),
              )
            : selectZiweiClassicsForPalaces(ziweiData.natal.palaces, { isUnknownTime: false });
        const bazhaiData = computed.bazhaiResult?.data;
        const bazhaiExcerpts = bazhaiData
          ? selectBazhaiClassics(
              bazhaiData.housePalaces.length
                ? bazhaiData.housePalaces.flatMap((p) =>
                    p.starPalaces
                      .filter((x) => x.label === '生气' || x.label === '延年' || x.label === '绝命')
                      .map((x) => x.label),
                  )
                : bazhaiData.mingPalaces.flatMap((p) =>
                    p.palaces.filter((x) => x.label === '生气' || x.label === '天医' || x.label === '绝命').map((x) => x.label),
                  ),
            )
          : [];
        return formatClassicExcerpts(
          dedupeExcerpts([...baziExcerpts, ...ziweiExcerpts, ...bazhaiExcerpts]),
          '典籍片段',
          { showEmptyNote: true },
        );
      })()
    : '';
  const southernHemisphereNote = source.location && source.location.latitude < 0
    ? (() => {
        const baziChart = computed.baziResult.data.chart;
        const monthBranch = baziChart?.pillars.month.zhi;
        const mirrorBranch = monthBranch ? getOppositeSeasonBranch(monthBranch) : null;
        return `出生地位于南半球（纬度 ${source.location.latitude}°）：八字主盘仍按全球统一节气（太阳黄经）起${monthBranch ? `${monthBranch}月` : '月令'}；若按南半球寒暖季节反推调候派参看，对应季节月令约为${mirrorBranch ? `${mirrorBranch}月` : '对冲六合节令'}，仅作流派对照附注。`;
      })()
    : undefined;
  const digestLines = buildMethodSituationDigest('minglu', {
    bazi: computed.baziResult.data,
    ziwei: computed.ziweiResult?.data ?? null,
    astrolabe: computed.astrolabeResult?.data ?? null,
    baziZiweiCorroboration: crossSynthesis.baziZiweiCorroboration,
  }, question);
  const promptText = [
    `【命录综合资料（V2 聚合）】\n${source.gender === 'male' ? '性别：乾造（男）；' : source.gender === 'female' ? '性别：坤造（女）；' : ''}主题：${topicLabels[topic]}；详略：${detailMode === 'full' ? '完整' : '精简'}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    ...(southernHemisphereNote ? [`【南半球节令对照说明】\n${southernHemisphereNote}`] : []),
    ...(computed.chinaDstBasis ? [`【出生时间校正】\n统一按中国历史夏令时回拨一小时，排盘钟表 ${computed.chinaDstBasis.localDateTime}。`] : []),
    synthesisText,
    ...sections.map((section) => `【${section.title}】\n${section.markdown}`),
    omittedText ? `【未计算项目与原因】\n${omittedText}` : '',
    glossaryText,
    classics,
    `【任务】\n围绕「${topicLabels[topic]}」分开陈述各已计算体系的盘面依据、成立条件与资料缺口；未计算项目不得凭空补造。\n\n【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return {
    data: {
      input: source,
      bazi: {
        ...computed.baziResult.data,
        ...(computed.patternRelations ? { specialPatterns: computed.patternRelations.specialPatterns } : {}),
      },
      ziwei: computed.ziweiResult?.data ?? null,
      astrolabe: computed.astrolabeResult?.data ?? null,
      bazhai: computed.bazhaiResult?.data ?? null,
      ...(computed.qizhengResult ? { qizheng: computed.qizhengResult.data } : {}),
      ...(computed.qimenLifetimeResult ? { qimenLifetime: computed.qimenLifetimeResult.data } : {}),
      vedic: computed.vedicResult?.data ?? null,
      suyao: computed.suyaoResult?.data ?? null,
      humanDesign: computed.humanDesignResult?.data ?? null,
      maya: computed.mayaResult?.data ?? null,
      omitted: computed.omitted,
      crossSynthesis,
      ...(southernHemisphereNote ? { southernHemisphereNote } : {}),
      matchedGlossary,
      sections,
      markdown,
    },
    prompt: { text: promptText },
  };
}

export async function minglu(input: Input, context?: RuntimeContext) {
  const { question, currentTime, prompt: options, ...source } = input;
  const computed = await computeMinglu(source, question, context, currentTime);
  const rendered = renderMingluPrompt(source, computed, question, options);
  const included = [
    '八字',
    ...(computed.ziweiResult ? ['紫微'] : []),
    ...(computed.astrolabeResult ? ['西洋星盘'] : []),
    ...(computed.bazhaiResult ? ['八宅'] : []),
    ...(computed.qizhengResult ? ['七政四余'] : []),
    ...(computed.qimenLifetimeResult ? ['奇门终身局'] : []),
    ...(computed.vedicResult ? ['印度占星'] : []),
    ...(computed.suyaoResult ? ['宿曜占星'] : []),
    ...(computed.humanDesignResult ? ['人类图'] : []),
    ...(computed.mayaResult ? ['玛雅历'] : []),
  ];
  return {
    data: rendered.data,
    summary: {
      title: '命录综合资料',
      tags: included,
      lines: [
        `已聚合：${included.join('、')}`,
        ...(computed.omitted.length ? [`未计算：${computed.omitted.map((item) => item.system).join('、')}`] : []),
      ],
    },
    prompt: rendered.prompt,
  };
}

export async function promptForSavedMinglu(
  data: unknown,
  source: MingluSource,
  question: string,
  options?: Input['prompt'],
  context?: RuntimeContext,
  currentTime?: string,
) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('命录结果格式无效。');
  const saved = data as Record<string, unknown>;
  const newSystems = ['vedic', 'suyao', 'humanDesign', 'maya'] as const;
  const legacy = newSystems.every((id) => !Object.hasOwn(saved, id));
  const computed = await computeMinglu(source, question, context, currentTime, { legacy });
  const rendered = renderMingluPrompt(source, computed, question, options);
  const expected = rendered.data;
  const advancedTerms = new Set<string>(Object.values(depthGlossary).map(({ term }) => term));
  const expectedGlossary = legacy
    ? expected.matchedGlossary.filter((term) => ORIGINAL_MINGLU_GLOSSARY_ENTRIES.includes(term))
    : expected.matchedGlossary;
  const matchesGlossary = sameJsonValue(saved.matchedGlossary, expectedGlossary)
    || (!legacy && sameJsonValue(saved.matchedGlossary, expectedGlossary.filter(({ term }) => !advancedTerms.has(term))));
  const qizhengMatched = sameJsonValue(saved.qizheng ?? null, expected.qizheng ?? null, 1e-9)
    || (legacy
      && expected.qizheng != null
      && saved.qizheng !== null
      && typeof saved.qizheng === 'object'
      && !('tenStemTransforms' in saved.qizheng)
      && !('patterns' in saved.qizheng)
      && sameJsonValue(saved.qizheng, toLegacyQizhengChart(expected.qizheng), 1e-9));
  if (
    !sameJsonValue(saved.input, expected.input)
    || !sameJsonValue(saved.bazi, legacy ? computed.baziResult.data : expected.bazi)
    || !sameJsonValue(saved.ziwei, expected.ziwei)
    || !sameJsonValue(saved.astrolabe, expected.astrolabe, 1e-9)
    || !sameJsonValue(saved.bazhai, expected.bazhai)
    || !qizhengMatched
    || !sameJsonValue((saved.qimenLifetime as { baseChart?: unknown } | undefined)?.baseChart ?? null, (expected.qimenLifetime as { baseChart?: unknown } | undefined)?.baseChart ?? null)
    || !sameJsonValue(saved.omitted, expected.omitted)
    || !matchesGlossary
  ) {
    throw new Error('命录结果与保存的出生资料不一致。');
  }
  const matchesNewCharts = (charts: Record<(typeof newSystems)[number], unknown>) =>
    newSystems.every((id) => sameJsonValue(legacy ? saved[id] ?? null : saved[id], charts[id], 1e-9));
  if (!matchesNewCharts(expected)) {
    // 此前宿曜、人类图和玛雅历以保存时刻取岁运。用旧口径重算核验后再交付当前参考时点。
    const old = !legacy && source.referenceTime && Date.parse(source.referenceTime) !== Date.parse(currentTime ?? '')
      ? await computeMinglu(source, question, context, currentTime, { legacyTiming: true })
      : undefined;
    if (!old || !matchesNewCharts({
      vedic: old.vedicResult?.data ?? null,
      suyao: old.suyaoResult?.data ?? null,
      humanDesign: old.humanDesignResult?.data ?? null,
      maya: old.mayaResult?.data ?? null,
    })) {
      throw new Error('命录结果与保存的出生资料不一致。');
    }
  }
  return rendered.prompt;
}
