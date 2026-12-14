import type { ThreeSpreadMode } from '../../../systems/runes-meta';
import type { ZiweiCardThreeMode } from '../../../systems/ziwei-cards-meta';
import type { YapaiSpread } from '../../../systems/yapai-meta';
import type { DivinationFormMethod } from '../../../web/workspace/chart-tabs';
import {
  SHICHEN_PICKER_OPTIONS,
  shiftYmdDays,
  toOffsetIsoFromDate,
  toWallClockPartsFromDate,
} from '../../../web/global-time';
import { RUNE_SPREADS } from '../../../systems/runes-meta';
import { ZIWEI_CARD_SPREADS } from '../../../systems/ziwei-cards-meta';
import { YAPAI_SPREADS } from '../../../systems/yapai-meta';

export type DrawnCardItem = {
  id: number; name: string; position: string; reversed?: boolean; reversible?: boolean; runeId?: string; cardId?: string; symbol?: string;
};

export type AlmanacParticipantDraft = {
  id: string; name: string; gender: '' | '男' | '女'; year: string; month: string; day: string; shichenIndex: string; calendar: 'solar' | 'lunar';
  leapMonth?: boolean;
  importedBirth?: {
    exact?: { hour: number; minute: number; second: number };
    timezone?: number; timeZoneId?: string; applyChinaDst?: boolean; trueSolarLongitude?: number;
  };
};

export const MEIHUA_DIRECTIONS: ReadonlyArray<{ value: string; label: string; glyph: string }> = [
  { value: 'southeast', label: '东南 · 巽', glyph: '☴' },
  { value: 'south', label: '正南 · 离', glyph: '☲' },
  { value: 'southwest', label: '西南 · 坤', glyph: '☷' },
  { value: 'east', label: '正东 · 震', glyph: '☳' },
  { value: 'west', label: '正西 · 兑', glyph: '☱' },
  { value: 'northeast', label: '东北 · 艮', glyph: '☶' },
  { value: 'north', label: '正北 · 坎', glyph: '☵' },
  { value: 'northwest', label: '西北 · 乾', glyph: '☰' },
];

export const MEIHUA_OBJECTS: ReadonlyArray<{ value: string; label: string; glyph: string }> = [
  { value: 'heaven', label: '天象 · 乾', glyph: '☰' },
  { value: 'lake', label: '泽水 · 兑', glyph: '☱' },
  { value: 'fire', label: '火光 · 离', glyph: '☲' },
  { value: 'thunder', label: '雷电 · 震', glyph: '☳' },
  { value: 'wind', label: '风木 · 巽', glyph: '☴' },
  { value: 'water', label: '流水 · 坎', glyph: '☵' },
  { value: 'mountain', label: '山石 · 艮', glyph: '☶' },
  { value: 'earth', label: '大地 · 坤', glyph: '☷' },
];

import { EARTHLY_BRANCHES } from '../../../systems/shared/ganzhi-constants';
export const BRANCHES = EARTHLY_BRANCHES;

export const ALMANAC_TOPICS: ReadonlyArray<{ value: string; label: string; desc: string }> = [
  { value: 'marriage', label: '嫁娶订婚', desc: '领证、婚礼、纳采问名' },
  { value: 'move', label: '入宅搬家', desc: '乔迁新居、安床入户' },
  { value: 'opening', label: '开业开市', desc: '店铺开张、项目启动' },
  { value: 'travel', label: '出行远行', desc: '旅游、出差、赴任远行' },
  { value: 'renovation', label: '动土修造', desc: '装修开工、破土修缮' },
  { value: 'contract', label: '签约交易', desc: '商务签署、置业纳财' },
  { value: 'medical', label: '求医问药', desc: '体检、手术、调理养生' },
  { value: 'study', label: '入学赴试', desc: '进修、考试、拜师习艺' },
  { value: 'burial', label: '安葬祭祀', desc: '安葬、立碑、祭奠追思' },
  { value: 'custom', label: '自定义事项', desc: '输入特定黄历宜忌词' },
];

const hh00 = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
export const SHICHEN_OPTIONS = [
  { value: '', label: '时辰不详' },
  ...SHICHEN_PICKER_OPTIONS.map((item, idx) => ({
    value: item.value,
    label: `${idx === 0 || idx === 12 ? `${item.shortLabel}时` : item.shortLabel} (${hh00(item.startHour)}–${hh00(item.endHour)})`,
  })),
];

export { TAROT_SPREAD_LIST, TAROT_SPREAD_CATEGORIES } from '../../../systems/tarot-spreads-meta';
export { LENORMAND_SPREAD_LIST } from '../../../systems/lenormand-spreads-meta';

function positionSpreads<Id extends string, Mode>(
  spreads: Record<Id, { nameZh: string; count: number; slots: (mode?: Mode) => readonly { name: string }[] }>,
  mode: Mode,
) {
  return (Object.keys(spreads) as Id[]).map((id) => {
    const { nameZh: name, count: cardCount, slots } = spreads[id];
    return { id, name, cardCount, positions: slots(id === 'three' ? mode : undefined).map(({ name }) => name) };
  });
}

export const getRunesSpreadList = (mode: ThreeSpreadMode = 'time') => positionSpreads(RUNE_SPREADS, mode);
export const getZiweiCardsSpreadList = (mode: ZiweiCardThreeMode = 'time') => positionSpreads(ZIWEI_CARD_SPREADS, mode);

export const YAPAI_SPREAD_LIST = (Object.keys(YAPAI_SPREADS) as YapaiSpread[]).map((id) => {
  const { nameZh: name, count: cardCount, groups } = YAPAI_SPREADS[id];
  const positions = groups.flatMap(({ indices, nameZh }) => indices.map((_, index) => `${nameZh}${index + 1}`));
  return { id, name, cardCount, positions };
});

export function addDaysToDateStr(dateStr: string, days: number): string {
  return shiftYmdDays(dateStr, days);
}

export function toBeijingPartsFromDate(date: Date) {
  return toWallClockPartsFromDate(date, 8);
}

export function toBeijingIsoFromDate(date: Date): string {
  return toOffsetIsoFromDate(date, 8);
}

const HOUSE_QUESTION = '这套住宅的坐向格局与居住人是否相合，布局上需要注意什么？';
export const DEFAULT_DIVINATION_FALLBACK_QUESTION = '这件事接下来的走向如何，我当下该如何应对？';
const DEFAULT_QUESTIONS: Partial<Record<DivinationFormMethod, string>> = {
  almanac: '请筛选近期适合办理此事的黄道吉日与吉时。',
  'wuyun-liuqi': '这一年的五运六气气候节律与日常调养重点是什么？',
  'huangji-jingshi': '这一阶段的元会运世值年卦象与大势主线如何理解？',
  'sanshan-shengbei': '这件事目前的走势与关键在哪里？',
  runes: '这件事当下的核心线索与行动建议是什么？',
  'ziwei-cards': '这件事当前的处境与接下来的趋势如何？',
  yapai: '这件事的发展局势如何，有哪些需要留意的变化？',
  horary: '这件事能否顺利推进，关键变量在哪里？',
};
export const ALL_DEFAULT_DIVINATION_QUESTIONS = [
  DEFAULT_DIVINATION_FALLBACK_QUESTION,
  HOUSE_QUESTION,
  ...Object.values(DEFAULT_QUESTIONS).filter((item): item is string => typeof item === 'string'),
] as const;
export function getDefaultQuestionForMethod(method: DivinationFormMethod): string {
  return DEFAULT_QUESTIONS[method] ?? DEFAULT_DIVINATION_FALLBACK_QUESTION;
}
