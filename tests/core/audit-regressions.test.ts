import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { z } from 'zod';
import { DomainError } from '../../src/core/domain-error-base';
import { parseLooseBirth } from '../../src/core/birth-shape-adapter';
import { birthNumber, parseLooseDateTimeString } from '../../src/core/clock-parser';
import { coerceMcpInput } from '../../src/core/mcp-input-coerce';
import { OUTPUT_LANGUAGE_PATTERN as coreLangPattern } from '../../src/core/output-language';
import { mergeRangeMetrics, validateRangeMetric } from '../../src/core/range-metrics';
import { checkRemoteJsonPrefix, RemoteInputStructureError } from '../../src/core/remote-json';
import { digestRebuildSnapshot, encodeRebuildToken } from '../../src/core/reprompt-token-codec';
import { isValidOffsetIsoDateTime } from '../../src/core/whole-second-iso';
import { calculate } from '../../src/calculate';
import { reprompt } from '../../src/reprompt';
import { methodIds } from '../../src/schemas/index';
import { OUTPUT_LANGUAGE_PATTERN as schemaLangPattern } from '../../src/schemas/shared';
import { promptForQimenRange } from '../../src/systems/qimen';
import worker from '../../src/worker';
import { generateOpenApiDocument } from '../../scripts/generate-openapi';

function countSchemaDialectKeys(value: unknown): number {
  if (Array.isArray(value)) return value.reduce((sum, item) => sum + countSchemaDialectKeys(item), 0);
  if (!value || typeof value !== 'object') return 0;
  let count = 0;
  for (const [key, entry] of Object.entries(value)) {
    if (key === '$schema') count++;
    count += countSchemaDialectKeys(entry);
  }
  return count;
}

