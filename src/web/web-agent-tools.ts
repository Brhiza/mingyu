import agentToolDefinitions from './agent-tool-definitions.json';
import { optionalString, readJsonRecord } from './browser-storage';
import { asRecord } from '../lib/record-coerce';
import type { AgentToolCall, AgentToolDefinition } from '../ai';
import { warnDev } from '../lib/dev-log';
import { unpackRepromptToken, type CompactableCalculationResult } from '../core/compact';
import { inputSchemas, methodIds, methodLabels, type Method } from '../schemas/index';
import { runRepromptInBackground } from '../workers/calc-runner';
import { NO_RESULT_QUESTION } from '../prompt/prompt-question';
import { isRebuildTimingMode } from '../core/reprompt-rebuild';
import { describeMethods, getMethodJsonSchema } from '../core/method-discovery';
import { formatBirthTimeText, type PersonalCase } from './workspace/case-codec';
import { buildCaseMethodPayload, isPersonalChartMethod } from './workspace/chart-payloads';
import { formatInputError } from '../core/input-error';
import { applyGlobalRulesToPayload, loadGlobalRules } from './web-settings';
import { normalizeAgentToolInput, normalizeRelationshipValue } from '../core/tool-input-normalizer';
import { toWholeSecondIso } from '../core/whole-second-iso';
import { readAgentResultSummary, type AgentResultSummary, type AgentToolTrace } from './web-agent-storage';

export type AgentToolName = keyof typeof agentToolDefinitions.tools;
export const AGENT_TOOLS: readonly (AgentToolDefinition & { function: { name: AgentToolName } })[] =
  (Object.keys(agentToolDefinitions.tools) as AgentToolName[]).map((name) => ({
    type: 'function', function: { name, ...agentToolDefinitions.tools[name] },
  }));

export function summarizeCaseForAgent(record: PersonalCase, activeId: string | null, method?: string) {
  const clockLabel = formatBirthTimeText(record);

  let suggestedInput: Record<string, unknown> | undefined;
  try {
    if (method === 'fortune' || (method && isPersonalChartMethod(method))) {
      suggestedInput = buildCaseMethodPayload({ method, person: record });
    }
  } catch (error) {
    warnDev('web-agent', '构建建议入参失败', error);
  }

  return {
    id: record.id,
    name: record.name,
    gender: record.gender,
    calendar: record.calendar ?? 'solar',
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

export function formatToolDisplayLabel(name: string, args: Record<string, unknown>): string {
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
  return undefined;
}

type TraceResult = { summary?: unknown; prompt?: { text: string }; data?: unknown };

export async function restoreToolTraceResult(trace: AgentToolTrace): Promise<{
  method: Method; payload: Record<string, unknown>; question?: string; result: TraceResult;
} | null> {
  const { method, payload = {}, fullResult, repromptToken, summary } = trace;
  if (!method) return null;
  // 内存完整盘优先。持久化会话只保存令牌，原始参数不能代替随机抽取的盘面。
  if (fullResult == null && !repromptToken) return null;
  const original = asRecord(fullResult ?? (repromptToken && await unpackRepromptToken(repromptToken)));
  const data = asRecord(original?.data);
  if (!original || original.method !== method || typeof original.currentTime !== 'string' || !data) {
    throw new Error('记录与原盘不一致，请核对原始资料后重新排盘。');
  }
  const question = [
    method === 'minglu' ? optionalString(original.snapshotQuestion) : undefined,
    optionalString(payload.question), trace.question,
  ].find(value => value?.trim());
  // Agent 的指令和约束留在会话内。进入结果页时核验原盘，并按原时刻生成用户版提示。
  const { prompt } = await runRepromptInBackground<{ prompt: { text: string } }>({
    method, result: original, currentTime: original.currentTime, question: question ?? NO_RESULT_QUESTION,
  }, {
    promptGuidance: loadGlobalRules().prompt,
    ...(method === 'minglu' && isRebuildTimingMode(data.timingMode) && { timingMode: data.timingMode }),
  });
  return { method, payload, question, result: { ...original, ...(!original.summary && summary && { summary }), prompt } };
}

const MAX_TOOL_IDENTIFIER_LENGTH = 256;
const MAX_TOOL_ARGUMENTS_LENGTH = 256 * 1024;

export type AgentToolCallValidation =
  | { ok: true; args: Record<string, unknown> }
  | {
      ok: false;
      fatal: boolean;
      reason: string;
      definition?: (typeof AGENT_TOOLS)[number];
    };

export function inspectAgentToolCall(call: AgentToolCall): AgentToolCallValidation {
  if (!call || typeof call.id !== 'string' || !call.id.trim() || call.id.length > MAX_TOOL_IDENTIFIER_LENGTH
      || call.type !== 'function' || !call.function
      || typeof call.function.name !== 'string' || typeof call.function.arguments !== 'string'
      || call.function.arguments.length > MAX_TOOL_ARGUMENTS_LENGTH) {
    return { ok: false, fatal: true, reason: '工具调用结构或大小超出限制。' };
  }
  const definition = AGENT_TOOLS.find((tool) => tool.function.name === call.function.name);
  if (!definition) {
    return { ok: false, fatal: false, reason: `未知的工具：${call.function.name}` };
  }
  const args = readJsonRecord(call.function.arguments);
  if (!args) {
    return { ok: false, fatal: true, reason: '工具参数不是有效的 JSON 对象。', definition };
  }
  const { properties, required = [] } = definition.function.parameters as {
    properties: Record<string, { type: string; enum?: string[] }>;
    required?: string[];
  };
  const missing = required.filter((key) => !Object.hasOwn(args, key));
  if (missing.length > 0) {
    return { ok: false, fatal: false, reason: `缺少必填参数：${missing.join('、')}`, definition };
  }
  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key)) {
      return { ok: false, fatal: true, reason: `包含未定义的参数：${key}`, definition };
    }
    if (value === null && !required.includes(key)) continue;
    const property = properties[key];
    if (typeof value !== property.type || (property.type === 'object' && (!value || Array.isArray(value)))) {
      return {
        ok: false,
        fatal: false,
        reason: `参数「${key}」类型无效，预期为 ${property.type}。`,
        definition,
      };
    }
    if (property.enum && !property.enum.includes(value as string)) {
      return {
        ok: false,
        fatal: false,
        reason: `参数「${key}」取值无效，可选值为：${property.enum.join(' / ')}。`,
        definition,
      };
    }
    normalized[key] = value;
  }
  return { ok: true, args: normalized };
}

