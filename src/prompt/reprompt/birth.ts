import { DomainError, fromZodError } from '../../core/domain-error';
import { inputSchemas, type Method } from '../../schemas/index';
import type { RuntimeContext } from '../../core/runtime-context';
import type { RebuildMethod } from '../../core/method-capabilities';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import type { RepromptHandler, RepromptOutput } from './shared';
import { requireSavedInput } from './shared';

// Rebuild with the original inputs for the token digest, then render the follow-up
// from the same charts. These two methods have different prompt-dependent fields.
type RebuildSource = {
  [M in RebuildMethod]: { method: M; data: ReturnType<(typeof inputSchemas)[M]['parse']> };
}[RebuildMethod];

export async function rebuildBirthReprompt(
  { method, data: input }: RebuildSource, question: string, prompt: unknown, context?: RuntimeContext,
  issuanceMode: FortuneTimingMode = 'auto',
  renderCurrentTime?: string,
) {
  if (method === 'bazi-ziwei') {
    const { prepareBaziZiweiReplay } = await import('../../systems/bazi-ziwei');
    return prepareBaziZiweiReplay(input, question, inputSchemas[method].shape.prompt.parse(prompt), context, renderCurrentTime ?? input.currentTime);
  }

  const schema = inputSchemas.minglu;
  const { question: originalQuestion, currentTime, prompt: savedOptions, outputLanguage: _language, ...source } = input;
  if (currentTime === undefined) throw new DomainError('REPROMPT_TOKEN_INVALID', '追问令牌缺少原盘参考时间。', { path: 'repromptToken' });
  const options = schema.shape.prompt.parse(prompt);
  const { prepareMingluReplay } = await import('../../systems/minglu');
  return prepareMingluReplay(source, { originalQuestion, savedOptions, question, options, currentTime, renderCurrentTime, issuanceMode }, context);
}

type BirthSavedMethod =
  | 'astrolabe-range'
  | 'astrolabe-synastry'
  | 'astrolabe'
  | 'bazi-ziwei'
  | 'ziwei-synastry'
  | 'ziwei'
  | 'qizheng-range'
  | 'qizheng'
  | 'suyao'
  | 'human-design'
  | 'maya'
  | 'vedic'
  | 'minglu'
  | 'fortune'
  | 'bazi-synastry'
  | 'bazi'
  | 'qimen-lifetime';

function makeSavedBirthHandler<M extends BirthSavedMethod>(
  method: M,
  missingMessage: string,
  run: (
    data: Record<string, unknown> & { input: Record<string, unknown> },
    saved: ReturnType<(typeof inputSchemas)[M]['parse']>,
    question: string,
    options: ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>,
    args: {
      request: Parameters<RepromptHandler>[0]['request'];
      context: RuntimeContext | undefined;
      savedCurrentTime: string;
      referenceTime: string;
      timingMode?: FortuneTimingMode;
    },
  ) => Promise<RepromptOutput>,
  parsePromptWithInput: boolean | 'validate-only' = false,
): RepromptHandler {
  return async ({ request, data, promptOptions, context, timingMode }) => {
    requireSavedInput(data, missingMessage);
    const schema = inputSchemas[method];
    const saved = schema.parse({
      ...data.input,
      question: request.question,
      ...(parsePromptWithInput === true ? { prompt: promptOptions } : {}),
    }) as ReturnType<(typeof inputSchemas)[M]['parse']>;
    let options: ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>;
    if (parsePromptWithInput === true) {
      options = (saved as { prompt?: unknown }).prompt as ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>;
    } else if (parsePromptWithInput === 'validate-only') {
      const checked = schema.safeParse({ ...data.input, question: request.question, prompt: promptOptions });
      if (!checked.success) throw fromZodError(checked.error);
      options = (checked.data as { prompt?: unknown }).prompt as ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>;
    } else {
      options = schema.shape.prompt.parse(promptOptions) as ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>;
    }
    return run(data, saved, request.question, options, {
      request,
      context,
      savedCurrentTime: request.result.currentTime,
      referenceTime: request.currentTime ?? request.result.currentTime,
      timingMode,
    });
  };
}

