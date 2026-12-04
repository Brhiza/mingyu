import agentToolDefinitions from './agent-tool-definitions.json';
import { APP_NAME } from '../brand-config';
import { optionalString, readJsonRecord } from './browser-storage';
import { asRecord } from '../lib/record-coerce';
import { METHOD_CATEGORY_GROUPS } from '../method-registry';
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
} from '../ai';
import { warnDev } from '../lib/dev-log';
import { toCompactResult, unpackRepromptToken, type CompactableCalculationResult } from '../core/compact';
import { inputSchemas, methodIds, methodLabels, type Method } from '../schemas/index';
import { runCalculateInBackground, runRepromptInBackground } from '../workers/calc-runner';
import {
  BIRTH_TIME_OPTIONS,
  type PersonalCase,
} from './workspace/history-codec';
import { toV2BirthPayload } from './workspace/case-birth';
import {
  buildCompatibilityChartPayload,
  buildPersonalChartPayload,
  isCompatibilityChartMethod,
  isPersonalChartMethod,
} from './workspace/chart-payloads';
import { readWebAiConfig } from './web-ai';
import { formatInputError } from '../core/input-error';
import { applyGlobalRulesToPayload, loadGlobalRules } from './web-settings';
import { normalizeAgentToolInput, normalizeRelationshipValue } from '../core/tool-input-normalizer';
import { isSynastryRelationship } from '../systems/focus-presets';

import { completeToolReplies, readAgentResultSummary, type AgentHistoryMessage, type AgentResultSummary, type AgentToolTrace } from './web-agent-storage';

export {
  AGENT_ACTIVE_SESSION_KEY, AGENT_SESSIONS_STORAGE_KEY, createEmptyAgentSession,
  loadActiveAgentSessionId, loadAgentSessions, saveActiveAgentSessionId,
  type AgentChatMessage, type AgentChatSession, type AgentResultSummary, type AgentToolTrace,
} from './web-agent-storage';

const MAX_TOOL_ROUNDS = 8;
export const AGENT_CONTEXT_MAX_BYTES = 128 * 1024;
const TOOL_CALL_LIMIT_MESSAGE = `模型返回的工具调用超出单轮限制（最多 ${MAX_AGENT_TOOL_CALLS_PER_ROUND} 次，参数和标识长度有限）。请缩小问题范围后重试。`;

type AgentToolName = keyof typeof agentToolDefinitions.tools;
export const AGENT_TOOLS: readonly (AgentToolDefinition & { function: { name: AgentToolName } })[] =
  (Object.keys(agentToolDefinitions.tools) as AgentToolName[]).map((name) => ({
    type: 'function', function: { name, ...agentToolDefinitions.tools[name] },
  }));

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
  try {
    if (method === 'fortune') {
      const { name, gender, latitude, longitude, birthPlace } = record;
      const birth = toV2BirthPayload(record, { method: 'bazi', forcePreciseBirthPlace: record.timeIndex !== 'unknown' });
      const location = latitude !== undefined && longitude !== undefined
        ? { latitude, longitude, ...(birthPlace ? { locationName: birthPlace } : {}) } : undefined;
      suggestedInput = {
        question: '请结合个人命局推演运势重点。', scope: 'daily', birth, gender,
        ...(name ? { caseName: name } : {}), ...(location ? { location } : {}),
      };
    } else if (method && isPersonalChartMethod(method)) {
      suggestedInput = buildPersonalChartPayload(record, method);
    }
  } catch (error) {
    warnDev('web-agent', '构建建议入参失败', error);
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

  const labels: Readonly<Record<string, string>> = {
    list_methods: '浏览可用术数工具',
    get_method_schema: methodName ? `查看「${methodName}」参数格式` : '查看术数参数格式',
    calculate: methodName ? `调用「${methodName}」` : '执行排盘占卜',
    reprompt: '基于原盘重新推演',
    list_personal_cases: '读取个人档案命造',
    get_current_time: '获取当前时间与历法口径',
  };
  return Object.hasOwn(labels, name) ? labels[name] : name;
}

