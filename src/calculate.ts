import { resolveFortuneTimingMode, type FortuneTimingOptions } from './router-model/fortune-timing-provider';
import type { z } from 'zod';
import { unsupportedMethod } from './core/domain-error-base';
import { normalizeOutputLanguage } from './core/output-language';
import { finalizeMethodPrompt } from './prompt/prompt-finalize';
import type { PromptMeta } from './prompt/prompt-meta';
import { isRebuildMethod } from './core/method-capabilities';
import { nowWholeSecondIso } from './core/whole-second-iso';
import { inputSchemas, methodIds, type Method } from './schemas/index';
import type { RuntimeContext } from './core/runtime-context';
import { savePointSnapshotTime } from './prompt/reprompt/snapshot-verifier';
import {
  recordFreshRemoteSnapshot, type CompactableCalculationResult,
} from './core/snapshot-envelope';
import { isRemoteSnapshotContext } from './core/worker-budget';
import type { RandomDivinationExecutor, RandomDivinationMethod } from './systems/random-divination';

type Calculator<I, R> = (input: I, currentTime: string, context?: RuntimeContext, options?: FortuneTimingOptions) => Promise<R>;
type Calculators = {
  [M in Method]: Calculator<z.output<(typeof inputSchemas)[M]>, object> & {
    preload: () => Promise<unknown>;
  };
};

function lazyCalculator<I, M, R>(
  load: () => Promise<M>,
  run: (module: M, input: I, now: string, context?: RuntimeContext, options?: FortuneTimingOptions) => R,
) {
  return Object.assign(
    async (input: I, now: string, context?: RuntimeContext, options?: FortuneTimingOptions) => {
      const module = await load();
      context?.signal?.throwIfAborted();
      return run(module, input, now, context, options);
    },
    { preload: load },
  );
}

const loadHuangjiChart = () => import('./systems/huangji-chart');

