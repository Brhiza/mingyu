import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate } from '../../src/core';
import { calculateCycle } from '../../src/systems/huangji/cycle';

const currentTime = '2026-02-04T12:00:00+08:00';
const branches = '子丑寅卯辰巳午未申酉戌亥';
const stems = '甲乙丙丁戊己庚辛壬癸';
const run = <M extends keyof typeof methodExamples>(method: M, extra: object = {}) =>
  calculate(method, { ...methodExamples[method], currentTime, ...extra });

test('周易六十四卦与六爻同序，内外卦按从下向上手编；全动翻每一爻，世应相隔三位', async () => {
  const fromBottom = ['坤','震','坎','兑','艮','离','巽','乾'];
  const records = new Map<string,string>();
  for (let id = 1; id <= 64; id++) {
    const { data: { result } } = await run('zhouyi', { query: { kind: 'hexagram', id } });
    assert.equal(result.kind, 'hexagram');
    const { upper, lower, name } = result.hexagram;
    records.set(upper + lower, name);
  }
  assert.equal(records.size, 64);
  for (let i = 0; i < 64; i++) {
    const yaos = Array.from({ length: 6 }, (_, index) => (i >> index) & 1 ? 9 : 6);
    const { data } = await run('liuyao', { liuyao: { method: 'manual', yaos } });
    assert.equal(data.originalName, records.get(fromBottom[i >> 3] + fromBottom[i & 7]));
    assert.equal(data.changedName, records.get(fromBottom[7 - (i >> 3)] + fromBottom[7 - (i & 7)]));
    assert.equal(Math.abs(data.worldAndResponse.indexOf('世') - data.worldAndResponse.indexOf('应')), 3);
    assert.equal(data.changingYaos.length, 6);
  }
});

test('小六壬两派、梅花报数和金口诀大整数分别按六、八和十二循环', async () => {
  const max = Number.MAX_SAFE_INTEGER;
  for (let offset = 0; offset < 12; offset++) {
    const n = max - offset;
    const numbers = [max - 3, max - 2, n];
    const total = numbers.reduce((sum, v) => sum + BigInt(v), 0n);
    for (const rule of ['common','duoneng']) {
      const { data, prompt } = await run('xiaoliuren', { xiaoliuren: { rule, numbers } });
      const tick = total - (rule === 'common' ? 2n : 1n);
      assert.equal(String(data.calculation.hourCount), String(tick));
      assert.equal(data.primary.index, Number((tick - 1n) % 6n));
      assert.ok(prompt.text.includes(String(tick)));
    }
    const plum = (await run('meihua', { meihua: { method: 'number', number: n } })).data.calculation;
    assert.equal(plum.upperTrigramIndex, n % 8 || 8);
    assert.equal(plum.timeZhiIndex, 7);
    assert.equal(plum.movingYaoIndex, Number((BigInt(n) + 7n) % 6n) || 6);
    const gate = (await run('jinkoujue', { jinkoujue: { method:'number', number:n } })).data;
    assert.equal(gate.diFenBranch, branches[(n - 1) % 12]);
  }
});

test('签王92签原序，圣筶81组独立三进制展开，诸葛重零和384整倍数归末签', async () => {
  const poems = new Set<string>();
  for (let number = 1; number <= 92; number++) {
    const { data, prompt } = await run('ssgw', { ssgw: { method:'manual', number } });
    assert.equal(data.number, number);
    assert.equal(data.draw.selectedNumber, number);
    assert.ok(prompt.text.includes(data.poem));
    poems.add(data.poem);
  }
  assert.equal(poems.size, 92);
  const states = ['yin','laugh','sacred'];
  for (let n = 0; n < 81; n++) {
    const digits = [...n.toString(3).padStart(4, '0')].map(Number);
    const casts = digits.map(t => states[t]);
    const { data } = await run('sanshan-shengbei', { sanshanShengbei: { method:'manual', casts } });
    assert.equal(data.base.juNumber, n + 1);
    assert.equal(data.base.tripodNumber, Math.floor(n / 3) + 1);
    assert.deepEqual(data.base.trits, digits.map(d => d - 1));
    assert.equal(data.evolution.hasPendingRecast, digits.includes(1));
    assert.equal(data.target.juNumber, data.base.juNumber);
  }
  for (const raw of [0,1,9,383,384,385,767,768,769,999]) {
    const numbers = [...String(raw).padStart(3,'0')].map(d => Number(d) + 110);
    const { data } = await run('zhuge', { zhuge:{method:'numbers',numbers} });
    assert.equal(data.number, raw % 384 || 384);
  }
});

test('旬空以甲子旬首反推，十二个地分逐一与大六壬天盘月将相对', async () => {
  const origin = Date.parse('2026-02-04T00:00:00+08:00'); // 己酉日
  for (let n = 0; n < 60; n++) {
    const currentTime = new Date(origin + n * 86400000 + n%12 * 7200000).toISOString();
    const day = stems[(5+n)%10] + branches[(9+n)%12];
    const first = (9+n-(5+n)%10+12)%12;
    const voids = [branches[(first+10)%12],branches[(first+11)%12]];
    const liu = (await run('liuren',{currentTime})).data;
    const branch = branches[(n*5)%12];
    const jin = (await run('jinkoujue',{currentTime,jinkoujue:{method:'branch',branch}})).data;
    for (const body of [liu,jin]) {
      assert.equal(body.ganzhi.day,day);
      assert.equal(body.divinationBranch,branches[n%12]);
      assert.deepEqual(body.xunKong,voids);
    }
    assert.equal(liu.monthLeader,jin.monthLeader);
    const leader = branches.indexOf(liu.monthLeader);
    for (const row of liu.heavenlyPlate) {
      assert.equal(row.branch,branches[(branches.indexOf(row.under)+leader-n%12+12)%12]);
      assert.equal(row.isVoid,voids.includes(row.branch));
      if(row.under===branch) assert.equal(row.branch,jin.positions.jiangShen.branch);
    }
  }
});

