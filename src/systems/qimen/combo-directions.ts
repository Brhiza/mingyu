import catalog from './data/combo-directions-catalog.json';
import { SIXTY_CYCLE } from '../shared/ganzhi-constants';
import { EARTHLY_BRANCHES as branches } from '../calendar';
import { palaceForBranch, type QimenPalaceIndex } from './palace-index';
import { emit, runDirectionRules } from './combo-matcher';
import { fillText } from './rule-text';
import ruleData from './data/combo-lookups.json';
import type { BoardComboContext, QimenPatternCombo } from './pattern-combos';
const eightGods = new Set(catalog.eightGods);

function getPalaceName(index: QimenPalaceIndex, gong: number) {
  return index.byGong[gong]?.name || `${gong}宫`;
}
const xunHeads = new Map(SIXTY_CYCLE.map((ganZhi, index) => [ganZhi, SIXTY_CYCLE[Math.floor(index / 10) * 10]]));
const branchIndexes = new Map<string, number>(branches.map((branch, index) => [branch, index]));
const oppositeBranches = new Map<string, string>(
  branches.map((branch, index) => [branch, branches[(index + 6) % branches.length]]),
);

type MonthGeneralTargetLabels = {
  monthGeneral: string;
  labels: string[];
  targetBranches: string[];
};
const palaceOppositeMap: Record<number, number> = ruleData.palaceOppositeMap;
const yangHourStems = new Set(catalog.yangHourStems);
const yinHourStems = new Set(catalog.yinHourStems);
const yangStars = new Set(catalog.yangStars);
const yinStars = new Set(catalog.yinStars);

function indexGroups<T>(groups: ReadonlyArray<ReadonlyArray<string | T>>): Partial<Record<string, T>> {
  const index: Partial<Record<string, T>> = Object.create(null);
  for (const [keys, value] of groups as ReadonlyArray<readonly [string, T]>) {
    for (const key of keys.split(' ')) index[key] = value;
  }
  return index;
}
const xingDeBySolarTerm = indexGroups<{ baseTerm: string; deBranch: string; xingBranch: string }>(ruleData.xingDeBySolarTerm);
const sanJiaByXun = indexGroups<string>(ruleData.sanJiaByXun);
const youDuBranchByDayStem = indexGroups<string>(ruleData.youDuBranchByDayStem);
const attackAvoidanceByDayStem = indexGroups<{ direction: string; palaces: number[] }>(ruleData.attackAvoidanceByDayStem);
const xiongBranchByMonthBranch = indexGroups<string>(ruleData.xiongBranchByMonthBranch);
const wuJiangDirectionByDayBranch = indexGroups<{ direction: string; palace: number }>(ruleData.wuJiangDirectionByDayBranch);
const daJiangJunBranchByYearBranch = indexGroups<string>(ruleData.daJiangJunBranchByYearBranch);
const shiZhongJiangXingHourByDayBranch = indexGroups<string>(ruleData.shiZhongJiangXingHourByDayBranch);
const tianMuDiErByXun: Record<
  string,
  { tianMu: { ganZhi: string; branch: string }; diEr: { ganZhi: string; branch: string } }
> = ruleData.tianMuDiErByXun;
const dunJiaStemByXun: Record<string, string> = ruleData.dunJiaStemByXun;
const guXuByXun: Record<string, { gu: string[]; xu: string[] }> = ruleData.guXuByXun;
const monthGeneralBySolarTerm = indexGroups<string>(ruleData.monthGeneralBySolarTerm);
const tianSanMenTargets = ruleData.tianSanMenTargets;
const tianMaTargets = ruleData.tianMaTargets;
const tianGangTargets = ruleData.tianGangTargets;
const tingTingBaiJianTargets = ruleData.tingTingBaiJianTargets;
const earthPrivateDoorTargets = ruleData.earthPrivateDoorTargets;
const yangNobleDayBranches = new Set(catalog.yangNobleDayBranches);
const nobleForwardGroundBranches = new Set(catalog.nobleForwardGroundBranches);
const yangNobleBranchByDayStem: Record<string, string> = ruleData.yangNobleBranchByDayStem;
const yinNobleBranchByDayStem: Record<string, string> = ruleData.yinNobleBranchByDayStem;
const diSiHuOffsets = ruleData.diSiHuOffsets;
const xunZhongDiBingDay: Record<string, { xun: string; branch: string }> = ruleData.xunZhongDiBingDay;

