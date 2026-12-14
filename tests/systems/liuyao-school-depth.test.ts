import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { generateLiuyaoChart } from '../../src/systems/liuyao/chart';
import { najiaForHexagram } from '../../src/systems/liuyao/hexagram';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

const method = 'liuyao';
const currentTime = '2026-06-15T04:00:00Z';
const question = '问事业';
const profiles = ['standard','user','agent','audit','ultra-compact'] as const;
const numbers = (n: number, mask: number) =>
  Array.from({ length: 6 }, (_, i) => ((n >> i) & 1) ? ((mask >> i) & 1) ? 9 : 7 : ((mask >> i) & 1) ? 6 : 8);

test('八宫逐次变爻独立推演，遍历 64 × 64 本变、世应、伏神、动位及本宫六亲', () => {
  // 初爻最低位。《增删卜易》浑天甲子章四阳卦顺隔一支，四阴卦逆隔一支。
  const names = '坤震坎兑艮离巽乾';
  const palaceElements = '土木水金土火木金';
  const insideStems = '乙庚戊丁丙己辛甲';
  const outsideStems = '癸庚戊丁丙己辛壬';
  const starts = '未子寅巳辰卯丑子';
  const order = '子丑寅卯辰巳午未申酉戌亥';
  const elements = '水土木木土火火土金金土水';
  const cycle = '木火土金水';
  const sequence = [0,1,3,7,15,31,23,16];
  const stages = ['首卦','一世','二世','三世','四世','五世','游魂','归魂'];
  const seen = new Set<string>();
  for (let root=0; root<8; root++) {
    const home = root * 9;
    const lines = (binary: number) => Array.from({ length: 6 }, (_, i) => {
      const t = i < 3 ? binary & 7 : binary >> 3;
      const stem = (i < 3 ? insideStems : outsideStems)[t];
      const ordinal = (order.indexOf(starts[t]) + 12 + ('乾震坎艮'.includes(names[t]) ? 2 : -2)*i) % 12;
      const relative = ['兄弟','子孙','妻财','官鬼','父母'][(cycle.indexOf(elements[ordinal]) - cycle.indexOf(palaceElements[root]) + 5) % 5];
      return { stem, branch: order[ordinal], element: elements[ordinal], relative };
    });
    for (const [stage, flips] of sequence.entries()) {
      const n = home ^ flips;
      const visible = lines(n);
      const hidden = lines(home).flatMap(({ relative, branch }, i) =>
        visible.some(v => v.relative === relative) ? [] : [[i+1, relative, branch, visible[i].branch]]);
      const world = [6,1,2,3,4,5,4,3][stage];
      for (let change=0; change<64; change++) {
        const c = generateLiuyaoChart(new Date(currentTime), { yaos: numbers(n, change), generation: { method:'manual' } });
        if (!change) {
          seen.add(c.originalName);
          assert.deepEqual([c.palace.name, c.palaceStage], [names[root], stages[stage]]);
          assert.deepEqual(najiaForHexagram(c.originalName), visible.map(v => v.stem+v.branch));
          assert.deepEqual(c.yaosDetail.map(v => [v.najiaDizhi,v.wuxing,v.sixRelative]), visible.map(v => [v.branch,v.element,v.relative]));
          assert.deepEqual(c.hiddenSpirits.map(h => [h.position,h.sixRelative,h.najiaDizhi,h.underYao.najiaDizhi]), hidden);
          assert.equal(c.yaosDetail.find(y => y.isWorld)?.position, world);
          assert.equal(c.yaosDetail.find(y => y.isResponse)?.position, (world+2)%6+1);
        }
        const changed = lines(n ^ change);
        assert.deepEqual(najiaForHexagram(c.changedName!), changed.map(v => v.stem+v.branch));
        assert.deepEqual(c.yaosDetail.map(y => y.changedYao && [y.changedYao.dizhi,y.changedYao.liuqin]),
          changed.map(({branch,relative},i) => (change >> i) & 1 ? [branch,relative] : null));
      }
    }
  }
  assert.equal(seen.size, 64);
});

test('《增删》姤财先看寅卯日月，未济官鬼伏亥不借世午，切派换题和令牌不串用', async () => {
  const gou = { method:'manual', yaos:[8,7,7,7,7,7] };
  const prompt = { schools:['zengshanbuyi','bushizhengzong','huozhulin'] };
  const spring = await calculate(method, { currentTime:'2026-03-20T04:00:00Z', question:'求财', liuyao:gou, prompt });
  assert.match(spring.prompt.text, /先取月建卯木为用.*第2爻伏妻财寅木/);
  assert.match(spring.prompt.text, /飞神生伏受限.*飞神日破/);
  assert.doesNotMatch(spring.prompt.text, /伏神妻财\(寅\)得飞神生扶/);
  const summer = await calculate(method, { currentTime, question:'求财', liuyao:gou, prompt });
  assert.match(summer.prompt.text, /日月无同类，取本宫首卦伏神（第2爻伏妻财寅木·月令休/);
  assert.doesNotMatch(summer.prompt.text, /用神逢旬空|借世爻核旺衰/);
  const sameDay = await calculate(method, { currentTime:'2026-06-21T04:00:00Z', question:'求财', liuyao:gou, prompt });
  assert.match(sameDay.prompt.text, /先取日辰寅木为用/);
  const liuyao = { method:'manual', yaos:[8,7,8,7,8,7] };
  const result = await calculate(method, { currentTime, question, liuyao, prompt });
  const repromptToken = await packRepromptToken(result);
  for (const promptProfile of profiles) {
    const text = (await reprompt({ method, result, question, currentTime, prompt }, { promptProfile })).prompt.text;
    assert.match(text, /第3爻伏官鬼亥水·月令囚·日辰申生伏/);
    assert.doesNotMatch(text, /借世爻核旺衰|世爻得月日生扶且无破空拖累/);
    assert.match(text, /戊寅、戊辰、戊午、己酉、己未、己巳/);
    assert.equal(text, (await reprompt({ repromptToken, question, currentTime, prompt }, { promptProfile })).prompt.text);
    const next = { currentTime, question:'求财', prompt:{ schools:['bushizhengzong'] } };
    const switched = (await reprompt({ repromptToken, ...next }, { promptProfile })).prompt.text;
    assert.equal(switched, (await calculate(method, { ...next, liuyao }, { promptProfile })).prompt.text);
    assert.doesNotMatch(switched, /日月无同类|本卦纳甲（初至上）/);
  }
});

