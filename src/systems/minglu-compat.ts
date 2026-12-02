import { sameJsonValue } from '../json-value';
import { canReplayChinaHistoricalDst, verifyWithCompatPlan } from '../reprompt/compat-runner';
import { getTransientFortuneTimingMode, setTransientFortuneTimingMode, type FortuneTimingMode } from '../router-model/fortune-timing-provider';
import type { RuntimeContext } from '../runtime-context';
import { astrolabeIndependent, renderAstrolabeIndependentData } from './astrolabe';
import { CLASSICAL_EXALTATION_BY_SIGN, TRADITIONAL_RULER_BY_SIGN, WESTERN_PLANETS } from './astrology/constants';
import { CLASSICAL_PLANETS, classicalRulersAt, type ClassicalPlanet } from './astrology/dignities';
import { BAZI_COMPACT_TIMING_HEADING, renderBaziCompactTiming } from './bazi';
import { sameSavedBazhaiData } from './bazhai';
import { sameSavedBaziData } from './bazi/natal-facts';
import { sameSavedZiweiReference } from './bazi-ziwei';
import { getSixtyCycleName } from './ganzhi-foundation';
import { matchesSavedQizheng, renderQizhengData, toBaselineQizhengChart } from './qizheng';
import { legacyQimenLifetimeStages, matchesSavedQimenLifetimeData, renderQimenLifetime } from './qimen-lifetime';
import { BEIJING_TIMEZONE_HOURS, civilDateTimeToUtcTimestamp, getCivilDateTimeAtFixedOffset } from './shared/fixed-offset-time';
import { legacyZiweiSnapshotOptions, ziweiIndependent } from './ziwei';
import { ORIGINAL_MINGLU_GLOSSARY_ENTRIES } from './minglu-glossary';
import {
  buildCrossSynthesis, collectMatchedGlossary, computeMinglu, depthGlossary, extractMingluDepth,
  matchesSavedMingluSections, renderMingluPrompt, topicLabels,
  type MingluComputed, type MingluPromptOptions, type MingluRendered, type MingluSource,
} from './minglu';

const archivedBaziTimingModes = new Map<string, FortuneTimingMode>([
  ['大运与近3年流年（手动）', 'years'],
  ['近4个月流月与流年（手动）', 'months'],
  ['近7天流日与流月（手动）', 'days'],
]);
const baziTimingHeading = `${BAZI_COMPACT_TIMING_HEADING}\n`;
const baziMonthLine = /^流月\(按月中节气月建，月初未交节属上月\)：(.+)$/mu;
const shortTermBaziTimingReason = '近期流月与今明流年（3月+3年窗）';

function withBaziTimingMode<T>(mode: FortuneTimingMode, run: () => T): T {
  const previous = getTransientFortuneTimingMode();
  setTransientFortuneTimingMode(mode);
  try {
    return run();
  } finally {
    setTransientFortuneTimingMode(previous);
  }
}

function archivedBaziDateQuestion(label: string, timing: string, anchorYear: number, referenceYear: number) {
  const dates = label.split('、');
  if (!anchorYear) return undefined;
  if (dates.length === 1) return `${anchorYear}年${dates[0]}`;
  const dayLine = timing.match(/^流日：(.+)$/mu)?.[1].split('｜', 6);
  if (dayLine?.length !== dates.length) return undefined;
  const dayCycleEpoch = Date.UTC(2000, 0, 1); // 戊午, cycle index 54.
  const fullDates: string[] = [];
  for (const [index, date] of dates.entries()) {
    const [, month, day] = /^(\d{1,2})月(\d{1,2})日$/u.exec(date)!;
    const ganZhi = dayLine[index].match(/^\d{1,2}\/\d{1,2}([甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥])/u)?.[1];
    if (!ganZhi) return undefined;
    // Only the anchor year survives in the month row. Recover the other years
    // from their day pillars, in the same supported range as the scope parser.
    const firstYear = index === 0 ? anchorYear : Math.max(1900, referenceYear - 12);
    const lastYear = index === 0 ? anchorYear : 2100;
    let match: string | undefined;
    for (let year = firstYear; year <= lastYear; year++) {
      const timestamp = Date.UTC(year, Number(month) - 1, Number(day));
      if (new Date(timestamp).getUTCMonth() + 1 !== Number(month)) continue;
      const offset = (timestamp - dayCycleEpoch) / 86_400_000;
      const candidate = `${year}年${date}`;
      if (getSixtyCycleName(54 + offset) === ganZhi && !fullDates.includes(candidate)) {
        match = candidate;
        break;
      }
    }
    if (!match) return undefined;
    fullDates.push(match);
  }
  return fullDates.join('、');
}

