import { readJsonRecord } from './browser-storage';
import {
  AGENT_TOOL_CALL_LIMIT_FINISH_REASON,
  isInterruptedAgentFinishReason,
  MAX_AGENT_TOOL_CALLS_PER_ROUND,
  normalizeAgentProviderOrigin,
  streamAgentCompletion,
  type AgentApiMessage,
  type AgentToolCall,
  type AgentToolDefinition,
  type AiConfig,
  type StreamAgentTurnResult,
} from '../ai';
import type { PersonalCase } from './workspace/case-codec';
import { readWebAiConfig } from './web-ai';
import type { AgentHistoryMessage, AgentToolTrace } from './web-agent-storage';
import {
  AGENT_TOOLS,
  executeAgentToolCall,
  formatToolDisplayLabel,
  inspectAgentToolCall,
  restoreToolTraceResult,
  type AgentCaseAccess,
} from './web-agent-tools';
import {
  AGENT_CONTEXT_MAX_BYTES,
  TURN_HISTORY_PREFIX,
  buildAgentSystemPrompt,
  buildLocalRouterHintForAgent,
  compressApiHistoryToolOutputs,
  fitAgentContext,
  redactDetachedCaseHistory,
  replayAgentHistory,
} from './web-agent-context';

export {
  AGENT_ACTIVE_SESSION_KEY, AGENT_SESSIONS_STORAGE_KEY, createEmptyAgentSession,
  loadActiveAgentSessionId, loadAgentSessions, saveActiveAgentSessionId,
  type AgentChatMessage, type AgentChatSession, type AgentResultSummary, type AgentToolTrace,
} from './web-agent-storage';
export { AGENT_TOOLS, restoreToolTraceResult };
export { AGENT_CONTEXT_MAX_BYTES, compressApiHistoryToolOutputs };

const MAX_TOOL_ROUNDS = 8;
const TOOL_CALL_LIMIT_MESSAGE = `模型返回的工具调用超出单轮限制（最多 ${MAX_AGENT_TOOL_CALLS_PER_ROUND} 次，参数和标识长度有限）。请缩小问题范围后重试。`;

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
  const requiresToolReasoning = /(?:^|\/)deepseek-(?:reasoner|r1(?:-[\w.-]+)?|v3\.2(?:-[\w.-]+)?|v4-pro|v4-flash|flash)$/i.test(cfg.model.trim());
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
        assertAttachmentAccess();
        latestReasoning += chunk;
        publishAssistant('模型正在深度思考…', latestReasoning);
      },
      onText(chunk: string) {
        assertAttachmentAccess();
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
    fitAgentContext(systemPrompt, modelHistory, replayAgentHistory(workingHistory, origin, requiresToolReasoning), instruction, requiresToolReasoning),
    tools,
    callbacks,
    signal,
  );
  const seenToolCallIds = new Set<string>();

  for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
    signal?.throwIfAborted();

    publishAssistant(round === 0 ? '正在思考并选择合适工具…' : '正在整理排盘结果并继续推演…');

    assertAttachmentAccess();
    const traceStart = allTraces.length;
    const setRoundTraces = (traces: AgentToolTrace[]) => {
      allTraces.splice(traceStart, allTraces.length - traceStart, ...traces);
    };
    const newTrace = (call: AgentToolCall, args: Record<string, unknown> | undefined, id: string): AgentToolTrace => {
      const name = call.function?.name || 'tool';
      return {
        id, name, status: 'running', argsText: typeof call.function?.arguments === 'string' ? call.function.arguments : '',
        label: args ? formatToolDisplayLabel(name, args) : `准备调用工具 ${name}…`,
      };
    };
    const turn = await streamTurn(AGENT_TOOLS, {
      ...streamCallbacks('正在生成回复…'),
      onToolCallDelta: (partialCalls) => {
        assertAttachmentAccess();
        const previews = partialCalls.map((call, index) => newTrace(
          call,
          readJsonRecord((typeof call.function?.arguments === 'string' && call.function.arguments) || '{}'),
          call.id || `pending_${round}_${index}`,
        ));
        setRoundTraces(previews);
        publishAssistant(previews[0]?.label ?? '正在准备调用工具…');
      },
    });
    assertAttachmentAccess();

    const roundIds = new Set<string>();
    const hasUniqueIds = turn.toolCalls.every((call) => {
      if (typeof call.id !== 'string' || !call.id.trim() || roundIds.has(call.id) || seenToolCallIds.has(call.id)) {
        return false;
      }
      roundIds.add(call.id);
      return true;
    });
    const checkedCalls = turn.finishReason === 'tool_calls' && hasUniqueIds
      ? turn.toolCalls.map((call) => ({ call, validation: inspectAgentToolCall(call) }))
      : [];
    const hasFatalCall = checkedCalls.some(({ validation }) => !validation.ok && validation.fatal);
    // 结构/大小/标识异常、非法 JSON 半包及未知越界字段整轮中止；其余单个工具参数缺失或类型/枚举错误交由模型作为 tool 错误自纠。
    if (!checkedCalls.length || hasFatalCall) {
      setRoundTraces([]);
      return finishTurn(
        turn,
        turn.finishReason === 'tool_calls'
          ? (hasUniqueIds ? '模型返回的工具调用不完整或未通过参数校验。' : '模型返回的工具调用不完整：工具调用标识重复或无效。')
          : undefined,
      );
    }
    for (const id of roundIds) seenToolCallIds.add(id);

    workingHistory.push(assistantApiMessage(turn, true));
    const roundTraces = checkedCalls.map(({ call, validation }) => ({
      ...newTrace(call, validation.ok ? validation.args : undefined, call.id),
      ...(call.extra_content && { extra_content: call.extra_content }),
    }));
    setRoundTraces(roundTraces);

    for (const [i, { call: tc, validation }] of checkedCalls.entries()) {
      assertAttachmentAccess();
      const trace = roundTraces[i];
      if (!validation.ok) {
        const errorLabel = `参数校验失败：${tc.function.name}`;
        Object.assign(trace, {
          label: errorLabel,
          status: 'error',
          errorMessage: validation.reason,
        });
        publishAssistant(`工具提示：${errorLabel}`, null);
        assertAttachmentAccess();
        workingHistory.push({
          role: 'tool',
          tool_call_id: tc.id,
          name: tc.function.name,
          content: JSON.stringify({
            error: validation.reason,
            tool: tc.function.name,
            ...(validation.definition
              ? { expectedParameters: validation.definition.function.parameters }
              : { availableTools: AGENT_TOOLS.map((tool) => tool.function.name) }),
            hint: '请对照参数定义修正 JSON 后重新调用。',
          }),
        });
        continue;
      }

      publishAssistant(`正在执行：${trace.label}…`, null);

      assertAttachmentAccess();
      const executed = await executeAgentToolCall(tc, validation.args, caseAccess, signal);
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
