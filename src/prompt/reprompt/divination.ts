import { verifyPointSnapshotTime } from './snapshot-verifier';
import { inputSchemas, qimenScopeMatches, randomDivinationMethods, repromptInput, type Method } from '../../schemas/index';
import { interpretSnapshotError, requireSavedInput, withPromptMeta, type RepromptArgs, type RepromptHandler, type RepromptOutput } from './shared';
import { DomainError, fromZodError, unsupportedMethod } from '../../core/domain-error';
import { matchesRandomChartDefaults, randomTaiyiYear } from '../../systems/random-divination';

const randomDivinationHandler: RepromptHandler = async ({ request, data, currentTime, promptOptions, context }) => {
  const selected = randomDivinationMethods.find((method) => method === data.selectedMethod);
  if (!selected) throw new DomainError('INPUT_VALIDATION_ERROR', '随机占法结果缺少一致的已选术数和盘面。', { path: 'result.data.selectedMethod' });
  const mismatch = (path: string, message: string) =>
    new DomainError('REPROMPT_SNAPSHOT_TAMPERED', message, { path: `result.data.result.${path}` });
  if (context?.enabledMethods && !context.enabledMethods.includes(selected)) throw unsupportedMethod('原占法未在当前服务启用。');
  const parsed = repromptInput.safeParse({ method: selected, result: data.result, question: request.question, currentTime, prompt: promptOptions });
  if (!parsed.success) throw fromZodError(parsed.error, ['result', 'data']);
  const nested = parsed.data;
  const chart = nested.result.data;
  const originalTime = request.result.currentTime;
  if (Date.parse(nested.result.currentTime) !== Date.parse(originalTime)) {
    throw mismatch('currentTime', '随机占法原计算时间与已选术数不一致。');
  }
  if (chart.kind === 'range') {
    throw mismatch('data.kind', '随机占法只支持单一时刻的盘面。');
  }
  if (selected === 'taiyi') {
    const original = chart.input as { scope?: unknown; year?: unknown } | undefined;
    if (original?.scope !== 'year' || original.year !== randomTaiyiYear(originalTime)) {
      throw mismatch('data.input', '太乙年计与随机占法的北京时间年度不一致。');
    }
  } else {
    const corrected = selected === 'qimen' || selected === 'liuren' || selected === 'jinkoujue';
    const clock = corrected ? chart.timeContext as { referenceTimestamp?: unknown } | undefined : undefined;
    const actual = clock ? clock.referenceTimestamp : chart.timestamp;
    if (actual !== Date.parse(originalTime)) {
      throw mismatch('data.timestamp', '子盘实际起盘时间与随机占法原计算时间不一致。');
    }
  }
  if (!matchesRandomChartDefaults(selected, chart)) {
    throw mismatch('data', '随机占法子盘与默认起法、时制或抽取来源不一致。');
  }
  const handler: RepromptHandler = divinationHandlers[selected];
  try {
    return await handler({ request: nested, data: nested.result.data, currentTime,
      promptOptions: promptOptions ?? nested.result.promptOptions, context });
  } catch (cause) {
    const error = interpretSnapshotError(cause, nested);
    if (!(error instanceof DomainError) || !error.path?.startsWith('result.')) throw error;
    const nestedPath = (value: string) => `result.data.${value}`;
    throw new DomainError(error.code, error.message, {
      path: nestedPath(error.path),
      issues: error.issues?.map((issue) => ({ ...issue, path: nestedPath(issue.path) })),
      cause: error,
    });
  }
};

type DivinationSchemas = typeof inputSchemas;
type DivinationMethod = {
  [M in Method]: 'prompt' extends keyof DivinationSchemas[M]['shape'] ? M : never;
}[Method];
type ParsedInput<M extends DivinationMethod> = ReturnType<DivinationSchemas[M]['parse']>;
type ParsedPrompt<M extends DivinationMethod> = ReturnType<NonNullable<DivinationSchemas[M]['shape']['prompt']>['parse']>;
type RangeMethod = 'qimen' | 'liuren' | 'jinkoujue' | 'liuyao' | 'meihua' | 'xiaoliuren' | 'taiyi';

function savedRange<M extends RangeMethod>(method: M, { data, request }: RepromptArgs, prompt: unknown, label: string): ParsedInput<M> {
  requireSavedInput(data, `${label}范围结果缺少原始输入。`);
  return inputSchemas[method].parse({
    range: data.input.range, [method]: data.input[method], question: request.question, prompt,
  }) as ParsedInput<M>;
}

