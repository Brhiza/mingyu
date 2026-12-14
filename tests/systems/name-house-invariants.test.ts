import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { calculateXuanKongPlate } from '../../src/systems/xuankong/foundation';

const base = { currentTime: '2026-02-03T16:05:00Z', question: '请核对盘面' };

test('缺首读的姓名不可判作谐音正常，仍保留已知相邻与跨位冲突', async () => {
  for (const [fullName, evidence] of [
    ['王棼', /谐音待核/u], ['王汪鼢', /谐音见王汪（近音同韵/u], ['王瀵汪', /谐音见王…汪（跨位近音/u],
  ] as const) {
    const chart = await calculate('chinese-name', { ...base, fullName, surnameLength: 1 });
    const repromptToken = await packRepromptToken(chart);
    for (const promptProfile of ['standard','ultra-compact','user','agent','audit'] as const) {
      const next = await reprompt({ ...base, question: '请核对谐音忌讳', repromptToken }, { promptProfile });
      assert.match(next.prompt.text, evidence);
      assert.match(next.prompt.text, /读音不全，仅核已知首读/u);
      assert.doesNotMatch(next.prompt.text, /无同音或近音冲突|谐音未检出冲突/u);
    }
  }
  const known = await calculate('chinese-name', { ...base, fullName: '王安' });
  assert.match(known.prompt.text, /谐音未检出冲突/u);
});

test('按字筛选以实际分片为准，拼音调号、ü 与 v 相同，字形摘要与原文分开', async () => {
  const search = (pinyin: string, offset: number) => calculate('character-query', {
    ...base, query: { kind: 'search', pinyin, limit: 3, offset },
  });
  const page = await search('lǚ', 0);
  for (const spelling of ['lv3', 'lü', 'lu:3']) {
    assert.deepEqual((await search(spelling, 0)).data.result, page.data.result);
  }
  const { result } = page.data;
  assert.ok('items' in result);
  assert.deepEqual(result.items.map(c => c.char), ['吕','侣','律']);
  assert.equal(result.nextOffset, 3);
  const second = (await search('lv', result.nextOffset)).data.result;
  assert.ok('items' in second);
  assert.equal(new Set([...result.items, ...second.items].map(c => c.char)).size, 6);
  const token = await packRepromptToken(page);
  for (const promptProfile of ['standard','ultra-compact','user','agent','audit'] as const) {
    const next = await reprompt({ ...base, question: '核对部首和结构', repromptToken: token }, { promptProfile });
    assert.match(next.prompt.text, /吕（lǚ，康熙7画，[^，]+，部首口，结构上下）/u);
    assert.match(next.prompt.text, /未载入《康熙字典》原文。/u);
  }
  const text = (text: string) => calculate('character-query', { ...base, query: { kind:'text', text, includeReferences: false } });
  const known = await text('知遠远');
  assert.ok('characters' in known.data.result);
  assert.equal(known.data.result.totalKangxiStrokes, 42);
  assert.match(known.prompt.text, /本次查询未载入《康熙字典》原文/u);
  const missing = await text('知遠远龘');
  assert.ok('characters' in missing.data.result);
  assert.equal(missing.data.result.totalKangxiStrokes, null);
  assert.match(missing.prompt.text, /未收录龘，不合计全串笔画/u);
});

test('单复姓、单复名及大于八十一数原笔画五格，尾数取三才；起名定字与单独核名同源', async () => {
  const table: [string, number, number[]][] = [
    ['李文',1,[8,11,5,2,11]], ['李晓明',1,[8,23,24,9,31]],
    ['欧阳明',2,[32,25,9,16,40]], ['欧阳知远',2,[32,25,25,32,57]], ['鑫鑫鑫鑫',2,[48,48,48,48,96]],
  ];
  for (const [fullName,surnameLength,values] of table) {
    const { data: { analysis } } = await calculate('chinese-name', { ...base, fullName, surnameLength });
    const [tian,ren,di,wai,zong] = values;
    assert.deepEqual(analysis.rawGrids, {tian,ren,di,wai,zong});
    assert.equal(analysis.sancaiEvidence.combo, values.slice(0,3).map(n => '水木木火火土土金金水'[n % 10]).join(''));
  }
  for (const generationPosition of ['first','second']) {
    const input = { ...base, surname:'欧阳', generationPosition, generationCharacter:'明',
      preferredElements:['水'], forbiddenCharacters:'远', givenNameLength:2 };
    const { data } = await calculate('chinese-naming', { ...input, limit:9 });
    const shorter = (await calculate('chinese-naming', { ...input, limit:3 })).data;
    assert.deepEqual(shorter.candidates, data.candidates.slice(0,3));
    for (const c of data.candidates) {
      assert.equal(c.givenName[generationPosition === 'first' ? 0 : 1], '明');
      assert.doesNotMatch(c.givenName, /[远遠]/u);
      const { data: { analysis } } = await calculate('chinese-name', {
        ...base, fullName:c.fullName, surnameLength:2, preferredElements:input.preferredElements,
      });
      assert.deepEqual(analysis, c.analysis);
    }
  }
});

