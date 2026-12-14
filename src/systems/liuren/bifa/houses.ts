import { getBranchWuxing as el, getStemWuxing, getStemYinYang, isBranch, isKe, isLiuchong, isSheng } from '../../ganzhi-foundation';
import { DAYTIME_BRANCHES } from '../plate';
import { getLiurenNetRules } from '../shensha';
import { stage, step, type BifaContext } from './context';

/** 卷十干支、空亡、年岁、天将。病、讼等专题只核结构，不据此给出诊断或现实结论。 */
export function houseRules(c: BifaContext) {
  const { data, day, home, stem, branch, year, s, d, a, b, u, v, x, y, z, i, lessons, tr, unit, bureau,
    born, annual, add, under, over, god, general, ding, lu, relative, where, vacancy, hollow, empty, hidden, season } = c;
  const pair = `干上${a}、支上${b}`;
  const both = (p: string, q: string) => a === p && b === q || a === q && b === p;
  const tiger = general('白虎');
  const noble = general('贵人');
  if (unit && isKe(unit, s) && under(noble) === '寅' && where(noble)) {
    add(52, `贵塞鬼户格，${tr.join('')}为鬼，贵人${noble}临寅见${where(noble)}`, noble, ...tr);
  }
  if (data.transmissionRule === '昴星法' && getStemYinYang(stem) === '阴' && [...lessons, ...tr].includes(tiger)) {
    add(54, `阴日昴星（本盘冬蛇掩目，赋注称虎视），课传${tiger}乘白虎`, tiger);
  }
  const net = getLiurenNetRules(branch, stem);
  if (both(net.heavenNet, net.earthDayAhead.target)) {
    const rescue = [born, annual].find(p => p && (isLiuchong(over(p), a) || isLiuchong(over(p), b)) && !hollow(over(p)));
    add(55, `${pair}，${a === net.heavenNet ? '各乘' : '互乘'}前一辰${empty(a) || empty(b) ? '，旬空破网' : ''}${rescue ? '，年命' + rescue + '上' + over(rescue) + '冲网' : ''}`, a, b);
  }
  if (stage(s, a) === '墓' && born === a) add(56, `干上墓${a}又是本命${born}`, a);
  const loss = (p: string) => !hollow(p) && ['官鬼', '子孙'].includes(relative(p));
  if (isSheng(u, s) && hollow(a)) {
    const costs = [...new Set([b, ...tr, lessons[1], lessons[3]].filter(loss))];
    if (costs.length) add(57, `干上生神${a}${vacancy(a)}，课传实见${costs.map(p => p + relative(p)).join('、')}`);
  }
  if (isSheng(u, s) && isSheng(v, d) && empty(a) && empty(b) && [lessons[1], lessons[3]].every(p => isKe(el(p), s))) {
    add(57, `${pair}俱生俱空，二四课${lessons[1]}、${lessons[3]}虽鬼也坐空，勿断实克`);
  }
  if (isKe(s, i) && isKe(el(under(x)), i) && [y, z].every(p => hollow(p) || relative(p) === '官鬼')) {
    add(58, `初财${x}坐${under(x)}受克，中${y}${relative(y)}${vacancy(y)}、末${z}${relative(z)}${vacancy(z)}`, x);
  }
  if (b === data.monthLeader) {
    const shade = !DAYTIME_BRANCHES.has(branch) ? '，坐夜方不取照宅' : '，据太阳不以旬空废之';
    add(60, `月将${b}临支${branch}${god(b) === '贵人' ? '兼贵人' : ''}${shade}`);
  }
  if (isKe(v, s) && isKe(u, d)) add(64, `芜淫格，${b}克干${stem}、${a}克支${branch}，不据此推私情`, a, b);
  if (isKe(s, v) && isKe(d, u)) add(64, `解离格，干${stem}克支上${b}、支${branch}克干上${a}`, a, b);
  if (season !== undefined && x === '丑辰未戌'[season] && stage(s, x) === '墓' && lessons.includes(x)) {
    const from = lessons.flatMap((p, idx) => p === x ? [data.fourLessons[idx].name] : []);
    add(65, `${'春夏秋冬'[season]}关${x}兼干墓发用，见${from.join('、')}`, x);
  }
  if (stage(d, x) === '墓' && isKe(s, i)) add(66, `支${branch}墓${x}作日财发用，旅商题参`, x);
  if (tiger === ding && where(tiger)) add(67, `${where(tiger)}白虎乘旬丁${tiger}，只记支将`, tiger);
  if (empty(lu) && isKe(el(under(lu)), el(lu))) add(67, `空禄格，日禄${lu}旬空又坐${under(lu)}受克`);
  if (isKe(u, s)) {
    const help = [branch, born, annual].filter(p => p && isKe(el(over(p)), u)) as string[];
    if (help.length) add(68, `干上鬼${a}受${[...new Set(help)].map(p => p + '上' + over(p) + god(over(p))).join('、')}制，救神空则减力`, a, ...help.map(over));
  }
  if (hidden(tiger) && isKe(getStemWuxing(hidden(tiger)), s) && where(tiger)) {
    add(69, `${where(tiger)}虎乘${hidden(tiger)}${tiger}，遁干克${stem}，勿与明鬼混同${hollow(tiger) ? '，虽空不径作解救' : ''}`);
  }
  if (isBranch(year)) {
    if (b === step(year, -1) && (isKe(v, d) || isSheng(v, d))) {
      add(71, `${year}年旧太岁${b}临支${branch}，${isKe(v, d) ? '克支' : '反生支，作合旧旁格'}`, b);
    }
    if (both(step(year, 2), step(year, -2))) add(72, `${pair}全见${year}年丧门${step(year, 2)}、吊客${step(year, -2)}，仅作年煞`, a, b);
  }
  if (isKe(u, s) && isKe(v, d) && isKe(el(under(home)), s) && isKe(el(under(branch)), d)) {
    add(73, `全伤坐克格，${pair}各克本位，干支又坐${under(home)}、${under(branch)}受克`, a, b);
  }
  if (tr.every(hollow)) add(74, `三传${tr.map(p => p + vacancy(p)).join('、')}`);
  else if (bureau && tr.filter(hollow).length === 2 && tr.some(p => !hollow(p) && god(p) === '天空')) {
    add(74, `${tr.join('')}三合，两传旬空或陷空，余传乘天空`);
  }
  if (lessons.every(hollow)) add(74, `四课皆空，${lessons.map(p => p + vacancy(p)).join('、')}`);
  if (lessons.every(p => '辰午酉亥'.includes(p))) add(75, `一字刑，四课${lessons.join('')}尽在自刑位`, ...lessons);
  if (both('子', '卯')) add(75, `二字刑，${pair}子卯相刑`, a, b);
  if (['寅巳申', '丑戌未'].some(line => [...line].every(p => tr.includes(p)))) add(75, `三字刑，传${tr.join('')}`, ...tr);
  if (both('午', '酉')) add(75, `四胜格，${pair}午酉并见`, a, b);
  if (['绝', '死'].some(state => stage(s, a) === state && stage(d, b) === state)) {
    const state = stage(s, a);
    add(state === '绝' ? 79 : 80, `${pair}各乘本${state}`, a, b);
  } else if (['绝', '死'].some(state => stage(d, a) === state && stage(s, b) === state)) {
    const state = stage(d, a);
    add(state === '绝' ? 79 : 80, `${pair}互乘对方${state}`, a, b);
  }
  if (stage(i, y) === '墓' || stage(i, z) === '墓') {
    const tomb = stage(i, y) === '墓' ? '中' + y : '末' + z;
    add(81, `初${x}为${relative(x)}${x === lu ? '兼禄' : ''}，${tomb}为${i}墓，官鬼须分官事与忧事`, ...tr);
  }
  if (!hollow(x) && hollow(y) && hollow(z)) {
    const remote = /遥克|蒿矢|弹射/u.test(data.transmissionRule ?? '');
    add(82, `中${y}${vacancy(y)}、末${z}${vacancy(z)}，初${x}${relative(x)}${remote ? '遥克不专取' : '独实'}`);
  }
}