function branchLabels(index: QimenPalaceIndex, targets: Array<{ branch: string; name?: string }>) {
  const labels: string[] = [];
  for (const { branch, name } of targets) {
    const palace = palaceForBranch(index, branch);
    if (!palace) return undefined;
    labels.push(`${name === undefined ? '' : `${name}在`}${branch}支${palace.name}`);
  }
  return labels;
}

function getXunShouGanZhi(ganZhi?: string): string | undefined {
  return ganZhi ? xunHeads.get(ganZhi) : undefined;
}

function getStarPolarity(star?: string): '阳星' | '阴星' | undefined {
  if (!star) return undefined;
  if (yangStars.has(star)) return '阳星';
  if (yinStars.has(star)) return '阴星';
  return undefined;
}

function getXingDeOpenCloseState(
  hourBranch: string, { deBranch, xingBranch }: { deBranch: string; xingBranch: string }, polarity: '阳星' | '阴星',
) {
  const states = catalog.xingDeStates;
  const state = hourBranch === deBranch ? states.de : hourBranch === xingBranch ? states.xing : states.other;
  const [gateState, openClose, advice] = state[polarity === '阳星' ? 0 : 1];
  return { gateState, openClose, advice };
}

function getMonthGeneralOffset(monthGeneral: string, hourBranch: string): number | undefined {
  const monthIndex = branchIndexes.get(monthGeneral);
  const hourIndex = branchIndexes.get(hourBranch);
  return monthIndex === undefined || hourIndex === undefined
    ? undefined
    : (hourIndex - monthIndex + branches.length) % branches.length;
}

function getMonthGeneralTargetLabels(
  index: QimenPalaceIndex,
  targets: Array<{ name: string; branch: string }>,
  monthGeneral?: string,
  hourBranch?: string,
): MonthGeneralTargetLabels | undefined {
  if (!monthGeneral || !hourBranch) return undefined;
  const offset = getMonthGeneralOffset(monthGeneral, hourBranch);
  if (offset === undefined) return undefined;
  const placements = targets.map(({ name, branch }) => ({
    name, branch: branches[(offset + (branchIndexes.get(branch) ?? NaN)) % branches.length],
  }));
  const labels = branchLabels(index, placements);
  return labels && { monthGeneral, labels, targetBranches: placements.map(({ branch }) => branch) };
}

function getEarthPrivateDoorLabels(
  index: QimenPalaceIndex,
  dayStem?: string,
  dayBranch?: string,
  monthGeneral?: string,
  hourBranch?: string,
) {
  if (!dayStem || !dayBranch || !monthGeneral || !hourBranch || !branchIndexes.has(dayBranch)) return undefined;
  const nobleType = yangNobleDayBranches.has(dayBranch) ? '阳贵' : '阴贵';
  const nobleBranch = nobleType === '阳贵' ? yangNobleBranchByDayStem[dayStem] : yinNobleBranchByDayStem[dayStem];
  const nobleIndex = branchIndexes.get(nobleBranch);
  const offset = getMonthGeneralOffset(monthGeneral, hourBranch);
  if (nobleIndex === undefined || offset === undefined) return undefined;
  const nobleGroundIndex = (nobleIndex + offset) % branches.length;
  const nobleGroundBranch = branches[nobleGroundIndex];
  const nobleGroundPalace = palaceForBranch(index, nobleGroundBranch);
  if (!nobleGroundPalace) return undefined;

  const isForward = nobleForwardGroundBranches.has(nobleGroundBranch);
  const targets = earthPrivateDoorTargets.map(({ name, step }) => ({
    name, branch: branches[(nobleGroundIndex + (isForward ? step : -step) + branches.length) % branches.length],
  }));
  const labels = branchLabels(index, targets);
  return labels && { monthGeneral, nobleType, nobleBranch, nobleGroundBranch, nobleGroundPalace,
    direction: isForward ? '顺行' : '逆行', labels };
}

