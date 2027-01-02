import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { resolveLiurenLessonChart } from '../../src/systems/liuren/chart';
import { buildHeavenlyPlate, describeRelation, getDayStemResidence, getNoblemanBranch, placeLiurenXunStems } from '../../src/systems/liuren/plate';
import { LIUREN_BIFA_SCOPE, matchLiurenBifaRules } from '../../src/systems/liuren/bifa-rules';
import type { LiurenData, LiurenShehaiMode } from '../../src/systems/liuren/types';

const branches = '子丑寅卯辰巳午未申酉戌亥';
const stems = '甲乙丙丁戊己庚辛壬癸';
const days = Array.from({ length: 60 }, (_, n) => stems[n % 10] + branches[n % 12]);
const tables = ['jia-wu-geng-chou-wei', 'jia-yang-wu-geng-niu'] as const;
function makeChart(day: string, shift: number, night = false, alternate = false, shehaiMode: LiurenShehaiMode = 'depth'): LiurenData {
  const [dayStem, dayBranch] = day;
  const start = 10 - Math.floor(days.indexOf(day) / 10) * 2;
  const xunKong = [branches[start], branches[start + 1]];
  const dayStemResidence = getDayStemResidence(dayStem);
  const hourBranch = night ? '子' : '午';
  const dayNight = night ? '夜占' : '昼占';
  const guiRenTable = tables[Number(alternate)];
  const monthLeader = branches[(branches.indexOf(hourBranch) + shift) % 12];
  const noblemanBranch = getNoblemanBranch(dayStem, dayNight, guiRenTable);
  const heavenlyPlate = placeLiurenXunStems(buildHeavenlyPlate({
    monthLeader, divinationBranch: hourBranch, noblemanBranch, dayNight,
  }), day);
  const { fourLessons, transmissionBranches, initialResult } = resolveLiurenLessonChart({
    dayStem, dayBranch, dayStemResidence, heavenlyPlate, hourBranch, shehaiMode,
  }, xunKong);
  const threeTransmissions = transmissionBranches.map((branch, idx) => ({
    ...heavenlyPlate.find(p => p.branch === branch)!,
    stage: (['初传', '中传', '末传'] as const)[idx], note: '',
    relation: describeRelation(branch, transmissionBranches[idx - 1] ?? dayStem),
  }));
  return {
    ganzhi: { day, year: '', month: '', hour: '' }, timestamp: 0, monthLeader, divinationBranch: hourBranch,
    noblemanBranch, dayNight, guiRenTable, dayStemResidence, heavenlyPlate, fourLessons, threeTransmissions, xunKong,
    transmissionRule: initialResult.rule, patternTags: initialResult.subPattern ? [initialResult.subPattern] : [],
  };
}

