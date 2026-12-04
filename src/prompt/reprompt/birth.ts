import { inputSchemas, type Method } from '../../schemas/index';
import type { RuntimeContext } from '../../core/runtime-context';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import type { RepromptHandler } from './shared';
import { requireSavedInput } from './shared';

// Rebuild with the original inputs for the token digest, then render the follow-up
// from the same charts. These two methods have different prompt-dependent fields.
export async function rebuildBirthReprompt(
  method: 'bazi-ziwei' | 'minglu', input: unknown, question: string, prompt: unknown, context?: RuntimeContext,
  issuanceMode: FortuneTimingMode = 'auto',
) {
  if (method === 'bazi-ziwei') {
    const schema = inputSchemas[method];
    const saved = schema.parse(input);
    const options = schema.shape.prompt.parse(prompt) ?? (saved.prompt && { ...saved.prompt, includeClassics: false });
    const [{ baziZiweiIndependent, resolveBaziZiweiCandidate }, { evaluateBaziZiweiCorroboration }, { buildMethodSituationDigest }] = await Promise.all([
      import('../../systems/bazi-ziwei'), import('../../systems/bazi-ziwei-corroboration'), import('../../systems/situation-digest'),
    ]);
    const { data: rendered, prompt: renderedPrompt } = await baziZiweiIndependent({ ...saved, question, prompt: options }, context);
    const { input: renderedInput, corroboration: renderedCorroboration, ...charts } = rendered;
    const candidate = saved.prompt?.candidateIndex;
    const bazi = charts.charts.bazi.unknown;
    const ziwei = charts.charts.ziwei;
    const aligned = resolveBaziZiweiCandidate(charts.alignment, candidate);
    const corroboration = candidate === options?.candidateIndex || charts.alignment.kind === 'exact' ? renderedCorroboration
      : aligned && bazi && 'unknown' in ziwei
        ? evaluateBaziZiweiCorroboration(bazi.segments[aligned.baziIndex], ziwei.unknown.candidates[aligned.ziweiIndex].chart)
        : undefined;
    const { prompt: _renderedOptions, ...source } = renderedInput;
    const data = { input: { ...source, ...(saved.prompt ? { prompt: saved.prompt } : {}) }, ...charts,
      ...(corroboration ? { corroboration } : {}) };
    return { data, render: async () => {
      if (candidate === undefined || options?.candidateIndex !== undefined) return renderedPrompt;
      // Full reprompt keeps the saved candidate in its digest when no candidate is selected for display.
      const digest = buildMethodSituationDigest(method, data, question);
      const body = renderedPrompt.text.replace(/^【局势要点】\n[\s\S]*?\n\n/, '');
      return { text: digest.length ? `【局势要点】\n${digest.join('\n')}\n\n${body}` : body };
    } };
  }

  const schema = inputSchemas.minglu;
  const { question: originalQuestion, currentTime, prompt: savedOptions, outputLanguage: _language, ...source } = schema.parse(input);
  if (currentTime === undefined) throw new Error('追问令牌缺少原盘参考时间。');
  const options = schema.shape.prompt.parse(prompt);
  const { prepareMingluReplay } = await import('../../systems/minglu');
  return prepareMingluReplay(source, { originalQuestion, savedOptions, question, options, currentTime, issuanceMode }, context);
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
  | 'minglu';

function makeSavedBirthHandler<M extends BirthSavedMethod>(
  method: M,
  missingMessage: string,
  run: (
    data: unknown,
    saved: ReturnType<(typeof inputSchemas)[M]['parse']>,
    question: string,
    options: ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>,
    context: RuntimeContext | undefined,
    savedCurrentTime: string,
    referenceTime: string,
    timingMode?: FortuneTimingMode,
  ) => Promise<{ text: string }>,
): RepromptHandler {
  return async ({ request, data, promptOptions, context, timingMode }) => {
    requireSavedInput(data, missingMessage);
    const schema = inputSchemas[method];
    const saved = schema.parse({ ...data.input, question: request.question }) as ReturnType<(typeof inputSchemas)[M]['parse']>;
    const options = schema.shape.prompt.parse(promptOptions) as ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>;
    return run(data, saved, request.question, options, context, request.result.currentTime, request.currentTime ?? request.result.currentTime, timingMode);
  };
}

export const birthHandlers = {
  'astrolabe-range': makeSavedBirthHandler('astrolabe-range', '星盘出生范围结果缺少输入。', async (data, saved, question, options, context, _savedCurrentTime, referenceTime, timingMode) =>
    (await import('../../systems/astrolabe-range')).promptForSavedAstrolabeRange(data, saved, question, options, context, referenceTime, timingMode)),
  'astrolabe-synastry': makeSavedBirthHandler('astrolabe-synastry', '双盘结果缺少出生资料。', async (data, saved, question, options, context) =>
    (await import('../../systems/astrolabe-synastry')).promptForSavedAstrolabeSynastryIndependent(data, saved, question, options, context)),
  'astrolabe': makeSavedBirthHandler('astrolabe', '星盘结果缺少出生资料。', async (data, saved, question, options, context, _savedCurrentTime, referenceTime, timingMode) =>
    (await import('../../systems/astrolabe')).promptForSavedAstrolabeIndependent(data, saved, question, options, context, referenceTime, timingMode)),
  'bazi-ziwei': makeSavedBirthHandler('bazi-ziwei', '合参结果缺少出生资料。', async (data, saved, question, options, context) =>
    (await import('../../systems/bazi-ziwei')).promptForSavedBaziZiweiIndependent(data, saved, question, options, context)),
  'ziwei-synastry': makeSavedBirthHandler('ziwei-synastry', '紫微双盘结果缺少双方出生资料。', async (data, saved, question, options, context) =>
    (await import('../../systems/ziwei-synastry')).promptForSavedZiweiSynastryIndependent(data, saved, question, options, context)),
  'ziwei': makeSavedBirthHandler('ziwei', '紫微结果缺少出生资料。', async (data, saved, question, options, _context, savedCurrentTime, referenceTime, timingMode) =>
    (await import('../../systems/ziwei')).promptForSavedZiweiIndependent(data, saved, question, options, savedCurrentTime, referenceTime, timingMode)),
  'qizheng-range': makeSavedBirthHandler('qizheng-range', '七政出生范围结果缺少输入。', async (data, saved, question, options, context, _savedCurrentTime, referenceTime, timingMode) =>
    (await import('../../systems/qizheng-range')).promptForSavedQizhengRange(data, saved, question, options, context, referenceTime, timingMode)),
  'qizheng': makeSavedBirthHandler('qizheng', '七政四余结果缺少出生资料。', async (data, saved, question, options, context, _savedCurrentTime, referenceTime, timingMode) =>
    (await import('../../systems/qizheng')).promptForSavedQizheng(data, saved, question, options, context, referenceTime, timingMode)),
  'suyao': makeSavedBirthHandler('suyao', '宿曜结果缺少出生资料。', async (data, saved, question, options, _context, savedCurrentTime) =>
    (await import('../../systems/suyao')).promptForSavedSuyao(data, saved, question, options, savedCurrentTime)),
  'human-design': makeSavedBirthHandler('human-design', '人类图结果缺少出生资料。', async (data, saved, question, options, _context, savedCurrentTime) =>
    (await import('../../systems/human-design')).promptForSavedHumanDesign(data, saved, question, options, savedCurrentTime)),
  'maya': makeSavedBirthHandler('maya', '玛雅历结果缺少出生资料。', async (data, saved, question, options, _context, savedCurrentTime) => {
    const { question: _q, currentTime: _t, outputLanguage: _l, ...source } = saved;
    return (await import('../../systems/maya')).promptForSavedMaya(data, source, question, options, savedCurrentTime);
  }),
  'vedic': async ({ request, data, currentTime, promptOptions }) => {
    requireSavedInput(data, '印占结果缺少出生资料。');
    const saved = inputSchemas.vedic.parse({ ...data.input, question: request.question });
    const options = inputSchemas['vedic'].shape.prompt.parse(promptOptions);
    return (await import('../../systems/vedic')).promptForSavedVedic(data, saved, request.question, options, currentTime, request.result.currentTime);
  },
  'minglu': async ({ request, data, promptOptions, context, timingMode }) => {
    requireSavedInput(data, '命录结果缺少出生资料。');
    const schema = inputSchemas.minglu;
    const saved = schema.parse({ ...data.input, question: request.question });
    const options = schema.shape.prompt.parse(promptOptions);
    const { question: _q, currentTime: _t, prompt: _p, ...source } = saved;
    const savedQuestion = typeof request.result.snapshotQuestion === 'string' ? request.result.snapshotQuestion : undefined;
    const savedPrompt = schema.shape.prompt.parse(request.result.promptOptions);
    return (await import('../../systems/minglu')).promptForSavedMinglu(data, source, request.question, options, context, request.result.currentTime, { timingMode, savedQuestion, savedPrompt });
  },
  'fortune': async ({ request, data, promptOptions, context }) => {
    requireSavedInput(data, '运势结果缺少输入资料。');
    const saved = inputSchemas['fortune'].parse({ ...data.input, question: request.question });
    const options = inputSchemas['fortune'].shape.prompt.parse(promptOptions);
    const { question: _q, prompt: _p, ...source } = saved;
    return (await import('../../systems/fortune')).promptForSavedFortune(data, source, request.question, options, request.result.currentTime, context);
  },
  'bazi-synastry': async ({ request, data, promptOptions, context }) => {
    requireSavedInput(data, '八字双盘结果缺少双方出生资料。');
    const saved = inputSchemas['bazi-synastry'].parse({ ...data.input, question: request.question, prompt: promptOptions });
    const module = await import('../../systems/bazi-synastry');
    return await module.promptForSavedBaziSynastryIndependent(data, { person1: saved.person1, person2: saved.person2, relationship: saved.relationship, ...(saved.referenceTime ? { referenceTime: saved.referenceTime } : {}), ...(saved.syncYears ? { syncYears: saved.syncYears } : {}), compareCandidates: saved.compareCandidates, comparisonPage: saved.comparisonPage }, request.question, saved.prompt, context);
  },
  'bazi': async ({ request, data, promptOptions, context, timingMode }) => {
    requireSavedInput(data, '八字预览结果缺少原始出生资料。');
    const saved = inputSchemas['bazi'].parse({ ...data.input, question: request.question, prompt: promptOptions });
    const { birth, birthRange, gender, referenceTime, timelineYear, dailyRange, rules, prompt: options } = saved;
    const module = await import('../../systems/bazi');
    return await module.promptForBaziIndependent(data, { birth, birthRange, gender, referenceTime, timelineYear, dailyRange, rules }, request.question, options, context, request.result.currentTime, request.currentTime ?? request.result.currentTime, timingMode);
  },
  'qimen-lifetime': async ({ request, data, promptOptions, timingMode }) => {
    requireSavedInput(data, '奇门终身局结果缺少原始出生资料。');
    const saved = inputSchemas['qimen-lifetime'].parse({ ...data.input, question: request.question, prompt: promptOptions });
    const { birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange, prompt: options } = saved;
    const module = await import('../../systems/qimen-lifetime');
    const source = { birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange };
    return module.promptForQimenLifetime(data, source, request.question, options, request.currentTime ?? request.result.currentTime, timingMode);
  },
} satisfies Partial<Record<Method, RepromptHandler>>;
