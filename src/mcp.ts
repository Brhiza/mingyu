import { createToolRegistry, type McpRuntime, type ToolRegistry } from './lib/mcp-tool-registry';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { inputSchemas, type Method } from './core';
import { getPromptCatalog } from './catalog';
import { z } from 'zod';
import { createCalculateRequest, createRepromptRequest, methodEnglishLabels, methodIds, methodLabels, methodPromptSchema } from './schemas/index';
import { METHOD_CATEGORY_IDS } from './method-registry';
import { AssetLoadError } from './data/loaders/json-asset';
import { formatDomainErrorBody, unsupportedMethod } from './core/domain-error';
import { shorten } from './core/input-error';
import { coerceMcpInput } from './core/mcp-input-coerce';
import { describeMethod, describeMethods, executeCalculate, executeReprompt, getMethodJsonSchema, getRepromptJsonSchema } from './core/service';
import { asRecord } from './lib/record-coerce';
import { checkRemoteJsonStructure } from './core/worker-budget';
import type { RuntimeContext } from './core/runtime-context';
import { callableMethods, enabledInputSchema, enabledMethods } from './core/enabled-methods';
import { APP_VERSION } from './app-version';
import { AjvJsonSchemaValidator } from '../scripts/stubs/mcp-ajv-validator';

const disabledJsonSchemaValidator = new AjvJsonSchemaValidator();

export { enabledInputSchema, enabledMethods };

export type McpServerMode = 'full' | 'router';

export interface CreateMcpServerOptions {
  mode?: McpServerMode;
  remote?: boolean;
}

const verifiedRemoteArguments = new WeakSet<object>();

export function checkRemoteMcpRequestStructure(value: unknown) {
  const request = value as { method?: unknown; params?: { name?: unknown; arguments?: unknown } } | null;
  const reprompt = request?.method === 'tools/call' && request.params?.name === 'reprompt';
  checkRemoteJsonStructure(value, reprompt ? ['params', 'arguments', 'result'] : undefined);
  const args = request?.params?.arguments;
  if (args && typeof args === 'object') verifiedRemoteArguments.add(args);
}

function toolResult(result: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
}

function calculateForTool(
  method: Method, args: Record<string, unknown>, runtime: McpRuntime,
  responseMode: 'full' | 'compact' = 'full', outputLanguage?: string, normalize = false,
) {
  return executeCalculate({
    method,
    input: args,
    responseMode,
    outputLanguage,
    enabled: runtime.enabledMethods,
    context: runtime,
    remote: runtime.remote,
    normalize,
    coerceInput: true,
  });
}

function repromptForTool(args: unknown, runtime: McpRuntime) {
  return executeReprompt({
    request: args,
    enabled: runtime.enabledMethods,
    context: runtime,
    remote: runtime.remote,
  });
}

function registerRepromptTool(server: ToolRegistry, enabled: readonly Method[], compactSchema = false) {
  // The shared reprompt entry validates the envelope and decoded token.
  const inputSchema = createRepromptRequest(enabled, { compactSchema });
  server.registerRawTool('reprompt', {
    description: 'Generate a follow-up prompt from a prior result or repromptToken. Supports outputLanguage. Use get_method_schema in router mode for full snapshot fields. / 基于原盘结果或 repromptToken 追问，支持 outputLanguage。',
    inputSchema,
  }, async (args, runtime) => {
    const coerced = coerceMcpInput(args, inputSchema, { remote: runtime.remote });
    let nextArgs = coerced.value;
    let parsedJson = coerced.parsedJson;
    const record = asRecord(nextArgs);
    const promptRecord = asRecord(record?.prompt);
    if (record && promptRecord) {
      const rawMethod = record.method ?? asRecord(record.result)?.method;
      const resolvedMethod = typeof rawMethod === 'string' && enabled.includes(rawMethod as Method)
        ? (rawMethod as Method)
        : undefined;
      const promptSchema = resolvedMethod ? methodPromptSchema(resolvedMethod) : undefined;
      if (promptSchema) {
        const promptCoerced = coerceMcpInput(promptRecord, promptSchema, { remote: runtime.remote });
        nextArgs = { ...record, prompt: promptCoerced.value };
        parsedJson ||= promptCoerced.parsedJson;
      }
    }
    if (runtime.remote && parsedJson) {
      checkRemoteJsonStructure(nextArgs, ['result']);
    }
    return toolResult(await repromptForTool(nextArgs, runtime));
  });
}