// 以甲子序、月将相对位移和实取三传独立求选条。五行按木火土金水编码，合害用支序和，
// 天将按贵人序数独立排顺逆，不依赖生产环境的五行、长生、六合害、三合、贵人、天将表。
function expected(day: string, shift: number, night: boolean, alt: boolean, chart: LiurenData) {
  const n = days.indexOf(day);
  const stem = n % 10, branch = n % 12;
  const home = [2, 4, 5, 7, 5, 7, 8, 10, 11, 1][stem];
  const above = (p: number) => (p + shift) % 12, below = (p: number) => (p + 12 - shift) % 12;
  const [a, b] = [above(home), above(branch)];
  const [x, y, z] = chart.threeTransmissions.map(t => branches.indexOf(t.branch));
  const noble = (alt ? ['未申酉亥丑子丑寅卯巳', '丑子亥酉未申未午巳卯'] :
    ['丑子亥亥丑子丑午巳巳', '未申酉酉未申未寅卯卯'])[Number(night)][stem];
  const pos = branches.indexOf(noble);
  const direction = below(pos) >= 5 && below(pos) <= 10 ? -1 : 1;
  const general = (p: number) => (12 + (p - pos) * direction) % 12;
  const names = ['贵人', '螣蛇', '朱雀', '六合', '勾陈', '青龙', '天空', '白虎', '太常', '玄武', '太阴', '天后'];
  assert.equal(chart.noblemanBranch, noble);
  for (const item of chart.heavenlyPlate) {
    const p = above(branches.indexOf(item.under));
    assert.equal(item.branch, branches[p]);
    assert.equal(item.god, names[general(p)]);
    assert.equal((item as typeof item & {isVoid: boolean}).isVoid, chart.xunKong!.includes(item.branch));
  }
  const el = (p: number) => [4, 2, 0, 0, 2, 1, 1, 2, 3, 3, 2, 4][p];
  const [s, d] = [Math.floor(stem / 2), el(branch)];
  const [u, v, i, j, k] = [a, b, x, y, z].map(el);
  const gen = [2, 1, 1, 0, 2, 0, 2, 3, 2, 4, 3, 4][general(x)];
  const grows = (p: number) => (p + 1) % 5, harms = (p: number) => (p + 2) % 5;
  const lu = [2, 3, 5, 6, 5, 6, 8, 9, 11, 0][stem];
  const peak = (e: number) => [3, 6, 0, 9, 0][e];
  const tomb = (e: number) => [7, 10, 4, 1, 4][e];
  const decay = (e: number) => [0, 3, 9, 6, 9][e];
  const union = (new Set([x, y, z]).size === 3 && x % 4 === y % 4 && y % 4 === z % 4)
    ? [4, 3, 1, 0][x % 4] : -1;
  const pair = (sum: number) => (a + b) % 12 === sum ||
    ((a + home) % 12 === sum && (b + branch) % 12 === sum) ||
    ((a + branch) % 12 === sum && (b + home) % 12 === sum);
  const chain = (diff: number) => [i, j, k].map(e => (s - e + 5) % 5).join('') === diff.toString()
    || [k, j, i].map(e => (s - e + 5) % 5).join('') === diff.toString();
  const stolen = x === a && harms(s) === i || [a, branch, b].some(p => x === above(p) && harms(el(p)) === i);
  const sameOrSwapped = (p: number, q: number, left: number, right: number) =>
    (p === left && q === right) || (p === right && q === left);
  const rules: Record<number, boolean> = {
    7: stem % 2 === 1 && a === lu, 8: b === lu,
    22: pair(1), 23: x === b && z === a && x !== z, 24: x === a && z === b && x !== z,
    27: union === harms(s) && grows(union) === u,
    31: chain(321), 32: chain(142),
    35: sameOrSwapped(u, v, grows(s), grows(d)), 36: a === decay(s) && b === decay(d),
    37: grows(k) === i && [grows(i), harms(i), (i + 3) % 5].includes(s),
    51: shift === 11 && x === 10, 52: shift === 2, 53: stem === 2 && shift === 5 && general(10) === 1,
    59: a === x && x === tomb(s) && x === [4, 1, 10, 7][branch % 4],
    61: general(a) === 7 && a === tomb(s), 62: general(b) === 7 && [tomb(s), tomb(d)].includes(b) && b !== branches.indexOf(chart.monthLeader),
    63: harms(u) === s && harms(v) === d, 70: harms(v) === s && harms(el(above(b))) === s,
    73: stolen && harms(el(above(x))) === i, 76: pair(7),
    77: sameOrSwapped(grows(u), grows(v), s, d),
    78: (a === peak(s) && b === peak(d)) || (shift === 7 && (day === '甲申' || day === '庚寅')),
    85: harms(el(below(x))) === i && harms(gen) === i,
    86: (general(x) !== 9 && harms(i) === gen) ||
      (harms(s) === u && harms(d) === v && [x, y, z].every(p => harms(el(below(p))) === el(p))),
    87: sameOrSwapped(below(home), below(branch), tomb(s), tomb(d)),
    88: sameOrSwapped(a, b, tomb(s), tomb(d)),
  };
  // 第二条路径只用数表与模运算。按夏历 2026 年、明确女命与下一时支、旬首索引推导，
  // 不从生产函数读取节气、年命、旬遁、生死气、卦局、十二运或支将表。
  const trueVoid = (p: number) => (p + 12 - (n - n % 10) % 12) % 12 >= 10;
  const hole = (p: number) => trueVoid(p) || trueVoid(below(p));
  const year = branch, month = (13 - branches.indexOf(chart.monthLeader)) % 12;
  const energy = (month + 10) % 12, death = (month + 4) % 12;
  const birthYear = 1990 + (shift + n) % 12;
  const nat = (birthYear - 4) % 12, annual = (8 + 60 - (2026 - birthYear)) % 12;
  const seq = [x, y, z], sides = [a, b], lessons = [a, above(a), b, above(b)];
  const visible = [...seq, a, b, above(nat), above(annual)], sites = [home, nat, annual];
  const head = n - n % 10, tail = (head + 9) % 12, ding = (head + 3) % 12;
  const hidden = (p: number) => (p + 60 - head) % 12;
  const gEl = (p: number) => [2, 1, 1, 0, 2, 0, 2, 3, 2, 4, 3, 4][general(p)];
  const tiger = (pos + 12 + direction * 7) % 12, black = (pos + 12 + direction * 9) % 12;
  const yang = branches.indexOf((alt ? '未申酉亥丑子丑寅卯巳' : '丑子亥亥丑子丑午巳巳')[stem]);
  const yin = branches.indexOf((alt ? '丑子亥酉未申未午巳卯' : '未申酉酉未申未寅卯卯')[stem]);
  const nobles = [yang, yin];
  const decayAt = (e: number) => (tomb(e) + 11) % 12, startAt = (e: number) => (tomb(e) + 4) % 12;
  const isTrio = (a: number, b: number, c: number) => [a, b, c].every(p => seq.includes(p));
  const seasonal = [isTrio(2, 3, 4),isTrio(5, 6, 7),false,isTrio(8,9,10),isTrio(11,0,1)].indexOf(true);
  const comp = union >= 0 ? union : seasonal >= 0 ? seasonal : i === j && j === k ? i : -1;
  const ghost = (e: number) => e >= 0 && harms(e) === s;
  const controls = (p: number, q: number) => harms(el(p)) === el(q);
  const income = (p: number) => grows(el(p)) === s;
  const owns = (e: number) => harms(s) === e;
  const cost = (p: number) => grows(s) === el(p) || ghost(el(p));
  const bracket = (p: number) => below(x) === (p + 1) % 12 && below(z) === (p + 11) % 12;
  const six = (offset: number) => {
    const distinct = new Set([...seq, ...lessons]);
    return [...distinct].every(p => p % 2 === offset) && (distinct.size === 6 ||
      distinct.size === 5 && [above(nat), above(annual)].some(p => !distinct.has(p) && p % 2 === offset));
  };
  const salary = [2, 3, 5, 6, 5, 6, 8, 9, 11, 0][stem], horse = [2,11,8,5][branch % 4];
  const trio = (values: number[]) => ['0,4,6','1,2,3'].includes(values.slice().sort((a,b) => a-b).join(','));
  const exists = (p: number) => visible.includes(p);
  const active = seq.filter(p => !hole(p));
  const seed = [9,0,0,3,6][s];
  const cn = [3,6,0,9,0][union];
  const between = (f: (e: number) => number) => sameOrSwapped(a, b, f(s), f(d));
  const positions = [a, b, x, y, z];
  const virtue = [2,8,5,11,5,2,8,5,11,5][stem];
  const thwarted = seq.some(p=>ghost(el(p))) && sides.some(p=>el(p)===grows(s) &&
    (hole(p) || controls(below(p),p) || grows(el(below(p))) === el(p)));
  const tax = (p: number) => !hole(p) && cost(p);
  Object.assign(rules, {
    1: bracket(home) || bracket(branch) || shift===0 && [...nobles,lu].some(p=>sameOrSwapped(home,branch,(p+11)%12,(p+1)%12)),
    2: sameOrSwapped(a, b, head % 12, tail) || new Set(seq).size === 3 && seq.every(p=>lessons.includes(p)),
    3: sites.includes(below(night ? yang : yin)) || x===virtue && below(x)===11 || shift===6 && sites.some(p=>p===1||p===7),
    4: ghost(el(tiger)) && sites.includes(below(tiger)),
    5: six(0), 6: six(1),
    9: seq.every(p => cost(p) || hole(p) || controls(below(p), p) && harms(gEl(p)) === el(p)) &&
      (sides.some(p => income(p) && !hole(p)) || income(below(home)) && !trueVoid(below(home))) ||
      a === tomb(s) && a === branches.indexOf(chart.monthLeader),
    10: x === 3 && ([8,10].includes(below(x)) && trueVoid(3) || below(x) === 8 && trueVoid(8)),
    11: ghost(comp) && (sides.some(p => harms(el(p)) === comp) || u === grows(comp) ||
      seq.every(p => gEl(p) === grows(comp)) || a===virtue && general(a)===0 && rules[85] && y===tomb(i) && controls(z,x))
      || ghost(i) && grows(i) === k || comp >= 0 && seq.every(p=>ghost(gEl(p))) && (comp===grows(s) || grows(comp)===s),
    12: ghost(u) && controls(branch, a),
    13: ghost(comp) && comp === el(month),
    14: owns(comp) && [el(month), grows(el(month))].includes(comp) || a !== b && sides.every(p => owns(el(p)) && trueVoid(p)),
    15: u === grows(s) && (general(a) === 9 || gEl(a) === grows(u)),
    16: general(a) === 6 && (trueVoid(a) || grows(s) === u) || /^遥克/.test(chart.transmissionRule!) && (hole(x) || general(x) === 6),
    17: !active.length && (x+1)%12===y && (x+2)%12===z,
    18: !active.length && (x+11)%12===y && (x+10)%12===z,
    19: s >= 2 && energy === seed, 20: s >= 2 && death === seed,
    21: (a+branch)%12 === 1 && (b+home)%12 === 1,
    25: s===3 && exists(ding), 26: s===4 && exists(ding),
    27: owns(comp) && [u,v].includes(grows(comp)) || owns(u) && hidden(a)<10 && ghost(Math.floor(hidden(a)/2)),
    28: ghost(union) && active.length === 1 && owns(el(active[0])) || comp===grows(s) && owns(u),
    29: comp>=0 && grows(comp)===s && (grows(d)===comp || harms(comp)===d),
    30: comp>=0 && grows(comp)===d && (grows(s)===comp || harms(comp)===s),
    33: sameOrSwapped(x,z,startAt(s),tomb(s)),
    34: ghost(i) && (x+6)%12===z && harms(k)===i && z===startAt(s) || i===grows(s) && j===grows(i) && k===grows(j) && ghost(k),
    38: x===tail && below(x)===head%12 || [black,below(black)].includes(head%12),
    39: below(black)===branches.indexOf(chart.monthLeader),
    40: sameOrSwapped(general(a),general(b),3,11), 41: a===horse && b===lu,
    42: trio(seq.map(hidden)) || trio(seq.map(p => (2*stem+p)%10)),
    43: (x+y)%12===7 && nobles.includes(y) || stem===0 && a===7 && night && general(a)===0 && (x+a)%12===7,
    44: nobles.every(p=>seq.includes(p)) && ([...lessons,...seq].filter(p=>nobles.includes(p)).length>=5 || seq.every(p=>nobles.includes(p))),
    45: nobles.some(p=>exists(p) && shift!==0 && nobles.includes(below(p))) || sameOrSwapped(a,b,yang,yin),
    46: (below(yang)+3)%12<6 && (below(yin)+3)%12>=6,
    47: [4,10].includes(below(pos)), 48: ghost(el(pos)) && exists(pos),
    49: nobles.every(p=>controls(below(p),p)), 50: nobles.every(hole),
    52: shift===2 || ghost(comp) && below(pos)===2 && exists(pos),
    54: chart.transmissionRule === '昴星法' && stem%2===1 && [...seq,...lessons].includes(tiger),
    55: sameOrSwapped(a,b,(home+1)%12,(branch+1)%12),
    56: a===nat && a===tomb(s),
    57: income(a) && hole(a) && ([b,...seq,above(a),above(b)].some(tax) || grows(v)===d && sides.every(p=>trueVoid(p)&&ghost(el(above(p))))),
    58: owns(i) && controls(below(x),x) && [y,z].every(p=>hole(p)||ghost(el(p))),
    60: b===branches.indexOf(chart.monthLeader),
    64: ghost(v) && harms(u)===d || owns(v) && harms(d)===u,
    65: x===tomb(s) && lessons.includes(x) && x===3*Math.floor(energy/3)+1,
    66: x===tomb(d) && owns(i),
    67: exists(tiger) && hidden(tiger)===3 || trueVoid(salary) && controls(below(salary),salary),
    68: ghost(u) && [b,above(nat),above(annual)].some(p=>controls(p,a)),
    69: exists(tiger) && hidden(tiger)<10 && ghost(Math.floor(hidden(tiger)/2)),
    71: b===(year+11)%12 && [grows(v),harms(v)].includes(d),
    72: sameOrSwapped(a,b,(year+2)%12,(year+10)%12),
    73: rules[73] || rules[63] && ghost(el(below(home))) && controls(below(branch),branch),
    74: !active.length || union>=0 && active.length===1 && general(active[0])===6 || lessons.every(hole),
    75: lessons.every(p=>[4,6,9,11].includes(p)) || sameOrSwapped(a,b,0,3) || sameOrSwapped(a,b,6,9)
      || isTrio(2,5,8) || isTrio(1,7,10),
    79: between(e=>(tomb(e)+1)%12), 80: between(decayAt),
    81: [y,z].includes(tomb(i)), 82: active.length===1 && active[0]===x,
    83: union>=0 && sides.some(p=>(p+cn)%12===1||general(p)===3),
    84: union>=0 && sides.some(p=>p===(cn+6)%12 || (p+cn)%12===7 || p===[3,6,0,9,0][union] && [6,9].includes(p) || p+cn===3),
    89: shift===0 && [ding,horse,(month*2+2)%12].some(exists),
    90: shift===6 && !active.length,
    91: ghost(el(tiger)) && exists(tiger), 92: (income(a)||a===startAt(s)) && general(a)===5 && energy===a,
    94: positions.some(hole) || thwarted, 95: comp>=0,
    100: stem===9 && sameOrSwapped(a,z,4,10) && sameOrSwapped(general(a),general(z),1,7),
  });
  return Object.keys(rules).map(Number).filter(id => rules[id]);
}

