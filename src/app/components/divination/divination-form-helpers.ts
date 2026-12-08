import type { RuneSpreadType, ThreeSpreadMode } from '../../../systems/runes-meta';
import type { DrawMode } from './card-draw-types';
import type { ActiveDivinationState, DivinationFormStateSnapshot, DivinationMethodState, FengShuiFormMethod } from './divination-fields';
export type { DivinationFormStateSnapshot, DivinationMethodState, ActiveDivinationState } from './divination-fields';
import type { DivinationFormMethod } from '../../../web/workspace/chart-tabs';
import { ZIWEI_CARD_SPREADS, type ZiweiCardSpread } from '../../../systems/ziwei-cards-meta';
import { YAPAI_SPREADS, type YapaiSpread } from '../../../systems/yapai-meta';
import { getPendingSanshanRecastSlot } from './ritual-rng';
export { getPendingSanshanRecastSlot, replaceSanshanRecasts } from './ritual-rng';
import {
  LENORMAND_SPREAD_LIST, TAROT_SPREAD_LIST, getDefaultQuestionForMethod, getRunesSpreadList,
  toBeijingIso, toBeijingIsoFromDate, type DrawnCardItem,
} from './divination-catalog';

export { toBeijingPartsFromDate, toBeijingIsoFromDate } from './divination-catalog';

export const LIVE_CHART_METHODS = new Set<DivinationFormMethod>(['qimen', 'liuren', 'taiyi', 'huangji-jingshi', 'wuyun-liuqi', 'horary']);
export const CARD_TABLE_METHODS = new Set<DivinationFormMethod>(['tarot', 'lenormand', 'runes', 'ziwei-cards', 'yapai']);
export const OPEN_STUDIO_METHODS = new Set<DivinationFormMethod>([
  ...LIVE_CHART_METHODS, ...CARD_TABLE_METHODS, 'ssgw', 'sanshan-shengbei',
]);
export const RITUAL_SELF_SUBMIT_METHODS = new Set<DivinationFormMethod>([
  ...OPEN_STUDIO_METHODS, 'liuyao', 'meihua', 'xiaoliuren', 'jinkoujue', 'zhuge',
]);

const selectSpread = <Spread extends { id: string }>(spreads: readonly Spread[], id: string) =>
  spreads.find((spread) => spread.id === id) ?? spreads[1]!;

const runesSpreadInfo = (spread: RuneSpreadType, mode: ThreeSpreadMode) =>
  selectSpread(getRunesSpreadList(mode), spread);
const completeDrawAt = (complete: boolean) => complete ? new Date().toISOString() : undefined;
const nonemptyId = (id: unknown) => typeof id === 'string' && id.length > 0;
const hasCompleteZiweiCardsDraw = (spread: ZiweiCardSpread, cards: readonly DrawnCardItem[]) =>
  cards.length === ZIWEI_CARD_SPREADS[spread].count && cards.every(({ cardId }) => nonemptyId(cardId));

export function createRunesDraw(spread: RuneSpreadType, threeMode: ThreeSpreadMode, cards: DrawnCardItem[]) {
  const complete = cards.length === runesSpreadInfo(spread, threeMode).cardCount &&
    cards.every(({ runeId }) => nonemptyId(runeId));
  return { runesDrawnCards: cards, runesDrawnAt: completeDrawAt(complete) };
}

export function createZiweiCardsDraw(spread: ZiweiCardSpread, cards: DrawnCardItem[]) {
  return { ziweiCardsDrawnCards: cards, ziweiCardsDrawnAt: completeDrawAt(hasCompleteZiweiCardsDraw(spread, cards)) };
}

export function createYapaiDraw(spread: YapaiSpread, cards: DrawnCardItem[]) {
  const complete = cards.length === YAPAI_SPREADS[spread].count &&
    cards.every(({ id }) => Number.isInteger(id) && id >= 1 && id <= 32);
  return { yapaiDrawnCards: cards, yapaiDrawnAt: completeDrawAt(complete) };
}

const SCOPE_PROMPT = { hour: 'hourly', day: 'daily', month: 'monthly', year: 'yearly' } as const;

const readInteger = (raw: string, fallback: number, min: number, max = Infinity) =>
  Math.min(max, Math.max(min, Number.parseInt(raw, 10) || fallback));

