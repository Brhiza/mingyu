import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { packRepromptToken } from '../../src/core/compact';
import { generateJinkoujue } from '../../src/systems/jinkoujue/chart';
import { buildHeavenlyPlate, getNoblemanBranch } from '../../src/systems/liuren/plate';
import { loadBrowserStyles, renderBoard } from '../web/render-board';

const profiles = ['standard','user','agent','audit','ultra-compact'] as const;

test('金口诀与六壬两表十日十二时十二地分，贵人起支和所临地盘不能混用', () => {
  const branches = '子丑寅卯辰巳午未申酉戌亥';
  const stems = '甲乙丙丁戊己庚辛壬癸';
  const gods = '贵人 螣蛇 朱雀 六合 勾陈 青龙 天空 白虎 太常 玄武 太阴 天后'.split(' ');
  const home = '丑巳午卯辰寅戌申未子酉亥';
  const direction = (start: number) => '亥子丑寅卯辰'.includes(branches[start]) ? 1 : -1;
  const tables = {
    'jia-wu-geng-chou-wei': ['丑未','子申','亥酉','亥酉','丑未','子申','丑未','午寅','巳卯','巳卯'],
    'jia-yang-wu-geng-niu': ['未丑','申子','酉亥','亥酉','丑未','子申','丑未','寅午','卯巳','巳卯'],
  };
  const count = { same: 0, opposite: 0 };
  for (const guiRenTable of Object.keys(tables) as (keyof typeof tables)[]) {
    for (let d = 0; d < 10; d++) for (let h = 0; h < 12; h++) {
      // 2026-06-09 甲寅，至 18 日均在小满、夏至之间。用各时中点，不跨晚子。
      const customDate = new Date(Date.UTC(2026, 5, 9 + d, 2 * h - 8));
      const dayNight = h >= 3 && h <= 8 ? '昼占' : '夜占';
      const noblemanBranch = tables[guiRenTable][d][dayNight === '昼占' ? 0 : 1];
      assert.equal(getNoblemanBranch(stems[d], dayNight, guiRenTable), noblemanBranch);
      const plate = buildHeavenlyPlate({ monthLeader:'申', divinationBranch:branches[h], noblemanBranch, dayNight });
      const start = branches.indexOf(noblemanBranch);
      const ground = (start + h + 12 - 8) % 12;
      count[direction(start) === direction(ground) ? 'same' : 'opposite']++;
      const dun = (index: number) => stems[(2*d + index) % 10];
      for (let b = 0; b < 12; b++) {
        const c = generateJinkoujue({ customDate, method:'branch', branch:branches[b], guiRenTable });
        const { renYuan, guiShen, jiangShen } = c.positions;
        const general = (8 + b + 12 - h) % 12;
        const god = ((b - start) * direction(start) + 12) % 12;
        const godIndex = branches.indexOf(home[god]);
        assert.deepEqual([c.ganzhi.day[0], c.dayNight, c.noblemanBranch, c.monthLeader], [stems[d], dayNight, noblemanBranch, '申']);
        assert.deepEqual([renYuan.stem, guiShen.god, guiShen.branch, guiShen.stem, jiangShen.branch, jiangShen.stem],
          [dun(b), gods[god], home[god], dun(godIndex), branches[general], dun(general)]);
        assert.deepEqual(plate[b], { under:branches[b], branch:branches[general], god:gods[((b - ground)*direction(ground) + 12)%12] });
        const yin = [b, godIndex, general, b].map(i => i%2);
        const n = yin.reduce((a, b) => a+b, 0);
        const pick = n === 0 ? 1 : n === 1 ? yin.indexOf(1) : n === 3 ? yin.indexOf(0) : 2;
        assert.equal(c.yinYangUse.usePosition, ['人元','贵神','将神','地分'][pick]);
      }
    }
  }
  assert.ok(count.same > 0 && count.opposite > 0);
});

