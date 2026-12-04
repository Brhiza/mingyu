import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate } from '../../src/core';

import { calculateShadbala } from '../../src/systems/vedic/shadbala';
import { loadStaticDataset } from '../../src/systems/static-data-loader';
import type { StaticDatasetLoader, StaticDatasetName } from '../../src/data/loaders/static-data';

test('印占三分力无日出日落弧回退从地方视太阳时 06:00 起算（正午归太阳）', () => {
  // BPHS 27.12: Mercury/Sun/Saturn by day, Moon/Venus/Mars by night.
  const cases = [
    [6.5, 'mercury'],
    [12.0, 'sun'],
    [15.0, 'saturn'],
    [20.0, 'moon'],
    [0.5, 'venus'],
    [4.0, 'mars'],
  ] as const;
  for (const [apparentSolarHour, expectedLord] of cases) {
    const out = calculateShadbala({
      julianDay: 2460482.5,
      longitude: 0,
      apparentSolarHour,
      ascendant: 0,
      midheaven: 270,
      solarArc: null,
      planets: {
        sun: { lon: 90, speed: 0.95, dec: 23.4 },
        moon: { lon: 180, speed: 13.2, dec: 5 },
        mars: { lon: 30, speed: 0.65, dec: 12 },
        mercury: { lon: 100, speed: 1.4, dec: 20 },
        jupiter: { lon: 45, speed: 0.2, dec: 16 },
        venus: { lon: 110, speed: 1.2, dec: 21 },
        saturn: { lon: 330, speed: 0.08, dec: -10 },
      },
      navamshaSigns: { sun: 0, moon: 3, mars: 2, mercury: 1, jupiter: 4, venus: 5, saturn: 9 },
      nodes: { rahu: 10, ketu: 190 },
      moonLatitude: 2,
      eclipseAtBirth: null,
    });
    assert.equal(out.tribhaga.basis, 'fixed-apparent-solar-06-18-fallback');
    assert.equal(out.tribhaga.lord, expectedLord, `apparentSolarHour=${apparentSolarHour}`);
    if (apparentSolarHour === 12.0) {
      const sun = out.ranking.find((entry) => entry.key === 'sun')!;
      const venus = out.ranking.find((entry) => entry.key === 'venus')!;
      assert.equal(sun.details.kala.tribhaga, 60);
      assert.equal(venus.details.kala.tribhaga, 0);
    }
  }
});

test('梅花与六爻同进程连续切换 staticDataset 底本时按当前上下文引用周易经文与十翼', async () => {
  const realTexts = await loadStaticDataset<Array<Record<string, unknown>>>('zhouyi-texts');
  const realWings = await loadStaticDataset<Array<Record<string, unknown>>>('zhouyi-wings');
  const realYilin = await loadStaticDataset<Record<string, unknown>>('yilin');

  const makeLoader = (tag: string): StaticDatasetLoader => async (name: StaticDatasetName) => {
    if (name === 'zhouyi-texts') {
      return realTexts.map((h) => ({ ...h, guaCi: `[${tag}卦辞] ${String(h.guaCi)}` }));
    }
    if (name === 'zhouyi-wings') {
      return realWings.map((w) =>
        w.id === 'wenyan-qian' ? { ...w, text: `[${tag}十翼] ${String(w.text)}` } : w,
      );
    }
    return realYilin;
  };

  const ctxA = { staticDataset: makeLoader('版本甲') };
  const ctxB = { staticDataset: makeLoader('版本乙') };

  // 梅花：西北天象取乾为天（含乾卦文言与乾卦卦辞）
  const meihuaInput = {
    question: '请问所测之事如何？',
    divinationTime: '2026-06-15T04:00:00Z',
    meihua: { method: 'direction' as const, direction: 'northwest' as const, objectType: 'heaven' as const },
    prompt: { includeClassics: true },
  };
  const mA = await calculate('meihua', meihuaInput, ctxA);
  const mB = await calculate('meihua', meihuaInput, ctxB);
  assert.ok(mA.prompt.text.includes('[版本甲卦辞]'));
  assert.ok(mA.prompt.text.includes('[版本甲十翼]'));
  assert.ok(mB.prompt.text.includes('[版本乙卦辞]'));
  assert.ok(mB.prompt.text.includes('[版本乙十翼]'));
  assert.equal(mB.prompt.text.includes('[版本甲'), false);

  // 六爻：全阳（初九动，乾为天变天风姤，含乾卦文言与乾卦卦辞）
  const liuyaoInput = {
    question: '近期求谋如何？',
    divinationTime: '2026-06-15T04:00:00Z',
    liuyao: { method: 'manual' as const, yaos: [9, 7, 7, 7, 7, 7] as [number, number, number, number, number, number] },
    prompt: { includeClassics: true },
  };
  const lA = await calculate('liuyao', liuyaoInput, ctxA);
  const lB = await calculate('liuyao', liuyaoInput, ctxB);
  assert.ok(lA.prompt.text.includes('[版本甲卦辞]'));
  assert.ok(lA.prompt.text.includes('[版本甲十翼]'));
  assert.ok(lB.prompt.text.includes('[版本乙卦辞]'));
  assert.ok(lB.prompt.text.includes('[版本乙十翼]'));
  assert.equal(lB.prompt.text.includes('[版本甲'), false);
});
