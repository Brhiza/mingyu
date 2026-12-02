import {
  AGENT_TOOL_CALL_LIMIT_FINISH_REASON,
  isInterruptedAgentFinishReason,
  MAX_AGENT_TOOL_CALLS_PER_ROUND,
  normalizeAgentProviderOrigin,
  streamAgentCompletion,
  type AgentApiMessage,
  type AgentProviderOrigin,
  type AgentToolCall,
  type AgentToolDefinition,
  type AiConfig,
  type StreamAgentTurnResult,
} from './ai';
import { warnDev } from './lib/dev-log';
import { toCompactResult, unpackRepromptToken, type CompactableCalculationResult } from './compact';
import { inputSchemas, methodIds, methodLabels, type Method } from './schema';
import { runCalculateInBackground, runRepromptInBackground } from './workers/calc-runner';
import {
  BIRTH_TIME_OPTIONS,
  type PersonalCase,
} from './v2-ui/cases-store';
import { toV2BirthPayload } from './v2-ui/case-birth';
import {
  buildCompatibilityChartPayload,
  buildPersonalChartPayload,
  isCompatibilityChartMethod,
  isPersonalChartMethod,
  type CompatibilityChartTabId,
  type PersonalChartTabId,
} from './v2-ui/chart-payloads';
import { readWebAiConfig } from './web-ai';
import { formatInputError } from './input-error';
import { applyGlobalRulesToPayload, loadGlobalRules } from './web-settings';
import { normalizeAgentToolInput, normalizeRelationshipValue } from './tool-input-normalizer';
import { isSynastryRelationship, type SynastryRelationship } from './systems/focus-presets';

import {
  AGENT_ACTIVE_SESSION_KEY,
  AGENT_SESSIONS_STORAGE_KEY,
  createEmptyAgentSession,
  loadActiveAgentSessionId,
  loadAgentSessions,
  saveActiveAgentSessionId,
  type AgentChatMessage,
  type AgentChatSession,
  type AgentHistoryMessage,
  type AgentResultSummary,
  type AgentToolTrace,
} from './web-agent-storage';

export {
  AGENT_ACTIVE_SESSION_KEY,
  AGENT_SESSIONS_STORAGE_KEY,
  createEmptyAgentSession,
  loadActiveAgentSessionId,
  loadAgentSessions,
  saveActiveAgentSessionId,
  type AgentChatMessage,
  type AgentChatSession,
  type AgentResultSummary,
  type AgentToolTrace,
};

import { METHOD_CATEGORY_GROUPS } from './method-registry';

const MAX_TOOL_ROUNDS = 8;
const TOOL_CALL_LIMIT_MESSAGE = `模型返回的工具调用超出单轮限制（最多 ${MAX_AGENT_TOOL_CALLS_PER_ROUND} 次，参数和标识长度有限）。请缩小问题范围后重试。`;

