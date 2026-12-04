import { formatReferenceClassics, type ReferenceClassicEntry } from '../classics/index';
import { doorElements } from './palace';
import { isKe } from '../ganzhi-foundation';
import type { QimenData } from './types';
import reference from '../qimen-reference.json';

export function formatQimenReference(data: QimenData, lifetime = false) {
  const prefix = lifetime ? '终身局基础盘' : '';
  return formatReferenceClassics(reference.classics as readonly ReferenceClassicEntry[], (entry) => {
    if (entry.id === 'qimen-yin-yang-dun-and-palaces') {
      return {
        matched: Boolean(data.jiuGongGe.length === 9 && data.zhiFu && data.zhiShi && Number.isFinite(data.juShu)),
        matchedCondition: `${prefix}${data.isYangDun ? '阳遁' : '阴遁'}${data.juShu}局九宫排布完整，值符${data.zhiFu}、值使${data.zhiShi}`,
      };
    }
    if (entry.id === 'qimen-door-palace-control') {
      const hasControl = (doorControls: boolean) => data.jiuGongGe.some((palace) => {
        const door = doorElements[palace.renPan.door];
        return palace.gong !== 5 && Boolean(door) &&
          (doorControls ? isKe(door, palace.element) : isKe(palace.element, door));
      });
      const hits = [hasControl(true) && '门迫（门克宫）', hasControl(false) && '宫迫（宫克门）'].filter(Boolean);
      return { matched: hits.length > 0, matchedCondition: `${prefix || '本盘'}实测命中${hits.join('、')}` };
    }
    return false;
  }, lifetime ? '经典资料摘要' : '经典依据');
}
