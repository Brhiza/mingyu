import assert from 'node:assert/strict';

import test, { type TestContext } from 'node:test';

import { createClientId } from '../../src/lib/client-id';

test("非安全 HTTP 环境缺少 crypto.randomUUID 时使用随机字节或降级", (t: TestContext) => {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  t.after(() => {
    if (before) Object.defineProperty(globalThis, 'crypto', before);
    else Reflect.deleteProperty(globalThis, 'crypto');
  });

  // 1. Plain HTTP origin: crypto.getRandomValues exists, crypto.randomUUID is undefined
  Object.defineProperty(globalThis, 'crypto', {
    configurable: true,
    value: {
      getRandomValues: (arr: Uint8Array) => {
        for (let i = 0; i < arr.length; i++) arr[i] = (i * 37 + 13) & 0xff;
        return arr;
      },
    },
  });
  const uuidLike = createClientId();
  assert.match(uuidLike, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.match(createClientId('case'), /^case_[0-9a-f-]+$/);

  // 2. Minimal environment without global crypto
  Object.defineProperty(globalThis, 'crypto', { configurable: true, value: undefined });
  const a = createClientId('turn');
  const b = createClientId('turn');
  assert.match(a, /^turn_[a-z0-9]+_[a-z0-9]+$/);
  assert.notEqual(a, b);
});
