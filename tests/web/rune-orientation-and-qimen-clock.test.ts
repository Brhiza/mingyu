import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

import { generateQimen } from '../../src/systems/qimen/chart';
import { ELDER_FUTHARK_RUNES } from '../../src/systems/runes';

test('卢恩手工选牌对调位置时同时保留双方正逆位，不可逆卢恩保持正向', async (t) => {
  const hook = registerHooks({
    load(url, context, nextLoad) {
      return url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context);
    },
  });
  t.after(() => hook.deregister());

  const { applyManualRuneSelection } = await import('../../src/app/components/divination/CardDrawStudio');
  const fehu = ELDER_FUTHARK_RUNES.find((r) => r.id === 'fehu')!;
  const ansuz = ELDER_FUTHARK_RUNES.find((r) => r.id === 'ansuz')!;
  const uruz = ELDER_FUTHARK_RUNES.find((r) => r.id === 'uruz')!;
  const gebo = ELDER_FUTHARK_RUNES.find((r) => r.id === 'gebo')!;

  const initial = [
    { id: ansuz.number, name: ansuz.nameOldNorse, runeId: ansuz.id, symbol: ansuz.symbol, reversible: ansuz.reversible, reversed: false },
    { id: fehu.number, name: fehu.nameOldNorse, runeId: fehu.id, symbol: fehu.symbol, reversible: fehu.reversible, reversed: true },
    { id: uruz.number, name: uruz.nameOldNorse, runeId: uruz.id, symbol: uruz.symbol, reversible: uruz.reversible, reversed: false },
  ];

  // 把 1 号槽位从 Ansuz（正位）换成已在 2 号槽位的 Fehu（逆位）：两者对调且均保留原有正逆位
  const swapped = applyManualRuneSelection(initial, 0, {
    id: fehu.number,
    name: fehu.nameOldNorse,
    runeId: fehu.id,
    symbol: fehu.symbol,
    reversible: fehu.reversible,
  });
  assert.equal(swapped[0]!.runeId, 'fehu');
  assert.equal(swapped[0]!.reversed, true);
  assert.equal(swapped[1]!.runeId, 'ansuz');
  assert.equal(swapped[1]!.reversed, false);

  // 把 3 号槽位换成无逆位卢恩 Gebo，再与其他逆位槽对调，各自遵守可逆约束
  const withGebo = applyManualRuneSelection(swapped, 2, {
    id: gebo.number,
    name: gebo.nameOldNorse,
    runeId: gebo.id,
    symbol: gebo.symbol,
    reversible: gebo.reversible,
  });
  assert.equal(withGebo[2]!.runeId, 'gebo');
  assert.equal(withGebo[2]!.reversed, false);

  const swappedWithGebo = applyManualRuneSelection(withGebo, 2, {
    id: fehu.number,
    name: fehu.nameOldNorse,
    runeId: fehu.id,
    symbol: fehu.symbol,
    reversible: fehu.reversible,
  });
  assert.equal(swappedWithGebo[2]!.runeId, 'fehu');
  assert.equal(swappedWithGebo[2]!.reversed, true);
  assert.equal(swappedWithGebo[0]!.runeId, 'gebo');
  assert.equal(swappedWithGebo[0]!.reversed, false);
});

test('奇门置闰与拆补在历法改革前非东八区时区按混合历史历日期计算节气定局', () => {
  const zhirun = generateQimen(
    new Date('1500-05-05T03:00:00Z'),
    'zhuanpan',
    'hour',
    'zhirun',
    undefined,
    540,
    undefined,
    { evidence: false, seasonality: false },
  );
  assert.equal(zhirun.juShu, 7);

  const chaibu = generateQimen(
    new Date('1500-05-05T03:00:00Z'),
    'zhuanpan',
    'hour',
    'chaibu',
    undefined,
    540,
    undefined,
    { evidence: false, seasonality: false },
  );
  assert.equal(chaibu.juShu, 7);

  const modernUtcPlus9 = generateQimen(
    new Date('2024-06-21T16:00:00Z'),
    'zhuanpan',
    'hour',
    'zhirun',
    undefined,
    540,
    undefined,
    { evidence: false, seasonality: false },
  );
  assert.equal(modernUtcPlus9.isYangDun, false);
  assert.equal(modernUtcPlus9.juShu, 3);
});
