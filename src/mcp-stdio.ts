import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createServer, enabledMethods } from './mcp';
import { installBrokenPipeHandler } from './lib/cli-options';

const mode = process.env.MINGYU_MCP_MODE === 'router' ? 'router' : 'full';
const server = createServer(enabledMethods(process.env.ENABLED_METHODS), undefined, { mode });
installBrokenPipeHandler(process.stdout, () => {
  void server.close().catch(() => undefined);
  process.exitCode = 0;
});
installBrokenPipeHandler(process.stderr);
await server.connect(new StdioServerTransport());