export const birthHandlers = {
  'astrolabe-range': makeSavedBirthHandler('astrolabe-range', '星盘出生范围结果缺少输入。', async (data, saved, question, options, { context, referenceTime, timingMode }) =>
    (await import('../../systems/astrolabe-range')).promptForSavedAstrolabeRange(data, saved, question, options, context, referenceTime, timingMode)),
  'astrolabe-synastry': makeSavedBirthHandler('astrolabe-synastry', '双盘结果缺少出生资料。', async (data, saved, question, options, { context, referenceTime, savedCurrentTime }) =>
    (await import('../../systems/astrolabe-synastry')).promptForSavedAstrolabeSynastryIndependent(data, saved, question, options, context, referenceTime ?? savedCurrentTime)),
  'astrolabe': makeSavedBirthHandler('astrolabe', '星盘结果缺少出生资料。', async (data, saved, question, options, { context, referenceTime, timingMode }) =>
    (await import('../../systems/astrolabe')).promptForSavedAstrolabeIndependent(data, saved, question, options, context, referenceTime, timingMode)),
  'bazi-ziwei': makeSavedBirthHandler('bazi-ziwei', '合参结果缺少出生资料。', async (data, saved, question, options, { context, referenceTime }) =>
    (await import('../../systems/bazi-ziwei')).promptForSavedBaziZiweiIndependent(data, saved, question, options, context, referenceTime), 'validate-only'),
  'ziwei-synastry': makeSavedBirthHandler('ziwei-synastry', '紫微双盘结果缺少双方出生资料。', async (data, saved, question, options, { context, savedCurrentTime, referenceTime }) =>
    (await import('../../systems/ziwei-synastry')).promptForSavedZiweiSynastryIndependent(data, saved, question, options, context, savedCurrentTime, referenceTime)),
  'ziwei': makeSavedBirthHandler('ziwei', '紫微结果缺少出生资料。', async (data, saved, question, options, { savedCurrentTime, referenceTime, timingMode }) =>
    (await import('../../systems/ziwei')).promptForSavedZiweiIndependent(data, saved, question, options, savedCurrentTime, referenceTime, timingMode), 'validate-only'),
  'qizheng-range': makeSavedBirthHandler('qizheng-range', '七政出生范围结果缺少输入。', async (data, saved, question, options, { context, referenceTime, timingMode }) =>
    (await import('../../systems/qizheng-range')).promptForSavedQizhengRange(data, saved, question, options, context, referenceTime, timingMode)),
  'qizheng': makeSavedBirthHandler('qizheng', '七政四余结果缺少出生资料。', async (data, saved, question, options, { context, referenceTime, timingMode }) =>
    (await import('../../systems/qizheng')).promptForSavedQizheng(data, saved, question, options, context, referenceTime, timingMode)),
  'suyao': makeSavedBirthHandler('suyao', '宿曜结果缺少出生资料。', async (data, saved, question, options, { savedCurrentTime }) =>
    (await import('../../systems/suyao')).promptForSavedSuyao(data, saved, question, options, savedCurrentTime)),
  'human-design': makeSavedBirthHandler('human-design', '人类图结果缺少出生资料。', async (data, saved, question, options, { savedCurrentTime }) =>
    (await import('../../systems/human-design')).promptForSavedHumanDesign(data, saved, question, options, savedCurrentTime)),
  'maya': makeSavedBirthHandler('maya', '玛雅历结果缺少出生资料。', async (data, saved, question, options, { savedCurrentTime }) => {
    const { question: _q, currentTime: _t, outputLanguage: _l, ...source } = saved;
    return (await import('../../systems/maya')).promptForSavedMaya(data, source, question, options, savedCurrentTime);
  }),
  'vedic': makeSavedBirthHandler('vedic', '印占结果缺少出生资料。', async (data, saved, question, options, { request, savedCurrentTime }) =>
    (await import('../../systems/vedic')).promptForSavedVedic(data, saved, question, options, request.currentTime ?? savedCurrentTime, savedCurrentTime)),
  'minglu': makeSavedBirthHandler('minglu', '命录结果缺少出生资料。', async (data, saved, question, options, { request, context, savedCurrentTime, referenceTime, timingMode }) => {
    const { question: _q, currentTime: _t, prompt: _p, ...source } = saved;
    const savedQuestion = typeof request.result.snapshotQuestion === 'string' ? request.result.snapshotQuestion : undefined;
    const savedPrompt = inputSchemas.minglu.shape.prompt.parse(request.result.promptOptions);
    return (await import('../../systems/minglu')).promptForSavedMinglu(data, source, question, options, context, savedCurrentTime, { timingMode, savedQuestion, savedPrompt, renderCurrentTime: referenceTime });
  }),
  'fortune': makeSavedBirthHandler('fortune', '运势结果缺少输入资料。', async (data, saved, question, options, { request, context, savedCurrentTime }) => {
    const { question: _q, prompt: _p, currentTime: _t, outputLanguage: _l, ...source } = saved;
    const savedOptions = inputSchemas.fortune.shape.prompt.parse(request.result.promptOptions);
    return (await import('../../systems/fortune')).promptForSavedFortune(data, source, question, options, savedCurrentTime, context, savedOptions);
  }),
  'bazi-synastry': makeSavedBirthHandler('bazi-synastry', '八字双盘结果缺少双方出生资料。', async (data, saved, question, options, { context, referenceTime }) =>
    (await import('../../systems/bazi-synastry')).promptForSavedBaziSynastryIndependent(data, saved, question, options, context, referenceTime), true),
  'bazi': makeSavedBirthHandler('bazi', '八字预览结果缺少原始出生资料。', async (data, saved, question, options, { context, savedCurrentTime, referenceTime, timingMode }) =>
    (await import('../../systems/bazi')).promptForBaziIndependent(data, saved, question, options, context, savedCurrentTime, referenceTime, timingMode), true),
  'qimen-lifetime': makeSavedBirthHandler('qimen-lifetime', '奇门终身局结果缺少原始出生资料。', async (data, saved, question, options, { referenceTime, timingMode }) => {
    const { qimenLifetimeSource, promptForQimenLifetime } = await import('../../systems/qimen-lifetime');
    return promptForQimenLifetime(data, qimenLifetimeSource(saved), question, options, referenceTime, timingMode);
  }, true),
} satisfies Partial<Record<Method, RepromptHandler>>;