test('六壬毕法按 720 课、两套昼夜贵人、两种涉害逐项比对，选条各有正反例', () => {
  const totals = new Map<number, number>();
  let count = 0;
  for (const day of days) for (let shift = 0; shift < 12; shift++) {
    for (const night of [true, false]) for (const alt of [true, false]) for (const mode of ['depth', 'meng-zhong-ji'] as const) {
      const data = makeChart(day, shift, night, alt, mode);
      const n = days.indexOf(day);
      const birthYear = 1990 + (shift + n) % 12;
      // 独立轮换年支、月建与年命以覆盖岁煞、关神、丁马和年命子格。模拟课式，不推实际历史时刻。
      data.ganzhi.month = '甲' + branches[(13 - branches.indexOf(data.monthLeader)) % 12];
      data.ganzhi.year = day;
      data.timestamp = Date.parse('2026-06-11T04:00:00Z');
      const actual = matchLiurenBifaRules(data, `我是女，出生于${birthYear}年，问工作`).map(rule => rule.number);
      assert.deepEqual(actual, expected(day, shift, night, alt, data), [day, shift, night, alt, mode].join('/'));
      for (const id of actual) totals.set(id, (totals.get(id) ?? 0) + 1);
      count++;
    }
  }
  assert.equal(count, 5760);
  assert.equal([...totals.keys()].sort((a, b) => a - b).join('、'), LIUREN_BIFA_SCOPE);
  for (const n of totals.values()) assert.ok(n > 0 && n < count);
});

