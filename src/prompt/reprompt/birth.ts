import { DomainError } from '../../core/domain-error';
import { inputSchemas, type Method } from '../../schemas/index';
import type { RuntimeContext } from '../../core/runtime-context';
import type { RebuildMethod } from '../../core/method-capabilities';
import type { FortuneTimingMode } from '../../router-model/fortune-timing-provider';
import type { RepromptHandler, RepromptOutput } from './shared';
import { requireSavedInput } from './shared';
import { parsePromptDocument, prependSection, removeSections, renderPromptDocument } from '../prompt-document';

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
    const schema = inputSchemas[method];
    const saved = input;
    const options = schema.shape.prompt.parse(prompt) ?? (saved.prompt && { ...saved.prompt, includeClassics: false });
    const [{ baziZiweiIndependent, buildBaziZiweiPromptMeta, resolveBaziZiweiCandidate }, { evaluateBaziZiweiCorroboration }, { buildMethodSituationDigest }] = await Promise.all([
      import('../../systems/bazi-ziwei'), import('../../systems/bazi-ziwei-corroboration'), import('../../systems/situation-digest'),
    ]);
    const { data: rendered, prompt: renderedPrompt } = await baziZiweiIndependent({ ...saved, question, prompt: options }, context);
    const { input: renderedInput, charts: chartData, alignment, corroboration: renderedCorroboration, ...rest } = rendered;
    const candidate = saved.prompt?.candidateIndex;
    const bazi = chartData.bazi.unknown;
    const ziwei = chartData.ziwei;
    const aligned = resolveBaziZiweiCandidate(alignment, candidate);
    const corroboration = candidate === options?.candidateIndex || alignment.kind === 'exact' ? renderedCorroboration
      : aligned && bazi && 'unknown' in ziwei
        ? evaluateBaziZiweiCorroboration(bazi.segments[aligned.baziIndex], ziwei.unknown.candidates[aligned.ziweiIndex].chart)
        : undefined;
    const { prompt: _renderedOptions, ...source } = renderedInput;
    const data = {
      input: { ...source, ...(saved.prompt ? { prompt: saved.prompt } : {}) },
      charts: chartData,
      alignment,
      ...(corroboration ? { corroboration } : {}),
      ...rest,
    };
    const promptMeta = buildBaziZiweiPromptMeta(data);
    return { data, render: async () => {
      const promptToUse = renderCurrentTime !== undefined && renderCurrentTime !== saved.currentTime
        ? (await baziZiweiIndependent({ ...saved, currentTime: renderCurrentTime, question, prompt: options }, context)).prompt
        : renderedPrompt;
      if (candidate === undefined || options?.candidateIndex !== undefined) return { ...promptToUse, promptMeta };
      // Full reprompt keeps the saved candidate in its digest when no candidate is selected for display.
      const digest = buildMethodSituationDigest(method, data, question);
      let doc = removeSections(parsePromptDocument(promptToUse.text), '【局势要点】');
      if (digest.length) doc = prependSection(doc, { header: '【局势要点】', body: digest.join('\n') });
      return { text: renderPromptDocument(doc), promptMeta };
    } };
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
  parsePromptWithInput = false,
): RepromptHandler {
  return async ({ request, data, promptOptions, context, timingMode }) => {
    requireSavedInput(data, missingMessage);
    const schema = inputSchemas[method];
    const saved = schema.parse({
      ...data.input,
      question: request.question,
      ...(parsePromptWithInput ? { prompt: promptOptions } : {}),
    }) as ReturnType<(typeof inputSchemas)[M]['parse']>;
    const options = (
      parsePromptWithInput
        ? (saved as { prompt?: unknown }).prompt
        : schema.shape.prompt.parse(promptOptions)
    ) as ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>;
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
  'astrolabe-synastry': makeSavedBirthHandler('astrolabe-synastry', '双盘结果缺少出生资料。', async (data, saved, question, options, { context }) =>
    (await import('../../systems/astrolabe-synastry')).promptForSavedAstrolabeSynastryIndependent(data, saved, question, options, context)),
  'astrolabe': makeSavedBirthHandler('astrolabe', '星盘结果缺少出生资料。', async (data, saved, question, options, { context, referenceTime, timingMode }) =>
    (await import('../../systems/astrolabe')).promptForSavedAstrolabeIndependent(data, saved, question, options, context, referenceTime, timingMode)),
  'bazi-ziwei': makeSavedBirthHandler('bazi-ziwei', '合参结果缺少出生资料。', async (data, saved, question, options, { context, savedCurrentTime, referenceTime }) =>
    (await import('../../systems/bazi-ziwei')).promptForSavedBaziZiweiIndependent(data, saved, question, options, context, savedCurrentTime, referenceTime)),
  'ziwei-synastry': makeSavedBirthHandler('ziwei-synastry', '紫微双盘结果缺少双方出生资料。', async (data, saved, question, options, { context, savedCurrentTime, referenceTime }) =>
    (await import('../../systems/ziwei-synastry')).promptForSavedZiweiSynastryIndependent(data, saved, question, options, context, savedCurrentTime, referenceTime)),
  'ziwei': makeSavedBirthHandler('ziwei', '紫微结果缺少出生资料。', async (data, saved, question, options, { savedCurrentTime, referenceTime, timingMode }) =>
    (await import('../../systems/ziwei')).promptForSavedZiweiIndependent(data, saved, question, options, savedCurrentTime, referenceTime, timingMode)),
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
  'fortune': makeSavedBirthHandler('fortune', '运势结果缺少输入资料。', async (data, saved, question, options, { context, savedCurrentTime }) => {
    const { question: _q, prompt: _p, ...source } = saved;
    return (await import('../../systems/fortune')).promptForSavedFortune(data, source, question, options, savedCurrentTime, context);
  }),
  'bazi-synastry': makeSavedBirthHandler('bazi-synastry', '八字双盘结果缺少双方出生资料。', async (data, saved, question, options, { context, savedCurrentTime, referenceTime }) => {
    const source = {
      person1: saved.person1, person2: saved.person2, relationship: saved.relationship,
      ...(saved.referenceTime ? { referenceTime: saved.referenceTime } : {}),
      ...(saved.syncYears ? { syncYears: saved.syncYears } : {}),
      ...(saved.rules ? { rules: saved.rules } : {}),
      compareCandidates: saved.compareCandidates, comparisonPage: saved.comparisonPage,
    };
    return (await import('../../systems/bazi-synastry')).promptForSavedBaziSynastryIndependent(data, source, question, options, context, referenceTime ?? savedCurrentTime);
  }, true),
  'bazi': makeSavedBirthHandler('bazi', '八字预览结果缺少原始出生资料。', async (data, saved, question, options, { context, savedCurrentTime, referenceTime, timingMode }) => {
    const { birth, birthRange, gender, referenceTime: ref, timelineYear, dailyRange, rules } = saved;
    return (await import('../../systems/bazi')).promptForBaziIndependent(data, { birth, birthRange, gender, referenceTime: ref, timelineYear, dailyRange, rules }, question, options, context, savedCurrentTime, referenceTime, timingMode);
  }, true),
  'qimen-lifetime': makeSavedBirthHandler('qimen-lifetime', '奇门终身局结果缺少原始出生资料。', async (data, saved, question, options, { referenceTime, timingMode }) => {
    const { birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange } = saved;
    return (await import('../../systems/qimen-lifetime')).promptForQimenLifetime(data, { birth, birthRange, name, gender, method, juMethod, topics, stagePolicy, periodRange }, question, options, referenceTime, timingMode);
  }, true),
} satisfies Partial<Record<Method, RepromptHandler>>;
