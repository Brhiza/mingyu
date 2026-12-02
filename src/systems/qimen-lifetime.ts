import { matchesChinaHistoricalDstOffset } from '../reprompt/compat-runner';
import { buildLifetimeStages, isQimenLifetimeStageActive, locateQimenLifetimeStage } from './qimen/lifetime/stages';
import { getSolarTermBoundary } from './calendar';
import { evaluateQimenStagePalaceFacts } from './qimen/lifetime/palace-facts';
import type { z } from 'zod';
import type { qimenLifetimeInput } from '../schema';
import { sameJsonValue } from '../json-value';
import { calculateLifetime, resolveLifetimeBirth, type LifetimeInput } from './qimen/lifetime/chart';
import { correctBirthClock, legacyUnwrappedBirthClock } from './birth-time';
import { scanLifetimeDynamic } from './qimen/lifetime/dynamic';
import { buildQimenStarDoorStateSummary } from './qimen/evidence';
import { formatQimenPatternRelations } from './qimen/patterns';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  selectQimenClassics,
  type ReferenceClassicEntry,
} from './classics';
import reference from './qimen-reference.json';
import { buildMethodSituationDigest } from './situation-digest';
import { inferFortuneScope } from '../router-model/fortune-scope';
import { getYearSixtyCycle, isKe } from './ganzhi-foundation';
import { getCivilDateTimeAtFixedOffset, getHistoricalTimezoneOffsetAt } from './huangji/civil-time';
import { generateQimen } from './qimen/chart';
import { withLegacyQimenIntercalation } from './qimen/jushu';
import { buildDecadalLifetimeStages } from './qimen/lifetime/decadal';
import { buildTopicCandidates, extractPersonalMarkers } from './qimen/lifetime/markers';
import { getDunJiaStem, isLegacyQimenChartWithoutHiddenStems, stripQimenHiddenStems } from './qimen/layout';
import { withLegacyQimenDayOfficer } from './qimen/seasonality';
import { branchPalaces, QIMEN_PUNISHMENTS, doorElements, getTianPanStems, hasTianPanStar, hasTianPanStem, stemTombs } from './qimen/palace';

type Input = z.infer<typeof qimenLifetimeInput>;
export type QimenLifetimeData = Awaited<ReturnType<typeof calculateLifetime>>;
type Data = QimenLifetimeData;
export { locateQimenLifetimeStage } from './qimen/lifetime/stages';
type Options = Input['prompt'];


export function describeQimenLifetimeTiming(data: Data, timestamp: number): string | null {
  if (!Number.isFinite(timestamp) || timestamp < data.basis.birthTimestamp) return null;
  const year = new Date(timestamp + 8 * 3_600_000).getUTCFullYear();
  const ganZhi = getYearSixtyCycle(timestamp < getSolarTermBoundary(year, 3).utcTimestamp ? year - 1 : year);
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
): string {
  if (!stages.length || !data.baseChart.jiuGongGe.length) return '';

  const parsedNow = Date.parse(now);
  const refTs = Number.isFinite(parsedNow) ? parsedNow : Date.now();
  const offset = data.basis.timeZoneId
    ? getHistoricalTimezoneOffsetAt(new Date(refTs), data.basis.timeZoneId)
    : data.basis.timezone;
  const refDate = new Date(refTs + offset * 3_600_000);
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
  }, Number.isFinite(birthYear) ? birthYear : undefined);
  if (fortuneScope.granularity === 'natal') return '';
  const voidSet = new Set((data.baseChart.voidPalaces ?? []).map((v) => v.palace));
  const palaces = data.baseChart.jiuGongGe;

  // Start the annual window at the requested day for relative day questions.
  const firstRequestedDay = fortuneScope.focus === 'day-term'
    ? fortuneScope.anchorDate ?? fortuneScope.dates[0]
    : undefined;
  const years = firstRequestedDay && firstRequestedDay.year !== refYear
    ? [...new Set(fortuneScope.years.map((year) => Math.min(2100, Math.max(1900, firstRequestedDay.year + year - refYear))))]
    : fortuneScope.years;
  const yearLine = years
    .map((year) => {
      const ganZhi = getYearSixtyCycle(year);
      const rawStem = ganZhi[0];
      const lookupStem = rawStem === '甲' ? getDunJiaStem(ganZhi) : rawStem;
      const stemLabel = rawStem === '甲' ? `天盘甲遁${lookupStem}` : `天盘${lookupStem}`;
      const palace =
        palaces.find((p) => p.gong !== 5 && hasTianPanStem(p, lookupStem)) ??
        palaces.find((p) => hasTianPanStem(p, lookupStem));
      if (!palace) return `${year}${ganZhi}(${stemLabel}未落宫)`;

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
      return `${year}${ganZhi}(${stemLabel}落${palace.name}${detail ? `·${detail}` : ''})`;
    })
    .join('｜');

  return `【阶段运限与流年落宫（压平精要）】\n阶段：${stageLine}\n流年：${yearLine}`;
}

