import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

for (const mode of ['full', 'router'] as const) {
  test(`MCP stdio ${mode} exposes and runs only the enabled methods`, async () => {
    const transport = new StdioClientTransport({
      command: process.execPath,
      args: ['--import', 'tsx', 'src/mcp-stdio.ts'],
      env: { ...process.env, ENABLED_METHODS: 'zhouyi', MINGYU_MCP_MODE: mode } as Record<string, string>,
      stderr: 'pipe',
    });
    const client = new Client({ name: 'stdio-profile-test', version: '1' });
    try {
      await client.connect(transport);
      const { tools } = await client.listTools();
      const names = tools.map(({ name }) => name);
      assert.ok(names.includes('reprompt'));
      assert.equal(names.includes('tarot'), false);
      assert.equal(names.includes('zhouyi'), mode === 'full');
      assert.equal(names.includes('calculate'), mode === 'router');
      if (mode === 'router') assert.equal(names.length, 4);
      const input = { question: '查乾卦', query: { kind: 'hexagram', id: 1 } };
      const reading = await client.callTool(mode === 'full' ? { name: 'zhouyi', arguments: input }
        : { name: 'calculate', arguments: { method: 'zhouyi', input } });
      assert.equal(Boolean(reading.isError), false);
      assert.equal((reading.structuredContent as { method: string }).method, 'zhouyi');
      if (mode === 'router') {
        const disabled = await client.callTool({ name: 'calculate', arguments: { method: 'tarot', input: { question: '是否可调用' } } });
        assert.equal(disabled.isError, true);
      }
    } finally {
      await client.close();
    }
  });
}