function withOptions<M extends DivinationMethod, Engine>(
  method: M, load: () => Promise<Engine>,
  render: (engine: Engine, args: RepromptArgs, options: ParsedPrompt<M>) => ReturnType<RepromptHandler> | RepromptOutput,
): RepromptHandler {
  return async (args) => {
    const engine = await load();
    const options = inputSchemas[method].shape.prompt!.parse(args.promptOptions) as ParsedPrompt<M>;
    return render(engine, args, options);
  };
}

type PointRangeMethod = 'qimen' | 'liuren' | 'jinkoujue' | 'liuyao' | 'meihua' | 'xiaoliuren';

function pointOrRangeHandler<M extends PointRangeMethod, Engine>(
  method: M,
  label: string,
  load: () => Promise<Engine>,
  handlers: {
    allowTrueSolar?: boolean;
    beforePoint?: (args: RepromptArgs, options: ParsedPrompt<M>) => void;
    runRange: (engine: Engine, args: RepromptArgs, input: ParsedInput<M>) => ReturnType<RepromptHandler>;
    runPoint: (engine: Engine, args: RepromptArgs, options: ParsedPrompt<M>) => ReturnType<RepromptHandler> | RepromptOutput;
  },
): RepromptHandler {
  return withOptions(method, load, (engine, args, options) => {
    if (args.data.kind === 'range') {
      return handlers.runRange(engine, args, savedRange(method, args, options, label));
    }
    verifyPointSnapshotTime(args.request.result, handlers.allowTrueSolar);
    handlers.beforePoint?.(args, options);
    return handlers.runPoint(engine, args, options);
  });
}