test('四库本卷九、十辨主格、附例、空亡与取用，原注与正文冲突时以实盘为准', () => {
  function check(day: string, shift: number, id: number, expected: RegExp | false, branches?: string) {
    const data = makeChart(day, shift);
    if (branches) assert.equal(data.threeTransmissions.map(t => t.branch).join(''), branches);
    const matched = matchLiurenBifaRules(data).find(rule => rule.number === id);
    const label = [day, shift, id].join('/');
    if (expected) assert.match(matched?.summary ?? '', expected, label);
    else assert.equal(matched, undefined, label);
  }
  check('乙卯', 11, 7, /卯临干/);
  check('甲子', 0, 7, false);
  check('甲子', 2, 8, /日禄寅临支子/);
  check('乙酉', 0, 22, /天地俱合/);
  check('癸酉', 8, 23, /初传支上巳，末传干上酉/, '巳丑酉');
  check('丁亥', 2, 24, /初传干上酉，末传支上丑/, '酉亥丑');
  check('辛亥', 8, 27, /木局为财.*午鬼克辛/, '未卯亥');
  check('辛丑', 2, 31, /卯生巳生未生辛/, '卯巳未');
  check('丙辰', 5, 32, /寅克未克子克丙/, '寅未子');
  check('丙子', 7, 32, /末至初/, '子未寅');
  check('甲申', 10, 36, /沐浴/);
  check('庚午', 10, 37, false, '寅子戌');
  const alternate = makeChart('庚午', 10, false, false, 'meng-zhong-ji');
  assert.equal(alternate.threeTransmissions.map(t => t.branch).join(''), '午辰寅');
  assert.match(matchLiurenBifaRules(alternate).find(r => r.number === 37)!.summary, /末寅生初午，初克日干/);
  check('壬辰', 11, 51, /发用/);
  check('甲子', 11, 51, false);
  check('丁亥', 2, 52, /未入传/);
  check('丙戌', 5, 53, /丙戌正例/);
  check('丙申', 5, 53, /旁例.*辰空/);
  check('壬申', 5, 59, /辰.*发用/);
  check('壬辰', 5, 59, false, '寅未子');
  check('辛酉', 3, 61, /干墓丑.*旬空/);
  check('乙亥', 8, 62, /干墓未.*克支/);
  check('丁亥', 5, 63, /子克干丁、辰克支亥/);
  check('乙未', 1, 70, /三课申、四课酉皆克日干乙/);
  check('甲戌', 11, 70, /俱空/);
  check('癸巳', 5, 73, /下癸克初午.*亥又克午/);
  check('辛卯', 9, 76, /三传子未子相害/);
  check('辛卯', 1, 77, /互生格/);
  check('甲申', 7, 78, /互旺格/);
  check('甲申', 1, 78, /皆旺格/);
  check('甲子', 8, 85, /初戌.*寅.*六合木/);
  check('丙辰', 8, 86, /初子水克所乘螣蛇火/);
  check('癸酉', 5, 86, /三传日辰内战格/, '未子巳');
  check('壬申', 7, 87, /各坐本墓/);
  check('壬申', 7, 88, false);
  check('壬申', 5, 88, /各乘本墓/);
  check('己未', 9, 88, /干上辰、支上辰/);
  check('戊寅', 2, 88, /互乘墓神格/);
});