function registerFullTools(server: ToolRegistry, enabled: readonly Method[]) {
  for (const method of enabled) {
    server.registerRawTool(method, {
      description: `${methodEnglishLabels[method]} (${methodLabels[method]}). ${inputSchemas[method].description ?? ''} Returns structured chart data & AI prompt (supports optional outputLanguage).`,
      inputSchema: enabledInputSchema(method, enabled),
    }, async (args, runtime) => toolResult(await calculateForTool(method, args as Record<string, unknown>, runtime)));
  }
  if (enabled.length) {
    registerRepromptTool(server, enabled);
    server.registerTool('prompt_catalog', {
      description: 'Inspect prompt topics, subtopics, scopes, and school options for enabled methods. / 查询已启用术数的提示词主题、子主题、范围与流派选项。',
      inputSchema: z.object({ method: z.enum(enabled).optional() }).strict(),
    }, async ({ method }) => {
      if (method && !enabled.includes(method)) throw unsupportedMethod();
      const result = { methods: getPromptCatalog(method ? [method] : enabled) };
      return toolResult(result);
    });
  }
}

function registerRouterTools(server: ToolRegistry, enabled: readonly Method[]) {
  if (!enabled.length) return;

  server.registerTool('list_methods', {
    description: `List enabled Eastern/Western metaphysics methods by category (with English/Chinese labels; ${methodIds.length} methods in the registry) before calling get_method_schema or calculate. / 列出开放术数方法标识、中英文名称与分类。`,
    inputSchema: z.object({
      category: z.enum(METHOD_CATEGORY_IDS).optional(),
    }).strict(),
  }, async ({ category }) => toolResult(describeMethods({ enabled, category })));

  server.registerTool('get_method_schema', {
    description: 'Fetch the input JSON Schema and prompt options for a single method on demand. / 按需获取单个术数方法的输入 Schema 与提示词选项。',
    inputSchema: z.object({
      method: z.enum(enabled),
    }).strict(),
  }, async ({ method }) => {
    const result = {
      method,
      ...describeMethod(method),
      inputSchema: getMethodJsonSchema(method, enabled),
      repromptSchema: getRepromptJsonSchema([method]),
      promptCatalog: getPromptCatalog([method])[method] ?? null,
    };
    return toolResult(result);
  });

  server.registerTool('calculate', {
    description: 'Run calculation and build AI prompt (BaZi, Zi Wei, Qi Men, Astrology, Tarot, Feng Shui, etc.). Defaults to responseMode:"compact" returning summary, prompt.text & repromptToken. Pass outputLanguage (e.g. "en","zh-TW","ja","ko","vi") for non-Simplified-Chinese output. / 执行排盘计算，默认 compact 返回省流结果与 repromptToken。',
    inputSchema: createCalculateRequest(enabled),
  }, async ({ method, input, responseMode, outputLanguage }, runtime) => toolResult(
    await calculateForTool(method, input, runtime, responseMode ?? 'compact', outputLanguage, true),
  ));

  registerRepromptTool(server, enabled, true);
}

const toolRegistries = new Map<string, ToolRegistry>();

function getToolRegistry(mode: McpServerMode, methods: readonly Method[]) {
  const key = `${mode}:${methods.join(',')}`;
  const cached = toolRegistries.get(key);
  if (cached) return cached;
  const registry = createToolRegistry();
  if (mode === 'router') registerRouterTools(registry, methods);
  else registerFullTools(registry, methods);
  if (toolRegistries.size >= 16) toolRegistries.delete(toolRegistries.keys().next().value!);
  toolRegistries.set(key, registry);
  return registry;
}

export function createServer(
  enabled: readonly Method[] = methodIds,
  context?: RuntimeContext,
  options?: CreateMcpServerOptions,
) {
  const server = new Server(
    { name: 'mingyu', version: APP_VERSION },
    { capabilities: { tools: { listChanged: true } }, jsonSchemaValidator: disabledJsonSchemaValidator },
  );
  const methods = callableMethods(enabled);
  const registry = getToolRegistry(options?.mode ?? 'full', methods);
  const runtime = { ...context, enabledMethods: methods, remote: options?.remote === true };

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: registry.listTools(),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params: { name, arguments: args } }) => {
    try {
      if (runtime.remote && !(args && typeof args === 'object' && verifiedRemoteArguments.delete(args))) {
        checkRemoteJsonStructure(args, name === 'reprompt' ? ['result'] : undefined);
      }
      const tool = registry.tools.get(name);
      if (!tool) {
        const label = shorten(name, 64)
          .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '�');
        throw unsupportedMethod(`Tool ${label} not found`);
      }
      return await tool.run(args ?? {}, runtime);
    } catch (error) {
      const body = formatDomainErrorBody(error, {
        internalMessage: name === 'reprompt' ? '生成提示词失败' : '计算失败',
      });
      const text = error instanceof AssetLoadError ? `服务资源不可用：${body.message}` : body.message;
      return {
        isError: true,
        content: [{ type: 'text', text }],
        structuredContent: body,
      };
    }
  });
  return server;
}