export function validateAgentToolCall(call: AgentToolCall): Record<string, unknown> | undefined {
  const checked = inspectAgentToolCall(call);
  return checked.ok ? checked.args : undefined;
}

export type AgentToolResult = { contentForModel: string; tracePatch: Partial<AgentToolTrace> };
export type AgentCaseAccess = {
  allowedCaseIds: ReadonlySet<string>;
  cases: ReadonlyMap<string, PersonalCase>;
  attachedCaseId: string | null;
};
type AgentToolHandler = (
  args: Record<string, unknown>, label: string, signal: AbortSignal | undefined, caseAccess: AgentCaseAccess,
) => AgentToolResult | Promise<AgentToolResult>;

export function listAgentMethods(category: unknown) {
  const { count, categories } = describeMethods({ category: typeof category === 'string' ? category as never : undefined });
  return { count, categories: categories.map(({ id, label, methods }) => ({
    id, label, methods: methods.map(({ id: methodId, label: methodLabel, description }) => ({ id: methodId, label: methodLabel, description })),
  })) };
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
    const [{ webExamples }, { getPromptCatalog }] = await Promise.all([
      import('./web-examples'),
      import('../catalog'),
    ]);
    signal?.throwIfAborted();
    const out = {
      method,
      label: methodLabels[method],
      description: inputSchemas[method].description ?? methodLabels[method],
      example: webExamples[method],
      inputSchema: getMethodJsonSchema(method, methodIds),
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
  get_current_time: async (_parsedArgs, displayLabel) => {
    const rules = loadGlobalRules();
    const now = new Date();
    let calendarMeta: Record<string, unknown> = {};
    try {
      // 动态导入以守住首页静态闭包（+0 B），避免把历表拖入首屏。
      const [{ getNoonGregorianDaySixtyCycle, getSolarTermBoundaries }, { getLunarDayAt }, { formatCivilDate, getCivilDateTimeAtFixedOffset }] =
        await Promise.all([
          import('../systems/calendar'),
          import('../systems/lunar-calendar'),
          import('../systems/shared/civil-time'),
        ]);
      const bj = getCivilDateTimeAtFixedOffset(now, 8);
      const weekday = ['星期日', '星期一', '星期二', '星期三', '星期四', '星期五', '星期六'][
        new Date(Date.UTC(bj.year, bj.month - 1, bj.day)).getUTCDay()
      ]!;
      const lunar = getLunarDayAt(now.getTime(), 8);
      const dayGanZhi = getNoonGregorianDaySixtyCycle(bj.year, bj.month, bj.day);
      const terms = getSolarTermBoundaries(now.getTime(), 'all');
      calendarMeta = {
        beijingDate: formatCivilDate(bj),
        weekday,
        lunarDate: `${lunar.getLunarMonth().toString()}${lunar.getName()}`,
        dayGanZhi,
        ...(bj.hour === 23 ? { ziDayAdvanceNote: '当前为北京时间晚子时（23:00–24:00），按子初换日口径流派已进次日日柱。' } : {}),
        ...(terms.active ? { currentSolarTerm: terms.active.term.getName() } : {}),
        ...(terms.next ? {
          nextSolarTerm: {
            name: terms.next.term.getName(),
            beijingDate: formatCivilDate(getCivilDateTimeAtFixedOffset(new Date(terms.next.utcTimestamp), 8)),
          },
        } : {}),
      };
    } catch {
      calendarMeta = {};
    }
    const out = {
      iso: toWholeSecondIso(now),
      localString: now.toLocaleString('zh-CN', { hour12: false }),
      ...calendarMeta,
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
      const birth = primary
        ? buildCaseMethodPayload({
            method,
            person: primary,
            partner,
            question,
            relationship: typeof relationship === 'string' ? relationship : undefined,
          })
        : {};
      resolvedInput = { ...birth, ...overrides };
    }

    const normalizedInput = normalizeAgentToolInput(method, resolvedInput, {
      defaultLongitude: rules.time.defaultPlaceLongitude,
      defaultLatitude: rules.time.defaultPlaceLatitude,
      defaultTimezone: 8,
    });

    const appliedPayload = applyGlobalRulesToPayload(
      method,
      normalizedInput,
      false,
      rules,
    ) as Record<string, unknown>;

    try {
      signal?.throwIfAborted();
      const { executeCalculateDetailed } = await import('../core/service');
      let guardrails = '';
      const { response, fullResult } = await executeCalculateDetailed({
        method,
        input: appliedPayload,
        responseMode: 'compact',
        context: {
          promptGuidance: rules.prompt,
          promptProfile: 'agent',
          onAgentGuardrails: (text) => { guardrails = text; },
        },
      });
      signal?.throwIfAborted();
      const compact = response as Awaited<ReturnType<typeof import('../core/compact').toCompactResult>>;
      const summary = buildResultSummary(compact);
      const question =
        typeof appliedPayload.question === 'string' ? appliedPayload.question.trim() : undefined;
      const modelPayload = {
        version: compact.version,
        method: compact.method,
        ...(compact.method === 'random-divination' ? { selectedMethod: asRecord(fullResult.data)?.selectedMethod } : {}),
        label: methodLabels[method],
        currentTime: compact.currentTime,
        summary: compact.summary ?? null,
        promptText: compact.prompt.text,
        ...(guardrails ? { guardrails } : {}),
        repromptToken: compact.repromptToken,
      };
      return toolResult(displayLabel, 'success', modelPayload, {
        method,
        methodLabel: methodLabels[method],
        ...(question ? { question } : {}),
        ...(summary ? { summary } : {}),
        repromptToken: compact.repromptToken,
        payload: appliedPayload,
        fullResult: fullResult as CompactableCalculationResult,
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
    const { executeReprompt } = await import('../core/service');
    signal?.throwIfAborted();
    let guardrails = '';
    const res = await executeReprompt({
      request: parsedArgs,
      context: {
        promptGuidance: loadGlobalRules().prompt,
        promptProfile: 'agent',
        onAgentGuardrails: (text) => { guardrails = text; },
      },
    });
    signal?.throwIfAborted();
    const method = res.method;
    const label = methodLabels[method];
    return toolResult(`追问重排「${label}」`, 'success', {
      method, label, currentTime: res.currentTime, promptText: res.prompt.text,
      ...(guardrails ? { guardrails } : {}),
    }, {
      method, methodLabel: label, question: optionalString(parsedArgs.question)?.trim() || undefined, outputPreview: '已基于原盘生成新追问依据',
    });
  },
};

export function hasAgentToolHandler(name: string): boolean {
  return Object.hasOwn(agentToolHandlers, name);
}

export async function executeAgentToolCall(
  toolCall: AgentToolCall,
  parsedArgs: Record<string, unknown>,
  caseAccess: AgentCaseAccess,
  signal?: AbortSignal,
): Promise<AgentToolResult> {
  signal?.throwIfAborted();
  const name = toolCall.function.name;
  const displayLabel = formatToolDisplayLabel(name, parsedArgs);

  try {
    const handler = hasAgentToolHandler(name) ? agentToolHandlers[name as AgentToolName] : undefined;
    if (handler) return await handler(parsedArgs, displayLabel, signal, caseAccess);

    return toolResult(displayLabel, 'error', { error: `未注册的工具：${name}` }, { errorMessage: `未知工具：${name}` });
  } catch (err) {
    signal?.throwIfAborted();
    const msg = err instanceof Error ? err.message : '工具执行失败';
    return toolResult(displayLabel, 'error', { error: msg }, { errorMessage: msg });
  }
}
