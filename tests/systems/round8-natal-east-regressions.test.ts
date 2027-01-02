import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { calculate } from '../../src/core';
import { buildDynamicScopeFlying } from '../../src/systems/ziwei-flying';
import { formatBaziShensha } from '../../src/systems/bazi/shensha';

const MINOR = { year: 2015, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
const MINOR_ZI = { year: 2015, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 23, minute: 30, second: 0 }, timezone: 8 };
const ADULT = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
const REF = '2026-06-15T04:00:00Z';

describe('Round 8 natal-east regressions', () => {
  test('P0-1: buildDynamicScopeFlying 禄→转忌 uses intermediate lu target palace', async () => {
    const res = await calculate('ziwei', {
      birth: ADULT,
      gender: 'male',
      referenceTime: REF,
      includeTimeline: true,
      prompt: { scope: 'full', schools: ['feixing'] },
      question: '事业',
    });
    const dec = (res.data as any).reference.layers.decadal;
    const palaces = (res.data as any).natal.palaces;
    const dyn = buildDynamicScopeFlying(palaces, dec.heavenlyStem, dec.palaceNames, '大限', (res.data as any).basis.rules.mutagenSchool);
    const byIdx = new Map(dyn.scopePalaces.map((p) => [p.index, p]));
    const luJiChains = dyn.crossLayerChains.filter((c) => c.includes('转忌'));
    assert.ok(luJiChains.length > 0, 'expected at least one 禄→转忌 chain');

    let checked = 0;
    for (const p of dyn.scopePalaces) {
      if (!['命宫', '财帛', '官禄', '迁移', '夫妻', '福德'].includes(p.scopePalace)) continue;
      const lu = p.transformations.find((t) => t.mutagen === '禄');
      if (!lu || lu.targetIndex === p.index) continue;
      const mid = byIdx.get(lu.targetIndex)!;
      const nextJi = mid.transformations.find((t) => t.mutagen === '忌');
      if (!nextJi) continue;
      const expected = `大限${p.scopePalace}(${p.dynamicStem})禄${lu.star}→${mid.scopePalace}转忌${nextJi.star}→${nextJi.targetScopePalace}`;
      assert.ok(dyn.crossLayerChains.includes(expected), `missing expected chain: ${expected}`);
      checked += 1;
    }
    assert.ok(checked > 0);
  });

  test('P0-2a: bazi full mode masks romantic shensha and rule text for minors only', async () => {
    const minorRes = await calculate('bazi', {
      birth: MINOR_ZI,
      gender: 'male',
      referenceTime: REF,
      question: '孩子学业',
      prompt: { detailMode: 'full' },
    });
    const adultRes = await calculate('bazi', {
      birth: ADULT,
      gender: 'male',
      referenceTime: REF,
      question: '总览',
      prompt: { detailMode: 'full' },
    });
    assert.doesNotMatch(minorRes.prompt.text, /桃花|红艳煞|红鸾|天喜/);
    assert.match(adultRes.prompt.text, /红鸾天喜/);

    const rawShensha = (minorRes.data as any).chart.shensha;
    assert.doesNotMatch(formatBaziShensha(rawShensha, { excludeRomantic: true }), /桃花|红艳煞|红鸾|天喜/);
    assert.match(formatBaziShensha(rawShensha), /红鸾天喜/);
  });

  test('P0-2b: bazi unknown-time full mode masks romantic shensha for minors', async () => {
    const res = await calculate('bazi', {
      birth: { ...MINOR_ZI, clock: { kind: 'unknown' } },
      gender: 'male',
      currentTime: REF,
      question: '孩子性格学业',
      prompt: { detailMode: 'full' },
    });
    assert.doesNotMatch(res.prompt.text, /桃花|红艳煞|红鸾|天喜/);
  });

  test('P0-2c: bazi-synastry full inlaws with minor downgrades to children and masks romantic shensha', async () => {
    const res = await calculate('bazi-synastry', {
      person1: { name: '母', gender: 'female', ...ADULT },
      person2: { name: '子', gender: 'male', ...MINOR_ZI },
      relationship: 'inlaws',
      referenceTime: REF,
      question: '相处',
      prompt: { detailMode: 'full' },
    });
    assert.doesNotMatch(res.prompt.text, /【姻亲重点】|姻亲长辈|夫妻宫|桃花|红艳煞|红鸾|天喜/);
    assert.match(res.prompt.text, /长幼互动/);
  });

  test('P0-2d: bazi-ziwei professional mode masks romantic stars and shensha for minors', async () => {
    const res = await calculate('bazi-ziwei', {
      birth: MINOR_ZI,
      gender: 'male',
      referenceTime: REF,
      question: '孩子学业',
      prompt: { detailLevel: 'professional' },
    });
    assert.doesNotMatch(res.prompt.text, /桃花|红艳煞|红鸾|天喜|咸池/);
  });

  test('P0-2e/P1-2: ziwei detailed timeline, feixing, and unknown-time mask romantic stars and 夫妻 palace label for minors', async () => {
    for (const schools of [['feixing'], ['sanhe', 'feixing', 'zhongzhou']] as const) {
      const res = await calculate('ziwei', {
        birth: MINOR,
        gender: 'female',
        referenceTime: REF,
        includeTimeline: true,
        question: '孩子学业与今年运势？',
        prompt: { scope: 'full', schools: [...schools] },
      });
      const body = res.prompt.text.split('\n\n【问题】\n')[0]!;
      assert.doesNotMatch(body, /红鸾|天喜|咸池|夫妻宫?|大夫|流夫/);
    }

    const unkRes = await calculate('ziwei', {
      birth: { ...MINOR, clock: { kind: 'unknown' } },
      gender: 'female',
      referenceTime: REF,
      question: '孩子性格？',
      prompt: { scope: 'full', schools: ['feixing'] },
    });
    const unkBody = unkRes.prompt.text.split('\n\n【问题】\n')[0]!;
    assert.doesNotMatch(unkBody, /红鸾|天喜|咸池|夫妻宫?|大夫|流夫/);
  });

  test('P1-1: bazi-reverse skips marriage focus and 夫妻宫 label for minor event year', async () => {
    const res = await calculate('bazi-reverse', {
      pillars: { year: '乙未', month: '辛巳', day: '壬辰', hour: '丁未' },
      startYear: 2015,
      endYear: 2015,
      question: '2024年结婚',
    });
    assert.match(res.prompt.text, /未满16岁，略去婚恋引动核对/);
    assert.doesNotMatch(res.prompt.text, /婚恋\/成家|夫妻宫/);
  });

  test('cycle-interactions prunes ·缺X待刑 when triple punish completes in month', async () => {
    // 1986丙寅年 癸巳月 庚申日? Pick a birth with 寅 and 巳, query 申 month (2026-08)
    const res = await calculate('bazi', {
      birth: { year: 1986, month: 5, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-08-15T04:00:00Z',
      question: '2026年8月运势',
    });
    const tripleLines = res.prompt.text.split('\n').filter((l) => l.includes('寅巳申三刑'));
    for (const line of tripleLines) {
      assert.doesNotMatch(line, /刑[年月日时]·缺.+待刑/);
    }
  });
});