// CLI 精简包会用占位函数替换此表中未启用的方法。
const calculators = {
  instant: lazyCalculator(() => import('./systems/instant'), (module, input, now, context) => module.instant(input, now, context)),
  'random-divination': lazyCalculator(() => import('./systems/random-divination'), (module, input, now, context) =>
    module.randomDivination(input, now, context, calculateRandomCandidate)),
  calendar: lazyCalculator(() => import('./systems/calendar-tool'), (module, input) => module.calendarTool(input)),
  zhouyi: lazyCalculator(() => import('./systems/zhouyi'), (module, input, _now, context) => module.zhouyi(input, context)),
  'number-energy': lazyCalculator(() => import('./systems/number-energy'), (module, input) => module.numberEnergy(input)),
  'character-query': lazyCalculator(() => import('./systems/character-query'), (module, input, _now, context) => module.characterQuery(input, context?.characterShard, context?.characterIndex)),
  'chinese-name': lazyCalculator(() => import('./systems/chinese-name'), (module, input, _now, context) => module.chineseName(input, context?.characterShard, context?.characterIndex, context?.staticDataset)),
  'chinese-naming': lazyCalculator(() => import('./systems/chinese-naming'), (module, input, _now, context) => module.chineseNaming(input, context?.characterShard, context?.characterIndex, context?.staticDataset)),
  'bazi-reverse': lazyCalculator(() => import('./systems/bazi-reverse'), (module, input) => module.baziReverse(input)),
  tarot: lazyCalculator(() => import('./systems/tarot'), (module, input, now) => module.calculateTarot(input, now)),
  lenormand: lazyCalculator(() => import('./systems/lenormand'), (module, input, now) => module.calculateLenormand(input, now)),
  xiaoliuren: lazyCalculator(() => import('./systems/xiaoliuren'), async (module, input, now) =>
    input.range ? (await import('./systems/xiaoliuren-range')).calculateXiaoliurenRange(input, now) : module.calculateXiaoliuren(input, now)),
  ssgw: lazyCalculator(() => import('./systems/ssgw'), (module, input, now, context) => module.calculateSsgw(input, now, undefined, context?.staticDataset)),
  'sanshan-shengbei': lazyCalculator(() => import('./systems/sanshan-shengbei'), (module, input, now) => module.calculateSanshanShengbei(input, now)),
  zhuge: lazyCalculator(() => import('./systems/zhuge'), (module, input, now, context) => module.calculateZhuge(input, now, undefined, context?.staticDataset)),
  runes: lazyCalculator(() => import('./systems/runes'), (module, input, now) => module.runes(input, now)),
  'ziwei-cards': lazyCalculator(() => import('./systems/ziwei-cards'), (module, input, now) => module.ziweiCards(input, now)),
  yapai: lazyCalculator(() => import('./systems/yapai'), (module, input, now) => module.yapai(input, now)),
  horary: lazyCalculator(() => import('./systems/horary'), (module, input, now) => module.horary(input, now)),
  'wuyun-liuqi': lazyCalculator(() => import('./systems/wuyun'), (module, input, now) => module.wuyun(input, now)),
  'huangji-jingshi': Object.assign(
    async (input: z.output<typeof inputSchemas['huangji-jingshi']>, now: string) => input.huangji.mode === 'reference'
      ? (await import('./systems/huangji-tables')).huangjiReference({ ...input, huangji: input.huangji }, now)
      : (await loadHuangjiChart()).huangjiChart({ ...input, huangji: input.huangji }, now),
    { preload: loadHuangjiChart },
  ),
  jinkoujue: lazyCalculator(() => import('./systems/jinkoujue'), (module, input, now) => module.jinkoujue(input, now)),
  liuren: lazyCalculator(() => import('./systems/liuren'), (module, input, now) => module.liuren(input, now)),
  meihua: lazyCalculator(() => import('./systems/meihua'), (module, input, now, context) => module.meihua(input, now, context)),
  liuyao: lazyCalculator(() => import('./systems/liuyao'), (module, input, now, context) => module.liuyao(input, now, context)),
  taiyi: lazyCalculator(() => import('./systems/taiyi'), (module, input, now) => module.taiyi(input, now)),
  qimen: lazyCalculator(() => import('./systems/qimen'), (module, input, now) => module.qimen(input, now)),
  'qimen-lifetime': lazyCalculator(() => import('./systems/qimen-lifetime'), (module, input, now, _context, options) => module.qimenLifetime(input, now, options)),
  'bazi': lazyCalculator(() => import('./systems/bazi'), (module, input, now, context, options) => module.baziIndependent(input, context, now, options)),
  'bazi-synastry': lazyCalculator(() => import('./systems/bazi-synastry'), (module, input, now, context) => module.baziSynastryIndependent(input, context, now)),
  bazhai: lazyCalculator(() => import('./systems/bazhai'), (module, input) => module.bazhai(input)),
  xuankong: lazyCalculator(() => import('./systems/xuankong'), (module, input) => module.xuankong(input)),
  residential: lazyCalculator(() => import('./systems/residential'), (module, input) => module.residential(input)),
  almanac: lazyCalculator(() => import('./systems/almanac'), (module, input, _now, context) => module.almanac(input, context)),
  qizheng: lazyCalculator(() => import('./systems/qizheng'), (module, input, now, context, options) => module.qizheng({ ...input, currentTime: now }, context, options)),
  'qizheng-range': lazyCalculator(() => import('./systems/qizheng-range'), (module, input, now, context, options) => module.qizhengRange({ ...input, currentTime: now }, context, options)),
  'ziwei': lazyCalculator(() => import('./systems/ziwei'), (module, input, now, _context, options) => module.ziweiIndependent(input, now, options)),
  'ziwei-synastry': lazyCalculator(() => import('./systems/ziwei-synastry'), (module, input, now, context) => module.ziweiSynastryIndependent(input, context, now)),
  'bazi-ziwei': lazyCalculator(() => import('./systems/bazi-ziwei'), (module, input, now, context) => module.baziZiweiIndependent(input, context, now)),
  'astrolabe': lazyCalculator(() => import('./systems/astrolabe'), (module, input, now, context, options) => module.astrolabeIndependent({ ...input, currentTime: now }, context, options)),
  'astrolabe-synastry': lazyCalculator(() => import('./systems/astrolabe-synastry'), (module, input, now, context) => module.astrolabeSynastryIndependent(input, context, now)),
  'astrolabe-range': lazyCalculator(() => import('./systems/astrolabe-range'), (module, input, now, context, options) => module.astrolabeRange({ ...input, currentTime: now }, context, options)),
  vedic: lazyCalculator(() => import('./systems/vedic'), (module, input, now) => module.vedic(input, now)),
  suyao: lazyCalculator(() => import('./systems/suyao'), (module, input, now) => module.suyao(input, now)),
  'human-design': lazyCalculator(() => import('./systems/human-design'), (module, input, now) => module.humanDesign(input, now)),
  maya: lazyCalculator(() => import('./systems/maya'), (module, input, now) => module.maya(input, now)),
  minglu: lazyCalculator(() => import('./systems/minglu'), (module, input, now, context, options) => module.minglu({ ...input, currentTime: now }, context, options)),
  fortune: lazyCalculator(() => import('./systems/fortune'), (module, input, now, context) => module.fortune({ ...input, currentTime: now }, context)),
} satisfies Calculators;

