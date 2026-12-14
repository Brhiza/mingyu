import { z } from 'zod';
import { checkPointClock, embeddedInputSchema, pointClockCondition, snapshotDataSchemas, whenMethod } from '../prompt/reprompt/contract';
import { randomDivinationMethods } from '../core/random-methods';
import { methodEnglishLabels, methodIds, methodLabels, type Method, type MethodWithClassics, type MethodWithoutPromptOptions } from '../method-meta';
import { isoTime, outputLanguage, requiredQuestion } from './shared';
import { zhouyiInput, calendarInput, instantInput, numberEnergyInput, baziReverseInput, characterQueryInput, chineseNameInput, chineseNamingInput, } from './reference';
import { qizhengInput, qizhengRangeInput, ziweiIndependentInput, ziweiSynastryIndependentInput, baziZiweiIndependentInput, astrolabeIndependentInput, astrolabeRangeInput, astrolabeSynastryIndependentInput, vedicInput, suyaoInput, humanDesignInput, mayaInput, baziIndependentInput, baziSynastryIndependentInput, mingluInput, fortuneInput, } from './birth';
import { randomDivinationInput, liuyaoInput, liurenInput, jinkoujueInput, taiyiInput, wuyunInput, huangjiInput, tarotInput, lenormandInput, xiaoliurenInput, ssgwInput, sanshanShengbeiInput, zhugeInput, runesInput, ziweiCardsInput, yapaiInput, horaryInput, meihuaInput, qimenInput, qimenLifetimeInput, } from './divination';
import { almanacInput, bazhaiInput, xuankongInput, residentialInput } from './fengshui';
import { noPromptMessage } from '../core/method-capabilities';

export { randomDivinationMethods } from '../core/random-methods';
export {
  zhouyiInput, calendarInput, instantInput, numberEnergyInput,
  baziReverseInput, characterQueryInput, chineseNameInput, chineseNamingInput,
  qizhengInput, qizhengRangeInput, ziweiIndependentInput, ziweiSynastryIndependentInput,
  baziZiweiIndependentInput, astrolabeIndependentInput, astrolabeRangeInput,
  astrolabeSynastryIndependentInput, vedicInput, suyaoInput, humanDesignInput, mayaInput, baziIndependentInput, baziSynastryIndependentInput, mingluInput, fortuneInput,
  randomDivinationInput, liuyaoInput, liurenInput, jinkoujueInput, taiyiInput, wuyunInput,
  huangjiInput, tarotInput, lenormandInput, xiaoliurenInput, ssgwInput, sanshanShengbeiInput,
  zhugeInput, runesInput, ziweiCardsInput, yapaiInput, horaryInput, meihuaInput, qimenInput, qimenLifetimeInput,
  almanacInput, bazhaiInput, xuankongInput, residentialInput,
};
export { taiyiScopeMatches, qimenScopeMatches } from './divination';

export const inputSchemas = {
  'instant': instantInput,
  'random-divination': randomDivinationInput,
  'calendar': calendarInput,
  'zhouyi': zhouyiInput,
  'number-energy': numberEnergyInput,
  'character-query': characterQueryInput,
  'chinese-name': chineseNameInput,
  'chinese-naming': chineseNamingInput,
  'bazi-reverse': baziReverseInput,
  'tarot': tarotInput,
  'lenormand': lenormandInput,
  'xiaoliuren': xiaoliurenInput,
  'ssgw': ssgwInput,
  'sanshan-shengbei': sanshanShengbeiInput,
  'zhuge': zhugeInput,
  'runes': runesInput,
  'ziwei-cards': ziweiCardsInput,
  'yapai': yapaiInput,
  'horary': horaryInput,
  'wuyun-liuqi': wuyunInput,
  'huangji-jingshi': huangjiInput,
  'jinkoujue': jinkoujueInput,
  'liuren': liurenInput,
  'meihua': meihuaInput,
  'liuyao': liuyaoInput,
  'taiyi': taiyiInput,
  'qimen': qimenInput,
  'qimen-lifetime': qimenLifetimeInput,
  'bazi': baziIndependentInput,
  'bazi-synastry': baziSynastryIndependentInput,
  'bazhai': bazhaiInput,
  'xuankong': xuankongInput,
  'residential': residentialInput,
  'almanac': almanacInput,
  'qizheng': qizhengInput,
  'qizheng-range': qizhengRangeInput,
  'ziwei': ziweiIndependentInput,
  'ziwei-synastry': ziweiSynastryIndependentInput,
  'bazi-ziwei': baziZiweiIndependentInput,
  'astrolabe': astrolabeIndependentInput,
  'astrolabe-synastry': astrolabeSynastryIndependentInput,
  'astrolabe-range': astrolabeRangeInput,
  'vedic': vedicInput,
  'suyao': suyaoInput,
  'human-design': humanDesignInput,
  'maya': mayaInput,
  minglu: mingluInput,
  fortune: fortuneInput,
} as const;

