import type { ActiveDivinationState, DivinationFormStateSnapshot } from './divination-fields';
import type { DivinationFormMethod } from '../../../web/workspace/chart-tabs';
import { ZIWEI_CARD_SPREADS } from '../../../systems/ziwei-cards-meta';
import { YAPAI_SPREADS } from '../../../systems/yapai-meta';
import { getPendingSanshanRecastSlot } from './ritual-rng';
import { resolveGlobalZoneOffset, toOffsetIso } from '../../../web/global-time';
import { LENORMAND_SPREAD_LIST, TAROT_SPREAD_LIST } from './divination-catalog';

import { selectSpread, runesSpreadInfo, requiredDraw, nonemptyId } from './divination-form-draws';

const RANGE_CAPABLE_METHODS = new Set<DivinationFormMethod>([
  'liuyao', 'meihua', 'xiaoliuren', 'qimen', 'liuren', 'jinkoujue', 'taiyi', 'huangji-jingshi',
]);

export function supportsDivinationRange(
  s: { method: DivinationFormMethod; taiyiScope?: string; huangjiMode?: string },
): boolean {
  if (!RANGE_CAPABLE_METHODS.has(s.method)) return false;
  if (s.method === 'taiyi') return s.taiyiScope !== 'year';
  if (s.method === 'huangji-jingshi') return s.huangjiMode === 'datetime';
  return true;
}

export function validateDivinationRangeWindow(
  startDate: string, startTime: string, endDate?: string, endTime?: string,
  zone?: { timeZoneId?: string; timezone?: number; rangeEndOffset?: number },
): string | null {
  if (!endDate || !endTime) return '请选择时段范围的结束时刻（起始后 2 小时内）。';
  const start = resolveGlobalZoneOffset(startDate, startTime, zone, zone?.timezone);
  const end = resolveGlobalZoneOffset(endDate, endTime, zone, zone?.rangeEndOffset ?? zone?.timezone);
  if (start.error || end.error) return start.error ?? end.error!;
  const startMs = Date.parse(toOffsetIso(startDate, startTime, start.offsetHours));
  const endMs = Date.parse(toOffsetIso(endDate, endTime, end.offsetHours));
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || endMs - startMs > 7_200_000) {
    return '时段范围起占的结束时刻须晚于起始时刻，且区间不超过 2 小时。';
  }
  return null;
}

export function divinationTimeError(s: ActiveDivinationState | DivinationFormStateSnapshot): string | null {
  // 与组装载荷时的取时条件一致，旧草稿可能使用 now 或省略模式。
  if (s.timeMode !== 'custom' && s.timeMode !== 'range') return null;
  const zone = { timeZoneId: s.placeTimeZoneId, timezone: s.placeTimezone, rangeEndOffset: s.rangeEndOffset };
  if (s.timeMode === 'range' && supportsDivinationRange(s)) {
    return validateDivinationRangeWindow(s.customDate, s.customTime, s.rangeEndDate, s.rangeEndTime, zone);
  }
  if (!supportsDivinationRange(s) && !['horary', 'ssgw', 'sanshan-shengbei', 'ziwei-cards'].includes(s.method)
      && !(s.method === 'huangji-jingshi' && s.huangjiMode === 'six-day')) return null;
  return resolveGlobalZoneOffset(s.customDate, s.customTime, zone, s.placeTimezone).error ?? null;
}

