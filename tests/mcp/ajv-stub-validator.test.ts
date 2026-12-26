import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { AjvJsonSchemaValidator } from '../../scripts/stubs/mcp-ajv-validator';
import { createServer } from '../../src/mcp';
import { methodIds } from '../../src/schemas/index';

describe('MCP Ajv validator stub', () => {
  test('stub validator throws explicit disabled error when invoked', () => {
    const validator = new AjvJsonSchemaValidator().getValidator({ type: 'object' });
    assert.throws(() => validator({}), /MCP elicitation schema validation is not enabled in Mingyu/);
  });

  test('createServer injects stub validator and handles listTools/callTool without Ajv in both modes', async () => {
    for (const mode of ['full', 'router'] as const) {
      const server = createServer(['tarot'], undefined, { mode });
      const injected = (server as unknown as { _jsonSchemaValidator: unknown })._jsonSchemaValidator;
      assert.ok(injected instanceof AjvJsonSchemaValidator, `${mode} mode should inject stub validator`);
      assert.throws(
        () => injected.getValidator({ type: 'object' })({}),
        /MCP elicitation schema validation is not enabled in Mingyu/,
      );

      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      const client = new Client({ name: 'mcp-ajv-stub-test', version: '1' });
      await server.connect(serverTransport);
      await client.connect(clientTransport);
      try {
        const { tools } = await client.listTools();
        const names = tools.map((tool) => tool.name);
        if (mode === 'full') {
          assert.deepEqual(names, ['tarot', 'reprompt', 'prompt_catalog']);
          const result = await client.callTool({
            name: 'tarot',
            arguments: { question: '测试无 Ajv 抽牌' },
          });
          assert.equal(Boolean(result.isError), false, JSON.stringify(result.content));
          assert.equal((result.structuredContent as { method?: string }).method, 'tarot');
        } else {
          assert.deepEqual(names, ['list_methods', 'get_method_schema', 'calculate', 'reprompt']);
          const result = await client.callTool({
            name: 'calculate',
            arguments: { method: 'tarot', input: { question: '测试无 Ajv 路由抽牌' } },
          });
          assert.equal(Boolean(result.isError), false, JSON.stringify(result.content));
          assert.equal((result.structuredContent as { method?: string }).method, 'tarot');
        }
      } finally {
        await client.close();
        await server.close();
      }
    }
    assert.ok(methodIds.includes('tarot'));
  });
});
