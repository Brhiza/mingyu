import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { collectAstrolabeRange, createAstrolabeRangeCollector } from '../../src/core/astrolabe-range-client';
import { collectQizhengRange } from '../../src/core/qizheng-range-client';
import { astrolabeRangeInput as astroRangeFromSubmodule } from '../../src/schemas/astro-natal';
import { qizhengRangeInput as qizhengRangeFromSubmodule } from '../../src/schemas/eastern-natal';
import { astrolabeRangeInput as astroRangeFromIndex, qizhengRangeInput as qizhengRangeFromIndex } from '../../src/schemas/index';

const astrolabeClientPath = fileURLToPath(new URL('../../src/core/astrolabe-range-client.ts', import.meta.url));
const qizhengClientPath = fileURLToPath(new URL('../../src/core/qizheng-range-client.ts', import.meta.url));

test('range clients import dedicated schema submodules instead of ../schemas/index barrel', async () => {
  const [astroSrc, qizhengSrc] = await Promise.all([
    readFile(astrolabeClientPath, 'utf8'),
    readFile(qizhengClientPath, 'utf8'),
  ]);

  assert.doesNotMatch(astroSrc, /from\s+['"]\.\.\/schemas\/index['"]/);
  assert.doesNotMatch(qizhengSrc, /from\s+['"]\.\.\/schemas\/index['"]/);
  assert.match(astroSrc, /import\s*\{\s*astrolabeRangeInput\s*\}\s*from\s*['"]\.\.\/schemas\/astro-natal['"]/);
  assert.match(qizhengSrc, /import\s*\{\s*qizhengRangeInput\s*\}\s*from\s*['"]\.\.\/schemas\/eastern-natal['"]/);

  assert.equal(astroRangeFromSubmodule, astroRangeFromIndex);
  assert.equal(qizhengRangeFromSubmodule, qizhengRangeFromIndex);
});

test('range client collectors preserve exports and schema validation contract', async () => {
  assert.equal(typeof createAstrolabeRangeCollector, 'function');
  assert.equal(typeof collectAstrolabeRange, 'function');
  assert.equal(typeof collectQizhengRange, 'function');

  const neverFetch = async () => {
    throw new Error('should not fetch before cursor check');
  };

  await assert.rejects(
    () => collectAstrolabeRange({
      question: '问题',
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 },
      range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:50+08:00', cursor: 1 },
    }, neverFetch),
    /游标 0 开始/,
  );

  await assert.rejects(
    () => collectQizhengRange({
      question: '问题',
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 },
      range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:50+08:00', cursor: 1 },
    }, neverFetch),
    /游标 0 开始/,
  );

  await assert.rejects(() => collectAstrolabeRange({}, neverFetch));
  await assert.rejects(() => collectQizhengRange({}, neverFetch));
});