function compactStageFact(text: string): string {
  return text
    .replace(/^((?:成吉格|逢凶格)「[^」]+」)：.+$/u, '$1')
    .replace(/，传统(?:门|神|取)象(?:对应|涉及).+$/u, '');
}

export function renderQimenLifetime(data: Data, question: string, options: Options, now: string) {
  const evidence = data.baseChart.evidenceAnalysis;
  if (!evidence) throw new Error('终身局缺少本命盘证据。');
  const scope = options?.scope ?? 'full';
  const selectedStage = scope === 'stage' ? data.stages[options!.stageIndex!] : undefined;
  if (scope === 'stage' && !selectedStage) throw new Error('所选阶段索引超出已有阶段范围。');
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
  const stageModelNames: Record<string, string> = {
    decadalGanzhi: '十年大运干支',
    pillarFourLimits: '四柱四限',
    palaceWalk: '九宫游年',
    fushiAlternating: '符使交替',
  };
  const stageLimitations = [...new Set(stages.flatMap((stage) => stage.limitations))];
  const stageText = stages.map((stage) => {
    const precise = 'startDateTime' in stage && typeof stage.startDateTime === 'string' && 'endDateTimeExclusive' in stage && typeof stage.endDateTimeExclusive === 'string'
      ? isFullDetail
        ? `精确区间：${stage.startDateTime} 至 ${stage.endDateTimeExclusive}（起点含、终点不含）`
        : `${stage.startDateTime.slice(0, 4)}–${stage.endDateTimeExclusive.slice(0, 4)}年`
      : `日期：${stage.calendarStart} 至 ${stage.calendarEnd}（含两端）`;
    const isDecadal = data.basis.stagePolicy.model === 'decadalGanzhi';
    const supports = isFullDetail
      ? stage.supportFacts
      : [...new Set(stage.supportFacts.map(compactStageFact))];
    const constraints = isFullDetail
      ? stage.constraintFacts
      : [...new Set(stage.constraintFacts.map(compactStageFact))];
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
  const starDoorStateLine = buildQimenStarDoorStateSummary(data.baseChart);
  const concisePatterns = isFullDetail
    ? [...new Set(evidence.patternFacts.filter((fact) => fact.kind !== '复合格局').map((fact) => fact.promptText))]
    : data.baseChart.patternTags?.length
      ? [`全局格局标签：${data.baseChart.patternTags.join('、')}`]
      : [];
  const patternRelationsText = formatQimenPatternRelations(data.baseChart);
  const filteredCounters = evidence.counterEvidenceFacts
    .map((fact) => fact.promptText)
    .filter((text) => isFullDetail || !/同宫，宜防阻力、口舌或反复。$/u.test(text));
  const setupRuleLine = evidence.ruleSourceFacts[0]?.promptText ?? '';
  const schools = [...new Set(options?.schools ?? [])].map((id) => `${reference.schools[id].label}：${reference.schools[id].task}\n依据：${reference.schools[id].basis}`);
  const baseChartHasMenPo = data.baseChart.jiuGongGe.some(
    (p) => p.gong !== 5 && p.renPan.door && doorElements[p.renPan.door] && isKe(doorElements[p.renPan.door], p.element),
  );
  const baseChartHasGongPo = data.baseChart.jiuGongGe.some(
    (p) => p.gong !== 5 && p.renPan.door && doorElements[p.renPan.door] && isKe(p.element, doorElements[p.renPan.door]),
  );
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'qimen-yin-yang-dun-and-palaces') {
            const matched = Boolean(
              data.baseChart.jiuGongGe.length === 9
                && data.baseChart.zhiFu
                && data.baseChart.zhiShi
                && Number.isFinite(data.baseChart.juShu),
            );
            return {
              matched,
              matchedCondition: `终身局基础盘${data.baseChart.isYangDun ? '阳遁' : '阴遁'}${data.baseChart.juShu}局九宫排布完整，值符${data.baseChart.zhiFu}、值使${data.baseChart.zhiShi}`,
            };
          }
          if (entry.id === 'qimen-door-palace-control') {
            const hits = [baseChartHasMenPo ? '门迫（门克宫）' : '', baseChartHasGongPo ? '宫迫（宫克门）' : ''].filter(Boolean);
            return {
              matched: hits.length > 0,
              matchedCondition: `终身局基础盘实测命中${hits.join('、')}`,
            };
          }
          return false;
        },
        '经典资料摘要',
      )
    : '';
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
        const hasMenPo = baseChartHasMenPo;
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
    `【起局与规则】\n${evidence.calculationEvidenceFacts.map((fact) => fact.promptText).join('；')}${setupRuleLine ? `\n${setupRuleLine}` : ''}`,
    `【九宫】\n${evidence.palaceFacts.map((fact) => fact.promptText).join('\n')}${starDoorStateLine ? `\n${starDoorStateLine}` : ''}`,
    concisePatterns.length ? `【盘面格局】\n${concisePatterns.join('\n')}` : '',
    `【格局叠加与吉凶制衡关系】\n${patternRelationsText}`,
    evidence.relations.length ? `【候选宫间关系】\n${evidence.relations.map((fact) => fact.promptText).join('；')}` : '',
    filteredCounters.length ? `【反证】\n${filteredCounters.join('；')}` : '',
    `【个人标记】\n${data.personalMarkers.map((marker) => `${marker.palaceName}：${marker.traditionalSignificance}`).join('\n')}`,
    topicText.length ? `【人生主题候选宫】\n${topicText.join('\n')}` : '',
    stages.length
      ? `【阶段运限】\n模型：${stageModelNames[data.basis.stagePolicy.model] ?? data.basis.stagePolicy.model}${isFullDetail ? `；${data.basis.decadalLuck ? `${data.basis.decadalLuck.rule}\n${data.basis.decadalLuck.mapping}` : '阶段为所选模型的时间划分。'}\n${stageText.join('\n\n')}${stageLimitations.length ? `\n${stageLimitations.join('\n')}` : ''}` : `${data.basis.decadalLuck ? '（八字交节起运）' : ''}\n${stageText.join('\n')}`}`
      : '',
    buildCompactQimenFortuneBlock(data, stages, question, now),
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