export const AGENT_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_methods',
      description: '列出命语项目里所有可调用的算命、占卜、命盘、风水、择吉、姓名与典籍工具（method 标识与中文名称）。',
      parameters: {
        type: 'object',
        properties: {
          category: {
            type: 'string',
            enum: ['mingli', 'ziwei-astro', 'qimen-liuren', 'divination', 'fengshui', 'name-classics'],
            description: '可选，按分类筛选：mingli(命理合参)、ziwei-astro(紫微星象)、qimen-liuren(奇门六壬)、divination(占卜灵签)、fengshui(风水择日)、name-classics(姓名典籍)',
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_method_schema',
      description: '获取指定术数方法的入参示例（example）、完整 JSON Schema 与提示词选项。在不确定某工具需要什么参数时优先调用。',
      parameters: {
        type: 'object',
        properties: {
          method: {
            type: 'string',
            description: '术数方法标识，例如 bazi, ziwei, liuyao, meihua, qimen, liuren, xiaoliuren, tarot, lenormand, ssgw, sanshan-shengbei, zhuge, almanac, number-energy, chinese-name, chinese-naming, random-divination 等',
          },
        },
        required: ['method'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'calculate',
      description: '在本地执行算命、占卜或排盘计算工具，返回结构化摘要（summary）、解析依据文本（promptText）和用于后续追问的 repromptToken。',
      parameters: {
        type: 'object',
        properties: {
          method: {
            type: 'string',
            description: '术数方法标识（如 liuyao, bazi, ziwei, tarot, qimen, liuren, meihua, xiaoliuren, almanac 等）',
          },
          input: {
            type: 'object',
            description: '传给该术数方法的 JSON 参数对象，通常含 question 及该术数所需字段。可用 caseId 自动填入本轮附加的个人档案；若双方均已附加，合盘可传 caseId、partnerCaseId 与 relationship（如 marriage/career）。',
            additionalProperties: true,
          },
          outputLanguage: { type: 'string', maxLength: 64, description: '可选的解读语言标签或名称（如 en、zh-TW）；input.outputLanguage 优先。' },
        },
        required: ['method', 'input'],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'reprompt',
      description: '基于原盘继续追问。使用 calculate 返回的 repromptToken，或同时提供 method 与完整 result。',
      parameters: {
        type: 'object',
        properties: {
          repromptToken: {
            type: 'string',
            description: '上一次 calculate 返回的 repromptToken',
          },
          method: { type: 'string', description: '完整原盘的术数方法标识。' },
          result: { type: 'object', description: '上一次 calculate 返回的完整原盘。', additionalProperties: true },
          question: {
            type: 'string',
            description: '用户的追问问题',
          },
          currentTime: { type: 'string', format: 'date-time', description: '可选的追问参考时间，须含时区。' },
          outputLanguage: { type: 'string', maxLength: 64, description: '可选的解读语言标签或名称；省略时沿用原盘。' },
          prompt: {
            type: 'object',
            description: '可选的提示词选项（如流派或焦点主题）',
            additionalProperties: true,
          },
        },
        required: ['question'],
        oneOf: [
          { required: ['repromptToken'], not: { required: ['result'] } },
          { required: ['method', 'result'], not: { required: ['repromptToken'] } },
        ],
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'list_personal_cases',
      description: '读取本轮已附加的个人档案。若指定 method（如 bazi、ziwei、astrolabe、minglu），会附带可传给 calculate 的 suggestedInput。',
      parameters: {
        type: 'object',
        properties: {
          method: {
            type: 'string',
            description: '可选的目标命盘方法，用于生成可直接用于 calculate 的 suggestedInput',
          },
        },
        additionalProperties: false,
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'get_current_time',
      description: '获取当前本地日期时间、ISO 时间戳、时区以及用户在全局设置中配置的默认时间口径与参考地点。',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
    },
  },
] as const satisfies readonly AgentToolDefinition[];

function summarizeCaseForAgent(record: PersonalCase, activeId: string | null, method?: string) {
  const timeOption =
    typeof record.timeIndex === 'number'
      ? BIRTH_TIME_OPTIONS.find((item) => item.index === record.timeIndex)?.label
      : record.timeIndex === 'unknown'
        ? '未知时辰'
        : undefined;
  const clockLabel =
    typeof record.birthHour === 'number' && typeof record.birthMinute === 'number'
      ? `${String(record.birthHour).padStart(2, '0')}:${String(record.birthMinute).padStart(2, '0')}`
      : timeOption ?? '未知时间';

  let suggestedInput: Record<string, unknown> | undefined;
  if (method === 'fortune') {
    try {
      const hasKnownTime = record.timeIndex !== 'unknown';
      const birth = toV2BirthPayload(record, {
        method: 'bazi',
        forcePreciseBirthPlace: hasKnownTime,
      });
      suggestedInput = {
        question: '请结合个人命局推演运势重点。',
        scope: 'daily',
        birth,
        gender: record.gender,
        ...(record.name ? { caseName: record.name } : {}),
        ...(record.latitude !== undefined && record.longitude !== undefined
          ? {
              location: {
                latitude: record.latitude,
                longitude: record.longitude,
                ...(record.birthPlace ? { locationName: record.birthPlace } : {}),
              },
            }
          : {}),
      };
    } catch (err) {
      warnDev('web-agent', '构建运势建议入参失败', err);
    }
  } else if (method && isPersonalChartMethod(method)) {
    try {
      suggestedInput = buildPersonalChartPayload(record, method as PersonalChartTabId);
    } catch (err) {
      warnDev('web-agent', '构建排盘建议入参失败', err);
    }
  }

  return {
    id: record.id,
    name: record.name,
    gender: record.gender,
    calendar: record.calendar ?? record.dateType ?? 'solar',
    isLeapMonth: Boolean(record.isLeapMonth),
    year: record.year,
    month: record.month,
    day: record.day,
    timeLabel: clockLabel,
    birthPlace: record.birthPlace || undefined,
    useTrueSolarTime: Boolean(record.useTrueSolarTime),
    isActive: record.id === activeId,
    ...(suggestedInput ? { suggestedInput } : {}),
  };
}

function formatToolDisplayLabel(name: string, args: Record<string, unknown>): string {
  const method = typeof args.method === 'string' && methodIds.includes(args.method as Method)
    ? (args.method as Method)
    : undefined;
  const methodName = method ? methodLabels[method] : undefined;

  if (name === 'list_methods') return '浏览可用术数工具';
  if (name === 'get_method_schema') return methodName ? `查看「${methodName}」参数格式` : '查看术数参数格式';
  if (name === 'calculate') return methodName ? `调用「${methodName}」` : '执行排盘占卜';
  if (name === 'reprompt') return '基于原盘重新推演';
  if (name === 'list_personal_cases') return '读取个人档案命造';
  if (name === 'get_current_time') return '获取当前时间与历法口径';
  return name;
}

function buildResultSummary(raw: unknown): AgentResultSummary | undefined {
  if (!raw || typeof raw !== 'object' || !('summary' in raw)) return undefined;
  const summary = (raw as { summary?: unknown }).summary;
  if (!summary || typeof summary !== 'object') return undefined;
  const rec = summary as Record<string, unknown>;
  const title = typeof rec.title === 'string' ? rec.title : undefined;
  const tags = Array.isArray(rec.tags)
    ? rec.tags.filter((item): item is string => typeof item === 'string')
    : undefined;
  const lines = Array.isArray(rec.lines)
    ? rec.lines.filter((item): item is string => typeof item === 'string')
    : undefined;
  if (!title && !tags?.length && !lines?.length) return undefined;
  return { title, tags, lines };
}

export async function restoreToolTraceResult(trace: AgentToolTrace): Promise<{
  method: Method;
  payload: Record<string, unknown>;
  result: { summary?: unknown; prompt?: { text: string }; data?: unknown };
} | null> {
  if (!trace.method) return null;
  const method = trace.method;
  const payload = trace.payload ?? {};
  if (trace.fullResult && typeof trace.fullResult === 'object') {
    return {
      method,
      payload,
      result: trace.fullResult as { summary?: unknown; prompt?: { text: string }; data?: unknown },
    };
  }
  if (trace.repromptToken) {
    const unpacked = await unpackRepromptToken(trace.repromptToken);
    const question =
      trace.question?.trim() ||
      (typeof payload.question === 'string' && payload.question.trim()) ||
      '请综合解读当前盘面重点。';
    const reprompted = await runRepromptInBackground<{ prompt: { text: string } }>({
      method: unpacked.method as Method,
      result: unpacked,
      question,
      ...(unpacked.promptOptions !== undefined ? { prompt: unpacked.promptOptions } : {}),
    });
    return {
      method,
      payload,
      result: {
        ...unpacked,
        ...(trace.summary ? { summary: trace.summary } : {}),
        prompt: reprompted.prompt,
      },
    };
  }
  if (Object.keys(payload).length > 0) {
    const recalculated = await runCalculateInBackground(method, payload, {
      promptGuidance: loadGlobalRules().prompt,
    });
    return {
      method,
      payload,
      result: recalculated as { summary?: unknown; prompt?: { text: string }; data?: unknown },
    };
  }
  return null;
}

function validateAgentToolCall(call: AgentToolCall): Record<string, unknown> | undefined {
  if (!call.id.trim() || call.type !== 'function') return;
  const definition = AGENT_TOOLS.find((tool) => tool.function.name === call.function.name);
  if (!definition) return;
  let args: Record<string, unknown>;
  try {
    args = JSON.parse(call.function.arguments);
  } catch {
    return;
  }
  if (!args || typeof args !== 'object' || Array.isArray(args)) return;
  const { properties, required = [] } = definition.function.parameters as {
    properties: Record<string, { type: string; enum?: string[] }>;
    required?: string[];
  };
  if (required.some((key) => !Object.hasOwn(args, key))) return;
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key)) return;
    const property = properties[key];
    if (typeof value !== property.type || (property.type === 'object' && (!value || Array.isArray(value)))
      || (property.enum && !property.enum.includes(value as string))) return;
  }
  return args;
}

type AgentToolResult = { contentForModel: string; tracePatch: Partial<AgentToolTrace> };
type AgentToolName = (typeof AGENT_TOOLS)[number]['function']['name'];
type AgentCaseAccess = {
  allowedCaseIds: ReadonlySet<string>;
  cases: ReadonlyMap<string, PersonalCase>;
  attachedCaseId: string | null;
};
type AgentToolHandler = (
  args: Record<string, unknown>, label: string, signal: AbortSignal | undefined, caseAccess: AgentCaseAccess,
) => AgentToolResult | Promise<AgentToolResult>;

function listAgentMethods(category: unknown) {
  const groups = METHOD_CATEGORY_GROUPS.filter((group) => !category || group.id === category).map((group) => ({
    id: group.id,
    label: group.label,
    methods: group.methods.map((id) => ({
      id,
      label: methodLabels[id],
      description: inputSchemas[id].description ?? methodLabels[id],
    })),
  }));
  return { count: methodIds.length, categories: groups };
}

const agentToolHandlers: Record<AgentToolName, AgentToolHandler> = {
  list_methods: (parsedArgs, displayLabel) => {
    const out = listAgentMethods(parsedArgs.category);
    return {
      contentForModel: JSON.stringify(out),
      tracePatch: {
        label: displayLabel,
        status: 'success',
        outputPreview: `已列出 ${out.categories.reduce((acc, g) => acc + g.methods.length, 0)} 项术数工具`,
      },
    };
  },
  get_method_schema: async (parsedArgs, displayLabel, signal) => {
    const method = parsedArgs.method as Method;
    if (!methodIds.includes(method)) {
      return {
        contentForModel: JSON.stringify({
          error: `未知的术数方法：${String(parsedArgs.method)}`,
          availableMethods: methodIds,
        }),
        tracePatch: {
          label: displayLabel,
          status: 'error',
          errorMessage: `未知术数：${String(parsedArgs.method)}`,
        },
      };
    }
    const [{ z }, { webExamples }, { getPromptCatalog }] = await Promise.all([
      import('zod'),
      import('./web-examples'),
      import('./catalog'),
    ]);
    signal?.throwIfAborted();
    const out = {
      method,
      label: methodLabels[method],
      description: inputSchemas[method].description ?? methodLabels[method],
      example: webExamples[method],
      inputSchema: z.toJSONSchema(inputSchemas[method]),
      promptCatalog: getPromptCatalog([method])[method] ?? null,
    };
    return {
      contentForModel: JSON.stringify(out),
      tracePatch: {
        label: displayLabel,
        status: 'success',
        method,
        methodLabel: methodLabels[method],
        outputPreview: `已获取「${methodLabels[method]}」参数格式与示例`,
      },
    };
  },
  list_personal_cases: (parsedArgs, displayLabel, _signal, { allowedCaseIds, cases, attachedCaseId }) => {
    if (!allowedCaseIds.size) throw new Error('请先附加本轮需要使用的个人档案。');
    const targetMethod = typeof parsedArgs.method === 'string' ? parsedArgs.method : undefined;
    const items = [...cases.values()].map((item) => summarizeCaseForAgent(item, attachedCaseId, targetMethod));
    return {
      contentForModel: JSON.stringify({
        count: items.length,
        activeCaseId: attachedCaseId,
        cases: items,
      }),
      tracePatch: {
        label: displayLabel,
        status: 'success',
        outputPreview: `读取到 ${items.length} 份已附加档案`,
      },
    };
  },
  get_current_time: (_parsedArgs, displayLabel) => {
    const rules = loadGlobalRules();
    const now = new Date();
    const out = {
      iso: now.toISOString(),
      localString: now.toLocaleString('zh-CN', { hour12: false }),
      defaultTimeStandard: rules.time.defaultTimeStandard,
      defaultPlace: {
        displayName: rules.time.defaultPlaceDisplayName,
        longitude: rules.time.defaultPlaceLongitude,
        latitude: rules.time.defaultPlaceLatitude,
      },
    };
    return {
      contentForModel: JSON.stringify(out),
      tracePatch: {
        label: displayLabel,
        status: 'success',
        outputPreview: `当前时间：${out.localString}`,
      },
    };
  },
  calculate: async (parsedArgs, displayLabel, signal, { allowedCaseIds, cases }) => {
    const method = parsedArgs.method as Method;
    if (!methodIds.includes(method)) {
      return {
        contentForModel: JSON.stringify({
          error: `未知术数方法：${String(parsedArgs.method)}`,
          availableMethods: methodIds,
        }),
        tracePatch: {
          label: displayLabel,
          status: 'error',
          errorMessage: `未知术数：${String(parsedArgs.method)}`,
        },
      };
    }
    const rawInput =
      parsedArgs.input && typeof parsedArgs.input === 'object' && !Array.isArray(parsedArgs.input)
        ? ({ ...(parsedArgs.input as Record<string, unknown>) })
        : {};
    if (parsedArgs.outputLanguage !== undefined && rawInput.outputLanguage === undefined) {
      rawInput.outputLanguage = parsedArgs.outputLanguage;
    }

    // 档案代填只使用本轮附加的档案。
    const rules = loadGlobalRules();
    let resolvedInput: Record<string, unknown> = rawInput;
    const caseIdArg = typeof rawInput.caseId === 'string' ? rawInput.caseId.trim() : '';
    const partnerCaseIdArg = typeof rawInput.partnerCaseId === 'string' ? rawInput.partnerCaseId.trim() : '';
    if ((Object.hasOwn(rawInput, 'caseId') && !allowedCaseIds.has(caseIdArg))
        || (Object.hasOwn(rawInput, 'partnerCaseId') && !allowedCaseIds.has(partnerCaseIdArg))) {
      throw new Error('只能使用本轮已附加的个人档案。');
    }
    if (caseIdArg) {
      const primaryCase = cases.get(caseIdArg);
      const partnerCase = cases.get(partnerCaseIdArg);
      const { caseId: _c1, partnerCaseId: _c2, ...extraOverrides } = rawInput;
      const questionText = typeof rawInput.question === 'string' ? rawInput.question : undefined;
      if (primaryCase && partnerCase && isCompatibilityChartMethod(method)) {
        const relRaw = normalizeRelationshipValue(rawInput.relationship);
        const rel: SynastryRelationship =
          typeof relRaw === 'string' && isSynastryRelationship(relRaw)
            ? relRaw
            : 'general';
        const built = buildCompatibilityChartPayload(
          primaryCase,
          partnerCase,
          method as CompatibilityChartTabId,
          questionText,
          { relationship: rel },
        );
        resolvedInput = { ...built, ...extraOverrides };
      } else if (primaryCase && isPersonalChartMethod(method)) {
        const built = buildPersonalChartPayload(
          primaryCase,
          method as PersonalChartTabId,
          questionText,
        );
        resolvedInput = { ...built, ...extraOverrides };
      } else {
        resolvedInput = extraOverrides;
      }
    }

    // G1 宽松入参自动归一化：自动纠偏性别中文、日期字符串、东方/星占结构错位与缺失默认时区坐标
    const normalizedInput = normalizeAgentToolInput(method, resolvedInput, {
      defaultLongitude: rules.time.defaultPlaceLongitude,
      defaultLatitude: rules.time.defaultPlaceLatitude,
      defaultTimezone: 8,
    });

    // 对话式 Agent 通道不默认强塞上千字古籍原文（避免吃爆多轮上下文），由核心管线按 agent 档位源头直出
    const appliedPayload = applyGlobalRulesToPayload(
      method,
      normalizedInput,
      false,
      rules,
    ) as Record<string, unknown>;

    try {
      signal?.throwIfAborted();
      const fullResult = (await runCalculateInBackground(method, appliedPayload, {
        promptGuidance: rules.prompt,
        promptProfile: 'agent',
      })) as CompactableCalculationResult;
      signal?.throwIfAborted();
      const compact = await toCompactResult(fullResult);
      signal?.throwIfAborted();
      const summary = buildResultSummary(compact);
      const question =
        typeof appliedPayload.question === 'string' ? appliedPayload.question.trim() : undefined;
      const modelPayload = {
        version: compact.version,
        method: compact.method,
        label: methodLabels[method],
        currentTime: compact.currentTime,
        summary: compact.summary ?? null,
        promptText: compact.prompt.text,
        repromptToken: compact.repromptToken,
      };
      return {
        contentForModel: JSON.stringify(modelPayload),
        tracePatch: {
          label: displayLabel,
          status: 'success',
          method,
          methodLabel: methodLabels[method],
          ...(question ? { question } : {}),
          ...(summary ? { summary } : {}),
          repromptToken: compact.repromptToken,
          payload: appliedPayload,
          fullResult,
          outputPreview: summary?.title ?? `${methodLabels[method]}计算完成`,
        },
      };
    } catch (err) {
      signal?.throwIfAborted();
      const formatted = formatInputError(err);
      const { webExamples } = await import('./web-examples');
      signal?.throwIfAborted();
      return {
        contentForModel: JSON.stringify({
          error: formatted,
          method,
          exampleInput: webExamples[method],
          hint: '请对照 exampleInput 或调用 get_method_schema 检查参数格式后重试。',
        }),
        tracePatch: {
          label: displayLabel,
          status: 'error',
          method,
          methodLabel: methodLabels[method],
          errorMessage: formatted,
        },
      };
    }
  },
  reprompt: async (parsedArgs, _displayLabel, signal) => {
    const { prepareReprompt } = await import('./reprompt');
    signal?.throwIfAborted();
    const parsed = await prepareReprompt(parsedArgs);
    signal?.throwIfAborted();
    const res = await runRepromptInBackground<{ currentTime: string; prompt: { text: string } }>(
      parsed,
      { promptProfile: 'agent' },
    );
    signal?.throwIfAborted();
    const method = parsed.method;
    return {
      contentForModel: JSON.stringify({
        method,
        label: methodLabels[method],
        currentTime: res.currentTime,
        promptText: res.prompt.text,
      }),
      tracePatch: {
        label: `追问重排「${methodLabels[method]}」`,
        status: 'success',
        method,
        methodLabel: methodLabels[method],
        question: parsed.question,
        outputPreview: `已基于原盘生成新追问依据`,
      },
    };
  },
};

async function executeAgentToolCall(
  toolCall: AgentToolCall,
  parsedArgs: Record<string, unknown>,
  caseAccess: AgentCaseAccess,
  signal?: AbortSignal,
): Promise<AgentToolResult> {
  signal?.throwIfAborted();
  const name = toolCall.function.name;
  const displayLabel = formatToolDisplayLabel(name, parsedArgs);

  try {
    const handler = Object.hasOwn(agentToolHandlers, name) ? agentToolHandlers[name as AgentToolName] : undefined;
    if (handler) return await handler(parsedArgs, displayLabel, signal, caseAccess);

    return {
      contentForModel: JSON.stringify({ error: `未注册的工具：${name}` }),
      tracePatch: {
        label: displayLabel,
        status: 'error',
        errorMessage: `未知工具：${name}`,
      },
    };
  } catch (err) {
    signal?.throwIfAborted();
    const msg = err instanceof Error ? err.message : '工具执行失败';
    return {
      contentForModel: JSON.stringify({ error: msg }),
      tracePatch: {
        label: displayLabel,
        status: 'error',
        errorMessage: msg,
      },
    };
  }
}

function buildAgentSystemPrompt(attachedCase: PersonalCase | null): string {
  const now = new Date();
  const rules = loadGlobalRules();
  const lines = [
    '你是「命语」网页工作台的算命与占卜 AI Agent。你的职责是以自然、通俗、有温度的中文对话方式，主动调用项目内置的本地术数排盘与占卜工具，帮用户完成排盘、起卦、合盘、择吉、起名与解读。',
    '',
    `当前本地时间：${now.toLocaleString('zh-CN', { hour12: false })}（ISO: ${now.toISOString()}）`,
    `用户默认时间口径：${rules.time.defaultTimeStandard === 'true-solar' ? `真太阳时（参考地：${rules.time.defaultPlaceDisplayName}，经度 ${rules.time.defaultPlaceLongitude}）` : '北京时间'}`,
    '',
    '【工作规则】',
    '1. 遇到算命、占卜、排盘、合盘、择吉、起名、字典查字、数字能量等问题，必须调用本地工具计算，严禁凭空编造卦象、牌面、四柱、宫位或吉日。',
    '2. 常用术数速查：',
    '   - 占卜类（可即时起卦/抽牌，无需反复向用户确认）：liuyao（六爻）、meihua（梅花易数）、xiaoliuren（小六壬）、qimen（奇门遁甲）、liuren（大六壬）、jinkoujue（金口诀）、horary（古典卜卦占星）、tarot（塔罗）、lenormand（雷诺曼）、runes（卢恩符文）、ziwei-cards（紫微牌）、yapai（牙牌神数）、ssgw（三山灵签）、sanshan-shengbei（三山圣筶）、zhuge（诸葛神数）、taiyi（太乙神数）、random-divination（随机起卦）。',
    '   - 个人命盘类（需出生日期时间与性别；可通过 list_personal_cases 查询本轮已附加档案）：bazi（八字）、ziwei（紫微斗数）、bazi-ziwei（星平合参）、astrolabe（西洋星盘）、qizheng（七政四余）、vedic（印度占星）、suyao（宿曜占星）、human-design（人类图）、maya（玛雅历）、qimen-lifetime（奇门终身）、minglu（综合命录）、fortune（日运/月运/年运，可传个人档案也可不传看通用运势）。',
    '   - 实用类：almanac（择吉万年历）、residential/bazhai/xuankong（风水）、chinese-name（姓名分析）、chinese-naming（起名方案）、character-query（汉字字典）、number-energy（数字能量）、zhouyi（周易经文查询）、calendar（节气月相历法）。',
    '3. 在不熟悉某个工具的具体入参结构时，先调用 get_method_schema（它会返回 example 和 schema），再调用 calculate。若 calculate 返回参数错误，请对照返回的 exampleInput 修正参数后重试。',
    '4. 同一盘面/卦象在多轮对话中继续追问不同方向时，优先用上次 calculate 返回的 repromptToken 调用 reprompt，不要重新起卦或重抽牌，除非用户明确要求重新占卜。',
    '5. 拿到工具返回的 summary 与 promptText 后，直接沿用引擎既定盘面与指标推演作答：严禁重算、改盘或补造未给月份/古籍原文，跳过客套空话与原盘抄录；遇多候选时辰/区间先分述共同点与差异点再引导考时。排版清爽易读——先用 1–2 句大白话直给结论，再用 ### 小标题和短要点拆解关键依据（先讲现实含义再括号点明信号，把【反证】转译为预警征兆），最后给 2–3 条可执行建议；仅涉财投、医疗、诉讼或安全时才附专业参考边界。',
    '6. 仅当用户主动要求引用古籍原文或深度典籍考据时，再在 calculate/reprompt 的 prompt 参数中传 includeClassics: true，常规对话无需默认携带大段古文。',
  ];

  if (attachedCase) {
    lines.push(
      '',
      '【用户当前附加的个人档案】',
      `当用户提到“帮我算算”“看看我的命盘”等本人测算需求时，可在 calculate 的 input 中传入 caseId: ${JSON.stringify(attachedCase.id)}，或通过 list_personal_cases 获取档案详情。`,
    );
  }

  return lines.join('\n');
}

/**
 * G4 上下文滑动窗口折叠：保留最近 keepRecentToolMessages 条 tool 消息的完整 promptText，
 * 较早轮次的 calculate / reprompt 工具返回值压缩为 summary + repromptToken，显著降低长对话 Token 占用。
 */
export function compressApiHistoryToolOutputs(
  history: readonly AgentHistoryMessage[],
  keepRecentToolMessages = 2,
): AgentHistoryMessage[] {
  const toolIndices: number[] = [];
  for (let i = 0; i < history.length; i++) {
    if (history[i]?.role === 'tool') toolIndices.push(i);
  }
  if (toolIndices.length <= keepRecentToolMessages) return [...history];
  const keepSet = new Set(toolIndices.slice(-keepRecentToolMessages));

  return history.map((msg, idx) => {
    if (msg.role !== 'tool' || keepSet.has(idx)) return msg;
    if (msg.content.length < 480) return msg;
    try {
      const parsed = JSON.parse(msg.content) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || typeof parsed.promptText !== 'string') {
        return msg;
      }
      const compactObj = {
        ...(parsed.method ? { method: parsed.method } : {}),
        ...(parsed.label ? { label: parsed.label } : {}),
        ...(parsed.summary ? { summary: parsed.summary } : {}),
        ...(parsed.repromptToken ? { repromptToken: parsed.repromptToken } : {}),
        compressedHistoryNote:
          '该早期轮次的完整盘面正文已自动折叠以节省上下文；若需基于原盘追问，请直接用 repromptToken 调用 reprompt。',
      };
      return { ...msg, content: JSON.stringify(compactObj) };
    } catch {
      return msg;
    }
  });
}

const DETACHED_CASE_REASON = '该档案已从当前对话解绑';
const DETACHED_CASE_RESULT = JSON.stringify({ redacted: true, reason: DETACHED_CASE_REASON });

function historyObject(text: string): Record<string, unknown> | undefined {
  try {
    const value = JSON.parse(text);
    if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  } catch { /* Older or imported history may contain unstructured results. */ }
}

// The storage sanitizer retains user content and turn boundaries verbatim.
const TURN_HISTORY_PREFIX = '\x1emingyu:agent-turn:v1:';

function readHistoryTurn(content: string) {
  if (!content.startsWith(TURN_HISTORY_PREFIX)) return;
  const entry = historyObject(content.slice(TURN_HISTORY_PREFIX.length));
  const ids: unknown = entry?.attachedCaseIds;
  if (typeof entry?.text !== 'string' || !Array.isArray(ids) ||
    !ids.every((id): id is string => typeof id === 'string' && id.length > 0)) return;
  return { text: entry.text, attachedCaseIds: ids };
}

function redactDetachedCaseHistory(history: readonly AgentHistoryMessage[], allowedCaseIds: ReadonlySet<string>): AgentHistoryMessage[] {
  let scopeAllowed = false;
  let sequence = 0;
  const originalIds = new Set(history.flatMap((message) => message.role === 'assistant'
    ? message.tool_calls?.map(({ id }) => id) ?? [] : []));
  const redactedCalls = new Map<string, { id: string; catalogArgs?: Record<string, unknown> }>();
  return history.flatMap((message): AgentHistoryMessage[] => {
    if (message.role === 'system') return [];
    if (message.role === 'user') {
      const turn = readHistoryTurn(message.content);
      scopeAllowed = turn?.attachedCaseIds.every((id) => allowedCaseIds.has(id)) ?? false;
      redactedCalls.clear();
      return [{ ...message, content: turn?.text ?? message.content }];
    }
    if (scopeAllowed) return [message];
    if (message.role === 'assistant') {
      redactedCalls.clear();
      return [{
        role: 'assistant',
        content: message.tool_calls?.length ? null : `【${DETACHED_CASE_REASON}】`,
        ...(message.tool_calls && { tool_calls: message.tool_calls.map((call) => {
          const { name } = call.function;
          const catalogArgs = name === 'list_methods' ? validateAgentToolCall(call) : undefined;
          let id: string;
          do { id = `redacted-call-${++sequence}`; } while (originalIds.has(id));
          redactedCalls.set(call.id, { id, catalogArgs });
          return {
            id,
            type: 'function',
            function: {
              name: Object.hasOwn(agentToolHandlers, name) ? name : 'redacted_tool',
              arguments: JSON.stringify(catalogArgs ?? {}),
            },
          };
        }) }),
      }];
    }
    if (message.role !== 'tool') return [];
    const call = redactedCalls.get(message.tool_call_id);
    if (!call) return [];
    redactedCalls.delete(message.tool_call_id);
    const { id, catalogArgs } = call;
    const result = catalogArgs && historyObject(message.content);
    // Only the static catalog is independent of the original model and case data.
    const catalog = catalogArgs && result && !Object.hasOwn(result, 'error') ? listAgentMethods(catalogArgs.category) : undefined;
    return [{
      role: 'tool',
      tool_call_id: id,
      ...(catalog && { name: 'list_methods' }),
      content: catalog ? JSON.stringify(catalog) : DETACHED_CASE_RESULT,
    }];
  });
}

function replayAgentHistory(
  history: readonly AgentHistoryMessage[],
  origin: AgentProviderOrigin | undefined,
  requiresToolReasoning: boolean,
): AgentApiMessage[] {
  const messages: AgentApiMessage[] = [];
  let sameOrigin = false;
  let pendingTools: Map<string, string> | undefined;
  let summary: { role: 'assistant'; content: string; reasoning_content: string } | undefined;
  for (const message of history) {
    if (message.role === 'tool') {
      const name = pendingTools?.get(message.tool_call_id);
      if (name === undefined) continue;
      pendingTools?.delete(message.tool_call_id);
      if (summary) summary.content += `\n【工具结果 · ${name}】\n${message.content}`;
      else messages.push(message);
      continue;
    }

    pendingTools = undefined;
    summary = undefined;
    if (message.role === 'user') {
      sameOrigin = Boolean(origin && message.providerOrigin?.baseUrl === origin.baseUrl && message.providerOrigin.model === origin.model);
      messages.push({ role: 'user', content: message.content });
      continue;
    }
    if (message.role === 'system') continue;

    const { content, reasoning_content, tool_calls } = message;
    if (tool_calls?.length) {
      pendingTools = new Map(tool_calls.map(({ id, function: { name } }) => [id, name]));
      if (requiresToolReasoning && (!sameOrigin || typeof reasoning_content !== 'string')) {
        // Only use visible text and already-redacted tool results for incompatible rounds.
        summary = {
          role: 'assistant',
          content: content ? `${content}\n\n【历史工具调用】` : '【历史工具调用】',
          reasoning_content: '',
        };
        messages.push(summary);
        continue;
      }
    }

    if (sameOrigin) {
      messages.push(requiresToolReasoning && typeof reasoning_content !== 'string'
        ? { ...message, reasoning_content: '' }
        : message);
    } else if (content || tool_calls?.length) {
      messages.push({
        role: 'assistant',
        content,
        ...(requiresToolReasoning && { reasoning_content: '' }),
        ...(tool_calls && { tool_calls: tool_calls.map(({ extra_content: _extra, ...call }) => call) }),
      });
    }
  }
  return messages;
}

async function buildLocalRouterHintForAgent(userText: string): Promise<string> {
  try {
    const { runLocalAgentPlan } = await import('./router-model/local-agent');
    const plan = await runLocalAgentPlan(userText);
    const top2 = plan.routing.recommendations.slice(0, 2);
    if (!top2.length) return '';
    const lines: string[] = ['', '【端侧本地预判参考（1ms 零成本提速，仅供快速选工具）】'];
    lines.push(
      `推荐候选术数：${top2
        .map((r) => `${r.method}（${r.label}，置信度 ${(r.confidence * 100).toFixed(0)}%）`)
        .join('；')}`,
    );
    lines.push(
      `识别主题：${plan.analysis.domain.label}；推荐回答结构：${plan.analysis.recommendedFramework.name}`,
    );
    if (plan.analysis.extractedBirth.isTwoPerson) {
      lines.push('检测到双人合盘诉求：若双方档案均已附加，可直接传 caseId + partnerCaseId 调用对应合盘工具。');
    }
    if (plan.analysis.fortuneScope.explicitYears.length > 0) {
      lines.push(`关注年份：${plan.analysis.fortuneScope.explicitYears.join('、')} 年`);
    }
    return lines.join('\n');
  } catch (err) {
    warnDev('web-agent', '本地路由预判失败，跳过提示', err);
    return '';
  }
}

export interface RunAgentTurnCallbacks {
  onAssistantUpdate: (patch: {
    content: string;
    reasoning?: string;
    toolTraces: AgentToolTrace[];
    statusText?: string;
  }) => void;
}

export interface RunAgentTurnResult {
  finalContent: string;
  finalReasoning?: string;
  toolTraces: AgentToolTrace[];
  nextApiHistory: AgentHistoryMessage[];
  finishReason: string;
  errorMessage?: string;
}

function assistantApiMessage(turn: StreamAgentTurnResult, withTools = false): AgentApiMessage {
  return {
    role: 'assistant',
    content: withTools ? turn.content || null : turn.content,
    ...(turn.reasoning_content !== undefined ? { reasoning_content: turn.reasoning_content } : {}),
    ...(withTools ? { tool_calls: turn.toolCalls } : {}),
  };
}

export async function runAgentTurn(params: {
  userText: string;
  priorApiHistory: readonly AgentHistoryMessage[];
  attachedCase: PersonalCase | null;
  attachedPartnerCase?: PersonalCase | null;
  getAllowedCaseIds?: () => readonly string[];
  config?: AiConfig;
  signal?: AbortSignal;
  callbacks: RunAgentTurnCallbacks;
}): Promise<RunAgentTurnResult> {
  const { signal, callbacks } = params;
  signal?.throwIfAborted();
  const cfg = params.config ?? readWebAiConfig();
  const origin = normalizeAgentProviderOrigin(cfg);
  const requiresToolReasoning = /(?:^|\/)deepseek-(?:reasoner|v4-pro|v4-flash|flash)$/i.test(cfg.model.trim());
  const localRouterHint = await buildLocalRouterHintForAgent(params.userText);
  signal?.throwIfAborted();
  const readAllowedCaseIds = () => {
    try { return params.getAllowedCaseIds ? new Set(params.getAllowedCaseIds()) : undefined; }
    catch { return new Set<string>(); }
  };
  const initiallyAllowed = readAllowedCaseIds();
  const cases = new Map<string, PersonalCase>();
  for (const record of [params.attachedCase, params.attachedPartnerCase]) {
    if (record?.id && !cases.has(record.id) && (!initiallyAllowed || initiallyAllowed.has(record.id))) cases.set(record.id, record);
  }
  const caseAccess: AgentCaseAccess = {
    allowedCaseIds: new Set(cases.keys()),
    cases,
    attachedCaseId: params.attachedCase && cases.has(params.attachedCase.id) ? params.attachedCase.id : null,
  };
  function assertAttachmentAccess() {
    signal?.throwIfAborted();
    const live = readAllowedCaseIds();
    // A pending response or tool call can still contain data from any case the model saw.
    if (live && [...caseAccess.allowedCaseIds].some((id) => !live.has(id))) {
      throw new DOMException('本轮个人档案授权已变更。', 'AbortError');
    }
  }
  const baseSystemPrompt = buildAgentSystemPrompt(caseAccess.attachedCaseId ? params.attachedCase : null);
  const systemPrompt = localRouterHint ? `${baseSystemPrompt}\n${localRouterHint}` : baseSystemPrompt;
  const workingHistory: AgentHistoryMessage[] = [
    { role: 'user', content: params.userText, ...(origin && { providerOrigin: origin }) },
  ];
  const priorHistory = compressApiHistoryToolOutputs(params.priorApiHistory, 2);
  const modelHistory = replayAgentHistory(redactDetachedCaseHistory(priorHistory, caseAccess.allowedCaseIds), origin, requiresToolReasoning);

  function nextApiHistory(keepTurn: boolean, finishReason: string): AgentHistoryMessage[] {
    if (!keepTurn) return [...params.priorApiHistory];
    const scopeReply = finishReason !== AGENT_TOOL_CALL_LIMIT_FINISH_REASON || caseAccess.allowedCaseIds.size > 0;
    const hasRecordedContext = workingHistory.some(({ role }) => role === 'tool') ||
      (workingHistory.length > 1 && scopeReply);
    const hasProviderFields = workingHistory.some((message) => message.role === 'assistant' &&
      (message.reasoning_content !== undefined || message.tool_calls?.some((call) => call.extra_content !== undefined)));
    const user: AgentHistoryMessage = {
      role: 'user',
      content: hasRecordedContext
        ? TURN_HISTORY_PREFIX + JSON.stringify({ text: params.userText, attachedCaseIds: [...caseAccess.allowedCaseIds] })
        : params.userText,
      ...(hasRecordedContext && hasProviderFields && origin && { providerOrigin: origin }),
    };
    return compressApiHistoryToolOutputs([...priorHistory, user, ...workingHistory.slice(1)], 2);
  }

  let latestContent = '';
  let latestReasoning = '';
  const allTraces: AgentToolTrace[] = [];

  function finishTurn(turn: StreamAgentTurnResult, toolError?: string): RunAgentTurnResult {
    const { finishReason } = turn;
    const hasContent = Boolean(turn.content.trim());
    const hasReasoning = Boolean(turn.reasoning_content?.trim());
    const hitToolCallLimit = finishReason === AGENT_TOOL_CALL_LIMIT_FINISH_REASON;
    const hitLengthLimit = finishReason === 'length';
    const keepReply = finishReason === 'stop' && !toolError ? hasContent || hasReasoning
      : hasContent && (hitLengthLimit || hitToolCallLimit);
    const errorMessage = finishReason === 'content_filter' ? '模型内容审核中止了回复。'
      : hitLengthLimit ? '模型回复达到长度上限，尚未完成。'
      : finishReason === 'insufficient_system_resource' ? '模型服务资源不足，回复已中断。'
      : hitToolCallLimit ? TOOL_CALL_LIMIT_MESSAGE
      : finishReason === 'missing_finish_reason' ? '模型未返回终止状态，回复已中断。'
      : isInterruptedAgentFinishReason(finishReason) ? '模型回复已中断。'
      : toolError ?? (!hasContent ? '模型未返回最终回复正文。' : undefined);
    if (keepReply) workingHistory.push(assistantApiMessage(turn));
    const keepTurn = keepReply || (finishReason === 'stop' && turn.toolCalls.length > 0)
      || hitToolCallLimit || (hitLengthLimit && workingHistory.length > 1);
    return {
      finalContent: latestContent || turn.content,
      ...(latestReasoning ? { finalReasoning: latestReasoning } : {}),
      toolTraces: allTraces,
      nextApiHistory: nextApiHistory(keepTurn, finishReason),
      finishReason,
      ...(errorMessage ? { errorMessage } : {}),
    };
  }

  function streamCallbacks(statusText: string) {
    let text = '';
    const prefix = latestContent && !latestContent.endsWith('\n\n')
      ? latestContent + (latestContent.endsWith('\n') ? '\n' : '\n\n') : latestContent;
    return {
      onReasoning(chunk: string) {
        signal?.throwIfAborted();
        latestReasoning += chunk;
        callbacks.onAssistantUpdate({ content: latestContent, reasoning: latestReasoning,
          toolTraces: [...allTraces], statusText: '模型正在深度思考…' });
      },
      onText(chunk: string) {
        signal?.throwIfAborted();
        text += chunk;
        latestContent = prefix + text;
        callbacks.onAssistantUpdate({ content: latestContent,
          ...(latestReasoning ? { reasoning: latestReasoning } : {}), toolTraces: [...allTraces], statusText });
      },
    };
  }

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    signal?.throwIfAborted();

    params.callbacks.onAssistantUpdate({
      content: latestContent,
      ...(latestReasoning ? { reasoning: latestReasoning } : {}),
      toolTraces: [...allTraces],
      statusText: round === 0 ? '正在思考并选择合适工具…' : '正在整理排盘结果并继续推演…',
    });

    assertAttachmentAccess();
    const roundStartTraceIndex = allTraces.length;
    const currentHistory = replayAgentHistory(workingHistory, origin, requiresToolReasoning);
    if (currentHistory.at(-1)?.role === 'assistant') {
      // The last tool result became plain text, so open a continuation after it.
      currentHistory.push({ role: 'user', content: '请结合以上工具结果继续回答本轮问题。' });
    }

    const turn = await streamAgentCompletion(
      cfg,
      [{ role: 'system', content: systemPrompt }, ...modelHistory, ...currentHistory],
      AGENT_TOOLS,
      {
        ...streamCallbacks('正在生成回复…'),
        onToolCallDelta: (partialCalls) => {
          signal?.throwIfAborted();
          const previewTraces: AgentToolTrace[] = partialCalls.map((tc, idx) => {
            let parsedName = tc.function.name || 'tool';
            let previewLabel = `准备调用工具 ${parsedName}…`;
            try {
              const argsObj = tc.function.arguments ? JSON.parse(tc.function.arguments) : {};
              if (argsObj && typeof argsObj === 'object' && !Array.isArray(argsObj)) {
                previewLabel = formatToolDisplayLabel(parsedName, argsObj as Record<string, unknown>);
              }
            } catch {}
            return {
              id: tc.id || `pending_${round}_${idx}`,
              name: parsedName,
              label: previewLabel,
              status: 'running',
              argsText: tc.function.arguments,
            };
          });
          allTraces.splice(roundStartTraceIndex, allTraces.length - roundStartTraceIndex, ...previewTraces);
          params.callbacks.onAssistantUpdate({
            content: latestContent,
            ...(latestReasoning ? { reasoning: latestReasoning } : {}),
            toolTraces: [...allTraces],
            statusText: previewTraces[0]?.label ?? '正在准备调用工具…',
          });
        },
      },
      signal,
    );
    assertAttachmentAccess();

    const ids = new Set(turn.toolCalls.map((call) => call.id));
    const calls = turn.finishReason === 'tool_calls' && ids.size === turn.toolCalls.length
      ? turn.toolCalls.flatMap((call) => {
          const args = validateAgentToolCall(call);
          return args ? [{ call, args }] : [];
        })
      : [];
    // 工具调用与历史消息成组提交，避免把不完整的调用序列发回模型。
    if (!calls.length || calls.length !== turn.toolCalls.length) {
      allTraces.splice(roundStartTraceIndex);
      return finishTurn(turn, turn.finishReason === 'tool_calls' ? '模型返回的工具调用不完整或未通过参数校验。' : undefined);
    }

    workingHistory.push(assistantApiMessage(turn, true));
    const roundTraces: AgentToolTrace[] = calls.map(({ call, args }) => ({
      id: call.id,
      name: call.function.name,
      label: formatToolDisplayLabel(call.function.name, args),
      status: 'running',
      argsText: call.function.arguments,
      ...(call.extra_content && { extra_content: call.extra_content }),
    }));
    allTraces.splice(roundStartTraceIndex, allTraces.length - roundStartTraceIndex, ...roundTraces);

    for (const [i, { call: tc, args }] of calls.entries()) {
      assertAttachmentAccess();
      const trace = roundTraces[i];
      params.callbacks.onAssistantUpdate({
        content: latestContent,
        toolTraces: [...allTraces],
        statusText: `正在执行：${trace.label}…`,
      });

      assertAttachmentAccess();
      const executed = await executeAgentToolCall(tc, args, caseAccess, signal);
      assertAttachmentAccess();
      Object.assign(trace, executed.tracePatch);
      params.callbacks.onAssistantUpdate({
        content: latestContent,
        toolTraces: [...allTraces],
        statusText: trace.status === 'success' ? `已完成：${trace.label}` : `工具提示：${trace.label}`,
      });

      signal?.throwIfAborted();
      workingHistory.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: tc.function.name,
        content: executed.contentForModel,
      });
    }
  }

  // Fallback if max tool rounds reached: ask model for final answer without tools
  assertAttachmentAccess();
  const finalTurn = await streamAgentCompletion(
    cfg,
    [
      { role: 'system', content: systemPrompt },
      ...modelHistory,
      ...replayAgentHistory(workingHistory, origin, requiresToolReasoning),
      { role: 'user', content: '请根据以上已经调用并取得的工具结果，直接为用户做出完整清晰的总结与解答。' },
    ],
    [],
    streamCallbacks('正在生成最终回复…'),
    signal,
  );
  assertAttachmentAccess();
  return finishTurn(finalTurn, finalTurn.finishReason === 'tool_calls' || finalTurn.toolCalls.length
    ? '模型在最终总结时返回了工具调用，未能完成回复。' : undefined);
}
