import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema, type CallToolResult, type Tool } from '@modelcontextprotocol/sdk/types.js';
import { calculate, inputSchemas, type Method } from './core';
import { getPromptCatalog } from './catalog';
import { z } from 'zod';
import { createCalculateRequest, createRepromptRequest, methodEnglishLabels, methodIds, methodLabels } from './schema';
import { METHOD_CATEGORY_GROUPS } from './method-registry';
import { normalizeAgentToolInput } from './tool-input-normalizer';
import { AssetLoadError } from './json-asset';
import { DomainError, formatDomainErrorBody, unsupportedMethod } from './domain-error';
import { prepareReprompt, repromptPrepared } from './reprompt';
import { checkRemoteBudget, checkRemoteRepromptBudget, remoteCalculationContext, REMOTE_COMPACT_BYTES } from './worker-budget';
import { checkRemoteJsonStructure } from './lib/json-bounds';
import type { RuntimeContext } from './runtime-context';
import { toCompactResult, type CompactableCalculationResult } from './compact';
import { enabledRandomDivinationMethods, randomDivinationSchema } from './systems/random-divination';
import { APP_VERSION } from './app-version';

export type McpServerMode = 'full' | 'router';

export interface CreateMcpServerOptions {
  mode?: McpServerMode;
  remote?: boolean;
}

export function enabledMethods(value: string | undefined, available: readonly Method[] = methodIds): Method[] {
  const configured = value?.trim() ? value.split(',').map((part) => part.trim()).filter(Boolean) : undefined;
  const methods = [...new Set(configured ?? available)] as Method[];
  const unknown = methods.filter((method) => !methodIds.includes(method));
  if (unknown.length) throw new DomainError('INTERNAL_ERROR', `ENABLED_METHODS 包含未知方法：${unknown.join(', ')}`);
  return callableMethods(methods.filter((method) => available.includes(method)));
}

function callableMethods(enabled: readonly Method[]): Method[] {
  return enabledRandomDivinationMethods(enabled).length ? [...enabled] : enabled.filter((method) => method !== 'random-divination');
}

export function enabledInputSchema(method: Method, enabled: readonly Method[]) {
  return method === 'random-divination' ? randomDivinationSchema(enabled) : inputSchemas[method];
}

export function checkRemoteMcpRequestStructure(value: unknown) {
  const request = value as { method?: unknown; params?: { name?: unknown } } | null;
  const reprompt = request?.method === 'tools/call' && request.params?.name === 'reprompt';
  checkRemoteJsonStructure(value, reprompt ? ['params', 'arguments', 'result'] : undefined);
}

type McpRuntime = RuntimeContext & { enabledMethods: readonly Method[]; remote: boolean };

type ToolConfig<S extends z.ZodObject = z.ZodObject> = { description: string; inputSchema: S };
type RunTool = (args: unknown, runtime: McpRuntime) => Promise<CallToolResult>;

function createToolRegistry() {
  const tools = new Map<string, { definition(): Tool; run: RunTool }>();
  let definitions: Tool[] | undefined;
  function registerRawTool(name: string, { inputSchema, description }: ToolConfig, run: RunTool) {
    tools.set(name, {
      definition: () => {
        const { $schema: _dialect, ...schema } = z.toJSONSchema(inputSchema, { io: 'input' });
        return { name, description, inputSchema: { ...schema, type: 'object' } as Tool['inputSchema'] };
      },
      run,
    });
  }
  return {
    tools,
    listTools: () => definitions ??= Array.from(tools.values(), ({ definition }) => definition()),
    registerRawTool,
    registerTool<S extends z.ZodObject>(
      name: string, config: ToolConfig<S>, handler: (args: z.output<S>, runtime: McpRuntime) => Promise<CallToolResult>,
    ) {
      registerRawTool(name, config, (args, runtime) => handler(config.inputSchema.parse(args), runtime));
    },
  };
}

type ToolRegistry = ReturnType<typeof createToolRegistry>;

function toolResult(result: Record<string, unknown>): CallToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(result) }], structuredContent: result };
}

async function calculateForTool(
  method: Method, args: unknown, runtime: McpRuntime, responseMode: 'full' | 'compact' = 'full',
) {
  const input = enabledInputSchema(method, runtime.enabledMethods).parse(args);
  if (runtime.remote) checkRemoteBudget(method, input);
  const context = runtime.remote ? remoteCalculationContext(method, runtime) : runtime;
  const result = await calculate(method, input, context) as CompactableCalculationResult;
  return responseMode === 'full' ? result : toCompactResult(result, runtime.remote ? REMOTE_COMPACT_BYTES : undefined, context);
}

async function repromptForTool(args: unknown, runtime: McpRuntime) {
  const input = await prepareReprompt(args, runtime.enabledMethods, { context: runtime, remote: runtime.remote });
  if (runtime.remote) checkRemoteRepromptBudget(input.method, input.result.data, input.prompt ?? input.result.promptOptions);
  return repromptPrepared(input, runtime.remote ? remoteCalculationContext(input.method, runtime) : runtime);
}