test('丙戌日实盘及同盘切换流派始终只引用真实命中的赋条', async () => {
  const currentTime = '2026-01-12T15:30:00+08:00';
  const question = '合作如何';
  const result = await calculate('liuren', { question, currentTime });
  assert.match(result.prompt.text, /第53条两蛇夹墓（丙戌正例/);
  for (const promptProfile of ['standard', 'audit', 'user', 'ultra-compact', 'agent'] as const) {
    const prompt = { schools: ['bifafu' as const], includeClassics: true };
    const direct = await calculate('liuren', { question, currentTime, prompt }, { promptProfile });
    const replay = await reprompt({ method: 'liuren', question, currentTime, result, prompt }, { promptProfile });
    assert.equal(replay.prompt.text, direct.prompt.text);
    assert.match(replay.prompt.text, /第53条两蛇夹墓（丙戌正例/);
    assert.match(replay.prompt.text, /其余未核，不穷百法/);
    assert.doesNotMatch(replay.prompt.text, /多凶危|百法派|第88条干支乘墓|彼求我事支传干/);
    if (promptProfile === 'standard') assert.match(replay.prompt.text, /「两蛇夹墓凶难免。」/);
  }
});

// 外部《大六壬探原》推演篇逐日三传按干上子至亥排序，每旬独立摘要。取证与影印校字见 docs/audit-48/liuren-bifa.md。
test('七百二十课按外部全表逐旬比对，分辨孟仲优先与深浅法的差异课', () => {
  const digests = [
    'ec8e7b6796a8f7297ba7f19bec1fc47a39f05b421faf116f76cac3000b5ceadc',
    'a60518318ee7c32897f4277455b7baf8a432b2139a2646432fd41d3cf59a68d7',
    '901854b1f6c3b3d3b8d9de2d3137ca1b0daba7e1158c8f96c99acc1dd2754595',
    '1f007f1e0993fc37ad3e13828ce96b757ceef4f5bf1bf6b80c7ce42f1d119fa1',
    '765d9e4b013ee4c08fbe2b06d7091c92cfc4430d64e2ff3ae0b7346d11b1684b',
    'de861a2287aec864dc308a55caa94054303e4d1c1f1ae2c3d9982d094b88640c',
  ];
  const buffers = digests.map(() => createHash('sha256'));
  const repaired = new Map([
    ['丁卯午','丑子亥'], ['丁卯未','卯子午'], ['甲申申','寅申寅'], ['甲申酉','戌巳子'],
    ['丁亥寅','午丑申'], ['丁亥卯','未卯亥'], ['戊申寅','寅亥申'], ['戊申卯','丑亥酉'],
  ]);
  const other = new Map<string, string>();
  // 《探原》涉害逐课对勘所述的另一支取法，乙卯亥原注另称取仲，但此课有孟，见下。
  for (const [line, result] of [
    ['甲辰戌 甲申戌 庚午辰 庚寅辰', '戌午寅'], ['甲辰子 甲午子', '戌申午'], ['甲辰未', '寅未子'],
    ['乙卯寅 丁卯巳 己卯巳 辛卯申 癸卯亥', '丑亥酉'], ['乙卯申 丁卯亥 己卯亥 己亥亥 辛卯寅', '未亥卯'],
    ['己丑卯 己酉卯 癸未酉', '巳丑酉'], ['庚辰午 庚午午', '午辰寅'], ['癸酉申', '卯戌巳'],
  ]) for (const key of line.split(' ')) other.set(key, result);
  const marks = new Map<string,string[]>();
  const mzjMarks = new Map<string,string[]>();
  for (const [n, day] of days.entries()) for (const p of branches) {
    const shift = (12 + branches.indexOf(p) - [2,4,5,7,5,7,8,10,11,1][n%10])%12;
    const depth = makeChart(day, shift);
    const alt = makeChart(day, shift, false, false, 'meng-zhong-ji');
    const chain = depth.threeTransmissions.map(t => t.branch).join('');
    assert.equal(depth.fourLessons[0].upper,p);
    buffers[Math.floor(n/10)].update(chain);
    if (repaired.has(day+p)) assert.equal(chain, repaired.get(day+p));
    if (day+p === '乙卯亥') assert.equal(chain, '午丑申');
    assert.equal(alt.threeTransmissions.map(t=>t.branch).join(''), other.get(day+p) ?? chain, day+p);
    for (const tag of depth.patternTags ?? []) marks.set(tag,[...(marks.get(tag) ?? []),day+p]);
    for (const tag of alt.patternTags ?? []) mzjMarks.set(tag,[...(mzjMarks.get(tag) ?? []),day+p]);
  }
  assert.deepEqual(buffers.map(h=>h.digest('hex')),digests);
  // 深浅法不混入孟仲季，故无见机/察微，复等按阳日一二/阴日三四课记缀瑕；见机/察微仅在孟仲季模式产生。
  assert.equal(marks.get('见机'), undefined);
  assert.equal(marks.get('察微'), undefined);
  assert.deepEqual(marks.get('缀瑕'), [
    '戊辰子','戊辰亥','庚午子','乙亥子','丙子子','己卯卯','丁亥卯',
    '戊戌亥','己亥卯','庚戌子','辛亥午','壬子未','壬戌未','癸亥酉',
  ]);
  assert.equal(mzjMarks.get('见机')?.length, 54);
  assert.equal(mzjMarks.get('察微')?.length, 25);
  assert.deepEqual(mzjMarks.get('缀瑕'), ['戊辰子','戊辰亥','戊戌亥']);
});

