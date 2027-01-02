import { missingLifeYearNote, prepareQuestionPeriods, renderQuestionPeriods } from './liuren/life-year';
import { futureDaysForQuestion } from '../router-model/question-clean';
import { noblemanBasisText } from './nobleman-prompt';
import { isTianyiTable } from './shared/tianyi';
import { formatPromptQuestion } from '../prompt/prompt-question';
import { LIUCHONG_MAP, LIUHE_MAP, SHENG_BY_MAP } from './ganzhi-foundation';
import { findNearestGanzhiDates, formatNearestGanzhiMatches, nextXunStartOffset } from './shared/ganzhi-date-scan';
import type { z } from 'zod';
import type { jinkoujueInput } from '../schemas/index';
import type { JinkoujueData } from './jinkoujue/types';
import { formatJinkoujuePositionPromptText, formatJinkoujueSummary } from './jinkoujue/utils';
import { generateJinkoujue } from './jinkoujue/chart';
import { analyzeJinkoujueEvidence } from './jinkoujue/evidence';
import {
  analyzeJinkoujueRelations,
  buildJinkoujueExtendedNotes,
  resolveJinkouTargetDays,
  summarizeJinkoujueActionVerdict,
} from './jinkoujue/relations';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { formatSchoolAlgorithmSection } from './school-algorithms/format';
import { evaluateJinkoujueSchoolAlgorithms } from './school-algorithms/jinkoujue';
import { selectJinkoujueClassics } from './classics/jinkoujue';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  type ReferenceClassicEntry,
} from './classics/types';
import reference from './jinkoujue-reference.json';
import { noblemanDayNightRange, readNoblemanDayNightBasis, type SunlightAt } from './nobleman-day-night';
import { assertRangePillars, describeRangeTimeStandard, matchesDivinationRangeSnapshot, parseDivinationRange, partitionDivinationRange, renderDivinationRangePrompt, withoutCachedEvidence } from './divination-range';
import { digestJinkoujue } from './situation-digest/jinkoujue';
import { buildJinkoujueLifeYearSection } from './situation-digest/liuren-life-year';
import type { DigestRecord } from './situation-digest/types';
import { buildJinkoujueTopicFocusBlock } from './jinkoujue/topic-focus';
import { formatDivinationTimeSection, resolveTrueSolarDivinationClock } from './shared/divination-clock';

type Input = z.infer<typeof jinkoujueInput>;


export { analyzeJinkoujueRelations, summarizeJinkoujueActionVerdict } from './jinkoujue/relations';

function publicResult(chart: JinkoujueData) {
  const evidenceAnalysis = analyzeJinkoujueEvidence(chart);
  const { mainLine } = evidenceAnalysis;
  return { ...chart, mainLine, summary: formatJinkoujueSummary(mainLine, chart.positions, chart.xunKong), evidenceAnalysis };
}

type Result = ReturnType<typeof publicResult>;
type Settings = NonNullable<Input['jinkoujue']>;

async function compute(date: Date, settings: Settings = {}, randomOutcome?: number, sunlight?: SunlightAt): Promise<Result> {
  const method = settings.method ?? 'time';
  const solar = await resolveTrueSolarDivinationClock(date, settings);
  const chart = generateJinkoujue({ method, customDate: solar ? solar.effectiveDate : date, ...(solar ? { termReferenceDate: date } : {}),
    ...(method === 'branch' ? { branch: settings.branch } : {}), ...(method === 'number' ? { number: settings.number } : {}),
    ...(method === 'random' && randomOutcome !== undefined ? { randomOutcome } : {}),
    guiRenTable: settings.guiRenTable, dayNightMode: settings.dayNightMode, longitude: settings.longitude, latitude: settings.latitude, sunlight });
  if (solar) chart.timeContext = solar.timeContext;
  return publicResult(chart);
}


