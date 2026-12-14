import { getElementLifeStage } from '../ganzhi-foundation';

/** 六爻五行十二长生：水土同宫，皆顺行。 */
export function getShiErGong(wuxing: string, branch: string): string {
  return getElementLifeStage(wuxing, branch, 'follow-water');
}

/** 伏神没有自己的动变，按伏神月令取旺相逢巳论生，休囚死逢巳论绝。 */
export function hiddenEarthEndsAtSi(element: string, branch: string, season: string) {
  return element === '土' && branch === '巳' && season !== '旺' && season !== '相';
}
