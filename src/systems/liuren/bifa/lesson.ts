import { getBranchWuxing as el, getSeasonState, isKe, isLiuchong, isSheng } from '../../ganzhi-foundation';
import { LIUREN_RI_DE } from '../../shared/shensha-tables';
import { stage, step, type BifaContext } from './context';

/** 卷九前二十条。初末“居干前后”看所临地盘。旬空与落地空分别计算。 */
export function lessonRules(c: BifaContext) {
  const { data, stem, branch, home, a, b, s, u, v, tr, lessons, x, y, z, i, k, add, empty, hollow, vacancy,
    under, god, godElem, head, tail, born, annual, guis, month, energy, death, unit, relative } = c;
  const seq = tr.join('');
  for (const [which, p] of [['干', home], ['支', branch]]) {
    if (under(x) === step(p, 1) && under(z) === step(p, -1)) {
      const q = c.over(p);
      const rescue = stage(which === '干' ? s : c.d, q) === '墓' && isLiuchong(q, y) ? `，中${y}冲墓${q}` : '';
      add(1, `初${x}临${under(x)}、末${z}临${under(z)}，引从${which}${p}${guis.includes(q) ? '拱贵' : ''}${rescue}`, x, z, y);
    }
  }
  if (a === head && b === tail || a === tail && b === head) add(2, `干上${a}、支上${b}分见旬首${head}与旬尾${tail}`);
  // 回还旁格只判三个不同传支全入课，暂不扩展到伏返吟重传。
  if (new Set(tr).size === 3 && tr.every(p => lessons.includes(p))) {
    add(2, `回还格，传${seq}皆在四课${lessons.join('')}内，非必旬首尾`, ...tr);
  }
  const virtue = LIUREN_RI_DE[stem];
  if (x === virtue && under(x) === '亥') add(3, `德入天门格，日德${x}临亥发用，限科试等题`, x);
  for (const lower of new Set([home, born, annual])) {
    if (!lower || !['丑', '未'].includes(lower)) continue;
    const upper = c.over(lower);
    if (isLiuchong(upper, lower)) {
      const site = lower === home ? '日干' : lower === born ? '本命' : '行年';
      add(3, `斗鬼相加格，${site}${lower}上见${upper}，限科试等题`, upper);
    }
  }
  const curtain = data.dayNight === '昼占' ? guis[1] : data.dayNight === '夜占' ? guis[0] : '';
  if (curtain && [home, born, annual].includes(under(curtain))) {
    const note = stage(s, curtain) === '墓' ? '，兼墓' : curtain === head ? '，兼旬首' : '';
    add(3, `${data.dayNight}取另一贵${curtain}，临${under(curtain)}${note}，限科试等题`, curtain);
  }
  const tiger = c.general('白虎');
  if (isKe(el(tiger), s) && [home, born, annual].includes(under(tiger))) {
    add(4, `日鬼${tiger}乘白虎临${under(tiger)}，限赴任事，空则虚信`, tiger);
  }
  const positions = new Set([...tr, ...lessons]);
  for (const [n, group] of [[5, '子寅辰午申戌'], [6, '丑卯巳未酉亥']] as const) {
    const fill = positions.size === 5 && [born, annual].find(p => p && !positions.has(c.over(p)) && group.includes(c.over(p)));
    if ((positions.size === 6 || fill) && [...positions].every(p => group.includes(p))) {
      add(n, `课传${[...positions].join('')}${fill ? '，年命' + fill + '上' + c.over(fill) + '补足' : ''}，宜分公私`, ...positions, ...(fill ? [c.over(fill)] : []));
    }
  }
  if (home === a && home !== branch) {
    for (const p of new Set([c.lu, ...guis])) {
      if ([home, branch].includes(step(p, 1)) && [home, branch].includes(step(p, -1))) {
        add(1, `伏吟干支${home}${branch}夹拱${p}${p === c.lu ? '日禄' : '贵人'}`, p);
      }
    }
  }
  const blocked = (p: string) => hollow(p) || isKe(el(under(p)), el(p)) && isKe(godElem(p), el(p));
  if (tr.every(p => ['官鬼', '子孙'].includes(relative(p)) || blocked(p))) {
    const support = [['干上', a], ['支上', b], ['干坐', under(home)]].filter(([label, p]) =>
      isSheng(el(p), s) && !(label === '干坐' ? empty(p) : hollow(p)));
    if (support.length) add(9, `三传${seq}为鬼、脱或空夹，另见${support.map(t => t.join('')).join('、')}生干`, ...tr);
  }
  if (stage(s, a) === '墓' && data.monthLeader === a) add(9, `墓作太阳格，干墓${a}覆日而兼月将`);
  if (x === '卯' && ['申', '戌'].includes(under(x))) {
    if (empty(x)) add(10, `卯加${under(x)}发用，卯空为朽木`);
    else if (under(x) === '申' && empty('申')) add(10, '卯加申发用，申空为斧斤不利，非朽木');
  }
  if (unit && isKe(unit, s)) {
    for (const [where, p] of [['干上', a], ['支上', b]]) {
      if (isKe(el(p), unit)) add(11, `传${seq}成${unit}鬼，${where}${p}制鬼${hollow(p) ? '，救神空弱' : ''}`, p, ...tr);
      else if (isSheng(unit, el(p)) && isSheng(el(p), s) && where === '干上') add(11, `传鬼${unit}生${where}${p}再生日干`, p, ...tr);
    }
    if (tr.every(p => isSheng(unit, godElem(p)) && isSheng(godElem(p), s))) {
      add(11, `传${seq}为${unit}鬼，${tr.map(god).join('、')}泄鬼生干`, ...tr);
    }
    if (a === virtue && god(a) === '贵人' && isKe(el(under(x)), i) && isKe(godElem(x), i)
      && stage(i, y) === '墓' && isKe(k, i)) {
      add(11, `贵德临身格，干上${a}日德乘贵人，初${x}受${under(x)}与${god(x)}夹克，中${y}墓之，末${z}克之`, a, ...tr);
    }
    if (energy && getSeasonState(unit, month) === '旺') add(13, `${seq}成${unit}鬼当${month}月令，换令另论`, ...tr);
  }
  if (unit && isSheng(s, unit) && tr.every(p => isKe(godElem(p), s) && isKe(unit, godElem(p)))) {
    add(11, `脱气为救格，${seq}成${unit}局虽脱日，反制${tr.map(god).join('、')}三将之鬼`, ...tr);
  }
  if (unit && isSheng(unit, s) && tr.every(p => isKe(godElem(p), s) && isSheng(godElem(p), unit))) {
    add(11, `传鬼为生旁格，${tr.map(god).join('、')}将克日，转生${seq}之${unit}局再生${stem}`, ...tr);
  }
  if (isKe(i, s) && isSheng(i, k) && isSheng(k, s)) add(11, `初鬼${x}生末${z}转而生干`, x, z);
  if (isKe(u, s) && isKe(c.d, u)) add(12, `干上鬼${a}受日支${branch}制，离支另论`, a);
  if (unit && isKe(s, unit) && energy && ['旺', '相'].includes(getSeasonState(unit, month))) {
    add(14, `三传${seq}成${unit}财，${month}月${getSeasonState(unit, month)}，再比日干${stem}${getSeasonState(s, month)}`, ...tr);
  }
  if (isKe(s, u) && isKe(s, v) && empty(a) && empty(b) && a !== b) add(14, `干支上财${a}、${b}俱旬空`);
  if (isSheng(s, u)) {
    if (isSheng(u, godElem(a))) add(15, `日${stem}生干上${a}，${a}又生${god(a)}${godElem(a)}`, a);
    if (god(a) === '玄武') add(15, `脱盗格，${a}脱日乘玄武`, a);
  }
  if (god(a) === '天空' && (empty(a) || isSheng(s, u))) add(16, `干上${a}${empty(a) ? '旬空' : '脱日'}乘天空`);
  if (/遥克|蒿矢|弹射/u.test(data.transmissionRule ?? '') && (hollow(x) || god(x) === '天空')) {
    add(16, `${data.transmissionRule}发用${x}乘${god(x)}，${vacancy(x)}`);
  }
  if (tr.every(hollow)) {
    const note = tr.map(p => p + vacancy(p)).join('、');
    if (y === step(x, 1) && z === step(y, 1)) add(17, '进连茹，' + note);
    if (y === step(x, -1) && z === step(y, -1)) add(18, '退连茹，' + note);
  }
  // 卷九十九、二十条明列土日以子为胎财，这里不沿用土墓随水的长生表。
  const fetus = s === '土' ? '子' : (['子', '午', '卯', '酉'].find(p => stage(s, p) === '胎'));
  if (fetus && isKe(s, el(fetus)) && (fetus === energy || fetus === death)) {
    const position = c.where(fetus);
    add(fetus === energy ? 19 : 20, `${stem}日胎财${fetus}合${month}月${fetus === energy ? '生' : '死'}气，${position || '未入干支上与三传'}，仅记历法关系，勿推妊娠`, fetus);
  }
}
