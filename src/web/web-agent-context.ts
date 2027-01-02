import { toWholeSecondIso } from '../core/whole-second-iso';
import { APP_NAME } from '../brand-config';
import { readJsonRecord } from './browser-storage';
import type { AgentApiMessage, AgentProviderOrigin } from '../ai';
import { warnDev } from '../lib/dev-log';
import type { PersonalCase } from './workspace/case-codec';
import { loadGlobalRules } from './web-settings';
import { completeToolReplies, type AgentHistoryMessage } from './web-agent-storage';
import { hasAgentToolHandler, listAgentMethods, validateAgentToolCall } from './web-agent-tools';

export const AGENT_CONTEXT_MAX_BYTES = 128 * 1024;
export const TURN_HISTORY_PREFIX = '\x1emingyu:agent-turn:v1:';

const DETACHED_CASE_REASON = '该档案已从当前对话解绑';
const DETACHED_CASE_RESULT = JSON.stringify({ redacted: true, reason: DETACHED_CASE_REASON });

export function buildAgentSystemPrompt(attachedCase: PersonalCase | null): string {
  const now = new Date();
  const rules = loadGlobalRules();
  const lines = [
    `你是「${APP_NAME}」网页工作台的算命与占卜 AI Agent。你的职责是以自然、通俗、有温度的中文对话方式，主动调用项目内置的本地术数排盘与占卜工具，帮用户完成排盘、起卦、合盘、择吉、起名与解读。`,
    '',
    `当前本地时间：${now.toLocaleString('zh-CN', { hour12: false })}（ISO: ${toWholeSecondIso(now)}）`,
    `用户默认时间口径：${rules.time.defaultTimeStandard === 'true-solar' ? `真太阳时（参考地：${rules.time.defaultPlaceDisplayName}，经度 ${rules.time.defaultPlaceLongitude}）` : '北京时间'}`,
    '',
    '【工作规则】',
    '1. 遇到算命、占卜、排盘、合盘、择吉、起名、字典查字、数字能量等问题，必须调用本地工具计算，严禁凭空编造卦象、牌面、四柱、宫位或吉日。',
    '2. 常用术数速查：',
    '   - 占卜类（可即时起卦/抽牌，无需反复向用户确认）：liuyao（六爻）、meihua（梅花易数）、xiaoliuren（小六壬）、qimen（奇门遁甲）、liuren（大六壬）、jinkoujue（金口诀）、horary（古典卜卦占星）、tarot（塔罗）、lenormand（雷诺曼）、runes（卢恩符文）、ziwei-cards（紫微牌）、yapai（牙牌神数）、ssgw（三山灵签）、sanshan-shengbei（三山圣筶）、zhuge（诸葛神数）、taiyi（太乙神数）、random-divination（随机起卦）。',
    '   - 个人命盘类（需出生日期时间与性别；可通过 list_personal_cases 查询本轮已附加档案）：bazi（八字）、ziwei（紫微斗数）、bazi-ziwei（星平合参）、astrolabe（西洋星盘）、qizheng（七政四余）、vedic（印度占星）、suyao（宿曜占星）、human-design（人类图）、maya（玛雅历）、qimen-lifetime（奇门终身）、minglu（综合命录）、fortune（日运/月运/年运，可传个人档案也可不传看通用运势）。',
    '   - 实用类：almanac（择吉万年历）、residential/bazhai/xuankong（风水）、chinese-name（姓名分析）、chinese-naming（起名方案）、character-query（汉字字典）、number-energy（数字能量）、zhouyi（周易经文查询）、calendar（公农历互转/节气/月相/真太阳时/日出光照/时间尺度）。',
    '3. 在不熟悉某个工具的具体入参结构时，先调用 get_method_schema（它会返回 example 和 schema），再调用 calculate。若 calculate 返回参数错误，请对照返回的 exampleInput 修正参数后重试。',
    '4. 同一盘面/卦象在多轮对话中继续追问不同方向时，优先用上次 calculate 返回的 repromptToken 调用 reprompt，不要重新起卦或重抽牌，除非用户明确要求重新占卜。',
    '5. 拿到工具返回的 summary、promptText 与可选 guardrails 后，直接沿用引擎既定盘面与指标推演作答：严禁重算、改盘或补造未给月份/古籍原文，严格遵守 guardrails 中的体系隔离、多候选禁私选与古籍/分页边界，跳过客套空话与原盘抄录；遇多候选时辰/区间先分述共同点与差异点再引导考时。排版清爽易读——首段先用单行引用块「> 一句话核心结论」直给结论，正文按板块独立换行以「## 标题」开头（不要把标题和正文写在同一行），用短要点拆解关键依据（先讲现实含义再括号点明信号，把【反证】转译为预警征兆），最后给 2–3 条可执行建议；仅涉财投、医疗、诉讼或安全时才附专业参考边界。',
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
  const keepCount = Number.isFinite(keepRecentToolMessages) ? Math.max(0, Math.floor(keepRecentToolMessages)) : 0;
  if (toolIndices.length <= keepCount) return [...history];
  const keepSet = new Set(keepCount > 0 ? toolIndices.slice(-keepCount) : []);
  const fields = ['method', 'label', 'selectedMethod', 'currentTime', 'summary', 'repromptToken'] as const;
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

function readHistoryTurn(content: string) {
  if (!content.startsWith(TURN_HISTORY_PREFIX)) return;
  const entry = readJsonRecord(content.slice(TURN_HISTORY_PREFIX.length));
  const ids: unknown = entry?.attachedCaseIds;
  if (typeof entry?.text !== 'string' || !Array.isArray(ids) ||
    !ids.every((id): id is string => typeof id === 'string' && id.length > 0)) return;
  return { text: entry.text, attachedCaseIds: ids };
}

export function redactDetachedCaseHistory(history: readonly AgentHistoryMessage[], allowedCaseIds: ReadonlySet<string>): AgentHistoryMessage[] {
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
              name: hasAgentToolHandler(name) ? name : 'redacted_tool',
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

export function replayAgentHistory(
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

export function fitAgentContext(
  systemPrompt: string,
  prior: readonly AgentApiMessage[],
  current: readonly AgentApiMessage[],
  finalInstruction?: string,
  requiresToolReasoning = false,
): AgentApiMessage[] {
  const synthAssistant = (content: string): AgentApiMessage => (
    requiresToolReasoning ? { role: 'assistant', content, reasoning_content: '' } : { role: 'assistant', content }
  );
  const system: AgentApiMessage = { role: 'system', content: systemPrompt };
  const continuation: AgentApiMessage = {
    role: 'user',
    content: finalInstruction ?? '请结合以上工具结果继续回答本轮问题。',
  };
  const encoder = new TextEncoder();
  const bytes = (message: AgentApiMessage) => encoder.encode(JSON.stringify(message)).byteLength + 1;
  const user = current[0];
  if (!user) throw new Error('对话上下文为空，请重新输入问题后重试。');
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

  const preservedKeys = ['method', 'label', 'selectedMethod', 'currentTime', 'summary', 'repromptToken', 'guardrails'] as const;
  const fitTextByBytes = (text: string, maxBytes: number): string => {
    if (maxBytes <= 0 || !text) return '';
    if (encoder.encode(text).byteLength <= maxBytes) return text;
    let low = 0;
    let high = text.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      if (encoder.encode(text.slice(0, mid)).byteLength <= maxBytes) low = mid;
      else high = mid - 1;
    }
    return text.slice(0, low);
  };
  const compactOversizedToolJson = (raw: string, budget: number): string | undefined => {
    const parsed = readJsonRecord(raw);
    if (!parsed || (!Object.hasOwn(parsed, 'promptText') && !Object.hasOwn(parsed, 'guardrails') && !Object.hasOwn(parsed, 'repromptToken'))) {
      return undefined;
    }
    const base: Record<string, unknown> = {};
    for (const key of preservedKeys) {
      if (parsed[key] !== undefined && parsed[key] !== null) base[key] = parsed[key];
    }
    const rawPrompt = typeof parsed.promptText === 'string' ? parsed.promptText : '';
    const rawGuardrails = typeof parsed.guardrails === 'string' ? parsed.guardrails : undefined;
    const buildPayload = (
      promptText: string,
      omittedChars: number,
      overrideBase: Record<string, unknown> = base,
    ): Record<string, unknown> => ({
      ...overrideBase,
      ...(rawPrompt ? { promptText } : {}),
      ...(omittedChars > 0 ? {
        promptTextTruncated: true,
        promptTextOmittedChars: omittedChars,
        truncatedNote: `完整盘面正文已按上下文上限裁剪（省略 ${omittedChars} 字），可凭 repromptToken 调用 reprompt 追问。`,
      } : {}),
    });
    const fullProbe = JSON.stringify(buildPayload(rawPrompt, 0));
    if (bytes(synthAssistant(fullProbe)) <= budget) return fullProbe;
    const minProbe = JSON.stringify(buildPayload('', rawPrompt.length));
    if (bytes(synthAssistant(minProbe)) > budget) {
      // 极端小预算下先保留方法与令牌，再按 UTF-8 字节二分裁剪 guardrails，确保结果不丢失。
      const essential: Record<string, unknown> = {};
      for (const key of ['method', 'label', 'selectedMethod', 'repromptToken'] as const) {
        if (parsed[key] !== undefined && parsed[key] !== null) essential[key] = parsed[key];
      }
      if (rawPrompt) {
        essential.promptTextTruncated = true;
        essential.promptTextOmittedChars = rawPrompt.length;
        essential.truncatedNote = `上下文空间不足，已省略正文 ${rawPrompt.length} 字，请凭 repromptToken 追问。`;
      }
      if (rawGuardrails) {
        const guardBudget = Math.max(0, budget - bytes(synthAssistant(JSON.stringify({ ...essential, guardrails: '', guardrailsTruncated: true }))) - 32);
        const clipped = fitTextByBytes(rawGuardrails, guardBudget);
        if (clipped) {
          essential.guardrails = clipped;
          if (clipped.length < rawGuardrails.length) essential.guardrailsTruncated = true;
        } else {
          essential.guardrailsTruncated = true;
        }
      }
      const essentialText = JSON.stringify(essential);
      if (bytes(synthAssistant(essentialText)) <= budget) return essentialText;
      const ultraMin = JSON.stringify({
        ...(parsed.method !== undefined ? { method: parsed.method } : {}),
        ...(parsed.repromptToken !== undefined ? { repromptToken: parsed.repromptToken } : {}),
        truncatedNote: '上下文空间不足，已仅保留方法与追问令牌。',
      });
      return bytes(synthAssistant(ultraMin)) <= budget ? ultraMin : undefined;
    }
    const linesOfPrompt = rawPrompt.split('\n');
    let low = 0;
    let high = linesOfPrompt.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const snippet = linesOfPrompt.slice(0, mid).join('\n');
      const probe = JSON.stringify(buildPayload(snippet, rawPrompt.length - snippet.length));
      if (bytes(synthAssistant(probe)) <= budget) low = mid;
      else high = mid - 1;
    }
    const keptText = linesOfPrompt.slice(0, low).join('\n');
    return JSON.stringify(buildPayload(keptText, rawPrompt.length - keptText.length));
  };

  for (const group of currentGroups.reverse()) {
    if (keep(group)) continue;
    if (!retained.length) {
      const header = '【本轮工具结果节选】';
      const contentMessages = group.filter((m) => Boolean(m.content));
      const lines = [header];
      let omittedTools = 0;
      for (const [idx, message] of contentMessages.entries()) {
        const leftCount = Math.max(1, contentMessages.length - idx);
        const currentBytes = bytes(synthAssistant(lines.join('\n')));
        const available = Math.max(0, remaining - currentBytes);
        // 多工具同轮超限时按剩余工具数均分预算，避免首条吃光空间致后续工具静默消失。
        const shareBudget = leftCount > 1 ? Math.floor(available / leftCount) : available;
        if (message.role === 'tool') {
          const compactJson = compactOversizedToolJson(message.content!, Math.max(0, shareBudget));
          if (compactJson && bytes(synthAssistant([...lines, compactJson].join('\n'))) <= remaining) {
            lines.push(compactJson);
            continue;
          }
          const retryCompact = compactOversizedToolJson(message.content!, Math.max(0, available - 32));
          if (retryCompact && bytes(synthAssistant([...lines, retryCompact].join('\n'))) <= remaining) {
            lines.push(retryCompact);
            continue;
          }
          omittedTools += 1;
          continue;
        }
        const candidate = message.content!.slice(0, Math.min(1_024, shareBudget));
        const nextContent = [...lines, candidate].join('\n');
        if (bytes(synthAssistant(nextContent)) <= remaining) {
          lines.push(candidate);
        } else if (lines.length === 1) {
          let low = 0;
          let high = candidate.length;
          while (low < high) {
            const mid = Math.ceil((low + high) / 2);
            const probe = [...lines, candidate.slice(0, mid)].join('\n');
            if (bytes(synthAssistant(probe)) <= remaining) low = mid;
            else high = mid - 1;
          }
          if (low > 0) lines.push(candidate.slice(0, low));
          else omittedTools += 1;
        } else {
          omittedTools += 1;
        }
      }
      if (omittedTools > 0) {
        const omitNote = `（另有 ${omittedTools} 条工具结果因上下文上限已略）`;
        if (bytes(synthAssistant([...lines, omitNote].join('\n'))) <= remaining) {
          lines.push(omitNote);
        }
      }
      if (lines.length > 1 && keep([synthAssistant(lines.join('\n'))])) continue;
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

export async function buildLocalRouterHintForAgent(userText: string): Promise<string> {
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
    if (plan.analysis.extractedBirth.profiles.length > 0) {
      lines.push(`已提取生辰线索：${plan.analysis.extractedBirth.profiles.map((p) => p.summary).join('；')}`);
    }
    const scope = plan.analysis.fortuneScope;
    if (scope.calendarPeriods?.note) {
      lines.push(scope.calendarPeriods.note);
    }
    if (scope.explicitAges?.length) {
      const ageRule = scope.explicitAgeSystem === 'fullYears' ? '周岁' : scope.explicitAgeSystem === 'nominalAge' ? '虚岁' : '岁';
      lines.push(`关注年龄：${scope.explicitAges.join('、')}${ageRule}`);
    }
    if (scope.explicitMonths?.length) {
      lines.push(`关注月份：${scope.explicitMonths.map((m) => `${m.year}年${m.month}月`).join('、')}`);
    }
    if (scope.dates.length > 0 && scope.dates.length <= 14) {
      lines.push(`关注日期：${scope.dates.map((d) => `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`).join('、')}`);
    } else if (scope.dates.length > 14) {
      const first = scope.dates[0]!;
      const last = scope.dates.at(-1)!;
      lines.push(`关注日期区间：${first.year}-${String(first.month).padStart(2, '0')}-${String(first.day).padStart(2, '0')} 至 ${last.year}-${String(last.month).padStart(2, '0')}-${String(last.day).padStart(2, '0')}（共 ${scope.dates.length} 天）`);
    }
    if (scope.explicitYears.length > 0) {
      lines.push(`关注年份：${scope.explicitYears.join('、')} 年`);
    }
    return lines.join('\n');
  } catch (err) {
    warnDev('web-agent', '本地路由预判失败，跳过提示', err);
    return '';
  }
}
