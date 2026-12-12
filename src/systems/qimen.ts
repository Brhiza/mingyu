import { formatQimenReference } from './qimen/prompt-reference';
import { formatPromptQuestion } from '../prompt/prompt-question';
import type { PromptMeta } from '../prompt/prompt-meta';
import { qimenFactsSection } from './qimen/prompt-facts';
import { describeRangeTimeStandard, renderDivinationRangePrompt, withoutCachedEvidence } from './divination-range';
import { qimenPointSnapshotSchema, rangeBranchesSchema } from '../prompt/reprompt/contract';
import { fromZodError } from '../core/domain-error';
import { buildQimenTomorrowNote, estimateYingQi } from './qimen/ying-qi';
import { resolveQimenMatterFocus } from './situation-digest/qimen';
import type { z } from 'zod';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import { computeQimen } from './qimen/compute';
import { analyzeQimenEvidence, getQimenActiveSpecialConditionText } from './qimen/evidence';
import { formatQimenPatternRelations, analyzeQimenPatternRelations } from './qimen/patterns';
import type { QimenData } from './qimen/types';
import type { qimenInput } from '../schemas/index';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { evaluateQimenSchoolAlgorithms, formatSchoolAlgorithmSection } from './school-algorithms';
import { generateQimenRange, type QimenRange } from './qimen/range';
import reference from './qimen-reference.json';
import {
  formatClassicExcerpts,
  selectQimenClassics,
} from './classics/index';
import { createTimezoneOffsetReader, formatFixedTimezoneOffset } from './shared/civil-time';
import { getUtcDateTimeParts } from './shared/fixed-offset-time';
import { getTongzongDayQimenJuShu } from './qimen/year-month';
import { buildMethodSituationDigest } from './situation-digest';
import { getNoonGregorianDaySixtyCycle } from './calendar';
import { LIUCHONG_MAP, LIUHE_MAP } from './ganzhi-foundation';
import { branchPalaces, hasTianPanStar, QIMEN_PUNISHMENTS, stemTombs } from './qimen/palace';
import { buildQimenTopicFocusBlock } from './qimen/topic-focus';
import {
  buildQimenActionableDirectionsText,
  buildQimenInnerOuterAndFourHarmsSummary,
  collectQimenFocalClassicInputs,
} from './qimen/prompt-summary';

type Input = z.infer<typeof qimenInput>;
type Options = Input['prompt'];
const scopes = { hour: 'hourly', day: 'daily', month: 'monthly', year: 'yearly' } as const;

function seasonalityText(data: QimenData) {
  const season = data.seasonality;
  if (!season || !['hour', 'day'].includes(data.scope ?? '')) return '';
  const lunarPhaseText = season.lunarPhaseDetail && season.lunarPhaseDetail !== season.lunarPhase
    ? season.lunarPhaseDetail
    : season.lunarPhase;
  const interactions = (data.scope === 'day'
    ? season.ganzhiInteractions.filter((item) => !item.pillars.includes('hour'))
    : season.ganzhiInteractions)
    .filter((item) => item.type !== '天干五合' || item.pillars.some((p) => p === 'day' || p === 'hour'));
  return [
    `季节${season.seasonalElement}`,
    `日干${season.dayStem}(${season.dayElement})·${season.seasonRelationDescription}`,
    `月相${lunarPhaseText}`,
    interactions.length ? `干支冲合：${interactions.map((item) => item.description
      .replace(/[。；]+$/, '')
      .replace(/，主[^；。]+/g, '')
      .replace(/(年|月|日|时)柱/g, '$1')).join('；')}。` : '',
  ].filter(Boolean).join('｜');
}

