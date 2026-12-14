import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { schoolGroups } from '../../src/prompt/schools';
import { methodExamples } from '../../scripts/method-examples.mjs';

const at = '2024-02-29T11:59:59+08:00';
const baseBirth = { year: 2000, month: 2, day: 29, hour: 23, minute: 43, second: 58, timezone: 8 };
const rows = {
  'random-divination': { methods: ['liuren'] },
  'zhouyi': { query: { kind: 'hexagram', id: 63 } },
  'xiaoliuren': { xiaoliuren: { rule: 'common', numbers: [6, 12, 18] } },
  'ssgw': { ssgw: { method: 'manual', number: 46 } },
  'sanshan-shengbei': { sanshanShengbei: { method: 'manual', casts: ['laugh', 'laugh', 'laugh', 'laugh'] } },
  'zhuge': { zhuge: { method: 'numbers', numbers: [1, 1, 1] } },
  'wuyun-liuqi': { wuyun: { year: 2024 } },
  'huangji-jingshi': { huangji: { mode: 'year', year: 2024 } },
  'jinkoujue': { jinkoujue: { method: 'branch', branch: '子' } },
  'liuren': {},
  'meihua': { meihua: { method: 'number', number: 111 } },
  'liuyao': { liuyao: { method: 'manual', yaos: [9, 8, 7, 8, 7, 6] } },
  'taiyi': { taiyi: { scope: 'year', year: 2024 } },
  'qimen': { qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' } },
  'qimen-lifetime': { birth: baseBirth },
  'minglu': { birth: { year: 2000, month: 2, day: 29, timezone: 8, clock: { kind: 'exact', hour: 23, minute: 43, second: 58 } }, include: { qimenLifetime: true } },
  'number-energy': { value: 'A0B5C', purpose: 'general' },
  'tarot': { tarot: { spread: 'three', manualCards: [9, 12, 78].map((id, i) => ({ id, reversed: i === 1 })) } },
  'lenormand': { lenormand: { spread: 'nine', manualCardIds: [1, 2, 3, 4, 28, 6, 7, 8, 9] } },
  'runes': { runes: { spread: 'single', manualRunes: [{ id: 'fehu', reversed: true }] } },
  'ziwei-cards': { ziweiCards: { spread: 'three', threeMode: 'time', siHuaStem: '甲', manualCardIds: ['lianzhen', 'pojun', 'wuqu'] } },
  'yapai': { yapai: { spread: 'pair', manualTileIds: [31, 32] } },
  'maya': { person1: { name: '甲', year: 2000, month: 2, day: 29 } },
  'character-query': { query: { kind: 'search', pinyin: 'ming', limit: 2 } },
  'chinese-name': { fullName: '司马相如', surnameLength: 2 },
  'chinese-naming': { surname: '李', generationCharacter: '春', generationPosition: 'first', limit: 2 },
  'bazhai': { person: { kind: 'gua', mingGua: '坤' }, house: { kind: 'measurement', reading: 'sit', degree: 0, northReference: 'true' } },
  'xuankong': { orientation: { kind: 'mountain', sitMountain: '子' }, construction: { year: 2005 }, flow: { kind: 'date', year: 2026, month: 6, day: 15 } },
  'residential': { orientation: { kind: 'degree', reading: 'facing', degree: 180, northReference: 'true' }, construction: { year: 2005 }, person: { kind: 'gua', mingGua: '坤' } },
};

// 甲辰年雨水，癸亥日午时。固定原盘，追问改到下一闰年、换题、换派，不能取代原局时支。
// 坎上离下六爻皆当位，初上互变为巽上艮下。报数111与午序7同余，合计118动第四爻。
// 全笑圣筶按 1+27+9+3+1 排第41局。甲干星牌前三化均命中，牙牌至尊对红5黑4。
// 直接核公开结果中的数值、次序和各项位置。提示词另外核对，避免只比两个渲染器。
const transmissions = [{ branch: '午' }, { branch: '亥' }, { branch: '辰' }];
const charts: Record<keyof typeof rows, object> = {
  'random-divination': { selectedMethod: 'liuren', result: { data: { threeTransmissions: transmissions } } },
  zhouyi: { result: { hexagram: { name: '水火既济' } } },
  xiaoliuren: { sequence: { month: { name: '空亡' }, day: { name: '小吉' }, hour: { name: '赤口' } } },
  ssgw: { number: 46 },
  'sanshan-shengbei': { base: { juNumber: 41, tripodNumber: 14, tripod: { name: '三山起雾' } } },
  zhuge: { number: 111 },
  'wuyun-liuqi': { chart: { sitian: { name: '太阳寒水' }, zaiquan: { name: '太阴湿土' } } },
  'huangji-jingshi': { chart: { forecast: { hexagrams: { annual: { name: '雷火丰', ganzhi: '甲辰' } } } } },
  jinkoujue: { positions: { jiangShen: { branch: '巳', stem: '丁' }, renYuan: { branch: '子', stem: '壬' } } },
  liuren: { threeTransmissions: transmissions, transmissionRule: '重审法' },
  meihua: { originalName: '艮为山', changedName: '火山旅', movingYao: { position: 4 } },
  liuyao: { originalName: '水火既济', changedName: '风山渐', changingYaos: [{ position: 1 }, { position: 6 }] },
  taiyi: { chart: { yinYang: '阳遁', bureau: 53, lordCount: 38, guestCount: 25, setCount: 14 } },
  qimen: { isYangDun: true, juShu: 3, zhiFu: '天任', zhiShi: '生门' },
  'qimen-lifetime': { baseChart: { isYangDun: true, juShu: 6, zhiFu: '天蓬' } },
  minglu: { bazi: { chart: { ordinaryPattern: { candidate: '七杀格' } } } },
  'number-energy': { energySequence: '10253', primaryIndex: 5, energyPairs: [{ name: '绝命' }, { name: '祸害' }] },
  tarot: { cards: [{ name: '力量' }, { name: '正义', reversed: true }, { name: '钱币国王' }] },
  lenormand: { cards: [{ position: '左上', name: '骑士' }, { position: '核心', name: '男士' }] },
  runes: { drawn: [{ rune: { nameOldNorse: 'Fehu' }, orientationLabel: '逆位' }] },
  'ziwei-cards': { siHuaStem: '甲', drawn: [{ siHua: '化禄' }, { siHua: '化权' }, { siHua: '化科' }] },
  yapai: { totalPips: 9, redPips: 5, blackPips: 4 },
  maya: { natalKinCandidates: [{ timeOfDay: 'before-noon', kin: 211 }, { timeOfDay: 'from-noon', kin: 212 }] },
  'character-query': { result: { items: [{ char: '名', kangxiStrokes: 6 }, { char: '明', kangxiStrokes: 8 }] } },
  'chinese-name': { analysis: { sancai: { combo: '土水土' } } },
  'chinese-naming': { candidates: [{ fullName: '李春言' }, { fullName: '李春乐' }] },
  bazhai: { comparisons: [{ match: '异组' }] },
  xuankong: { charts: [{ formation: '双星到向', period: { yun: 8 } }] },
  residential: { links: [{ mingGua: '坤', houseGua: '坎', yun: 8, mingHouseMatch: '异组', xuanFormation: '双星到向' }] },
};

const facts: Record<keyof typeof rows, RegExp[]> = {
  'random-divination': [/午→亥→辰/, /重审/],
  zhouyi: [/水火既济/, /上卦坎、下卦离/, /当位\[1、2、3、4、5、6\]/],
  xiaoliuren: [/空亡.*小吉.*赤口/, /午（火）克/],
  ssgw: [/第四十六签|第46签/, /蟾宫折桂/],
  'sanshan-shengbei': [/第41局/, /三山起雾/], zhuge: [/第111签/],
  'wuyun-liuqi': [/土太过/, /太阳寒水/, /太阴湿土/],
  'huangji-jingshi': [/雷火丰/, /天风姤/, /甲辰/],
  jinkoujue: [/人元壬/, /将神丁巳/, /地分子/], liuren: [/午→亥→辰/, /重审/],
  meihua: [/艮为山/, /火山旅/, /第4爻动/], liuyao: [/水火既济/, /风山渐/, /2动/],
  taiyi: [/阳遁53局/, /主算38/, /客算25/, /定算14/],
  qimen: [/阳遁3局/, /天任/, /生门/], 'qimen-lifetime': [/雨水中元/, /阳遁6局/, /天蓬/],
  minglu: [/2000-02-29/, /戊日主/, /七杀格/],
  'number-energy': [/102.*绝命/, /253.*祸害/, /主数5/],
  tarot: [/过去.*力量/, /现在.*正义.*逆/, /未来.*钱币国王/],
  lenormand: [/核心.*男士/, /左上.*骑士/], runes: [/Fehu.*逆位/],
  'ziwei-cards': [/甲干四化/, /廉贞.*化禄/, /破军.*化权/, /武曲.*化科/],
  yapai: [/至尊对/, /总9点/, /红5.{0,3}黑4/],
  maya: [/午前.*Kin 211/, /正午起.*Kin 212/],
  'character-query': [/明（míng，康熙8画，水，部首日/],
  'chinese-name': [/司马相如/, /土水土/], 'chinese-naming': [/李春言/, /李春乐/],
  bazhai: [/子山坎宅/, /命卦坤/, /异组/], xuankong: [/8运.*子山午向/, /双星到向/, /中宫6/],
  residential: [/命卦坤/, /8运子山午向/, /双星到向/, /异组/],
};

for (const method of Object.keys(rows) as Array<keyof typeof rows>) {
  test('闰日跨年换派，手算事实和原始输入保留 · ' + method, async () => {
    const sample = methodExamples[method];
    const original = await calculate(method, {
      ...sample, ...rows[method], currentTime: at, question: '核对学业进展',
    });
    assert.partialDeepStrictEqual(original.data, charts[method], method);
    for (const p of facts[method]) assert.ok(p.test(original.prompt.text), method + ' 初排缺' + p);
    const result = JSON.parse(JSON.stringify(original));
    const repromptToken = await packRepromptToken(original);
    const options = schoolGroups(method === 'random-divination' ? 'liuren' : method)[0]?.options ?? [];
    const question = '请复核事业进展';
    for (const [i, promptProfile] of (['standard', 'agent', 'user', 'audit', 'ultra-compact'] as const).entries()) {
      const selected = i === 4 ? options.slice().reverse() : options.slice(i % (options.length || 1), i % (options.length || 1) + 1);
      const request = {
        method, question, currentTime: '2028-02-29T11:58:00-03:00',
        ...(selected.length ? { prompt: { schools: selected.map(o => o.id) } } : {})
      };
      const render = async (source: object) => {
        let guard = '';
        const next = await reprompt({ ...request, ...source }, {
          promptProfile, onAgentGuardrails: g => { guard = g; },
        });
        return next.prompt.text + '\n' + guard;
      };
      const text = await render({ result });
      assert.ok(text === await render({ repromptToken }), method + '/' + promptProfile);
      assert.ok(text.includes(question));
      for (const p of facts[method]) assert.ok(p.test(text), method + '/' + promptProfile + ' 缺' + p);
      for (const school of selected) assert.ok(text.includes('「' + school.label + '」'));
    }
  });
}
