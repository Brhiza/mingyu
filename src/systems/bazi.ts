import { natalPromptFacts } from './shared/natal-age';
import { formatDecadalAgeRange } from './bazi/decadal-window';
import type { PromptMeta } from '../prompt/prompt-meta';
import { pillarPositions as positions } from './bazi/pillar-labels';
import { parseIsoTimestamp } from './shared/fixed-offset-time';
import { type FortuneTimingMode, type FortuneTimingOptions } from '../router-model/fortune-timing-provider';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { RuntimeContext } from '../core/runtime-context';
import { buildPatternRelations } from './bazi/pattern-relations';
import { calculateBaziIndependentData, type BaziData as Data, type BaziInput as Input, type BaziSource as Source } from './bazi/data';
import { getBaziDynamicTriggers, renderBaziPrompt } from './bazi/render';

type Options = Input['prompt'];

export { calculateBaziIndependentData, calculateBaziNatalFacts } from './bazi/data';
export { BAZI_COMPACT_TIMING_HEADING, renderBaziCompactTiming, selectBaziNatalClassics } from './bazi/render';

export function buildBaziPromptMeta(data: Data, fallbackReferenceTime?: string, scope?: NonNullable<Options>['scope']): PromptMeta {
  const refTimeStr = data.input.referenceTime ?? fallbackReferenceTime;
  const reference = parseIsoTimestamp(refTimeStr ?? '');
  const hasNoGenderTiming = !data.fortune && data.chart && reference >= data.chart.basis.utcTimestamp;
  const approximate = data.unknown && data.input.gender && !(reference < data.unknown.segments.at(-1)!.endTimestamp - 1000);
  return {
    ...natalPromptFacts(refTimeStr, data.input.birth ?? data.input.birthRange, data.chart?.basis.utcTimestamp, data.unknown?.segments),
    uncertainTime: (data.unknown?.segments.length ?? 0) > 1,
    hasTiming: scope !== 'natal' && Boolean(data.located || data.fortune || approximate || hasNoGenderTiming || ('timeline' in data && data.timeline) || ('dailyRange' in data && data.dailyRange)),
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}

export async function baziIndependentWithRelations(input: Input, context?: RuntimeContext, savedCurrentTime?: string, { timingMode }: FortuneTimingOptions = {}) {
  const data = await calculateBaziIndependentData(input, context, savedCurrentTime);
  return renderBaziResultWithRelations(input, data, context, savedCurrentTime, timingMode);
}

export async function renderBaziResultWithRelations(input: Input, data: Data, context?: RuntimeContext, savedCurrentTime?: string,
  timingMode?: FortuneTimingMode, natalRelations?: ReturnType<typeof buildPatternRelations>) {
  const promptMeta = buildBaziPromptMeta(data, input.currentTime ?? savedCurrentTime, timingMode === 'natal' ? 'natal' : input.prompt?.scope);
  if (!data.chart) {
    const approx = data.unknown!.approximateFortune;
    return {
      baziResult: {
        data,
        summary: {
          title: '八字出生时段',
          tags: [data.input.birthRange ? '指定出生范围' : data.unknown!.source.shichen ? '指定时辰' : '未知时辰', `${data.unknown!.segments.length} 个候选时段`],
          lines: [
            '候选时段不能当作已确定的出生时间。',
            approx
              ? `未计算精确起运；区间参考起运约 ${formatDecadalAgeRange(approx)}（十二步大运干支已定）。`
              : '未计算精确起运。',
          ],
        },
        prompt: await renderBaziPrompt(data, input.question, input.prompt, context, undefined, input.currentTime ?? savedCurrentTime, timingMode),
        promptMeta,
      },
      patternRelations: undefined,
    };
  }
  // Keep the chart data consumed and compared by 命录 and 合参 on its existing contract.
  const dynamicTriggers = getBaziDynamicTriggers(data, input.rules);
  const patternRelations = natalRelations ?? buildPatternRelations(data.chart);
  return {
    baziResult: {
      data,
      ...(dynamicTriggers ? { dynamicTriggers } : {}),
      summary: {
        title: '八字命盘',
        tags: positions.map((position) => data.chart.pillars[position].ganZhi),
        lines: [data.chart.basis.precision === 'shichen' ? '时辰使用中点，不能代表整个时段。' : '已按明确出生时分秒排盘。', data.fortune ? '已计算十二步大运。' : '未计算大运。', data.located ? '已定位指定时刻岁运。' : '未指定岁运时刻。'],
      },
      prompt: await renderBaziPrompt(data, input.question, input.prompt, context, dynamicTriggers, input.currentTime ?? savedCurrentTime, timingMode, patternRelations),
      promptMeta,
    },
    patternRelations,
  };
}

export async function baziIndependent(input: Input, context?: RuntimeContext, savedCurrentTime?: string, options?: FortuneTimingOptions) {
  return (await baziIndependentWithRelations(input, context, savedCurrentTime, options)).baziResult;
}

export async function promptForBaziIndependent(data: unknown, input: Source, question: string, options: Options, context?: RuntimeContext, savedCurrentTime?: string, referenceTime = savedCurrentTime, timingMode?: FortuneTimingMode) {
  const expected = await calculateBaziIndependentData(input, context, savedCurrentTime);
  assertSavedSnapshotMatch(data, expected, '八字预览结果与出生资料或岁运时刻不一致，请重新排盘。');
  const prompt = await renderBaziPrompt(expected, question, options, context, getBaziDynamicTriggers(expected, input.rules), referenceTime, timingMode);
  return { ...prompt, promptMeta: buildBaziPromptMeta(expected, referenceTime ?? savedCurrentTime, timingMode === 'natal' ? 'natal' : options?.scope) };
}
