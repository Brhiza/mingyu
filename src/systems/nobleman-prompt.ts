import { TIANYI_ALTERNATE, type TianyiDayNightTableId } from './shared/tianyi';
import type { LiurenShehaiMode } from './liuren/types';

/** 天将排布和四位盘共用起贵规则。默认值为旧盘未记录选项时的固定口径。 */
export function noblemanBasisText(
  chart: { guiRenTable?: TianyiDayNightTableId; dayNightMode?: string },
  daylightRule?: string,
  shehaiMode?: LiurenShehaiMode,
) {
  const table = chart.guiRenTable === TIANYI_ALTERNATE ? '甲羊戊庚牛' : '甲戊庚牛羊';
  const dayNight = chart.dayNightMode === 'sunrise-sunset'
    ? daylightRule?.replace(/。$/u, '') ?? '按当地日出日落分昼夜'
    : '卯至申昼占、酉至寅夜占';
  const order = shehaiMode === 'meng-zhong-ji' ? '孟仲季优先' : '深度优先';
  return `${table}；${dayNight}${shehaiMode ? `；涉害取法：${order}` : ''}`;
}
