import assert from 'node:assert/strict';
import worker from '../../src/worker';

const token = 'range-test-token';
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  assert.equal(new URL(request.url).origin, 'https://worker.test');
  assert.equal(new URL(request.url).pathname, '/api/calculate');
  assert.equal(request.headers.get('authorization'), `Bearer ${token}`);
  process.stderr.write('Worker pagination request\n');
  return worker.fetch(request, {
    ASSETS: { fetch: async () => new Response('') },
    ENABLED_METHODS: process.env.MINGYU_TEST_RANGE_METHOD,
    ACCESS_TOKEN: token,
  });
};