const lostRoutes: Record<string, { position: string; route: string }> = catalog.lostRoutes;

function getDiSiHuLabels(index: QimenPalaceIndex, hourBranch?: string): string[] | undefined {
  if (!hourBranch) return undefined;
  const hourIndex = branchIndexes.get(hourBranch);
  if (hourIndex === undefined) return undefined;
  return branchLabels(
    index,
    diSiHuOffsets.map((item) => ({
      name: item.name,
      branch: branches[(hourIndex + item.offset) % 12],
    })),
  );
}

function getTingTingBaiJianLabels(
  index: QimenPalaceIndex,
  monthGeneral?: string,
  hourBranch?: string,
): { monthGeneral: string; tingTing: string[]; baiJian: string[] } | undefined {
  const tingTing = getMonthGeneralTargetLabels(index, tingTingBaiJianTargets.tingTing, monthGeneral, hourBranch);
  const baiJian = getMonthGeneralTargetLabels(index, tingTingBaiJianTargets.baiJian, monthGeneral, hourBranch);
  return tingTing && baiJian && { monthGeneral: tingTing.monthGeneral, tingTing: tingTing.labels, baiJian: baiJian.labels };
}

export function pushXingDeKaiHeCombo(ctx: BoardComboContext, out: QimenPatternCombo[]): void {
  const xingDe = ctx.solarTerm ? xingDeBySolarTerm[ctx.solarTerm] : undefined;
  const polarity = getStarPolarity(ctx.zhiFu);
  if (!ctx.solarTerm || !ctx.hourBranch || !ctx.zhiFu || !xingDe || !polarity) return;

  const dePalace = palaceForBranch(ctx.palaces, xingDe.deBranch);
  const xingPalace = palaceForBranch(ctx.palaces, xingDe.xingBranch);
  if (!dePalace || !xingPalace) return;

  const hourGanZhi =
    ctx.hourGanZhi || (ctx.hourStem && ctx.hourBranch ? `${ctx.hourStem}${ctx.hourBranch}` : '');
  const xunShouGanZhi = getXunShouGanZhi(hourGanZhi);
  const sanJia = xunShouGanZhi ? sanJiaByXun[xunShouGanZhi] : undefined;
  const hourLabel = hourGanZhi ? `${hourGanZhi}时` : `${ctx.hourBranch}时`;
  const state = getXingDeOpenCloseState(ctx.hourBranch, xingDe, polarity);
  const sanJiaText =
    hourGanZhi && xunShouGanZhi && sanJia ? `${hourGanZhi}属${xunShouGanZhi}旬（${sanJia}），` : '';

  out.push(emit("xingDeKaiHe",
             [ctx.solarTerm, ctx.hourBranch, ctx.zhiFu, xingDe.baseTerm, xingDe.deBranch, xingDe.xingBranch, sanJiaText, hourLabel, state.gateState, polarity, state.openClose, state.advice, dePalace.name, xingPalace.name],
             [`${ctx.solarTerm}属${xingDe.baseTerm}三气：德在${xingDe.deBranch}、刑在${xingDe.xingBranch}`, `${hourLabel}：${state.gateState}，${state.openClose}`, `值符${ctx.zhiFu}为${polarity}`, `坐阳德：${xingDe.deBranch}支${dePalace.name}`, `击阴刑：${xingDe.xingBranch}支${xingPalace.name}`, ...(hourGanZhi && xunShouGanZhi && sanJia ? [`${hourGanZhi}属${xunShouGanZhi}旬：${sanJia}`] : [])],
           ));
}

