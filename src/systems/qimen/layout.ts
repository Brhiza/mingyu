import { fillText } from './rule-text';
import catalog from './data/layout-catalog.json';
import { getXunHead, getStemIndex } from '../ganzhi-foundation';
import { SIXTY_CYCLE_INDEX as cycleIndexes } from '../shared/ganzhi-constants';
import { mod } from '../shared/declarative';
import type { QimenData, QimenJiuGongGe } from './types';
import { HOME_DOOR_BY_GONG, QIMEN_PALACE_ELEMENTS, hourStemTombs, palaceStars as stars, palacePositions as positions } from './palace';
import { CLOCKWISE_GONGS as path } from '../compass';

export type QimenMethod = 'zhuanpan' | 'feipan';
export type QimenFeipanMode = 'star-only' | 'all-fly';
export type QimenCenterPalace = 'kun2' | 'yang-gen8-yin-kun2';

export type QimenPalaceWithHiddenStem = QimenJiuGongGe & {
  anGan: { stem: string; method: 'zhishi-fly' };
};

export function resolveCenterPalaceTarget(isYangDun: boolean, centerPalace: QimenCenterPalace = 'kun2'): 2 | 8 {
  if (centerPalace !== 'kun2' && centerPalace !== 'yang-gen8-yin-kun2') {
    throw new Error(`未知的中五宫寄宫口径: ${String(centerPalace)}`);
  }
  return centerPalace === 'yang-gen8-yin-kun2' && isYangDun ? 8 : 2;
}

export function describeDayHourJu(data: Pick<QimenData, 'juMethod' | 'timeInfo'>) {
  const method = data.juMethod ?? data.timeInfo?.juMethod;
  return method === 'zhirun' ? '置闰法' : method === 'maoshan' ? '茅山道人法' : '拆补法';
}

export function describeQimenLayout(data: Pick<QimenData, 'method' | 'isYangDun' | 'centerPalace' | 'feipanMode'>) {
  if (data.method === 'feipan' && data.feipanMode === 'all-fly') return '飞盘法·九宫全飞（含中门、九神，中五不寄）';
  const host = resolveCenterPalaceTarget(data.isYangDun, data.centerPalace) === 8 ? '艮八' : '坤二';
  const policy = data.centerPalace === 'yang-gen8-yin-kun2' ? `阳艮阴坤·本局寄${host}` : '一律寄坤二';
  if (data.method === 'feipan') return `飞盘法·星飞门转（九星实落，门神遇中${policy}）`;
  return data.centerPalace === 'yang-gen8-yin-kun2' ? `转盘法·${policy}` : '转盘法';
}

const instruments = [...'戊己庚辛壬癸丁丙乙'];
const rotatingStars = path.map(gong => stars[gong - 1]);
const doors = path.map(gong => HOME_DOOR_BY_GONG[gong]);
const feipanDoors = positions.map((_, index) => index === 4 ? '中门' : HOME_DOOR_BY_GONG[index + 1]);
const gods = catalog.gods;
const starIndexes = new Map(stars.map((star, index) => [star, index]));
const instrumentIndexes = new Map(instruments.map((stem, index) => [stem, index]));
const doorIndexes = new Map(doors.map((door, index) => [door, index]));
const pathIndexes = Int8Array.from({ length: 10 }, (_, gong) => path.indexOf(gong));

let chartFeipanMode: QimenFeipanMode | undefined;

/** 为同步排盘器内部的三参数值使调用传入口径，调用结束即恢复。 */
export function withQimenFeipanMode<T>(mode: QimenFeipanMode | undefined, generateChart: () => T): T {
  const previousMode = chartFeipanMode;
  chartFeipanMode = mode;
  try {
    return generateChart();
  } finally {
    chartFeipanMode = previousMode;
  }
}

function validateDirectionAndMethod(isYangDun: boolean, method: QimenMethod) {
  if (typeof isYangDun !== 'boolean') throw new Error(`阴阳遁标记必须是布尔值，收到 ${String(isYangDun)}。`);
  if (method !== 'zhuanpan' && method !== 'feipan') throw new Error(`未知的奇门排盘方法: ${String(method)}`);
}

function cyclePosition(ganZhi: string) {
  const index = cycleIndexes.get(ganZhi) ?? -1;
  if (index < 0) throw new Error(`无法识别干支 "${ganZhi}"。`);
  return index;
}

/** 六甲遁于六仪；其余干支取自身天干。 */
export function getDunJiaStem(ganZhi: string) {
  const index = cyclePosition(ganZhi);
  return index % 10 === 0 ? instruments[Math.floor(index / 10)] : ganZhi[0];
}

export function describeQimenStem(cycle?: string) {
  if (!cycle) return '';
  return cycle[0] === '甲' ? `甲（${cycle}遁${getDunJiaStem(cycle)}）` : cycle[0];
}