test('四位板面和换派：人元只用干，贵神按本属，四大空亡与旬空分列', async t => {
  const currentTime = '2026-06-15T04:00:00Z';
  const question = '问事业';
  const prompt = { schools:['siwei','fayong','wudong'] };
  const method = 'jinkoujue';
  const result = await calculate(method, { currentTime, question, jinkoujue:{ method:'branch', branch:'午' }, prompt });
  const repromptToken = await packRepromptToken(result);
  for (const promptProfile of profiles) {
    const text = (await reprompt({ repromptToken, currentTime, question, prompt }, { promptProfile })).prompt.text;
    assert.match(text, /自丑顺布至地分午/);
    assert.match(text, /贵神青龙本属寅木，遁干戊属土，四位生克按本属/);
    assert.match(text, /不涉四大空亡\(金空\)/);
    assert.equal((await reprompt({ method, result, currentTime, question, prompt }, { promptProfile })).prompt.text, text);
    const next = await reprompt({ repromptToken, currentTime, question, prompt:{ schools:['fayong'] } }, { promptProfile });
    assert.doesNotMatch(next.prompt.text, /四位生克按本属/);
  }
  loadBrowserStyles(t);
  const { LiurenBoard } = await import('../../src/app/components/boards/traditional/LiurenBoard');
  const board = await renderBoard(LiurenBoard, { method, data:result.data });
  assert.match(board, />壬<\/strong>/);
  assert.doesNotMatch(board, />壬午<\/strong>/);
  assert.match(board, /本属寅木 · 遁干戊土/);
  assert.match(board, /金空 · 将神/);
  const liuren = await calculate('liuren', { currentTime, question });
  assert.match(await renderBoard(LiurenBoard, { method:'liuren', data:liuren.data }), /丑（临地盘亥）·天将顺行/);
  assert.match(liuren.prompt.text, /丑临地盘亥（天将顺行）/);
});

test('终身奇门择流月按所问时间及当地节界切分，甲午遁辛，跨节前后和多段追问不串用', async () => {
  const method = 'qimen-lifetime';
  const currentTime = '2026-02-03T04:00:00Z';
  const birth = {year:1990, month:5, day:15, hour:14, minute:30, second:0, timezone:8};
  const base = { currentTime, birth, gender:'male', stagePolicy:{ model:'decadalGanzhi' } };
  const prompt = { schools:['zhuke','gongwei','geju'] };
  const first = '2026年2月1日事业如何？';
  const result = await calculate(method, { ...base, question:first, prompt });
  assert.match(result.prompt.text, /流月.*\[2026-02-01 00:00:00\+08:00, 2026-02-02 00:00:00\+08:00\) 己丑月·月干己落离九宫/);
  assert.doesNotMatch(result.prompt.text, /流月.*庚寅月/);
  const repromptToken = await packRepromptToken(result);
  const question = '明天事业如何？';
  for (const promptProfile of profiles) {
    const next = { currentTime, question, prompt:{ schools:['geju'] } };
    const text = (await reprompt({ repromptToken, ...next }, { promptProfile })).prompt.text;
    assert.match(text, /流月.*\[2026-02-04 00:00:00\+08:00, 2026-02-04 04:02:08\+08:00\) 己丑月.*\[2026-02-04 04:02:08\+08:00, 2026-02-05 00:00:00\+08:00\) 庚寅月/);
    assert.equal(text, (await reprompt({ method, result, ...next }, { promptProfile })).prompt.text);
    assert.equal(text, (await calculate(method, { ...base, ...next }, { promptProfile })).prompt.text);
  }
  const get = async (question:string) => (await reprompt({ repromptToken, currentTime, question, prompt })).prompt.text;
  assert.match(await get('2026年2月3日、2月8日事业比较'), /流月.*\[2026-02-03 00:00:00\+08:00, 2026-02-04 00:00:00\+08:00\) 己丑月.*\[2026-02-08 00:00:00\+08:00, 2026-02-09 00:00:00\+08:00\) 庚寅月/);
  assert.match(await get('2026年6月9日事业'), /流月.*甲午月·月干甲遁辛/);
  const la = await calculate(method, { ...base, birth:{ ...birth, timezone:-7, timeZoneId:'America/Los_Angeles' }, question:'2026年2月3日事业', prompt });
  assert.match(la.prompt.text, /流月.*2026-02-03 12:02:08-08:00\) 己丑月.*\[2026-02-03 12:02:08-08:00, 2026-02-04 00:00:00-08:00\) 庚寅月/);
});
