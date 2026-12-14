import assert from 'node:assert/strict';
import test from 'node:test';
import { methodExamples } from '../../scripts/method-examples.mjs';
import { calculate, reprompt } from '../../src/core';
import { type Method } from '../../src/method-meta';
import { schoolGroups } from '../../src/prompt/schools';
import { calculateBaziPillars } from '../../src/systems/bazi/pillars';
import { determineUsefulGod } from '../../src/systems/bazi/useful-god';
import { evaluateBaziSchoolAlgorithms } from '../../src/systems/bazi/school-algorithms';
import { castleGate } from '../../src/systems/xuankong/castle-gate';

const question = '核对原局和流派依据';
const currentTime = '2026-11-16T07:10:00Z';
const exact = (year: number, month: number, day: number, hour: number, minute = 0) => ({
  year, month, day, timezone: 8, clock: { kind: 'exact' as const, hour, minute, second: 0 },
});

test('480 盘逐柱校验主宾开库，损根或透干不能写成刑冲得财官，反制须明确克向', async () => {
  const labels = { year: '年', month: '月', day: '日', hour: '时' };
  const seen = new Set<string>();
  let controls = 0;
  for (let i = 0; i < 480; i++) {
    const birth = exact(1988 + Math.floor(i / 24), 1 + i % 12, 1 + i * 19 % 27, (i * 3 + 4) % 24, 38);
    const c = await calculateBaziPillars(birth);
    const usefulGod = determineUsefulGod(c);
    const [m] = evaluateBaziSchoolAlgorithms({ ...c, usefulGod }, ['mangpai']);
    const work = m!.findings[3]!;
    let hostHits = 0;
    for (const entry of usefulGod.storehouseProfile?.entries ?? []) {
      const { position, tenGodRole, openState } = entry;
      const host = position === 'day' || position === 'hour';
      const prefix = labels[position] + '支' + c.pillars[position].zhi + '(' + (host ? '主位' : '宾位');
      const line = work.split(/[、；]/u).find(x => x.includes(prefix));
      assert.ok(line, prefix + work);
      seen.add(openState);
      if (host && openState === '刑冲开库' && (tenGodRole === '财库' || tenGodRole === '官杀库')) hostHits++;
      if (openState !== '刑冲开库') assert.ok(line.includes(openState === '闭库待开' ? '闭藏' : openState));
    }
    assert.equal(work.match(/开库得财官候选/gu)?.length ?? 0, hostHits);
    if (!hostHits) assert.doesNotMatch(m!.structuredVerdict!.stance, /主位开财官库/);
    if (m!.structuredVerdict!.favorableSignals.includes('合用收宾/自合得用')) assert.match(work, /主位合取|主位自合/);
    for (const r of c.natalFacts.relations.filter(r => r.name === '天干相冲')) {
      const g = r.positions.find(p => p === 'year' || p === 'month');
      const h = r.positions.find(p => p === 'day' || p === 'hour');
      if (!g || !h) continue;
      const guest = c.pillars[g].gan, host = c.pillars[h].gan;
      const reverse = ['庚甲', '辛乙', '壬丙', '癸丁'].includes(guest + host);
      assert.ok(m!.findings[2]!.includes(reverse ? `宾${guest}克主${host}` : `主${host}克宾${guest}`));
      controls++;
    }
  }
  assert.deepEqual(seen, new Set(['闭库待开', '透干自开', '刑冲开库', '过冲损根', '冲墓损根']));
  assert.ok(controls > 0);
});

