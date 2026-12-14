import {
  classifySanheRelation, getBranchIndex, getBranchWuxing, getElementLifeStage, getSixRelative,
  getStemWuxing, getVoidBranches, getXunHead, isBranch, isSanhui,
} from '../../ganzhi-foundation';
import { getYiMa, LU_SHEN, MONTH_TIAN_MA } from '../../shared/shensha-tables';
import { DIZHI, getDayStemResidence, getNoblemanBranch, getUnderByUpper, getUpperByUnder,
  TIANJIANG_ATTRIBUTES, TIANGAN, type TianJiangName } from '../plate';
import type { LiurenData } from '../types';
import { resolveLiurenLifeYear } from '../life-year';

// 名称为所核条件的简记，不用原赋吉凶结语替代课证。批评、逐类核空与分占原则另列。
export const BIFA_NAMES = {
  1: '前后引从', 2: '首尾相见', 3: '帘幕贵人', 4: '催官使者', 5: '六阳', 6: '六阴',
  7: '旺禄临身', 8: '禄临支', 9: '避难逃生', 10: '朽木与钝斧', 11: '制鬼与转生', 12: '借支制鬼',
  13: '鬼贼当时', 14: '传财太旺', 15: '脱上逢脱', 16: '空上乘空', 17: '进茹空亡', 18: '踏脚空亡',
  19: '胎财生气', 20: '胎财死气', 21: '交车相合', 22: '上下相合', 23: '支传干', 24: '干传支',
  25: '金日逢丁', 26: '水日逢丁', 27: '传财化鬼', 28: '传鬼化财', 29: '生干脱支', 30: '脱干生支',
  31: '三传递生', 32: '三传互克', 33: '生墓始终', 34: '苦乐互转', 35: '人宅受脱', 36: '干支皆败', 37: '末助初',
  38: '闭口', 39: '太阳照武', 40: '后合分临', 41: '干支禄马', 42: '传内三奇', 43: '害贵',
  44: '课传俱贵', 45: '昼夜贵加', 46: '贵人差迭', 47: '贵临辰戌', 48: '鬼乘天乙', 49: '两贵受克', 50: '二贵皆空',
  51: '魁度天门', 52: '罡塞鬼户', 53: '两蛇夹墓', 54: '虎视逢虎', 55: '罗网', 56: '天网自裹',
  57: '生空实耗', 58: '用破', 59: '华盖覆日', 60: '太阳射宅', 61: '干乘墓虎', 62: '支乘墓虎',
  63: '彼此全伤', 64: '交克', 65: '干墓并关', 66: '支墓作财', 67: '虎乘遁丁或空禄', 68: '制鬼之位',
  69: '虎乘遁鬼', 70: '鬼临三四', 71: '旧岁临宅', 72: '丧吊全逢', 73: '前后逼迫', 74: '空空如也',
  75: '刑在上', 76: '彼此猜忌', 77: '互生俱生', 78: '互旺皆旺', 79: '干支值绝', 80: '人宅乘死',
  81: '传墓入墓', 82: '不行传', 83: '三六合', 84: '合中犯煞', 85: '初遭夹克', 86: '将逢内战', 87: '人宅坐墓',
  88: '干支乘墓', 89: '伏吟丁马', 90: '来去俱空', 91: '虎乘干鬼', 92: '龙加生气',
  94: '喜惧空亡', 95: '传内成类', 100: '以凶制凶',
} as const;

export type BifaId = keyof typeof BIFA_NAMES;
export type BifaMatch = { number: BifaId; name: string; summary: string };
export const step = (p: string, n: number) => DIZHI[(getBranchIndex(p) + n + 12) % 12];
export const stage = (e: string, p: string) => getElementLifeStage(e, p, 'follow-water');

