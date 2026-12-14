import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

const currentTime = '2026-05-01T15:10:00Z';
const common = { currentTime, question: '今天如何？' };

test('三山圣筶区分未复掷、待续掷与悬眼，复问按真实轨迹还原', async () => {
  for (const [count, label] of ['未复掷', '待续掷', '待续掷', '重笑悬眼'].entries()) {
    const result = await calculate('sanshan-shengbei', {
      ...common,
      sanshanShengbei: {
        method: 'manual', casts: ['laugh', 'yin', 'yin', 'yin'],
        ...(count ? { recasts: [{ slot: 0, throws: Array(count).fill('laugh') }] } : {}),
      },
    });
    const replay = await reprompt({ method: 'sanshan-shengbei', result, ...common });
    assert.equal(replay.prompt.text, result.prompt.text);
    assert.ok(result.prompt.text.includes(label), String(count));
    if (count === 1 || count === 2) assert.doesNotMatch(result.prompt.text, /未复掷|重笑悬眼/u);
  }
});

test('签谱保留异签出处，展示与提示词只列本签，诸葛签解不另造吉凶', async (t) => {
  loadBrowserStyles(t);
  const { OracleLotBoard } = await import('../../src/app/components/boards/cards/OracleLotBoard');
  const lot = await calculate('ssgw', { ...common, ssgw: { method: 'manual', number: 36 } });
  assert.match(lot.data.story, /第5签/);
  assert.doesNotMatch(lot.prompt.text, /第5签/);
  assert.doesNotMatch(await renderBoard(OracleLotBoard, { method: 'ssgw', data: lot.data }), /第5签/);
  const first = await calculate('zhuge', { ...common, zhuge: { method: 'numbers', numbers: [0, 0, 1] } });
  assert.match(first.prompt.text, /大吉/u);
  assert.doesNotMatch(first.prompt.text, /平中待时|偏吉宜进/u);
});

test('六爻真太阳时不再叠加民用时差，保留起卦来源和默认换日', async () => {
  for (const timezoneOffsetMinutes of [-300, 330, 480]) {
    const result = await calculate('liuyao', {
      ...common, divinationTime: currentTime,
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 9], timeStandard: 'true-solar', longitude: 100, timezoneOffsetMinutes },
    });
    const replay = await reprompt({ method: 'liuyao', result, ...common });
    for (const { prompt } of [result, replay]) {
      assert.match(prompt.text, /2026-05-01 21:52:56（真太阳时.*23:00 换日/u);
      assert.match(prompt.text, /手录初至上：787879/u);
    }
  }
});

test('梅花与小六壬初排、追问均按范围作答，小六壬列实际累计步数', async () => {
  const range = { start: '2026-05-01T04:30:00Z', end: '2026-05-01T05:30:00Z' };
  for (const method of ['meihua', 'xiaoliuren'] as const) {
    const result = await calculate(method, { ...common, range, [method]: method === 'meihua' ? { method: 'time' } : { rule: 'common' } });
    const replay = await reprompt({ method, result, ...common, question: '有什么变化？' });
    for (const { prompt } of [result, replay]) {
      assert.match(prompt.text, /严禁私自选定单一分支/u);
      assert.match(prompt.text, /范围内共同结论/u);
      assert.match(prompt.text, /【分支 2】/u);
    }
  }
  const result = await calculate('xiaoliuren', { ...common, xiaoliuren: { rule: 'common', ziHourMode: '00:00' } });
  const { monthCount, dayCount, hourCount } = result.data.calculation;
  assert.match(result.prompt.text, /晚子时干取次日/u);
  assert.ok(result.prompt.text.includes([monthCount, dayCount, hourCount].join(' → ')));
});

test('金口诀与大六壬按日出日落判昼夜，夜间北京钟表可对应当地白昼', async () => {
  const settings = { dayNightMode: 'sunrise-sunset', longitude: 0, latitude: 39, guiRenTable: 'jia-yang-wu-geng-niu' };
  for (const method of ['liuren', 'jinkoujue'] as const) {
    const result = await calculate(method, { ...common, [method]: settings });
    const replay = await reprompt({ method, result, ...common });
    assert.equal(result.data.dayNight, '昼占');
    assert.equal(result.data.noblemanBranch, '酉');
    assert.equal(result.data.monthLeader, '酉');
    for (const { prompt } of [result, replay]) {
      assert.match(prompt.text, /甲羊戊庚牛.*日出日落.*经度 0°、纬度 39°/u);
      assert.match(prompt.text, /昼占.*贵人.*酉/u);
      assert.match(prompt.text, /月将酉/u);
    }
  }
});