export const divinationHandlers = {
  'random-divination': randomDivinationHandler,
  qimen: pointOrRangeHandler('qimen', '奇门', () => import('../../systems/qimen'), {
    allowTrueSolar: true,
    beforePoint: ({ request, data }, options) => {
      if (!qimenScopeMatches(String(data.scope), options?.scope)) {
        throw new DomainError('INPUT_VALIDATION_ERROR', '提示词时间范围与奇门盘层级不一致。', {
          path: request.prompt !== undefined ? 'prompt.scope' : 'result.promptOptions.scope',
        });
      }
    },
    runRange: (engine, { data, currentTime }, input) =>
      withPromptMeta(engine.promptForQimenRange(data, input, currentTime), engine.buildQimenPromptMeta(true)),
    runPoint: (engine, { request, data }, options) =>
      withPromptMeta(engine.promptForQimen(data, request.question, options, request.currentTime ?? request.result.currentTime), engine.buildQimenPromptMeta(false)),
  }),
  taiyi: async (args) => {
    const engine = await import('../../systems/taiyi');
    const { data, request, promptOptions, currentTime } = args;
    if (data.kind === 'range') {
      return withPromptMeta(
        engine.promptForTaiyiRange(data, savedRange('taiyi', args, promptOptions, '太乙'), currentTime),
        engine.buildTaiyiPromptMeta(true),
      );
    }
    return withPromptMeta(
      engine.promptForTaiyi(data, inputSchemas.taiyi.parse({ taiyi: data.input, question: request.question, prompt: promptOptions }), currentTime),
      engine.buildTaiyiPromptMeta(false),
    );
  },
  liuyao: pointOrRangeHandler('liuyao', '六爻', () => import('../../systems/liuyao'), {
    runRange: async (engine, { data, currentTime, context }, input) =>
      withPromptMeta((await import('../../systems/liuyao-range')).promptForLiuyaoRange(data, input, currentTime, context), engine.buildLiuyaoPromptMeta(true)),
    runPoint: (engine, { request, data, currentTime, context }, options) =>
      withPromptMeta(engine.promptForLiuyao(data, request.question, options, currentTime, context), engine.buildLiuyaoPromptMeta(false)),
  }),
  meihua: pointOrRangeHandler('meihua', '梅花', () => import('../../systems/meihua'), {
    runRange: async (_engine, { data, currentTime, context }, input) =>
      withPromptMeta((await import('../../systems/meihua-range')).promptForMeihuaRange(data, input, currentTime, context), { uncertainTime: true }),
    runPoint: (engine, { request, data, currentTime, context }, options) =>
      engine.promptForMeihua(data, request.question, options, currentTime, context),
  }),
  liuren: pointOrRangeHandler('liuren', '大六壬', () => import('../../systems/liuren'), {
    allowTrueSolar: true,
    runRange: (engine, { data, currentTime }, input) =>
      withPromptMeta(engine.promptForLiurenRange(data, input, currentTime), engine.buildLiurenPromptMeta(true)),
    runPoint: (engine, { request, data, currentTime }, options) =>
      withPromptMeta(engine.promptForLiuren(data, request.question, options, currentTime), engine.buildLiurenPromptMeta(false)),
  }),
  jinkoujue: pointOrRangeHandler('jinkoujue', '金口诀', () => import('../../systems/jinkoujue'), {
    allowTrueSolar: true,
    runRange: (engine, { data, currentTime }, input) =>
      withPromptMeta(engine.promptForJinkouRange(data, input, currentTime), engine.buildJinkoujuePromptMeta(true)),
    runPoint: (engine, { request, data, currentTime }, options) =>
      withPromptMeta(engine.promptForJinkoujue(data, request.question, options, currentTime), engine.buildJinkoujuePromptMeta(false)),
  }),
  'wuyun-liuqi': async ({ request, data, currentTime, promptOptions }) => {
    const engine = await import('../../systems/wuyun');
    return withPromptMeta(
      engine.promptForWuyun(data,
        inputSchemas['wuyun-liuqi'].parse({ wuyun: data.input, question: request.question, prompt: promptOptions }), currentTime),
      engine.buildWuyunPromptMeta(),
    );
  },
  xiaoliuren: pointOrRangeHandler('xiaoliuren', '小六壬', () => import('../../systems/xiaoliuren'), {
    runRange: async (_engine, { data, currentTime }, input) =>
      withPromptMeta((await import('../../systems/xiaoliuren-range')).promptForXiaoliurenRange(data, input, currentTime), { uncertainTime: true }),
    runPoint: (engine, { request, data, currentTime }, options) =>
      engine.promptForXiaoliuren(data, request.question, options, currentTime),
  }),
  tarot: withOptions('tarot', () => import('../../systems/tarot'), (engine, { request, data }, options) =>
    engine.promptForTarot(data, request.question, options, request.result.currentTime)),
  lenormand: withOptions('lenormand', () => import('../../systems/lenormand'), (engine, { request, data }, options) =>
    engine.promptForLenormand(data, request.question, options, request.result.currentTime,
      inputSchemas.lenormand.shape.prompt.parse(request.result.promptOptions))),
  ssgw: withOptions('ssgw', () => import('../../systems/ssgw'), (engine, { request, data, currentTime, context }, options) =>
    engine.promptForSsgw(data, request.question, options, currentTime, context?.staticDataset, request.result.currentTime)),
  'sanshan-shengbei': withOptions('sanshan-shengbei', () => import('../../systems/sanshan-shengbei'), (engine, { request, data, currentTime }, options) =>
    engine.promptForSanshanShengbei(data, request.question, options, currentTime, request.result.currentTime)),
  zhuge: withOptions('zhuge', () => import('../../systems/zhuge'), (engine, { request, data, currentTime, context }, options) =>
    engine.promptForZhuge(data, request.question, options, currentTime, context?.staticDataset)),
  'runes': withOptions('runes', () => import('../../systems/runes'), (module, { request, data, currentTime }, options) =>
    module.promptForSavedRunes(data, request.question, options, currentTime, request.result.currentTime)),
  'ziwei-cards': withOptions('ziwei-cards', () => import('../../systems/ziwei-cards'), (engine, { request, data, currentTime }, options) =>
    engine.promptForSavedZiweiCards(data, request.question, options, currentTime, request.result.currentTime)),
  yapai: withOptions('yapai', () => import('../../systems/yapai'), (engine, { request, data, currentTime }, options) =>
    engine.promptForSavedYapai(data, request.question, options, currentTime, request.result.currentTime)),
  horary: async ({ request, data, promptOptions }) => {
    requireSavedInput(data, '卜卦占星结果缺少原始起盘输入。');
    const engine = await import('../../systems/horary');
    const schema = inputSchemas.horary;
    const { divinationTime, horary } = data.input;
    const input = schema.parse({ question: request.question, divinationTime, horary, prompt: schema.shape.prompt.parse(promptOptions) });
    return engine.promptForSavedHorary(data, input);
  },
} satisfies Partial<Record<Method, RepromptHandler>>;