export function preloadMethodCalculator(method: Method): Promise<unknown> {
  if (!Object.hasOwn(calculators, method)) return Promise.resolve();
  return calculators[method].preload?.() ?? Promise.resolve();
}

type Calculation = Awaited<ReturnType<(typeof calculators)[Method]>>;
type ValidatedInput<M extends Method = Method> = z.output<(typeof inputSchemas)[M]>;

/** 48 项术数排盘返回完整信封类型映射（仅编译期类型推导，零运行时代价）。 */
export type MethodCalculationMap = {
  [M in Method]: Awaited<ReturnType<(typeof calculators)[M]>>;
};

/** 48 项术数核心盘面 data（或原生结构）类型映射（仅编译期类型推导）。 */
export type MethodDataMap = {
  [M in Method]: MethodCalculationMap[M] extends { data: infer D } ? D : MethodCalculationMap[M];
};

// promptMeta 仅供内部渲染。公开结果保留对应术数的盘面、摘要和预览字段。
type CalculationResult<M extends Method> = CompactableCalculationResult
  & Omit<MethodCalculationMap[M], 'prompt' | 'promptMeta'>
  & { method: M };

export async function calculate<M extends Method>(method: M, value: unknown, context?: RuntimeContext, options?: FortuneTimingOptions) {
  const timingMode = resolveFortuneTimingMode(options?.timingMode);
  if (!methodIds.includes(method)) throw unsupportedMethod(`暂不支持术数：${method}`);
  const result = await calculateResult(method, inputSchemas[method].parse(value), context, true, { timingMode });
  if (isRebuildMethod(method) && isRemoteSnapshotContext(context)) {
    recordFreshRemoteSnapshot(result, context, method === 'minglu' && timingMode !== 'auto' ? timingMode : undefined);
  }
  return result;
}

/** Internal entry for inputs parsed by the service or the rebuild recipe verifier. */
export function calculateValidated<M extends Method>(method: M, input: ValidatedInput<NoInfer<M>>, context?: RuntimeContext, options?: FortuneTimingOptions) {
  return calculateResult(method, input, context, true, { timingMode: resolveFortuneTimingMode(options?.timingMode) });
}

const rawCandidatePromptMeta = new WeakMap<object, PromptMeta>();

