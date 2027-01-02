import tables from './meihua/data/prompt-data.json';
import { formatSections } from './shared/declarative';
import { makeSnapshotTimeBasis } from '../prompt/reprompt/snapshot-verifier';
import type { z } from 'zod';
import { divinationLunarDayTimestamp, effectiveDivinationTimestamp } from './shared/divination-clock';
import { generateMeihuaChart } from './meihua/chart';
import { analyzeMeihuaEvidence } from './meihua/evidence';
import type { meihuaInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import type { MeihuaSettings } from './meihua/types';
import { assertSavedSnapshotMatch, snapshotTampered } from '../core/snapshot-verify';
import { beijingLunarDateDiscrepancy } from './birth-time';
import { formatSchoolGuidance, resolvePromptSelection } from '../prompt/prompt-selection';
import { formatSchoolAlgorithmSection } from './school-algorithms/format';
import { evaluateMeihuaSchoolAlgorithms } from './school-algorithms/meihua';
import { selectMeihuaClassics } from './classics/meihua';
import {
  formatClassicExcerpts,
  formatReferenceClassics,
  type ReferenceClassicEntry,
} from './classics/types';
import { ensureYilinLoaded } from './classics/yilin';
import reference from './meihua-reference.json';
import { digestMeihua } from './situation-digest/meihua';
import type { DigestRecord } from './situation-digest/types';
import {
  buildMeihuaExtendedImagery,
  buildMeihuaPatternRelations,
  consolidateMeihuaTiming,
} from './meihua/pattern-relations';
import { buildMeihuaTopicFocusBlock } from './meihua/topic-focus';
export { buildMeihuaPatternRelations, consolidateMeihuaTiming } from './meihua/pattern-relations';

type Input = z.infer<typeof meihuaInput>;
type Options = Input['prompt'];

type MeihuaData = ReturnType<typeof generateMeihuaChart>;
type Evidence = ReturnType<typeof analyzeMeihuaEvidence>;

async function buildPrompt(data: MeihuaData, evidence: Evidence, question: string, options: Options, _now: string, context?: RuntimeContext, includeQuestion = true) {
  const selection = resolvePromptSelection('meihua', options);
  const schools = formatSchoolGuidance(options?.schools, reference.schools, {
    multiNote: tables.promptText.multiSchool,
  });
  const schoolAlgorithmsText = formatSchoolAlgorithmSection(evaluateMeihuaSchoolAlgorithms({ ...data, evidenceAnalysis: evidence }, options?.schools));
  const classics = options?.includeClassics
    ? formatReferenceClassics(
        reference.classics as readonly ReferenceClassicEntry[],
        (entry) => {
          if (entry.id === 'meihua-trigger-and-numbering') {
            const matched = Boolean(
              data.calculation.methodKey && data.calculation.methodKey !== 'random',
            );
            return {
              matched,
              matchedCondition: `本次采用传统触机/取数起卦（${data.calculation.method}），非程序随机起卦`,
            };
          }
          if (entry.id === 'meihua-body-use') {
            const matched = Boolean(
              data.tiGua?.name
                && data.yongGua?.name
                && data.interName
                && data.changedName
                && data.analysis?.tiYongRaw,
            );
            return {
              matched,
              matchedCondition: `体卦${data.tiGua.name}、用卦${data.yongGua.name}，主互变（${data.originalName}→${data.interName}→${data.changedName}）及体用生克（${data.analysis.tiYongRaw}）已定`,
            };
          }
          return false;
        },
        '经典依据',
      )
    : '';
  let zhouyi = '';
  let zhouyiEdition: Awaited<ReturnType<(typeof import('./zhouyi-text'))['ensureZhouyiLoaded']>> | undefined;
  let yilinEntries: Awaited<ReturnType<typeof ensureYilinLoaded>> | undefined;
  if (options?.includeClassics) {
    const zhouyiMod = await import('./zhouyi-text');
    [zhouyiEdition, yilinEntries] = await Promise.all([
      zhouyiMod.ensureZhouyiLoaded(context?.staticDataset),
      ensureYilinLoaded(context?.staticDataset),
    ]);
    zhouyi = zhouyiMod.hexagramClassics(data.originalName, data.changedName, [data.movingYao.position], zhouyiEdition.hexagrams);
  }
  const { supportCount: supportPartyCount, drainCount: drainPartyCount } = data.analysis.timelineTrend.balance;
  const classicExcerpts = options?.includeClassics
    ? formatClassicExcerpts(
        selectMeihuaClassics({
          trigrams: [data.tiGua.name, data.yongGua.name, data.changedHexagram.upper, data.changedHexagram.lower],
          relation: data.analysis.tiYongRelation,
          changedRelation: data.analysis.changedTiYongRelation,
          tiSeasonState: data.analysis.tiSeasonState,
          supportPartyCount,
          drainPartyCount,
          schools: options.schools?.map((s) => reference.schools[s]?.label ?? s),
          originalHexagram: data.originalName,
          changedHexagram: data.changedName,
          zhouyiEdition,
          yilinEntries,
        }),
        '典籍片段',
        { showEmptyNote: true },
      )
    : '';
  const { timeContext } = data;
  const effectiveTs = effectiveDivinationTimestamp(data);
  const clockStr = new Date(effectiveTs + 480 * 60_000).toISOString().slice(0, 19).replace('T', ' ');
  const lateZiNote = data.calculation.ziHourMode === '00:00' && clockStr.slice(11, 13) === '23'
    ? '，晚子日柱取当日、时干取次日' : '';
  const timeStandardNote = timeContext ? `真太阳时(经度${timeContext.longitude}°)` : '北京时间';
  const digestLines = digestMeihua({ ...data, evidenceAnalysis: evidence } as unknown as DigestRecord);
  const discrepancy = lunarWarning(data);
  const calcSource = [
    data.calculation.number !== undefined ? `报数(${data.calculation.number})` : '',
    data.calculation.soundCount !== undefined ? `声数${data.calculation.soundCount}` : '',
    data.calculation.characterText ? `文字「${data.calculation.characterText}」` : '',
    data.calculation.characterCount === 1 ? data.calculation.characterRule : '',
    // 同一组报数、声数、方位或分字取法均以盘面已存的推导为准。
    evidence.calculationFacts.find(line => /^(?:数字取数|声音取数|方位取象|字数取数)：/u.test(line)),
    data.calculation.methodKey === 'number' ? '下卦取时支序，动爻取合计数' : '',
    data.calculation.methodKey === 'sound' ? '下卦与动爻均取合计数' : '',
  ].filter(Boolean).join('；');
  const patternRelations = buildMeihuaPatternRelations(data)
    .split('\n')
    .filter((line) => !line.startsWith('- 三阶段体用轨迹：'));
  const timingSummary = consolidateMeihuaTiming(data, evidence, question);
  const stageLines = evidence.stages.map((item) =>
    options?.includeClassics
      ? item.promptText
      : item.promptText.replace(/；原动爻在[^）]+/, ''),
  );
  const counterLines = evidence.counterEvidenceFacts
    .filter((item) => item.type !== '体用关系限制' && item.type !== '体卦月令限制')
    .map((item) => item.promptText);
  const lunarTimeMeta = data.calculation.methodKey === 'time' && data.calculation.month && data.calculation.day && data.calculation.timeZhi
    ? (() => {
        const base = (data.calculation.yearZhiIndex ?? 0) + data.calculation.month! + data.calculation.day!;
        const total = base + (data.calculation.timeZhiIndex ?? 0);
        return `农历${data.calculation.isLeapMonth ? '闰' : ''}${data.calculation.month}月${data.calculation.day}日 ${data.calculation.timeZhi}时；农历年支${data.calculation.yearZhi}取${data.calculation.yearZhiIndex}${data.calculation.isLeapMonth ? '，闰月沿用本月数' : ''}；和数${base}/起卦总数${total}`;
      })()
    : '';
  const extraCastParts = [lunarTimeMeta, calcSource].filter(Boolean).join('；');
  const castBasis = `起卦依据：${data.calculation.method}（上卦数${data.calculation.upperTrigramIndex ?? '?'}、下卦数${data.calculation.lowerTrigramIndex ?? '?'}、第${data.movingYao.position}爻动）${extraCastParts ? `；${extraCastParts}` : ''}`;
  const transitionLine = evidence.transitionFacts.length === 2 && evidence.transitionFacts.every((item) => item.status === '连续')
    ? `主卦${evidence.transitionFacts[0]!.fromRelation} → 互卦${evidence.transitionFacts[0]!.toRelation} → 变卦${evidence.transitionFacts[1]!.toRelation}`
    : evidence.transitionFacts.map((item) => item.promptText).join('；');
  const sections = [
    formatSections([{ title: '局势要点', lines: digestLines }]),
    `【时间】\n起卦：${clockStr}（${timeStandardNote}，${data.calculation.ziHourMode} 换日${lateZiNote}）；干支：${[data.ganzhi.year, data.ganzhi.month, data.ganzhi.day, data.ganzhi.hour].join(' ')}`,
    discrepancy ? `【历法差异】\n${discrepancy}` : '',
    `【取数与卦象】\n${castBasis}\n${evidence.hexagramStructureFacts.map((item) => item.promptText).join('；')}\n逐爻：${evidence.yaoStructureFacts.map((item) => (options?.includeClassics ? item.promptText : item.promptText.replace(/爻([阴阳])\(([^)]+)\)/u, '$1$2'))).join(' ')}`,
    `【体用与阶段】\n${stageLines.join('\n')}\n演变：${transitionLine}\n${patternRelations.join('\n')}\n${buildMeihuaExtendedImagery(data, options?.includeClassics, question, selection?.focusTopic)}`,
    buildMeihuaTopicFocusBlock(data, question, selection?.focusTopic),
    counterLines.length ? `【反证】\n${counterLines.join('；')}` : '',
    timingSummary ? `【应期条件】\n${timingSummary}` : '',
    options?.includeClassics && evidence.traditionalFacts.length ? `【卦爻辞辅助资料】\n${evidence.traditionalFacts.map((item) => `${item.promptText}${item.originalText && !item.promptText.includes(item.originalText) ? `；原文：${item.originalText}` : ''}`).join('；')}` : '',
    selection ? `【解读选择】\n${selection.section}` : '',
    schools,
    schoolAlgorithmsText,
    classics,
    zhouyi ? `【周易彖象资料】\n${zhouyi}` : '',
    classicExcerpts,
    includeQuestion ? `【问题】\n${question}` : '',
  ].filter(Boolean);
  const user = sections.join('\n\n');
  return { text: user };
}

function lunarWarning(data: MeihuaData) {
  return beijingLunarDateDiscrepancy(divinationLunarDayTimestamp(effectiveDivinationTimestamp(data), data.calculation.ziHourMode ?? '23:00'));
}

function reconstruct(data: MeihuaData & { evidenceAnalysis?: unknown; pointSnapshotTime?: unknown }): MeihuaData {
  if (!data || !Number.isSafeInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime()) || !data.calculation || data.calculation.timezoneOffsetMinutes !== 480) {
    throw snapshotTampered('梅花结果缺少有效的北京时间和起卦资料。');
  }
  const c = data.calculation;
  if (c.ziHourMode !== '23:00' && c.ziHourMode !== '00:00') {
    throw snapshotTampered('梅花换日口径无效。');
  }
  if (!c.methodKey || !['time', 'number', 'sound', 'character', 'direction', 'random'].includes(c.methodKey)) {
    throw snapshotTampered('梅花结果缺少有效起卦方式。');
  }
  const settings: MeihuaSettings = {
    method: c.methodKey,
    ziHourMode: c.ziHourMode,
    ...(c.number === undefined ? {} : { number: c.number }),
    ...(c.soundCount === undefined ? {} : { soundCount: c.soundCount }),
    ...(c.characterText === undefined ? {} : { characterText: c.characterText }),
    ...(c.characterCount === undefined ? {} : { characterCount: c.characterCount }),
    ...(c.characterTones === undefined ? {} : { characterTones: c.characterTones }),
    ...(c.characterStrokeCounts === undefined ? {} : { characterStrokeCounts: c.characterStrokeCounts }),
    ...(c.characterLeftStrokes === undefined ? {} : { characterLeftStrokes: c.characterLeftStrokes }),
    ...(c.characterRightStrokes === undefined ? {} : { characterRightStrokes: c.characterRightStrokes }),
    ...(c.direction === undefined ? {} : { direction: c.direction }),
    ...(c.objectType === undefined ? {} : { objectType: c.objectType }),
    ...(c.timeStandard === 'true-solar' && typeof c.longitude === 'number'
      ? { timeStandard: 'true-solar' as const, longitude: c.longitude }
      : {}),
  };
  const savedRandom = settings.method === 'random' ? {
    upperTrigramIndex: c.upperTrigramIndex!, lowerTrigramIndex: c.lowerTrigramIndex!, movingYaoIndex: c.movingYaoIndex!,
  } : undefined;
  const rebuilt = generateMeihuaChart(new Date(data.timestamp), settings, savedRandom);
  const { evidenceAnalysis: _cached, pointSnapshotTime: _pointSnapshotTime, ...saved } = data;
  assertSavedSnapshotMatch(saved, rebuilt, '梅花卦盘与起卦资料不一致。');
  return rebuilt;
}