test('五运六气丙寅、丙申、丙午分别取实际司天和在泉，交节精确到盘面时刻', async () => {
  for (const year of [1986, 2016, 2026]) {
    const result = await calculate('wuyun-liuqi', { ...common, question: '三之气寒热如何？', wuyun: { year } });
    const text = result.prompt.text;
    assert.match(text, /所问时段聚焦：三之气/u);
    if (year === 2026) assert.match(text, /水寒外束兼少阴君火/u);
    else {
      assert.match(text, /水寒外束兼少阳相火/u);
      assert.match(text, /厥阴风木在泉/u);
      assert.doesNotMatch(text, /水寒外束兼少阴君火|下半年需兼防在泉偏燥/u);
    }
    assert.match(text, /六步主客气（精要·北京时间，起含止不含）[\s\S]*?\d{2}:\d{2}:\d{2}/u);
  }
  const farm = await calculate('wuyun-liuqi', { ...common, question: '春季农事如何？', wuyun: { year: 2026 } });
  assert.match(farm.prompt.text, /气候物候农事节奏/u);
});

test('皇极自定义纪元不下发值年卦任务，太乙校正钟表不混写东八区实占时刻', async () => {
  const coordinate = await calculate('huangji-jingshi', {
    ...common, huangji: { mode: 'coordinate', epochYear: 500, elapsedYears: 360 }, prompt: { schools: ['guaqi'] },
  });
  assert.match(coordinate.prompt.text, /不推值年卦/u);
  assert.doesNotMatch(coordinate.prompt.text, /以实际提供的值年卦/u);
  const taiyi = await calculate('taiyi', { ...common, taiyi: { scope: 'hour', date: currentTime, timeStandard: 'true-solar', longitude: 100 } });
  assert.match(taiyi.prompt.text, /分析目标：.*（真太阳钟表）/u);
  assert.match(taiyi.prompt.text, /节气与年月干支参照实际占时：.*（东八区）/u);
});

test('奇门纽约夏令时回拨范围在提示词与盘面同时保留两端 UTC 偏移', async (t) => {
  loadBrowserStyles(t);
  const { QimenBoard } = await import('../../src/app/components/boards/traditional/QimenBoard');
  const result = await calculate('qimen', {
    ...common, range: { start: '2025-11-02T05:59:58Z', end: '2025-11-02T06:00:02Z' },
    qimen: { timeStandard: 'civil', timeZoneId: 'America/New_York' },
  });
  const html = await renderBoard(QimenBoard, { method: 'qimen', data: result.data });
  for (const output of [result.prompt.text, html]) {
    assert.match(output, /01:59:58（UTC-04:00/u);
    assert.match(output, /01:00:02（UTC-05:00/u);
  }
});

test('奇门终身局高龄阶段不被前九步截掉', async () => {
  const result = await calculate('qimen-lifetime', {
    ...common, question: '今年大运如何？',
    birth: { year: 1928, month: 6, day: 14, hour: 7, minute: 40, second: 0, timezone: 8 },
    gender: 'male', stagePolicy: { model: 'decadalGanzhi' },
  });
  assert.match(result.prompt.text, /第10步·戊辰\(97-107·当前\)/u);
});

test('命录经度无偏移仍依据均时差跨时辰，保留方向、秒及日时口径', async () => {
  const result = await calculate('minglu', {
    ...common, question: '请解释',
    birth: { year: 1995, month: 11, day: 3, clock: { kind: 'exact', hour: 8, minute: 58, second: 30 }, timezone: -3 },
    gender: 'female', baziRules: { ziHourMode: 'split-zi', nightZiStemMode: 'current-day' },
    location: { latitude: -23.55, longitude: -45 }, include: { ziwei: true, astrolabe: false, bazhai: false },
  }, { promptProfile: 'user' });
  assert.match(result.prompt.text, /08:58:30.*09:14:55.*巳时/u);
  assert.match(result.prompt.text, /排盘口径/u);
  assert.doesNotMatch(result.prompt.text, /东经-45|-45(?:\.0+)?°E|-23\.55°N/u);
});
