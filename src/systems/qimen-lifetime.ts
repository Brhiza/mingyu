import { readingEvidence } from './school-algorithms/format';
import { promptInlineValue } from '../prompt/prompt-question';
import { natalPromptFacts } from './shared/natal-age';
import { formatGenderLabel } from './shared/declarative';
import { formatQimenReference } from './qimen/prompt-reference';
import reference from './qimen-reference.json';
import { qimenFactsSection } from './qimen/prompt-facts';
import { type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { qimenLifetimeReference } from './qimen/lifetime/stages';
import { lifetimeScanBoundary } from './qimen/scope';
import type { z } from 'zod';
import type { qimenLifetimeInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { chinaDstAdvisory, isChinaDstApplicable } from './birth-time';
import { calculateLifetime, resolveLifetimeBirth, type LifetimeInput } from './qimen/lifetime/chart';
import { resolveLifetimeFlowYear } from './qimen/lifetime/dynamic';
import {
  buildCompactQimenFortuneBlock,
  buildCompactStageRelationsNote,
  buildLifetimeFocusCrossRelations,
  filterLifetimeTopicsForQuestion,
} from './qimen/lifetime/prompt-sections';
import { formatQimenPatternRelations } from './qimen/patterns';
import { selectQimenClassics } from './classics/qimen';
import { formatClassicExcerpts } from './classics/types';
import { digestQimenLifetime, refineQimenCandidateRelations } from './situation-digest/qimen';
import type { DigestRecord } from './situation-digest/types';
import { collectQimenFocalClassicInputs, qimenFocusPalaces } from './qimen/prompt-summary';
import { describeDayHourJu, describeQimenLayout, getDunJiaStem } from './qimen/layout';
import { branchPalaces, findTianPanByStem } from './qimen/palace';
import { formatFixedTimezoneOffset } from './shared/civil-time';
import { lifetimeLocalTime } from './qimen/lifetime/civil-clock';

type Input = z.infer<typeof qimenLifetimeInput>;
export type QimenLifetimeData = Awaited<ReturnType<typeof calculateLifetime>>;
type Data = QimenLifetimeData;
export { locateQimenLifetimeStage } from './qimen/lifetime/stages';
type Options = Input['prompt'];


export function describeQimenLifetimeTiming(data: Data, timestamp: number): string | null {
  if (!Number.isFinite(timestamp) || timestamp < data.basis.birthTimestamp) return null;
  const { refDate, current: stage } = qimenLifetimeReference(data, timestamp);
  const year = refDate.getUTCFullYear();
  if (year < 1900 || year > 2200) throw inputError('奇门终身局流年查询仅支持 1900 至 2200 年。', 'referenceTime');
  const { ganzhi: ganZhi } = resolveLifetimeFlowYear(timestamp, year);
  const stem = getDunJiaStem(ganZhi);
  const natal = data.baseChart.jiuGongGe;
  const annual = natal.find((p) => p.gong === branchPalaces[ganZhi[1]]);
  const stemPalace = findTianPanByStem(data.baseChart, stem);
  return [
    stage ? stage.title + '，主导宫' + (stage.dominantPalaces.map((p) => p.name).join('、') || '待起运') : '',
    annual ? ganZhi + '流年太岁落' + annual.name + '（' + [annual.renPan.door, annual.tianPan.star, annual.shenPan.god].filter(Boolean).join('·') + '）' : '',
    stemPalace ? '岁干' + stem + '落' + stemPalace.name : '',
  ].filter(Boolean).join('；') || null;
}

export function renderQimenLifetime(data: Data, question: string, options: Options, now: string, timingMode?: FortuneTimingMode) {
  const evidence = data.baseChart.evidenceAnalysis;
  if (!evidence) throw new Error('终身局缺少本命盘证据。');
  const scope = timingMode === 'natal' ? 'natal' : options?.scope ?? 'full';
  const selectedStage = scope === 'stage' ? data.stages[options!.stageIndex!] : undefined;
  if (scope === 'stage' && !selectedStage) throw inputError('所选阶段索引超出已有阶段范围。', 'prompt.stageIndex');
  const isFullDetail = options?.detailMode === 'full';
  const stages = scope === 'natal' ? [] : selectedStage ? [selectedStage] : data.stages;
  const formatBasisTime = (ts: number) => lifetimeLocalTime(ts, data.basis).replace('T', ' ');
  const dynamic = scope === 'natal' ? [] : (data.dynamicFacts ?? []).filter((fact) => !selectedStage || fact.stageIndices.includes(selectedStage.stageIndex));
  const dailySummaryByYear = new Map<string, string[]>();
  const nonDailyDynamicText: string[] = [];
  for (const fact of dynamic) {
    const dates = selectedStage ? fact.dates?.filter((date) => date.stageIndices.includes(selectedStage.stageIndex)) : fact.dates;
    if (!isFullDetail && fact.kind === 'daily' && dates?.length) {
      const yearMatch = /^(\d+年)(.+)$/u.exec(fact.label);
      const yearKey = yearMatch?.[1] ?? '日支';
      const relLabel = yearMatch?.[2] ?? fact.label;
      const list = dailySummaryByYear.get(yearKey) ?? [];
      list.push(`${relLabel}${dates.length}日`);
      dailySummaryByYear.set(yearKey, list);
      continue;
    }
    const when = fact.interval
      ? `${formatBasisTime(Math.max(fact.interval.startTimestamp, selectedStage?.startTimestamp ?? -Infinity))} 至 ${formatBasisTime(Math.min(fact.interval.endTimestamp, selectedStage?.endTimestamp ?? Infinity))}（起点含、终点不含）`
      : fact.dateTime
        ? `当地交节：${fact.dateTime.replace('T', ' ')}`
        : '';
    const dateDetails = dates?.length ? options?.detailMode === 'full'
      ? `命中日期（当地公历日）：${dates.map((date) => `${date.date} ${date.ganzhi}［阶段${date.stageIndices.join('、') || '无'}］`).join('；')}`
      : `命中 ${dates.length} 个当地公历日（${dates[0].date} 至 ${dates[dates.length - 1].date}）`
      : '';
    const supportsText = fact.supports.length
      ? `支持${!isFullDetail && fact.kind === 'annual' ? '（依流年值年盘）' : ''}：${fact.supports.join('；')}`
      : '';
    const constraintsText = fact.constraints.length
      ? `制约${!isFullDetail && fact.kind === 'annual' ? '（依流年值年盘）' : ''}：${fact.constraints.join('；')}`
      : '';
    nonDailyDynamicText.push([
      `${fact.label}｜涉及阶段 ${selectedStage?.stageIndex ?? (fact.stageIndices.join('、') || '未落入已列阶段')}${when ? `｜${when}` : ''}`,
      ...fact.details,
      supportsText,
      constraintsText,
      dateDetails,
    ].filter(Boolean).join('\n'));
  }
  const dailySummaryText = [...dailySummaryByYear.entries()].map(
    ([yearKey, items]) => `${yearKey}日支统计（当地公历日）：${items.join('、')}（完整逐日请追问详盘）。`,
  );
  const dynamicText = [...nonDailyDynamicText, ...dailySummaryText];
  const dynamicStart = dynamic.find(f => f.interval)?.interval?.startTimestamp;
  const boundary = lifetimeScanBoundary(dynamicStart === undefined ? undefined : Math.max(dynamicStart, selectedStage?.startTimestamp ?? -Infinity), data.basis.birthTimestamp);
  if (boundary && dynamicText.length) dynamicText.unshift(boundary);
  const stageLimitations = [...new Set(stages.flatMap((stage) => stage.limitations))];
  const policy = data.basis.stagePolicy;
  const stageAgeRule = policy.model === 'decadalGanzhi'
    ? policy.ageSystem === 'nominalAge' ? '东八区农历正月初一换虚岁' : '东八区周年时刻计周岁'
    : `${policy.anchorRule === 'lunarNewYear' ? '当地正月初一起点' : policy.anchorRule === 'solarTermBoundary' ? '立春交节瞬时' : '当地公历周年时刻'}划分阶段，${policy.ageSystem === 'nominalAge' ? '虚岁从1起' : '年龄从0起'}`
      + (!['lunarNewYear', 'solarTermBoundary'].includes(policy.anchorRule ?? '') && data.basis.localDateTime.slice(5, 10) === '02-29' ? '；平年取二月末' : '')
      + (policy.anchorRule !== 'solarTermBoundary' && (data.basis.timeZoneId || data.basis.applyChinaDst) ? '；后续分界取当地钟表首次抵达或越过目标的瞬时' : '');
  const stageText = stages.map((stage) => {
    const precise = isFullDetail
      ? `精确区间：${stage.startDateTime} 至 ${stage.endDateTimeExclusive}（起点含、终点不含）`
      : `[${stage.startDateTime},${stage.endDateTimeExclusive})`;
    const isDecadal = data.basis.stagePolicy.model === 'decadalGanzhi';
    if (!isFullDetail) {
      const compactMarkers = stage.associatedMarkers
        .map((m) => m
          .replace(/^运干([^：]+)：天盘(.+)$/u, '天$2')
          .replace(/^运干([^：]+)：地盘(.+)$/u, '地$2')
          .replace(/^运支([^：]+)：后天卦宫(.+)$/u, '支$2')
          .replace(/宫(?=$|（)/gu, ''))
        .join('/');
      const assoc = compactMarkers || `主${stage.dominantPalaces.map((p) => p.name).join('、') || '无'}`;
      return [
        `${isDecadal ? '' : stage.stageIndex + '｜'}${stage.title}（${stage.ageStart}–${stage.ageEnd}岁，${precise}）：${assoc}`,
        !isDecadal && stage.stageTheme ? stage.stageTheme : '',
      ].filter(Boolean).join('；');
    }
    return [`${stage.stageIndex}｜${stage.title}｜${stage.ageStart}–${stage.ageEnd}岁｜${precise}`,
      `主导宫：${stage.dominantPalaces.map((p) => p.name).join('、') || '无'}；关联：${stage.associatedMarkers.join('、') || '无'}`,
      stage.stageTheme,
      stage.supportFacts.length ? `支持：${stage.supportFacts.join('；')}` : '',
      stage.constraintFacts.length ? `制约：${stage.constraintFacts.join('；')}` : ''].filter(Boolean).join('\n');
  });
  const visibleTopics = !isFullDetail && !options?.includeClassics && !data.input.topics?.length
    ? filterLifetimeTopicsForQuestion(data.topicCandidates, question)
    : data.topicCandidates;
  const topicText = visibleTopics.map((topic) => [
    isFullDetail || options?.includeClassics
      ? `${topic.topicName}：主宫 ${topic.primaryPalaces.join('、') || '无'}；辅宫 ${topic.secondaryPalaces.join('、') || '无'}。${topic.basis}`
      : `${topic.topicName}：主${topic.primaryPalaces.join('、') || '无'}/辅${topic.secondaryPalaces.join('、') || '无'}`,
    ...(isFullDetail ? topic.patternSummary : []),
    ...(topic.alternatives?.map((item) => `${item.rule === 'male' ? '男取法' : '女取法'}：主${item.primaryPalaces.join('、') || '无'}/辅${item.secondaryPalaces.join('、') || '无'}`) ?? []),
  ].join('\n'));
  const concisePatterns = isFullDetail
    ? [...new Set(evidence.patternFacts.filter((fact) => fact.kind !== '复合格局').map((fact) => fact.promptText))]
    : data.baseChart.patternTags?.length
      ? [`全局格局标签：${data.baseChart.patternTags.join('、')}`]
      : [];
  // 本命典籍以年、日干及所选阶段入焦点；盘面兼列时干。
  const natalCycles = [data.baseChart.ganzhi.day, data.baseChart.ganzhi.year];
  const stageGongs = selectedStage?.dominantPalaces.map(item => item.palace);
  const focalGongs = new Set(qimenFocusPalaces(data.baseChart, [...natalCycles, data.baseChart.ganzhi.hour], stageGongs)
    .map(p => p.gong));
  const patternRelationsText = formatQimenPatternRelations(data.baseChart, { compact: !isFullDetail && !options?.includeClassics });
  const refinedRelations = [
    ...refineQimenCandidateRelations(data.baseChart.jiuGongGe, data.baseChart.ganzhi, evidence.relations),
    ...buildLifetimeFocusCrossRelations(data.baseChart, visibleTopics, evidence.relations),
  ];
  const filteredCounters = evidence.counterEvidenceFacts
    .filter((fact) => isFullDetail || !focalGongs.size || focalGongs.has(fact.gong))
    .map((fact) =>
      fact.promptText
        .replace(/。、/g, '。')
        .replace(/同宫，宜防阻力、口舌或反复。/gu, '、')
        .replace(/：、/g, '：')
        .replace(/、$/u, ''),
    )
    .filter((text) => isFullDetail || !/同宫，宜防阻力、口舌或反复。$/u.test(text));
  const personalMarkerText = isFullDetail
    ? data.personalMarkers.map((marker) => `${marker.palaceName}：${marker.traditionalSignificance}`).join('\n')
    : (() => {
        const byPalace = new Map<string, string[]>();
        for (const marker of data.personalMarkers) {
          const short = (marker.traditionalSignificance.split('：')[0] ?? marker.traditionalSignificance).replace(/落宫/gu, '');
          const list = byPalace.get(marker.palaceName);
          if (list) list.push(short);
          else byPalace.set(marker.palaceName, [short]);
        }
        return [...byPalace.entries()].map(([palaceName, roles]) => `${palaceName}：${roles.join('、')}`).join('\n');
      })();
  const schools = readingEvidence('qimen-lifetime', options, {
    gongwei: () => visibleTopics.map(topic => `${topic.topicName}主宫${topic.primaryPalaces.join('、') || '未定位'}`).join('；')
      || `按已列个人标记取宫：${personalMarkerText}`,
    geju: () => [concisePatterns.join('；') || '未列全局格局', filteredCounters.length ? `反证：${filteredCounters.join('；')}` : '未列额外反证'].join('。'),
    zhuke: () => [refinedRelations.join('；') || '未列候选宫制化关系，不作主客推断',
      selectedStage ? `所选${selectedStage.title}主宫：${selectedStage.dominantPalaces.map(p => p.name).join('、') || '未定位'}`
        : stages.length ? `仅按已列${stages.length}个阶段分述` : '仅限本命，不取当前阶段'].join('。'),
  });
  const classics = options?.includeClassics ? [
    formatQimenReference(data.baseChart, true),
    ...(options.schools ?? []).map(id => `断法资料（${reference.schools[id].label}）：${reference.schools[id].basis}`),
  ].join('\n') : '';
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectQimenClassics(collectQimenFocalClassicInputs(
          data.baseChart, options.schools, qimenFocusPalaces(data.baseChart, natalCycles, stageGongs),
        )),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const localClock = new Date(data.baseChart.timestamp + data.basis.timezone * 3_600_000).toISOString().slice(0, 19);
  const civilOffset = data.basis.civilTimezone ?? data.basis.timezone;
  const zoneLabel = data.basis.timeZoneId
    ? `${data.basis.timeZoneId} UTC${formatFixedTimezoneOffset(civilOffset)}`
    : `UTC${civilOffset >= 0 ? '+' : ''}${civilOffset}`;
  const dstNote = data.basis.standardDateTime
    ? `｜中国夏令时回拨后：${data.basis.standardDateTime.replace('T', ' ')}（UTC+8）` : '';
  const birthForDst = data.birthRange ? resolveLifetimeBirth(data.input).birth : data.input.birth;
  const chinaDstWarning = !data.basis.applyChinaDst && !data.basis.timeZoneId && isChinaDstApplicable(birthForDst)
    ? chinaDstAdvisory(birthForDst, '出生时刻落于 1986–1991 中国历史夏令时区间，未启用校正；若为当时夏令时钟表须减 1 小时核对。')
    : undefined;
  const chinaDstNotice = chinaDstWarning
    ? `\n${chinaDstWarning.startsWith('⚠️') ? chinaDstWarning : `⚠️ ${chinaDstWarning}`}`
    : '';
  const digest = digestQimenLifetime(data as unknown as DigestRecord);
  const setupLine = qimenFactsSection(data.baseChart, evidence, 'setup').replace(/^【起局与规则】\n/, '');
  const { block: compactFortuneBlock, refDateStr } = buildCompactQimenFortuneBlock(data, stages, question, now, timingMode);
  const stageRelationsNote = buildCompactStageRelationsNote(data, stages, visibleTopics, question);
  const sections = [
    data.birthRange ? `【出生时间范围】\n完整范围：${formatBasisTime(data.birthRange.startTimestamp)} 至 ${formatBasisTime(data.birthRange.endTimestamp)}（起点含、终点不含）。本次仅计算第 ${data.birthRange.index + 1} 个候选秒，共 ${data.birthRange.totalSamples} 个；候选实际时刻：${formatBasisTime(data.birthRange.timestamp)}。${data.birthRange.nextIndex === null ? '已到最后一个候选秒。' : `下一候选索引：${data.birthRange.nextIndex}。`} 每个候选秒可能产生不同盘面和交运时刻，不把本次结果当作整个出生区间的确定结论。` : '',
    `${isFullDetail ? '【奇门终身局基础盘】' : '【命主资料】'}\n${data.input.name ? `称谓：${promptInlineValue(data.input.name)}；` : ''}${formatGenderLabel(data.input.gender) ? `性别：${formatGenderLabel(data.input.gender)}；` : ''}当地公历：${data.basis.localDateTime.replace('T', ' ')}（${zoneLabel}）${dstNote}${data.basis.timeStandard === 'true-solar' ? `｜真太阳时：${localClock.replace('T', ' ')}（经度 ${data.basis.longitude}°）` : ''}｜推算基准：${refDateStr}。${chinaDstNotice}${!isFullDetail && setupLine ? `\n${setupLine}` : ''}`,
    digest.length ? `【局势要点】\n${digest.join('\n')}` : '',
    data.baseChart.seasonality?.lunarDateWarning ? `【历法差异】\n${data.baseChart.seasonality.lunarDateWarning}` : '',
    isFullDetail ? qimenFactsSection(data.baseChart, evidence, 'setup') : '',
    qimenFactsSection(data.baseChart, evidence, 'board', undefined, isFullDetail ? undefined : { focalGongs, compact: !options?.includeClassics }),
    concisePatterns.length ? `【盘面格局】\n${concisePatterns.join('\n')}` : '',
    `【格局叠加与吉凶制衡关系】\n${patternRelationsText}${refinedRelations.length ? `\n候选宫生克：${refinedRelations.join('；')}` : ''}`,
    filteredCounters.length ? `【反证】\n${filteredCounters.join('；')}` : '',
    `【个人标记】\n${personalMarkerText}`,
    topicText.length ? `【人生主题候选宫】\n${topicText.join('\n')}` : '',
    stages.length
      ? [
        `【阶段运限】\n模型：${STAGE_MODEL_NAMES[policy.model] ?? policy.model}；${stageAgeRule}`,
        data.basis.decadalLuck && (isFullDetail
          ? `${data.basis.decadalLuck.rule}\n${data.basis.decadalLuck.mapping}` : '八字交节起运'),
        stageText.join(isFullDetail ? '\n\n' : '\n'),
        isFullDetail && stageLimitations.join('\n'),
        stageRelationsNote,
      ].filter(Boolean).join('\n')
      : '',
    compactFortuneBlock,
    data.input.periodRange && scope !== 'natal' ? `【动态时间事实】\n扫描当地公历日 ${data.input.periodRange.startDate} 至 ${data.input.periodRange.endDate}（含两端）；流年按立春准确分界，月建按交节瞬时定位，日支仅为日期级关系。${selectedStage ? '仅列与所选阶段相交的事实。' : ''}\n${dynamicText.length ? dynamicText.join('\n\n') : '所选范围内没有匹配的动态事实。'}` : '',
    schools, classics, classicExcerpts,
    `【问题】\n${question}`,
  ].filter(Boolean);
  const text = sections.join('\n\n');
  return { text };
}

const STAGE_MODEL_NAMES: Record<string, string> = {
  decadalGanzhi: '十年大运干支',
  pillarFourLimits: '四柱四限',
  palaceWalk: '九宫游年',
  fushiAlternating: '符使交替',
};

type QimenLifetimePromptMetaData = Pick<QimenLifetimeData, 'birthRange' | 'stages' | 'dynamicFacts'> & {
  input?: Pick<LifetimeInput, 'birthRange' | 'periodRange'>;
  candidates?: unknown;
};

export function buildQimenLifetimePromptMeta(
  data: QimenLifetimePromptMetaData,
  input?: Pick<LifetimeInput, 'birthRange' | 'periodRange'>,
  promptOptions?: { scope?: string },
  timingMode: FortuneTimingMode = 'auto',
): PromptMeta {
  const uncertainTime = Boolean(
    data.birthRange
    || input?.birthRange
    || data.input?.birthRange
    || ('candidates' in data && Array.isArray(data.candidates)),
  );
  const hasTiming = promptOptions?.scope !== 'natal'
    && timingMode !== 'natal'
    && Boolean(
      (Array.isArray(data.stages) && data.stages.length > 0)
      || data.dynamicFacts
      || input?.periodRange
      || data.input?.periodRange,
    );
  return {
    uncertainTime,
    hasTiming,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export function qimenLifetimeSource(input: Input): LifetimeInput {
  const { birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange } = input;
  return { birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange,
    ...(input.centerPalace ? { centerPalace: input.centerPalace } : {}),
    ...(input.feipanMode ? { feipanMode: input.feipanMode } : {}) };
}

export async function qimenLifetime(input: Input, now: string, options?: FortuneTimingOptions) {
  const { periodRange } = input;
  const data = await calculateLifetime(qimenLifetimeSource(input));
  const birthTimeLabel = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(data.basis.localDateTime)
    ? data.basis.localDateTime.replace('T', ' ').slice(0, 19)
    : data.basis.localDateTime;
  const modelLabel = STAGE_MODEL_NAMES[data.basis.stagePolicy.model] ?? data.basis.stagePolicy.model;
  const layoutLabel = describeQimenLayout(data.baseChart);
  const summary = {
    title: '奇门终身局',
    tags: [`${data.baseChart.isYangDun ? '阳遁' : '阴遁'}${data.baseChart.juShu}局`, `${data.stages.length} 个阶段`],
    lines: [
      `出生时刻：${birthTimeLabel}`,
      ...(data.birthRange ? [`出生范围候选：第 ${data.birthRange.index + 1}/${data.birthRange.totalSamples} 个整秒`] : []),
      `排局口径：${layoutLabel}·${describeDayHourJu(data.baseChart)}`,
      `阶段模型：${modelLabel}`,
      periodRange ? `动态范围：${periodRange.startDate} 至 ${periodRange.endDate}` : '可选指定动态扫描日期范围。',
      ...(data.baseChart.seasonality?.lunarDateWarning ? [data.baseChart.seasonality.lunarDateWarning] : []),
    ],
  };
  return {
    data,
    summary,
    prompt: renderQimenLifetime(data, input.question, input.prompt, now, options?.timingMode),
    promptMeta: { ...buildQimenLifetimePromptMeta(data, input, input.prompt, options?.timingMode), ...natalPromptFacts(now, data.basis, data.basis.birthTimestamp) },
  };
}

export async function promptForQimenLifetime(data: unknown, savedInput: LifetimeInput, question: string, options: Options, now: string, timingMode?: FortuneTimingMode) {
  const birth = resolveLifetimeBirth(savedInput).resolved;
  const saved = data as Partial<Data> | null;
  if (saved?.basis?.birthTimestamp !== birth.utcTimestamp) throw snapshotTampered('奇门终身局结果与出生资料和计算规则不一致。');
  const expected = await calculateLifetime(savedInput);
  assertSavedSnapshotMatch(data, expected, '奇门终身局结果与出生资料和计算规则不一致。');
  return {
    ...renderQimenLifetime(expected, question, options, now, timingMode),
    promptMeta: { ...buildQimenLifetimePromptMeta(expected, savedInput, options, timingMode), ...natalPromptFacts(now, expected.basis, expected.basis.birthTimestamp) },
  };
}
