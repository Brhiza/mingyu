import { verifyPointSnapshotTime } from './snapshot-verifier';
import { inputSchemas, qimenScopeMatches, randomDivinationMethods, repromptInput, type Method } from '../schema';
import { interpretSnapshotError, requireSavedInput, type RepromptHandler } from './shared';
import { DomainError, fromZodError, unsupportedMethod } from '../domain-error';
import { randomTaiyiYear } from '../systems/random-divination';

const randomDivinationHandler: RepromptHandler = async ({ request, data, currentTime, promptOptions, context }) => {
  const selected = randomDivinationMethods.find((method) => method === data.selectedMethod);
  if (!selected) throw new DomainError('INPUT_VALIDATION_ERROR', '随机占法结果缺少一致的已选术数和盘面。', { path: 'result.data.selectedMethod' });
  const path = 'result.data.result';
  if (context?.enabledMethods && !context.enabledMethods.includes(selected)) throw unsupportedMethod('原占法未在当前服务启用。');
  const parsed = repromptInput.safeParse({ method: selected, result: data.result, question: request.question, currentTime, prompt: promptOptions });
  if (!parsed.success) throw fromZodError(parsed.error, ['result', 'data']);
  const nested = parsed.data;
  const chart = nested.result.data;
  const originalTime = request.result.currentTime;
  if (Date.parse(nested.result.currentTime) !== Date.parse(originalTime)) {
    throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '随机占法原计算时间与已选术数不一致。', { path: `${path}.currentTime` });
  }
  if (chart.kind === 'range') {
    throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '随机占法只支持单一时刻的盘面。', { path: `${path}.data.kind` });
  }
  if (selected === 'taiyi') {
    const original = chart.input as { scope?: unknown; year?: unknown } | undefined;
    if (original?.scope !== 'year' || original.year !== randomTaiyiYear(originalTime)) {
      throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '太乙年计与随机占法的北京时间年度不一致。', { path: `${path}.data.input` });
    }
  } else {
    const corrected = selected === 'qimen' || selected === 'liuren' || selected === 'jinkoujue';
    const clock = corrected ? chart.timeContext as { referenceTimestamp?: unknown } | undefined : undefined;
    const actual = clock ? clock.referenceTimestamp : chart.timestamp;
    if (actual !== Date.parse(originalTime)) {
      throw new DomainError('REPROMPT_SNAPSHOT_TAMPERED', '子盘实际起盘时间与随机占法原计算时间不一致。', { path: `${path}.data.timestamp` });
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

export const divinationHandlers = {
  'random-divination': randomDivinationHandler,
  'qimen': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/qimen');
    const options = inputSchemas.qimen.shape.prompt.parse(promptOptions);
    if (data.kind === 'range') {
      requireSavedInput(data, '奇门范围结果缺少原始输入。');
      const original = data.input;
      const input = inputSchemas.qimen.parse({ question: request.question, range: original.range, qimen: original.qimen, prompt: options });
      return await module.promptForQimenRange(data, input, currentTime);
    }
    verifyPointSnapshotTime(request.result, true);
    if (!qimenScopeMatches(String(data.scope), options?.scope)) throw new Error('提示词时间范围与奇门盘层级不一致。');
    return await module.promptForQimen(data, request.question, options, request.currentTime ?? request.result.currentTime);
  },
  'taiyi': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/taiyi');
    if (data.kind === 'range') {
      requireSavedInput(data, '太乙范围结果缺少原始输入。');
      const original = data.input;
      const input = inputSchemas.taiyi.parse({ taiyi: original.taiyi, range: original.range, question: request.question, prompt: promptOptions });
      return await module.promptForTaiyiRange(data, input, currentTime);
    }
    const input = inputSchemas.taiyi.parse({ taiyi: data.input, question: request.question, prompt: promptOptions });
    return await module.promptForTaiyi(data, input, currentTime);
  },
  'liuyao': async ({ request, data, currentTime, promptOptions, context }) => {
    const module = await import('../systems/liuyao');
    const options = inputSchemas.liuyao.shape.prompt.parse(promptOptions);
    if (data.kind === 'range') {
      requireSavedInput(data, '六爻范围结果缺少原始输入。');
      const original = data.input;
      const input = inputSchemas.liuyao.parse({ range: original.range, liuyao: original.liuyao, question: request.question, prompt: options });
      return await (await import('../systems/liuyao-range')).promptForLiuyaoRange(data, input, currentTime, context);
    }
    verifyPointSnapshotTime(request.result);
    return await module.promptForLiuyao(data, request.question, options, currentTime, context, request.result.timeBasis === undefined);
  },
  'meihua': async ({ request, data, currentTime, promptOptions, context }) => {
    const module = await import('../systems/meihua');
    const options = inputSchemas.meihua.shape.prompt.parse(promptOptions);
    verifyPointSnapshotTime(request.result);
    return await module.promptForMeihua(data, request.question, options, currentTime, context);
  },
  'liuren': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/liuren');
    const options = inputSchemas.liuren.shape.prompt.parse(promptOptions);
    if (data.kind === 'range') {
      requireSavedInput(data, '大六壬范围结果缺少原始输入。');
      const original = data.input;
      const input = inputSchemas.liuren.parse({ question: request.question, range: original.range, liuren: original.liuren, prompt: options });
      return await module.promptForLiurenRange(data, input, currentTime);
    }
    verifyPointSnapshotTime(request.result, true);
    return await module.promptForLiuren(data, request.question, options, currentTime, request.result.timeBasis === undefined);
  },
  'jinkoujue': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/jinkoujue');
    const options = inputSchemas.jinkoujue.shape.prompt.parse(promptOptions);
    if (data.kind === 'range') {
      requireSavedInput(data, '金口诀范围结果缺少原始输入。');
      const original = data.input;
      const input = inputSchemas.jinkoujue.parse({ question: request.question, range: original.range, jinkoujue: original.jinkoujue, prompt: options });
      return await module.promptForJinkouRange(data, input, currentTime);
    }
    verifyPointSnapshotTime(request.result, true);
    return await module.promptForJinkoujue(data, request.question, options, currentTime);
  },
  'wuyun-liuqi': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/wuyun');
    const input = inputSchemas['wuyun-liuqi'].parse({ wuyun: data.input, question: request.question, prompt: promptOptions });
    return module.promptForWuyun(data, input, currentTime);
  },
  'xiaoliuren': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/xiaoliuren');
    const options = inputSchemas.xiaoliuren.shape.prompt.parse(promptOptions);
    verifyPointSnapshotTime(request.result);
    return module.promptForXiaoliuren(data, request.question, options, currentTime);
  },
  'tarot': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/tarot');
    const options = inputSchemas.tarot.shape.prompt.parse(promptOptions);
    return module.promptForTarot(data, request.question, options, currentTime, request.result.currentTime);
  },
  'lenormand': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/lenormand');
    const options = inputSchemas.lenormand.shape.prompt.parse(promptOptions);
    return module.promptForLenormand(data, request.question, options, currentTime, request.result.currentTime);
  },
  'ssgw': async ({ request, data, currentTime, promptOptions, context }) => {
    const module = await import('../systems/ssgw');
    const options = inputSchemas.ssgw.shape.prompt.parse(promptOptions);
    // The old draw stored the divination timestamp and ganzhi only. The
    // envelope's currentTime can be a different instant for an explicit draw.
    return await module.promptForSsgw(data, request.question, options, currentTime, context?.staticDataset,
      data.timeBasis === undefined ? undefined : request.result.currentTime);
  },
  'sanshan-shengbei': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/sanshan-shengbei');
    const options = inputSchemas['sanshan-shengbei'].shape.prompt.parse(promptOptions);
    return await module.promptForSanshanShengbei(data, request.question, options, currentTime,
      data.timeBasis === undefined ? undefined : request.result.currentTime);
  },
  'zhuge': async ({ request, data, currentTime, promptOptions, context }) => {
    const module = await import('../systems/zhuge');
    const options = inputSchemas.zhuge.shape.prompt.parse(promptOptions);
    return await module.promptForZhuge(data, request.question, options, currentTime, context?.staticDataset);
  },
  'runes': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/runes');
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
  'ziwei-cards': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/ziwei-cards');
    const options = inputSchemas['ziwei-cards'].shape.prompt.parse(promptOptions);
    return await module.promptForSavedZiweiCards(data, request.question, options, currentTime, request.result.currentTime);
  },
  'yapai': async ({ request, data, currentTime, promptOptions }) => {
    const module = await import('../systems/yapai');
    const options = inputSchemas.yapai.shape.prompt.parse(promptOptions);
    return await module.promptForSavedYapai(data, request.question, options, currentTime, request.result.currentTime);
  },
  'horary': async ({ request, data, currentTime, promptOptions }) => {
    requireSavedInput(data, '卜卦占星结果缺少原始起盘输入。');
    const module = await import('../systems/horary');
    const options = inputSchemas.horary.shape.prompt.parse(promptOptions);
    const original = data.input;
    const input = inputSchemas.horary.parse({
      question: request.question,
      divinationTime: original.divinationTime,
      horary: original.horary,
      prompt: options,
    });
    return await module.promptForSavedHorary(data, input, currentTime);
  },
} satisfies Partial<Record<Method, RepromptHandler>>;
