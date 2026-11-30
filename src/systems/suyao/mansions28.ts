import { SolarDay } from 'tyme4ts';
import { freezeJsonValue } from '../../json-value';
import { Astronomy } from '../astronomy/engine';
import { getDayTwentyEightStar } from '../almanac/rules';
import {
  EARTHLY_BRANCHES,
  TWENTY_EIGHT_STARS,
  getTwentyEightStarSevenStar,
  isKe,
  isSheng,
  type SevenStarName,
  type Wuxing,
} from '../ganzhi-foundation';
import { locateMansion, mansionBoundaries } from '../qizheng/mansions';

const QUADRANTS = ['东方青龙', '北方玄武', '西方白虎', '南方朱雀'] as const;
// 《玉匣记·二十八宿值日吉凶歌》择日象意节录改述，星名与禽名从项目黄历。
const DATE_SELECTION_IMAGES = [
  '造作兴家，宜嫁娶，慎修坟安葬', '造作多阻，慎嫁娶安葬', '慎动土、嫁娶与行船',
  '置产兴宅，婚葬皆可参照', '慎兴造、嫁娶及安葬', '兴宅纳财，宜嫁娶修造',
  '宜修造、安葬与开门放水', '田宅聚财，宜修造与开门', '田宅难兴，慎兴造嫁娶',
  '慎兴造、埋葬及开门', '慎兴工开门，多守成', '慎建高堂、埋葬与放水',
  '开门纳财，宜兴造嫁娶', '田蚕丰足，宜兴宅及婚葬', '造作可用，慎安葬与开门放水',
  '宜竖柱开门及嫁娶', '田宅丰足，宜造作婚葬', '置田可参，慎婚葬与开门',
  '宜安葬、嫁娶与开门放水', '慎兴造安葬，防资财耗损', '利造作开门，慎婚葬',
  '宜兴造开门，慎安葬', '安葬可参，慎动土与嫁娶', '慎造作、安葬及开门放水',
  '可参新建，慎安葬与放水', '宜造作、婚葬及开门', '慎建宅、安葬与嫁娶',
  '临水营建，宜婚葬安宅',
] as const;
// 《四翼附编》卷三「二十八宿，改正五行」。禽五行与宿名所带七曜各有口径。
const ANIMAL_ELEMENTS = [
  '金', '火', '土', '木', '火', '水', '金',
  '木', '木', '水', '木', '土', '木', '土',
  '金', '土', '金', '水', '木', '金', '金',
  '水', '土', '火', '火', '火', '土', '水',
] as const satisfies readonly Wuxing[];
const YAO_PLANETS: Record<SevenStarName, string> = {
  日: '太阳', 月: '月亮', 火: '火星', 水: '水星', 木: '木星', 金: '金星', 土: '土星',
};
// 七曜生扶以日属火、月属水配入五行。
const YAO_ELEMENTS: Record<SevenStarName, Wuxing> = {
  日: '火', 月: '水', 火: '火', 水: '水', 木: '木', 金: '金', 土: '土',
};

const dayStarMetadata = new Map(Array.from({ length: 7 }, (_, weekday) =>
  EARTHLY_BRANCHES.slice(0, 4).map((branch) => {
    const star = getDayTwentyEightStar(weekday, branch);
    return [star.name, star] as const;
  }),
).flat());

export const TRADITIONAL_MANSIONS_28 = freezeJsonValue(TWENTY_EIGHT_STARS.map((name, index28) => {
  const { animal, direction, luck } = dayStarMetadata.get(name)!;
  const yao = getTwentyEightStarSevenStar(name);
  return {
    index28,
    name,
    mansionName: `${name}宿`,
    fullName: `${name}${yao}${animal}`,
    quadrant: QUADRANTS[Math.floor(index28 / 7)],
    direction,
    yao,
    yaoName: `${yao}曜`,
    planet: YAO_PLANETS[yao],
    yaoElement: YAO_ELEMENTS[yao],
    animal,
    animalElement: ANIMAL_ELEMENTS[index28],
    luck,
    dateSelectionImage: DATE_SELECTION_IMAGES[index28],
  };
}));
export type TraditionalMansion = (typeof TRADITIONAL_MANSIONS_28)[number];
const mansionsByName: ReadonlyMap<string, TraditionalMansion> = new Map(
  TRADITIONAL_MANSIONS_28.map((mansion) => [mansion.name, mansion]),
);

export function calculateDutyMansion28(date: { year: number; month: number; day: number }): TraditionalMansion {
  const solarDay = SolarDay.fromYmd(date.year, date.month, date.day);
  const weekday = solarDay.getWeek().getIndex();
  const dayBranch = solarDay.getLunarDay().getSixtyCycle().getEarthBranch().getName();
  return mansionsByName.get(getDayTwentyEightStar(weekday, dayBranch).name)!;
}

export function calculateNatalMansions28(date: { year: number; month: number; day: number }, utcMs: number) {
  const time = new Date(utcMs);
  const boundaries = mansionBoundaries(time);
  const locate = (longitude: number) => {
    const { xiu, xiuDegree } = locateMansion(longitude, boundaries);
    return { mansion: mansionsByName.get(xiu)!, longitude, degreeInMansion: xiuDegree };
  };

  return {
    duty: calculateDutyMansion28(date),
    astronomical: {
      basis: '地心黄经与当日距星黄经边界',
      sun: locate(Astronomy.Ecliptic(Astronomy.GeoVector(Astronomy.Body.Sun, time, true)).elon),
      moon: locate(Astronomy.EclipticGeoMoon(time).lon),
    },
  };
}

function elementRelation(a: Wuxing, b: Wuxing) {
  if (a === b) return '同气';
  if (isSheng(a, b)) return '甲生乙';
  if (isSheng(b, a)) return '乙生甲';
  return isKe(a, b) ? '甲克乙' : '乙克甲';
}

export function calculateMansion28Pair(a: TraditionalMansion, b: TraditionalMansion) {
  const directionDistance = Math.abs(Math.floor(a.index28 / 7) - Math.floor(b.index28 / 7));
  const quadrantRelation = directionDistance === 0 ? '四象同宫' : directionDistance === 2 ? '四象相冲' : '四象相邻';
  const animalRelation = elementRelation(a.animalElement, b.animalElement);
  const yaoRelation = elementRelation(a.yaoElement, b.yaoElement);
  return {
    person1: a,
    person2: b,
    animalRelation,
    quadrantRelation,
    yaoRelation,
    yaoSupports: yaoRelation === '同气' || yaoRelation === '甲生乙' || yaoRelation === '乙生甲',
    summary: `${a.fullName} × ${b.fullName}｜禽五行 ${a.animalElement}／${b.animalElement} · ${animalRelation}｜${quadrantRelation}｜七曜 ${yaoRelation}`,
  };
}
