import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { evaluateLinksForResidential } from '../../src/systems/residential/matrix';

const profiles = ['standard', 'user', 'agent', 'audit', 'ultra-compact'] as const;

test('玄空真城门仅看原局飞星到位，换运向星当令不得使假城门或未成者升格，合参同准', async () => {
  const question = '大门纳气催财';
  for (const [year, sitMountain, gate, expected, label, priority] of [
    [1928, '坤', '卯', '未成城门', '', false],
    [2007, '坤', '卯', '假城门候选', '原建8运假城门候选·向星当令可参', true],
    [2005, '子', '巽', '真城门候选', '原建8运真城门候选·原运已退', false],
    [2025, '亥', '乙', '真城门候选', '真城门候选', true],
  ] as const) {
    const input = {
      question, construction: { year }, orientation: { kind: 'mountain', sitMountain },
      flow: { kind: 'date', year: 2026, month: 11, day: 8 },
    };
    const chart = await calculate('xuankong', input);
    const built = chart.data.charts[0]!;
    const c = built.castleGate.candidates.find(q => q.mountain === gate)!;
    assert.equal(c.classification, expected);
    assert.equal(c.arrivalStar === built.period.yun, expected === '真城门候选');
    const pick = chart.prompt.text.split('\n').find(s => s.includes('宫位落点裁定：'))!;
    if (priority) assert.ok(pick.includes(label));
    else assert.doesNotMatch(pick, /·真城门/u);
    const combined = await calculate('residential', { ...input, person: { kind: 'gua', mingGua: '坎' } });
    const palace = built.palaces.find(p => p.earth === c.gong)!;
    const evaluated = evaluateLinksForResidential(combined.data)[0]!.evalDirs.find(d => d.direction === palace.direction)!;
    assert.equal(evaluated.gateLabel, label);
    assert.equal(evaluated.gatePriority, priority);
    const repromptToken = await packRepromptToken(combined);
    for (const promptProfile of profiles) {
      const changed = await reprompt({ question: '复看门与书房', repromptToken, prompt: { schools: ['shenshi', 'hecan'] } }, { promptProfile });
      assert.ok(changed.prompt.text.includes(expected));
      if (label) assert.ok(changed.prompt.text.includes(label));
      if (year === 1928) assert.doesNotMatch(changed.prompt.text, /正城门卯方向星恰值9运当令可参用/u);
    }
  }
});

test('紫微牌手动天干及关闭优先于起占日干，换派与改题不重新取干', async () => {
  const currentTime = '2024-02-29T11:59:59+08:00';
  for (const [settings, source, stem] of [
    [{ enableSihua: false }, null, null],
    [{ siHuaStem: '甲' }, 'manual', '甲'],
    [{}, 'divination-day', '癸'],
  ] as const) {
    const chart = await calculate('ziwei-cards', {
      currentTime, question: '工作进展', ziweiCards: {
        ...settings, spread: 'three', threeMode: 'time', manualCardIds: ['lianzhen', 'pojun', 'wuqu'],
      }
    });
    assert.equal(chart.data.siHuaStem, stem);
    assert.equal(chart.data.siHuaStemSource, source);
    const repromptToken = await packRepromptToken(chart);
    for (const promptProfile of profiles) {
      const next = await reprompt({ currentTime: '2028-02-29T00:00:00Z', question: '感情呢？', repromptToken, prompt: { schools: ['sihua-geju'] } }, { promptProfile });
      assert.doesNotMatch(next.prompt.text, /占时四化/u);
      if (source === 'manual') {
        assert.match(next.prompt.text, /廉贞.*化禄.*破军.*化权.*武曲.*化科/u);
        assert.doesNotMatch(next.prompt.text, /癸干四化/u);
      } else if (source) assert.match(next.prompt.text, /癸干四化/u);
      else {
        assert.match(next.prompt.text, /四化天干：关闭|已关闭四化/u);
        assert.doesNotMatch(next.prompt.text, /[甲乙丙丁戊己庚辛壬癸]干四化|破军化禄/u);
      }
    }
  }
});