describe('audit regressions: remote-json, OpenAPI, and llms.txt', () => {
  test('remote-json rejects 32KB-padded oversized JSON payloads in <10ms before JSON.parse', () => {
    const padding = ' '.repeat(33 * 1024);
    const wideObj = `${padding}{${Array.from({ length: 1_050 }, (_, i) => `"k${i}":1`).join(',')}}`;
    const deepObj = `${padding}${'{"a":'.repeat(34)}1${'}'.repeat(34)}`;
    const hugeArr = `${padding}[${Array.from({ length: 4_120 }, () => '1').join(',')}]`;

    for (const [label, payload] of [['wide', wideObj], ['deep', deepObj], ['array', hugeArr]] as const) {
      const start = performance.now();
      assert.throws(() => checkRemoteJsonPrefix(payload), RemoteInputStructureError, label);
      const elapsedMs = performance.now() - start;
      assert.ok(elapsedMs < 10, `${label} took ${elapsedMs.toFixed(2)}ms (>= 10ms)`);
    }
  });

  test('generateOpenApiDocument contains zero nested $schema keys', () => {
    const doc = generateOpenApiDocument();
    assert.equal(countSchemaDialectKeys(doc), 0);
  });

  test('public/llms.txt explicitly lists all 48/48 method IDs', () => {
    const llms = readFileSync(join(process.cwd(), 'public/llms.txt'), 'utf8');
    const missing = methodIds.filter((id) => !llms.includes(`\`${id}\``));
    assert.equal(methodIds.length, 48);
    assert.deepEqual(missing, []);
  });

  test('isValidOffsetIsoDateTime matches Zod 4 z.iso.datetime({ offset: true }) across edge cases', () => {
    const zodIso = z.iso.datetime({ offset: true });
    const cases: unknown[] = [
      '2024-02-29T00:00:00Z',
      '2000-02-29T23:59:59+00:00',
      '0000-02-29T12:00:00Z',
      '0004-02-29T01:02:03-00:00',
      '2026-06-15T12:34:56.789+08:00',
      '2026-06-15T12:34:56.1-05:30',
      '2026-06-15T12:34:56.123456789+23:59',
      '2026-06-15T12:34:56-23:59',
      '2026-04-30T23:59:59Z',
      '2026-12-31T00:00:00+00:00',
      '0001-02-29T12:00:00Z',
      '1900-02-29T12:00:00Z',
      '2023-02-29T12:00:00Z',
      '2100-02-29T12:00:00Z',
      '2026-04-31T12:00:00Z',
      '2026-06-31T12:00:00Z',
      '2026-13-01T12:00:00Z',
      '2026-00-10T12:00:00Z',
      '2026-01-00T12:00:00Z',
      '2026-01-32T12:00:00Z',
      '2026-06-15t12:34:56Z',
      '2026-06-15T12:34:56z',
      ' 2026-06-15T12:34:56Z',
      '2026-06-15T12:34:56Z ',
      '2026-06-15 12:34:56Z',
      '2026-06-15T12:34Z',
      '2026-06-15T12:34:60Z',
      '2026-06-15T24:00:00Z',
      '2026-06-15T12:34:56.Z',
      '2026-06-15T12:34:56',
      '2026-06-15T12:34:56+0800',
      '2026-06-15T12:34:56+24:00',
      '2026-06-15T12:34:56+08:60',
      '2026-06-15T12:34:56+08:00:00',
      '',
      null,
      undefined,
      1700000000000,
      {},
    ];
    for (const value of cases) {
      assert.equal(
        isValidOffsetIsoDateTime(value),
        zodIso.safeParse(value).success,
        `mismatch for ${JSON.stringify(value)}`,
      );
    }
  });

  test('promptForQimenRange rejects invalid branches with INPUT_VALIDATION_ERROR', async () => {
    const validBranch = {
      startTimestamp: 1_700_000_000_000,
      endTimestamp: 1_700_000_001_000,
      endExclusive: true,
      data: { timestamp: 1_700_000_000_000, jiuGongGe: [{}] },
    };
    const invalidCases: Array<{ label: string; branches: unknown; path: string; message?: string }> = [
      { label: 'empty array', branches: [], path: 'result.data.branches' },
      { label: 'non-array', branches: null, path: 'result.data.branches' },
      { label: 'non-object branch', branches: [null], path: 'result.data.branches.0' },
      { label: 'float startTimestamp', branches: [{ ...validBranch, startTimestamp: 1.5 }], path: 'result.data.branches.0.startTimestamp' },
      { label: 'out-of-range endTimestamp', branches: [{ ...validBranch, endTimestamp: 8.64e15 + 1 }], path: 'result.data.branches.0.endTimestamp' },
      { label: 'endExclusive false', branches: [{ ...validBranch, endExclusive: false }], path: 'result.data.branches.0.endExclusive' },
      {
        label: 'startTimestamp >= endTimestamp',
        branches: [{ ...validBranch, endTimestamp: validBranch.startTimestamp }],
        path: 'result.data.branches.0.endTimestamp',
        message: '分支结束时间必须晚于起始时间。',
      },
      { label: 'non-plain branch.data', branches: [{ ...validBranch, data: new Date() }], path: 'result.data.branches.0.data' },
      { label: 'invalid branch.data.timestamp', branches: [{ ...validBranch, data: { timestamp: '0', jiuGongGe: [] } }], path: 'result.data.branches.0.data.timestamp' },
      { label: 'non-array jiuGongGe', branches: [{ ...validBranch, data: { timestamp: 1_700_000_000_000, jiuGongGe: {} } }], path: 'result.data.branches.0.data.jiuGongGe' },
      { label: 'non-object jiuGongGe item', branches: [{ ...validBranch, data: { timestamp: 1_700_000_000_000, jiuGongGe: [1] } }], path: 'result.data.branches.0.data.jiuGongGe' },
    ];
    for (const item of invalidCases) {
      await assert.rejects(
        () => promptForQimenRange({ kind: 'range', input: {}, branches: item.branches }, { question: '测试' }, '2026-01-01T00:00:00Z'),
        (error: unknown) => {
          assert.ok(error instanceof DomainError, `${item.label}: expected DomainError`);
          assert.equal(error.code, 'INPUT_VALIDATION_ERROR', item.label);
          assert.equal(error.path, item.path, item.label);
          if (item.message) assert.equal(error.message, item.message, item.label);
          return true;
        },
        item.label,
      );
    }
  });

  test('POST /mcp honors wildcard CORS_ORIGIN with trailing slash and rejects spoofed origins', async () => {
    const env = {
      ASSETS: { fetch: async () => new Response('not found', { status: 404 }) },
      CORS_ORIGIN: 'https://*.example.com/',
    };
    const payload = {
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: {
        name: 'xiaoliuren',
        arguments: { question: '工作如何', currentTime: '2025-01-01T00:00:00Z' },
      },
    };
    const allowed = await worker.fetch(new Request('https://mcp.example.test/mcp', {
      method: 'POST',
      headers: {
        origin: 'https://app.example.com',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(payload),
    }), env);
    assert.equal(allowed.status, 200);
    assert.equal(allowed.headers.get('access-control-allow-origin'), 'https://app.example.com');

    const rejected = await worker.fetch(new Request('https://mcp.example.test/mcp', {
      method: 'POST',
      headers: {
        origin: 'https://evil-example.com',
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
      },
      body: JSON.stringify(payload),
    }), env);
    assert.equal(rejected.status, 403);
    assert.equal(rejected.headers.get('access-control-allow-origin'), null);
  });

  test('clock-parser normalizes -0 and accepts lowercase ISO t separator', () => {
    assert.ok(Object.is(birthNumber('-0'), 0));
    assert.ok(Object.is(birthNumber(-0), 0));
    assert.deepEqual(parseLooseDateTimeString('1990-05-15t10:30'), {
      year: 1990,
      month: 5,
      day: 15,
      hour: 10,
      minute: 30,
    });
  });

  test('coerceMcpInput skips non-plain objects and astro rejects case-variant lunar calendar', () => {
    const schema = z.object({ when: z.object({ year: z.number() }).strict() }).strict();
    const dateValue = new Date('2025-01-01T00:00:00Z');
    const coerced = coerceMcpInput({ when: dateValue }, schema);
    assert.equal((coerced.value as { when: unknown }).when, dateValue);

    for (const calendar of ['LUNAR', 'Lunar', ' 农历 ']) {
      assert.throws(
        () => parseLooseBirth({ year: 1990, month: 5, day: 15, hour: 10, minute: 30, calendar }, {}, {
          kind: 'astro',
          allowLocationName: true,
          clockMode: 'exact',
        }),
        DomainError,
      );
    }
  });

  test('reprompt-token-codec rejects malformed digest placeholder and snapshot JSON', async () => {
    const encoder = new TextEncoder();
    assert.throws(() => encodeRebuildToken(encoder.encode('{"a":"1"}'), 'x'.repeat(43)), DomainError);
    assert.throws(() => encodeRebuildToken(encoder.encode(`{"digest":"${'0'.repeat(43)}"}`), 'short'), DomainError);
    await assert.rejects(() => digestRebuildSnapshot('not-json', 'years'), DomainError);
    assert.strictEqual(coreLangPattern, schemaLangPattern);
  });

  test('range-metrics throws clear error on missing band anchor and returns strict boolean false', () => {
    const bandKey = 'flow.astrocartography.bodyLines.sun.ascBandLonRange.minLon';
    const sample = { first: 10, last: 11, min: 10, max: 11, circularPeriod: 360 };
    assert.throws(
      () => mergeRangeMetrics({ [bandKey]: sample }, { [bandKey]: sample }),
      /中点锚点指标/,
    );
    assert.strictEqual(validateRangeMetric(undefined as unknown as typeof sample), false);
    assert.strictEqual(validateRangeMetric(null as unknown as typeof sample), false);
  });

  test('ziwei and bazi-ziwei reprompt enforce input-prompt cross-field refinements', async () => {
    const baseBirth = {
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 10, minute: 30, second: 0 },
      timezone: 8,
    };
    const ziweiRes = await calculate('ziwei', {
      question: '看性格',
      birth: baseBirth,
      gender: 'male',
      currentTime: '2026-01-01T00:00:00Z',
    });
    await assert.rejects(
      () => reprompt({
        method: 'ziwei',
        result: ziweiRes,
        question: '看流年',
        prompt: { scope: 'yearly' },
      }),
      DomainError,
    );
    await assert.rejects(
      () => reprompt({
        method: 'ziwei',
        result: ziweiRes,
        question: '看性格',
        prompt: { candidateIndex: 0 },
      }),
      DomainError,
    );

    const bzRes = await calculate('bazi-ziwei', {
      question: '看性格',
      birth: baseBirth,
      gender: 'male',
      currentTime: '2026-01-01T00:00:00Z',
    });
    await assert.rejects(
      () => reprompt({
        method: 'bazi-ziwei',
        result: bzRes,
        question: '看性格',
        prompt: { candidateIndex: 0 },
      }),
      DomainError,
    );
  });
});
