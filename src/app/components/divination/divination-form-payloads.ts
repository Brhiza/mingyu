import { toWholeSecondIso } from '../../../core/whole-second-iso';
import type { ActiveDivinationState, DivinationFormStateSnapshot } from './divination-fields';
import { isChinaDstApplicable } from '../../../systems/china-dst';
import { civilShichenHours } from '../../../systems/shared/shichen';
import { YAPAI_SPREADS } from '../../../systems/yapai-meta';
import { isOverseasZone, resolveGlobalZoneOffset, resolveGlobalZoneOffsetAtDate, toOffsetIso, toOffsetIsoFromDate, toWallClockPartsFromDate } from '../../../web/global-time';
import { LENORMAND_SPREAD_LIST, TAROT_SPREAD_LIST, getDefaultQuestionForMethod } from './divination-catalog';

import { selectSpread, runesSpreadInfo, hasCompleteZiweiCardsDraw, drawSelection } from './divination-form-draws';
import { divinationTimeError, supportsDivinationRange } from './divination-form-validation';

const SCOPE_PROMPT = { hour: 'hourly', day: 'daily', month: 'monthly', year: 'yearly' } as const;

const readInteger = (raw: string, fallback: number, min: number, max = Infinity) =>
  Math.min(max, Math.max(min, Number.parseInt(raw, 10) || fallback));

