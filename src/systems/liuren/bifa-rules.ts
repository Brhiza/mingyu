import { getBranchWuxing, isKe, isLiuhai, isLiuhe, isSheng } from '../ganzhi-foundation';
import { SANHE_SHENSHA } from '../shared/shensha-tables';
import { isBranchKe, TIANJIANG_ATTRIBUTES, type TianJiangName } from './plate';
import type { LiurenData } from './types';
import { BIFA_NAMES, bifaContext, stage, type BifaMatch } from './bifa/context';
import { lessonRules } from './bifa/lesson';
import { wealthRules } from './bifa/wealth';
import { houseRules } from './bifa/houses';
import { bifaPrinciples, judgementRules } from './bifa/judgement';

export type { BifaMatch } from './bifa/context';
export const LIUREN_BIFA_SCOPE = Object.keys(BIFA_NAMES).join('、');

export function matchLiurenBifaRules(data: LiurenData, question = ''): BifaMatch[] {
  return evaluateLiurenBifa(data, question).matches;
}
export function evaluateLiurenBifa(data: LiurenData, question = '') {
  if (data.fourLessons.length !== 4 || data.threeTransmissions.length !== 3 || data.heavenlyPlate.length !== 12) {
    return { matches: [], principles: ['课传或天地盘缺失，不核毕法'] };
  }
  const c = bifaContext(data, question);
  lessonRules(c);
  wealthRules(c);
  houseRules(c);
  judgementRules(c);
  return { matches: pairedRules(c), principles: bifaPrinciples(c) };
}

