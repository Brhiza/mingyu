import { z } from 'zod';
import type { CallToolResult, Tool } from '@modelcontextprotocol/sdk/types.js';
import type { RuntimeContext } from '../core/runtime-context';
import { coerceMcpInput } from '../core/mcp-input-coerce';
import { checkRemoteJsonStructure } from '../core/worker-budget';
import type { Method } from '../method-meta';

export type McpRuntime = RuntimeContext & { enabledMethods: readonly Method[]; remote: boolean };

type ToolConfig<S extends z.ZodObject = z.ZodObject> = { description: string; inputSchema: S };
type RunTool = (args: unknown, runtime: McpRuntime) => Promise<CallToolResult>;

export function createToolRegistry() {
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
      registerRawTool(name, config, (args, runtime) => {
        const { value, parsedJson } = coerceMcpInput(args, config.inputSchema, { remote: runtime.remote });
        if (runtime.remote && parsedJson) checkRemoteJsonStructure(value);
        return handler(config.inputSchema.parse(value), runtime);
      });
    },
  };
}

export type ToolRegistry = ReturnType<typeof createToolRegistry>;