export function validateDivinationFormInput(s: ActiveDivinationState | DivinationFormStateSnapshot): string | null {
  const clockError = divinationTimeError(s);
  if (clockError) return clockError;
  switch (s.method) {
    case 'liuyao':
      if (s.liuyaoCastMode === 'coins' && s.liuyaoCoinThrows.length < 6) return '请先摇满六爻，或点击「一键连摇」完成起卦。';
      if (s.liuyaoCastMode === 'yarrow' && s.liuyaoYarrowLines.length < 6) return '请先演满六爻，或点击「连演六爻」完成起卦。';
      return null;
    case 'meihua': {
      if (s.meihuaCastMode === 'character') {
        const chars = [...s.meihuaCharText.trim()];
        if (!chars.length) return '请先输入要测算的汉字。';
        const isPos = (raw?: string) => {
          const n = Number.parseInt(raw ?? '', 10);
          return Number.isInteger(n) && n >= 1;
        };
        if (chars.length === 1 && (!isPos(s.meihuaCharLeft) || !isPos(s.meihuaCharRight))) {
          return '单字测算请填写左/上与右/下两部笔画数。';
        }
        if ((chars.length === 2 || chars.length === 3)
            && !chars.every((_, i) => isPos(s.meihuaCharStrokes?.[i]))) {
          return `请补全这 ${chars.length} 个字的逐字笔画数。`;
        }
        if (chars.length >= 4 && chars.length <= 10
            && !chars.every((_, i) => {
              const t = s.meihuaCharTones?.[i];
              return typeof t === 'number' && t >= 1 && t <= 4;
            })) {
          return `请选全这 ${chars.length} 个字的传统平上去入声调。`;
        }
        return null;
      }
      const required = {
        number: [s.meihuaNumber, '请先输入起卦数字。'],
        sound: [s.meihuaSoundCount, '请先输入声响次数。'],
        time: null,
        direction: null,
        random: null,
      }[s.meihuaCastMode];
      return required && !required[0]?.trim() ? required[1]! : null;
    }
    case 'jinkoujue':
      return s.jinkoujueMode === 'number' && !s.jinkoujueNumber.trim() ? '请先输入起课数字。' : null;
    case 'xiaoliuren':
      return s.xiaoliurenMode === 'numbers' && !s.xiaoliurenNumbers.every((value) => {
        const number = Number.parseInt(value, 10);
        return Number.isInteger(number) && number >= 1;
      })
        ? '请先填齐三个正整数后再起课。' : null;
    case 'zhuge':
      if (s.zhugeCastMode === 'text' && !s.zhugeChars.every((char) => char.trim())) return '请先填齐三个汉字后再点击起卦。';
      if (s.zhugeCastMode === 'numbers' && !s.zhugeNumbers.every((num) => num.trim())) return '请先填齐三个起卦数字后再点击起卦。';
      return null;
    case 'tarot':
      return requiredDraw(s.tarotDrawMode, s.tarotDrawnCards, selectSpread(TAROT_SPREAD_LIST, s.tarotSpreadId).cardCount);
    case 'lenormand':
      return requiredDraw(s.lenormandDrawMode, s.lenormandDrawnCards, selectSpread(LENORMAND_SPREAD_LIST, s.lenormandSpreadId).cardCount);
    case 'runes':
      if (s.runesDrawnCards.some(card => !nonemptyId(card.runeId))) return '符文编号缺失，请重新选取。';
      return requiredDraw(s.runesDrawMode, s.runesDrawnCards,
        runesSpreadInfo(s.runesSpread, s.runesThreeMode).cardCount, '枚符文后，再继续查看解读。');
    case 'ziwei-cards':
      if (s.ziweiCardsDrawnCards.some(card => !nonemptyId(card.cardId))) return '星曜编号缺失，请重新选取。';
      return requiredDraw(s.ziweiCardsDrawMode, s.ziweiCardsDrawnCards, ZIWEI_CARD_SPREADS[s.ziweiCardsSpread].count, '张牌后，再继续查看解读。');
    case 'yapai':
      return requiredDraw(s.yapaiDrawMode, s.yapaiDrawnCards, YAPAI_SPREADS[s.yapaiSpread].count, '张牌后，再继续查看解读。');
    case 'ssgw': {
      if (s.ssgwMode === 'interactive' && !s.ssgwConfirmed) return '请先摇动签筒并掷得圣杯确认，再点击「开始占卜」。';
      if (s.ssgwMode === 'manual') {
        const number = Number.parseInt(s.ssgwNumber, 10);
        if (!Number.isInteger(number) || number < 1 || number > 92) return '请输入 1 到 92 之间的签号。';
      }
      return null;
    }
    case 'sanshan-shengbei': {
      const fourFilled = s.sssbCasts.length === 4 && s.sssbCasts.every((cast) => cast !== null);
      if (s.sssbMode === 'interactive' && (!fourFilled || getPendingSanshanRecastSlot(s.sssbCasts, s.sssbRecasts) !== null)) {
        return '请先掷满四筶并完成笑杯活眼复掷。';
      }
      return s.sssbMode === 'manual' && !fourFilled ? '请先录入巾山、明山、独山、巡境四筶结果。' : null;
    }
    default: return null;
  }
}
