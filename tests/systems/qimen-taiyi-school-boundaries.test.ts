import { futureDaysForQuestion } from '../../src/router-model/feature-query';
import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { generateQimen } from '../../src/systems/qimen/chart';
import { buildQimenTomorrowNote } from '../../src/systems/qimen/ying-qi';
import { generateTaiyi, readTaiyiBureauTable } from '../../src/systems/taiyi/chart';
import { evaluateQimenSchoolAlgorithms } from '../../src/systems/school-algorithms/qimen';
import { evaluateTaiyiSchoolAlgorithms } from '../../src/systems/school-algorithms/taiyi';

const question = '明天合作签约如何？';
const centerPalace = 'yang-gen8-yin-kun2' as const;
const qimen = { method: 'zhuanpan' as const, scope: 'hour' as const, centerPalace };
const currentTime = '2026-06-01T00:00:00Z';
const charge = { schools: ['gongwei', 'zhuke'] };

test('阳遁寄艮与飞盘实居中五，事项、九宫、明日引动与五档换派同口径', async () => {
  const input = { question, qimen, currentTime };
  const base = await calculate('qimen', input);
  const saved = JSON.stringify(base.data);
  for (const promptProfile of ['standard', 'user', 'audit', 'ultra-compact', 'agent'] as const) {
    const direct = await calculate('qimen', { ...input, prompt: charge }, { promptProfile });
    const replay = await reprompt({ method: 'qimen', result: base, question, currentTime, prompt: charge }, { promptProfile });
    assert.equal(direct.prompt.text, replay.prompt.text);
    assert.match(direct.prompt.text, /中五：寄干丁（天寄巽四·地艮八）/u);
    assert.match(direct.prompt.text, /艮八宫[^\n]*?地戊\(寄丁/u);
    assert.doesNotMatch(direct.prompt.text, /地坤二|地辛\(寄丁/u);
    assert.match(direct.prompt.text, /明日日干丁天落巽四宫\/地落艮八宫/u);
  }
  assert.equal(JSON.stringify(base.data), saved);
  const fly = await calculate('qimen', { question, currentTime: '2026-06-01T06:00:00Z',
    qimen: { method: 'feipan', feipanMode: 'all-fly' }, prompt: charge });
  assert.match(fly.prompt.text, /明日日干丁天落坎一宫\/地落中五宫/u);
  assert.doesNotMatch(fly.prompt.text, /地辛\(寄丁|中五：寄干/u);
});

test('奇门日时同宫异干、旬空同宫异支、值符单独有碍均须分开', async () => {
  async function at(dayHour: string) {
    return (await calculate('qimen', { question, currentTime: '2026-06-' + dayHour + ':00:00Z', qimen, prompt: charge })).prompt.text;
  }
  const together = await at('02T08');
  assert.match(together, /日干丁落坎一宫.*时干戊落坎一宫/u);
  assert.doesNotMatch(together, /日时同干|主客同干分界/u);
  assert.match(together, /日干丁分动静：地盘为主艮八宫土，天盘为客坎一宫水，主克客/u);
  // 寅卯旬空。丑虽和寅同居艮八，却不能填寅空。
  assert.match(await at('07T00'), /明日干支癸丑（丑临艮八宫/u);
  assert.match(await at('08T00'), /明日日干甲（甲寅遁癸）天落巽四宫\/地落坤二宫/u);
  const jia = await at('15T08');
  assert.match(jia, /时干甲（甲申遁庚）落坤二宫/u);
  assert.doesNotMatch(jia, /时干庚落|日时同干|主客同干分界/u);
  assert.match(jia, /午空候未合、未空已值月午合暂解/u);
  assert.match(jia, /日干\/时干\/值符\/值使宫逢旬空/u);
  const alone = await at('20T22');
  assert.match(alone, /值符宫逢旬空/u);
  assert.doesNotMatch(alone, /关键宫无门迫击刑入墓空亡/u);
});

test('六十个次日逐日核甲遁仪、旬空支和转飞三种天盘地盘定位', () => {
  // 2026-06-01 是丙午日，次日丁未。按六十日顺推，不读取生产代码的换日或遁仪函数。
  const origin = Date.parse(currentTime);
  const instruments = ['甲子遁戊', '甲戌遁己', '甲申遁庚', '甲午遁辛', '甲辰遁壬', '甲寅遁癸'];
  for (let n = 0; n < 60; n++) {
    const index = (43 + n) % 60;
    const day = '甲乙丙丁戊己庚辛壬癸'[index % 10] + '子丑寅卯辰巳午未申酉戌亥'[index % 12];
    const stem = index % 10 ? day[0] : instruments[index / 10][3];
    for (const mode of ['zhuanpan', 'all-fly', 'star-only'] as const) {
      const rotate = mode === 'zhuanpan';
      const data = generateQimen(new Date(origin + n * 86400000), rotate ? mode : 'feipan', 'hour',
        'chaibu', undefined, 480, undefined, { centerPalace, feipanMode: rotate ? undefined : mode });
      const note = buildQimenTomorrowNote(data, futureDaysForQuestion(question), new Set(), false);
      assert.ok(note.startsWith('盘面钟表' + new Date(origin + (n + 1) * 86400000).toISOString().slice(0, 10) + '：明日干支' + day), note);
      assert.equal(note.includes(day[1] + '填'), data.voidBranches!.includes(day[1]), note);
      const sky = data.jiuGongGe.find(p => [p.tianPan.stem, p.tianPan.companionStem].includes(stem));
      const earth = data.jiuGongGe.find(p => p.diPan.stem === stem)!;
      const seat = earth.gong === 5 && rotate ? (data.isYangDun ? '艮八宫' : '坤二宫') : earth.name;
      assert.ok(note.includes('天落' + sky!.name + '/地落' + seat), note);
      if (!index || index % 10 === 0) assert.ok(note.includes(instruments[index / 10]), note);
      const model = evaluateQimenSchoolAlgorithms(data, ['gongwei'])[0];
      const rows = model.findings.join('；');
      if (data.ganzhi.hour.startsWith('甲')) assert.ok(rows.includes(data.ganzhi.hour + '遁'), rows);
    }
  }
});

test('太乙主客按十六神原位读二目，日计另列纳音，定算复审保留三才及算性', async () => {
  for (const dun of ['阴遁', '阳遁'] as const) for (let ju = 1; ju <= 72; ju++) {
    const table = readTaiyiBureauTable(ju, dun);
    // 斗建十六位并非八卦。旧代码要求两目同时在四隅，144 局都不可达。
    assert.ok([table.wenChangPosition, table.shiJiPosition].some(p => !'乾坤巽艮'.includes(p)));
  }
  const prompt = { schools: ['zhuke'] };
  const year = await calculate('taiyi', { question, currentTime, taiyi: { scope: 'year', year: 2007 }, prompt });
  assert.match(year.prompt.text, /二目五行：文昌坤土、始击午火；非日计不取日纳音主客相关/u);
  assert.match(year.prompt.text, /主算25\(长算奇·无人算\).*定算36\(长算偶·次和·三才俱足\)/u);
  const date = '2026-06-15T04:00:00Z';
  const base = await calculate('taiyi', { question, currentTime, taiyi: { scope: 'day', date }, prompt: { schools: ['jisuan'] } });
  const before = JSON.stringify(base.data);
  const result = await reprompt({ method: 'taiyi', currentTime, question, result: base, prompt });
  assert.match(result.prompt.text, /二目五行：文昌艮土、始击酉金，未形成五行相制；日计庚申纳音石榴木/u);
  assert.equal(JSON.stringify(base.data), before);
  for (let n = 0; n < 72; n++) {
    const chart = generateTaiyi({ scope: 'year', year: 2000 + n });
    const text = evaluateTaiyiSchoolAlgorithms(chart, ['zhuke'])[0].findings.join('；');
    for (const [label, value] of [['主算', chart.lordCount], ['客算', chart.guestCount], ['定算', chart.setCount]] as const) {
      const missing = [value < 10 && '无天算', value % 10 < 5 && '无地算', value % 5 === 0 && '无人算'].filter(Boolean).join('/') || '三才俱足';
      const desc = text.split(label + value + '(').at(1)?.split(')')[0];
      assert.ok(desc?.endsWith(missing), label + value + ':' + desc);
    }
  }
});