function buildPrompt(data: Result, question: string, options: Input['prompt'], now: string, includeQuestion = true, days = futureDaysForQuestion(question)) {
  const evidence = data.evidenceAnalysis;
  const fourGreatVoid = evidence.fourGreatVoid;
  const { monthBranch, branch: useBranch, monthJiangQi } = evidence.useMonthState;
  const selection = resolvePromptSelection('jinkoujue', options);
  const schoolText = formatSchoolGuidance(options?.schools, reference.schools);
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'jinkoujue-four-positions-and-five-movements') {
            const matched = Boolean(
              data.positions?.diFen?.branch
                && data.positions?.jiangShen?.branch
                && data.positions?.guiShen?.god
                && data.positions?.renYuan?.stem
                && data.yinYangUse?.usePosition,
            );
            const activeMoves = data.movements.map((m) => m.name).join('、') || '未见五动三动';
            return {
              matched,
              matchedCondition: `四位排布完整（地分${data.positions.diFen.branch}、将神${data.positions.jiangShen.branch}、贵神${data.positions.guiShen.god}、人元${data.positions.renYuan.stem}），发用${data.yinYangUse.usePosition}，五动三动：${activeMoves}`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectJinkoujueClassics({ movements: data.movements.map((item) => item.name) }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const lifeYearSection = buildJinkoujueLifeYearSection(
    question,
    data.termReferenceTimestamp ?? data.timestamp,
    data.positions,
    data.xunKong,
  );
  const digestLines = digestJinkoujue(data as unknown as DigestRecord);
  const targetDays = resolveJinkouTargetDays(data.termReferenceTimestamp ?? data.timestamp, days);
  const targetDayLine = targetDays.map(day => `目标日（${day.label}）：${day.dateStr} ${day.dayGanZhi}日`).join('；')
    + (targetDays.length && data.timeContext ? '（按实际占时的北京时间日期）' : '');
  const setupLine = `四柱：${data.ganzhi.year} ${data.ganzhi.month} ${data.ganzhi.day} ${data.ganzhi.hour}；${data.calculation.methodLabel}；${data.dayNight}（贵人支${data.noblemanBranch}）；月将${data.monthLeader}；${data.yinYangUse.pattern}，以${data.yinYangUse.usePosition}发用`;
  const voidHeader = options?.includeClassics ? `${fourGreatVoid.source}，` : '';
  const extendedNotes = buildJinkoujueExtendedNotes(data, options?.includeClassics, targetDays);
  const monthQi = monthJiangQi ? `；月建将气${monthJiangQi}（${monthBranch}月${useBranch}将）` : '';
  const rawCounterItems = evidence.counterEvidenceFacts
    .filter((item) => item.type !== '四大空亡' && !/^(?:贵神|将神|地分)受.+克$/.test(item.promptText));
  const seasonRestraintByState = new Map<string, string[]>();
  const otherCounterLines: string[] = [];
  for (const item of rawCounterItems) {
    if (item.type === '月令限制') {
      const m = /^([^处]+)处月令([^，]+)/u.exec(`${item.detail.slice(0, 2)}处${item.detail.slice(2)}`);
      const pos = m?.[1] ?? item.detail.slice(0, 2);
      const state = m?.[2] ?? '休囚';
      const list = seasonRestraintByState.get(state) ?? [];
      list.push(pos);
      seasonRestraintByState.set(state, list);
    } else {
      otherCounterLines.push(item.promptText);
    }
  }
  const mergedSeasonLines = [...seasonRestraintByState.entries()].map(([state, poses]) =>
    poses.length >= 2
      ? `${poses.length === 4 ? '四位（' + poses.join('、') + '）' : poses.join('、')}同处月令${state}，力量条件偏弱`
      : `${poses[0]}处月令${state}，力量条件偏弱`,
  );
  const counterLines = [...otherCounterLines, ...mergedSeasonLines];
  const timingConditionsText = (() => {
    const usePos = evidence.positions.find((p) => p.position === data.yinYangUse.usePosition);
    const parts: string[] = [];
    const nearDate = (options: Parameters<typeof findNearestGanzhiDates>[1]) =>
      formatNearestGanzhiMatches(findNearestGanzhiDates(data.timestamp, {
        timezoneOffsetMinutes: data.timezoneOffsetMinutes ?? 480,
        ziHourMode: '23:00',
        maxDays: 30,
        limit: 1,
        ...options,
      }));
    if (usePos) {
      const clash = usePos.branch ? LIUCHONG_MAP[usePos.branch as keyof typeof LIUCHONG_MAP] : undefined;
      const combine = usePos.branch ? LIUHE_MAP[usePos.branch as keyof typeof LIUHE_MAP] : undefined;
      if (usePos.isVoid && usePos.branch) {
        const fillDate = nearDate({ branches: [usePos.branch], requireNextXun: true, dayGanZhi: data.ganzhi.day });
        const clashDate = clash ? nearDate({ branches: [clash] }) : '';
        const dateNote = [fillDate && `填实${fillDate}`, clashDate && `冲实${clashDate}`].filter(Boolean).join('；');
        parts.push(`发用位「${usePos.position}（${usePos.branch}）」落日旬空（${data.xunKong.join('、')}空），须待出空填实或${clash ? `${clash}日/月` : ''}冲实触发${dateNote ? `（最近：${dateNote}）` : ''}`);
      } else if (usePos.branch) {
        const valueDate = nearDate({ branches: [usePos.branch] });
        const combineDate = combine ? nearDate({ branches: [combine] }) : '';
        const dateNote = [valueDate && `值临${valueDate}`, combineDate && `六合${combineDate}`].filter(Boolean).join('；');
        parts.push(`发用位「${usePos.position}（${usePos.branch}）」不落日旬空，先看${usePos.branch}值临或六合之期${dateNote ? `（最近：${dateNote}）` : ''}`);
      }
      const genEl = SHENG_BY_MAP[usePos.element as keyof typeof SHENG_BY_MAP];
      if (genEl) parts.push(`得力窗口看生扶${usePos.element}之气（${genEl}、${usePos.element}日/月）`);
    }
    if (fourGreatVoid.usePositionIsVoid && fourGreatVoid.voidElement) {
      const nextXunDays = nextXunStartOffset(data.ganzhi.day);
      const nextXunDate = nearDate({ startOffsetDays: nextXunDays, maxDays: nextXunDays + 1 });
      parts.push(`发用落四大空亡（${fourGreatVoid.voidElement}空），${fourGreatVoid.xunHead}旬内减力，待出旬或旺相生扶方稳${nextXunDate ? `（最近出旬：${nextXunDate}）` : ''}`);
    }
    return parts.join('；') || '依四位旺衰及日旬空出空节点核验';
  })();
  const timeText = formatDivinationTimeSection({ timestamp: data.timestamp, timeContext: data.timeContext, now }).replace(/^【时间】\n/, '');
  const actionVerdict = summarizeJinkoujueActionVerdict(data, fourGreatVoid);
  const movementText = evidence.movementFacts.map((item) => item.promptText).join('；') || '未触发五动三动';
  const relationBlock = [
    actionVerdict,
    `五动三动：${movementText}`,
    analyzeJinkoujueRelations(data, fourGreatVoid).text,
    extendedNotes,
  ].filter(Boolean).join('\n');
  const user = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    lifeYearSection || missingLifeYearNote(question, data.termReferenceTimestamp ?? data.timestamp),
    `【起课与发用】\n${timeText}${targetDayLine ? `｜${targetDayLine}` : ''}\n${setupLine}${monthQi}\n起贵：${noblemanBasisText(data, data.calculation.dayNightRule)}；自${data.noblemanBranch}${data.calculation.noblemanDirection}至地分${data.diFenBranch}`,
    `【四位】\n${evidence.positions.map((item) => formatJinkoujuePositionPromptText({ ...item, name: item.position }, { includeElementBasis: false, omitNonVoid: true })).join('｜')}`,
    `【四大空亡】\n${fourGreatVoid.voidElement ? `${voidHeader}日柱${data.ganzhi.day}属${fourGreatVoid.xunHead}旬${fourGreatVoid.voidElement}空。四位核对 ${fourGreatVoid.positions.map((pos) => `${pos.name}${pos.element}${pos.isVoid ? '（空）' : ''}`).join('、')}，发用位${fourGreatVoid.usePositionIsVoid ? '落四大空亡' : '不涉四大空亡'}。` : `${voidHeader}日柱${data.ganzhi.day}属${fourGreatVoid.xunHead}旬（无四大空亡）。`}日旬空 ${data.xunKong.join('、')}。`,
    `【四位生克与主客制衡关系】\n${relationBlock}`,
    buildJinkoujueTopicFocusBlock(data, question, selection?.focusTopic),
    counterLines.length ? `【反证】\n${counterLines.join('；')}` : '',
    `【应期条件】\n${timingConditionsText}`,
    selection ? `【解读选择】\n${selection.section}` : '',
    formatSchoolAlgorithmSection(evaluateJinkoujueSchoolAlgorithms(data, options?.schools)),
    schoolText,
    classics,
    classicExcerpts,
    includeQuestion ? formatPromptQuestion(question) : '',
  ].filter(Boolean).join('\n\n');
  return { text: user };
}

type Range = NonNullable<Input['range']>;
type JinkouRange = { kind: 'range'; input: { range: Range; jinkoujue: Settings }; source: { startTimestamp: number; endTimestamp: number; endExclusive: true; timezone: 'UTC+08:00' }; status: 'stable' | 'conditional'; branches: Array<{ startTimestamp: number; endTimestamp: number; endExclusive: true; data: Result }> };

function chartFacts(data: Result) {
  const { timestamp: _timestamp, termReferenceTimestamp: _reference, timeContext: _context, evidenceAnalysis: _evidence, ...facts } = data;
  return JSON.stringify(facts);
}

/** 随机起课只取一次地分，所有时段及后续追问复用该结果。 */
export async function generateJinkouRange(range: Range, settings: Settings = {}, fixedOutcome?: number): Promise<JinkouRange> {
  const { start, end } = parseDivinationRange(range, '金口诀');
  const method = settings.method ?? 'time';
  const outcome = method === 'random' ? fixedOutcome ?? (await compute(new Date(start), settings, undefined, undefined)).calculation.inputBase : undefined;
  if (outcome !== undefined && (!Number.isInteger(outcome) || outcome < 1 || outcome > 12)) throw inputError('金口诀随机地分无效。', 'jinkoujue');
  const { sunlight, extraCuts } = noblemanDayNightRange(start, end, settings);
  const segments = await partitionDivinationRange({ start, end }, settings, { label: '金口诀', extraCuts, calculate: (timestamp) => compute(new Date(timestamp), settings, outcome, sunlight), fingerprint: chartFacts,
    check: (data) => assertRangePillars(range.pillars, data.ganzhi, '金口诀') });
  const branches = segments.map(({ startTimestamp, endTimestamp, endExclusive, first }) => ({ startTimestamp, endTimestamp, endExclusive, data: first }));
  return { kind: 'range', input: { range, jinkoujue: settings }, source: { startTimestamp: start, endTimestamp: end, endExclusive: true, timezone: 'UTC+08:00' }, status: branches.length === 1 ? 'stable' : 'conditional', branches };
}

async function rangePrompt(range: JinkouRange, question: string, options: Input['prompt'], now: string) {
  const days = futureDaysForQuestion(question);
  const periods = await prepareQuestionPeriods(range.branches, question,
    (timestamp, data) => compute(new Date(timestamp), range.input.jinkoujue, data.calculation.inputBase),
    days.length > 0);
  return renderDivinationRangePrompt({
    startTimestamp: range.source.startTimestamp,
    endTimestamp: range.source.endTimestamp,
    headerNote: `按${describeRangeTimeStandard(range.input.jinkoujue)}计算日时，按实际起课时刻计算节气与月将。${range.input.jinkoujue.method === 'random' ? '所有分支复用同一次选出的地分。' : ''}`,
    branches: periods,
    dedupe: periods.every(items => items.length === 1),
    renderBranch: (items, _index, format) => renderQuestionPeriods(items, format, data => buildPrompt(data, question, options, now, false, days).text),
    taskLine: '分别比较各分支的共同点和差异，结论须标明适用时间段；不能把某一分支起点当作确定起课时刻。',
    question,
  });
}

export async function promptForJinkouRange(data: unknown, input: Input, now: string) {
  if (!data || typeof data !== 'object' || !input.range) throw snapshotTampered('金口诀范围结果缺少有效区间。');
  const saved = data as JinkouRange;
  if (saved.kind !== 'range' || !saved.input || !Array.isArray(saved.branches) || !saved.branches.length) throw snapshotTampered('金口诀范围结果缺少原始输入或分支。');
  const random = input.jinkoujue?.method === 'random' ? saved.branches[0]?.data?.calculation?.inputBase : undefined;
  if (input.jinkoujue?.method === 'random' && (!Number.isInteger(random) || random! < 1 || random! > 12)) throw snapshotTampered('金口诀范围结果缺少有效的随机地分。');
  const expected = await generateJinkouRange(input.range, input.jinkoujue, random);
  if (!matchesDivinationRangeSnapshot('jinkoujue', saved, expected)) throw snapshotTampered('金口诀范围结果与原始输入不一致。');
  return rangePrompt(expected, input.question, input.prompt, now);
}

export function buildJinkoujuePromptMeta(isRange: boolean): PromptMeta {
  return {
    uncertainTime: isRange,
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function jinkoujue(input: Input, now: string) {
  if (input.range) {
    const data = await generateJinkouRange(input.range, input.jinkoujue);
    return { data, summary: { title: '金口诀范围起课', tags: [data.status === 'stable' ? '课盘稳定' : '条件分支', `${data.branches.length} 段`], lines: data.branches.map((branch, index) => `分支 ${index + 1}：${new Date(branch.startTimestamp).toISOString()} 至 ${new Date(branch.endTimestamp).toISOString()}（终点不含）；地分${branch.data.diFenBranch}，月将${branch.data.monthLeader}`) },
      prompt: await rangePrompt(data, input.question, input.prompt, now), promptMeta: buildJinkoujuePromptMeta(true) };
  }
  const data = await compute(new Date(input.divinationTime ?? now), input.jinkoujue);
  return {
    data,
    summary: { title: '金口诀排盘', tags: [`地分：${data.diFenBranch}`, `月将：${data.monthLeader}`, `发用：${data.yinYangUse.usePosition}`], lines: [data.mainLine] },
    prompt: buildPrompt(data, input.question, input.prompt, now),
    promptMeta: buildJinkoujuePromptMeta(false),
  };
}

export async function promptForJinkoujue(value: unknown, question: string, options: Input['prompt'], now: string) {
  const data = (value && typeof value === 'object' ? value : undefined) as (Result & { pointSnapshotTime?: unknown }) | undefined;
  const context = data?.timeContext;
  if (!data || !Number.isSafeInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime()) || data.timezoneOffsetMinutes !== 480 ||
      !['time', 'branch', 'number', 'random'].includes(data.method) || !data.calculation || !Number.isSafeInteger(data.calculation.inputBase) || data.calculation.inputBase < 1 ||
      (context ? context.standard !== 'true-solar' || !Number.isSafeInteger(context.referenceTimestamp) || !Number.isFinite(new Date(context.referenceTimestamp).getTime()) || !Number.isFinite(context.longitude) || context.longitude < -180 || context.longitude > 180 || data.termReferenceTimestamp !== context.referenceTimestamp : data.termReferenceTimestamp !== undefined)) {
    throw snapshotTampered('金口诀结果缺少有效起课资料。');
  }
  if (data.method === 'random' && data.calculation.inputBase > 12) throw snapshotTampered('金口诀随机地分无效。');
  if (data.guiRenTable !== undefined && !isTianyiTable(data.guiRenTable)) {
    throw snapshotTampered('金口诀结果包含不支持的贵人起例。');
  }
  // Recalculate from the recorded ground branch, without reconstructing a random process.
  const settings: Settings = {
    method: data.method,
    ...(data.method === 'branch' ? { branch: data.diFenBranch as Settings['branch'] } : {}),
    ...(data.method === 'number' ? { number: data.calculation.inputBase } : {}),
    ...(data.guiRenTable ? { guiRenTable: data.guiRenTable } : {}),
    ...readNoblemanDayNightBasis(data),
    ...(context ? { timeStandard: 'true-solar', longitude: context.longitude } : {}),
  };
  const refTimestamp = context?.referenceTimestamp ?? data.timestamp;
  const fixedOutcome = data.method === 'random' ? data.calculation.inputBase : undefined;
  const rebuilt = await compute(new Date(refTimestamp), settings, fixedOutcome);
  const { pointSnapshotTime: _pointSnapshotTime, ...chart } = data;
  const saved = withoutCachedEvidence(chart as unknown as Record<string, unknown>);
  assertSavedSnapshotMatch(saved, withoutCachedEvidence(rebuilt as unknown as Record<string, unknown>), '金口诀课盘与起课时间或地分不一致。');
  return buildPrompt(rebuilt, question, options, now);
}
