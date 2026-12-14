import { aspectOrbText } from './degree-text';
import { resolveQizhengOptions } from '../defaults';
import type { QizhengData } from '../qizheng';
import { exactSky, matchAspect, sortAspects, starsAt } from './chart-geometry';
import { qizhengStarName } from './tradition';

type Stars = QizhengData['stars'];
type Transits = QizhengData['aspects'];

const slow = new Set(['木星', '土星', '罗睺', '计都', '紫炁', '月孛']);
export const isSlowAnnualStar = (name: string) => slow.has(qizhengStarName(name) ?? name);

function cross(stars: Stars, natal: Stars) {
  return sortAspects(stars.flatMap(a => natal.flatMap(b => matchAspect(a, b, true))));
}

/** 与单点排盘共用同刻宿界、日距、顺逆、庙旺和吊照。 */
export function slowSampleAt(data: QizhengData, timestamp: number) {
  const palaces = new Map(data.twelvePalaces.map(p => [p.signIndex, p]));
  const stars = starsAt(palaces, exactSky(timestamp, resolveQizhengOptions(data.input.options)))
    .filter(s => isSlowAnnualStar(s.name));
  return { stars, transits: cross(stars, data.stars) };
}

export function visibleQizhengTransits(transits: Transits, annual: boolean) {
  // 流曜罗睺与本命计都来自不同历元，不能套同一盘罗计必然相对的去重规则。
  return transits.filter(t => t.type !== '六合' && (!annual || isSlowAnnualStar(t.star1.replace(/^流曜/u, ''))));
}

export function extraSextileFacts(aspects: Transits, detailed: boolean, annual = false) {
  const hits = aspects.filter(t => t.type === '六合' && (!annual || isSlowAnnualStar(t.star1.replace(/^流曜/u, ''))));
  if (!hits.length) return '';
  const extra = detailed ? '：' + hits.map(t => `${t.star1}与${t.star2}偏${aspectOrbText(t.orb, t.allowedOrb)}°`).join('、') : '';
  return `另有六十度六合${hits.length}项，仅列角度对照，不作主断${extra}。`;
}

// P03 黄经总岁差 p_A（Capitaine 等 2005 表 4，角秒）。仅用于标量对照，不替换原盘真黄道相位。
function generalPrecession(timestamp: number) {
  const t = (timestamp - Date.UTC(2000, 0, 1, 12)) / (36525 * 86400000);
  return t * (5028.796195 + t * (1.1054348 + t * (0.00007964 + t * (-0.000023857 - t * 0.0000000383)))) / 3600;
}

export function precessionContrast(data: QizhengData, timestamp: number, stars: Stars, primary: Transits, annual: boolean) {
  const delta = generalPrecession(timestamp) - generalPrecession(data.basis.utcTimestamp);
  if (Math.abs(delta) < 0.05) return '';
  const shifted = data.stars.map(s => ({ ...s, longitude: s.longitude + delta }));
  const secondary = visibleQizhengTransits(cross(stars, shifted), annual);
  const changes = (a: Transits, b: Transits) => a
    .filter(t => !b.some(u => u.star1 === t.star1 && u.star2 === t.star2 && u.type === t.type))
    .map(t => t.star1 + '与' + t.star2 + t.type);
  const plus = changes(secondary, primary), minus = changes(primary, secondary);
  const detail = [
    plus.length ? '增' + plus.join('、') : '',
    minus.length ? '减' + minus.join('、') : '',
  ].filter(Boolean).join('；');
  return '跨历元岁差校正Δψ=' + (delta >= 0 ? '+' : '') + delta.toFixed(3) + '°（P03 总岁差标量近似，仅平移本命黄经对照，不替换盘面）' +
    (detail ? '：' + detail : '：吊照清单不变，偏差角另计') + '。';
}