export function pushStrategicDirectionCombos(ctx: BoardComboContext, out: QimenPatternCombo[]): void {
  const { byStar, byDoor, byGod, byGong, byHeavenStem } = ctx.palaces;
  const place = (branch?: string) => branch ? palaceForBranch(ctx.palaces, branch) : undefined;
  const monthGeneral = ctx.actualSolarTerm ? monthGeneralBySolarTerm[ctx.actualSolarTerm] : undefined;
  const monthTargets = (targets: typeof tianMaTargets) =>
    getMonthGeneralTargetLabels(ctx.palaces, targets, monthGeneral, ctx.hourBranch);
  const tianYiPalace = ctx.zhiFu ? byStar[ctx.zhiFu] : undefined;
  const zhiShiPalace = ctx.zhiShi ? byDoor[ctx.zhiShi] : undefined;
  const jiuTianPalace = byGod.九天;
  const jiuDiPalace = byGod.九地;
  const openClose = tianYiPalace && catalog.openClose.find(({ palaces }) => palaces.includes(tianYiPalace.gong));
  if (tianYiPalace && openClose) {
    const { gong, name } = tianYiPalace;
    out.push(emit('zhiFuOpenClose', [gong, ctx.zhiFu, name, openClose.name, openClose.advice],
      undefined, { tone: openClose.tone as QimenPatternCombo['tone'], palace: gong }));
  }
  runDirectionRules(out, ['sanShengDi', 'tianYiJiChong', 'wuBuJi', 'quSan', 'biWu'], {
    ctx, tianYiPalace, jiuTianPalace, jiuDiPalace, zhiShiPalace, shengMenPalace: byDoor.生门,
    tianYiOppositePalace: tianYiPalace && byGong[palaceOppositeMap[tianYiPalace.gong]],
  });

  if (ctx.zhiShi && zhiShiPalace?.shenPan.god && eightGods.has(zhiShiPalace.shenPan.god)) {
    const { gong, name, shenPan: { god } } = zhiShiPalace;
    out.push(emit('baJiangHuiMen', [gong, ctx.zhiShi, name, god], undefined, { palace: gong }));
  }

  const youDuBranch = ctx.dayStem ? youDuBranchByDayStem[ctx.dayStem] : undefined;
  const luDuBranch = youDuBranch && oppositeBranches.get(youDuBranch);
  const xunShouGanZhi = getXunShouGanZhi(ctx.activeGanZhi);
  const tianMuDiEr = xunShouGanZhi ? tianMuDiErByXun[xunShouGanZhi] : undefined;
  const guXu = xunShouGanZhi ? guXuByXun[xunShouGanZhi] : undefined;
  const labels = (branches: string[]) => branchLabels(ctx.palaces, branches.map((branch) => ({ branch })));
  const tianGang = monthTargets(tianGangTargets);
  const tianGangBranch = tianGang?.targetBranches[0];
  const dayStem = ctx.dayStem || ctx.dayGanZhi?.charAt(0);
  const dayBranch = ctx.dayBranch || ctx.dayGanZhi?.charAt(1);
  const qingLongStem = xunShouGanZhi ? dunJiaStemByXun[xunShouGanZhi] : undefined;
  const qingLongPalace = qingLongStem ? byHeavenStem[qingLongStem] : undefined;
  runDirectionRules(out, [
    'youDuLuDu', 'tianMuDiEr', 'xunGuXu', 'tianMaDirection', 'tianGangTime', 'lostRoute',
    'tianSanMenDiSiHu', 'earthPrivateDoor', 'tingTingBaiJian', 'tianMenDiHuTaiYinQingLong',
  ], {
    ctx, youDuBranch, luDuBranch, youDuPalace: place(youDuBranch), luDuPalace: place(luDuBranch),
    xunShouGanZhi, tianMuDiEr, tianMuPalace: place(tianMuDiEr?.tianMu.branch),
    diErPalace: place(tianMuDiEr?.diEr.branch), guXu,
    guLabels: guXu && labels(guXu.gu), xuLabels: guXu && labels(guXu.xu),
    tianMa: monthTargets(tianMaTargets), tianGang, tianGangBranch, tianGangPalace: place(tianGangBranch),
    lostRoute: tianGangBranch && lostRoutes[tianGangBranch],
    tianSanMen: monthTargets(tianSanMenTargets),
    diSiHuLabels: ctx.monthBranch && getDiSiHuLabels(ctx.palaces, ctx.hourBranch),
    dayStem, dayBranch, earthPrivateDoor: getEarthPrivateDoorLabels(ctx.palaces, dayStem, dayBranch, monthGeneral, ctx.hourBranch),
    tingTingBaiJian: getTingTingBaiJianLabels(ctx.palaces, monthGeneral, ctx.hourBranch),
    qingLongStem, qingLongPalace, tianMenPalace: byHeavenStem.戊, diHuPalace: byHeavenStem.己,
    guoTaiYinPalace: byHeavenStem.丁,
  });

  if (ctx.activeGanZhi && xunShouGanZhi && qingLongStem && qingLongPalace) {
    const roleLabels = [`大将取本旬六甲遁${qingLongStem}所在${qingLongPalace.name}`];
    for (const [stem, role] of Object.entries(catalog.campRoles)) {
      const palace = byHeavenStem[stem];
      if (palace) roleLabels.push(`${role}取天盘${stem}所在${palace.name}`);
    }
    if (roleLabels.length === 7) {
      out.push(emit('campLayout', [ctx.activeGanZhi, xunShouGanZhi, roleLabels.join('，')], roleLabels));
    }
  }

  if (ctx.hourStem && (yangHourStems.has(ctx.hourStem) || yinHourStems.has(ctx.hourStem))) {
    const [summary, source] = catalog.hostGuest[yangHourStems.has(ctx.hourStem) ? 'yang' : 'yin'];
    const values = [ctx.hourStem];
    out.push(emit('yangYinHourHostGuest', [fillText(summary, values)], [fillText(source, values)]));
  }

  const dayGanZhi = ctx.dayGanZhi || (ctx.dayStem && ctx.dayBranch ? ctx.dayStem + ctx.dayBranch : undefined);
  const daJiangJunBranch = ctx.yearBranch ? daJiangJunBranchByYearBranch[ctx.yearBranch] : undefined;
  runDirectionRules(out, [
    'xunZhongDiBingDay', 'daJiangJunDirection', 'taiSuiDirection', 'yueJianDirection',
    'taiYinDirection', 'fourGodDirections', 'heKuiDirection',
  ], {
    ctx, dayGanZhi, diBing: dayGanZhi && xunZhongDiBingDay[dayGanZhi],
    daJiangJunBranch, daJiangJunPalace: place(daJiangJunBranch), taiSuiPalace: place(ctx.yearBranch),
    yueJianPalace: place(ctx.monthBranch), taiYinPalace: byGod.太阴, jiuTianPalace, jiuDiPalace,
    liuHePalace: byGod.六合, heKuiPalace: place('戌'),
  });

  const wuJiang = ctx.dayBranch ? wuJiangDirectionByDayBranch[ctx.dayBranch] : undefined;
  if (ctx.dayBranch && wuJiang) {
    const { palace, direction } = wuJiang;
    out.push(emit('wuJiangDirection', [ctx.dayBranch, direction, getPalaceName(ctx.palaces, palace)], undefined, { palace }));
  }
  const xiongBranch = ctx.monthBranch ? xiongBranchByMonthBranch[ctx.monthBranch] : undefined;
  const ciBranch = xiongBranch && oppositeBranches.get(xiongBranch);
  runDirectionRules(out, ['shiZhongJiangXing', 'xiongCiDirection'], {
    ctx, shiZhongHour: ctx.dayBranch && shiZhongJiangXingHourByDayBranch[ctx.dayBranch],
    xiongBranch, ciBranch, xiongPalace: place(xiongBranch), ciPalace: place(ciBranch),
  });
  const attackAvoidance = ctx.dayStem ? attackAvoidanceByDayStem[ctx.dayStem] : undefined;
  if (attackAvoidance) {
    const palaceNames = attackAvoidance.palaces.map((palace) => getPalaceName(ctx.palaces, palace));
    out.push(emit('dayStemAttackAvoidance', [ctx.dayStem, attackAvoidance.direction, palaceNames.join('、')]));
  }
}
