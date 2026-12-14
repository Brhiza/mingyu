import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { schoolGroups } from '../../src/prompt/schools';
import { methodExamples } from '../../scripts/method-examples.mjs';

const at = '2025-07-25T23:59:59+08:00';
const birth = { year: 1992, month: 7, day: 25, timezone: 8 };
const time = { hour: 23, minute: 59, second: 59 };
const person = { kind: 'gua', mingGua: '乾' };
const reading = { degree: 359, reading: 'sit', northReference: 'true', uncertaintyDegrees: 9 };
const orientation = { kind: 'degree', ...reading };
const construction = { year: 2004 };
const flow = { kind: 'date', year: 2026, month: 6, day: 15 };
const rows = {
  'random-divination': { methods: ['qimen'] },
  zhouyi: { query: { kind: 'hexagram', id: 64 } },
  xiaoliuren: { xiaoliuren: { rule: 'duoneng', numbers: [7, 8, 9] } },
  ssgw: { ssgw: { method: 'manual', number: 92 } },
  'sanshan-shengbei': { sanshanShengbei: { method: 'manual', casts: ['yin', 'sacred', 'yin', 'laugh'] } },
  zhuge: { zhuge: { method: 'numbers', numbers: [7, 6, 8] } },
  'huangji-jingshi': { huangji: { mode: 'year', year: 2043 } },
  'wuyun-liuqi': { wuyun: { year: 2043 } },
  jinkoujue: { jinkoujue: { method: 'number', number: 120 } },
  liuren: {},
  meihua: { meihua: { method: 'number', number: 23 } },
  liuyao: { liuyao: { method: 'manual', yaos: [6, 7, 8, 7, 8, 9] } },
  taiyi: { taiyi: { scope: 'hour', date: at } },
  qimen: { qimen: { scope: 'hour', method: 'feipan', feipanMode: 'all-fly', juMethod: 'zhirun' } },
  'qimen-lifetime': { birth: { ...birth, ...time }, gender: 'male' },
  minglu: { birth: { ...birth, clock: { kind: 'exact', ...time } }, gender: 'male', include: { qimenLifetime: true, maya: true } },
  'number-energy': { value: 'A20O5', purpose: 'plate' },
  tarot: { tarot: { spread: 'decision', manualCards: [1, 2, 9, 12, 22, 78].map((id, i) => ({ id, reversed: i % 2 === 1 })) } },
  lenormand: { lenormand: { spread: 'decision', manualCardIds: [1, 2, 3, 4, 5, 6] } },
  runes: { runes: { spread: 'five', manualRunes: ['uruz', 'hagalaz', 'dagaz', 'isa', 'othala'].map((id, i) => ({ id, reversed: i === 4 })) } },
  'ziwei-cards': { ziweiCards: { spread: 'decision', siHuaStem: '甲', manualCardIds: ['qisha', 'pojun', 'lianzhen', 'tanlang', 'wuqu'] } },
  yapai: { yapai: { spread: 'classic-three', manualTileIds: [1, 2, 3, 4, 5, 6, 7, 8, 9] } },
  maya: { person1: { year: 2000, month: 2, day: 29 }, person2: { year: 2024, month: 2, day: 29 }, targetDate: { year: 2025, month: 7, day: 25 } },
  'character-query': { query: { kind: 'text', text: '林安安' } },
  'chinese-name': { fullName: '林安安', surnameLength: 1 },
  'chinese-naming': { surname: '林', givenNameLength: 2, generationCharacter: '安', generationPosition: 'second', limit: 2 },
  bazhai: { person, house: { kind: 'measurement', ...reading } },
  xuankong: { orientation, construction, flow },
  residential: { person, orientation, construction, flow },
};