function residentialFormPayload(
  s: Extract<DivinationMethodState, { method: FengShuiFormMethod }> | DivinationFormStateSnapshot, question: string,
): Record<string, unknown> {
  const useMountain = s.fengshuiOrientationKind === 'mountain';
  const mountain = { kind: 'mountain', sitMountain: s.fengshuiSitMountain };
  const reading = { reading: 'sit', degree: s.fengshuiDegree, northReference: 'true', uncertaintyDegrees: 1 };
  const person = () => ({
    kind: 'birth', year: readInteger(s.fengshuiPersonYear, 1990, 1900, 2100),
    gender: s.fengshuiPersonGender
  });
  if (s.method === 'bazhai') return {
    question, person: person(),
    house: useMountain ? mountain : { kind: 'measurement', ...reading },
  };
  const orientation = useMountain ? mountain : { kind: 'degree', ...reading };
  const construction = { year: s.fengshuiConstructionYear };
  const site = s.method === 'residential' ? { person: person(), orientation, construction } : { construction, orientation };
  return {
    question, ...site, mode: s.fengshuiMode,
    ...(s.fengshuiMode === '替卦' && { confirmJianXiang: true }),
    flow: { kind: 'year', year: s.fengshuiFlowYear },
  };
}

const drawSelection = (complete: boolean, selectionMode: DrawMode, key: string, items: () => unknown[]) =>
  complete ? { [key]: items(), selectionMode } : {};

