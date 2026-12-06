import { DomainError } from '../../core/domain-error';
import { NO_PROMPT_MESSAGES } from '../../core/method-capabilities';
import type { RuntimeContext } from '../../core/runtime-context';
import { inputSchemas, type Method } from '../../schemas/index';
import { requireSavedInput, rejectPromptOptions, withPromptMeta, type RepromptHandler, type RepromptOutput } from './shared';

type PromptedReferenceMethod = 'chinese-name' | 'chinese-naming' | 'number-energy' | 'almanac' | 'residential' | 'xuankong' | 'bazhai';
type PromptlessReferenceMethod = 'zhouyi' | 'calendar' | 'bazi-reverse' | 'character-query' | 'instant';

function savedReferenceHandler<M extends PromptedReferenceMethod>(
  method: M,
  missingMessage: string,
  run: (
    data: Record<string, unknown>,
    saved: ReturnType<(typeof inputSchemas)[M]['parse']>,
    question: string,
    options: ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>,
    context: RuntimeContext | undefined,
  ) => Promise<RepromptOutput> | RepromptOutput,
): RepromptHandler {
  return async ({ request, data, promptOptions, context }) => {
    requireSavedInput(data, missingMessage);
    const schema = inputSchemas[method];
    const saved = schema.parse({ ...data.input, question: request.question }) as ReturnType<(typeof inputSchemas)[M]['parse']>;
    const options = schema.shape.prompt.parse(promptOptions) as ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>;
    return run(data, saved, request.question, options, context);
  };
}

function promptlessReferenceHandler<M extends PromptlessReferenceMethod>(
  method: M,
  missingMessage: string | null,
  rejectMessage: string,
  buildInput: (data: Record<string, unknown>, question: string) => unknown,
  run: (
    data: Record<string, unknown>,
    saved: ReturnType<(typeof inputSchemas)[M]['parse']>,
    question: string,
    context: RuntimeContext | undefined,
  ) => Promise<RepromptOutput> | RepromptOutput,
): RepromptHandler {
  return async ({ request, data, promptOptions, context }) => {
    if (missingMessage) requireSavedInput(data, missingMessage);
    rejectPromptOptions(promptOptions, rejectMessage);
    const saved = inputSchemas[method].parse(buildInput(data, request.question)) as ReturnType<(typeof inputSchemas)[M]['parse']>;
    return run(data, saved, request.question, context);
  };
}

function chineseNameHandler<M extends 'chinese-name' | 'chinese-naming'>(
  method: M,
  promptFor: (data: Record<string, unknown>, source: Omit<ReturnType<(typeof inputSchemas)[M]['parse']>, 'question' | 'currentTime'>, question: string, options: ReturnType<(typeof inputSchemas)[M]['shape']['prompt']['parse']>, context: RuntimeContext | undefined) => Promise<RepromptOutput>,
) {
  return savedReferenceHandler(method, '姓名结果缺少输入资料。', (data, saved, question, options, context) => {
    const { question: _question, currentTime: _time, ...source } = saved;
    return promptFor(data, source, question, options, context);
  });
}