export { generateMeihuaChart, analyzeMeihuaEvidence, buildPrompt as buildMeihuaPrompt };
export type { MeihuaData };

export async function meihua(input: Input, now: string, context?: RuntimeContext) {
  if (input.range) return (await import('./meihua-range')).calculateMeihuaRange(input, now, context);
  const data = generateMeihuaChart(new Date(input.divinationTime ?? now), input.meihua);
  const evidenceAnalysis = analyzeMeihuaEvidence(data);
  const discrepancy = lunarWarning(data);
  return {
    timeBasis: makeSnapshotTimeBasis(now, input.divinationTime, '起盘时间无效。').timeBasis,
    data: { ...data, evidenceAnalysis },
    summary: { title: '梅花易数起卦结果', tags: [`主卦：${data.originalName}`, `互卦：${data.interName}`, `变卦：${data.changedName}`], lines: [...evidenceAnalysis.stages.map((item) => item.promptText), ...(discrepancy ? [discrepancy] : [])] },
    prompt: await buildPrompt(data, evidenceAnalysis, input.question, input.prompt, now, context),
  };
}

export function promptForMeihua(value: unknown, question: string, options: Options, now: string, context?: RuntimeContext) {
  const rebuilt = reconstruct((value && typeof value === 'object' ? value : {}) as MeihuaData);
  return buildPrompt(rebuilt, analyzeMeihuaEvidence(rebuilt), question, options, now, context);
}