function extractNestedCandidatePromptMeta(data: unknown): PromptMeta | undefined {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return undefined;
  const nested = (data as { result?: unknown }).result;
  if (!nested || typeof nested !== 'object' || Array.isArray(nested)) return undefined;
  const nestedData = (nested as { data?: unknown }).data;
  if (!nestedData || typeof nestedData !== 'object') return undefined;
  const meta = rawCandidatePromptMeta.get(nestedData);
  if (meta !== undefined) rawCandidatePromptMeta.delete(nestedData);
  return meta;
}

function calculateRandomCandidate(method: RandomDivinationMethod, value: unknown, context?: RuntimeContext): ReturnType<RandomDivinationExecutor> {
  // Every random candidate returns a raw prompt with text.
  return calculateResult(method, inputSchemas[method].parse(value), context, false) as ReturnType<RandomDivinationExecutor>;
}

async function calculateResult<M extends Method>(method: M, input: ValidatedInput, context: RuntimeContext | undefined, finalize: boolean, options?: FortuneTimingOptions) {
  const currentTime = input.currentTime ?? nowWholeSecondIso();
  const rawOutputLanguage = 'outputLanguage' in input && typeof input.outputLanguage === 'string'
    ? input.outputLanguage
    : undefined;
  const requestedOutputLanguage = normalizeOutputLanguage(rawOutputLanguage);
  const calcInput = rawOutputLanguage !== undefined
    ? (() => {
        const { outputLanguage: _ol, ...rest } = input as typeof input & { outputLanguage?: string };
        return rest as typeof input;
      })()
    : input;
  const savedOptions = 'prompt' in calcInput && calcInput.prompt !== undefined ? { promptOptions: calcInput.prompt } : {};
  // Each entry point pairs the parsed input with its method; the dynamic lookup cannot express that relation.
  const calculator = calculators[method] as Calculator<typeof input, Calculation>;
  const rawResult = await calculator(calcInput, currentTime, context, options);
  context?.signal?.throwIfAborted();
  let explicitPromptMeta: PromptMeta | undefined;
  let result = rawResult;
  if ('promptMeta' in rawResult) {
    const { promptMeta, ...rest } = rawResult as Calculation & { promptMeta?: PromptMeta };
    explicitPromptMeta = promptMeta;
    result = rest as Calculation;
  }
  const resultData = 'data' in result ? result.data : undefined;
  if (!finalize && explicitPromptMeta !== undefined && resultData && typeof resultData === 'object') {
    rawCandidatePromptMeta.set(resultData, explicitPromptMeta);
  }
  const question = 'question' in calcInput && typeof calcInput.question === 'string' ? calcInput.question : '';
  const selectedMethod = method === 'random-divination' && resultData &&
    typeof resultData === 'object' && 'selectedMethod' in resultData ? resultData.selectedMethod : undefined;
  const effectivePromptMeta = explicitPromptMeta
    ?? (method === 'random-divination' ? extractNestedCandidatePromptMeta(resultData) : undefined);
  const rawPromptInput = 'prompt' in calcInput ? calcInput.prompt : undefined;
  const enriched =
    finalize && 'prompt' in result && result.prompt && typeof result.prompt === 'object'
      ? {
          ...result,
          prompt: finalizeMethodPrompt(method, result.prompt as { text?: string }, {
            question,
            inputSource: calcInput,
            selectedMethod,
            promptOptions: rawPromptInput,
            outputLanguage: requestedOutputLanguage,
            ...(effectivePromptMeta !== undefined ? { promptMeta: effectivePromptMeta } : {}),
            context,
          }).prompt,
        }
      : result;
  const response = {
    version: '2.0.0',
    method,
    currentTime,
    ...enriched,
    ...savePointSnapshotTime(method, enriched, currentTime, calcInput),
    ...(method === 'minglu' ? { snapshotQuestion: question } : {}),
    ...savedOptions,
    ...(requestedOutputLanguage ? { outputLanguage: requestedOutputLanguage } : {}),
  };
  return response as CalculationResult<M>;
}