export async function qimenLifetime(input: Input, now: string, options?: { legacyAsiaShanghaiDst?: boolean }) {
  const { birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange } = input;
  const data = await calculateLifetime({ birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange }, options);
  const birthTimeLabel = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(data.basis.localDateTime)
    ? data.basis.localDateTime.replace('T', ' ').slice(0, 16)
    : data.basis.localDateTime;
  const modelLabel = STAGE_MODEL_NAMES[data.basis.stagePolicy.model] ?? data.basis.stagePolicy.model;
  const summary = { title: '奇门终身局', tags: [`${data.baseChart.isYangDun ? '阳遁' : '阴遁'}${data.baseChart.juShu}局`, `${data.stages.length} 个阶段`], lines: [`出生时刻：${birthTimeLabel}`, ...(data.birthRange ? [`出生范围候选：第 ${data.birthRange.index + 1}/${data.birthRange.totalSamples} 个整秒`] : []), `阶段模型：${modelLabel}`, periodRange ? `动态范围：${periodRange.startDate} 至 ${periodRange.endDate}` : '可选指定动态扫描日期范围。', ...(data.baseChart.seasonality?.lunarDateWarning ? [data.baseChart.seasonality.lunarDateWarning] : [])] };
  return { data, summary, prompt: renderQimenLifetime(data, input.question, input.prompt, now) };
}