test('退神比和不并计进生，回头合、克、空三项与两现卦身完整上板', async t => {
  const prompt = { schools:['zengshanbuyi','huozhulin'] };
  const cast = (yaos:number[]) => calculate(method, { currentTime, question, prompt, liuyao:{ method:'manual', yaos } });
  const retreat = await cast([7,7,9,7,7,7]);
  assert.match(retreat.prompt.text, /进生0爻、退克1爻/);
  assert.match(retreat.prompt.text, /第3爻父母辰动变（化退神、比和/);
  assert.match(retreat.prompt.text, /动位所化（本宫定六亲）：3爻父母丁丑/);
  loadBrowserStyles(t);
  const { LiuyaoChart } = await import('../../src/app/components/boards/traditional/LiuyaoChart');
  const lin = await cast([7,7,8,8,8,8]);
  assert.match(await renderBoard(LiuyaoChart, { data:lin.data }), /卦身 丑 兄弟·3、4爻/);
  const fu = await cast([9,6,6,6,6,6]);
  assert.match(await renderBoard(LiuyaoChart, { data:fu.data }), /回头克 · 回头合 · 化空/);
});

test('六爻晚子分界，时干随盘上日干，拒绝缺失依据的旧真太阳晚子整盘，新盘不许改旧时干', async () => {
  const late = '2026-02-15T15:30:00Z';
  const liuyao = { method:'manual', yaos:[8,7,7,7,7,7] };
  for (const time of [{}, {timeStandard:'true-solar', longitude:120}, {timeStandard:'true-solar', longitude:-30}]) {
    const instant = time.longitude === -30 ? '2026-02-16T01:30:00Z' : late;
    for (const ziHourMode of ['00:00','23:00'] as const) {
      const result = await calculate(method, { currentTime:instant, question, liuyao:{ ...liuyao, ...time, ziHourMode } });
      const { day,hour } = result.data.ganzhi;
      assert.deepEqual([day,hour], ziHourMode === '00:00' ? ['庚申','丙子'] : ['辛酉','戊子']);
      assert.ok(result.prompt.text.includes(ziHourMode === '00:00' ? '晚子时干取当日' : '晚子时干取次日'));
      if (ziHourMode !== '00:00' || !time.longitude) continue;
      const saved = JSON.parse(JSON.stringify(result));
      saved.data.ganzhi.hour = '戊子';
      const replay = () => reprompt({ method, result:saved, currentTime:instant, question });
      await assert.rejects(replay, { code:'REPROMPT_SNAPSHOT_TAMPERED' });
      delete saved.data.lateZiHourRule;
      await assert.rejects(replay, { code:'REPROMPT_SNAPSHOT_TAMPERED' });
      const repromptToken = await packRepromptToken(saved);
      await assert.rejects(reprompt({ repromptToken, currentTime:instant, question }), { code:'REPROMPT_SNAPSHOT_TAMPERED' });
      assert.equal((await reprompt({ repromptToken:await packRepromptToken(result), currentTime:instant, question })).prompt.text, result.prompt.text);
      saved.data.ganzhi.hour = '壬子';
      await assert.rejects(replay, { code:'REPROMPT_SNAPSHOT_TAMPERED' });
    }
  }
});

test('真太阳时跨日六爻范围早晚子各按自身日干，不接受换干', async () => {
  const currentTime = '2026-02-15T15:30:00Z';
  const result = await calculate(method, {
    currentTime, question,
    liuyao:{ ziHourMode:'00:00', timeStandard:'true-solar', longitude:120, method:'manual', yaos:[8,7,7,7,7,7] },
    range:{ start:'2026-02-15T15:25:00Z', end:'2026-02-15T16:30:00Z' },
  });
  const saved = JSON.parse(JSON.stringify(result));
  const [late, early] = saved.data.branches;
  assert.deepEqual([late.data.ganzhi.day, late.data.ganzhi.hour, early.data.ganzhi.day, early.data.ganzhi.hour],
    ['庚申','丙子','辛酉','戊子']);
  assert.equal(late.endTimestamp, early.startTimestamp);
  late.data.ganzhi.hour = '戊子';
  delete late.data.lateZiHourRule;
  const replay = () => reprompt({ method, result:saved, currentTime, question });
  await assert.rejects(replay, { code:'REPROMPT_SNAPSHOT_TAMPERED' });
  await assert.rejects(reprompt({ repromptToken:await packRepromptToken(saved), currentTime, question }), { code:'REPROMPT_SNAPSHOT_TAMPERED' });
  Object.assign(late.data, result.data.branches[0].data);
  assert.equal((await replay()).prompt.text, result.prompt.text);
  early.data.ganzhi.hour = '丙子';
  await assert.rejects(replay, { code:'REPROMPT_SNAPSHOT_TAMPERED' });
});