/** 地盘中干随转盘所选寄宫。飞盘实落中五，不能沿用寄坤的转盘默认。 */
export function findDiPanByStem(data: QimenData, stem?: string) {
  if (!stem) return;
  const palace = data.jiuGongGe.find(p => p.diPan.stem === stem);
  if (palace?.gong !== 5 || data.method === 'feipan') return palace;
  const target = resolveCenterPalaceTarget(data.isYangDun, data.centerPalace);
  return data.jiuGongGe.find(p => p.gong === target) ?? palace;
}

/** 根据时柱干支计算所属旬首及遁仪（如 甲子戊）。 */
export function formatQimenXunHead(hourGanzhi?: string): string | undefined {
  if (!hourGanzhi || !cycleIndexes.has(hourGanzhi)) return undefined;
  const head = getXunHead(hourGanzhi);
  return head + getDunJiaStem(head);
}

/** 旬首所遁六仪在地盘的宫位决定值符和值使。 */
export function getZhiFuZhiShiByGanZhi(
  ganZhi: string, layout: { isYangDun: boolean; juShu: number }, centerPalace: QimenCenterPalace = 'kun2',
  feipanMode: QimenFeipanMode = chartFeipanMode ?? 'star-only',
) {
  const xun = Math.floor(cyclePosition(ganZhi) / 10);
  if (typeof layout.isYangDun !== 'boolean' || !Number.isInteger(layout.juShu) || layout.juShu < 1 || layout.juShu > 9) throw new Error('奇门局数或阴阳遁无效。');
  const xunShouPalace = mod(layout.juShu - 1 + (layout.isYangDun ? xun : -xun), 9) + 1;
  const zhiFu = stars[xunShouPalace - 1];
  const target = resolveCenterPalaceTarget(layout.isYangDun, centerPalace);
  const zhiShi = feipanMode === 'all-fly'
    ? feipanDoors[xunShouPalace - 1]
    : doors[pathIndexes[xunShouPalace === 5 ? target : xunShouPalace]];
  return { zhiFu, zhiShi, xunShouPalace };
}

/** 仅时家检查六甲、六癸、时干入墓和五不遇。 */
export function checkSpecialHourConditions(hour: string, day: string) {
  const index = cyclePosition(hour), hourStem = hour[0], dayStem = day[0];
  const isLiuJiaHour = index % 10 === 0, isLiuGuiHour = index % 10 === 9;
  const tomb = hourStemTombs[hourStem];
  const isShiGanRuMu = tomb?.branch === hour[1];
  const isWuBuYuShi = getStemIndex(hourStem) === (getStemIndex(dayStem) + 6) % 10;
  let description = '';
  if (isLiuJiaHour) description += catalog.hourConditions.jia;
  if (isLiuGuiHour) description += catalog.hourConditions.gui;
  if (isShiGanRuMu) description += fillText(catalog.hourConditions.tomb, ['乙丙丁'.includes(hourStem) ? '三奇时干入墓' : '时干入墓', hour, hourStem, tomb.palace, hour[1]]);
  if (isWuBuYuShi) description += fillText(catalog.hourConditions.wuBuYu, [dayStem, hourStem]);
  return { isLiuJiaHour, isLiuGuiHour, isShiGanRuMu, isWuBuYuShi, description };
}

/** 值使从旬首宫按旬内步数飞宫，默认落中五时寄宫；全飞盘九宫时允许直落中五。 */
export function resolveZhiShiLandingPalace(
  isYangDun: boolean, zhiShi: string, ganZhi: string, startPalace?: number, method: QimenMethod = 'zhuanpan',
  centerPalace: QimenCenterPalace = 'kun2', allowCenter = false,
) {
  validateDirectionAndMethod(isYangDun, method);
  const centerTarget = resolveCenterPalaceTarget(isYangDun, centerPalace);
  const doorHome = allowCenter ? feipanDoors.indexOf(zhiShi) + 1 : path[doorIndexes.get(zhiShi) ?? -1];
  if (!doorHome) throw new Error(`找不到值使门 "${zhiShi}"。`);
  const start = startPalace ?? doorHome;
  if (!Number.isInteger(start) || start < 1 || start > 9) throw new Error(`无效九宫编号 "${start}"。`);
  const steps = cyclePosition(ganZhi) % 10;
  const palace = mod(start - 1 + (isYangDun ? steps : -steps), 9) + 1;
  return palace === 5 && !allowCenter ? centerTarget : palace;
}