export { methodIds, methodLabels, methodEnglishLabels, type Method };
// 编译期护栏：保证零依赖元数据与完整 Zod Schema 映射表键集完全同步
type SchemaMetaDrift =
  | Exclude<keyof typeof inputSchemas, Method>
  | Exclude<Method, keyof typeof inputSchemas>;
const assertNoSchemaMetaDrift: SchemaMetaDrift extends never ? true : never = true;
void assertNoSchemaMetaDrift;

type SchemaWithClassics = {
  [M in Method]: (typeof inputSchemas)[M]['shape'] extends { prompt: z.ZodOptional<infer S> }
    ? S extends { shape: { includeClassics: z.ZodType } } ? M : never
    : never
}[Method];
type ClassicsCapabilityDrift = Exclude<MethodWithClassics, SchemaWithClassics> | Exclude<SchemaWithClassics, MethodWithClassics>;
const assertNoClassicsCapabilityDrift: ClassicsCapabilityDrift extends never ? true : never = true;
void assertNoClassicsCapabilityDrift;

type SchemaWithoutPrompt = {
  [M in Exclude<Method, 'random-divination'>]: 'prompt' extends keyof (typeof inputSchemas)[M]['shape'] ? never : M
}[Exclude<Method, 'random-divination'>];
type PromptOptionsDrift =
  | Exclude<MethodWithoutPromptOptions, SchemaWithoutPrompt> | Exclude<SchemaWithoutPrompt, MethodWithoutPromptOptions>;
const assertNoPromptOptionsDrift: PromptOptionsDrift extends never ? true : never = true;
void assertNoPromptOptionsDrift;

const promptOptions = z.looseObject({}).optional();

export function methodPromptSchema(method: Method) {
  const shape = inputSchemas[method].shape;
  return 'prompt' in shape ? shape.prompt : undefined;
}

function addPrefixedIssues(ctx: z.RefinementCtx, error: z.ZodError, path: string[]) {
  for (const issue of error.issues) ctx.addIssue({ ...issue, path: [...path, ...issue.path] });
}

type MethodCondition = ReturnType<typeof whenMethod>;

function memoizeMethodCondition(build: (method: Method) => MethodCondition) {
  const conditions = new Map<Method, MethodCondition>();
  return (method: Method) => {
    let condition = conditions.get(method);
    if (!condition) {
      condition = build(method);
      conditions.set(method, condition);
    }
    return condition;
  };
}

function conditionMetadata(
  enabled: readonly Method[], conditionFor: (method: Method) => MethodCondition, compactSchema = false,
) {
  if (!enabled.length) return { not: {} };
  if (compactSchema) return {};
  const methods = [...enabled];
  let allOf: MethodCondition[] | undefined;
  // Zod reads metadata when inspecting the schema, so parsing can skip JSON Schema conversion.
  return {
    get allOf() {
      return allOf ??= methods.map(conditionFor);
    },
  };
}

const snapshotCondition = memoizeMethodCondition((method) => whenMethod(method, {
  ...(method === 'minglu' ? { required: ['snapshotQuestion'] } : {}),
  properties: { data: embeddedInputSchema(snapshotDataSchemas[method]) },
}));

function enabledMethodSchema(enabled: readonly Method[]) {
  return enabled.length ? z.enum(enabled) : z.never();
}

function createSavedResult(enabled: readonly Method[], compactSchema = false) {
  return z.looseObject({
    method: enabledMethodSchema(enabled),
    currentTime: isoTime,
    data: z.looseObject({}),
    snapshotQuestion: requiredQuestion.optional().describe('命录完整结果中的原题，重建原盘时必填，与本次追问分开。'),
    promptOptions: promptOptions.describe('原结果保存的提示词选项；追问未指定 prompt 时沿用。'),
    outputLanguage: outputLanguage.describe('原结果保存的输出语言；追问未指定 outputLanguage 时沿用。'),
  }).superRefine((value, ctx) => {
    if (value.method === 'minglu' && value.snapshotQuestion === undefined) {
      ctx.addIssue({ code: 'custom', path: ['snapshotQuestion'], message: '命录结果缺少原题，请使用完整结果或核对原资料后重新排盘。' });
    }
    checkPointClock(value, ctx);
    const checked = snapshotDataSchemas[value.method].safeParse(value.data);
    if (!checked.success) addPrefixedIssues(ctx, checked.error, ['data']);
  }).describe('之前计算接口返回的完整结果；盘面内容由调用方提供。')
    .meta(Object.assign(conditionMetadata(enabled, snapshotCondition, compactSchema), compactSchema ? {} : pointClockCondition));
}