// 闰六月初一周五晚子。零点换日仍乙未，子初换日丙申，两派次日子干均戊。
// 64 卦下坎上离，初上互翻为下兑上震。报数 23 加子序 1 得 24，动上爻。
// 359°±9°兼壬、子、癸，2004 交运前后两盘，共六种。各项须独立与提示核实。
const split = { day: '乙未', hour: '戊子' };
const nextDay = { day: '丙申', hour: '戊子' };
const qimenBase = { juShu: 1, zhiFu: '天心', zhiShi: '开门' };
const cases: Record<keyof typeof rows, [object, ...RegExp[]]> = {
  'random-divination': [{ selectedMethod: 'qimen', result: { data: { ganzhi: nextDay, juShu: 7, zhiShi: '死门' } } }, /阴遁7局/, /死门/],
  zhouyi: [{ result: { hexagram: { name: '火水未济' } } }, /火水未济/, /上卦离、下卦坎/, /互卦.*水火既济/],
  xiaoliuren: [{ ganzhi: split, isLeapMonth: true, lunarMonth: 6, lunarDay: 1, primary: { name: '小吉' } }, /闰6月1日/, /乙未 戊子/, /小吉/],
  ssgw: [{ ganzhi: nextDay, number: 92 }, /一本万殊/, /丙申 戊子/],
  'sanshan-shengbei': [{ ganzhi: nextDay, base: { juNumber: 20 }, evolution: { hasPendingRecast: true } }, /第20局/, /未复掷/],
  zhuge: [{ rawNumber: 768, number: 384 }, /第384签/],
  'huangji-jingshi': [{ chart: { forecast: { hexagrams: { annual: { name: '泽风大过', ganzhi: '癸亥' } } } } }, /泽风大过/, /雷风恒/],
  'wuyun-liuqi': [{ chart: { annualMovement: { element: '火', strength: '不及' }, sitian: { name: '厥阴风木' } } }, /火不及/, /少阳相火/],
  jinkoujue: [{ ganzhi: nextDay, diFenBranch: '亥', positions: { jiangShen: { stem: '癸', branch: '巳' } } }, /人元己/, /将神癸巳/],
  liuren: [{ ganzhi: nextDay, threeTransmissions: [{ branch: '寅' }, { branch: '申' }, { branch: '寅' }] }, /返吟比用/, /寅→申→寅/],
  meihua: [{ ganzhi: nextDay, movingYao: { position: 6 }, changedName: '地天泰' }, /山天大畜/, /地天泰/],
  liuyao: [{ ganzhi: nextDay, originalName: '火水未济', changedName: '雷泽归妹' }, /火水未济/, /雷泽归妹/],
  taiyi: [{ chart: { bureau: 25, lordCount: 31, guestCount: 16, setCount: 32 } }, /阴遁25局/, /主算31/, /定算32/],
  qimen: [{ ganzhi: nextDay, isYangDun: false, juShu: 7, zhiFu: '天禽', zhiShi: '中门' }, /全飞/, /中门/, /阴遁7局/],
  'qimen-lifetime': [{ baseChart: qimenBase }, /阴遁1局/, /天心/],
  minglu: [{ qimenLifetime: { baseChart: qimenBase }, maya: { kin: 38 } }, /杂气偏财格/, /阴遁1局/, /Kin 38/],
  'number-energy': [{ energySequence: '120155', primaryIndex: 23, energyPairs: [{ span: '12' }, { span: '201' }] }, /主数23/, /201.*绝命/],
  tarot: [{ cards: [{ position: '选择A结果', name: '力量' }, { position: '选择B', name: '正义', reversed: true }] }, /选择A结果.*力量/, /选择B.*正义/, /最佳建议.*钱币国王/],
  lenormand: [{ evidenceAnalysis: { adjacentCount: 6 } }, /分支相邻牌组顺逆呼应：共 6 组|共生成 6 组牌面组合/, /选择A走向.*船/, /选择B走向.*树/],
  runes: [{ drawn: [{ rune: { id: 'uruz' } }, { rune: { id: 'othala' } }] }, /Uruz/, /Othala.*逆/],
  'ziwei-cards': [{ combinations: [{ name: '杀破狼（全格）' }] }, /跨案对照/, /甲案：杀破狼（半格）/, /乙案：杀破狼（半格）/],
  yapai: [{ totalPips: 62, redPips: 34, blackPips: 28 }, /上副.*对子/, /中副.*对子/, /下副.*对子/],
  maya: [{ composite: { candidates: [{ kin: 82 }, { kin: 83 }, { kin: 83 }, { kin: 84 }] } }, /甲午前.*乙午前.*Kin 82/, /甲正午起.*乙正午起.*Kin 84/, /流年与流日共振 Kin 99 /, /流年与流日共振 Kin 100 /],
  'character-query': [{ result: { characters: [{ char: '林' }, { char: '安' }, { char: '安' }] } }, /林.*8画/, /安.*6画/],
  'chinese-name': [{ analysis: { rawGrids: { tian: 9, ren: 14, di: 12, wai: 7, zong: 20 } } }, /水火木/, /平仄单一/],
  'chinese-naming': [{ candidates: [{ fullName: '林沫安' }, { fullName: '林言安' }] }, /林沫安/, /林言安/],
  bazhai: [{ houses: [{ sitMountain: '子' }, { sitMountain: '癸' }, { sitMountain: '壬' }] }, /乾/, /坎宅/, /异组/],
  xuankong: [{ charts: [{ period: { yun: 7 } }, { period: { yun: 8 } }] }, /子山午向/, /壬山丙向/, /癸山丁向/],
  residential: [{ links: [{ yun: 7 }, { yun: 8 }] }, /6组玄空候选盘/, /乾/, /坎宅/],
};