/** 布地盘、天盘、人盘和神盘；转盘天禽随寄宫主星，飞盘保留中宫，支持九星单飞与门星神全飞盘。 */
export function arrangeJiuGongGe(
  isYangDun: boolean, juShu: number, zhiFu: string, zhiShi: string,
  ganzhi: { hour: string }, method: QimenMethod = 'zhuanpan', centerPalace: QimenCenterPalace = 'kun2',
  feipanMode: QimenFeipanMode = 'star-only',
): QimenPalaceWithHiddenStem[] {
  validateDirectionAndMethod(isYangDun, method);
  const centerTarget = resolveCenterPalaceTarget(isYangDun, centerPalace);
  if (!Number.isInteger(juShu) || juShu < 1 || juShu > 9) throw new Error(`奇门局数必须是 1-9 的整数，收到 ${String(juShu)}。`);
  if (!ganzhi || typeof ganzhi.hour !== 'string') throw new Error('奇门排盘必须提供时辰干支。');
  const dunStem = getDunJiaStem(ganzhi.hour);
  const home = (starIndexes.get(zhiFu) ?? -1) + 1;
  if (!home) throw new Error(`找不到值符星 "${zhiFu}"。`);
  const step = isYangDun ? 1 : -1;

  const palaces: QimenPalaceWithHiddenStem[] = positions.map(([name, direction], i) => ({
    gong: i + 1, name, direction, element: QIMEN_PALACE_ELEMENTS[i + 1],
    tianPan: { star: '', stem: '' }, diPan: { stem: '' }, renPan: { door: '' }, shenPan: { god: '' },
    anGan: { stem: '', method: 'zhishi-fly' },
  }));
  for (let i = 0; i < 9; i++) palaces[mod(juShu - 1 + step * i, 9)].diPan.stem = instruments[i];

  const firstHiddenStem = instrumentIndexes.get(dunStem);
  if (firstHiddenStem === undefined) throw new Error(`找不到遁干 "${dunStem}" 的落宫。`);
  let landing = mod(juShu - 1 + step * firstHiddenStem, 9) + 1;
  const isAllFly = method === 'feipan' && feipanMode === 'all-fly';
  if (method === 'zhuanpan' && landing === 5) landing = centerTarget;
  const doorLanding = resolveZhiShiLandingPalace(isYangDun, zhiShi, ganzhi.hour, home, method, centerPalace, isAllFly);
  // 值使落宫起主动干（逢甲取本旬遁仪），若值使落宫地盘干与时干相同则转中五宫起布，按阳顺阴逆飞布九宫。
  const anGanStart = palaces[doorLanding - 1].diPan.stem === dunStem ? 5 : doorLanding;
  for (let i = 0; i < 9; i++) {
    const palace = palaces[mod(anGanStart - 1 + step * i, 9)];
    palace.anGan.stem = instruments[(firstHiddenStem + i) % 9];
  }


  if (method === 'zhuanpan') {
    const hostStar = stars[centerTarget - 1];
    const starStart = rotatingStars.indexOf(zhiFu === '天禽' ? hostStar : zhiFu);
    const palaceStart = pathIndexes[landing];
    for (let i = 0; i < 8; i++) {
      const palace = palaces[path[(palaceStart + i) % 8] - 1];
      const star = rotatingStars[(starStart + i) % 8];
      palace.tianPan.star = star;
      palace.tianPan.stem = palaces[starIndexes.get(star)!].diPan.stem;
      if (star === hostStar) {
        palace.tianPan.companionStar = '天禽';
        palace.tianPan.companionStem = palaces[4].diPan.stem;
      }
    }
  } else {
    for (let i = 0; i < 9; i++) {
      const star = stars[mod(home - 1 + step * i, 9)];
      const palace = palaces[mod(landing - 1 + step * i, 9)];
      palace.tianPan.star = star;
      palace.tianPan.stem = palaces[starIndexes.get(star)!].diPan.stem;
    }
  }

  if (isAllFly) {
    const doorHomeIdx = feipanDoors.indexOf(zhiShi);
    const feipanGods = isYangDun ? catalog.feipanGodsYang : catalog.feipanGodsYin;
    for (let i = 0; i < 9; i++) {
      palaces[mod(doorLanding - 1 + step * i, 9)].renPan.door = feipanDoors[mod(doorHomeIdx + step * i, 9)];
      palaces[mod(landing - 1 + step * i, 9)].shenPan.god = feipanGods[i];
    }
    return palaces;
  }

  const doorStart = doorIndexes.get(zhiShi) ?? -1;
  const doorPalaceStart = pathIndexes[doorLanding];
  const godPalaceStart = pathIndexes[landing === 5 ? centerTarget : landing];
  for (let i = 0; i < 8; i++) {
    palaces[path[(doorPalaceStart + i) % 8] - 1].renPan.door = doors[(doorStart + i) % 8];
    palaces[path[mod(godPalaceStart + (isYangDun ? -i : i), 8)] - 1].shenPan.god = gods[i];
  }
  return palaces;
}