export function buildDivinationPayload(s: ActiveDivinationState | DivinationFormStateSnapshot): Record<string, unknown> {
  const question = s.question?.trim() || getDefaultQuestionForMethod(s.method);
  const divinationTimeIso = s.timeMode === 'custom'
    ? toBeijingIso(s.customDate, s.customTime) : toBeijingIsoFromDate(s.liveNowDate);
  const solarArgs = s.useTrueSolar
    ? { timeStandard: 'true-solar', longitude: s.placeLongitude } : { timeStandard: 'beijing' };

  const timed = { question, divinationTime: divinationTimeIso };
  switch (s.method) {
    case 'liuyao': {
      const mode = s.liuyaoCastMode;
      const method = ['time', 'manual', 'coins'].includes(mode) ? mode : 'yarrow';
      const base = { ...solarArgs, method };
      if (method === 'time') return { ...timed, liuyao: base };
      if (method === 'manual') return { question, liuyao: { ...base, yaos: [...s.liuyaoManualYaos] } };
      if (method === 'coins' && s.liuyaoCoinThrows.length === 6) return {
        question, liuyao: {
          ...base, coinThrows: s.liuyaoCoinThrows.map(({ coins, total }) => ({ coins: [...coins], total })),
        }
      };
      if (method === 'yarrow' && s.liuyaoYarrowLines.length === 6) return {
        question, liuyao: {
          ...base,
          yarrowSplits: s.liuyaoYarrowLines.flatMap(({ changes }) => changes.map(({ left }) => left)),
          yarrowSplitSource: s.liuyaoYarrowLines.some(({ splitSource }) => splitSource === 'mixed') ? 'mixed' : 'simulated',
        }
      };
      return { question, liuyao: base };
    }
    case 'meihua': {
      const read = {
        time: () => ({}),
        number: () => ({ number: readInteger(s.meihuaNumber, 1, 1) }),
        character: () => ({ characterText: s.meihuaCharText.trim() }),
        sound: () => ({ soundCount: readInteger(s.meihuaSoundCount, 3, 1) }),
        direction: () => ({ direction: s.meihuaDirection, objectType: s.meihuaObjectType }),
      }[s.meihuaCastMode];
      return { ...timed, meihua: { ...solarArgs, ...(read && { method: s.meihuaCastMode, ...read() }) } };
    }
    case 'qimen':
      return {
        ...timed, qimen: { method: s.qimenMethod, scope: s.qimenScope, ...solarArgs },
        prompt: { scope: SCOPE_PROMPT[s.qimenScope] },
      };
    case 'liuren':
      return { ...timed, liuren: { ...solarArgs, guiRenTable: s.liurenGuiRenTable } };
    case 'jinkoujue': {
      const jinkoujue: Record<string, unknown> = { method: s.jinkoujueMode, ...solarArgs };
      if (s.jinkoujueMode === 'branch') jinkoujue.branch = s.jinkoujueBranch;
      if (s.jinkoujueMode === 'number') jinkoujue.number = readInteger(s.jinkoujueNumber, 7, 1);
      return { ...timed, jinkoujue };
    }
    case 'taiyi':
      return {
        question, taiyi: s.taiyiScope === 'year'
          ? { scope: 'year', year: readInteger(s.taiyiYear, s.nowYear, 1900, 2200) }
          : { scope: s.taiyiScope, date: divinationTimeIso, ...solarArgs },
        prompt: { scope: SCOPE_PROMPT[s.taiyiScope] },
      };
    case 'xiaoliuren': {
      const rule = s.xiaoliurenRule;
      if (s.xiaoliurenMode === 'numbers') {
        const numbers = s.xiaoliurenNumbers.map((raw) => readInteger(raw, 1, 1));
        return { question, xiaoliuren: { rule, numbers, ...solarArgs } };
      }
      return { ...timed, xiaoliuren: { rule, ...solarArgs } };
    }
    case 'huangji-jingshi':
      if (s.huangjiMode === 'year') {
        const year = Number.parseInt(s.huangjiYear, 10) || s.nowYear;
        return { question, huangji: { mode: 'year', year: year === 0 ? 1 : year } };
      }
      if (s.huangjiMode === 'six-day') return {
        question,
        huangji: { mode: 'six-day', dateTime: divinationTimeIso, calendarModel: 'six-day-seven-part', timezone: 8 },
      };
      return { question, huangji: { mode: 'datetime', date: divinationTimeIso, ...solarArgs } };
    case 'wuyun-liuqi':
      return { question, wuyun: { year: readInteger(s.wuyunYear, s.nowYear, 1, 9999) } };
    case 'runes': {
      const { runesSpread: spread, runesThreeMode: threeMode, runesDrawnCards: cards, runesDrawMode: mode } = s;
      const complete = cards.length === runesSpreadInfo(spread, threeMode).cardCount;
      return {
        question, ...(complete && s.runesDrawnAt && { currentTime: s.runesDrawnAt }),
        runes: {
          spread, ...(spread === 'three' && { threeMode }), allowReversed: mode === 'manual' || s.runesAllowReversed,
          ...(mode !== 'manual' && !s.runesAllowReversed ? { orientationMode: 'historical-upright' as const } : {}),
          ...drawSelection(complete, mode, 'manualRunes', () => cards.map((card) => ({
            id: card.runeId || 'fehu', reversed: card.reversible !== false && Boolean(card.reversed),
          }))),
        },
      };
    }
    case 'ziwei-cards': {
      const { ziweiCardsSpread: spread, ziweiCardsDrawnCards: cards, ziweiCardsDrawMode: mode } = s;
      return {
        question, divinationTime: s.ziweiCardsDrawnAt ?? divinationTimeIso,
        ziweiCards: {
          spread, ...(spread === 'three' && { threeMode: s.ziweiCardsThreeMode }),
          deckScope: s.ziweiCardsDeckScope, enableSihua: s.ziweiCardsEnableSihua,
          ...drawSelection(hasCompleteZiweiCardsDraw(spread, cards), mode, 'manualCardIds', () => cards.map(({ cardId }) => cardId)),
        },
      };
    }
    case 'yapai': {
      const { yapaiSpread: spread, yapaiDrawnCards: cards, yapaiDrawMode: mode, yapaiDrawnAt } = s;
      const complete = cards.length === YAPAI_SPREADS[spread].count;
      return {
        question, ...(complete && yapaiDrawnAt && { currentTime: yapaiDrawnAt }),
        yapai: { spread, ...drawSelection(complete, mode, 'manualTileIds', () => cards.map(({ id }) => id)) },
      };
    }
    case 'horary': {
      const ms = Date.parse(divinationTimeIso);
      return {
        question, divinationTime: Number.isFinite(ms) ? new Date(ms).toISOString() : divinationTimeIso,
        horary: {
          latitude: s.placeLatitude, longitude: s.placeLongitude,
          quesitedHouse: s.horaryQuesitedHouse, houseSystem: s.horaryHouseSystem
        },
      };
    }
    case 'tarot': {
      const { id: spread, cardCount } = selectSpread(TAROT_SPREAD_LIST, s.tarotSpreadId);
      const { tarotDrawnCards: cards, tarotDrawMode: mode } = s;
      return {
        question, tarot: {
          spread, ...(s.tarotDeckScope === 'major' && { deckScope: 'major' }),
          ...(mode !== 'manual' && { reversalMode: s.tarotReversalMode }),
          ...drawSelection(cards.length === cardCount, mode, 'manualCards',
            () => cards.map(({ id, reversed }) => ({ id, reversed: Boolean(reversed) }))),
        }
      };
    }
    case 'lenormand': {
      const { id: spread, cardCount } = selectSpread(LENORMAND_SPREAD_LIST, s.lenormandSpreadId);
      const { lenormandDrawnCards: cards, lenormandDrawMode: mode } = s;
      return {
        question, lenormand: {
          spread,
          ...(spread === 'grandTableau' && { grandTableauLayout: s.lenormandGrandTableauLayout ?? '9x4' }),
          ...drawSelection(cards.length === cardCount, mode, 'manualCardIds', () => cards.map(({ id }) => id)),
        }
      };
    }
    case 'zhuge': {
      const method = s.zhugeCastMode;
      if (method === 'coins') return { question, zhuge: { method, pattern: s.kongmingCoins.join('') } };
      if (method === 'numbers') {
        const numbers = s.zhugeNumbers.map((raw) => Math.abs(Number.parseInt(raw, 10) || 0));
        return { question, zhuge: { method, numbers } };
      }
      const text = s.zhugeChars.map((char) => char.trim() || '定').join('');
      return { question, zhuge: { method: 'text', text: [...text].slice(0, 3).join('').padEnd(3, '乾') } };
    }
    case 'ssgw': {
      const number = Number.parseInt(s.ssgwNumber, 10);
      if (Number.isInteger(number) && number >= 1 && number <= 92) return { question, ssgw: { method: 'manual', number } };
      return { question, ssgw: s.ssgwMode === 'manual' ? { method: 'manual', number: 36 } : { method: 'random' } };
    }
    case 'sanshan-shengbei': {
      const casts = s.sssbCasts;
      if (casts.length !== 4 || casts.some((cast) => cast === null)) {
        return { ...timed, sanshanShengbei: { method: 'random', ...solarArgs } };
      }
      const recasts = s.sssbRecasts
        .filter((item) => casts[item.slot] === 'laugh' && item.throws.length > 0)
        .map(({ slot, throws }) => ({ slot, throws }));
      return {
        ...timed, sanshanShengbei: {
          method: s.sssbMode === 'random' ? 'interactive' : s.sssbMode, casts,
          ...(recasts.length ? { recasts } : {}), ...solarArgs,
        }
      };
    }
    case 'random-divination': return { question };
    case 'almanac': {
      const validParticipants = s.almanacParticipants
        .filter((p) => p.year && p.month && p.day)
        .map((p, idx) => ({
          name: p.name.trim() || `参与人${idx + 1}`,
          birth: {
            year: readInteger(p.year, 1990, 1900, 2100),
            month: readInteger(p.month, 1, 1, 12), day: readInteger(p.day, 1, 1, 31),
            calendar: p.calendar,
            clock: p.shichenIndex === '' ? { kind: 'unknown' as const }
              : { kind: 'shichen' as const, index: Number.parseInt(p.shichenIndex, 10) || 0 },
            timezone: 8,
          },
        }));
      return {
        question,
        topic: s.almanacTopic,
        ...(s.almanacTopic === 'custom' && { customKeyword: s.almanacCustomKeyword.trim() || '祈福' }),
        startDate: s.almanacStartDate,
        endDate: s.almanacEndDate >= s.almanacStartDate ? s.almanacEndDate : s.almanacStartDate,
        weekendPreference: s.almanacWeekendPref,
        ...(s.almanacTimePrefs.length ? { timePreferences: [...s.almanacTimePrefs] } : {}),
        ...(validParticipants.length ? { participants: validParticipants } : {}),
      };
    }
    case 'bazhai': case 'xuankong': case 'residential':
      return residentialFormPayload(s, question);
  }
}