test('甲辰正月初一从寅宫逆安命顺安身，十二时辰天地人盘各有唯一身宫，未时空宫借化忌', async () => {
  const branches = '子丑寅卯辰巳午未申酉戌亥';
  const conversion = await calculate('calendar', { question, calendar: { kind: 'lunar-conversion', from: 'solar', year: 2024, month: 2, day: 10 } });
  const { model, observatory } = (conversion.data as any).result;
  assert.deepEqual(model.lunar, { year: 2024, month: 1, day: 1, leapMonth: false });
  assert.deepEqual(model.lunar, observatory.lunar);
  for (let h = 0; h < 12; h++) {
    const body = branches[(2 + h) % 12]!;
    const expected = { heaven: branches[(14 - h) % 12], earth: body, human: branches[(16 - h) % 12] };
    for (const [plateType, soul] of Object.entries(expected)) {
      const result = await calculate('ziwei', { question, birth: exact(2024, 2, 10, 2 * h), gender: 'male',
        rules: { plateType }, prompt: { schools: ['sanhe','feixing','sihua','zhongzhou'] } });
      const { natal } = result.data as any;
      assert.equal(natal.soulBranch, soul);
      assert.equal(natal.bodyBranch, body);
      assert.deepEqual(natal.palaces.filter((p: any) => p.isBodyPalace).map((p: any) => p.earthlyBranch), [body]);
      if (h === 7 && plateType === 'heaven') {
        assert.match(result.prompt.text, /身宫同福德在酉（空宫借对宫财帛（太阳庙·化忌、天梁庙），不另计星数）/);
      }
    }
  }
  const instant = await calculate('instant', { question, type: 'ziwei', at: '2024-02-10T05:00:00Z', prompt: { schools: ['sanhe'] } });
  assert.match(instant.prompt.text, /即时紫微·三合：.*命宫在未，空宫借对宫迁移（天同不得、巨门不得）.*身宫同福德在酉（空宫借对宫财帛（太阳庙·化忌/);
  const reverse = await calculate('bazi-reverse', { question, pillars: { year: '甲辰', month: '丙寅', day: '甲辰', hour: '辛未' }, startYear: 2024, endYear: 2024 });
  assert.deepEqual((reverse.data as any).candidates.map((c: any) => [c.start, c.end, c.endExclusive]), [['2024-02-10T13:00:00+08:00', '2024-02-10T15:00:00+08:00', true]]);
});

test('九运二十四向逐一独算城门，建运交界、坐度交界与两命卦分别列证', async () => {
  const rings = ['壬子癸','丑艮寅','甲卯乙','辰巽巳','丙午丁','未坤申','庚酉辛','戌乾亥'];
  const palace = [1,8,3,4,9,2,7,6];
  for (let yun = 1; yun <= 9; yun++) for (const [i,ring] of rings.entries()) for (const [yuan,facing] of [...ring].entries()) {
    const { candidates } = castleGate(yun, facing);
    assert.deepEqual(new Set(candidates.map(x => x.role)), new Set(['正城门','副城门']));
    for (const [side, gate] of candidates.entries()) {
      const idx = (i + (side ? 1 : 7)) % 8;
      const gong = palace[idx]!;
      const step = (gong + 4) % 9;
      const star = (yun + step - 1) % 9 + 1;
      const ref = rings[palace.indexOf(star === 5 ? yun : star)]![yuan]!;
      const forward = '甲庚丙壬乾坤艮巽寅申巳亥'.includes(ref);
      assert.equal(gate.mountain, rings[idx]![yuan]);
      assert.equal(gate.yunStar, star);
      assert.equal(gate.evidence.referenceMountain, ref);
      assert.equal(gate.arrivalStar, (star + (forward ? step : -step) + 8) % 9 + 1);
      assert.equal(gate.classification === '真城门候选', gate.arrivalStar === yun);
    }
  }
  const inputs = { question, orientation: { kind: 'degree', degree: 22.5, uncertaintyDegrees: 1, reading: 'sit' }, construction: { year: 2024 },
    flow: { kind: 'date', year: 2026, month: 2, day: 2, hour: 9 } };
  const x = await calculate('xuankong', { ...inputs, prompt: { schools: ['wuchang','shenshi'] } });
  assert.equal((x.data as any).charts.length, 4);
  assert.equal(x.prompt.text.match(/候选盘\d（[^）]+）：城门诀/gu)?.length, 4);
  assert.match(x.prompt.text, /候选盘1：下元8运 癸山丁向（下卦·误差候选）/);
  assert.match(x.prompt.text, /运星7参辛山逆飞到8.*运星5参寅山顺飞到2/);
  const r = await calculate('residential', { ...inputs, person: { kind: 'birth', year: 1988, gender: 'male' }, prompt: { schools: ['hecan'] } });
  assert.equal((r.data as any).links.length, 8);
  for (const person of ['1987年巽命','1988年震命']) for (const yun of [8,9]) for (const sit of ['癸','丑']) {
    assert.ok(r.prompt.text.includes(`${person}×${yun}运${sit}山`));
  }
});