export const referenceHandlers = {
  'zhouyi': promptlessReferenceHandler('zhouyi', '周易结果缺少查询资料。', NO_PROMPT_MESSAGES.zhouyi, (data) => data.input, async (data, saved, question, context) => {
    const mod = await import('../../systems/zhouyi');
    return withPromptMeta(mod.promptForZhouyi(data, saved, question, context), mod.buildZhouyiPromptMeta(data as Parameters<typeof mod.buildZhouyiPromptMeta>[0]));
  }),
  'calendar': promptlessReferenceHandler('calendar', '历法结果缺少输入资料。', NO_PROMPT_MESSAGES.calendar, (data) => data.input, async (data, saved, question) => {
    const mod = await import('../../systems/calendar-tool');
    return withPromptMeta(mod.promptForCalendar(data, saved, question), mod.buildCalendarToolPromptMeta());
  }),
  'bazi-reverse': promptlessReferenceHandler('bazi-reverse', '四柱反推结果缺少输入资料。', NO_PROMPT_MESSAGES['bazi-reverse'], (data) => data.input, async (data, saved, question) =>
    (await import('../../systems/bazi-reverse')).promptForBaziReverse(data, saved, question)),
  'chinese-name': chineseNameHandler('chinese-name', async (data, source, question, options, context) => {
    const mod = await import('../../systems/chinese-name');
    return withPromptMeta(
      mod.promptForSavedChineseName(data, source, question, options, context?.characterShard, context?.characterIndex, context?.staticDataset),
      mod.buildChineseNamePromptMeta(data as Parameters<typeof mod.buildChineseNamePromptMeta>[0]),
    );
  }),
  'chinese-naming': chineseNameHandler('chinese-naming', async (data, source, question, options, context) => {
    const mod = await import('../../systems/chinese-naming');
    return withPromptMeta(
      mod.promptForSavedChineseNaming(data, source, question, options, context?.characterShard, context?.characterIndex, context?.staticDataset),
      mod.buildChineseNamingPromptMeta(data as Parameters<typeof mod.buildChineseNamingPromptMeta>[0]),
    );
  }),
  'character-query': promptlessReferenceHandler('character-query', null, NO_PROMPT_MESSAGES['character-query'], (data, question) => ({ query: data.query, question }), async (data, saved, question, context) => {
    const mod = await import('../../systems/character-query');
    return withPromptMeta(
      mod.promptForSavedCharacterQuery(data, saved.query, question, context?.characterShard, context?.characterIndex),
      mod.buildCharacterQueryPromptMeta(data as Parameters<typeof mod.buildCharacterQueryPromptMeta>[0]),
    );
  }),
  'number-energy': savedReferenceHandler('number-energy', '数字能量结果缺少号码资料。', async (data, saved, question, options) =>
    (await import('../../systems/number-energy')).promptForSavedNumberEnergy(data, saved, question, options)),
  'instant': promptlessReferenceHandler('instant', '即时盘缺少起盘资料。', NO_PROMPT_MESSAGES.instant, (data, question) => ({ ...data.input as object, question }), async (data, saved, question, context) => {
    const mod = await import('../../systems/instant');
    return withPromptMeta(mod.promptForSavedInstant(data, saved, question, context), mod.buildInstantPromptMeta());
  }),
  'almanac': savedReferenceHandler('almanac', '黄历结果缺少原始资料。', async (data, saved, question, options, context) => {
    const mod = await import('../../systems/almanac');
    return withPromptMeta(
      mod.promptForSavedAlmanac(data, saved, question, options, context),
      mod.buildAlmanacPromptMeta(data as Parameters<typeof mod.buildAlmanacPromptMeta>[0], options),
    );
  }),
  'huangji-jingshi': async ({ request, data, currentTime, promptOptions }) => {
    if (data.kind === 'range') {
      requireSavedInput(data, '皇极经世范围结果缺少原始输入。');
      const original = data.input;
      const input = inputSchemas['huangji-jingshi'].parse({ huangji: original.huangji, range: original.range, question: request.question, prompt: promptOptions });
      if (input.huangji.mode !== 'datetime') throw new DomainError('INPUT_VALIDATION_ERROR', '皇极范围仅支持年月日时模式。', { path: 'result.data.input' });
      const module = await import('../../systems/huangji-chart');
      return withPromptMeta(
        module.promptForHuangjiRange(data, { ...input, huangji: input.huangji }, currentTime),
        module.buildHuangjiPromptMeta(true),
      );
    }
    const input = inputSchemas['huangji-jingshi'].parse({ huangji: data.input, question: request.question, prompt: promptOptions });
    if (input.huangji.mode === 'reference') {
      const module = await import('../../systems/huangji-tables');
      return withPromptMeta(
        module.promptForHuangjiReference(data, { ...input, huangji: input.huangji }, currentTime),
        module.buildHuangjiReferencePromptMeta(),
      );
    }
    const module = await import('../../systems/huangji-chart');
    return withPromptMeta(
      module.promptForHuangjiChart(data, { ...input, huangji: input.huangji }, currentTime),
      module.buildHuangjiPromptMeta(false),
    );
  },
  'residential': savedReferenceHandler('residential', '住宅风水结果缺少原始资料。', async (data, saved, question, options) =>
    (await import('../../systems/residential')).promptForSavedResidential(data, saved, question, options)),
  'xuankong': savedReferenceHandler('xuankong', '玄空结果缺少原始资料。', async (data, saved, question, options) =>
    (await import('../../systems/xuankong')).promptForSavedXuankong(data, saved, question, options)),
  'bazhai': savedReferenceHandler('bazhai', '八宅结果缺少原始资料。', async (data, saved, question, options) =>
    (await import('../../systems/bazhai')).promptForSavedBazhai(data, { person: saved.person, house: saved.house }, question, options)),
} satisfies Partial<Record<Method, RepromptHandler>>;