const requiredDraw = (
  mode: DrawMode, done: readonly DrawnCardItem[], count: number, ending = '张牌后，再点击「开始占卜」。',
) => mode === 'interactive' && done.length < count ? `请先抽取全部 ${count} ${ending}` : null;

export function validateDivinationFormInput(s: ActiveDivinationState | DivinationFormStateSnapshot): string | null {
  switch (s.method) {
    case 'liuyao':
      if (s.liuyaoCastMode === 'coins' && s.liuyaoCoinThrows.length < 6) return '请先摇满六爻，或点击「一键连摇」完成起卦。';
      if (s.liuyaoCastMode === 'yarrow' && s.liuyaoYarrowLines.length < 6) return '请先演满六爻，或点击「连演六爻」完成起卦。';
      return null;
    case 'meihua': {
      const required = {
        number: [s.meihuaNumber, '请先输入起卦数字。'],
        character: [s.meihuaCharText, '请先输入要测算的汉字。'],
        sound: [s.meihuaSoundCount, '请先输入声响次数。'],
        time: null,
        direction: null,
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
      return requiredDraw(s.runesDrawMode, s.runesDrawnCards,
        runesSpreadInfo(s.runesSpread, s.runesThreeMode).cardCount, '枚符文后，再继续查看解读。');
    case 'ziwei-cards':
      if (s.ziweiCardsDrawMode !== 'interactive') return null;
      return requiredDraw(s.ziweiCardsDrawMode, s.ziweiCardsDrawnCards, ZIWEI_CARD_SPREADS[s.ziweiCardsSpread].count, '张牌后，再继续查看解读。');
    case 'yapai':
      if (s.yapaiDrawMode !== 'interactive') return null;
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
