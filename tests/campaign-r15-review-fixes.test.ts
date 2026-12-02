import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { calculate, reprompt } from '../src/core';
import { createClientId } from '../src/lib/client-id';
import { calculateAstrolabeIndependentData } from '../src/systems/astrolabe';
import { calculateDavisonChart, calculateMarksCharts } from '../src/systems/astrology/advanced';

const boundaryBirth = {
  year: 1990,
  month: 5,
  day: 15,
  hour: 20,
  minute: 0,
  second: 0,
  timezone: 8,
  latitude: 31.2304,
  longitude: 121.4737,
} as const;

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.[cm]?[jt]sx?$/.test(entry.name)) out.push(full);
  }
  return out;
}

test('R15-1: 西洋双盘 Davison 与 Marks 旧版整宫制快照在 240°/60° 临界点保留历史星座与度数口径并可通过追问校验', async () => {
  for (const legacyHouses of [false, true]) {
    const input = {
      question: '整宫制时空与马克思盘追问',
      person1: boundaryBirth,
      person2: boundaryBirth,
      options: { houseSystem: 'whole_sign' as const, ...(legacyHouses ? { includeComposite: false } : {}) },
    };
    const current = await calculate('astrolabe-synastry', input);

    const unsnappedNatal = await calculateAstrolabeIndependentData(
      { birth: boundaryBirth, options: { houseSystem: 'whole_sign' } },
      undefined,
      undefined,
      false,
      true,
    );
    const legacyDavison = calculateDavisonChart(
      { julianDay: unsnappedNatal.basis.julianDay, latitude: boundaryBirth.latitude, longitude: boundaryBirth.longitude },
      { julianDay: unsnappedNatal.basis.julianDay, latitude: boundaryBirth.latitude, longitude: boundaryBirth.longitude },
      'whole_sign',
      'tropical',
      undefined,
      legacyHouses,
      true,
    );
    const legacyMarks = calculateMarksCharts(
      { label: '甲方', julianDay: unsnappedNatal.basis.julianDay, latitude: boundaryBirth.latitude, longitude: boundaryBirth.longitude },
      { label: '乙方', julianDay: unsnappedNatal.basis.julianDay, latitude: boundaryBirth.latitude, longitude: boundaryBirth.longitude },
      'whole_sign',
      'tropical',
      undefined,
      legacyHouses,
      true,
    );

    // At jd=2448027, cusp index 0 (239.99999999999997) and cusp index 6 (59.99999999999998) evaluate under HEAD normalization to 240/射手 and 60/双子
    assert.deepEqual(legacyDavison.houses[0], { house: 1, longitude: 240, sign: '射手', degreeInSign: 0 });
    assert.deepEqual(legacyDavison.houses[6], { house: 7, longitude: 60, sign: '双子', degreeInSign: 0 });
    assert.deepEqual(legacyMarks.person1ToPerson2.houses[6], { house: 7, longitude: 60, sign: '双子', degreeInSign: 0 });
    assert.equal(Object.hasOwn(legacyDavison, 'houseSystemRequested'), !legacyHouses);

    const archived = JSON.parse(JSON.stringify(current.data));
    archived.charts.person1.houses = JSON.parse(JSON.stringify(unsnappedNatal.houses));
    archived.charts.person2.houses = JSON.parse(JSON.stringify(unsnappedNatal.houses));
    archived.davison = JSON.parse(JSON.stringify(legacyDavison));
    archived.marks = JSON.parse(JSON.stringify(legacyMarks));

    const followedUp = await reprompt({
      method: 'astrolabe-synastry',
      result: { ...JSON.parse(JSON.stringify(current)), data: archived },
      question: '验证临界宫头整宫制追问',
    });
    assert.match(followedUp.prompt.text, /验证临界宫头整宫制追问/);

    const tampered = JSON.parse(JSON.stringify(archived));
    tampered.davison.houses[6].sign = '金牛';
    await assert.rejects(
      () => reprompt({
        method: 'astrolabe-synastry',
        result: { ...JSON.parse(JSON.stringify(current)), data: tampered },
        question: '篡改宫头星座',
      }),
      (error: unknown) => error instanceof Error && 'code' in error && error.code === 'REPROMPT_SNAPSHOT_TAMPERED',
    );
  }
});

test('R15-2: 非安全 HTTP 环境缺少 crypto.randomUUID 时可安全生成客户端 ID，源码不再直接调用 crypto.randomUUID', (t: TestContext) => {
  const srcRoot = new URL('../src', import.meta.url).pathname;
  const directCallers = collectSourceFiles(srcRoot).filter((file) => {
    if (file.endsWith('/lib/client-id.ts')) return false;
    return /\bcrypto\.randomUUID\s*\(/.test(readFileSync(file, 'utf8'));
  });
  assert.deepEqual(directCallers, []);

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