function pairedRules(c: ReturnType<typeof bifaContext>) {
  const { data, day, stem, branch, home, one, three, four, a, b, x, y, z, s, d, u, v, i, j, k, under, over, voids, lu, add, result } = c;
  const first = data.threeTransmissions[0];
  const pair = `干上${a}、支上${b}`;
  if (a === lu && (stage(s, a) === '帝旺' || stem === '己')) {
    const limit = ['玄武', '白虎'].includes(one.god) ? '，虎玄临禄须另辨' : '';
    add(7, `日禄${a}临干乘${one.god}${stem === '己' ? '，己土从午禄附例' : '，兼旺神'}${limit}`, a);
  }
  if (b === lu) {
    const condition = stage(v, branch) === '墓' ? '支墓其禄' : isKe(d, v) ? '支克禄' : isSheng(v, d) ? '支脱禄' : '辨权摄与实任';
    add(8, `日禄${b}临支${branch}，${condition}`, b);
  }
  const both = (f: (a: string, b: string) => boolean) => f(home, a) && f(branch, b);
  const cross = (f: (a: string, b: string) => boolean) => f(home, b) && f(branch, a);
  const he = [
    isLiuhe(a, b) && (isLiuhe(home, branch) ? '天地俱合' : '两上神合'),
    both(isLiuhe) && '各自上下合', cross(isLiuhe) && '交互合',
  ].filter(Boolean);
  if (he.length) add(22, `${home}上${a}、${branch}上${b}，${he.join('、')}${isLiuhai(home, branch) ? '，地盘有害' : ''}`, a, b);
  // 依正文取初、末各自所在上神。干支同位不能分辨往来，癸酉例的中传也不视作末传。
  if (a !== b && x === b && z === a) add(23, `初传支上${b}，末传干上${a}`, x, z);
  if (a !== b && x === a && z === b) add(24, `初传干上${a}，末传支上${b}`, x, z);
  for (const [num, rel, word] of [[31, isSheng, '生'], [32, isKe, '克']] as const) {
    const forward = rel(i, j) && rel(j, k) && rel(k, s);
    const reverse = rel(k, j) && rel(j, i) && rel(i, s);
    if (forward || reverse) {
      const chain = forward ? [x, y, z] : [z, y, x];
      add(num, `${forward ? '初至末' : '末至初'}，${[...chain, stem].join(word)}`, x, y, z);
    }
  }
  if (isSheng(s, u) && isSheng(d, v)) add(35, `${pair}，干支各生其上而受脱`, a, b);
  else if (isSheng(s, v) && isSheng(d, u)) add(35, `${pair}，干生支上、支生干上而互脱`, a, b);
  if (stage(s, a) === '沐浴' && stage(d, b) === '沐浴') add(36, `${pair}，各乘五行沐浴`, a, b);
  const role = isSheng(i, s) ? '生日干' : isKe(i, s) ? '克日干' : isKe(s, i) ? '为日财' : '';
  if (isSheng(k, i) && role) add(37, `末${z}生初${x}，初${role}`, x, z);

  if (x === '戌' && under(x) === '亥') add(51, '戌加亥且发用', x);
  if (over('寅') === '辰') add(52, `辰加寅，${[x, y, z].includes('辰') ? '辰入传' : '辰虽未入传亦取'}`, '辰');
  const stemTomb = stage(s, a) === '墓';
  const branchTomb = stage(d, b) === '墓';
  const stemTombOnBranch = stage(s, b) === '墓';
  if (stem === '丙' && a === '戌' && under(a) === '巳' && one.god === '螣蛇') {
    const qualifier = day === '丙戌' ? '正例' : '旁例';
    const remedy = [c.born, c.annual].includes('亥') && over('亥') === '辰' && c.god('辰') === '白虎'
      ? '，年命亥上辰虎冲墓' : '';
    add(53, `${day}${qualifier}，戌墓乘螣蛇加巳蛇位${remedy}${voids.includes('辰') ? '，辰空冲墓乏力' : ''}`, a);
  }
  if (stemTomb && a === x && a === SANHE_SHENSHA[branch]?.huagai) add(59, `支华盖${a}作干墓临干发用`, a);
  if (stemTomb && one.god === '白虎') {
    add(61, `干墓${a}乘白虎临干${c.hidden(a) === '丁' ? '兼旬丁' : ''}${a === '丑' && c.season === 3 ? '，冬令亦论库' : ''}`, a);
  }
  if ((stemTombOnBranch || branchTomb) && three.god === '白虎' && b !== data.monthLeader) {
    const whose = stemTombOnBranch && branchTomb ? '干支同' : stemTombOnBranch ? '干' : '支';
    add(62, `${whose}墓${b}乘白虎临支，非月将${isKe(v, d) ? '且克支' : '，未克支'}`, b);
  }
  if (isKe(u, s) && isKe(v, d)) add(63, `${a}克干${stem}、${b}克支${branch}`, a, b);
  if (isKe(v, s) && isKe(getBranchWuxing(four.upper), s)) {
    const bothVoid = voids.includes(b) && voids.includes(four.upper);
    const condition = bothVoid ? '，两课俱空不作实克' : '';
    add(70, `三课${b}、四课${four.upper}皆克日干${stem}${condition}`, ...(bothVoid ? [] : [b, four.upper]));
  }
  const source = data.fourLessons.find(l => l.upper === x && isBranchKe(l.lower, x));
  if (source && isBranchKe(over(x), x)) add(73, `回归再克格，${source.name}下${source.lower}克初${x}，本位上${over(x)}又克${x}`, x, over(x));
  const harm = [
    both(isLiuhai) && '各自上下害', cross(isLiuhai) && '交互害',
    isLiuhai(a, b) && (isLiuhai(home, branch) ? '天地皆害' : '两上神害'),
    isLiuhai(a, b) && isLiuhai(x, y) && isLiuhai(y, z) && `兼三传${x}${y}${z}相害`,
  ].filter(Boolean);
  if (harm.length) add(76, `${home}上${a}、${branch}上${b}，${harm.join('、')}`, a, b);
  if (isSheng(u, s) && isSheng(v, d)) add(77, `俱生格，${a}生干${stem}、${b}生支${branch}`, a, b);
  else if (isSheng(u, d) && isSheng(v, s)) add(77, `互生格，${a}生支${branch}、${b}生干${stem}`, a, b);
  if (stage(s, a) === '帝旺' && stage(d, b) === '帝旺') add(78, `皆旺格，${pair}，各乘本旺`, a, b);
  else if (['甲申', '庚寅'].includes(day) && stage(d, a) === '帝旺' && stage(s, b) === '帝旺') {
    add(78, `互旺格，${pair}，互乘对方旺神`, a, b);
  }
  const godElem = TIANJIANG_ATTRIBUTES[first.god as TianJiangName]?.wuxing;
  if (godElem && isBranchKe(under(x), x) && isKe(godElem, i)) {
    const all = [y, z].every(t => isBranchKe(under(t), t) && isKe(c.godElem(t), getBranchWuxing(t)));
    add(85, `初${x}受地盘${under(x)}与${first.god}${godElem}夹克，为${c.relative(x)}${isKe(i, s) ? '受制，忧事可缓' : ''}${all ? '，中末同受夹克' : ''}`, x);
  }
  // 卷十明确排除玄武的将内战，另有三传日辰全下克上的独立子格。
  const allUnderControl = isKe(s, u) && isKe(d, v) && [x, y, z].every(t => isBranchKe(under(t), t));
  const conflict = [
    first.god !== '玄武' && godElem && isKe(i, godElem) && `发用内战格，初${x}${i}克所乘${first.god}${godElem}`,
    allUnderControl && `三传日辰内战格，干支克上、${x}${y}${z}各受地盘克`,
  ].filter(Boolean);
  if (conflict.length) add(86, conflict.join('，'), x, ...(allUnderControl ? [a, b, y, z] : []));
  const g = under(home), h = under(branch);
  if (stage(s, g) === '墓' && stage(d, h) === '墓') add(87, `天盘${home}坐${g}、${branch}坐${h}，各坐本墓`, home, branch);
  else if (stage(d, g) === '墓' && stage(s, h) === '墓') add(87, `互坐丘墓格，天盘${home}坐${g}、${branch}坐${h}`, home, branch);
  if (stemTomb && branchTomb) add(88, `${pair}，各乘本墓`, a, b);
  else if (stage(d, a) === '墓' && stemTombOnBranch) add(88, `互乘墓神格，${pair}`, a, b);
  return result();
}
