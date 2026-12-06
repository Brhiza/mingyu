import { formatQimenReference } from './qimen/prompt-reference';
import { qimenFactsSection } from './qimen/prompt-facts';
import { type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { isQimenLifetimeStageActive, locateQimenLifetimeStage } from './qimen/lifetime/stages';
import { evaluateQimenStagePalaceFacts } from './qimen/lifetime/palace-facts';
import type { z } from 'zod';
import type { qimenLifetimeInput } from '../schemas/index';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { calculateLifetime, resolveLifetimeBirth, type LifetimeInput } from './qimen/lifetime/chart';
import { lifetimeCivilMonthRange, resolveLifetimeFlowYear, splitLifetimeFlowYears } from './qimen/lifetime/dynamic';
import { formatQimenPatternRelations } from './qimen/patterns';
import {
  formatClassicExcerpts,
  selectQimenClassics,
} from './classics/index';
import reference from './qimen-reference.json';
import { buildMethodSituationDigest } from './situation-digest';
import { inferFortuneScope } from '../router-model/fortune-scope';
import { getYearSixtyCycle, isKe } from './ganzhi-foundation';
import { getHistoricalTimezoneOffsetAt, parseIsoTimestamp } from './shared/civil-time';
import { generateQimen } from './qimen/chart';
import { buildDecadalLifetimeStages } from './qimen/lifetime/decadal';
import { getDunJiaStem } from './qimen/layout';
import { branchPalaces, QIMEN_PUNISHMENTS, doorElements, getTianPanStems, hasTianPanStar, hasTianPanStem, stemTombs } from './qimen/palace';

type Input = z.infer<typeof qimenLifetimeInput>;
export type QimenLifetimeData = Awaited<ReturnType<typeof calculateLifetime>>;
type Data = QimenLifetimeData;
export { locateQimenLifetimeStage } from './qimen/lifetime/stages';
type Options = Input['prompt'];


export function describeQimenLifetimeTiming(data: Data, timestamp: number): string | null {
  if (!Number.isFinite(timestamp) || timestamp < data.basis.birthTimestamp) return null;
  const year = new Date(timestamp + 8 * 3_600_000).getUTCFullYear();
  const { ganzhi: ganZhi } = resolveLifetimeFlowYear(timestamp, year);
  const stem = getDunJiaStem(ganZhi);
  const stage = locateQimenLifetimeStage(data, timestamp);
  const natal = data.baseChart.jiuGongGe;
  const annual = natal.find((p) => p.gong === branchPalaces[ganZhi[1]]);
  const stemPalace = natal.find((p) => p.gong !== 5 && hasTianPanStem(p, stem)) ?? natal.find((p) => hasTianPanStem(p, stem));
  return [
    stage ? stage.title + '，主导宫' + (stage.dominantPalaces.map((p) => p.name).join('、') || '待起运') : '',
    annual ? ganZhi + '流年太岁落' + annual.name + '（' + [annual.renPan.door, annual.tianPan.star, annual.shenPan.god].filter(Boolean).join('·') + '）' : '',
    stemPalace ? '岁干' + stem + '落' + stemPalace.name : '',
  ].filter(Boolean).join('；') || null;
}

function buildCompactQimenFortuneBlock(
  data: Data,
  stages: Data['stages'],
  question: string,
  now: string,
  timingMode?: FortuneTimingMode,
): string {
  if (!stages.length || !data.baseChart.jiuGongGe.length) return '';

  const parsedNow = parseIsoTimestamp(now);
  const refTs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const offset = data.basis.timeZoneId
    ? getHistoricalTimezoneOffsetAt(new Date(refTs), data.basis.timeZoneId)
    : data.basis.timezone;
  const refDate = new Date(refTs + Math.round(offset * 3_600_000));
  const refYear = refDate.getUTCFullYear();
  const refDateStr = refDate.toISOString().slice(0, 10);
  const birthYear = Number(data.basis.localDateTime.slice(0, 4));
  const currentStageIndex = stages.find((stage) => isQimenLifetimeStageActive(stage, refTs, refDateStr))?.stageIndex;

  const maxStages = 8;
  const visibleStages = stages.length <= maxStages
    ? stages
    : (() => {
        const curPos = stages.findIndex((s) => s.stageIndex === currentStageIndex);
        if (curPos < 0 || curPos < maxStages) return stages.slice(0, maxStages);
        const start = Math.min(stages.length - maxStages, Math.max(0, curPos - maxStages + 2));
        return stages.slice(start, start + maxStages);
      })();

  const stageLine = visibleStages
    .map((stage) => {
      const label = stage.title.replace(/大运$/, '');
      const isCurrent = stage.stageIndex === currentStageIndex;
      return `${label}(${stage.ageStart}-${stage.ageEnd}${isCurrent ? '·当前' : ''})`;
    })
    .join('｜');

  const fortuneScope = inferFortuneScope(question, refYear, {
    year: refYear, month: refDate.getUTCMonth() + 1, day: refDate.getUTCDate(),
  }, Number.isFinite(birthYear) ? birthYear : undefined, timingMode);
  if (fortuneScope.granularity === 'natal') return '';
  const voidSet = new Set((data.baseChart.voidPalaces ?? []).map((v) => v.palace));
  const palaces = data.baseChart.jiuGongGe;

  // Start the annual window at the requested day for relative day questions.
  const firstRequestedDay = fortuneScope.anchorDate ?? fortuneScope.dates[0];
  const years = firstRequestedDay && firstRequestedDay.year !== refYear
    && fortuneScope.focus === 'day-term'
    ? [...new Set(fortuneScope.years.map((year) => Math.min(2100, Math.max(1900, firstRequestedDay.year + year - refYear))))]
    : fortuneScope.years;
  const context = { timezone: data.basis.timezone, timeZoneId: data.basis.timeZoneId };
  const selectedDates = fortuneScope.anchorDate ? [fortuneScope.anchorDate] : fortuneScope.dates;
  const dateRanges = selectedDates.filter(({ year }) => year >= 1900 && year <= 2200).map(({ year, month, day }) => {
    const date = `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    return { startDate: date, endDate: date };
  });
  if (!selectedDates.length) {
    dateRanges.push(...fortuneScope.months.filter(({ year }) => year >= 1900 && year <= 2200)
      .map(({ year, month }) => lifetimeCivilMonthRange(year, month)));
  }
  if (!data.input.periodRange && !dateRanges.length && years.includes(refYear) &&
      !fortuneScope.explicitYears.includes(refYear) && resolveLifetimeFlowYear(refTs, refYear).flowYear < refYear) {
    dateRanges.push({ startDate: `${refYear}-01-01`, endDate: `${refYear}-12-31` });
  }
  const intervals: ReturnType<typeof splitLifetimeFlowYears> = [];
  const ranges = data.input.periodRange ? [data.input.periodRange] : dateRanges;
  for (const range of ranges) {
    for (const interval of splitLifetimeFlowYears(range, context)) {
      const previous = intervals.at(-1);
      if (previous?.endTimestamp === interval.startTimestamp && previous.year === interval.year && previous.flowYear === interval.flowYear) {
        previous.endTimestamp = interval.endTimestamp;
      } else {
        intervals.push(interval);
      }
    }
  }
  const timedYears = new Set(intervals.map((interval) => interval.year));
  const annualRows = intervals.map(({ year, phase, ganzhi, startTimestamp, endTimestamp }) => ({
    label: `${year}年${phase}（${ganzhi}）`,
    ganzhi,
    interval: `［${new Date(startTimestamp).toISOString()} 至 ${new Date(endTimestamp).toISOString()}，起点含、终点不含］`,
  }));
  if (!data.input.periodRange) {
    for (const year of years) {
      if (timedYears.has(year)) continue;
      const { flowYear, ganzhi } = year === refYear && !fortuneScope.explicitYears.includes(year)
        ? resolveLifetimeFlowYear(refTs, refYear)
        : { flowYear: year, ganzhi: getYearSixtyCycle(year) };
      annualRows.push({ label: `${flowYear}${ganzhi}`, ganzhi, interval: '' });
    }
  }
  const yearLine = annualRows
    .map(({ label, ganzhi: ganZhi, interval }) => {
      const rawStem = ganZhi[0];
      const lookupStem = rawStem === '甲' ? getDunJiaStem(ganZhi) : rawStem;
      const stemLabel = rawStem === '甲' ? `天盘甲遁${lookupStem}` : `天盘${lookupStem}`;
      const palace =
        palaces.find((p) => p.gong !== 5 && hasTianPanStem(p, lookupStem)) ??
        palaces.find((p) => hasTianPanStem(p, lookupStem));
      if (!palace) return `${label}(${stemLabel}未落宫)${interval}`;

      const door = palace.renPan.door || '';
      const star =
        palace.tianPan.companionStem === lookupStem && palace.tianPan.companionStar
          ? palace.tianPan.companionStar
          : palace.tianPan.star || '';
      const flags: string[] = [];
      if (voidSet.has(palace.gong)) flags.push('空亡');
      if (door && doorElements[door] && isKe(doorElements[door], palace.element)) flags.push('门迫');
      if (QIMEN_PUNISHMENTS[lookupStem] === palace.gong) flags.push('击刑');
      if (stemTombs[lookupStem]?.palace === palace.gong) flags.push('入墓');
      const detail = [`${door}${star}`, ...(flags.length ? [flags.join('/')] : [])].filter(Boolean).join('·');
      return `${label}(${stemLabel}落${palace.name}${detail ? `·${detail}` : ''})${interval}`;
    })
    .join('｜');

  return `【阶段运限与流年落宫（压平精要）】\n阶段：${stageLine}\n流年：${yearLine}`;
}

export function renderQimenLifetime(data: Data, question: string, options: Options, now: string, timingMode?: FortuneTimingMode) {
  const evidence = data.baseChart.evidenceAnalysis;
  if (!evidence) throw new Error('终身局缺少本命盘证据。');
  const scope = options?.scope ?? 'full';
  const selectedStage = scope === 'stage' ? data.stages[options!.stageIndex!] : undefined;
  if (scope === 'stage' && !selectedStage) throw inputError('所选阶段索引超出已有阶段范围。', 'prompt.stageIndex');
  const stages = scope === 'natal' ? [] : selectedStage ? [selectedStage] : data.stages;
  const dynamic = scope === 'natal' ? [] : (data.dynamicFacts ?? []).filter((fact) => !selectedStage || fact.stageIndices.includes(selectedStage.stageIndex));
  const dynamicText = dynamic.map((fact) => {
    const dates = selectedStage ? fact.dates?.filter((date) => date.stageIndices.includes(selectedStage.stageIndex)) : fact.dates;
    const when = fact.interval ? `${new Date(fact.interval.startTimestamp).toISOString()} 至 ${new Date(fact.interval.endTimestamp).toISOString()}（起点含、终点不含）` : fact.dateTime ? `当地交节：${fact.dateTime}；实际瞬时 ${new Date(fact.timestamp!).toISOString()}` : '';
    const dateDetails = dates?.length ? options?.detailMode === 'full'
      ? `命中日期（当地公历日）：${dates.map((date) => `${date.date} ${date.ganzhi}［阶段${date.stageIndices.join('、') || '无'}］`).join('；')}`
      : `命中 ${dates.length} 个当地公历日，首日 ${dates[0].date}，末日 ${dates[dates.length - 1].date}；完整日期见结构化结果，可使用 full 输出。`
      : '';
    return [`${fact.label}｜涉及阶段 ${fact.stageIndices.join('、') || '未落入已列阶段'}${when ? `｜${when}` : ''}`, ...fact.details,
      fact.supports.length ? `支持：${fact.supports.join('；')}` : '', fact.constraints.length ? `制约：${fact.constraints.join('；')}` : '', dateDetails].filter(Boolean).join('\n');
  });
  const isFullDetail = options?.detailMode === 'full';
  const stageLimitations = [...new Set(stages.flatMap((stage) => stage.limitations))];
  const stageText = stages.map((stage) => {
    const precise = 'startDateTime' in stage && typeof stage.startDateTime === 'string' && 'endDateTimeExclusive' in stage && typeof stage.endDateTimeExclusive === 'string'
      ? isFullDetail
        ? `精确区间：${stage.startDateTime} 至 ${stage.endDateTimeExclusive}（起点含、终点不含）`
        : `${stage.startDateTime.slice(0, 4)}–${stage.endDateTimeExclusive.slice(0, 4)}年`
      : `日期：${stage.calendarStart} 至 ${stage.calendarEnd}（含两端）`;
    const isDecadal = data.basis.stagePolicy.model === 'decadalGanzhi';
    const compactFacts = isFullDetail
      ? undefined
      : evaluateQimenStagePalaceFacts(
          data.baseChart,
          stage.dominantPalaces.map((p) => p.palace),
          'ganzhi' in stage && typeof stage.ganzhi === 'string' ? stage.ganzhi : undefined,
          { compact: true },
        );
    const supports = isFullDetail ? stage.supportFacts : compactFacts!.supportFacts;
    const constraints = isFullDetail ? stage.constraintFacts : compactFacts!.constraintFacts;
    if (!isFullDetail) {
      const assoc = stage.associatedMarkers.join('、') || `主导宫：${stage.dominantPalaces.map((p) => p.name).join('、') || '无'}`;
      return [
        `${stage.stageIndex}｜${stage.title}（${stage.ageStart}–${stage.ageEnd}岁，${precise}）：${assoc}`,
        !isDecadal && stage.stageTheme ? stage.stageTheme : '',
        supports.length ? `支持：${supports.join('、')}` : '',
        constraints.length ? `制约：${constraints.join('、')}` : '',
      ].filter(Boolean).join('；');
    }
    return [`${stage.stageIndex}｜${stage.title}｜${stage.ageStart}–${stage.ageEnd}岁｜${precise}`,
      `主导宫：${stage.dominantPalaces.map((p) => p.name).join('、') || '无'}；关联：${stage.associatedMarkers.join('、') || '无'}`,
      stage.stageTheme,
      supports.length ? `支持：${supports.join('；')}` : '',
      constraints.length ? `制约：${constraints.join('；')}` : ''].filter(Boolean).join('\n');
  });
  const topicText = data.topicCandidates.map((topic) => [
    `${topic.topicName}：主宫 ${topic.primaryPalaces.join('、') || '无'}；辅宫 ${topic.secondaryPalaces.join('、') || '无'}。${topic.basis}`,
    ...(isFullDetail ? topic.patternSummary : []),
    ...(topic.alternatives?.map((item) => `${item.rule === 'male' ? '男取法' : '女取法'}：主宫 ${item.primaryPalaces.join('、') || '无'}；辅宫 ${item.secondaryPalaces.join('、') || '无'}`) ?? []),
  ].join('\n'));
  const concisePatterns = isFullDetail
    ? [...new Set(evidence.patternFacts.filter((fact) => fact.kind !== '复合格局').map((fact) => fact.promptText))]
    : data.baseChart.patternTags?.length
      ? [`全局格局标签：${data.baseChart.patternTags.join('、')}`]
      : [];
  const patternRelationsText = formatQimenPatternRelations(data.baseChart);
  const filteredCounters = evidence.counterEvidenceFacts
    .map((fact) => fact.promptText)
    .filter((text) => isFullDetail || !/同宫，宜防阻力、口舌或反复。$/u.test(text));
  const schools = [...new Set(options?.schools ?? [])].map((id) => `${reference.schools[id].label}：${reference.schools[id].task}\n依据：${reference.schools[id].basis}`);
  const classics = options?.includeClassics ? formatQimenReference(data.baseChart, true) : '';
  const classicExcerpts = options?.includeClassics
    ? (() => {
        const focalGongs = new Set<number>();
        const chart = data.baseChart;
        const dayEffective = chart.ganzhi.day ? getDunJiaStem(chart.ganzhi.day) : '';
        const yearEffective = chart.ganzhi.year ? getDunJiaStem(chart.ganzhi.year) : '';
        for (const p of chart.jiuGongGe) {
          if (p.gong === 5) continue;
          if (
            hasTianPanStar(p, chart.zhiFu)
            || p.renPan.door === chart.zhiShi
            || (dayEffective && hasTianPanStem(p, dayEffective))
            || (yearEffective && hasTianPanStem(p, yearEffective))
          ) {
            focalGongs.add(p.gong);
          }
        }
        if (selectedStage) {
          for (const dom of selectedStage.dominantPalaces) {
            if (dom.palace !== 5) focalGongs.add(dom.palace);
          }
        }
        const focalPalaces = chart.jiuGongGe.filter((p) => p.gong !== 5 && focalGongs.has(p.gong));
        const hasMenPo = chart.jiuGongGe.some((palace) => {
          const door = doorElements[palace.renPan.door];
          return palace.gong !== 5 && Boolean(door) && isKe(door, palace.element);
        });
        const hasRuMu = chart.jiuGongGe.some(
          (p) => p.gong !== 5 && getTianPanStems(p).some((stem) => stemTombs[stem]?.palace === p.gong),
        );
        const hasJiXing = chart.jiuGongGe.some(
          (p) => p.gong !== 5 && getTianPanStems(p).some((stem) => QIMEN_PUNISHMENTS[stem] === p.gong),
        );
        return formatClassicExcerpts(
          selectQimenClassics({
            zhiFu: chart.zhiFu,
            zhiShi: chart.zhiShi,
            deities: [...new Set(focalPalaces.map((gong) => gong.shenPan.god).filter(Boolean))],
            stemPairs: [...new Set(
              focalPalaces.flatMap((gong) => {
                const di = gong.diPan.stem;
                if (!di) return [];
                return getTianPanStems(gong).map((tian) => `${tian}+${di}`);
              }),
            )],
            hitPatterns: [
              ...(chart.patternTags ?? []),
              ...(chart.classicPatterns ?? []).map((p) => p.name),
            ],
            hasMenPo,
            hasRuMu,
            hasJiXing,
            schools: options?.schools,
          }),
          '典籍片段',
          { showEmptyNote: true },
        );
      })()
    : '';
  const localClock = new Date(data.baseChart.timestamp + data.basis.timezone * 3_600_000).toISOString().slice(0, 19);
  const digest = buildMethodSituationDigest('qimen-lifetime', data, question);
  const sections = [
    data.birthRange ? `【出生时间范围】\n完整范围：${new Date(data.birthRange.startTimestamp).toISOString()} 至 ${new Date(data.birthRange.endTimestamp).toISOString()}（起点含、终点不含）。本次仅计算第 ${data.birthRange.index + 1} 个候选秒，共 ${data.birthRange.totalSamples} 个；候选实际时刻：${new Date(data.birthRange.timestamp).toISOString()}。${data.birthRange.nextIndex === null ? '已到最后一个候选秒。' : `下一候选索引：${data.birthRange.nextIndex}。`} 每个候选秒可能产生不同盘面和交运时刻，不把本次结果当作整个出生区间的确定结论。` : '',
    `【奇门终身局基础盘】\n${data.input.name ? `称谓：${data.input.name}；` : ''}${data.input.gender === 'male' ? '性别：男；' : data.input.gender === 'female' ? '性别：女；' : ''}出生当地公历钟表：${data.basis.localDateTime}；时区：${data.basis.timeZoneId ?? `UTC${data.basis.timezone >= 0 ? '+' : ''}${data.basis.timezone}`}；真实出生瞬时：${new Date(data.basis.birthTimestamp).toISOString()}。${data.basis.timeStandard === 'true-solar' ? `真太阳时钟表：${localClock}；经度：${data.basis.longitude}°；相对当地民用时间修正：${data.basis.totalCorrectionMinutes?.toFixed(3)} 分钟。` : '日时按当地民用时间。'} 年月与交节按真实瞬时；提示词时间：${now}。`,
    digest.length ? `【局势要点】\n${digest.join('\n')}` : '',
    data.baseChart.seasonality?.lunarDateWarning ? `【历法差异】\n${data.baseChart.seasonality.lunarDateWarning}` : '',
    qimenFactsSection(data.baseChart, evidence, 'setup'),
    qimenFactsSection(data.baseChart, evidence, 'board'),
    concisePatterns.length ? `【盘面格局】\n${concisePatterns.join('\n')}` : '',
    `【格局叠加与吉凶制衡关系】\n${patternRelationsText}`,
    evidence.relations.length ? `【候选宫间关系】\n${evidence.relations.map((fact) => fact.promptText).join('；')}` : '',
    filteredCounters.length ? `【反证】\n${filteredCounters.join('；')}` : '',
    `【个人标记】\n${data.personalMarkers.map((marker) => `${marker.palaceName}：${marker.traditionalSignificance}`).join('\n')}`,
    topicText.length ? `【人生主题候选宫】\n${topicText.join('\n')}` : '',
    stages.length
      ? `【阶段运限】\n模型：${STAGE_MODEL_NAMES[data.basis.stagePolicy.model] ?? data.basis.stagePolicy.model}${isFullDetail ? `；${data.basis.decadalLuck ? `${data.basis.decadalLuck.rule}\n${data.basis.decadalLuck.mapping}` : '阶段为所选模型的时间划分。'}\n${stageText.join('\n\n')}${stageLimitations.length ? `\n${stageLimitations.join('\n')}` : ''}` : `${data.basis.decadalLuck ? '（八字交节起运）' : ''}\n${stageText.join('\n')}`}`
      : '',
    buildCompactQimenFortuneBlock(data, stages, question, now, timingMode),
    data.input.periodRange && scope !== 'natal' ? `【动态时间事实】\n扫描当地公历日 ${data.input.periodRange.startDate} 至 ${data.input.periodRange.endDate}（含两端）；流年按立春准确分界，月建按交节瞬时定位，日支仅为日期级关系。${selectedStage ? '仅列与所选阶段相交的事实。' : ''}\n${dynamicText.length ? dynamicText.join('\n\n') : '所选范围内没有匹配的动态事实。'}` : '',
    schools.length ? `【解读口径】\n${schools.join('\n')}` : '', classics, classicExcerpts,
    `【任务】\n围绕问题，先说明本命盘、标记和候选宫的实际依据；${stages.length ? '结合给出的阶段区间分别分析支持、制约与触发兑现条件，' : ''}区分盘面事实、传统取象和条件性推论。阶段分界不保证具体事件；${dynamicText.length ? '动态事实仅限所列立春分界、相冲月建和本命空马日支，不得虚构其他流月流日盘。' : '尚未提供适用的动态流年、流月或流日扫描，不得虚构其结果。'}`,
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

export async function qimenLifetime(input: Input, now: string, options?: FortuneTimingOptions) {
  const { birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange } = input;
  const data = await calculateLifetime({ birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange });
  const birthTimeLabel = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(data.basis.localDateTime)
    ? data.basis.localDateTime.replace('T', ' ').slice(0, 16)
    : data.basis.localDateTime;
  const modelLabel = STAGE_MODEL_NAMES[data.basis.stagePolicy.model] ?? data.basis.stagePolicy.model;
  const summary = { title: '奇门终身局', tags: [`${data.baseChart.isYangDun ? '阳遁' : '阴遁'}${data.baseChart.juShu}局`, `${data.stages.length} 个阶段`], lines: [`出生时刻：${birthTimeLabel}`, ...(data.birthRange ? [`出生范围候选：第 ${data.birthRange.index + 1}/${data.birthRange.totalSamples} 个整秒`] : []), `阶段模型：${modelLabel}`, periodRange ? `动态范围：${periodRange.startDate} 至 ${periodRange.endDate}` : '可选指定动态扫描日期范围。', ...(data.baseChart.seasonality?.lunarDateWarning ? [data.baseChart.seasonality.lunarDateWarning] : [])] };
  return {
    data,
    summary,
    prompt: renderQimenLifetime(data, input.question, input.prompt, now, options?.timingMode),
    promptMeta: buildQimenLifetimePromptMeta(data, input, input.prompt, options?.timingMode),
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
    promptMeta: buildQimenLifetimePromptMeta(expected, savedInput, options, timingMode),
  };
}