function buildResultSummary(raw: unknown): AgentResultSummary | undefined {
  const summary = readAgentResultSummary(asRecord(raw)?.summary);
  if (summary && (summary.title || summary.tags?.length || summary.lines?.length)) return summary;
}

type TraceResult = { summary?: unknown; prompt?: { text: string }; data?: unknown };

export async function restoreToolTraceResult(trace: AgentToolTrace): Promise<{
  method: Method; payload: Record<string, unknown>; result: TraceResult;
} | null> {
  const { method, payload = {}, fullResult, repromptToken, summary } = trace;
  if (!method) return null;
  if (fullResult && typeof fullResult === 'object') return { method, payload, result: fullResult };
  if (repromptToken) {
    const unpacked = await unpackRepromptToken(repromptToken);
    const question = trace.question?.trim() || optionalString(payload.question)?.trim() || '请综合解读当前盘面重点。';
    const { prompt } = await runRepromptInBackground<{ prompt: { text: string } }>({
      method: unpacked.method as Method, result: unpacked, question,
      ...(unpacked.promptOptions !== undefined && { prompt: unpacked.promptOptions }),
    });
    return { method, payload, result: { ...unpacked, ...(summary && { summary }), prompt } };
  }
  if (!Object.keys(payload).length) return null;
  const result = await runCalculateInBackground<TraceResult>(method, payload, { promptGuidance: loadGlobalRules().prompt });
  return { method, payload, result };
}