function archivedBaziQuestions(reason: string, timing: string, computed: MingluComputed): string[] {
  switch (reason) {
    case '常规默认近期流年（3年窗）': return ['原盘总览'];
    case '中期多年流年（5年窗）': return ['未来五年'];
    case '长期大运走势（附近期3年流年）': return ['一生'];
    case shortTermBaziTimingReason: return ['近期'];
    case '整周流日窗（7天）': return ['本周每天', '下周每天'];
    case '指定星期流日窗（2天）': return ['星期末', '下个星期末'];
    case '指定星期流日窗（3天）':
      return [...'一二三四五六日'].flatMap((day) => [`这个星期${day}`, `下个星期${day}`, `星期${day}`]);
    case '近日/择日流日窗（4天+3月）': return ['大前天', '前天', '昨天', '后天', '大后天'];
    case '近日/择日流日窗（5天+3月）': return ['今天', '明天'];
    case '近日/择日流日窗（10天+3月）': return ['半个月'];
    // At the start of the supported calendar, only January can survive the winter filter.
    case '近期流月窗（1个月）': return ['今年冬天', '明年冬天'];
  }

  const years = reason.match(/^指定年份（(\d{4}(?:、\d{4}){0,200})）前后扩窗$/u)?.[1];
  if (years) return [years.split('、').map((year) => `${year}年`).join('、')];
  const ages = reason.match(/^指定年龄换算流年（(\d{4}(?:、\d{4}){0,99})）$/u)?.[1];
  const { data } = computed.baziResult;
  if (ages && data.fortune) {
    const { year: birthYear } = getCivilDateTimeAtFixedOffset(new Date(data.fortune.birthTimestamp));
    return [ages.split('、').map((year) => `${Number(year) - birthYear}岁`).join('、')];
  }
  const month = reason.match(/^整月流日窗（(\d{4}年\d{1,2}月)共\d{2}天）$/u)?.[1];
  if (month) return [`${month}整月流日`];
  const monthLine = timing.match(baziMonthLine)?.[1];
  if (/^近期流月窗（[2-6]个月）$/u.test(reason) && monthLine) {
    const months = monthLine.split('｜', 7).map((item) => item.match(/^(\d{4})\/(1[0-2]|[1-9])月/u));
    if (months.length <= 6 && months.every((item) => item !== null)) {
      return [months.map(([, year, month]) => `${year}年${month}月`).join('、')];
    }
  }
  const dates = reason.match(/^指定日期流日窗（(\d{1,2}月\d{1,2}日(?:、\d{1,2}月\d{1,2}日){0,4})）$/u)?.[1];
  if (dates && monthLine) {
    const referenceTime = data.located?.timestamp ?? Date.parse(data.input.referenceTime ?? computed.subsystemSources.currentTime ?? '');
    if (!Number.isFinite(referenceTime)) return [];
    const { year } = getCivilDateTimeAtFixedOffset(new Date(referenceTime));
    const question = archivedBaziDateQuestion(dates, timing, Number(monthLine.match(/^\d{4}(?=\/)/u)?.[0]), data.located?.flowYear ?? year);
    if (question) return [question];
  }
  return [];
}

function archivedBaziMonthAnchors(timing: string, fortune: NonNullable<MingluComputed['baziResult']['data']['fortune']>) {
  const match = timing.match(baziMonthLine)?.[1].match(/^(19\d{2}|20\d{2}|2100)\/(1[0-2]|[1-9])月/u);
  if (!match) return [];
  const [, year, month] = match;
  const monthStart = (offset: number) => civilDateTimeToUtcTimestamp({
    year: Number(year), month: Number(month) + offset, day: 1,
  }, BEIJING_TIMEZONE_HOURS);
  const start = monthStart(0), end = monthStart(1);
  // Only the active 大运 can change within this month for the short-term window.
  const boundaries = fortune.cycles.slice(0, 8).flatMap(({ startTimestamp, endTimestamp }) => [startTimestamp, endTimestamp]);
  return [...new Set([start, ...boundaries.filter((timestamp) => start < timestamp && timestamp < end)])]
    .map((timestamp) => new Date(timestamp).toISOString());
}