async function canonicalChart(data: QimenData & { pointSnapshotTime?: unknown }) {
  const offset = data?.timezoneOffsetMinutes;
  const validOffset = typeof offset === 'number' &&
    (data.civilTime?.timeZoneId ? Math.abs(offset * 60 - Math.round(offset * 60)) < 1e-8 : Number.isInteger(offset));
  if (!data || !Number.isSafeInteger(data.timestamp) || !['hour', 'day', 'month', 'year'].includes(data.scope ?? '') ||
      !['zhuanpan', 'feipan'].includes(data.method ?? '') || !validOffset) {
    throw snapshotTampered('奇门结果缺少有效时间、层级、时区或排盘方式。');
  }
  if ((!data.civilTime && data.timezoneOffsetMinutes !== 480) ||
      (['hour', 'day'].includes(data.scope!) && !['chaibu', 'zhirun', 'maoshan'].includes(data.juMethod ?? '')) ||
      (['month', 'year'].includes(data.scope!) && data.juMethod !== undefined) ||
      (data.centerPalace !== undefined && !['kun2', 'yang-gen8-yin-kun2'].includes(data.centerPalace)) ||
      (data.feipanMode !== undefined && (data.method !== 'feipan' || !['star-only', 'all-fly'].includes(data.feipanMode)))) {
    throw snapshotTampered('奇门结果包含当前入口不支持的排盘设置。');
  }
  const context = data.timeContext;
  if (data.civilTime && context) throw snapshotTampered('奇门结果不能同时使用地方时与真太阳时。');
  if (data.civilTime && (typeof data.civilTime !== 'object' || Array.isArray(data.civilTime) ||
      (data.civilTime.timezone === undefined) === (data.civilTime.timeZoneId === undefined) ||
      (data.civilTime.timezone !== undefined && (typeof data.civilTime.timezone !== 'number' || !Number.isFinite(data.civilTime.timezone))) ||
      (data.civilTime.timeZoneId !== undefined && (typeof data.civilTime.timeZoneId !== 'string' || !data.civilTime.timeZoneId.trim())))) throw snapshotTampered('奇门地方时区配置无效。');
  if (context && (context.standard !== 'true-solar' || !Number.isSafeInteger(context.referenceTimestamp) || !Number.isFinite(context.longitude) || context.longitude < -180 || context.longitude > 180 || data.termReferenceTimestamp !== context.referenceTimestamp)) throw snapshotTampered('真太阳时结果缺少有效的实际占时或经度。');
  if (!context && data.termReferenceTimestamp !== undefined) throw snapshotTampered('奇门结果缺少真太阳时设置。');
  const settings = { method: data.method, ...(data.feipanMode ? { feipanMode: data.feipanMode } : {}), scope: data.scope, juMethod: data.juMethod, ...(data.centerPalace ? { centerPalace: data.centerPalace } : {}), ...(context ? { timeStandard: 'true-solar' as const, longitude: context.longitude } : data.civilTime ? { timeStandard: 'civil' as const, ...data.civilTime } : {}) };
  const refTimestamp = context?.referenceTimestamp ?? data.timestamp;
  const expected = await computeQimen(new Date(refTimestamp), settings);
  const { evidenceAnalysis: _savedEvidence, pointSnapshotTime: _savedTime, ...saved } = data;
  const { evidenceAnalysis: _expectedEvidence, ...canonical } = expected;
  assertSavedSnapshotMatch(saved, canonical, '奇门盘面与起局时间和排盘设置不一致。');
  return expected;
}

function withCandidateTiming(data: QimenData, timing: ReturnType<typeof estimateYingQi> | undefined): QimenData {
  return { ...data, evidenceAnalysis: {
    ...(data.evidenceAnalysis ?? analyzeQimenEvidence(data)),
    candidateTriggers: timing?.candidateTriggers ?? [],
    ...(timing ? { timingBoundary: timing.boundary } : {}),
  } };
}

