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
  question?: string; nowYear: number; timeMode: 'current' | 'custom'; customDate: string;
  customTime: string; liveNowDate: Date; useTrueSolar: boolean; placeLatitude: number;
  placeLongitude: number;
}

export interface MethodFields {
  'liuyao': {
    liuyaoCastMode: 'coins' | 'manual' | 'yarrow' | 'time'; liuyaoCoinThrows: CoinThrow[];
    liuyaoManualYaos: Array<6 | 7 | 8 | 9>; liuyaoYarrowLines: DayangLineResult[];
  };
  'meihua': {
    meihuaCastMode: 'time' | 'number' | 'character' | 'sound' | 'direction'; meihuaNumber: string;
    meihuaCharText: string; meihuaSoundCount: string; meihuaDirection: string; meihuaObjectType: string;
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
  'huangji-jingshi': { huangjiMode: 'year' | 'datetime' | 'six-day'; huangjiYear: string; };
  'wuyun-liuqi': { wuyunYear: string };
  'runes': {
    runesThreeMode: 'time' | 'situation'; runesSpread: 'single' | 'three' | 'five' | 'nine';
    runesDrawMode: DrawMode; runesAllowReversed: boolean; runesDrawnCards: DrawnCardItem[];
    runesDrawnAt?: string;
  };
  'ziwei-cards': {
    ziweiCardsSpread: ZiweiCardSpread; ziweiCardsDrawnAt?: string;
    ziweiCardsThreeMode: ZiweiCardThreeMode; ziweiCardsDeckScope: ZiweiCardDeckScope;
    ziweiCardsEnableSihua: boolean; ziweiCardsDrawnCards: DrawnCardItem[]; ziweiCardsDrawMode: DrawMode;
  };
  'yapai': {
    yapaiSpread: YapaiSpread; yapaiDrawnCards: DrawnCardItem[]; yapaiDrawnAt?: string;
    yapaiDrawMode: DrawMode;
  };
  'horary': { horaryQuesitedHouse: number; horaryHouseSystem: 'regiomontanus' | 'alcabitius' | 'whole_sign'; };
  'tarot': {
    tarotSpreadId: string; tarotDeckScope: 'all' | 'major'; tarotDrawMode: DrawMode;
    tarotReversalMode: 'realistic' | 'balanced' | 'upright-only'; tarotDrawnCards: DrawnCardItem[];
  };
  'lenormand': {
    lenormandSpreadId: string; lenormandGrandTableauLayout?: GrandTableauLayout;
    lenormandDrawnCards: DrawnCardItem[]; lenormandDrawMode: DrawMode;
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
  'random-divination': Record<never, never>;
  'almanac': {
    almanacParticipants: AlmanacParticipantDraft[]; almanacTopic: string; almanacCustomKeyword: string;
    almanacStartDate: string; almanacEndDate: string; almanacWeekendPref: 'any' | 'prefer' | 'avoid';
    almanacTimePrefs: Array<'work-hours' | 'morning' | 'afternoon'>;
  };
}

interface FengShuiFields {
  fengshuiPersonYear: string; fengshuiOrientationKind: 'mountain' | 'degree';
  fengshuiSitMountain: string; fengshuiDegree: number; fengshuiPersonGender: 'male' | 'female';
  fengshuiConstructionYear: number; fengshuiMode: '下卦' | '替卦'; fengshuiFlowYear: number;
}

export type FengShuiFormMethod = 'bazhai' | 'xuankong' | 'residential';
type StandaloneFormMethod = keyof MethodFields;
type IntersectFields<Fields> = (Fields extends unknown ? (fields: Fields) => void : never) extends
  (fields: infer All) => void ? All : never;

export type DivinationFormStateSnapshot = SharedDivinationState & FengShuiFields &
  IntersectFields<MethodFields[StandaloneFormMethod]> & { method: DivinationFormMethod };

export type DivinationMethodState = {
  [Method in StandaloneFormMethod]: { method: Method } & MethodFields[Method];
}[StandaloneFormMethod] | ({ method: FengShuiFormMethod } & FengShuiFields);

export type ActiveDivinationState = SharedDivinationState & DivinationMethodState;