export function matchesSavedQimenLifetimeBaseChart(savedBase: unknown, expectedBase: Data['baseChart']): boolean {
  if (sameJsonValue(savedBase, expectedBase)) return true;
  const historical = withLegacyQimenDayOfficer(expectedBase);
  if (!isLegacyQimenChartWithoutHiddenStems(savedBase)) {
    return sameJsonValue(savedBase, historical);
  }
  const strippedSaved = stripQimenHiddenStems(savedBase as { jiuGongGe: ReadonlyArray<Record<string, unknown>> });
  const matches = (candidate: typeof expectedBase) =>
    sameJsonValue(strippedSaved, stripQimenHiddenStems(candidate as unknown as { jiuGongGe: ReadonlyArray<Record<string, unknown>> }));
  return matches(expectedBase) || matches(historical);
}

export function legacyQimenLifetimeStages(expected: Data): Data['stages'] {
  return expected.stages.map((stage) => ({
    ...stage,
    ...(expected.basis.stagePolicy.model === 'decadalGanzhi'
      ? { supportFacts: [], constraintFacts: [] }
      : evaluateQimenStagePalaceFacts(expected.baseChart, stage.dominantPalaces.map((p) => p.palace), undefined, true)),
  })) as Data['stages'];
}

export function matchesSavedQimenLifetimeData(saved: Partial<Data> | null, expected: Data): boolean {
  if (sameJsonValue(saved, expected)) return true;
  if (!saved || !matchesSavedQimenLifetimeBaseChart(saved.baseChart, expected.baseChart)) return false;
  const comparable = { ...expected, baseChart: null };
  const actual = { ...saved, baseChart: null };
  return sameJsonValue(actual, comparable)
    || sameJsonValue(actual, { ...comparable, stages: legacyQimenLifetimeStages(expected) });
}

function replayLegacyQimenLifetimeIntercalation(civil: Data, civilTimezone: number): Data {
  const { input, basis } = civil;
  const { birthTimestamp, timezone, timeZoneId, stagePolicy } = basis;
  const { timestamp, timezoneOffsetMinutes = timezone * 60, timeContext } = civil.baseChart;
  const offsetMinutes = Math.trunc(timezoneOffsetMinutes);
  const residualMs = Math.round((timezoneOffsetMinutes - offsetMinutes) * 60_000);
  const reference = timeContext || residualMs ? new Date(birthTimestamp) : undefined;
  const chartTimeZoneId = civilTimezone === timezone ? timeZoneId : undefined;
  const baseChart = withLegacyQimenIntercalation(() => generateQimen(new Date(timestamp + residualMs), input.method,
    'hour', 'zhirun', reference, offsetMinutes, chartTimeZoneId));
  if (!timeContext) delete baseChart.termReferenceTimestamp;
  Object.assign(baseChart, { timestamp, timezoneOffsetMinutes, timeContext });
  const natal = { ...civil, baseChart, personalMarkers: extractPersonalMarkers(baseChart),
    topicCandidates: buildTopicCandidates(baseChart, input.gender, input.topics) };
  const stageTimezone = timeContext ? timezone : civilTimezone;
  if (stagePolicy.model === 'decadalGanzhi') {
    const result = buildDecadalLifetimeStages(baseChart, { birthTimestamp, gender: input.gender!, timezone: stageTimezone, timeZoneId,
      ageSystem: stagePolicy.ageSystem });
    return { ...natal, basis: { ...basis, decadalLuck: result.basis }, stages: result.stages };
  }
  const birthCivilDate = getCivilDateTimeAtFixedOffset(new Date(timestamp), stageTimezone);
  const stages = buildLifetimeStages(baseChart, { birthCivilDate, clockStandard: basis.timeStandard, timezone: stageTimezone, timeZoneId,
    gender: input.gender, policy: stagePolicy });
  return { ...natal, stages };
}