test('姓名上下文读音与原始查字分离，民俗命中列出同日两套评分', async () => {
  const query = await calculate('character-query', { question, query: { kind: 'text', text: '曾长乐' } });
  assert.equal((query.data as any).result.characters[0].detail.pinyin, 'céng、zēng');
  const name = await calculate('chinese-name', { question, fullName: '曾长乐', surnameLength: 1, preferredElements: ['木'], prompt: { schools: ['yinxingyi','mingli'] } });
  assert.match(name.prompt.text, /曾（zēng，平，上下）→长（cháng，平；zhǎng，仄，独体）/);
  assert.match(name.prompt.text, /逐字五行曾金、长火、乐火。用户目标木/);
  assert.match(name.prompt.text, /平仄组合按首读暂计/);
  const a = await calculate('almanac', { question, topic: 'move', startDate: '2026-06-15', endDate: '2026-06-17',
    prompt: { schools: ['tongshu','xiejibianfang'] } });
  assert.match(a.prompt.text, /2026-06-17三娘煞 次选\(52\)→次选\(81\)/);
  const follow = await reprompt({ method: 'almanac', result: a, question, prompt: { schools: ['xiejibianfang'], dates: ['2026-06-15'] } });
  assert.doesNotMatch(follow.prompt.text, /2026-06-17三娘煞/);
});

test('A 组十三入口从原盘切换多派，五档均保留所选实际证据与标签，原盘不改', async () => {
  const markers: Partial<Record<Method, string>> = {
    bazi: '做功方式与墓库', 'bazi-synastry': '做功方式与墓库', ziwei: '身宫同', 'ziwei-synastry': '三方四正主星',
    'bazi-ziwei': '做功方式与墓库', instant: '即时紫微·三合', 'chinese-name': '曾（zēng，平',
    'chinese-naming': '逐字五行', almanac: '2026-06-17三娘煞', fortune: '个人岁运：日主',
    residential: '人宅同吉方与飞星对照', xuankong: '城门诀', bazhai: '命卦坎',
  };
  for (const [id, marker] of Object.entries(markers)) {
    const method = id as Method;
    const input = { ...methodExamples[method], currentTime, question, ...(method === 'chinese-name' ? { fullName: '曾长乐', surnameLength: 1 } : {}) };
    const result = await calculate(method, input);
    const original = JSON.stringify(result.data);
    const groups = schoolGroups(method);
    const prompt = Object.fromEntries(groups.map(g => [g.field, g.options.map(o => o.id).reverse()]));
    if (method === 'instant') prompt.schools = ['feixing', 'sanhe', 'tiaohou', 'ziping'];
    for (const promptProfile of ['standard', 'audit', 'user', 'ultra-compact', 'agent'] as const) {
      let guard = '';
      const follow = await reprompt({ method, result, question, prompt }, { promptProfile, onAgentGuardrails: text => { guard = text; } });
      const all = follow.prompt.text + '\n' + guard;
      assert.ok(all.includes(marker), method + promptProfile + marker);
      for (const g of groups) for (const opt of g.options) if (prompt[g.field]!.includes(opt.id)) {
        assert.ok(all.includes(opt.label), method + promptProfile + opt.label);
      }
      assert.doesNotMatch(all, /undefined|NaN|\[object Object\]/);
      assert.equal(JSON.stringify(result.data), original);
    }
  }
});

test('调候逐干核查，专旺不强套普通格分，金神格火制独立于从势', async () => {
  const ask = async (birth: ReturnType<typeof exact>, special = false) => (await calculate('bazi', {
    question, birth, ...(special ? { rules: { patternMode: 'special-first' } } : {}), prompt: { schools: ['tiaohou', 'ziping', 'geju'] },
  })).prompt.text;
  // 癸亥 乙卯 壬子 辛丑，丑藏己土，原局无戊。卯月壬水取戊、辛、庚，不能用己替戊。
  const missing = await ask(exact(1983, 3, 25, 2, 20));
  assert.match(missing, /原局见土但未见所列戊，同五行异干不代取/);
  assert.match(missing, /候选逐干核对：戊不见，辛时干见、时支藏，庚不见/);
  assert.doesNotMatch(missing, /原局已得土调候/);
  // 辛巳 辛卯 壬申 辛丑，巳申皆藏戊，但月干和时干只见辛。
  const hidden = await ask(exact(2001, 3, 10, 2, 20));
  assert.match(hidden, /戊年支藏、日支藏/);
  assert.match(hidden, /调候首选「土」仅支藏/);
  const special = await ask(exact(2009, 7, 22, 1, 20));
  assert.match(special, /专旺格：特殊格暂不套用普通调候/);
  assert.doesNotMatch(special, /调候分\d+|调候主药与扶抑喜忌冲突|调候派-分|原局已见调候首选/);
  const external = await ask(exact(2020, 5, 6, 2), true);
  assert.match(external, /金神格（外格火制）/);
  assert.doesNotMatch(external, /特殊格顺势（金神格|金神格（顺势特殊格）/);
});