function validateAgentToolCall(call: AgentToolCall): Record<string, unknown> | undefined {
  if (!call.id.trim() || call.type !== 'function') return;
  const definition = AGENT_TOOLS.find((tool) => tool.function.name === call.function.name);
  if (!definition) return;
  const args = readJsonRecord(call.function.arguments);
  if (!args) return;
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

function toolResult(
  label: string, status: 'success' | 'error', content: unknown, trace: Partial<AgentToolTrace>,
): AgentToolResult {
  return { contentForModel: JSON.stringify(content), tracePatch: { label, status, ...trace } };
}

function unknownMethod(label: string, method: unknown, includesArticle = false): AgentToolResult {
  const name = String(method);
  return toolResult(label, 'error', {
    error: `${includesArticle ? '未知的术数方法' : '未知术数方法'}：${name}`,
    availableMethods: methodIds,
  }, { errorMessage: `未知术数：${name}` });
}

const agentToolHandlers: Record<AgentToolName, AgentToolHandler> = {
  list_methods: (parsedArgs, displayLabel) => {
    const out = listAgentMethods(parsedArgs.category);
    const total = out.categories.reduce((count, group) => count + group.methods.length, 0);
    return toolResult(displayLabel, 'success', out, { outputPreview: `已列出 ${total} 项术数工具` });
  },
  get_method_schema: async (parsedArgs, displayLabel, signal) => {
    const method = parsedArgs.method as Method;
    if (!methodIds.includes(method)) return unknownMethod(displayLabel, parsedArgs.method, true);
    const [{ z }, { webExamples }, { getPromptCatalog }] = await Promise.all([
      import('zod'),
      import('./web-examples'),
      import('../catalog'),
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
    return toolResult(displayLabel, 'success', out, {
      method,
      methodLabel: methodLabels[method],
      outputPreview: `已获取「${methodLabels[method]}」参数格式与示例`,
    });
  },
  list_personal_cases: (parsedArgs, displayLabel, _signal, { allowedCaseIds, cases, attachedCaseId }) => {
    if (!allowedCaseIds.size) throw new Error('请先附加本轮需要使用的个人档案。');
    const targetMethod = typeof parsedArgs.method === 'string' ? parsedArgs.method : undefined;
    const items = [...cases.values()].map((item) => summarizeCaseForAgent(item, attachedCaseId, targetMethod));
    return toolResult(displayLabel, 'success', { count: items.length, activeCaseId: attachedCaseId, cases: items }, {
      outputPreview: `读取到 ${items.length} 份已附加档案`,
    });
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
    return toolResult(displayLabel, 'success', out, { outputPreview: `当前时间：${out.localString}` });
  },
  calculate: async (parsedArgs, displayLabel, signal, { allowedCaseIds, cases }) => {
    const method = parsedArgs.method as Method;
    if (!methodIds.includes(method)) return unknownMethod(displayLabel, parsedArgs.method);
    const rawInput = { ...asRecord(parsedArgs.input) };
    if (parsedArgs.outputLanguage !== undefined && rawInput.outputLanguage === undefined) {
      rawInput.outputLanguage = parsedArgs.outputLanguage;
    }

    // 档案代填只使用本轮附加的档案。
    const rules = loadGlobalRules();
    let resolvedInput = rawInput;
    const { caseId, partnerCaseId, ...overrides } = rawInput;
    const primaryId = optionalString(caseId)?.trim() ?? '';
    const partnerId = optionalString(partnerCaseId)?.trim() ?? '';
    if ((Object.hasOwn(rawInput, 'caseId') && !allowedCaseIds.has(primaryId)) ||
        (Object.hasOwn(rawInput, 'partnerCaseId') && !allowedCaseIds.has(partnerId))) {
      throw new Error('只能使用本轮已附加的个人档案。');
    }
    if (primaryId) {
      const primary = cases.get(primaryId);
      const partner = cases.get(partnerId);
      const question = optionalString(overrides.question);
      const relationship = normalizeRelationshipValue(overrides.relationship);
      const birth = primary && partner && isCompatibilityChartMethod(method)
        ? buildCompatibilityChartPayload(primary, partner, method, question, {
            relationship: typeof relationship === 'string' && isSynastryRelationship(relationship) ? relationship : 'general',
          })
        : primary && isPersonalChartMethod(method) ? buildPersonalChartPayload(primary, method, question) : {};
      resolvedInput = { ...birth, ...overrides };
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
      return toolResult(displayLabel, 'success', modelPayload, {
        method,
        methodLabel: methodLabels[method],
        ...(question ? { question } : {}),
        ...(summary ? { summary } : {}),
        repromptToken: compact.repromptToken,
        payload: appliedPayload,
        fullResult,
        outputPreview: summary?.title ?? `${methodLabels[method]}计算完成`,
      });
    } catch (err) {
      signal?.throwIfAborted();
      const formatted = formatInputError(err);
      const { webExamples } = await import('./web-examples');
      signal?.throwIfAborted();
      return toolResult(displayLabel, 'error', {
        error: formatted,
        method,
        exampleInput: webExamples[method],
        hint: '请对照 exampleInput 或调用 get_method_schema 检查参数格式后重试。',
      }, { method, methodLabel: methodLabels[method], errorMessage: formatted });
    }
  },
  reprompt: async (parsedArgs, _displayLabel, signal) => {
    const { prepareReprompt } = await import('../reprompt');
    signal?.throwIfAborted();
    const parsed = await prepareReprompt(parsedArgs);
    signal?.throwIfAborted();
    const res = await runRepromptInBackground<{ currentTime: string; prompt: { text: string } }>(
      parsed,
      { promptProfile: 'agent' },
    );
    signal?.throwIfAborted();
    const method = parsed.method;
    const label = methodLabels[method];
    return toolResult(`追问重排「${label}」`, 'success', {
      method, label, currentTime: res.currentTime, promptText: res.prompt.text,
    }, {
      method, methodLabel: label, question: parsed.question, outputPreview: '已基于原盘生成新追问依据',
    });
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

    return toolResult(displayLabel, 'error', { error: `未注册的工具：${name}` }, { errorMessage: `未知工具：${name}` });
  } catch (err) {
    signal?.throwIfAborted();
    const msg = err instanceof Error ? err.message : '工具执行失败';
    return toolResult(displayLabel, 'error', { error: msg }, { errorMessage: msg });
  }
}

function buildAgentSystemPrompt(attachedCase: PersonalCase | null): string {
  const now = new Date();
  const rules = loadGlobalRules();
  const lines = [
    `你是「${APP_NAME}」网页工作台的算命与占卜 AI Agent。你的职责是以自然、通俗、有温度的中文对话方式，主动调用项目内置的本地术数排盘与占卜工具，帮用户完成排盘、起卦、合盘、择吉、起名与解读。`,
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
  const toolIndices = history.flatMap(({ role }, index) => role === 'tool' ? [index] : []);
  if (toolIndices.length <= keepRecentToolMessages) return [...history];
  const keepSet = new Set(toolIndices.slice(-keepRecentToolMessages));
  const fields = ['method', 'label', 'summary', 'repromptToken'] as const;
  return history.map((message, index) => {
    if (message.role !== 'tool' || keepSet.has(index) || message.content.length < 480) return message;
    const parsed = readJsonRecord(message.content);
    if (typeof parsed?.promptText !== 'string') return message;
    const compact = Object.fromEntries(fields.filter((key) => parsed[key]).map((key) => [key, parsed[key]]));
    return { ...message, content: JSON.stringify({
      ...compact,
      compressedHistoryNote: '该早期轮次的完整盘面正文已自动折叠以节省上下文；若需基于原盘追问，请直接用 repromptToken 调用 reprompt。',
    }) };
  });
}

const DETACHED_CASE_REASON = '该档案已从当前对话解绑';
const DETACHED_CASE_RESULT = JSON.stringify({ redacted: true, reason: DETACHED_CASE_REASON });

// The storage sanitizer retains user content and turn boundaries verbatim.
const TURN_HISTORY_PREFIX = '\x1emingyu:agent-turn:v1:';

function readHistoryTurn(content: string) {
  if (!content.startsWith(TURN_HISTORY_PREFIX)) return;
  const entry = readJsonRecord(content.slice(TURN_HISTORY_PREFIX.length));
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
    const result = catalogArgs && readJsonRecord(message.content);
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
  for (let index = 0; index < history.length; index++) {
    const message = history[index];
    if (message.role === 'user') {
      sameOrigin = Boolean(origin && message.providerOrigin?.baseUrl === origin.baseUrl && message.providerOrigin.model === origin.model);
      messages.push({ role: 'user', content: message.content });
      continue;
    }
    if (message.role !== 'assistant') continue;

    const { content, reasoning_content, tool_calls } = message;
    let replies: Extract<AgentApiMessage, { role: 'tool' }>[] = [];
    if (tool_calls?.length) {
      while (history[index + 1]?.role === 'tool') {
        replies.push(history[++index] as Extract<AgentApiMessage, { role: 'tool' }>);
      }
      const matched = completeToolReplies(tool_calls, replies);
      if (!matched) continue;
      replies = matched;
      if (requiresToolReasoning && (!sameOrigin || typeof reasoning_content !== 'string')) {
        // Only use visible text and already-redacted tool results for incompatible rounds.
        const names = new Map(tool_calls.map(({ id, function: { name } }) => [id, name]));
        messages.push({
          role: 'assistant',
          content: [content, '【历史工具调用】', ...replies.map((reply) =>
            `【工具结果 · ${names.get(reply.tool_call_id)}】\n${reply.content}`)].filter(Boolean).join('\n'),
          reasoning_content: '',
        });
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
    messages.push(...replies);
  }
  return messages;
}

function groupAgentHistory(messages: readonly AgentApiMessage[], startsGroup: (message: AgentApiMessage) => boolean) {
  const groups: AgentApiMessage[][] = [];
  for (const message of messages) {
    if (startsGroup(message) || !groups.length) groups.push([message]);
    else groups.at(-1)!.push(message);
  }
  return groups;
}

function fitAgentContext(
  systemPrompt: string,
  prior: readonly AgentApiMessage[],
  current: readonly AgentApiMessage[],
  finalInstruction?: string,
): AgentApiMessage[] {
  const system: AgentApiMessage = { role: 'system', content: systemPrompt };
  const continuation: AgentApiMessage = {
    role: 'user',
    content: finalInstruction ?? '请结合以上工具结果继续回答本轮问题。',
  };
  const encoder = new TextEncoder();
  // Account for JSON delimiters and escaping in addition to UTF-8 message content.
  const bytes = (message: AgentApiMessage) => encoder.encode(JSON.stringify(message)).byteLength + 1;
  const user = current[0];
  let remaining = AGENT_CONTEXT_MAX_BYTES - 1 - bytes(system) - bytes(user) - bytes(continuation);
  if (remaining < 0) throw new Error('本轮问题超出 AI 对话上下文限制，请缩短后重试。');

  const currentGroups = groupAgentHistory(current.slice(1), (message) => message.role === 'assistant');
  const retained: AgentApiMessage[][] = [];
  const keep = (group: AgentApiMessage[]) => {
    const size = group.reduce((total, message) => total + bytes(message), 0);
    if (size > remaining) return false;
    remaining -= size;
    retained.unshift(group);
    return true;
  };

  for (const group of currentGroups.reverse()) {
    if (keep(group)) continue;
    if (!retained.length) {
      const excerpts = group.map(({ content }) => content?.slice(0, 1_024)).filter(Boolean);
      if (keep([{ role: 'assistant', content: ['【本轮工具结果节选】', ...excerpts].join('\n') }])) continue;
    }
    break;
  }
  const retainedCurrent = retained.splice(0).flat();

  for (const turn of groupAgentHistory(prior, (message) => message.role === 'user').reverse()) {
    if (turn[0].role !== 'user' || !keep(turn)) break;
  }
  return [
    system, ...retained.flat(), user, ...retainedCurrent,
    ...(finalInstruction || retainedCurrent.at(-1)?.role === 'assistant' ? [continuation] : []),
  ];
}

async function buildLocalRouterHintForAgent(userText: string): Promise<string> {
  try {
    const { runLocalAgentPlan } = await import('../router-model/local-agent');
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
      `识别主题：${plan.analysis.domain.label}；推荐回答结构：${plan.routing.recommendedFramework?.name ?? '随所选术数确定'}`,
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

const finishMessages = new Map([
  ['content_filter', '模型内容审核中止了回复。'],
  ['length', '模型回复达到长度上限，尚未完成。'],
  ['insufficient_system_resource', '模型服务资源不足，回复已中断。'],
  [AGENT_TOOL_CALL_LIMIT_FINISH_REASON, TOOL_CALL_LIMIT_MESSAGE],
  ['missing_finish_reason', '模型未返回终止状态，回复已中断。'],
]);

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
  const priorHistory = compressApiHistoryToolOutputs(params.priorApiHistory);
  const modelHistory = replayAgentHistory(redactDetachedCaseHistory(priorHistory, caseAccess.allowedCaseIds), origin, requiresToolReasoning);

  function nextApiHistory(keepTurn: boolean, finishReason: string): AgentHistoryMessage[] {
    if (!keepTurn) return [...params.priorApiHistory];
    const scopeReply = finishReason !== AGENT_TOOL_CALL_LIMIT_FINISH_REASON || caseAccess.allowedCaseIds.size > 0;
    const hasRecordedContext = workingHistory.some(({ role }) => role === 'tool') ||
      (workingHistory.length > 1 && scopeReply);
    const hasProviderFields = workingHistory.some((message) => message.role === 'assistant' &&
      (message.reasoning_content !== undefined || message.tool_calls?.some((call) => call.extra_content !== undefined)));
    const content = hasRecordedContext
      ? TURN_HISTORY_PREFIX + JSON.stringify({ text: params.userText, attachedCaseIds: [...caseAccess.allowedCaseIds] })
      : params.userText;
    const user: AgentHistoryMessage = {
      role: 'user', content, ...(hasRecordedContext && hasProviderFields && origin && { providerOrigin: origin }),
    };
    return compressApiHistoryToolOutputs([...priorHistory, user, ...workingHistory.slice(1)]);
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
    const errorMessage = finishMessages.get(finishReason) ??
      (isInterruptedAgentFinishReason(finishReason) ? '模型回复已中断。' : toolError ?? (!hasContent ? '模型未返回最终回复正文。' : undefined));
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

  function publishAssistant(statusText: string, reasoning: string | null | undefined = latestReasoning || undefined) {
    callbacks.onAssistantUpdate({
      content: latestContent,
      ...(reasoning != null ? { reasoning } : {}),
      toolTraces: [...allTraces],
      statusText,
    });
  }

  function streamCallbacks(statusText: string) {
    let text = '';
    const prefix = latestContent && !latestContent.endsWith('\n\n')
      ? latestContent + (latestContent.endsWith('\n') ? '\n' : '\n\n') : latestContent;
    return {
      onReasoning(chunk: string) {
        signal?.throwIfAborted();
        latestReasoning += chunk;
        publishAssistant('模型正在深度思考…', latestReasoning);
      },
      onText(chunk: string) {
        signal?.throwIfAborted();
        text += chunk;
        latestContent = prefix + text;
        publishAssistant(statusText);
      },
    };
  }

  const streamTurn = (
    tools: readonly AgentToolDefinition[], callbacks: Parameters<typeof streamAgentCompletion>[3], instruction?: string,
  ) => streamAgentCompletion(
    cfg,
    fitAgentContext(systemPrompt, modelHistory, replayAgentHistory(workingHistory, origin, requiresToolReasoning), instruction),
    tools,
    callbacks,
    signal,
  );

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    signal?.throwIfAborted();

    publishAssistant(round === 0 ? '正在思考并选择合适工具…' : '正在整理排盘结果并继续推演…');

    assertAttachmentAccess();
    const traceStart = allTraces.length;
    const setRoundTraces = (traces: AgentToolTrace[]) => {
      allTraces.splice(traceStart, allTraces.length - traceStart, ...traces);
    };
    const newTrace = (call: AgentToolCall, args: Record<string, unknown> | undefined, id: string): AgentToolTrace => {
      const name = call.function.name || 'tool';
      return {
        id, name, status: 'running', argsText: call.function.arguments,
        label: args ? formatToolDisplayLabel(name, args) : `准备调用工具 ${name}…`,
      };
    };
    const turn = await streamTurn(AGENT_TOOLS, {
      ...streamCallbacks('正在生成回复…'),
      onToolCallDelta: (partialCalls) => {
        signal?.throwIfAborted();
        const previews = partialCalls.map((call, index) => newTrace(
          call, readJsonRecord(call.function.arguments || '{}'), call.id || `pending_${round}_${index}`,
        ));
        setRoundTraces(previews);
        publishAssistant(previews[0]?.label ?? '正在准备调用工具…');
      },
    });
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
      setRoundTraces([]);
      return finishTurn(turn, turn.finishReason === 'tool_calls' ? '模型返回的工具调用不完整或未通过参数校验。' : undefined);
    }

    workingHistory.push(assistantApiMessage(turn, true));
    const roundTraces = calls.map(({ call, args }) => ({
      ...newTrace(call, args, call.id), ...(call.extra_content && { extra_content: call.extra_content }),
    }));
    setRoundTraces(roundTraces);

    for (const [i, { call: tc, args }] of calls.entries()) {
      assertAttachmentAccess();
      const trace = roundTraces[i];
      publishAssistant(`正在执行：${trace.label}…`, null);

      assertAttachmentAccess();
      const executed = await executeAgentToolCall(tc, args, caseAccess, signal);
      assertAttachmentAccess();
      Object.assign(trace, executed.tracePatch);
      publishAssistant(trace.status === 'success' ? `已完成：${trace.label}` : `工具提示：${trace.label}`, null);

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
  const finalTurn = await streamTurn(
    [],
    streamCallbacks('正在生成最终回复…'),
    '请根据以上已经调用并取得的工具结果，直接为用户做出完整清晰的总结与解答。',
  );
  assertAttachmentAccess();
  return finishTurn(finalTurn, finalTurn.finishReason === 'tool_calls' || finalTurn.toolCalls.length
    ? '模型在最终总结时返回了工具调用，未能完成回复。' : undefined);
}