function replayArchivedBazi(saved: Record<string, unknown>, computed: MingluComputed) {
  if (saved.baziTimingQuestion !== undefined || !Array.isArray(saved.sections)) return undefined;
  const section: { id?: unknown; markdown?: unknown } | undefined = saved.sections[0];
  if (section?.id !== 'bazi' || typeof section.markdown !== 'string') return undefined;
  const { patternRelations, baziResult, subsystemSources } = computed;
  const { fortune } = baziResult.data;
  if (!fortune || !patternRelations) return undefined;
  const blocks = baziResult.prompt.text.split('\n\n');
  const timingIndex = blocks.findIndex((block) => block.startsWith(baziTimingHeading));
  if (timingIndex === -1) return undefined;
  const timing = section.markdown.split('\n\n').find((block) => block.startsWith(baziTimingHeading));
  if (!timing) {
    const dayunIndex = blocks.findIndex((block) => block.startsWith('【大运】\n'));
    if (dayunIndex === -1) return undefined;
    // The historical natal-mode renderer expanded the 大运 block when timing was absent.
    const cycles = fortune.cycles.map(({ index, ganZhi, pillar, startTimestamp, endTimestamp }) => {
      const startYear = getCivilDateTimeAtFixedOffset(new Date(startTimestamp)).year;
      const endYear = getCivilDateTimeAtFixedOffset(new Date(endTimestamp)).year;
      const meta = `${pillar.tenGod}/${pillar.hiddenStems[0]?.tenGod ?? ''}，${pillar.naYin}，${pillar.lifeStage}`;
      return `${index + 1}：${ganZhi}（${meta}），${startYear}–${endYear}年`;
    });
    blocks[dayunIndex] = [blocks[dayunIndex], cycles.slice(0, 4).join('；'), cycles.slice(4, 8).join('；'),
      cycles.slice(8, 12).join('；')].filter(Boolean).join('\n');
    blocks.splice(timingIndex, 1);
  } else {
    const reason = timing.slice(baziTimingHeading.length).match(/^喜忌：[^\n｜]+｜窗：([^\n｜(]+)\(\d{4}(?:-\d{4})?\)/u)?.[1];
    if (!reason) return undefined;
    const manual = archivedBaziTimingModes.get(reason);
    const candidates = manual ? ['原盘总览'] : archivedBaziQuestions(reason, timing, computed);
    const matchesTiming = (anchor?: string) => candidates.some((candidate) =>
      renderBaziCompactTiming(baziResult.data, patternRelations, candidate, anchor) === timing);
    // The archive supplies candidate inputs. Every line must be reproduced by the verified chart.
    const matches = withBaziTimingMode(manual ?? 'auto', () => matchesTiming(subsystemSources.currentTime)
      || (!baziResult.data.input.referenceTime && reason === shortTermBaziTimingReason &&
        archivedBaziMonthAnchors(timing, fortune).some(matchesTiming)));
    if (!matches) return undefined;
    blocks[timingIndex] = timing;
  }
  return { baziResult: { ...baziResult, prompt: { text: blocks.join('\n\n') } }, natal: !timing };
}

function withoutMingluTimingBlock<T extends { prompt: { text: string } } | null>(result: T, heading: string): T {
  return result && {
    ...result,
    prompt: { text: result.prompt.text.split('\n\n').filter((block) => !block.startsWith(`${heading}\n`)).join('\n\n') },
  };
}

function renderArchivedNatalMinglu(computed: MingluComputed): MingluComputed {
  // Natal mode also suppressed these captions in the other verified subcharts.
  return {
    ...computed,
    ziweiResult: withoutMingluTimingBlock(computed.ziweiResult, '【运限动态与流年四化（压平精要）】'),
    astrolabeResult: withoutMingluTimingBlock(computed.astrolabeResult, '【小限与年运窗口（压平精要）】'),
    qizhengResult: withoutMingluTimingBlock(computed.qizhengResult, '【行限与流年小限（压平精要）】'),
    qimenLifetimeResult: withoutMingluTimingBlock(computed.qimenLifetimeResult, '【阶段运限与流年落宫（压平精要）】'),
  };
}

type MingluAstrolabeData = NonNullable<MingluComputed['astrolabeResult']>['data'];

function historicalHardAspectLine(data: MingluAstrolabeData) {
  const label = '核心困难相位与出口：';
  const planets = new Set<string>(WESTERN_PLANETS);
  const personal = new Set<string>(WESTERN_PLANETS.slice(0, 5));
  const points = Object.fromEntries(data.points.map((point) => [point.id, point]));
  const aspects = data.aspects.filter(({ first, second }) => planets.has(first) && planets.has(second));
  const personalCount = ({ first, second }: (typeof aspects)[number]) => Number(personal.has(first)) + Number(personal.has(second));
  const hard = aspects.filter(({ type }) => type === 'square' || type === 'opposition')
    .sort((a, b) => personalCount(b) - personalCount(a) || a.deviation - b.deviation)
    .slice(0, 6);
  if (!hard.length) return `${label}十大星体间未见容许度内的刑相或冲相。`;

  const soft = aspects.filter(({ type }) => type === 'trine' || type === 'sextile');
  const outlets = (id: string, other: string) => soft.flatMap((aspect) => {
    const target = aspect.first === id ? aspect.second : aspect.second === id ? aspect.first : undefined;
    return target && target !== other ? [{ source: id, target, aspect }] : [];
  });
  // Classical hosts could receive any of the ten planets in a791a181.
  const receives = (host: string, guestSign: number) =>
    TRADITIONAL_RULER_BY_SIGN[guestSign] === host || CLASSICAL_EXALTATION_BY_SIGN[guestSign] === host;
  const notes = hard.map(({ first, second, name, deviation }) => {
    const a = points[first], b = points[second];
    const buffers: string[] = [];
    const firstOutlets = outlets(first, second), secondOutlets = outlets(second, first);
    const mediators = WESTERN_PLANETS.filter((id) =>
      firstOutlets.some(({ target }) => target === id) && secondOutlets.some(({ target }) => target === id));
    if (mediators.length) buffers.push(`第三方调解星（拱/六合双联）：${mediators.map((id) => points[id].name).join('、')}`);
    const aReceivesB = receives(first, b.signIndex), bReceivesA = receives(second, a.signIndex);
    if (aReceivesB && bReceivesA) buffers.push('双方互溶缓冲');
    else if (aReceivesB) buffers.push(`${a.name}接纳${b.name}`);
    else if (bReceivesA) buffers.push(`${b.name}接纳${a.name}`);
    if (!mediators.length && (firstOutlets.length || secondOutlets.length)) {
      const singleOutlets = [...firstOutlets.slice(0, 1), ...secondOutlets.slice(0, 1)]
        .map(({ source, target, aspect }) => `${points[source].name}→${points[target].name}（${aspect.name}，偏差${aspect.deviation.toFixed(2)}°）`);
      buffers.push(`单边和谐出口：${singleOutlets.join('、')}`);
    }
    return `${a.name}${name}${b.name}（偏差${deviation.toFixed(2)}°）→${buffers.join('；') || '无直接和谐出口或接纳缓冲'}`;
  });
  return `${label}${notes.join('；')}。`;
}

function renderHistoricalAstrolabe(data: MingluAstrolabeData, question: string, legacyProfection = false) {
  const classical = data.points.filter((point) => CLASSICAL_PLANETS.includes(point.id as ClassicalPlanet));
  const mutual: string[] = [];
  for (let index = 0; index < classical.length; index++) {
    const first = classical[index];
    const firstRulers = classicalRulersAt(first.signIndex * 30, data.basis.dayChart);
    for (const second of classical.slice(index + 1)) {
      const secondRulers = classicalRulersAt(second.signIndex * 30, data.basis.dayChart);
      const firstDomicile = secondRulers.domicile === first.id, secondDomicile = firstRulers.domicile === second.id;
      const firstExaltation = secondRulers.exaltation === first.id, secondExaltation = firstRulers.exaltation === second.id;
      const label = firstDomicile && secondDomicile ? '入庙守护'
        : firstExaltation && secondExaltation ? '曜升'
        : (firstDomicile && secondExaltation) || (firstExaltation && secondDomicile) ? '入庙–曜升混合' : '';
      if (label) mutual.push(`互溶结构：${first.name}（${first.sign}第${first.house}宫）与${second.name}（${second.sign}第${second.house}宫）${label}互溶`);
    }
  }
  const { text } = renderAstrolabeIndependentData({ ...data, classicalDignities: undefined }, question, undefined, { legacyProfection });
  return { text: text.split('\n\n').map((block) => {
    if (block.startsWith('【相位格局与能量制衡关系】\n')) {
      return block.replace(/^核心困难相位与出口：[^\n]*$/mu, () => historicalHardAspectLine(data));
    }
    if (!block.startsWith('【十大星体格局】\n')) return block;
    const lines = block.split('\n').filter((line) => !line.startsWith('互溶结构：'));
    if (mutual.length) return [...lines, ...mutual].join('\n');
    return lines.length > 1 ? lines.join('\n') : '【十大星体格局】\n按当前相位及星群规则未发现格局。';
  }).join('\n\n') };
}

function matchesSavedMingluSynthesis(saved: unknown, computed: MingluComputed, legacy: boolean) {
  if (!saved || typeof saved !== 'object' || !('topic' in saved) ||
    typeof saved.topic !== 'string' || !Object.hasOwn(topicLabels, saved.topic)) return false;
  const topic = saved.topic as keyof typeof topicLabels;
  const depth = extractMingluDepth(computed);
  const current = buildCrossSynthesis(computed, topic, depth);
  if (sameJsonValue(saved, current, 1e-9)) return true;
  const expected = buildCrossSynthesis(computed, topic, depth, { legacyEastern: true, legacyDimensions: true });
  const previous = buildCrossSynthesis(computed, topic, depth, { legacyDimensions: true });
  if (sameJsonValue(saved, previous, 1e-9)) return true;
  if (sameJsonValue(saved, expected, 1e-9)) return true;
  const vedic = computed.vedicResult;
  if (vedic && !Object.hasOwn(vedic.data, 'dashamsha')) {
    if ([current, previous, expected].some((variant) => sameJsonValue(saved, {
      ...variant,
      dimensions: variant.dimensions.map((dimension) =>
        typeof dimension.vedicFocus === 'string'
          ? { ...dimension, vedicFocus: dimension.vedicFocus.replace('火星煞严格豁免', '火星煞已豁免') }
          : dimension),
    }, 1e-9))) return true;
  }
  const gochara = vedic?.data.gochara;
  if (vedic && gochara && gochara.jupiter.effectiveOutlook !== gochara.jupiter.outlook) {
    const historicalVedic = {
      ...vedic,
      data: { ...vedic.data, gochara: { ...gochara, jupiter: { ...gochara.jupiter, effectiveOutlook: gochara.jupiter.outlook } } },
    };
    const historical = { ...computed, vedicResult: historicalVedic };
    const historicalDepth = extractMingluDepth(historical);
    if ([false, true].some((legacyEastern) =>
      [false, true].some((legacyDimensions) => sameJsonValue(saved, buildCrossSynthesis(historical, topic, historicalDepth, { legacyEastern, legacyDimensions }), 1e-9)))) return true;
  }
  if (!legacy) return false;
  const { pairedCorroborations: _pairs, dimensions, ...historical } = expected;
  return sameJsonValue(saved, {
    ...historical,
    dimensions: dimensions.filter(({ id }) => id !== 'timing').map(
      ({ vedicFocus: _vedic, suyaoFocus: _suyao, humanDesignFocus: _hd, mayaFocus: _maya, ...dimension }) => ({
        ...dimension,
        ...(dimension.id === 'career-wealth' && dimension.qizhengFocus
          ? { qizhengFocus: '参考七政官禄宫/财帛宫星曜躔度与恩难' } : {}),
      }),
    ),
    note: '跨体系对照将八字干支、紫微宫星、西洋黄道宫位与八宅方位的同题观察点并列整理；不同体系推演逻辑独立，不作机械加权打分。',
  }, 1e-9);
}

export async function verifyHistoricalMinglu(
  saved: Record<string, unknown>,
  source: MingluSource,
  question: string,
  computed: MingluComputed,
  rendered: MingluRendered,
  options?: MingluPromptOptions,
  context?: RuntimeContext,
  currentTime?: string,
) {
  const verified = await verifyWithCompatPlan(rendered.prompt, false, () => [
    false, ...(canReplayChinaHistoricalDst(source.birth?.timeZoneId, source.birthRange?.timeZoneId) ? [true] : []),
  ], async (legacyDst) => {
    if (legacyDst) return verifySavedMingluWithMode(saved, source, question, computed, rendered, options, context, currentTime, true);
    try {
      return await verifySavedMingluWithMode(saved, source, question, computed, rendered, options, context, currentTime, false);
    } catch (error) {
      if (!canReplayChinaHistoricalDst(source.birth?.timeZoneId, source.birthRange?.timeZoneId)) throw error;
      return undefined;
    }
  });
  if (!verified) throw new Error('命录结果与保存的出生资料不一致。');
  return verified;
}

async function verifySavedMingluWithMode(
  saved: Record<string, unknown>,
  source: MingluSource,
  question: string,
  current: MingluComputed,
  currentRendered: MingluRendered,
  options?: MingluPromptOptions,
  context?: RuntimeContext,
  currentTime?: string,
  legacyAsiaShanghaiDst = false,
) {
  const newSystems = ['vedic', 'suyao', 'humanDesign', 'maya'] as const;
  const legacy = newSystems.every((id) => !Object.hasOwn(saved, id));
  const savedAstrolabe = saved.astrolabe as { flow?: unknown } | null;
  const legacyAstrolabeFlow = !savedAstrolabe?.flow;
  const replaysChart = legacy || legacyAstrolabeFlow || legacyAsiaShanghaiDst;
  const computed = replaysChart
    ? await computeMinglu(source, question, context, currentTime, { legacy, legacyAstrolabeFlow, legacyAsiaShanghaiDst })
    : current;
  const rendered = replaysChart ? renderMingluPrompt(source, computed, question, options) : currentRendered;
  const expected = rendered.data;
  const advancedTerms = new Set<string>(Object.values(depthGlossary).map(({ term }) => term));
  const originalTerms = new Set(ORIGINAL_MINGLU_GLOSSARY_ENTRIES.map((item) => item.term));
  const expectedGlossary = legacy
    ? expected.matchedGlossary.filter((item) => originalTerms.has(item.term))
    : expected.matchedGlossary;
  const matchesGlossary = sameJsonValue(saved.matchedGlossary, expectedGlossary)
    || (!legacy && sameJsonValue(saved.matchedGlossary, expectedGlossary.filter(({ term }) => !advancedTerms.has(term))));
  const qizhengMatched = expected.qizheng
    ? matchesSavedQizheng(saved.qizheng, expected.qizheng)
    : saved.qizheng == null;
  const historicalAstrolabe = expected.astrolabe && saved.astrolabe &&
    typeof saved.astrolabe === 'object' && !Object.hasOwn(saved.astrolabe, 'classicalDignities');
  const projectComparableAstrolabe = (data: NonNullable<MingluComputed['astrolabeResult']>['data']) =>
    historicalAstrolabe ? { ...data, classicalDignities: undefined } : data;
  const comparableAstrolabe = expected.astrolabe ? projectComparableAstrolabe(expected.astrolabe) : expected.astrolabe;
  let legacyAstrolabeResult: MingluComputed['astrolabeResult'] | undefined;
  let astrolabeMatched = sameJsonValue(saved.astrolabe, comparableAstrolabe, 1e-9);
  if (!astrolabeMatched && expected.astrolabe?.basis.houseSystem === 'whole_sign' && computed.subsystemSources.astrolabeSource) {
    const candidateRaw = await astrolabeIndependent(computed.subsystemSources.astrolabeSource, context, { legacyWholeSign: true, legacyAsiaShanghaiDst });
    const candidate: NonNullable<MingluComputed['astrolabeResult']> = {
      ...candidateRaw,
      data: { ...candidateRaw.data, basis: { ...candidateRaw.data.basis, ...computed.chinaDstBasis } },
    };
    if (sameJsonValue(saved.astrolabe, projectComparableAstrolabe(candidate.data), 1e-9)) {
      astrolabeMatched = true;
      legacyAstrolabeResult = candidate;
    }
  }
  const oldZiwei = computed.ziweiResult && !sameSavedZiweiReference(saved.ziwei, expected.ziwei)
    ? await ziweiIndependent({ ...computed.ziweiResult.data.input, question }, currentTime, { ...legacyZiweiSnapshotOptions, legacyAsiaShanghaiDst })
    : undefined;
  const ziweiMatched = sameSavedZiweiReference(saved.ziwei, oldZiwei?.data ?? expected.ziwei);
  const qimenMatched = expected.qimenLifetime
    ? matchesSavedQimenLifetimeData(saved.qimenLifetime as Partial<typeof expected.qimenLifetime> | null, expected.qimenLifetime)
    : saved.qimenLifetime == null;
  const bazhaiMatched = sameSavedBazhaiData(saved.bazhai, expected.bazhai) || (() => {
    const bazhai = expected.bazhai;
    const birth = source.birth;
    const { civilExactBirth } = computed.subsystemSources;
    if (!bazhai || bazhai.input.person.kind !== 'birth' || !birth || birth.clock.kind !== 'exact' || !civilExactBirth) return false;
    const { hour, minute, second, ...person } = bazhai.input.person as typeof bazhai.input.person & { hour?: number; minute?: number; second?: number };
    const matchesPerson = (person: NonNullable<typeof expected.bazhai>['input']['person']) =>
      sameSavedBazhaiData(saved.bazhai, { ...bazhai, input: { ...bazhai.input, person } });
    if (matchesPerson(person)) return true;
    const originalClock = { hour: birth.clock.hour, minute: birth.clock.minute, second: birth.clock.second };
    const originalPerson = {
      kind: 'birth' as const, year: civilExactBirth.year, month: civilExactBirth.month, day: civilExactBirth.day, gender: person.gender,
      clock: originalClock, timezone: birth.timezone, timeZoneId: birth.timeZoneId, applyChinaDst: birth.applyChinaDst || undefined,
    };
    // Some fixed China-DST archives used the corrected date with the original clock.
    return matchesPerson(originalPerson) || (birth.applyChinaDst === true && matchesPerson({
      ...originalPerson, year: person.year, month: person.month, day: person.day,
    }));
  })();
  if (
    !sameJsonValue(saved.input, expected.input)
    || !sameSavedBaziData(saved.bazi, legacy ? computed.baziResult.data : expected.bazi)
    || !ziweiMatched
    || !astrolabeMatched
    || !bazhaiMatched
    || !qizhengMatched
    || !qimenMatched
    || !sameJsonValue(saved.omitted, expected.omitted)
  ) {
    throw new Error('命录结果与保存的出生资料不一致。');
  }
  const verifyNewCharts = async (computation: MingluComputed) => {
    const historical: Partial<Record<(typeof newSystems)[number], boolean>> = {};
    for (const id of newSystems) {
      const savedVal = legacy ? saved[id] ?? null : saved[id];
      const expectedVal = id === 'vedic' ? computation.vedicResult?.data ?? null
        : id === 'suyao' ? computation.suyaoResult?.data ?? null
          : id === 'humanDesign' ? computation.humanDesignResult?.data ?? null
            : computation.mayaResult?.data ?? null;
      if (expectedVal == null) {
        if (savedVal !== null) return null;
        continue;
      }
      if (sameJsonValue(savedVal, expectedVal, 1e-9)) continue;
      let matched = false;
      if (id === 'vedic' && computation.subsystemSources.vedicSource) {
        const { matchesSavedVedicData } = await import('./vedic');
        matched = await matchesSavedVedicData(
          savedVal, computation.subsystemSources.vedicSource, expectedVal as NonNullable<MingluComputed['vedicResult']>['data'], computation.subsystemSources.currentTime,
        );
      } else if (id === 'suyao' && computation.subsystemSources.suyaoSource) {
        const { calculateSuyaoData, matchesSavedSuyaoData } = await import('./suyao');
        const { suyaoSource, legacySuyaoSource, timingReference } = computation.subsystemSources;
        matched = matchesSavedSuyaoData(savedVal, expectedVal as NonNullable<MingluComputed['suyaoResult']>['data'])
          || matchesSavedSuyaoData(savedVal, await calculateSuyaoData(suyaoSource, timingReference, true));
        if (!matched && legacySuyaoSource) {
          matched = matchesSavedSuyaoData(savedVal, await calculateSuyaoData(legacySuyaoSource, timingReference))
            || matchesSavedSuyaoData(savedVal, await calculateSuyaoData(legacySuyaoSource, timingReference, true));
        }
      } else if (id === 'humanDesign' && computation.subsystemSources.humanDesignSource) {
        const { matchesSavedHumanDesignData } = await import('./human-design');
        matched = await matchesSavedHumanDesignData(
          savedVal, computation.subsystemSources.humanDesignSource, expectedVal as NonNullable<MingluComputed['humanDesignResult']>['data'], computation.subsystemSources.timingReference,
        );
      } else if (id === 'maya' && computation.subsystemSources.mayaSource) {
        const { calculateMayaData, matchesSavedMayaData } = await import('./maya');
        const mayaSource = computation.subsystemSources.mayaSource;
        const dateOnly = computation.subsystemSources.mayaDateOnly!;
        const { year, month, day } = dateOnly;
        const archivedSource = { ...mayaSource, person1: { year, month, day } };
        const dateOnlySource = { ...mayaSource, person1: dateOnly };
        const timing = computation.subsystemSources.timingReference;
        matched = matchesSavedMayaData(savedVal, mayaSource, expectedVal as NonNullable<MingluComputed['mayaResult']>['data'])
          || matchesSavedMayaData(savedVal, dateOnlySource, calculateMayaData(dateOnlySource, timing))
          || matchesSavedMayaData(savedVal, archivedSource, calculateMayaData(archivedSource, timing, true));
      }
      if (!matched) return null;
      historical[id] = true;
    }
    return historical;
  };
  let savedComputation = computed;
  let historicalNew = await verifyNewCharts(computed);
  if (!historicalNew) {
    // 此前宿曜、人类图和玛雅历以保存时刻取岁运。用旧口径重算核验后再交付当前参考时点。
    const old = !legacy && source.referenceTime && Date.parse(source.referenceTime) !== Date.parse(currentTime ?? '')
      ? await computeMinglu(source, question, context, currentTime, { legacyTiming: true, legacyAstrolabeFlow, legacyAsiaShanghaiDst })
      : undefined;
    historicalNew = old ? await verifyNewCharts(old) : null;
    if (!old || !historicalNew) {
      throw new Error('命录结果与保存的出生资料不一致。');
    }
    savedComputation = old;
  }
  const sectionsComputation = { ...savedComputation };
  const synthesisComputation = { ...savedComputation };
  const astrolabe = legacyAstrolabeResult ?? savedComputation.astrolabeResult;
  if (legacyAstrolabeResult) {
    sectionsComputation.astrolabeResult = legacyAstrolabeResult;
    synthesisComputation.astrolabeResult = legacyAstrolabeResult;
  }
  if (historicalAstrolabe && astrolabe) {
    sectionsComputation.astrolabeResult = { ...astrolabe, prompt: renderHistoricalAstrolabe(astrolabe.data, question) };
  }
  const ziwei = oldZiwei ?? savedComputation.ziweiResult;
  if (oldZiwei) {
    sectionsComputation.ziweiResult = oldZiwei;
    synthesisComputation.ziweiResult = oldZiwei;
  }
  const savedZiwei = saved.ziwei as { reference?: { monthLabel?: string } } | null;
  if (ziwei && !('unknown' in ziwei.data) && ziwei.data.reference && savedZiwei?.reference &&
      !Object.hasOwn(savedZiwei.reference, 'monthLabel')) {
    sectionsComputation.ziweiResult = { ...ziwei, prompt: {
      text: ziwei.prompt.text.replace(`\n流月：${ziwei.data.reference.monthLabel}，`, '\n流月：'),
    } };
  }
  const qizhengResult = savedComputation.qizhengResult;
  if (qizhengResult && sameJsonValue(saved.qizheng, toBaselineQizhengChart(qizhengResult.data), 1e-9)) {
    sectionsComputation.qizhengResult = { ...qizhengResult, prompt: renderQizhengData(qizhengResult.data, question, undefined, true) };
  }
  if (historicalNew.vedic && savedComputation.vedicResult && saved.vedic && typeof saved.vedic === 'object') {
    const { renderHistoricalVedicData } = await import('./vedic');
    const savedVedic = saved.vedic as Record<string, unknown>;
    sectionsComputation.vedicResult = {
      ...savedComputation.vedicResult,
      prompt: renderHistoricalVedicData(savedVedic, savedComputation.vedicResult.data, question),
    };
    synthesisComputation.vedicResult = {
      ...savedComputation.vedicResult,
      data: saved.vedic as NonNullable<MingluComputed['vedicResult']>['data'],
    };
  }
  if (historicalNew.suyao && savedComputation.suyaoResult && saved.suyao && typeof saved.suyao === 'object') {
    const { renderSuyaoData } = await import('./suyao');
    const savedSuyao = saved.suyao as NonNullable<MingluComputed['suyaoResult']>['data'];
    sectionsComputation.suyaoResult = {
      ...savedComputation.suyaoResult,
      prompt: renderSuyaoData(savedSuyao, question),
    };
    synthesisComputation.suyaoResult = {
      ...savedComputation.suyaoResult,
      data: savedSuyao,
    };
  }
  if (historicalNew.humanDesign && savedComputation.humanDesignResult && saved.humanDesign && typeof saved.humanDesign === 'object') {
    const { renderHistoricalHumanDesignPrompt } = await import('./human-design');
    const savedHd = saved.humanDesign as Record<string, unknown>;
    sectionsComputation.humanDesignResult = {
      ...savedComputation.humanDesignResult,
      prompt: renderHistoricalHumanDesignPrompt(savedHd, savedComputation.humanDesignResult.data, question),
    };
    synthesisComputation.humanDesignResult = {
      ...savedComputation.humanDesignResult,
      data: saved.humanDesign as NonNullable<MingluComputed['humanDesignResult']>['data'],
    };
  }
  if (historicalNew.maya && savedComputation.mayaResult && saved.maya && typeof saved.maya === 'object') {
    const { renderMayaPrompt } = await import('./maya');
    const savedMaya = saved.maya as NonNullable<MingluComputed['mayaResult']>['data'];
    sectionsComputation.mayaResult = {
      ...savedComputation.mayaResult,
      prompt: renderMayaPrompt(savedMaya, question),
    };
    synthesisComputation.mayaResult = {
      ...savedComputation.mayaResult,
      data: savedMaya,
    };
  }
  const synthesisGlossary = collectMatchedGlossary(synthesisComputation, extractMingluDepth(synthesisComputation));
  const validGlossary = matchesGlossary
    || (!legacy && (
      sameJsonValue(saved.matchedGlossary, synthesisGlossary)
      || sameJsonValue(saved.matchedGlossary, synthesisGlossary.filter(({ term }) => !advancedTerms.has(term)))
    ));
  const replayedBazi = replayArchivedBazi(saved, sectionsComputation);
  if (replayedBazi) sectionsComputation.baziResult = replayedBazi.baziResult;
  const sectionCompat = { legacy, legacyAdvisory: true };
  const matchesTimingSections = (computation: MingluComputed) => matchesSavedMingluSections(saved,
    replayedBazi?.natal ? renderArchivedNatalMinglu(computation) : computation, sectionCompat);
  const matchesSections = (computation: MingluComputed) => {
    if (matchesTimingSections(computation)) return true;
    const qimen = computation.qimenLifetimeResult;
    if (!qimen) return false;
    const legacyData = { ...qimen.data, stages: legacyQimenLifetimeStages(qimen.data) };
    const prompt = renderQimenLifetime(legacyData, question, undefined, source.referenceTime ?? currentTime ?? '2026-01-01T00:00:00.000Z');
    return matchesTimingSections({ ...computation, qimenLifetimeResult: { ...qimen, prompt } });
  };
  const sectionsMatch = matchesSections(sectionsComputation) || Boolean(legacyAstrolabeFlow && astrolabe &&
    matchesSections({ ...sectionsComputation, astrolabeResult: { ...astrolabe,
      prompt: historicalAstrolabe ? renderHistoricalAstrolabe(astrolabe.data, question, true)
        : renderAstrolabeIndependentData(astrolabe.data, question, undefined, { legacyProfection: true }),
    } }));
  if (!validGlossary
    || !sectionsMatch
    || !matchesSavedMingluSynthesis(saved.crossSynthesis, synthesisComputation, legacy)) {
    throw new Error('命录结果与保存的出生资料不一致。');
  }
  return rendered.prompt;
}