test('原注实课核地盘引从、空陷与转救，异本不改传', () => {
  const cases: [string,number,number,RegExp,string?,boolean?][] = [
    ['庚辰',5,1,/初寅临酉.*末子临未.*中未冲墓丑/,'寅未子'], ['庚子',2,5,/课传辰午申戌子寅/],
    ['己卯',2,6,/课传亥丑卯酉巳未/], ['丁丑',7,10,/申空.*非朽木/], ['辛亥',5,10,/卯空为朽木/],
    ['壬辰',3,11,/干上寅制鬼/,'戌丑辰'], ['丁未',5,12,/日支未制/], ['乙巳',3,27,/生支上申鬼/,'未戌丑'],
    ['丙申',8,28,/子坐空.*辰旬空.*独存申财/,'子申辰'], ['甲申',4,29,/生干甲.*脱支申/],
    ['戊午',9,34,/受末申冲克/], ['丙寅',3,41,/支驿马申.*干禄巳/],
    ['辛巳',8,42,/五子元建.*甲庚戊/], ['甲申',5,43,/初子与未贵相害/,undefined,true],
    ['丁酉',2,44,/共5见贵/,'酉亥丑'], ['丁丑',2,50,/亥坐空.*酉旬空/],
    ['丁亥',3,54,/冬蛇掩目.*虎视.*寅乘白虎/,'午戌寅',true], ['丙午',9,57,/生俱空/],
    ['戊申',2,58,/初财子坐戌受克/], ['甲子',8,64,/芜淫格/], ['甲午',8,66,/戌作日财发用/],
    ['乙丑',5,68,/酉受丑上午/], ['甲子',4,69,/虎乘庚午/], ['甲辰',7,75,/一字刑/],
    ['戊申',7,80,/互乘对方死/], ['辛未',5,81,/中戌为火墓/], ['甲子',3,82,/中亥旬空、末寅坐空/],
    ['己酉',6,90,/卯旬空、酉坐空/], ['癸丑',3,100,/辰螣蛇受末戌白虎冲/,undefined,true],
  ];
  for (const [day,shift,n,expected,chain,night] of cases) {
    const chart = makeChart(day,shift,night);
    if (chain) assert.equal(chart.threeTransmissions.map(t=>t.branch).join(''),chain,day);
    assert.match(matchLiurenBifaRules(chart).find(t=>t.number===n)?.summary ?? '',expected,day+' '+n);
  }
  assert.ok(!matchLiurenBifaRules(makeChart('甲辰',8)).some(t=>t.number===30));
  assert.ok(matchLiurenBifaRules(makeChart('甲辰',8,false,false,'meng-zhong-ji')).some(t=>t.number===30));
  assert.ok(!matchLiurenBifaRules(makeChart('庚戌',7)).some(t=>t.number===10)); // 卯未发用
});

