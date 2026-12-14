import type { DivinationFormMethod } from '../../../web/workspace/chart-tabs';
import type { GrandTableauLayout } from '../../../systems/lenormand';
import type { ZiweiCardDeckScope, ZiweiCardSpread, ZiweiCardThreeMode } from '../../../systems/ziwei-cards-meta';
import type { YapaiSpread } from '../../../systems/yapai-meta';
import type { CoinThrow, DayangLineResult, ShengbeiKind, SanshanRecastItem } from './ritual-rng';
import type { DrawMode } from './card-draw-types';
import type { DrawnCardItem, AlmanacParticipantDraft } from './divination-catalog';

type Triple = [string, string, string];
type TimeScope = 'hour' | 'day' | 'month' | 'year';

interface SharedDivinationState {
  question?: string; nowYear: number; timeMode: 'current' | 'custom' | 'range'; customDate: string;
  customTime: string; rangeEndDate?: string; rangeEndTime?: string; liveNowDate: Date;
  useTrueSolar: boolean; placeLatitude: number; placeLongitude: number;
  rangeEndOffset?: number; placeTimezone?: number; placeTimeZoneId?: string;
}

export interface MethodFields {
  'liuyao': {
    liuyaoCastMode: 'coins' | 'manual' | 'yarrow' | 'time'; liuyaoCoinThrows: CoinThrow[];
    liuyaoManualYaos: Array<6 | 7 | 8 | 9>; liuyaoYarrowLines: DayangLineResult[];
  };
  'meihua': {
    meihuaCastMode: 'time' | 'number' | 'character' | 'sound' | 'direction' | 'random'; meihuaNumber: string;
    meihuaCharText: string; meihuaCharLeft?: string; meihuaCharRight?: string;
    meihuaCharStrokes?: string[]; meihuaCharTones?: Array<number | null>;
    meihuaSoundCount: string; meihuaDirection: string; meihuaObjectType: string;
  };
  'qimen': { qimenMethod: 'zhuanpan' | 'feipan'; qimenScope: TimeScope; };
  'liuren': { liurenGuiRenTable: 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu' };
  'jinkoujue': {
    jinkoujueMode: 'time' | 'branch' | 'number' | 'random'; jinkoujueBranch: string;
    jinkoujueNumber: string;
  };
  'taiyi': { taiyiScope: TimeScope; taiyiYear: string; };
  'xiaoliuren': {
    xiaoliurenMode: 'time' | 'numbers'; xiaoliurenNumbers: Triple; xiaoliurenRule: 'common' | 'duoneng';
  };
  'huangji-jingshi': {
    huangjiMode: 'year' | 'datetime' | 'six-day' | 'reference'; huangjiYear: string;
    huangjiRefTable?: 'sound-rhythm' | 'animal-plant' | 'historical-era'; huangjiShiIndex?: string;
  };
  'wuyun-liuqi': { wuyunYear: string; wuyunMode?: 'year' | 'ganzhi'; wuyunGanZhi?: string };
  'runes': {
    runesThreeMode: 'time' | 'situation'; runesSpread: 'single' | 'three' | 'five' | 'nine';
    runesDrawMode: DrawMode; runesAllowReversed: boolean; runesDrawnCards: DrawnCardItem[];
    runesDrawnAt?: string;
  };
  'ziwei-cards': {
    ziweiCardsSpread: ZiweiCardSpread; ziweiCardsDrawnAt?: string;
    ziweiCardsThreeMode: ZiweiCardThreeMode; ziweiCardsDeckScope: ZiweiCardDeckScope;
    ziweiCardsEnableSihua: boolean; ziweiCardsSiHuaStem?: string; ziweiCardsDrawnCards: DrawnCardItem[]; ziweiCardsDrawMode: DrawMode;
  };
  'yapai': {
    yapaiSpread: YapaiSpread; yapaiDrawnCards: DrawnCardItem[]; yapaiDrawnAt?: string;
    yapaiDrawMode: DrawMode;
  };
  'horary': { horaryQuesitedHouse: number; horaryHouseSystem: 'regiomontanus' | 'alcabitius' | 'whole_sign'; };
  'tarot': {
    tarotSpreadId: string; tarotDeckScope: 'all' | 'major'; tarotDrawMode: DrawMode;
    tarotReversalMode: 'realistic' | 'balanced' | 'upright-only'; tarotDrawnCards: DrawnCardItem[]; tarotDrawnAt?: string;
  };
  'lenormand': {
    lenormandSpreadId: string; lenormandGrandTableauLayout?: GrandTableauLayout;
    lenormandDrawnCards: DrawnCardItem[]; lenormandDrawMode: DrawMode; lenormandDrawnAt?: string;
  };
  'zhuge': {
    zhugeCastMode: 'text' | 'numbers' | 'coins'; kongmingCoins: Array<'●' | '○'>; zhugeNumbers: Triple;
    zhugeChars: Triple;
  };
  'ssgw': { ssgwNumber: string; ssgwMode: 'interactive' | 'manual' | 'random'; ssgwConfirmed: boolean; };
  'sanshan-shengbei': {
    sssbCasts: Array<ShengbeiKind | null>; sssbRecasts: SanshanRecastItem[];
    sssbMode: 'interactive' | 'manual' | 'random';
  };
  'almanac': {
    almanacParticipants: AlmanacParticipantDraft[]; almanacTopic: string; almanacCustomKeyword: string;
    almanacStartDate: string; almanacEndDate: string; almanacWeekendPref: 'any' | 'prefer' | 'avoid';
    almanacTimePrefs: Array<'work-hours' | 'morning' | 'afternoon'>;
    almanacIncludeBaziMatch?: boolean; almanacIncludeMoonPhase?: boolean;
    almanacPaged?: boolean; almanacPageOffset?: number;
  };
}

type StandaloneFormMethod = keyof MethodFields;
type IntersectFields<Fields> = (Fields extends unknown ? (fields: Fields) => void : never) extends
  (fields: infer All) => void ? All : never;

export type DivinationFormStateSnapshot = SharedDivinationState &
  IntersectFields<MethodFields[StandaloneFormMethod]> & { method: DivinationFormMethod };

export type DivinationMethodState = {
  [Method in StandaloneFormMethod]: { method: Method } & MethodFields[Method];
}[StandaloneFormMethod];

export type ActiveDivinationState = SharedDivinationState & DivinationMethodState;
