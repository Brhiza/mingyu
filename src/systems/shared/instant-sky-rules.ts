import { lunarNodeLabel } from './sky-rule-labels';
import type { InstantData } from '../instant';
import { CLASSICAL_PLANETS } from '../astrology/constants';
import { classicalRulersAt } from '../astrology/dignities';
import { formatAstroHouseSystem } from '../prompt-format';

/** 即时盘沿用原始时刻与原选项，盘面和交付正文都不读浏览器当前偏好。 */
export function instantSkyRules({ input, qizheng, astrolabe }: InstantData) {
  if (!input) return '';
  if (qizheng) {
    const point = qizheng.mingDu;
    const node = lunarNodeLabel(input.qizhengOptions?.nodeModel ?? 'true');
    return point && Number.isFinite(point.xiuDegree) ? `${point.method}，命宫${point.signBranch}，命度${point.xiu}宿${point.xiuDegree.toFixed(4)}°，度主${point.duZhu}。罗计取${node}。`
      : `罗计取${node}。原记录未列命度。`;
  }
  if (!astrolabe?.basis?.houseSystem || !Array.isArray(astrolabe.points)) return '';
  const { termsMode, lotOfFortuneMode } = input.astroOptions ?? {};
  const { dayChart, requestedHouseSystem: requested, houseSystem } = astrolabe.basis;
  const house = (requested && requested !== houseSystem ? formatAstroHouseSystem(requested) + '回退至' : '')
    + formatAstroHouseSystem(houseSystem);
  const names = new Map(astrolabe.points.map(p => [p.id, p.name]));
  const terms = astrolabe.points.flatMap(p => {
    if (!CLASSICAL_PLANETS.some(id => id === p.id) || !Number.isFinite(p.longitude)) return [];
    const ruler = classicalRulersAt(p.longitude, dayChart, termsMode).term;
    return names.has(ruler) ? [p.name + '入' + names.get(ruler) + '界'] : [];
  });
  return `${house}宫位制，${dayChart ? '昼' : '夜'}盘。福点取${lotOfFortuneMode === 'ptolemy-constant' ? '恒定昼式' : '昼夜分式'}。\n`
    + `${termsMode === 'ptolemaic' ? '托勒密界' : '埃及界'}：${terms.join('、') || '缺少界主资料'}。`;
}