test('八宅三爻差值查 64 种关系，不以方向或字符串顺序代替爻序', async () => {
  const guas = '坤震坎兑艮离巽乾';
  const stars = ['伏位','祸害','绝命','天医','生气','六煞','五鬼','延年'];
  for (const mingGua of guas) {
    const { data } = await calculate('bazhai', { ...base, person: { kind:'gua', mingGua } });
    const palaces = data.mingPalaces[0].palaces;
    assert.equal(new Set(palaces.map(p => p.gua)).size, 8);
    for (const p of palaces) {
      const mask = guas.indexOf(mingGua) ^ guas.indexOf(p.gua);
      assert.equal(p.label, stars[mask]);
      assert.equal(p.luck, [0,3,4,7].includes(mask) ? '吉' : '凶');
    }
  }
});

const mountains = '子癸丑艮寅甲卯乙辰巽巳丙午丁未坤申庚酉辛戌乾亥壬';

test('玄空九运二十四山下替两法，坐向调转交换山向盘，顺逆布星不丢宫', () => {
  for (let yun = 1; yun <= 9; yun++) for (const mode of ['下卦','替卦'] as const) {
    for (const [i,m] of [...mountains].entries()) {
      const year = 1865 + 20 * (yun-1);
      const a = calculateXuanKongPlate(year, m, mode);
      const b = calculateXuanKongPlate(year, mountains[(i+12)%24], mode);
      assert.equal(a.facingMountain, b.sitMountain);
      assert.equal(a.period.yun, yun);
      assert.deepEqual(a.plates.shan, b.plates.xiang);
      assert.deepEqual(a.plates.xiang, b.plates.shan);
      for (const plate of Object.values(a.plates)) {
        assert.equal(new Set(plate).size, 9);
        const direction = plate === a.plates.yun || (plate[5] - plate[4] + 9) % 9 === 1 ? 1 : -1;
        const center = plate === a.plates.yun ? yun : plate[4];
        assert.deepEqual(plate, Array.from({length:9}, (_,p) => (center - 1 + direction*(p-4) + 9) % 9 + 1));
      }
    }
  }
});

test('住宅最大测量误差与建运交界同取笛卡尔积，16 组山向的八个非中宫星值均可追溯', async () => {
  const reading = { degree:22.5, reading:'sit', northReference:'true', uncertaintyDegrees:45 };
  const person = { kind:'gua', mingGua:'坎' };
  const orientation = { kind:'degree', ...reading };
  const construction = { year:2024 };
  const { data: merged } = await calculate('residential', { ...base, person, orientation, construction });
  const { data: single } = await calculate('xuankong', { ...base, orientation, construction });
  const { data: house } = await calculate('bazhai', { ...base, person, house: {kind:'measurement', ...reading} });
  assert.deepEqual(merged.houses, house.houses);
  assert.deepEqual(merged.houses.map(h => h.sitMountain).sort(), [...'亥壬子癸丑艮寅甲'].sort());
  assert.equal(merged.links.length, 16);
  assert.equal(new Set(merged.links.map(l => l.sitMountain + l.yun)).size, 16);
  for (const link of merged.links) {
    assert.ok(link.xuanChartIndex != null);
    const c = single.charts[link.xuanChartIndex];
    assert.equal(c.sitMountain, link.sitMountain);
    assert.equal(c.period.yun, link.yun);
    assert.equal(link.directions.length, 8);
    for (const p of link.directions) {
      const palace = c.palaces.find(k => k.name === p.gua)!;
      assert.deepEqual([p.yunStar,p.shanStar,p.xiangStar], [palace.period,palace.mountain,palace.water]);
      assert.equal(p.ming, house.mingPalaces[0].palaces.find(k => k.gua === p.gua)?.label);
    }
  }
});