export async function promptForQimenLifetime(data: unknown, savedInput: LifetimeInput, question: string, options: Options, now: string) {
  const saved = data && typeof data === 'object' && !Array.isArray(data) ? (data as Partial<Data>) : null;
  const { periodRange, ...natalInput } = savedInput;
  const { dynamicFacts, ...savedNatal } = saved ?? {};
  type ClockOptions = NonNullable<Parameters<typeof calculateLifetime>[1]>;
  const mismatch = () => new Error('奇门终身局结果与出生资料和计算规则不一致。');
  if (!saved?.basis || !saved.baseChart || !sameJsonValue(saved.input, savedInput)) throw mismatch();
  let { birth, birthRange, resolved } = resolveLifetimeBirth(natalInput);
  const legacyAsiaShanghaiDst = matchesChinaHistoricalDstOffset(birth.timeZoneId, resolved.timezone, saved.basis.timezone);
  if (legacyAsiaShanghaiDst) ({ birth, birthRange, resolved } = resolveLifetimeBirth(natalInput, { legacyAsiaShanghaiDst }));
  if (saved.basis.birthTimestamp !== resolved.utcTimestamp || saved.basis.timezone !== resolved.timezone
    || saved.basis.localDateTime !== resolved.localDateTime || !sameJsonValue(saved.birthRange, birthRange)) throw mismatch();

  const corrected = await correctBirthClock(birth, resolved);
  const unwrapped = legacyUnwrappedBirthClock(corrected);
  const legacyUnwrappedClock = corrected.dateLineDays !== 0 && saved.baseChart.timestamp === unwrapped.timestamp;
  const expectedClock = legacyUnwrappedClock ? unwrapped : corrected;
  if (saved.baseChart.timestamp !== expectedClock.timestamp
    || saved.baseChart.timezoneOffsetMinutes !== Math.round(resolved.timezone * 3_600_000) / 60_000
    || (expectedClock.correction && (saved.baseChart.termReferenceTimestamp !== resolved.utcTimestamp
      || !sameJsonValue(saved.baseChart.timeContext, {
        standard: 'true-solar', ...expectedClock.correction, referenceTimestamp: resolved.utcTimestamp,
      }, 1e-9)))) throw mismatch();

  const common = { legacyAsiaShanghaiDst, legacyUnwrappedClock, savedStageStart: saved.stages?.[0]?.calendarStart };
  const clocks: ClockOptions[] = [common];
  if (corrected.correction) {
    if (corrected.dateLineDays && !legacyUnwrappedClock) clocks.push({ ...common, legacyTermClock: 'unwrapped' });
    // Older charts could use the civil term clock with either birth clock.
    clocks.push({ ...common, legacyTermClock: true });
  }
  let replayError: unknown;
  for (const clock of clocks) {
    let candidate: Data;
    try {
      candidate = { ...await calculateLifetime(natalInput, clock), input: savedInput };
    } catch (error) {
      replayError ??= error;
      continue;
    }
    if (!matchesSavedQimenLifetimeData(savedNatal, candidate)) {
      const current = candidate.baseChart.timeInfo;
      const archived = saved.baseChart.timeInfo;
      // Older civil-term charts can still be in an intercalary segment after the current rule advances.
      if (natalInput.juMethod !== 'zhirun' || (corrected.correction && clock.legacyTermClock !== true) || !archived
        || (!legacyUnwrappedClock && (corrected.dateLineDays !== 0 || archived.isZhiRun !== 'true'))
        || (archived.juTerm === current.juTerm && archived.isZhiRun === current.isZhiRun)) continue;
      const civilTimezone = ('civilTimezone' in resolved ? resolved.civilTimezone : undefined) ?? resolved.timezone;
      candidate = replayLegacyQimenLifetimeIntercalation(candidate, civilTimezone);
      if (!matchesSavedQimenLifetimeData(savedNatal, candidate)) continue;
    }
    if (!periodRange) {
      if (dynamicFacts !== undefined) throw mismatch();
      return renderQimenLifetime(candidate, question, options, now);
    }
    const { basis, baseChart, stages } = candidate;
    const timezone = basis.timeZoneId ? getHistoricalTimezoneOffsetAt(new Date(basis.birthTimestamp), basis.timeZoneId) : basis.timezone;
    const facts = scanLifetimeDynamic(baseChart, stages, periodRange, { timezone, timeZoneId: basis.timeZoneId });
    if (!sameJsonValue(dynamicFacts, facts)) throw mismatch();
    return renderQimenLifetime({ ...candidate, dynamicFacts: facts }, question, options, now);
  }
  throw replayError ?? mismatch();
}