export function buildDivinationPayload(s: ActiveDivinationState | DivinationFormStateSnapshot): Record<string, unknown> {
  const clockError = divinationTimeError(s);
  if (clockError) throw new Error(clockError);
  const question = s.question?.trim() || getDefaultQuestionForMethod(s.method);
  const zone = { timeZoneId: s.placeTimeZoneId, timezone: s.placeTimezone };
  const isCustomOrRange = s.timeMode === 'custom' || s.timeMode === 'range';
  const liveParts = isCustomOrRange
    ? null
    : toWallClockPartsFromDate(s.liveNowDate, resolveGlobalZoneOffsetAtDate(s.liveNowDate, zone));
  const startClockDate = isCustomOrRange ? s.customDate : liveParts!.dateStr;
  const startClockTime = isCustomOrRange ? s.customTime : liveParts!.timeStr;
  const startMeta = resolveGlobalZoneOffset(startClockDate, startClockTime, zone, s.placeTimezone);
  const startOffset = isCustomOrRange ? startMeta.offsetHours : resolveGlobalZoneOffsetAtDate(s.liveNowDate, zone);
  const divinationTimeIso = isCustomOrRange
    ? toOffsetIso(s.customDate, s.customTime, startOffset)
    : toOffsetIsoFromDate(s.liveNowDate, startOffset);
  const solarArgs = s.useTrueSolar
    ? { timeStandard: 'true-solar', longitude: s.placeLongitude } : { timeStandard: 'beijing' };
  const useRange = s.timeMode === 'range' && supportsDivinationRange(s);
  const endOffset = useRange
    ? resolveGlobalZoneOffset(s.rangeEndDate || s.customDate, s.rangeEndTime || s.customTime, zone, s.rangeEndOffset ?? s.placeTimezone).offsetHours
    : startOffset;
  const rangeObj = useRange
    ? {
        start: toOffsetIso(s.customDate, s.customTime, startOffset),
        end: toOffsetIso(s.rangeEndDate || s.customDate, s.rangeEndTime || s.customTime, endOffset),
      }
    : null;
  const overseasZone = isOverseasZone({ timeZoneId: s.placeTimeZoneId, timezone: startOffset });

  const timed = rangeObj ? { question, range: rangeObj } : { question, divinationTime: divinationTimeIso };
  switch (s.method) {
    case 'liuyao': {
      const mode = s.liuyaoCastMode;
      const method = ['time', 'manual', 'coins'].includes(mode) ? mode : 'yarrow';
      const tzMinutes = Math.round(startOffset * 60);
      const validTzMinutes = Number.isInteger(tzMinutes) && tzMinutes >= -720 && tzMinutes <= 840 && tzMinutes !== 480;
      const base = {
        ...solarArgs,
        method,
        ...(!s.useTrueSolar && validTzMinutes ? { timezoneOffsetMinutes: tzMinutes } : {}),
      };
      if (method === 'time') return { ...timed, liuyao: base };
      if (method === 'manual') return { ...timed, liuyao: { ...base, yaos: [...s.liuyaoManualYaos] } };
      if (method === 'coins' && s.liuyaoCoinThrows.length === 6) return {
        ...timed, liuyao: {
          ...base, coinThrows: s.liuyaoCoinThrows.map(({ coins, total }) => ({ coins: [...coins], total })),
        }
      };
      if (method === 'yarrow' && s.liuyaoYarrowLines.length === 6) return {
        ...timed, liuyao: {
          ...base,
          yarrowSplits: s.liuyaoYarrowLines.flatMap(({ changes }) => changes.map(({ left }) => left)),
          yarrowSplitSource: s.liuyaoYarrowLines.every(({ splitSource }) => splitSource === 'user-record')
            ? 'user-record'
            : s.liuyaoYarrowLines.every(({ splitSource }) => splitSource === 'simulated')
              ? 'simulated'
              : 'mixed',
        }
      };
      return { ...timed, liuyao: base };
    }
    case 'meihua': {
      const readCharacter = () => {
        const text = s.meihuaCharText.trim();
        const count = [...text].length;
        if (count === 1) {
          return {
            characterText: text,
            characterLeftStrokes: readInteger(s.meihuaCharLeft ?? '', 1, 1),
            characterRightStrokes: readInteger(s.meihuaCharRight ?? '', 1, 1),
          };
        }
        if (count === 2 || count === 3) {
          const strokes = Array.from({ length: count }, (_, i) => readInteger(s.meihuaCharStrokes?.[i] ?? '', 1, 1));
          return { characterText: text, characterStrokeCounts: strokes };
        }
        if (count >= 4 && count <= 10) {
          const tones = Array.from({ length: count }, (_, i) => Math.min(4, Math.max(1, s.meihuaCharTones?.[i] ?? 1)));
          return { characterText: text, characterTones: tones };
        }
        return { characterText: text };
      };
      const read = {
        time: () => ({}),
        number: () => ({ number: readInteger(s.meihuaNumber, 1, 1) }),
        character: readCharacter,
        sound: () => ({ soundCount: readInteger(s.meihuaSoundCount, 3, 1) }),
        direction: () => ({ direction: s.meihuaDirection, objectType: s.meihuaObjectType }),
        random: () => ({}),
      }[s.meihuaCastMode];
      return { ...timed, meihua: { ...solarArgs, ...(read && { method: s.meihuaCastMode, ...read() }) } };
    }
    case 'qimen': {
      const zoneId = s.placeTimeZoneId?.trim();
      const qimenSolar = s.useTrueSolar
        ? { timeStandard: 'true-solar' as const, longitude: s.placeLongitude }
        : overseasZone
          ? {
              timeStandard: 'civil' as const,
              ...(zoneId && (useRange || !startMeta.isDstRepeated) ? { timeZoneId: zoneId } : { timezone: startOffset }),
            }
          : { timeStandard: 'beijing' as const };
      return {
        ...timed, qimen: { method: s.qimenMethod, scope: s.qimenScope, ...qimenSolar },
        prompt: { scope: SCOPE_PROMPT[s.qimenScope] },
      };
    }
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
        question, ...(rangeObj ? { range: rangeObj } : {}), taiyi: s.taiyiScope === 'year'
          ? { scope: 'year', year: readInteger(s.taiyiYear, s.nowYear, 1900, 2200) }
          : { scope: s.taiyiScope, ...(rangeObj ? {} : { date: divinationTimeIso }), ...solarArgs },
        prompt: { scope: SCOPE_PROMPT[s.taiyiScope] },
      };
    case 'xiaoliuren': {
      const rule = s.xiaoliurenRule;
      if (s.xiaoliurenMode === 'numbers') {
        const numbers = s.xiaoliurenNumbers.map((raw) => readInteger(raw, 1, 1));
        return { ...timed, xiaoliuren: { rule, numbers, ...solarArgs } };
      }
      return { ...timed, xiaoliuren: { rule, ...solarArgs } };
    }
    case 'huangji-jingshi':
      if (s.huangjiMode === 'year') {
        const year = Number.parseInt(s.huangjiYear, 10) || s.nowYear;
        return { question, huangji: { mode: 'year', year: year === 0 ? 1 : year } };
      }
      if (s.huangjiMode === 'reference') {
        const table = s.huangjiRefTable ?? 'sound-rhythm';
        return {
          question,
          huangji: table === 'historical-era'
            ? { mode: 'reference', table, shiIndex: readInteger(s.huangjiShiIndex ?? '2185', 2185, 2149, 2208) }
            : { mode: 'reference', table },
        };
      }
      if (s.huangjiMode === 'six-day') return {
        question,
        huangji: {
          mode: 'six-day',
          dateTime: divinationTimeIso,
          calendarModel: 'six-day-seven-part',
          timezone: startOffset,
          ...(s.placeTimeZoneId?.trim() ? { timeZoneId: s.placeTimeZoneId.trim() } : {}),
        },
      };
      return {
        question, ...(rangeObj ? { range: rangeObj } : {}),
        huangji: { mode: 'datetime', ...(rangeObj ? {} : { date: divinationTimeIso }), ...solarArgs },
      };
    case 'wuyun-liuqi':
      if (s.wuyunMode === 'ganzhi') {
        return { question, wuyun: { yearGanZhi: s.wuyunGanZhi || '甲辰' } };
      }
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
            id: card.runeId, reversed: card.reversible !== false && Boolean(card.reversed),
          }))),
        },
      };
    }
    case 'ziwei-cards': {
      const { ziweiCardsSpread: spread, ziweiCardsDrawnCards: cards, ziweiCardsDrawMode: mode } = s;
      const customSiHua = s.ziweiCardsEnableSihua && s.ziweiCardsSiHuaStem && s.ziweiCardsSiHuaStem !== 'auto'
        ? { siHuaStem: s.ziweiCardsSiHuaStem } : {};
      return {
        question, divinationTime: s.timeMode === 'custom' ? divinationTimeIso : (s.ziweiCardsDrawnAt ?? divinationTimeIso),
        ...(s.ziweiCardsDrawnAt && { currentTime: s.ziweiCardsDrawnAt }),
        ziweiCards: {
          spread, ...(spread === 'three' && { threeMode: s.ziweiCardsThreeMode }),
          deckScope: s.ziweiCardsDeckScope, enableSihua: s.ziweiCardsEnableSihua, ...customSiHua,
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
      const zoneId = s.placeTimeZoneId?.trim();
      const horaryTz = zoneId && !startMeta.isDstRepeated
        ? { timeZoneId: zoneId }
        : overseasZone
          ? { timezone: startOffset }
          : {};
      return {
        question, divinationTime: Number.isFinite(ms) ? toWholeSecondIso(ms) : divinationTimeIso,
        horary: {
          latitude: s.placeLatitude, longitude: s.placeLongitude,
          ...horaryTz,
          quesitedHouse: s.horaryQuesitedHouse, houseSystem: s.horaryHouseSystem
        },
      };
    }
    case 'tarot': {
      const { id: spread, cardCount } = selectSpread(TAROT_SPREAD_LIST, s.tarotSpreadId);
      const { tarotDrawnCards: cards, tarotDrawMode: mode } = s;
      return {
        question, ...(cards.length === cardCount && s.tarotDrawnAt && { currentTime: s.tarotDrawnAt }),
        tarot: {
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
        question, ...(cards.length === cardCount && s.lenormandDrawnAt && { currentTime: s.lenormandDrawnAt }),
        lenormand: {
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
      if (Number.isInteger(number) && number >= 1 && number <= 92) return { ...timed, ssgw: { method: 'manual', number } };
      return { ...timed, ssgw: s.ssgwMode === 'manual' ? { method: 'manual', number: 36 } : { method: 'random' } };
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
    case 'almanac': {
      const validParticipants = s.almanacParticipants
        .filter((p) => p.year && p.month && p.day)
        .map((p, idx) => {
          const year = readInteger(p.year, 1990, 1900, 2100);
          const month = readInteger(p.month, 1, 1, 12);
          const day = readInteger(p.day, 1, 1, 31);
          const clock = p.importedBirth?.exact ? { kind: 'exact' as const, ...p.importedBirth.exact }
            : p.shichenIndex === '' ? { kind: 'unknown' as const }
            : { kind: 'shichen' as const, index: Number(p.shichenIndex) };
          const chinaDstActive = Boolean(p.importedBirth?.applyChinaDst) && isChinaDstApplicable({
            year,
            month,
            day,
            calendar: p.calendar,
            leapMonth: p.calendar === 'lunar' ? Boolean(p.leapMonth) : false,
            timezone: p.importedBirth?.timezone,
            timeZoneId: p.importedBirth?.timeZoneId,
            ...(clock.kind === 'exact'
              ? { hour: clock.hour, minute: clock.minute }
              : clock.kind === 'shichen'
                ? { shichen: civilShichenHours(clock.index) }
                : {}),
          });
          return {
            name: p.name.trim() || `参与人${idx + 1}`,
            birth: {
              year, month, day,
              calendar: p.calendar,
              ...(p.calendar === 'lunar' && p.leapMonth && { leapMonth: true }),
              clock,
              ...(p.importedBirth?.timeZoneId && { timeZoneId: p.importedBirth.timeZoneId }),
              ...(p.importedBirth?.timezone !== undefined || !p.importedBirth?.timeZoneId
                ? { timezone: p.importedBirth?.timezone ?? 8 } : {}),
              ...(chinaDstActive && { applyChinaDst: true }),
              ...(p.importedBirth?.trueSolarLongitude !== undefined
                && { timeStandard: 'true-solar' as const, longitude: p.importedBirth.trueSolarLongitude }),
            },
            ...(p.gender === '男' ? { gender: 'male' as const } : p.gender === '女' ? { gender: 'female' as const } : {}),
          };
        });
      const safeEnd = s.almanacEndDate >= s.almanacStartDate ? s.almanacEndDate : s.almanacStartDate;
      const startMs = Date.parse(`${s.almanacStartDate}T00:00:00Z`);
      const endMs = Date.parse(`${safeEnd}T00:00:00Z`);
      const spanDays = Number.isFinite(startMs) && Number.isFinite(endMs) ? Math.max(1, Math.round((endMs - startMs) / 86_400_000) + 1) : 1;
      const usePage = Boolean(s.almanacPaged) && spanDays > 7;
      const offset = usePage ? Math.min(Math.max(0, s.almanacPageOffset ?? 0), Math.max(0, spanDays - 1)) : 0;
      return {
        question,
        topic: s.almanacTopic,
        ...(s.almanacTopic === 'custom' && { customKeyword: s.almanacCustomKeyword.trim() || '祈福' }),
        startDate: s.almanacStartDate,
        endDate: safeEnd,
        ...(usePage ? { page: { offset, limit: 7 } } : {}),
        weekendPreference: s.almanacWeekendPref,
        ...(s.almanacTimePrefs.length ? { timePreferences: [...s.almanacTimePrefs] } : {}),
        ...(s.almanacIncludeBaziMatch ? { includeBaziMatch: true } : {}),
        ...(s.almanacIncludeMoonPhase ? { includeMoonPhase: true } : {}),
        ...(validParticipants.length ? { participants: validParticipants } : {}),
      };
    }
  }
}
