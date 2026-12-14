import {
  getBranchIndex, getBranchWuxing as el, getHourSixtyCycle, getStemWuxing, isKe, isLiuchong, isLiuhai, isLiuhe, isSheng,
} from '../../ganzhi-foundation';
import { DAYTIME_BRANCHES } from '../plate';
import { stage, type BifaContext } from './context';

/** 卷九交涉、财鬼、旬遁与昼夜贵。支驿马、昼夜贵均从已选课式取。 */
export function wealthRules(c: BifaContext) {
  const { data, day, home, stem, branch, s, d, a, b, u, v, x, y, z, i, j, k, lessons, tr, unit, bureau,
    born, annual, add, under, over, god, general, guis, ding, relative, where, vacancy, hollow, hidden, head, tail } = c;
  const seq = tr.join('');
  const both = (p: string, q: string) => a === p && b === q || a === q && b === p;
  if (isLiuhe(a, branch) && isLiuhe(b, home)) {
    const note = stage(d, a) === '长生' && stage(s, b) === '长生' ? '互得长生'
      : isKe(s, v) && isKe(d, u) ? '交财' : bureau ? `兼三合${bureau}局` : '交车六合';
    add(21, `干上${a}合支${branch}、支上${b}合干寄${home}，${note}`, a, b);
  }
  if ((s === '金' || s === '水') && where(ding)) {
    const stops = annual && isKe(el(over(annual)), el(ding));
    add(s === '金' ? 25 : 26, `${stem}日旬丁${ding}见${where(ding)}，${relative(ding)}乘${god(ding)}${stops ? '，行年上' + over(annual!) + '制丁支' : ''}`, ding);
  }
  if (unit && isKe(s, unit)) {
    for (const [where, p] of [['干', a], ['支', b]]) {
      if (!isSheng(unit, el(p)) || !isKe(el(p), s)) continue;
      const support = [born, annual].find(t => t && isKe(el(over(t)), el(p)) && !hollow(over(t)));
      add(27, `${seq}${bureau ? '合' : '成'}${unit}局为财，生${where}上${p}鬼克${stem}${support ? '，年命' + support + '上' + over(support) + '制鬼' : ''}`, ...tr, p);
    }
  }
  if (isKe(s, u) && hidden(a) && isKe(getStemWuxing(hidden(a)), s)) {
    add(27, `财遁鬼格，干上财${a}遁${hidden(a)}克${stem}`, a);
  }
  if (bureau && isKe(bureau, s)) {
    const solid = tr.filter(p => !hollow(p));
    if (solid.length === 1 && isKe(s, el(solid[0]))) {
      const ghost = [born, annual].find(p => p && isKe(el(over(p)), s));
      add(28, `${seq}合${bureau}鬼，${tr.map(p => p + vacancy(p)).join('、')}，独存${solid[0]}财${ghost ? '，年命上仍见鬼，勿作化财' : ''}`);
    }
  }
  if (unit && isSheng(s, unit) && isSheng(unit, u) && isKe(s, u)) {
    add(28, `取还魂债格，${seq}成${unit}脱日，转生干上财${a}`, ...tr, a);
  }
  if (unit && isSheng(unit, s) && (isSheng(d, unit) || isKe(unit, d))) {
    add(29, `传${seq}成${unit}生干${stem}，${isSheng(d, unit) ? '脱支' : '人旺弃宅格克支'}${branch}`, ...tr);
  }
  if (unit && isSheng(unit, d) && (isSheng(s, unit) || isKe(unit, s))) {
    add(30, `传${seq}成${unit}生支${branch}，${isSheng(s, unit) ? '脱干' : '卖宅备患格克干'}${stem}`, ...tr);
  }
  const start = stage(s, x), end = stage(s, z);
  if (start === '长生' && end === '墓' || start === '墓' && end === '长生') {
    add(33, `初${x}为日${start}、末${z}为日${end}，${start === '墓' ? '难变易' : '有始无终'}格`, x, z);
  }
  if (isKe(i, s) && isLiuchong(z, x) && isKe(k, i) && end === '长生') {
    add(34, `初鬼${x}受末${z}冲克，末为日长生`, x, z);
  }
  if (isSheng(s, i) && isSheng(i, j) && isSheng(j, k) && isKe(k, s)) {
    add(34, `恩多怨深格，${stem}生${x}生${y}生${z}，末反克干`, ...tr);
  }
  if (x === tail && under(x) === head) add(38, `旬尾${x}加旬首${head}发用`);
  const dark = general('玄武');
  if (dark === head || under(dark) === head) add(38, `玄武乘${dark}临${under(dark)}，${dark === head ? '天' : '地'}盘旬首${head}`, dark);
  if (under(dark) === data.monthLeader) add(39, `玄武${dark}临地盘月将位${data.monthLeader}，${data.dayNight === '昼占' ? '昼照' : '未据昼占，不取照明之效'}，限失物题`);
  if (god(a) === '六合' && god(b) === '天后' || god(a) === '天后' && god(b) === '六合') {
    add(40, `干上${a}乘${god(a)}、支上${b}乘${god(b)}，仅作婚题结构，不据此断隐私`, a, b);
  }
  if (a === c.horse && b === c.lu) add(41, `干上支驿马${a}，支上干禄${b}`, a, b);
  for (const [method, stems] of [['旬遁', tr.map(hidden)], ['五子元建', tr.map(p => getHourSixtyCycle(day, getBranchIndex(p) * 2)[0])]] as const) {
    const hit = ['甲庚戊', '乙丙丁'].find(group => [...group].every(g => stems.includes(g)));
    if (hit) add(42, `${method}三传${seq}得${stems.join('')}，全见${hit}`, ...tr);
  }
  const [sun, moon] = guis;
  const label = `昼贵${sun}临${under(sun)}、夜贵${moon}临${under(moon)}`;
  if (isLiuhai(x, y) && guis.includes(y)) add(43, `初${x}害中传${y}${y === sun ? '昼' : '夜'}贵，取原注旁例`, x, y);
  if (stem === '甲' && a === '未' && god(a) === '贵人' && data.dayNight === '夜占' && isLiuhai(x, a)) {
    add(43, `夜贵${a}作墓临甲，初${x}与未贵相害`, a, x);
  }
  const nobles = [...lessons, ...tr].filter(p => guis.includes(p));
  if (guis.every(p => tr.includes(p)) && (nobles.length >= 5 || tr.every(p => guis.includes(p)))) {
    add(44, `${label}，四课${lessons.join('')}、传${seq}共${nobles.length}见贵`, ...guis);
  }
  const stacked = guis.find(p => where(p) && under(p) !== p && guis.includes(under(p)));
  if (stacked || both(sun, moon)) add(45, `${label}${stacked ? '，' + stacked + '见' + where(stacked) + '，两贵相加' : '，两贵覆干支'}`, ...guis);
  if (!DAYTIME_BRANCHES.has(under(sun)) && DAYTIME_BRANCHES.has(under(moon))) add(46, label + '，以卯申昼方、酉寅夜方分地');
  const active = general('贵人');
  if (['辰', '戌'].includes(under(active))) {
    const land = under(active);
    add(47, `贵人${active}临${land}，${land === home ? '临身' : land === branch ? '入宅' : '入狱'}${land === home || land === branch ? '不作入狱' : ''}`, active);
  }
  if (isKe(el(active), s) && where(active)) add(48, `${active}克日${stem}却乘贵人，见${where(active)}，不直断人祸`, active);
  if (guis.every(p => isKe(el(under(p)), el(p)))) add(49, label + '，俱受地克，不限入传');
  if (guis.every(hollow)) add(50, `${label}，${guis.map(p => p + vacancy(p)).join('、')}`);
}