function buildPrompt(data: QimenData, question: string, options: Options, includeQuestion = true) {
  const evidence = data.evidenceAnalysis ?? analyzeQimenEvidence(data);
  const selection = resolvePromptSelection('qimen', options, scopes[data.scope!]);
  const schools = formatSchoolGuidance(options?.schools, reference.schools, {
    multiNote: '多口径合参：分别依据各口径分析，再比较共同点、分歧及其对应盘面依据。',
  });
  const schoolAlgorithmsText = formatSchoolAlgorithmSection(evaluateQimenSchoolAlgorithms(data, options?.schools));
  const classics = options?.includeClassics ? formatQimenReference(data) : '';
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectQimenClassics(collectQimenFocalClassicInputs(data, options?.schools)),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const special = getQimenActiveSpecialConditionText(data);
  const compactBoard = !options?.includeClassics;
  const rawSeason = seasonalityText(data);
  const season = compactBoard ? rawSeason.replace('耗力而不失主权', '克令耗力、主动推进易受掣肘') : rawSeason;
  const digestLines = buildMethodSituationDigest('qimen', compactBoard ? { ...data, compactPrompt: true } : data, question);
  const rawPatternRelations = [
    formatQimenPatternRelations(data, { compact: compactBoard }),
    buildQimenInnerOuterAndFourHarmsSummary(data, compactBoard),
  ]
    .filter(Boolean)
    .join('\n');
  const patternRelationsText = compactBoard && digestLines.some((l) => l.includes('全局约束：'))
    ? rawPatternRelations.replace(/^全局约束：[^\n]*\n?/gm, '')
    : rawPatternRelations;
  const filteredCounters = evidence.counterEvidenceFacts
    .filter((item) => !(compactBoard && item.promptText.includes('地罗遮蔽')
      && data.jiuGongGe.find((p) => p.gong === item.gong)?.diPan.stem !== '壬'))
    .map((item) => item.promptText.replace(/。、/g, '。').replace(/同宫，宜防阻力、口舌或反复。/gu, '、'))
    .map((text) => text.replace(/：、/g, '：').replace(/、$/, ''))
    .filter((text) => !/同宫，宜防阻力、口舌或反复。$/u.test(text));
  const actionableDirections = evidence.directionFacts.filter((item) => item.kind !== '候选宫方位');
  const matterFocus = resolveQimenMatterFocus(
    question,
    data.jiuGongGe,
    data.voidBranches,
    data.zhiFu,
    data.ganzhi,
    data.horseStar?.palace,
    data.scope,
    { isYangDun: data.isYangDun, zhiShi: data.zhiShi, extraRelations: evidence.relations, compact: compactBoard },
  );
  const focalGongs = new Set<number>(matterFocus.focalPalaces);
  const qimenRelations = analyzeQimenPatternRelations(data);
  const badNamesByGong = new Map(qimenRelations.badRescuePalaces.map((b) => [b.gong, new Set(b.badPatterns)]));
  const counterOffsetMap = compactBoard
    ? evidence.counterEvidenceFacts.filter((item) => !(item.promptText.includes('地罗遮蔽')
        && data.jiuGongGe.find((p) => p.gong === item.gong)?.diPan.stem !== '壬'))
    : evidence.counterEvidenceFacts;
  const positiveBalances: string[] = [];
  const scopedCounters = compactBoard && focalGongs.size
    ? (() => {
        const cleaned = filteredCounters.filter((text, idx) => {
          const raw = counterOffsetMap[idx];
          if (!raw) return true;
          if (!focalGongs.has(raw.gong)) return false;
          const knownBad = badNamesByGong.get(raw.gong);
          if (knownBad && [...knownBad].some((name) => text.includes(name)) && !/(?:空亡|逢空|门迫|入墓|击刑|朱雀入狱|大格|勃格)/u.test(text)) {
            return false;
          }
          return true;
        }).map((text) => text
          .replace(/限制：/u, '：')
          .replace(/宫位逢空（待填实或冲实）/gu, '逢空')
          .replace(/，仍须结合[^；。\n]+$/u, ''));
        const focalList = [...focalGongs].map((g) => data.jiuGongGe.find((p) => p.gong === g)).filter((p): p is QimenData['jiuGongGe'][number] => Boolean(p));
        const hasKaiLiuHe = focalList.find((p) => ['开门', '生门', '休门'].includes(p.renPan.door) && ['值符', '太阴', '六合', '九地'].includes(p.shenPan.god));
        if (hasKaiLiuHe) {
          positiveBalances.push(`- 正象：${hasKaiLiuHe.name}${hasKaiLiuHe.renPan.door}+${hasKaiLiuHe.shenPan.god}`);
        }
        return cleaned.slice(0, 2);
      })()
    : filteredCounters;
  const fu = data.jiuGongGe.find((palace) => hasTianPanStar(palace, data.zhiFu))?.gong;
  const shi = data.jiuGongGe.find((palace) => palace.renPan.door === data.zhiShi)?.gong;
  const timingPalace = matterFocus.primaryPalace ?? fu;
  const timingVoid = (data.voidPalaces ?? []).filter((v) => v.palace === timingPalace).map((v) => v.branch);
  const includeHeVoid = compactBoard
    || Boolean(options?.schools?.some((s) => s !== 'geju'))
    || /(?:合空|六合|解空|应期|何时|什么时候|几时|填实|冲空)/u.test(question);
  const timing = fu && shi ? estimateYingQi({
    isYangDun: data.isYangDun, zhiFuLandingPalace: fu, zhiShiLandingPalace: shi,
    isFuyin: Boolean(data.patternTags?.some((tag) => tag.endsWith('伏吟'))),
    isFanyin: Boolean(data.patternTags?.some((tag) => tag.endsWith('反吟'))),
    hasHorse: Boolean(data.horseStar && (data.horseStar.palace === timingPalace || data.horseStar.palace === shi)),
    hasVoid: timingVoid.length > 0, classicPatterns: data.classicPatterns ?? [], voidBranches: timingVoid,
  }, { chart: data, yongShenPalace: matterFocus.primaryPalace, ganzhi: data.ganzhi, includeHeVoid, timestamp: data.timestamp }) : undefined;
  const tomorrowNote = buildQimenTomorrowNote(data, question, focalGongs, compactBoard);
  const hasCandidateVoid = Boolean(timing?.candidateTriggers.some((t) => t.kind === '填实' || t.kind === '冲空'));
  const rawTimingLines = [...new Set([
    ...(compactBoard && tomorrowNote ? [tomorrowNote] : []),
    ...evidence.timingFacts
      .filter((item) => (item.key !== 'qimen:timing:deadline-boundary' || !timing?.candidateTriggers.length)
        && !(hasCandidateVoid && item.key.startsWith('qimen:timing:input:') && item.promptText.includes('空亡在')))
      .map((item) => item.promptText),
    ...(timing ? timing.candidateTriggers.map((trigger) => trigger.condition) : []),
    ...(!compactBoard && tomorrowNote ? [tomorrowNote] : []),
  ])];
  const timingLines = compactBoard
    ? rawTimingLines
        .filter((line) => !(hasCandidateVoid && line.includes('空亡入局，需填实或冲实之月日方应'))
          && !(tomorrowNote && /取宫数\d+/u.test(line)))
        .map((line) => line
          .replace('空亡入局，需填实或冲实之月日方应，应期偏迟', '空亡入局，候填/冲实应，偏迟')
        .replace('（主移动或外部变动触发）', '')
        .replace('，时间尺度随问题期限核定', '')
        .replace(/取宫数(\d+)作参考/u, '宫数$1')
        .replace('逢空宫位', '逢空')
        .replace('观察行动、迁移或消息流转是否启动', '主行动')
        .replace('参考宫旬空，候同支填实：', '旬空候填实：')
        .replace('参考宫旬空，候对支冲空：', '旬空候冲空：')
        .replace('参考宫旬空，候六合解空之支：', '旬空候六合解空：')
        .replace('，观察宫内事项变化：', '：')
        .replace('，待填实/冲实之月日应', '，待填/冲之月日应')
        .replace('（主过程阻折、拖延或反复拉扯）', '（阻折反复）')
        .replace('，主急迫、反复或需先破局', '，主急或反复')
        .replace('结合占事动静复核相应干的月日时', '复核相应干月日时')
        .replace('支逢冲或六合：', '支冲/合：')
        .replace(/^马星([子丑寅卯辰巳午未申酉戌亥])逢冲/u, (_, br) =>
          `马星${br}${data.horseStar?.sourceBranch ? `(${data.horseStar.sourceBranch}支起)` : ''}逢冲`))
    : rawTimingLines;
  const directionText = buildQimenActionableDirectionsText(actionableDirections, question, compactBoard);
  const offsetHours = (data.timezoneOffsetMinutes ?? 480) / 60;
  const civilClock = new Date(data.timestamp + (data.timezoneOffsetMinutes ?? 480) * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  const tzLabel = data.civilTime?.timeZoneId
    ? `UTC${formatFixedTimezoneOffset(offsetHours)}（${data.civilTime.timeZoneId}）`
    : offsetHours === 8
      ? '北京时间'
      : `UTC${formatFixedTimezoneOffset(offsetHours)}`;
  const timeLine = data.timeContext
    ? `真太阳时：${new Date(data.timestamp + 8 * 3_600_000).toISOString().slice(0, 19).replace('T', ' ')}（经度 ${data.timeContext.longitude}°，按北京时间口径；年月依实际节气瞬时，日时依真太阳时）`
    : `起局：${civilClock}（${tzLabel}）`;
  const counterAndDirections = [...scopedCounters, directionText].filter(Boolean);
  const tongzongDayLine = data.scope === 'day' && (
    compactBoard
    || Boolean(options?.schools?.some((s) => s !== 'geju'))
    || /(?:统宗|日家|三元|冬至|夏至|甲子|对照)/u.test(question)
  )
    ? (() => {
        const tz = getTongzongDayQimenJuShu(getUtcDateTimeParts(new Date(data.timestamp + (data.timezoneOffsetMinutes ?? 480) * 60_000)));
        return `《统宗》日家对照：${tz.solstice}后${tz.cycleStartDayGanZhi}起${tz.yuan}${tz.isYangDun ? '阳遁' : '阴遁'}${tz.juShu}局（第${tz.daysIntoCycle}日；正盘仍按时家节气定局）`;
      })()
    : undefined;
  const sections = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    matterFocus.text,
    buildQimenTopicFocusBlock(data, question, { compact: compactBoard }),
    qimenFactsSection(data, evidence, 'setup', timeLine, { compact: compactBoard, extraSetupLine: tongzongDayLine }),
    special ? `【特殊条件】\n${special}` : '',
    season ? `【节令背景】\n${season}` : '',
    data.seasonality?.lunarDateWarning ? `【历法差异】\n${data.seasonality.lunarDateWarning}` : '',
    qimenFactsSection(data, evidence, 'board', undefined, { focalGongs, compact: compactBoard }),
    `【格局叠加与吉凶制衡关系】\n${[patternRelationsText, ...positiveBalances].filter(Boolean).join('\n')}`,
    counterAndDirections.length ? `【反证】\n${counterAndDirections.join('；')}` : '',
    timingLines.length ? `【应期条件】\n${timingLines.join('；')}` : '',
    selection ? `【解读选择】\n${selection.section}` : '',
    schools,
    schoolAlgorithmsText,
    classics,
    classicExcerpts,
    includeQuestion ? formatPromptQuestion(question) : '',
  ].filter(Boolean);
  const user = sections.join('\n\n');
  return { text: user, timing };
}

