import { getElementLifeStage } from '../ganzhi-foundation';

/** 六爻五行十二长生：水土同宫，皆顺行。 */
export function getShiErGong(wuxing: string, branch: string): string {
  return getElementLifeStage(wuxing, branch, 'follow-water');
}
