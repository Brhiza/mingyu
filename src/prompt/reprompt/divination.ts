import { verifyPointSnapshotTime } from './snapshot-verifier';
import { inputSchemas, qimenScopeMatches, randomDivinationMethods, repromptInput, type Method } from '../../schemas/index';
import { interpretSnapshotError, requireSavedInput, type RepromptArgs, type RepromptHandler } from './shared';
import { DomainError, fromZodError, unsupportedMethod } from '../../core/domain-error';
import { randomTaiyiYear } from '../../systems/random-divination';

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
type RangeMethod = 'qimen' | 'liuren' | 'jinkoujue' | 'liuyao' | 'taiyi';

function savedRange<M extends RangeMethod>(method: M, { data, request }: RepromptArgs, prompt: unknown, label: string): ParsedInput<M> {
  requireSavedInput(data, `${label}范围结果缺少原始输入。`);
  return inputSchemas[method].parse({
    range: data.input.range, [method]: data.input[method], question: request.question, prompt,
  }) as ParsedInput<M>;
}

function withOptions<M extends DivinationMethod, Engine>(
  method: M, load: () => Promise<Engine>,
  render: (engine: Engine, args: RepromptArgs, options: ParsedPrompt<M>) => ReturnType<RepromptHandler> | { text: string },
): RepromptHandler {
  return async (args) => {
    const engine = await load();
    const options = inputSchemas[method].shape.prompt!.parse(args.promptOptions) as ParsedPrompt<M>;
    return render(engine, args, options);
  };
}

export const divinationHandlers = {
  'random-divination': randomDivinationHandler,
  qimen: withOptions('qimen', () => import('../../systems/qimen'), (engine, args, options) => {
    const { request, data, currentTime } = args;
    if (data.kind === 'range') return engine.promptForQimenRange(data, savedRange('qimen', args, options, '奇门'), currentTime);
    verifyPointSnapshotTime(request.result, true);
    if (!qimenScopeMatches(String(data.scope), options?.scope)) throw new Error('提示词时间范围与奇门盘层级不一致。');
    return engine.promptForQimen(data, request.question, options, request.currentTime ?? request.result.currentTime);
  }),
  taiyi: async (args) => {
    const engine = await import('../../systems/taiyi');
    const { data, request, promptOptions, currentTime } = args;
    if (data.kind === 'range') return engine.promptForTaiyiRange(data, savedRange('taiyi', args, promptOptions, '太乙'), currentTime);
    return engine.promptForTaiyi(data, inputSchemas.taiyi.parse({ taiyi: data.input, question: request.question, prompt: promptOptions }), currentTime);
  },
  liuyao: withOptions('liuyao', () => import('../../systems/liuyao'), async (engine, args, options) => {
    const { request, data, currentTime, context } = args;
    if (data.kind === 'range') {
      const input = savedRange('liuyao', args, options, '六爻');
      return (await import('../../systems/liuyao-range')).promptForLiuyaoRange(data, input, currentTime, context);
    }
    verifyPointSnapshotTime(request.result);
    return engine.promptForLiuyao(data, request.question, options, currentTime, context);
  }),
  meihua: withOptions('meihua', () => import('../../systems/meihua'), (engine, { request, data, currentTime, context }, options) => {
    verifyPointSnapshotTime(request.result);
    return engine.promptForMeihua(data, request.question, options, currentTime, context);
  }),
  liuren: withOptions('liuren', () => import('../../systems/liuren'), (engine, args, options) => {
    const { request, data, currentTime } = args;
    if (data.kind === 'range') return engine.promptForLiurenRange(data, savedRange('liuren', args, options, '大六壬'), currentTime);
    verifyPointSnapshotTime(request.result, true);
    return engine.promptForLiuren(data, request.question, options, currentTime);
  }),
  jinkoujue: withOptions('jinkoujue', () => import('../../systems/jinkoujue'), (engine, args, options) => {
    const { request, data, currentTime } = args;
    if (data.kind === 'range') return engine.promptForJinkouRange(data, savedRange('jinkoujue', args, options, '金口诀'), currentTime);
    verifyPointSnapshotTime(request.result, true);
    return engine.promptForJinkoujue(data, request.question, options, currentTime);
  }),
  'wuyun-liuqi': async ({ request, data, currentTime, promptOptions }) => {
    const engine = await import('../../systems/wuyun');
    return engine.promptForWuyun(data,
      inputSchemas['wuyun-liuqi'].parse({ wuyun: data.input, question: request.question, prompt: promptOptions }), currentTime);
  },
  xiaoliuren: withOptions('xiaoliuren', () => import('../../systems/xiaoliuren'), (engine, { request, data, currentTime }, options) => {
    verifyPointSnapshotTime(request.result);
    return engine.promptForXiaoliuren(data, request.question, options, currentTime);
  }),
  tarot: withOptions('tarot', () => import('../../systems/tarot'), (engine, { request, data, currentTime }, options) =>
    engine.promptForTarot(data, request.question, options, currentTime, request.result.currentTime)),
  lenormand: withOptions('lenormand', () => import('../../systems/lenormand'), (engine, { request, data, currentTime }, options) =>
    engine.promptForLenormand(data, request.question, options, currentTime, request.result.currentTime)),
  ssgw: withOptions('ssgw', () => import('../../systems/ssgw'), (engine, { request, data, currentTime, context }, options) =>
    engine.promptForSsgw(data, request.question, options, currentTime, context?.staticDataset, request.result.currentTime)),
  'sanshan-shengbei': withOptions('sanshan-shengbei', () => import('../../systems/sanshan-shengbei'), (engine, { request, data, currentTime }, options) =>
    engine.promptForSanshanShengbei(data, request.question, options, currentTime, request.result.currentTime)),
  zhuge: withOptions('zhuge', () => import('../../systems/zhuge'), (engine, { request, data, currentTime, context }, options) =>
    engine.promptForZhuge(data, request.question, options, currentTime, context?.staticDataset)),
  'runes': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../../systems/runes');
    const options = inputSchemas.runes.shape.prompt.parse(promptOptions);
    try {
      return await module.promptForSavedRunes(data, request.question, options, currentTime, request.result.currentTime);
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('防篡改校验失败')) {
        throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED',
          error.message.replace('防篡改校验失败', '结构与资料一致性校验失败'),
          { path: error.message.includes('时间戳') ? 'result.data.timestamp' : 'result.data', cause: error });
      }
      throw error;
    }
  },
  'ziwei-cards': withOptions('ziwei-cards', () => import('../../systems/ziwei-cards'), (engine, { request, data, currentTime }, options) =>
    engine.promptForSavedZiweiCards(data, request.question, options, currentTime, request.result.currentTime)),
  yapai: withOptions('yapai', () => import('../../systems/yapai'), (engine, { request, data, currentTime }, options) =>
    engine.promptForSavedYapai(data, request.question, options, currentTime, request.result.currentTime)),
  horary: async ({ request, data, currentTime, promptOptions }) => {
    requireSavedInput(data, '卜卦占星结果缺少原始起盘输入。');
    const engine = await import('../../systems/horary');
    const schema = inputSchemas.horary;
    const { divinationTime, horary } = data.input;
    const input = schema.parse({ question: request.question, divinationTime, horary, prompt: schema.shape.prompt.parse(promptOptions) });
    return engine.promptForSavedHorary(data, input, currentTime);
  },
} satisfies Partial<Record<Method, RepromptHandler>>;