test('年命只据单一明确的求测人，换题不改三传或继承旧题，另选课体、类神不带毕法结论', async () => {
  const currentTime = '2026-01-12T15:30:00+08:00';
  const prompt = { schools: ['bifafu' as const], includeClassics:true };
  const question = '我是男士，出生于1994年，问工作';
  const result = await calculate('liuren', { question,currentTime,prompt });
  const saved = JSON.stringify(result.data);
  const re = async (q:string) => (await reprompt({ method:'liuren', currentTime, result, question:q, prompt })).prompt.text;
  assert.match(result.prompt.text,/第56条天网自裹（干上墓戌又是本命戌/);
  assert.match(await re('我出生于1995年，问工作'), /年命亥上辰虎冲墓/);
  for (const q of ['问2026年的事情', '他出生于1994年', '朋友出生于1994年', '本人出生于1994年，他出生于1991年',
    '出生于1994年', '代问，出生年：1994年', '【求测背景】性别：女｜出生年：1994年｜所问对象：伴侣对象',
    '【求测背景】性别：男｜出生日期：1990-01-02｜历法：农历｜所问对象：自己',
    '【求测背景】性别：女｜出生年：1990年｜所问对象：自己以外的人',
    '我是男士，出生于1990年2月30，问工作', '我是男士，出生于1990年1月，问工作',
    '想给姐姐问事业。\n【求测背景】性别：女｜出生年：1990年', '伴侣资料｜性别：女｜出生年：1990年',
    '家人背景\n性别：男｜出生日期：1985-03-10', '他的问题\n性别：男｜出生年：1985年',
    '我出生于2040年', '我出生于1994年2月30日', '本人出生于1994年，我跟女朋友1996年生，问我们俩']) {
    const text = await re(q);
    assert.doesNotMatch(text, /第56条天网自裹|本命落位|男命行年|女命行年/u, q);
    assert.match(text,/年命未取|主体未明/u);
  }
  assert.match(await re('问工作\n【求测背景】性别：女｜出生年：1994年｜所问对象：自己'), /女命行年/u);
  assert.match(await re('问工作\n【求测背景】性别：女｜出生年：1994年'), /女命行年/u);
  assert.match(await re('我出生于1994年，问工作'), /行年性别未定/u);
  assert.doesNotMatch(await re('我出生于1994年1月1日，问工作'), /第56条天网自裹/);
  assert.match(await re('问工作\n【求测背景】出生日期：1994-01-01｜所问对象：自己'), /癸酉（虚岁/u);
  for (const school of ['keti','leishen'] as const) {
    const swapped = await reprompt({method:'liuren',currentTime,result,question,prompt:{schools:[school],includeClassics:true}});
    assert.doesNotMatch(swapped.prompt.text,/第\d+条两蛇夹墓|两蛇夹墓凶难免|逐类核空|第56条天网自裹/);
  }
  assert.equal(await re(question), result.prompt.text);
  assert.equal(JSON.stringify(result.data), saved);
});

test('涉害正确副课名用于点盘及范围追问，旧标签和错传均拒绝', async () => {
  const currentTime = '2024-01-04T00:00:00+08:00';
  const question = '问事业';
  for (const extra of [{}, { range: { start:currentTime,end:'2024-01-04T00:02:00+08:00' } }]) {
    const result = await calculate('liuren',{ currentTime, question, liuren: { shehaiMode: 'meng-zhong-ji' }, ...extra });
    const chart = result.data.branches?.[0].data ?? result.data;
    assert.equal(chart.patternTags[2],'察微');
    const replay = () => reprompt({method:'liuren',currentTime,result,question});
    assert.equal((await replay()).prompt.text,result.prompt.text);
    chart.patternTags[2]='缀瑕';
    await assert.rejects(replay(),/不一致/);
    chart.patternTags[2]='见机';
    await assert.rejects(replay(),/不一致/);
    chart.patternTags[2]='察微';
    chart.threeTransmissions[0].branch='酉';
    await assert.rejects(replay(),/不一致/);
  }
  const depthResult = await calculate('liuren',{ currentTime, question });
  assert.equal(depthResult.data.patternTags[2],'传不逢空');
  assert.ok(!depthResult.data.patternTags.includes('察微'));
});

test('卷九回还、斗鬼与德入天门，各取旁格条件而不倒推主格', () => {
  const inspect = (day: string, steps: number, id: number) =>
    matchLiurenBifaRules(makeChart(day, steps)).find(m => m.number === id)?.summary ?? '';
  assert.match(inspect('辛亥', 11, 2), /传戌酉申皆在四课酉申戌酉内/u);
  assert.doesNotMatch(inspect('辛亥', 0, 2), /回还格/u);
  assert.match(inspect('丁卯', 6, 3), /斗鬼相加格，日干未上见丑/u);
  assert.doesNotMatch(inspect('丁卯', 5, 3), /斗鬼相加格/u);
  assert.match(inspect('辛未', 6, 3), /日德巳临亥发用.*坐空/u);
  assert.doesNotMatch(inspect('辛未', 7, 3), /德入天门格/u);
});