function rangePrompt(range: QimenRange, question: string, options: Options) {
  const civil = range.input.qimen.timeStandard === 'civil', zone = range.input.qimen.timeZoneId;
  const readOffset = civil && zone ? createTimezoneOffsetReader(zone) : undefined;
  const format = (timestamp: number) => {
    const offset = civil ? readOffset ? readOffset(timestamp) : range.input.qimen.timezone! : 8;
    return `${new Date(timestamp + Math.round(offset * 3_600_000)).toISOString().slice(0, 19).replace('T', ' ')}（${civil ? `UTC${formatFixedTimezoneOffset(offset)}${zone ? `，${zone}` : ''}` : '北京时间'}）`;
  };
  const branches: QimenRange['branches'] = [];
  const standard = civil ? `地方民用时（${range.source.timezone}）` : describeRangeTimeStandard(range.input.qimen);
  const { text } = renderDivinationRangePrompt({
    startTimestamp: range.source.startTimestamp,
    endTimestamp: range.source.endTimestamp,
    headerNote: `按${standard}的时辰、日界及实际瞬时的节气、节令阶段切分，共 ${range.branches.length} 段。`,
    branches: range.branches,
    formatTimestamp: format,
    renderBranch: (branch, _index, fmt) => {
      const prompt = buildPrompt(branch.data, question, options, false);
      branches.push({ ...branch, data: withCandidateTiming(branch.data, prompt.timing) });
      const phase = branch.data.scope === 'hour' || branch.data.scope === 'day'
        ? `月相起止采样：${fmt(branch.moonPhaseEvidence.start.utcTimestamp)} ${branch.moonPhaseEvidence.start.eightPhaseName}，照明 ${branch.moonPhaseEvidence.start.illuminationPercent.toFixed(3)}%；${fmt(branch.moonPhaseEvidence.end.utcTimestamp)} ${branch.moonPhaseEvidence.end.eightPhaseName}，照明 ${branch.moonPhaseEvidence.end.illuminationPercent.toFixed(3)}%；月相连续变化，采样值只代表所标注时刻。`
        : '';
      return [`${fmt(branch.startTimestamp)} 至 ${fmt(branch.endTimestamp)}（起点含、终点不含）`, phase, prompt.text].filter(Boolean).join('\n');
    },
    taskLine: '分别分析每个分支的共同点和差异，结论须标明适用时间段；不将任一分支当作整个范围的确定结果。',
    question,
  });
  return { text, branches };
}