for (const method of Object.keys(rows) as (keyof typeof rows)[]) {
  test('跨历法、两案与多候选独立复核 · ' + method, async () => {
    const initial = await calculate(method, { ...methodExamples[method], ...rows[method], currentTime: at, question: '下一步做什么？' });
    const [data, ...tags] = cases[method];
    assert.partialDeepStrictEqual(initial.data, data, method);
    // 坐向 359°±9° 横跨壬、子、癸，2004 年未给立春侧，合参按山向排列而原阵按运排列。
    // 独立检查六个落点与原阵索引，避免只按两种元运的存在性判断。
    if (method === 'xuankong') {
      assert.deepEqual(initial.data.charts.map((c: { period: { yun: number }; sitMountain: string; facingMountain: string }) =>
        c.period.yun + c.sitMountain + c.facingMountain), ['7子午', '7癸丁', '7壬丙', '8子午', '8癸丁', '8壬丙']);
    }
    if (method === 'residential') {
      assert.deepEqual(initial.data.links.map((l: { yun: number; sitMountain: string; xuanChartIndex: number }) =>
        l.yun + l.sitMountain + l.xuanChartIndex), ['7子0', '8子3', '7癸1', '8癸4', '7壬2', '8壬5']);
    }
    const token = await packRepromptToken(initial);
    const result = JSON.parse(JSON.stringify(initial));
    const known = schoolGroups(method === 'random-divination' ? 'qimen' : method)[0]?.options || [];
    const check = (text: string, mode: string) => {
      for (const re of tags) assert.ok(re.test(text), method + '/' + mode + ' 缺 ' + re);
    };
    check(initial.prompt.text, '初排');
    for (const [i, promptProfile] of (['user', 'agent', 'standard', 'audit', 'ultra-compact'] as const).entries()) {
      const selected = i === 4 ? [...known].reverse() : known.slice(i % (known.length || 1), i % (known.length || 1) + 1);
      let text = '';
      for (const source of [{ result }, { repromptToken: token }]) {
        const updated = await reprompt({
          method, ...source, question: '换个角度，工作怎么安排？', currentTime: '2026-01-01T00:00:00Z',
          ...(selected.length ? { prompt: { schools: selected.map(o => o.id) } } : {})
        }, { promptProfile });
        check(updated.prompt.text, promptProfile);
        for (const s of selected) assert.ok(updated.prompt.text.includes(s.label), method + '/' + promptProfile + '/' + s.label);
        if (text) assert.ok(text === updated.prompt.text, method + '/' + promptProfile + ' 压缩与完整盘不一致');
        text = updated.prompt.text;
      }
    }
  });
}