test('十一条原注贵德、脱气和将生传的转救须跟随实际天将，不按日名硬套', () => {
  const inspect = (day: string, night: boolean, other = false) =>
    matchLiurenBifaRules(makeChart(day, 4, night, other)).find(m => m.number === 11)?.summary ?? '';
  // 乙丑、乙巳干上申，夜贵申，酉加巳发用，巳火与蛇火夹酉，丑墓巳克。
  for (const day of ['乙丑', '乙巳']) {
    assert.match(inspect(day, true), /贵德临身格.*申日德乘贵人.*巳与螣蛇夹克，中丑墓之，末巳克之/u);
    assert.doesNotMatch(inspect(day, false), /贵德临身格/u);
    assert.doesNotMatch(inspect(day, true, true), /贵德临身格/u);
    assert.match(inspect(day, false, true), /贵德临身格/u);
  }
  // 壬子夜将勾常贵三土克水，木局反制土。白天将换，故不能沿用夜将说明。
  assert.match(inspect('壬子', true), /脱气为救格，未亥卯成木局.*勾陈、太常、贵人.*须折看/u);
  assert.doesNotMatch(inspect('壬子', false), /脱气为救格/u);
  assert.match(inspect('癸酉', false), /传鬼为生旁格，勾陈、太常、贵人将克日，转生酉丑巳之金局再生癸/u);
});

test('九十四条见救不救辨坐克与贪生，九十五条按五类查泄局转生', () => {
  const inspect = (day: string, steps: number, id: number) =>
    matchLiurenBifaRules(makeChart(day, steps)).find(m => m.number === id)?.summary ?? '';
  assert.match(inspect('甲子', 3, 94), /干上巳可制传鬼申，却临寅贪生/u);
  assert.match(inspect('甲子', 6, 94), /支上午可制传鬼申，却临子坐克/u);
  assert.doesNotMatch(inspect('乙丑', 4, 94), /见救不救/u);
  for (const [day, steps, channel] of [
    ['辛未', 8, '午官鬼泄局转生父母'], ['戊寅', 8, '丑兄弟泄局转生子孙'],
    ['己巳', 4, '亥妻财泄局转生官鬼'], ['乙丑', 8, '子父母泄局转生兄弟'],
    ['丙寅', 8, '丑子孙泄局转生妻财'],
  ] as const) assert.ok(inspect(day, steps, 95).includes('干上' + channel), day);
  assert.match(inspect('丙寅', 8, 95), /支上戌子孙泄局转生妻财（旬空，不作实救）/u);
});

test('乙丑日午将加寅切贵人表只变将证，原盘换派不挪用贵德条件', async () => {
  const currentTime = '2026-08-19T04:00:00+08:00';
  const question = '问事业';
  const prompt = { schools: ['bifafu'] };
  const first = await calculate('liuren', { currentTime, question, prompt });
  const other = await calculate('liuren', { currentTime, question, prompt, liuren: { guiRenTable: 'jia-yang-wu-geng-niu' } });
  for (const result of [first, other]) {
    const chart = result.data as LiurenData;
    assert.deepEqual([chart.ganzhi.day, chart.monthLeader, chart.divinationBranch, chart.dayNight], ['乙丑', '午', '寅', '夜占']);
    assert.equal(chart.threeTransmissions.map(t => t.branch).join(''), '酉丑巳');
    const snapshot = JSON.stringify(chart);
    const leishen = await reprompt({ method: 'liuren', currentTime, result, question, prompt: { schools: ['leishen'] } });
    assert.doesNotMatch(leishen.prompt.text, /贵德临身格/u);
    const restore = await reprompt({ method: 'liuren', currentTime, result, question, prompt });
    assert.equal(restore.prompt.text, result.prompt.text);
    assert.equal(JSON.stringify(result.data), snapshot);
  }
  assert.match(first.prompt.text, /贵德临身格/u);
  assert.doesNotMatch(other.prompt.text, /贵德临身格/u);
});

test('九十五条前三类分查四处，同一落支合列，官鬼和同类不扩用年命', () => {
  const line = (day: string, shift: number, question: string) => {
    const chart = makeChart(day, shift);
    chart.timestamp = Date.parse('2026-06-11T04:00:00Z');
    return matchLiurenBifaRules(chart, question).find(m => m.number === 95)!.summary;
  };
  const q = '我是男士，出生于1994年，问财';
  // 甲戌生男虚岁33行年戊戌，同一地支戌上寅只列一次。甲子旬戌空，故不作实救。
  assert.match(line('甲子', 4, q), /本命戌上\/行年戌上寅兄弟泄局转生子孙（坐空，不作实救）/u);
  assert.match(line('戊辰', 4, q), /行年戌上寅官鬼泄局转生父母/u);
  assert.match(line('庚午', 4, q), /行年戌上寅妻财泄局转生官鬼/u);
  assert.doesNotMatch(line('庚午', 4, '出生年：1994，问财'), /本命|行年/u);
  assert.doesNotMatch(line('己巳', 8, q), /本命|行年/u);
  assert.doesNotMatch(line('乙亥', 8, q), /本命|行年/u);
});
