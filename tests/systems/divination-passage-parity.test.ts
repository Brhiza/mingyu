import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import texts from '../../src/data/zhouyi/texts.json';
import rows from '../../src/systems/huangji-hexagrams.json';
import { generateMeihuaChart } from '../../src/systems/meihua';

const base = { question: '问事业', currentTime: '2026-06-15T10:30:00Z' };
const tampered = { code: 'REPROMPT_SNAPSHOT_TAMPERED' };

test('八卦两两相重 × 六个动爻与项目经文同源，全本卦爻辞逐字核验', () => {
  const passages = new Map<number, string[]>();
  const trigrams = '乾兑离震巽坎艮坤';
  for (const [i, upper] of [...trigrams].entries()) for (const [j, lower] of [...trigrams].entries()) {
    const source = texts.find(h => h.upper === upper && h.lower === lower)!;
    const item = rows.find(h => h.id === source.id)!;
    assert.deepEqual([item.name, item.upper, item.lower, item.description], [source.name, upper, lower, source.guaCi]);
    assert.deepEqual(item.yaoCi, source.yaos.map(y => y.yaoCi));
    for (const { position, yaoCi } of source.yaos) {
      const data = generateMeihuaChart(new Date(base.currentTime), { method: 'random' },
        { upperTrigramIndex: i + 1, lowerTrigramIndex: j + 1, movingYaoIndex: position });
      assert.equal(data.mainHexagram.name, source.name);
      assert.equal(data.mainHexagram.movingYaoCi, yaoCi);
      if (position === 1) {
        const { mainHexagram: h } = data;
        passages.set(item.id, [h.description, ...h.yaoCi!]);
      }
    }
  }
  assert.equal(passages.size, 64);
  const projection = rows.map(({ id }) => [id, ...passages.get(id)!]);
  assert.equal(createHash('sha256').update(JSON.stringify(projection)).digest('hex'),
    '5643c4d2ac7a45b75b14a822b8fed5335e2fe43079740e4cb32fcc26302f61a5');
  assert.match(rows.find(h => h.id === 3)!.yaoCi[4], /小贞吉，大贞凶/);
  assert.match(rows.find(h => h.id === 12)!.description, /^否之匪人/);
});

test('梅花换派保留完整原文，单盘或任一分支缺文均拒绝重放', async () => {
  const method = 'meihua';
  const original = await calculate(method, { ...base, meihua: { method: 'number', number: 3 } });
  const saved = JSON.parse(JSON.stringify(original));
  assert.equal(saved.data.mainHexagram.movingYaoCi, '悔亡，丧马勿逐，自复；见恶人无咎');
  const prompt = { schools: ['yaoci'] };
  const replay = (result: typeof original) => reprompt({ ...base, method, result, prompt });
  assert.equal((await replay(saved)).prompt.text, (await replay(original)).prompt.text);
  saved.data.mainHexagram.movingYaoCi = '悔亡，丧马勿逐';
  await assert.rejects(() => replay(saved), tampered);
  const range = { start: '2026-06-15T15:30:00Z', end: '2026-06-15T16:30:00Z' };
  const multi = JSON.parse(JSON.stringify(await calculate(method, { ...base, range })));
  assert.equal(multi.data.branches.length, 2);
  await replay(multi);
  for (const branch of multi.data.branches) {
    const line = branch.data.mainHexagram.movingYaoCi;
    branch.data.mainHexagram.movingYaoCi = line.slice(0, -1);
    await assert.rejects(() => replay(multi), tampered);
    branch.data.mainHexagram.movingYaoCi = line;
  }
});

test('皇极卦气分清月经变旬纬、六十卦序取日与六日逐爻的不同来源，截断拒绝', async () => {
  const method = 'huangji-jingshi';
  const original = await calculate(method, { ...base, huangji: { mode: 'datetime', date: base.currentTime } });
  const saved = JSON.parse(JSON.stringify(original));
  const prompt = { schools: ['guaqi'] };
  const replay = (result: typeof original) => reprompt({ ...base, method, result, prompt });
  const text = (await replay(saved)).prompt.text;
  assert.equal(text, (await replay(original)).prompt.text);
  assert.match(text, /月经卦天雷无妄第6爻变为旬纬卦.*自无妄顺推54位得山雷颐/);
  assert.equal(saved.data.chart.forecast.hexagrams.annual.judgment, '同人于野，亨。利涉大川，利君子贞');
  saved.data.chart.forecast.hexagrams.annual.judgment = '同人于野，亨';
  await assert.rejects(() => replay(saved), tampered);
  const six = await calculate(method, { ...base, prompt, huangji: {
    mode: 'six-day', calendarModel: 'six-day-seven-part', dateTime: '2026-08-24T15:30:00+08:00',
  } });
  assert.match(six.prompt.text, /六日逐爻另据.*经卦.*第[1-6]爻变为.*再变第[1-6]爻/);
  assert.doesNotMatch(six.prompt.text, /日卦另从月经卦/);
});

test('周易复初九换字和搜索爻位，卦辞与变占取辞同时被改也须拒绝', async () => {
  const method = 'zhouyi';
  const result = await calculate(method, { ...base, query: { kind: 'hexagram', id: 24, movingLines: [1] } });
  const saved = JSON.parse(JSON.stringify(result));
  assert.equal(saved.data.result.change.primary.text, '不远复，无祇悔，元吉');
  saved.data.result.hexagram.yaos[0].yaoCi = '不复远，无袛悔，元吉';
  const replay = () => reprompt({ ...base, method, result: saved });
  await assert.rejects(replay, tampered);
  saved.data.result.change.primary.text = '不复远，无袛悔，元吉';
  await assert.rejects(replay, tampered);
  assert.equal((await reprompt({ ...base, method, result })).prompt.text, result.prompt.text);
  const search = await calculate(method, { ...base, query: { kind: 'search', text: '潜龙' } });
  assert.match(search.prompt.text, /初九爻辞/);
  assert.doesNotMatch(search.prompt.text, /初爻爻辞/);
});