test('皇极跨世、运、会、元自定义坐标按区间整除，太乙子初换日与子正不重复进位', async () => {
  for (const length of [30,360,10800,129600]) for (const n of [length-1,length,length+1]) {
    const chart=calculateCycle({epochYear: 1700, elapsedYears:n});
    assert.equal(chart.position.year.coordinate,1700+n);
    assert.equal(chart.position.year.indexInShi,n%30+1);
    assert.equal(chart.position.shi.indexInYun,Math.floor(n/30)%12+1);
    assert.equal(chart.position.yun.indexInHui,Math.floor(n/360)%30+1);
    assert.equal(chart.position.hui.indexInYuan,Math.floor(n/10800)%12+1);
    assert.equal(chart.position.yuan.indexFromEpoch,Math.floor(n/129600)+1);
  }
  const start=Date.parse('2026-02-03T22:59:59+08:00');
  for (const scope of ['day','hour']) {
    const readings=[];
    for(const seconds of [0,1,3601,7201]){
      const date=new Date(start+seconds*1000).toISOString();
      const {data:{chart}}=await run('taiyi',{taiyi:{scope,date}});
      assert.equal(chart.bureau,(chart.accumulatedValue-1)%72+1);
      readings.push(chart.accumulatedValue);
    }
    assert.deepEqual(readings.map(n=>n-readings[0]),[0,1,1,scope==='day'?1:2]);
  }
});

test('六十年运气按五组干化、阴阳复核，司天在三、在泉居末，步气含首不含尾', async () => {
  let lastEnd: number | undefined;
  for (let year = 1984; year < 2044; year++) {
    const { data: { chart } } = await run('wuyun-liuqi', { wuyun: { year } });
    const phase = (year - 1984) % 10;
    assert.equal(chart.annualMovement.element, '土金水木火'[phase % 5]);
    assert.equal(chart.annualMovement.strength, phase % 2 ? '不及' : '太过');
    assert.equal(chart.qiSteps.length, 6);
    assert.equal(new Set(chart.qiSteps.map(s => s.hostQi.name)).size, 6);
    assert.equal(new Set(chart.qiSteps.map(s => s.guestQi.name)).size, 6);
    assert.equal(chart.sitian.name, chart.qiSteps[2].guestQi.name);
    assert.equal(chart.zaiquan.name, chart.qiSteps[5].guestQi.name);
    for (const { boundaryTime } of chart.qiSteps) {
      assert.ok(boundaryTime);
      if (lastEnd !== undefined) assert.equal(boundaryTime.startTimestamp, lastEnd);
      assert.ok(boundaryTime.endTimestampExclusive > boundaryTime.startTimestamp);
      lastEnd = boundaryTime.endTimestampExclusive;
    }
  }
});

test('奇门阴阳遁地盘从局数起戊，寄宫和飞盘分别核星门神，终身时刻与命录同局', async () => {
  for (const qimen of [
    { method: 'zhuanpan', centerPalace: 'kun2' },
    { method: 'zhuanpan', centerPalace: 'yang-gen8-yin-kun2' },
    { method: 'feipan', feipanMode: 'star-only' },
    { method: 'feipan', feipanMode: 'all-fly' },
  ]) for (const juMethod of ['chaibu', 'zhirun', 'maoshan']) {
    for (const month of [5, 9]) {
      const birth = { ...methodExamples['qimen-lifetime'].birth, month };
      const { data: { baseChart } } = await run('qimen-lifetime', { ...qimen, juMethod, birth });
      const { data } = await run('qimen', { qimen: { ...qimen, juMethod }, currentTime: new Date(Date.UTC(1990, month-1, 15, 6, 30)).toISOString() });
      const grid = data.jiuGongGe;
      assert.deepEqual(grid, baseChart.jiuGongGe);
      assert.equal(data.isYangDun, month === 5);
      for (const [i, stem] of [...'戊己庚辛壬癸丁丙乙'].entries()) {
        const palace = (data.juShu + 8 + (month === 5 ? i : -i)) % 9 + 1;
        assert.equal(grid.find(p => p.gong === palace)?.diPan.stem, stem);
      }
      const full = qimen.feipanMode === 'all-fly';
      assert.equal(new Set(grid.map(p => p.tianPan.star).filter(Boolean)).size, qimen.method === 'feipan' ? 9 : 8);
      assert.equal(new Set(grid.map(p => p.renPan.door).filter(Boolean)).size, full ? 9 : 8);
      assert.equal(new Set(grid.map(p => p.shenPan.god).filter(Boolean)).size, full ? 9 : 8);
      if (month === 5 && juMethod === 'zhirun') {
        const { data: record } = await run('minglu', {
          include: { qimenLifetime: true }, qimenMethod: qimen.method, qimenJuMethod: juMethod,
          qimenCenterPalace: qimen.centerPalace, qimenFeipanMode: qimen.feipanMode,
        });
        assert.deepEqual(record.qimenLifetime?.baseChart.jiuGongGe, grid);
      }
    }
  }
});