export function bifaContext(data: LiurenData, question: string) {
  const day = data.ganzhi.day, [stem, branch] = day;
  const home = getDayStemResidence(stem);
  const [one, two, three, four] = data.fourLessons;
  const [a, b] = [one.upper, three.upper];
  const tr = data.threeTransmissions.map(t => t.branch);
  const [x, y, z] = tr;
  const lessons = [a, two.upper, b, four.upper];
  const [s, d] = [getStemWuxing(stem), getBranchWuxing(branch)];
  const [u, v, i, j, k] = [a, b, ...tr].map(getBranchWuxing);
  const under = (upper: string) => getUnderByUpper(data.heavenlyPlate, upper);
  const over = (lower: string) => getUpperByUnder(data.heavenlyPlate, lower);
  const god = (p: string) => data.heavenlyPlate.find(t => t.branch === p)!.god as TianJiangName;
  const godElem = (p: string) => TIANJIANG_ATTRIBUTES[god(p)]?.wuxing;
  const general = (name: TianJiangName) => data.heavenlyPlate.find(t => t.god === name)!.branch;
  const voids = data.xunKong ?? getVoidBranches(day);
  const empty = (p: string) => voids.includes(p);
  const hollow = (p: string) => empty(p) || empty(under(p));
  const vacancy = (p: string) => [empty(p) && '旬空', empty(under(p)) && '坐空'].filter(Boolean).join('兼') || '实';
  const head = getXunHead(day)[1], tail = step(head, 9), ding = step(head, 3);
  const hidden = (p: string) => TIANGAN[(12 + getBranchIndex(p) - getBranchIndex(head)) % 12] ?? '';
  const relative = (p: string) => getSixRelative(s, getBranchWuxing(p));
  const ranks = new Map<BifaId, string[]>();
  function add(id: BifaId, detail: string, ...positions: string[]) {
    const weak = [...new Set(positions.filter(hollow))].map(p => p + vacancy(p));
    const lines = ranks.get(id) ?? [];
    lines.push(detail + (weak.length ? `，${weak.join('、')}须折看` : ''));
    ranks.set(id, lines);
  }
  const result = (): BifaMatch[] => [...ranks].sort(([a], [b]) => a - b)
    .map(([number, lines]) => ({ number, name: BIFA_NAMES[number], summary: lines.join('；') }));
  const life = resolveLiurenLifeYear(question, data.termReferenceTimestamp ?? data.timestamp);
  const born = life?.pendingSubject ? undefined : life?.birthCycle[1], annual = life?.selected?.[1];
  const places: [string, string][] = [['干上', a], ['支上', b], ['初', x], ['中', y], ['末', z]];
  if (born) places.push(['本命' + born + '上', over(born)]);
  if (annual) places.push(['行年' + annual + '上', over(annual)]);
  const where = (p: string) => places.filter(t => t[1] === p).map(t => t[0]).join('、');
  const guis = [getNoblemanBranch(stem, '昼占', data.guiRenTable), getNoblemanBranch(stem, '夜占', data.guiRenTable)];
  const month = data.ganzhi.month?.[1], year = data.ganzhi.year?.[1];
  const energy = isBranch(month) ? step(month, -2) : undefined;
  const death = energy ? step(energy, 6) : undefined;
  const season = energy ? Math.floor(getBranchIndex(energy) / 3) : undefined;
  const lu = LU_SHEN[stem], horse = getYiMa(branch), skyHorse = MONTH_TIAN_MA[month];
  const group = classifySanheRelation(tr);
  const bureau = group?.kind === '全三合' ? group.element : undefined;
  const joined = isSanhui(tr) ? getBranchWuxing(tr.find(p => '子午卯酉'.includes(p))!) : undefined;
  const unit = bureau ?? joined ?? (i === j && j === k ? i : undefined);
  return { data, day, stem, branch, home, one, two, three, four, a, b, x, y, z, s, d, u, v, i, j, k,
    lessons, tr, under, over, god, godElem, general, voids, empty, hollow, vacancy, head, tail, ding, hidden, relative,
    add, result, born, annual, places, where, guis, month, year, energy, death, season, lu, horse, skyHorse, group, bureau, unit };
}
export type BifaContext = ReturnType<typeof bifaContext>;
