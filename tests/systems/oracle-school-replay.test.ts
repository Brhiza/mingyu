import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { randomDivinationMethods } from '../../src/core/random-methods';
import { schoolGroups } from '../../src/prompt/schools';
import { methodExamples } from '../../scripts/method-examples.mjs';

const methods = [
  'random-divination', 'zhouyi', 'xiaoliuren', 'ssgw', 'sanshan-shengbei', 'zhuge',
  'wuyun-liuqi', 'huangji-jingshi', 'jinkoujue', 'liuren', 'meihua', 'liuyao',
  'taiyi', 'qimen', 'qimen-lifetime', 'minglu', 'number-energy', 'tarot', 'lenormand',
  'runes', 'ziwei-cards', 'yapai', 'maya',
  'character-query', 'chinese-name', 'chinese-naming', 'bazhai', 'xuankong', 'residential',
] as const;
const currentTime = '2026-02-03T16:05:00Z';
const question = '本次盘面要留意什么？';
const next = '今天和2月8日的进展与限制？';

// 按固定输入独立留存的卦名、主星、起局及计数。不能仅断言不同入口给出同一段文字。
const anchors: Record<typeof methods[number], RegExp[]> = {
  'random-divination':[/太乙/,/阳遁(?:第)?\s*55\s*局/],
  'zhouyi':[/乾为天/,/潜龙勿用/],
  'xiaoliuren':[/空亡/,/赤口/],
  'ssgw':[/第一签|第1签/,/明月千山/],
  'sanshan-shengbei':[/第72局/,/第81局/],
  'zhuge':[/第50签/,/定乾坤/],
  'wuyun-liuqi':[/金不及/,/厥阴风木/,/少阳相火/],
  'huangji-jingshi':[/泽火革/,/火风鼎/],
  'jinkoujue':[/人元庚/,/地分午/,/朱雀/],
  'liuren':[/伏吟/,/酉→未→丑/],
  'meihua':[/山天大畜/,/火天大有/,/雷泽归妹/],
  'liuyao':[/泽水困/,/水泽节/],
  'taiyi':[/阳遁(?:第)?\s*54\s*局/,/主算38/,/客算24/],
  'qimen':[/阳遁3局/,/天冲/,/伤门/],
  'qimen-lifetime':[/阳遁4局/,/天禽/,/死门/],
  'minglu':[/庚日主/,/七杀格/],
  'number-energy':[/21.*绝命/,/34.*延年/,/主数17/],
  'tarot':[/愚者/,/正位/],
  'lenormand':[/骑士/,/#1/],
  'runes':[/Fehu/,/Ansuz/,/Sowilo/],
  'ziwei-cards':[/紫微/,/天府/,/天马/,/己干四化/],
  'yapai':[/总27点/,/红6.{0,3}黑21/],
  'maya':[/Kin 17\b/,/自我存在红地球/],
  'character-query':[/知/,/远/,/8画/],
  'chinese-name':[/欧阳知远/,/木土土/],
  'chinese-naming':[/张清景/,/张景清/,/张书瑞/],
  'bazhai':[/癸山/,/丑山/,/坎/],
  'xuankong':[/8运子山午向/,/流年/,/流月/],
  'residential':[/子山午向/,/山9/,/向7/],
};

test('随机入口仅选中一项时，各派追问与原子盘相同，不重抽也不转派', async () => {
  for (const method of randomDivinationMethods) {
    const result = await calculate('random-divination', { methods: [method], currentTime, question });
    const repromptToken = await packRepromptToken(result);
    assert.equal(result.data.selectedMethod, method);
    for (const option of schoolGroups(method)[0].options) {
      const args = { currentTime, question: next, prompt: { schools: [option.id] } };
      const direct = await reprompt({ ...args, method, result: result.data.result });
      const full = await reprompt({ ...args, method: 'random-divination', result });
      const compact = await reprompt({ ...args, method: 'random-divination', repromptToken });
      const key = method + '/' + option.id;
      assert.ok(direct.prompt.text.includes('解读次序：「' + option.label + '」'), key);
      assert.ok(direct.prompt.text === full.prompt.text, key + ' 随机入口与子盘不一致');
      assert.ok(direct.prompt.text === compact.prompt.text, key + ' 压缩复盘与子盘不一致');
    }
  }
});

for (const method of methods) test('单派初排与五档换派追问的完整盘、压缩盘一致 · ' + method, async () => {
  const group = schoolGroups(method)[0];
  if (method === 'random-divination' || method === 'character-query') assert.equal(group, undefined);
  else assert.ok(group.options.length >= 2, '须能在同一盘上切换解读法');
  const sample = { ...methodExamples[method], ...(method === 'random-divination' ? { methods: ['taiyi'] } : {}) };
  const cast = async (id?: string) => {
    const settings = id ? { prompt: { ...sample.prompt, schools: [id] } } : {};
    const chart = await calculate(method, { ...sample, currentTime, question, ...settings });
    const full = { result: JSON.parse(JSON.stringify(chart)) };
    const compact = { repromptToken: await packRepromptToken(chart) };
    return { full, compact, settings, prompt: chart.prompt.text };
  };
  const initial = await cast(group?.options[0].id);
  for (const option of group?.options ?? [undefined]) {
    const chart = option && option !== group.options[0] ? await cast(option.id) : initial;
    for (const promptProfile of ['standard', 'agent', 'user', 'ultra-compact', 'audit'] as const) {
      const key = [method, option?.id, promptProfile].join('/');
      const render = async (source: object, text = question, settings: object = {}) => {
        let guard = '';
        const result = await reprompt({ method, ...source, question: text, currentTime, ...settings }, {
          promptProfile, onAgentGuardrails: value => { guard = value; },
        });
        return result.prompt.text + (guard && '\n' + guard);
      };
      const original = await render(chart.full);
      if (promptProfile === 'standard') assert.ok(original === chart.prompt, key + ' 初排漂移');
      assert.ok(original === await render(chart.compact), key + ' 同题压缩盘不一致');
      assert.ok(original === await render(initial.full, question, chart.settings), key + ' 同题改选与初排不一致');
      const changed = await render(initial.full, next, chart.settings);
      assert.ok(changed === await render(initial.compact, next, chart.settings), key + ' 换题改选不一致');
      assert.ok(changed.includes(next), key + ' 追问题面缺失');
      for (const text of [original, changed]) for (const pattern of anchors[method]) {
        assert.ok(pattern.test(text), key + ' 必要盘面事实缺失 ' + pattern);
      }
      if (option) for (const rendered of [original, changed]) {
        const order = rendered.split('\n').filter(line => line.includes('解读次序：'));
        assert.equal(order.length, 1, key);
        assert.ok(order[0].includes('解读次序：「' + option.label + '」'), key);
      }
    }
  }
});

const secondInputs: Record<typeof methods[number], object> = {
  'random-divination': { methods:['taiyi'] },
  zhouyi: {query:{kind:'hexagram',id:2}},
  xiaoliuren: {xiaoliuren:{rule:'duoneng',numbers:[2,3,4]}},
  ssgw: {ssgw:{method:'manual',number:92}},
  'sanshan-shengbei': {sanshanShengbei:{method:'manual',casts:['yin','yin','yin','yin']}},
  zhuge:{zhuge:{method:'numbers',numbers:[3,8,4]}},
  'wuyun-liuqi':{wuyun:{year:1984}},
  'huangji-jingshi':{huangji:{mode:'year',year:1984}},
  jinkoujue:{jinkoujue:{method:'number',number:12}},
  liuren:{},
  meihua:{meihua:{method:'number',number:8}},
  liuyao:{liuyao:{method:'manual',yaos:[9,9,9,9,9,9]}},
  taiyi:{taiyi:{scope:'year',year:2027}},
  qimen:{qimen:{scope:'hour',method:'feipan',feipanMode:'all-fly',juMethod:'maoshan'}},
  'qimen-lifetime':{method:'feipan',feipanMode:'all-fly',juMethod:'maoshan',birth:{...methodExamples['qimen-lifetime'].birth,month:9}},
  minglu:{birth:{...methodExamples.minglu.birth,month:9},qimenMethod:'feipan',qimenFeipanMode:'all-fly',include:{qimenLifetime:true}},
  'number-energy':{purpose:'general',value:'1053'},
  tarot:{tarot:{spread:'single',manualCards:[{id:12,reversed:true}]}},
  lenormand:{lenormand:{spread:'three',manualCardIds:[27,28,29]}},
  runes:{runes:{spread:'single',manualRunes:[{id:'gebo',reversed:false}]}},
  'ziwei-cards':{ziweiCards:{spread:'single',siHuaStem:'乙',manualCardIds:['ziwei']}},
  yapai:{yapai:{spread:'pair',manualTileIds:[1,2]}},
  maya:{person1:{name:'甲',year:1990,month:5,day:16}},
  'character-query':{query:{kind:'search',pinyin:'lü',limit:2}},
  'chinese-name':{fullName:'李文',surnameLength:1},
  'chinese-naming':{surname:'欧阳',generationCharacter:'明',generationPosition:'second',limit:3},
  bazhai:{person:{kind:'gua',mingGua:'乾'},house:{kind:'measurement',reading:'sit',degree:180,northReference:'true'}},
  xuankong:{orientation:{kind:'mountain',sitMountain:'午'},construction:{year:2024}},
  residential:{orientation:{kind:'degree',reading:'facing',degree:0,northReference:'true'},construction:{year:2024}},
};

// 每个体系另取不同盘例，换题与逆序多选时仍须用这次的原盘，不带默认例，不按追问日重新起卦。
const secondFacts: Record<typeof methods[number], RegExp[]> = {
  'random-divination': [/阳遁(?:第)?\s*56\s*局/, /主算15/, /客算34/],
  zhouyi: [/坤为地/, /利牝马之贞/], xiaoliuren: [/留连.*小吉.*留连/, /隔宫/],
  ssgw: [/第92签/, /一本万殊/], 'sanshan-shengbei': [/三山封境/, /安庙/],
  zhuge: [/第384签/, /3、8、4/], 'wuyun-liuqi': [/土太过/, /少阴君火/, /阳明燥金/],
  'huangji-jingshi': [/火风鼎/, /火天大有/, /甲子/], jinkoujue: [/人元辛/,/地分亥/,/将神乙巳/],
  liuren: [/返吟重审/,/卯→酉→卯/], meihua: [/地雷复/,/地泽临/],
  liuyao: [/乾为天/,/坤为地/,/六冲变六冲/], taiyi: [/阳遁(?:第)?\s*56\s*局/,/主算15/,/客算34/],
  qimen: [/阴遁3局/,/天任/,/生门/,/中门/], 'qimen-lifetime': [/阴遁3局/,/天柱/,/惊门/],
  minglu: [/癸日主/,/正印格/,/火六局/],
  'number-energy': [/1053/,/天医/,/主数13/], tarot: [/正义·大牌8逆/,/正义·大牌11逆/],
  lenormand: [/信\+男士/,/现状·男士/], runes: [/Gebo/, /对称无逆位/],
  'ziwei-cards': [/乙干四化/,/紫微.*化科/], yapai: [/文对/,/红12黑12/], maya: [/Kin 18\b/,/超频白镜/],
  'character-query': [/吕（lǚ，康熙7画/, /部首口，结构上下/], 'chinese-name': [/李文/, /金木土/],
  'chinese-naming': [/欧阳言明/, /欧阳希明/, /欧阳辰明/], bazhai: [/午山离宅/, /命卦乾/, /异组/],
  xuankong: [/8运午山子向/, /9运午山子向/, /双星到坐/, /双星到向/],
  residential: [/午山子向/, /双星到坐/, /双星到向/],
};

for (const method of methods) test('换题逆序合读保留原盘关键事实 · ' + method, async () => {
  const sample = methodExamples[method];
  const currentTime = '2027-09-15T22:20:45+08:00';
  const chart = await calculate(method, { ...sample, ...secondInputs[method], currentTime, question });
  const result = JSON.parse(JSON.stringify(chart));
  const repromptToken = await packRepromptToken(chart);
  const source = method === 'random-divination' ? 'taiyi' : method;
  const selected = [...schoolGroups(source)[0]?.options ?? []].reverse();
  const change = selected.length ? { prompt: { ...sample.prompt, schools: selected.map(s => s.id) } } : {};
  const request = { method, question: '复核工作进展与时间', currentTime:'2028-02-20T10:33:00+08:00', ...change };
  for (const promptProfile of ['standard','ultra-compact','agent'] as const) {
    let guard = '';
    const settings = { promptProfile, onAgentGuardrails: (value: string) => { guard = value; } };
    const full = await reprompt({ ...request, result }, settings);
    const compact = await reprompt({ ...request, repromptToken }, settings);
    assert.ok(compact.prompt.text === full.prompt.text, promptProfile + ' 原盘与压缩盘经过换题后不一致');
    for (const pattern of secondFacts[method]) {
      assert.ok(pattern.test(full.prompt.text), promptProfile + ' 换例后原盘缺失 ' + pattern);
    }
    if (selected.length) {
      const order = (guard || full.prompt.text).split('\n').find(line => line.includes('解读次序：'));
      assert.ok(order, method + ' 未列流派');
      let pos = -1;
      for (const option of selected) {
        const index = order.indexOf('「' + option.label + '」');
        assert.ok(index > pos, method + ' 错失或错序 ' + option.label);
        pos = index;
      }
    }
  }
});