function registerRepromptTool(server: ToolRegistry, enabled: readonly Method[], compactSchema = false) {
  // The shared reprompt entry validates the envelope and decoded token.
  server.registerRawTool('reprompt', {
    description: 'Generate a follow-up prompt from a prior result or repromptToken. Supports outputLanguage. Use get_method_schema in router mode for full snapshot fields. / 基于原盘结果或 repromptToken 追问，支持 outputLanguage。',
    inputSchema: createRepromptRequest(enabled, { compactSchema }),
  }, async (args, runtime) => toolResult(await repromptForTool(args, runtime)));
}

function registerFullTools(server: ToolRegistry, enabled: readonly Method[]) {
  for (const method of enabled) {
    server.registerRawTool(method, {
      description: `${methodEnglishLabels[method]} (${methodLabels[method]}). ${inputSchemas[method].description ?? ''} Returns structured chart data & AI prompt (supports optional outputLanguage).`,
      inputSchema: enabledInputSchema(method, enabled),
    }, async (args, runtime) => toolResult(await calculateForTool(method, args, runtime)));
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
  const enabledSet = new Set(enabled);

  server.registerTool('list_methods', {
    description: `List enabled Eastern/Western metaphysics methods by category (with English/Chinese labels; ${methodIds.length} methods in the registry) before calling get_method_schema or calculate. / 列出开放术数方法标识、中英文名称与分类。`,
    inputSchema: z.object({
      category: z.enum(['mingli', 'ziwei-astro', 'qimen-liuren', 'divination', 'fengshui', 'name-classics']).optional(),
    }).strict(),
  }, async ({ category }) => {
    const groups = METHOD_CATEGORY_GROUPS
      .filter((group) => !category || group.id === category)
      .map((group) => ({
        id: group.id,
        label: group.label,
        labelEn: group.labelEn,
        methods: group.methods
          .filter((id) => enabledSet.has(id))
          .map((id) => ({
            id,
            label: methodLabels[id],
            labelEn: methodEnglishLabels[id],
            description: inputSchemas[id].description ?? methodLabels[id],
          })),
      }))
      .filter((group) => group.methods.length > 0);
    const result = { count: groups.reduce((sum, group) => sum + group.methods.length, 0), totalEnabled: enabled.length, categories: groups };
    return toolResult(result);
  });

  server.registerTool('get_method_schema', {
    description: 'Fetch the input JSON Schema and prompt options for a single method on demand. / 按需获取单个术数方法的输入 Schema 与提示词选项。',
    inputSchema: z.object({
      method: z.enum(enabled),
    }).strict(),
  }, async ({ method }) => {
    const result = {
      method,
      label: methodLabels[method],
      labelEn: methodEnglishLabels[method],
      description: inputSchemas[method].description ?? methodLabels[method],
      inputSchema: z.toJSONSchema(enabledInputSchema(method, enabled)),
      repromptSchema: z.toJSONSchema(createRepromptRequest([method])),
      promptCatalog: getPromptCatalog([method])[method] ?? null,
    };
    return toolResult(result);
  });

  server.registerTool('calculate', {
    description: 'Run calculation and build AI prompt (BaZi, Zi Wei, Qi Men, Astrology, Tarot, Feng Shui, etc.). Defaults to responseMode:"compact" returning summary, prompt.text & repromptToken. Pass outputLanguage (e.g. "en","zh-TW","ja","ko","vi") for non-Simplified-Chinese output. / 执行排盘计算，默认 compact 返回省流结果与 repromptToken。',
    inputSchema: createCalculateRequest(enabled),
  }, async ({ method, input, responseMode, outputLanguage }, runtime) => {
    const mergedInput = outputLanguage && input.outputLanguage === undefined ? { ...input, outputLanguage } : input;
    const normalized = normalizeAgentToolInput(method, mergedInput);
    return toolResult(await calculateForTool(method, normalized, runtime, responseMode ?? 'compact'));
  });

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
  const server = new Server({ name: 'mingyu', version: APP_VERSION }, { capabilities: { tools: { listChanged: true } } });
  const methods = callableMethods(enabled);
  const registry = getToolRegistry(options?.mode ?? 'full', methods);
  const runtime = { ...context, enabledMethods: methods, remote: options?.remote === true };

  server.setRequestHandler(ListToolsRequestSchema, () => ({
    tools: registry.listTools(),
  }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params: { name, arguments: args } }) => {
    try {
      if (runtime.remote) checkRemoteJsonStructure(args, name === 'reprompt' ? ['result'] : undefined);
      const tool = registry.tools.get(name);
      if (!tool) {
        const label = (name.length > 64 ? name.slice(0, 63).replace(/[\uD800-\uDBFF]$/, '') + '…' : name)
          .replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, '�');
        throw unsupportedMethod(`Tool ${label} not found`);
      }
      return await tool.run(args ?? {}, runtime);
    } catch (error) {
      const body = formatDomainErrorBody(error, {
        legacyInputPath: 'input',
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