const repromptOptions = {
  question: requiredQuestion,
  currentTime: isoTime.optional().describe('提示词的参考时间；省略时使用本次追问的调用时间，不改变原盘时间。'),
  prompt: promptOptions.describe('与对应术数计算输入相同的提示词选项；省略时沿用原结果中的选项，传空对象可恢复默认。'),
  outputLanguage,
};

function promptProperties(schema: object | false, method: Method) {
  return {
    properties: { prompt: schema, result: { properties: { method: { const: method }, promptOptions: schema } } },
  };
}

const methodPromptCondition = memoizeMethodCondition((method) => {
  if (method === 'random-divination') {
    return whenMethod(method, {
      properties: { result: { properties: { method: { const: method } } } },
      allOf: randomDivinationMethods.map((selectedMethod) => ({
        if: {
          required: ['result'],
          properties: { result: { required: ['data'], properties: { data: {
            required: ['selectedMethod'], properties: { selectedMethod: { const: selectedMethod } },
          } } } },
        },
        then: promptProperties(embeddedInputSchema(methodPromptSchema(selectedMethod)!), method),
      })),
    });
  }
  const schema = methodPromptSchema(method);
  return whenMethod(method, promptProperties(schema ? embeddedInputSchema(schema) : false, method));
});

type RepromptSelection = {
  method?: Method;
  result?: { method: Method; data: Record<string, unknown>; promptOptions?: Record<string, unknown> };
  prompt?: Record<string, unknown>;
};

function checkRepromptSelection(value: RepromptSelection, ctx: z.RefinementCtx) {
  if (value.result && value.method && value.method !== value.result.method) {
    ctx.addIssue({ code: 'custom', path: ['result', 'method'], message: '术数与已有结果不一致。',
      params: { domainCode: 'REPROMPT_METHOD_MISMATCH' } });
    return;
  }
  if (!value.method) return;
  const selected = value.result?.data.selectedMethod;
  const method = value.method === 'random-divination'
    ? randomDivinationMethods.find((id) => id === selected)
    : value.method;
  if (!method) return; // The token supplies the selected method after decoding.
  const schema = methodPromptSchema(method);
  // 新选项只决定这次如何解读，不能绕过原盘选项的校验。
  for (const [options, path] of [
    [value.result?.promptOptions, ['result', 'promptOptions']],
    [value.prompt, ['prompt']],
  ] as const) {
    if (options === undefined) continue;
    if (schema) {
      const checked = schema.safeParse(options);
      if (!checked.success) addPrefixedIssues(ctx, checked.error, [...path]);
    } else {
      ctx.addIssue({ code: 'custom', path: [...path], message: noPromptMessage(method) });
    }
  }
}

function createRepromptInput(enabled: readonly Method[]) {
  return z.strictObject({
    method: enabledMethodSchema(enabled),
    result: createSavedResult(enabled),
    ...repromptOptions,
  }).superRefine(checkRepromptSelection).meta(conditionMetadata(enabled, methodPromptCondition));
}

export const repromptInput = createRepromptInput(methodIds);

export const responseMode = z.enum(['compact', 'full']).optional();

export function createCalculateRequest(enabled: readonly Method[]) {
  return z.object({
    method: enabledMethodSchema(enabled),
    input: z.record(z.string(), z.unknown()),
    responseMode,
    outputLanguage,
  }).strict();
}

export function createRepromptRequest(enabled: readonly Method[], { compactSchema = false } = {}) {
  return z.strictObject({
    ...repromptOptions,
    method: enabledMethodSchema(enabled).optional(),
    result: createSavedResult(enabled, compactSchema).optional(),
    repromptToken: z.string().min(1).optional().describe('上一轮 compact 结果的 repromptToken，可代替 method 与完整 result。'),
  }).superRefine((value, ctx) => {
    if (!enabled.length) {
      ctx.addIssue({ code: 'custom', path: ['method'], message: '当前服务没有启用可供追问的术数。' });
      return;
    }
    if (value.repromptToken !== undefined && value.result !== undefined) {
      ctx.addIssue({ code: 'custom', path: ['result'], message: '不能同时提供 result 与 repromptToken。' });
    } else if (value.repromptToken === undefined && (!value.method || !value.result)) {
      ctx.addIssue({ code: 'custom', path: [value.result ? 'method' : 'result'],
        message: '请提供 repromptToken，或同时提供 method 与完整 result。' });
    }
    checkRepromptSelection(value, ctx);
  }).meta(Object.assign(conditionMetadata(enabled, methodPromptCondition, compactSchema), {
    oneOf: [
      { required: ['repromptToken'], not: { required: ['result'] } },
      { required: ['method', 'result'], not: { required: ['repromptToken'] } },
    ],
  }));
}
