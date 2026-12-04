import { resolveFortuneTimingMode, type FortuneTimingOptions } from './router-model/fortune-timing-provider';
import { resolvePromptReferenceTime } from './prompt/prompt-reference-time';
import type { z } from 'zod';
import { normalizeOutputLanguage } from './core/output-language';
import { finalizePrompt } from './prompt/prompt-finalize';
import { inputSchemas, methodIds, randomDivinationMethods, type Method } from './schemas/index';
import type { RuntimeContext } from './core/runtime-context';
import { savePointSnapshotTime } from './prompt/reprompt/snapshot-verifier';
import type { CompactableCalculationResult } from './core/compact';
import { checkRemoteMingluCompactBudget, isRemoteSnapshotContext } from './core/worker-budget';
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
    async (input: I, now: string, context?: RuntimeContext, options?: FortuneTimingOptions) => run(await load(), input, now, context, options),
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
  xiaoliuren: lazyCalculator(() => import('./systems/xiaoliuren'), (module, input, now) => module.calculateXiaoliuren(input, now)),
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
  'bazi-synastry': lazyCalculator(() => import('./systems/bazi-synastry'), (module, input, _now, context) => module.baziSynastryIndependent(input, context)),
  bazhai: lazyCalculator(() => import('./systems/bazhai'), (module, input) => module.bazhai(input)),
  xuankong: lazyCalculator(() => import('./systems/xuankong'), (module, input) => module.xuankong(input)),
  residential: lazyCalculator(() => import('./systems/residential'), (module, input) => module.residential(input)),
  almanac: lazyCalculator(() => import('./systems/almanac'), (module, input, _now, context) => module.almanac(input, context)),
  qizheng: lazyCalculator(() => import('./systems/qizheng'), (module, input, now, context, options) => module.qizheng({ ...input, currentTime: now }, context, options)),
  'qizheng-range': lazyCalculator(() => import('./systems/qizheng-range'), (module, input, now, context, options) => module.qizhengRange({ ...input, currentTime: now }, context, options)),
  'ziwei': lazyCalculator(() => import('./systems/ziwei'), (module, input, now, _context, options) => module.ziweiIndependent(input, now, options)),
  'ziwei-synastry': lazyCalculator(() => import('./systems/ziwei-synastry'), (module, input, _now, context) => module.ziweiSynastryIndependent(input, context)),
  'bazi-ziwei': lazyCalculator(() => import('./systems/bazi-ziwei'), (module, input, _now, context) => module.baziZiweiIndependent(input, context)),
  'astrolabe': lazyCalculator(() => import('./systems/astrolabe'), (module, input, now, context, options) => module.astrolabeIndependent({ ...input, currentTime: now }, context, options)),
  'astrolabe-synastry': lazyCalculator(() => import('./systems/astrolabe-synastry'), (module, input, _now, context) => module.astrolabeSynastryIndependent(input, context)),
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

type RepromptEnvelope = Pick<CompactableCalculationResult, 'version' | 'method' | 'currentTime' | 'timeBasis'
  | 'pointTimeInput' | 'promptOptions' | 'outputLanguage' | 'snapshotQuestion'>;

export function buildRebuildDigestPayload(envelope: RepromptEnvelope, data: Record<string, unknown>) {
  return {
    version: envelope.version,
    method: envelope.method,
    currentTime: envelope.currentTime,
    timeBasis: envelope.timeBasis,
    pointTimeInput: envelope.pointTimeInput,
    promptOptions: envelope.promptOptions,
    outputLanguage: envelope.outputLanguage,
    snapshotQuestion: envelope.snapshotQuestion,
    data,
  };
}

export function repromptSnapshot(result: CompactableCalculationResult) {
  return buildRebuildDigestPayload(result, result.data);
}

const remoteResponse = Symbol('remoteResponse');
type RemoteResponseContext = RuntimeContext & { [remoteResponse]?: true };

/** Worker responses consume the calculation directly, before exposing it to callers. */
export function remoteResponseContext(context: RuntimeContext): RemoteResponseContext {
  return { ...context, [remoteResponse]: true };
}

const freshSnapshots = new WeakMap<object, { context: RuntimeContext; signature?: string }>();

export function takeFreshRemoteSnapshot(result: CompactableCalculationResult, context: RuntimeContext | undefined, signature: string) {
  const fresh = freshSnapshots.get(result);
  freshSnapshots.delete(result);
  if (!fresh || fresh.context !== context || (fresh.signature !== undefined && fresh.signature !== signature)) return false;
  // Full responses can avoid token compression and still serve these charts.
  if (result.method === 'minglu' && (context as RemoteResponseContext)[remoteResponse]) {
    checkRemoteMingluCompactBudget(result.data.input, result.promptOptions);
  }
  return true;
}

export async function calculate(method: Method, value: unknown, context?: RuntimeContext, options?: FortuneTimingOptions) {
  return calculateResult(method, value, context, true, { timingMode: resolveFortuneTimingMode(options?.timingMode) });
}

function calculateRandomCandidate(method: RandomDivinationMethod, value: unknown, context?: RuntimeContext): ReturnType<RandomDivinationExecutor> {
  // Every random candidate returns a raw prompt with text.
  return calculateResult(method, value, context, false) as ReturnType<RandomDivinationExecutor>;
}

async function calculateResult(method: Method, value: unknown, context: RuntimeContext | undefined, finalize: boolean, options?: FortuneTimingOptions) {
  if (!methodIds.includes(method)) throw new Error(`暂不支持术数：${method}`);
  const input = inputSchemas[method].parse(value);
  const currentTime = input.currentTime ?? new Date().toISOString();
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
  // 键和输入来自同一次 schema 查找；类型系统无法将动态索引关联到对应输入。
  const calculator = calculators[method] as Calculator<typeof input, Calculation>;
  const result = await calculator(calcInput, currentTime, context, options);
  const question = 'question' in calcInput && typeof calcInput.question === 'string' ? calcInput.question : '';
  const selectedMethod = method === 'random-divination' && 'data' in result && result.data &&
    typeof result.data === 'object' && 'selectedMethod' in result.data ? result.data.selectedMethod : undefined;
  const guidanceMethod = randomDivinationMethods.find((candidate) => candidate === selectedMethod) ?? method;
  const anchorRef = resolvePromptReferenceTime(method, calcInput, currentTime);
  const rawPromptInput = 'prompt' in calcInput ? calcInput.prompt : undefined;
  const enriched =
    finalize && 'prompt' in result && result.prompt && typeof result.prompt === 'object'
      ? {
          ...result,
          prompt: finalizePrompt(guidanceMethod, result.prompt as { text?: string }, {
            question, guidance: context?.promptGuidance, referenceTime: anchorRef,
            promptOptions: rawPromptInput, profile: context?.promptProfile,
            outputLanguage: requestedOutputLanguage,
          }),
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
  if ((method === 'bazi-ziwei' || method === 'minglu') && isRemoteSnapshotContext(context)
      && (!context.enabledMethods || context.enabledMethods.includes(method))) {
    // Direct responses stay inside the handler. Other callers can edit the result before compacting it.
    const signature = (context as RemoteResponseContext)[remoteResponse]
      ? undefined
      : JSON.stringify(repromptSnapshot(response as CompactableCalculationResult));
    freshSnapshots.set(response, { context, signature });
  }
  return response;
}