function stripQimenRangeEvidence(range: QimenRange) {
  return {
    ...range,
    branches: range.branches.map((branch) => ({
      ...branch,
      data: withoutCachedEvidence(branch.data as unknown as Record<string, unknown>),
    })),
  };
}

const savedRangeBranches = rangeBranchesSchema(qimenPointSnapshotSchema);

async function canonicalRange(value: unknown, input: Input): Promise<QimenRange> {
  if (!value || typeof value !== 'object') throw snapshotTampered('奇门范围结果无效。');
  const data = value as QimenRange;
  if (data.kind !== 'range' || !data.input) throw snapshotTampered('奇门范围结果缺少原始输入。');
  const branches = savedRangeBranches.safeParse(data.branches);
  if (!branches.success) throw fromZodError(branches.error, ['result', 'data', 'branches']);
  if (!input.range) throw snapshotTampered('奇门范围结果缺少有效区间。');
  const expected = await generateQimenRange(input.range, input.qimen);
  assertSavedSnapshotMatch(stripQimenRangeEvidence(data), stripQimenRangeEvidence(expected), '奇门范围结果与原始输入不一致。');
  return expected;
}

export function buildQimenPromptMeta(isRange: boolean): PromptMeta {
  return {
    uncertainTime: isRange,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function qimen(input: Input, now: string) {
  if (input.range) {
    const data = await generateQimenRange(input.range, input.qimen);
    const summary = { title: '奇门遁甲范围起局', tags: [data.status === 'stable' ? '盘面稳定' : '条件分支', `${data.branches.length} 段`], lines: [...data.branches.map((branch, i) => `分支 ${i + 1}：${new Date(branch.startTimestamp).toISOString()} 至 ${new Date(branch.endTimestamp).toISOString()}（终点不含）；${branch.data.isYangDun ? '阳遁' : '阴遁'}${branch.data.juShu}局，值符${branch.data.zhiFu}，值使${branch.data.zhiShi}`), ...new Set(data.branches.flatMap((branch) => branch.data.seasonality?.lunarDateWarning ? [branch.data.seasonality.lunarDateWarning] : []))] };
    const { branches, ...prompt } = rangePrompt(data, input.question, input.prompt);
    return { data: { ...data, branches }, summary, prompt, promptMeta: buildQimenPromptMeta(true) };
  }
  const data = await computeQimen(new Date(input.divinationTime ?? now), input.qimen);
  const evidenceAnalysis = data.evidenceAnalysis ?? analyzeQimenEvidence(data);
  const summary = {
    title: '奇门遁甲排盘结果', tags: [`${data.isYangDun ? '阳遁' : '阴遁'}${data.juShu}局`, `值符：${data.zhiFu}`, `值使：${data.zhiShi}`],
    lines: [...evidenceAnalysis.calculationEvidenceFacts.map((fact) => fact.promptText), ...(data.seasonality?.lunarDateWarning ? [data.seasonality.lunarDateWarning] : [])],
  };
  const { timing, ...prompt } = buildPrompt(data, input.question, input.prompt);
  return { data: withCandidateTiming(data, timing), summary, prompt, promptMeta: buildQimenPromptMeta(false) };
}

export async function promptForQimenRange(data: unknown, input: Input, now: string) {
  const range = await canonicalRange(data, input);
  const { text } = rangePrompt(range, input.question, input.prompt);
  return { text };
}

export async function promptForQimen(value: unknown, question: string, options: Options, _now: string) {
  const { timing: _timing, ...prompt } = buildPrompt(await canonicalChart((value && typeof value === 'object' ? value : {}) as QimenData), question, options);
  return prompt;
}
