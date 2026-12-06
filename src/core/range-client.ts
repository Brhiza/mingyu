import { finalizeMethodPrompt } from '../prompt/prompt-finalize';
import type { PromptMeta } from '../prompt/prompt-meta';
import type { FortuneTimingMode } from '../router-model/fortune-timing-provider';
import { inputError } from './domain-error-base';
import { sameJsonValue } from './json-value';
import type { RuntimeContext } from './runtime-context';

import { mergeRangeMetrics } from './range-metrics';
import { assertRangePage, type Branch, type RangeBranch, type RangeInput, type RangePage, type RangeSpec } from './range-page';
export { assertRangePage } from './range-page';
export { mergeRangeMetrics, validateBranchMetrics, validateRangeMetric, type RangeMetric } from './range-metrics';

type Page<B extends Branch> = { range: { totalSeconds: number; endIndex: number; nextCursor: number | null }; branches: B[] };
type Options = {
  signal?: AbortSignal;
  onProgress?: (completed: number, total: number) => void;
  yieldControl?: () => Promise<void>;
  context?: RuntimeContext;
  timingMode?: FortuneTimingMode;
};

function mergeBranch<B extends Branch>(first: B, second: B) {
  if (first.endIndex !== second.startIndex || first.fingerprint !== second.fingerprint) throw new Error('只有相邻的相同分支可以合并。');
  const keys = Object.keys(first.metrics).sort(), nextKeys = Object.keys(second.metrics).sort();
  if (!sameJsonValue(keys, nextKeys)) throw new Error('相邻分支的连续指标不一致。');
  first.metrics = mergeRangeMetrics(first.metrics, second.metrics);
  first.endIndex = second.endIndex; first.last = second.last;
}
async function collectRangePages<I extends { range: { cursor?: number } }, D extends Page<Branch>>(
  input: I, fetchPage: (input: I, signal?: AbortSignal) => Promise<D>,
  assertPage: (page: D, input: I, cursor: number) => void, options: Options = {},
) {
  if ((input.range.cursor ?? 0) !== 0) throw inputError('完整区间收集必须从游标 0 开始。', 'range.cursor');
  const branches = [] as D['branches'];
  let cursor = 0, lastPage: D;
  const checkCancelled = () => {
    if (options.signal?.aborted) throw new Error('出生范围收集已取消。');
  };
  while (true) {
    checkCancelled();
    const request = { ...input, range: { ...input.range, cursor } };
    const page = await fetchPage(request, options.signal);
    checkCancelled();
    assertPage(page, request, cursor);
    for (const item of page.branches) {
      const branch = structuredClone(item), last = branches.at(-1);
      if (last && last.endIndex === branch.startIndex && last.fingerprint === branch.fingerprint) mergeBranch(last, branch);
      else branches.push(branch);
    }
    lastPage = page;
    options.onProgress?.(page.range.endIndex, page.range.totalSeconds);
    if (page.range.nextCursor === null) break;
    cursor = page.range.nextCursor;
    if (options.yieldControl) await options.yieldControl();
  }
  return { lastPage, branches };
}

type RangeCollectorInput = RangeInput & { question: string; currentTime?: string; outputLanguage?: string; prompt?: unknown };

/** Collect a complete range and verify the consistency of its pages. */
export function createRangeCollector<
  M extends 'astrolabe-range' | 'qizheng-range',
  I extends RangeCollectorInput,
  C,
  D extends RangePage<I, RangeBranch<C>> & { limitation: string },
  P extends { text?: string },
>(spec: RangeSpec<I, C> & {
  method: M;
  schema: { parse(source: unknown): I };
  defaultPageSize: (input: I) => number;
  remotePageSize?: (input: I) => number;
  savedInput: (input: I) => D['input'];
  limitation: (input: I) => string;
  title: string;
  render: (data: D, question: string, prompt?: I['prompt'], referenceTime?: string, timingMode?: FortuneTimingMode) => P;
  promptMeta?: (data: D, input: I, timingMode?: FortuneTimingMode) => PromptMeta;
}) {
  return async (
    source: unknown,
    fetchPage: (input: I, signal?: AbortSignal) => Promise<D>,
    options: Options = {},
  ) => {
    const input = spec.schema.parse(source);
    const remotePageSize = spec.remotePageSize;
    let echoesDefaultPageSize: boolean | undefined;
    const { lastPage, branches } = await collectRangePages(input, fetchPage, (page, request, cursor) => {
      let defaultPageSize = spec.defaultPageSize(request);
      if (remotePageSize && request.range.pageSize === undefined) {
        const echoed = page?.input?.range?.pageSize !== undefined;
        echoesDefaultPageSize ??= echoed;
        if (echoed !== echoesDefaultPageSize) throw new Error('出生范围分页输入不一致。');
        if (echoed) defaultPageSize = remotePageSize(request);
      }
      assertRangePage(page, request, cursor, { ...spec, defaultPageSize });
    }, options);
    const data: D = {
      ...lastPage,
      input: spec.savedInput(input),
      range: { ...lastPage.range, startIndex: 0, endIndex: lastPage.range.totalSeconds, complete: true, merged: true, nextCursor: null },
      branches,
      limitation: spec.limitation(input),
    };
    const currentTime = input.currentTime ?? new Date().toISOString();
    const { prompt, outputLanguage } = finalizeMethodPrompt(
      spec.method,
      spec.render(data, input.question, input.prompt, currentTime, options.timingMode),
      {
        question: input.question,
        inputSource: input,
        referenceFallbackTime: currentTime,
        promptOptions: input.prompt,
        outputLanguage: input.outputLanguage,
        ...(spec.promptMeta ? { promptMeta: spec.promptMeta(data, input, options.timingMode) } : {}),
        context: options.context,
      },
    );
    return {
      version: '2.0.0',
      method: spec.method,
      currentTime,
      data,
      summary: { title: spec.title, lines: [`完整覆盖 ${data.range.totalSeconds} 秒`, `连续分支：${branches.length}`] },
      prompt,
      ...(input.prompt ? { promptOptions: input.prompt } : {}),
      ...(outputLanguage ? { outputLanguage } : {}),
    };
  };
}
