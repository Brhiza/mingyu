import { ENABLE_CUSTOM_EDITION } from './brand-config';
import { setDefaultPromptGuidanceProvider, type PromptReplyStyle } from './prompt-guidance';
import {
  setDefaultFortuneTimingModeProvider,
  type FortuneTimingMode,
} from './router-model/fortune-scope';
import { NON_CLASSICS_METHODS } from './method-registry';
import type { Method } from './schema';

export const GLOBAL_RULES_CHANGED_EVENT = 'mingyu:global-rules-changed';
export const GLOBAL_RULES_STORAGE_KEY = 'mingyu:global-rules:v1';

export type PromptDefaultTier = 'brief' | 'standard' | 'deep';
export type PromptPresetId = 'standard' | 'brief' | 'classics' | 'raw' | 'custom';

export interface PromptPresetDefinition {
  id: Exclude<PromptPresetId, 'custom'>;
  label: string;
  desc: string;
  patch: Pick<
    GlobalRulesSettings['prompt'],
    'preset' | 'defaultTier' | 'includeClassics' | 'enableContract' | 'replyStyle' | 'timingMode' | 'topTaskAnchor'
  >;
}

export type TarotDeckId =
  | 'skin'
  | 'danjie-leopard'
  | 'doubao'
  | 'pleasant-goat'
  | 'gg-bond'
  | 'sacred-milk-dragon';

export const TAROT_DECK_OPTIONS: ReadonlyArray<{
  id: TarotDeckId;
  label: string;
  desc: string;
}> = [
  { id: 'skin', label: '跟随当前皮肤', desc: '优先使用所选主题皮肤自带牌面' },
  { id: 'danjie-leopard', label: '蛋姐的豹（默认）', desc: '手绘奇幻豹系套牌' },
  { id: 'doubao', label: '豆包塔罗', desc: '细腻绘本插画风套牌' },
  { id: 'pleasant-goat', label: '喜羊羊与灰太狼', desc: '青青草原主题套牌' },
  { id: 'gg-bond', label: '猪猪侠', desc: '童趣奇幻冒险套牌' },
  { id: 'sacred-milk-dragon', label: '神圣奶龙', desc: '软萌圣光主题套牌' },
];

export interface GlobalRulesSettings {
  bazi: {
    yearBoundary: 'lichun' | 'lunar-new-year' | 'dongzhi';
    ziHourMode: '23:00' | 'split-zi';
    nightZiStemMode: 'next-day' | 'current-day';
    solarTermMode: 'exact-instant' | 'civil-day';
    patternMode: 'standard' | 'main-qi-first' | 'special-first';
    kongWangMode: 'day' | 'day-and-year';
    fortuneRule: 'exact-3days' | 'round-day';
    includeExtraPalaces: boolean;
    mingGongMethod: 'traditional' | 'solar-position';
    yangRenMode: 'all-stems' | 'yang-only' | 'all-stems-guandai';
    shenshaBaseMode: 'year-and-day' | 'day-only' | 'year-only';
    xueTangMode: 'nayin' | 'stem-changsheng' | 'zheng-xuetang' | 'nayin-and-stem';
    tianYiMode: 'standard' | 'classical-geng-yinwu';
    tianGuanMode: 'standard' | 'jingji-variant';
    hongYanMode: 'standard' | 'yi-shen' | 'year-and-day';
    tongZiMode: 'standard' | 'hour-only' | 'strict-both';
    commanderMode: 'standard' | 'yuanhai';
  };
  ziwei: {
    ageDivide: 'normal' | 'birthday';
    algorithm: 'default' | 'zhongzhou' | 'beipai';
    mutagenSchool: 'default' | 'zhongzhou' | 'zhanyan' | 'quanshu' | 'tianfu';
    leapMonthMode: 'split-15' | 'same' | 'next';
    plateType: 'heaven' | 'earth' | 'human';
    tianmaMode: 'year' | 'month';
    yearDivide: 'normal' | 'exact';
    horoscopeDivide: 'normal' | 'exact';
    dayDivide: 'forward' | 'current';
    includeTimeline: boolean;
  };
  qizheng: {
    mingGongMethod: 'mao-palace' | 'ascendant';
    nodeModel: 'true' | 'mean';
  };
  qimen: {
    juMethod: 'chaibu' | 'zhirun' | 'maoshan';
    centerPalace: 'kun2' | 'yang-gen8-yin-kun2';
    feipanMode: 'star-only' | 'all-fly';
  };
  liuren: {
    guiRenTable: 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu';
    dayNightMode: 'mao-you' | 'sunrise-sunset';
    shehaiMode: 'depth' | 'meng-zhong-ji';
  };
  jinkoujue: {
    guiRenTable: 'jia-wu-geng-chou-wei' | 'jia-yang-wu-geng-niu';
    dayNightMode: 'mao-you' | 'sunrise-sunset';
  };
  xuankong: {
    hourDunMode: 'solstice' | 'nearest-jiazi';
  };
  almanac: {
    screeningMode: 'standard' | 'strict';
  };
  hecan: {
    missingLocationPolicy: 'skip-coord-systems' | 'default-beijing';
  };
  liuyao: {
    ziHourMode: '23:00' | '00:00';
  };
  xiaoliuren: {
    ziHourMode: '00:00' | '23:00';
    leapMonthMode: 'same' | 'next' | 'split-15';
  };
  astro: {
    houseSystem:
      | 'placidus'
      | 'whole_sign'
      | 'equal'
      | 'koch'
      | 'porphyry'
      | 'regiomontanus'
      | 'campanus'
      | 'alcabitius'
      | 'morinus'
      | 'meridian'
      | 'polich_page'
      | 'vehlow';
  };
  prompt: {
    preset: PromptPresetId;
    defaultTier: PromptDefaultTier;
    includeClassics: boolean;
    enableContract: boolean;
    replyStyle: PromptReplyStyle;
    timingMode: FortuneTimingMode;
    topTaskAnchor: boolean;
    customFramework: string;
  };
  time: {
    defaultDivinationTimeMode: 'current' | 'custom';
    defaultTimeStandard: 'beijing' | 'true-solar';
    defaultPlaceDisplayName: string;
    defaultPlaceLongitude: number;
    defaultPlaceLatitude: number;
    defaultBirthUseTrueSolar: boolean;
  };
  casting: {
    preferManualMode: 'manual' | 'auto';
    liuyaoDefaultMethod: 'coins' | 'manual' | 'yarrow' | 'time';
    meihuaDefaultMethod: 'time' | 'number' | 'character' | 'sound' | 'direction';
    jinkoujueDefaultMethod: 'time' | 'branch' | 'number' | 'random';
    tarotDefaultDrawMode: 'interactive' | 'random' | 'manual';
    tarotReversalMode: 'realistic' | 'balanced' | 'upright-only';
    tarotDeck: TarotDeckId;
    lenormandDefaultDrawMode: 'interactive' | 'random' | 'manual';
    ssgwDefaultMode: 'interactive' | 'random' | 'manual';
    kongmingDefaultMode: 'manual' | 'random';
    qimenDefaultMethod: 'zhuanpan' | 'feipan';
    xiaoliurenDefaultRule: 'common' | 'duoneng';
  };
}

export const DEFAULT_GLOBAL_RULES: GlobalRulesSettings = {
  bazi: {
    yearBoundary: 'lichun',
    ziHourMode: '23:00',
    nightZiStemMode: 'next-day',
    solarTermMode: 'exact-instant',
    patternMode: 'standard',
    kongWangMode: 'day',
    fortuneRule: 'exact-3days',
    includeExtraPalaces: true,
    mingGongMethod: 'traditional',
    yangRenMode: 'all-stems',
    shenshaBaseMode: 'year-and-day',
    xueTangMode: 'nayin',
    tianYiMode: 'standard',
    tianGuanMode: 'standard',
    hongYanMode: 'standard',
    tongZiMode: 'standard',
    commanderMode: 'standard',
  },
  ziwei: {
    ageDivide: 'normal',
    algorithm: 'default',
    mutagenSchool: 'default',
    leapMonthMode: 'split-15',
    plateType: 'heaven',
    tianmaMode: 'year',
    yearDivide: 'normal',
    horoscopeDivide: 'normal',
    dayDivide: 'forward',
    includeTimeline: false,
  },
  qizheng: {
    mingGongMethod: 'mao-palace',
    nodeModel: 'true',
  },
  qimen: {
    juMethod: 'chaibu',
    centerPalace: 'kun2',
    feipanMode: 'star-only',
  },
  liuren: {
    guiRenTable: 'jia-wu-geng-chou-wei',
    dayNightMode: 'mao-you',
    shehaiMode: 'depth',
  },
  jinkoujue: {
    guiRenTable: 'jia-wu-geng-chou-wei',
    dayNightMode: 'mao-you',
  },
  xuankong: {
    hourDunMode: 'solstice',
  },
  almanac: {
    screeningMode: 'standard',
  },
  hecan: {
    missingLocationPolicy: 'skip-coord-systems',
  },
  liuyao: {
    ziHourMode: '23:00',
  },
  xiaoliuren: {
    ziHourMode: '00:00',
    leapMonthMode: 'same',
  },
  astro: {
    houseSystem: 'placidus',
  },
  prompt: {
    preset: 'standard',
    defaultTier: 'standard',
    includeClassics: false,
    enableContract: true,
    replyStyle: 'standard',
    timingMode: 'auto',
    topTaskAnchor: true,
    customFramework: '',
  },
  time: {
    defaultDivinationTimeMode: 'current',
    defaultTimeStandard: 'beijing',
    defaultPlaceDisplayName: '北京市 东城区',
    defaultPlaceLongitude: 116.416,
    defaultPlaceLatitude: 39.928,
    defaultBirthUseTrueSolar: false,
  },
  casting: {
    preferManualMode: 'manual',
    liuyaoDefaultMethod: 'time',
    meihuaDefaultMethod: 'time',
    jinkoujueDefaultMethod: 'time',
    tarotDefaultDrawMode: 'random',
    tarotReversalMode: 'realistic',
    tarotDeck: ENABLE_CUSTOM_EDITION ? 'skin' : 'danjie-leopard',
    lenormandDefaultDrawMode: 'random',
    ssgwDefaultMode: 'interactive',
    kongmingDefaultMode: 'random',
    qimenDefaultMethod: 'zhuanpan',
    xiaoliurenDefaultRule: 'common',
  },
};

type OptionItem = { value: string; label: string };
export type GlobalRuleFieldDescriptor =
  | { kind: 'select'; id: string; group: keyof GlobalRulesSettings; key: string; label: string; options: OptionItem[] }
  | { kind: 'checkbox'; id: string; group: keyof GlobalRulesSettings; key: string; label: string }
  | {
      kind: 'textarea';
      id: string;
      group: keyof GlobalRulesSettings;
      key: string;
      label: string;
      placeholder?: string;
      rows?: number;
    };

export interface GlobalRuleSectionDescriptor {
  title: string;
  desc?: string;
  fields: GlobalRuleFieldDescriptor[];
}

export const GLOBAL_RULE_SECTIONS: GlobalRuleSectionDescriptor[] = [
  {
    title: '全局历法与时间分界（早晚子时 / 换月 / 换年 / 闰月）',
    fields: [
      {
        kind: 'select', id: 'gs-bazi-ziHourMode', group: 'bazi', key: 'ziHourMode', label: '八字早晚子时换日',
        options: [
          { value: '23:00', label: '23:00 换次日日柱（主流默认）' },
          { value: 'split-zi', label: '分早晚子时（23–24点保留当日日柱）' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-nightZiStemMode', group: 'bazi', key: 'nightZiStemMode', label: '晚子时天干（五鼠遁）',
        options: [
          { value: 'next-day', label: '按次日日干起时干（默认）' },
          { value: 'current-day', label: '按当日日干起时干' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-yearBoundary', group: 'bazi', key: 'yearBoundary', label: '八字年柱换年口径',
        options: [
          { value: 'lichun', label: '立春换年（主流默认）' },
          { value: 'lunar-new-year', label: '正月初一换年' },
          { value: 'dongzhi', label: '冬至换年' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-solarTermMode', group: 'bazi', key: 'solarTermMode', label: '八字月柱节气分界',
        options: [
          { value: 'exact-instant', label: '精确交节时刻换月（默认）' },
          { value: 'civil-day', label: '交节当日整日换月（00:00起）' },
        ],
      },
      {
        kind: 'select', id: 'gs-ziwei-dayDivide', group: 'ziwei', key: 'dayDivide', label: '紫微晚子时日界',
        options: [
          { value: 'forward', label: '23:00 进位至次日（默认）' },
          { value: 'current', label: '保留当日（00:00 换日）' },
        ],
      },
      {
        kind: 'select', id: 'gs-ziwei-yearDivide', group: 'ziwei', key: 'yearDivide', label: '紫微本命年界口径',
        options: [
          { value: 'normal', label: '农历正月初一（默认）' },
          { value: 'exact', label: '立春精确时刻' },
        ],
      },
      {
        kind: 'select', id: 'gs-ziwei-horoscopeDivide', group: 'ziwei', key: 'horoscopeDivide', label: '紫微运限年界口径',
        options: [
          { value: 'normal', label: '农历正月初一（默认）' },
          { value: 'exact', label: '立春精确时刻' },
        ],
      },
      {
        kind: 'select', id: 'gs-liuyao-ziHourMode', group: 'liuyao', key: 'ziHourMode', label: '六爻晚子时换日',
        options: [
          { value: '23:00', label: '23:00 换日柱（默认）' },
          { value: '00:00', label: '00:00 换日柱' },
        ],
      },
      {
        kind: 'select', id: 'gs-xiaoliuren-ziHourMode', group: 'xiaoliuren', key: 'ziHourMode', label: '小六壬晚子时换日',
        options: [
          { value: '00:00', label: '00:00 换日（默认）' },
          { value: '23:00', label: '23:00 换入次日农历' },
        ],
      },
      {
        kind: 'select', id: 'gs-xiaoliuren-leapMonthMode', group: 'xiaoliuren', key: 'leapMonthMode', label: '小六壬闰月折算',
        options: [
          { value: 'same', label: '闰月沿用本月序（默认）' },
          { value: 'next', label: '闰月按下一月算' },
          { value: 'split-15', label: '十五日前按本月、后按下月' },
        ],
      },
      {
        kind: 'select', id: 'gs-ziwei-leapMonthMode', group: 'ziwei', key: 'leapMonthMode', label: '紫微闰月折算口径',
        options: [
          { value: 'split-15', label: '十五日前按本月、十六日起按下月（默认）' },
          { value: 'same', label: '闰月全部沿用本月月序' },
          { value: 'next', label: '闰月全部按次月处理' },
        ],
      },
    ],
  },
  {
    title: '八字流派与格局神煞口径',
    fields: [
      {
        kind: 'select', id: 'gs-bazi-patternMode', group: 'bazi', key: 'patternMode', label: '格局取法口径',
        options: [
          { value: 'standard', label: '先特殊格后普通格（默认）' },
          { value: 'main-qi-first', label: '月令本气优先' },
          { value: 'special-first', label: '外格优先' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-commanderMode', group: 'bazi', key: 'commanderMode', label: '月令人元司令分野表',
        options: [
          { value: 'standard', label: '《三命通会/滴天髓》折中表（默认）' },
          { value: 'yuanhai', label: '《渊海子平》古法表（四孟月 7/5/18）' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-shenshaBaseMode', group: 'bazi', key: 'shenshaBaseMode', label: '神煞起例基准（贵人/三合类）',
        options: [
          { value: 'year-and-day', label: '年柱与日柱同查（默认·最主流）' },
          { value: 'day-only', label: '子平重日主：仅以日柱查' },
          { value: 'year-only', label: '古法重年命：仅以年柱查' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-xueTangMode', group: 'bazi', key: 'xueTangMode', label: '学堂 / 词馆查法',
        options: [
          { value: 'nayin', label: '年柱纳音五行查地支（默认·最主流）' },
          { value: 'stem-changsheng', label: '十天干十二长生查法（含丁酉学堂）' },
          { value: 'zheng-xuetang', label: '《三命通会》正学堂/正词馆（干支同见）' },
          { value: 'nayin-and-stem', label: '纳音 + 天干长生双查' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-tianYiMode', group: 'bazi', key: 'tianYiMode', label: '天乙贵人口诀',
        options: [
          { value: 'standard', label: '通行口诀：甲戊庚牛羊、六辛逢马虎（默认）' },
          { value: 'classical-geng-yinwu', label: '古诀：甲戊兼牛羊、庚辛逢马虎' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-tianGuanMode', group: 'bazi', key: 'tianGuanMode', label: '天官贵人口诀',
        options: [
          { value: 'standard', label: '《三命通会》五虎遁正官位（默认）' },
          { value: 'jingji-variant', label: '《五行精纪》别本口诀（丁酉戊丑）' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-yangRenMode', group: 'bazi', key: 'yangRenMode', label: '羊刃神煞查法',
        options: [
          { value: 'all-stems', label: '阴阳十干皆取帝旺刃（默认）' },
          { value: 'yang-only', label: '子平正统：五阳干有刃、阴干无刃' },
          { value: 'all-stems-guandai', label: '五阴干顺取冠带刃（辰未戌丑）' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-kongWangMode', group: 'bazi', key: 'kongWangMode', label: '旬空查法',
        options: [
          { value: 'day', label: '仅以日柱查旬空（默认）' },
          { value: 'day-and-year', label: '日柱兼查年柱旬空' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-hongYanMode', group: 'bazi', key: 'hongYanMode', label: '红艳煞查法',
        options: [
          { value: 'standard', label: '主流口诀：甲乙皆午，仅查日干（默认）' },
          { value: 'yi-shen', label: '古诀分取：甲午乙申，仅查日干' },
          { value: 'year-and-day', label: '年干日干同查（主流表）' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-tongZiMode', group: 'bazi', key: 'tongZiMode', label: '童子煞查法',
        options: [
          { value: 'standard', label: '季节+纳音合并查日支与时支（默认）' },
          { value: 'hour-only', label: '古法仅查时支' },
          { value: 'strict-both', label: '真童子：季节与纳音口诀须同中' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-fortuneRule', group: 'bazi', key: 'fortuneRule', label: '大运起运折算',
        options: [
          { value: 'exact-3days', label: '精确到分秒折算（默认）' },
          { value: 'round-day', label: '按整日取整折算（三日一年）' },
        ],
      },
      {
        kind: 'select', id: 'gs-bazi-mingGongMethod', group: 'bazi', key: 'mingGongMethod', label: '八字命宫推算口径',
        options: [
          { value: 'traditional', label: '卯宫安命·传统（默认）' },
          { value: 'solar-position', label: '按太阳过宫校正' },
        ],
      },
      {
        kind: 'checkbox', id: 'gs-bazi-includeExtraPalaces', group: 'bazi', key: 'includeExtraPalaces', label: '输出命宫 / 身宫 / 胎元 / 胎息',
      },
    ],
  },
  {
    title: '紫微斗数与七政四余口径',
    fields: [
      {
        kind: 'select', id: 'gs-ziwei-algorithm', group: 'ziwei', key: 'algorithm', label: '紫微安星流派',
        options: [
          { value: 'default', label: '通行《全书》版（默认）' },
          { value: 'zhongzhou', label: '中州派（王亭之安星）' },
          { value: 'beipai', label: '北派飞星精简（截空单星）' },
        ],
      },
      {
        kind: 'select', id: 'gs-ziwei-mutagenSchool', group: 'ziwei', key: 'mutagenSchool', label: '紫微四化口诀流派',
        options: [
          { value: 'default', label: '通行 / 飞星主流（默认）' },
          { value: 'zhongzhou', label: '中州派（王亭之：庚阳武府同）' },
          { value: 'zhanyan', label: '占验派（庚：阳武同相）' },
          { value: 'quanshu', label: '《全书》古法（戊日科·庚同阴·壬府科）' },
          { value: 'tianfu', label: '天府化科派（庚壬天府科）' },
        ],
      },
      {
        kind: 'select', id: 'gs-ziwei-plateType', group: 'ziwei', key: 'plateType', label: '紫微天地人三盘',
        options: [
          { value: 'heaven', label: '天盘·命宫立极（默认）' },
          { value: 'earth', label: '地盘·身宫立极' },
          { value: 'human', label: '人盘·福德宫立极' },
        ],
      },
      {
        kind: 'select', id: 'gs-ziwei-tianmaMode', group: 'ziwei', key: 'tianmaMode', label: '紫微天马起法',
        options: [
          { value: 'year', label: '按生年地支起年马（默认）' },
          { value: 'month', label: '按生月地支起月马' },
        ],
      },
      {
        kind: 'select', id: 'gs-ziwei-ageDivide', group: 'ziwei', key: 'ageDivide', label: '紫微虚岁与小限分界',
        options: [
          { value: 'normal', label: '按农历新年换岁（默认）' },
          { value: 'birthday', label: '按公历出生日换岁' },
        ],
      },
      {
        kind: 'select', id: 'gs-qizheng-mingGongMethod', group: 'qizheng', key: 'mingGongMethod', label: '七政立命宫与命度',
        options: [
          { value: 'mao-palace', label: '太阳加生时顺数至卯安命（默认）' },
          { value: 'ascendant', label: '出生地地平真上升点立命' },
        ],
      },
      {
        kind: 'select', id: 'gs-qizheng-nodeModel', group: 'qizheng', key: 'nodeModel', label: '七政罗睺/计都交点模型',
        options: [
          { value: 'true', label: '天文真月交点（默认）' },
          { value: 'mean', label: '莫希尔平均月交点' },
        ],
      },
      {
        kind: 'checkbox', id: 'gs-ziwei-includeTimeline', group: 'ziwei', key: 'includeTimeline', label: '附带紫微十二大限与流月时间线',
      },
    ],
  },
  {
    title: '奇门 / 六壬 / 金口诀 / 占星',
    fields: [
      {
        kind: 'select', id: 'gs-qimen-juMethod', group: 'qimen', key: 'juMethod', label: '奇门定局法',
        options: [
          { value: 'chaibu', label: '拆补法（默认）' },
          { value: 'zhirun', label: '置闰法' },
          { value: 'maoshan', label: '茅山道人法' },
        ],
      },
      {
        kind: 'select', id: 'gs-qimen-centerPalace', group: 'qimen', key: 'centerPalace', label: '奇门中五寄宫',
        options: [
          { value: 'kun2', label: '一律寄坤二宫（默认）' },
          { value: 'yang-gen8-yin-kun2', label: '阳遁寄艮八、阴遁寄坤二' },
        ],
      },
      {
        kind: 'select', id: 'gs-qimen-feipanMode', group: 'qimen', key: 'feipanMode', label: '飞盘奇门排布模式',
        options: [
          { value: 'star-only', label: '星飞门转（九星飞宫、门神环转，默认）' },
          { value: 'all-fly', label: '九星八门九神全飞盘（鸣法/统宗）' },
        ],
      },
      {
        kind: 'select', id: 'gs-liuren-guiRenTable', group: 'liuren', key: 'guiRenTable', label: '大六壬贵人起例',
        options: [
          { value: 'jia-wu-geng-chou-wei', label: '甲戊庚牛羊（通行，默认）' },
          { value: 'jia-yang-wu-geng-niu', label: '甲羊戊庚牛（古本）' },
        ],
      },
      {
        kind: 'select', id: 'gs-liuren-dayNightMode', group: 'liuren', key: 'dayNightMode', label: '大六壬昼夜贵人分界',
        options: [
          { value: 'mao-you', label: '卯至申为昼、酉至寅为夜（默认）' },
          { value: 'sunrise-sunset', label: '按占时与出生地/默认地实际日出日落' },
        ],
      },
      {
        kind: 'select', id: 'gs-liuren-shehaiMode', group: 'liuren', key: 'shehaiMode', label: '大六壬涉害课取法',
        options: [
          { value: 'depth', label: '涉害深者优先，复等比孟仲季（《大全》默认）' },
          { value: 'meng-zhong-ji', label: '所临地盘孟仲季优先（《指南》见机察微）' },
        ],
      },
      {
        kind: 'select', id: 'gs-jinkoujue-guiRenTable', group: 'jinkoujue', key: 'guiRenTable', label: '金口诀贵人起例',
        options: [
          { value: 'jia-wu-geng-chou-wei', label: '甲戊庚牛羊（通行，默认）' },
          { value: 'jia-yang-wu-geng-niu', label: '甲羊戊庚牛（古本）' },
        ],
      },
      {
        kind: 'select', id: 'gs-jinkoujue-dayNightMode', group: 'jinkoujue', key: 'dayNightMode', label: '金口诀昼夜贵人分界',
        options: [
          { value: 'mao-you', label: '卯至申为昼、酉至寅为夜（默认）' },
          { value: 'sunrise-sunset', label: '按占时与出生地/默认地实际日出日落' },
        ],
      },
      {
        kind: 'select', id: 'gs-astro-houseSystem', group: 'astro', key: 'houseSystem', label: '西洋星盘宫位制',
        options: [
          { value: 'placidus', label: '普拉西德制（默认）' },
          { value: 'whole_sign', label: '整宫制' },
          { value: 'equal', label: '等宫制' },
          { value: 'koch', label: '科赫制' },
          { value: 'porphyry', label: '波菲利制' },
          { value: 'regiomontanus', label: '雷吉奥蒙塔努斯制' },
          { value: 'campanus', label: '坎帕努斯制' },
          { value: 'alcabitius', label: '阿尔卡比特制' },
          { value: 'morinus', label: '莫里努斯制' },
          { value: 'meridian', label: '子午圈制' },
          { value: 'polich_page', label: '波利希-佩奇制（顶点制）' },
          { value: 'vehlow', label: '维洛等宫制' },
        ],
      },
    ],
  },
  {
    title: '风水 / 择日 / 合参口径',
    fields: [
      {
        kind: 'select', id: 'gs-xuankong-hourDunMode', group: 'xuankong', key: 'hourDunMode', label: '玄空流时紫白换遁分界',
        options: [
          { value: 'solstice', label: '冬至、夏至节气日换遁（默认）' },
          { value: 'nearest-jiazi', label: '冬夏至前后最近甲子日（与日家一致）' },
        ],
      },
      {
        kind: 'select', id: 'gs-almanac-screeningMode', group: 'almanac', key: 'screeningMode', label: '黄历择日初筛严格度',
        options: [
          { value: 'standard', label: '标准分级（清晰提示不暗箱一票掩盖，默认）' },
          { value: 'strict', label: '严格初筛（未明列宜、交节与大煞直列限制）' },
        ],
      },
      {
        kind: 'select', id: 'gs-hecan-missingLocationPolicy', group: 'hecan', key: 'missingLocationPolicy', label: '全术数合参缺出生地坐标时',
        options: [
          { value: 'skip-coord-systems', label: '跳过强依赖经纬度盘（不套用北京坐标，默认）' },
          { value: 'default-beijing', label: '按默认出生地经纬度估算并注明' },
        ],
      },
    ],
  },
];

export const PROMPT_PRESETS: ReadonlyArray<PromptPresetDefinition> = [
  {
    id: 'standard',
    label: '标准平衡（默认）',
    desc: '完整盘面 + 智能岁运 + 通俗分节结论，无古籍/废话干扰',
    patch: {
      preset: 'standard',
      defaultTier: 'standard',
      includeClassics: false,
      enableContract: true,
      replyStyle: 'standard',
      timingMode: 'auto',
      topTaskAnchor: true,
    },
  },
  {
    id: 'brief',
    label: '精简速读',
    desc: '核心骨架与关键要点，省约一半字数、快问快答更省额',
    patch: {
      preset: 'brief',
      defaultTier: 'brief',
      includeClassics: false,
      enableContract: true,
      replyStyle: 'concise',
      timingMode: 'auto',
      topTaskAnchor: false,
    },
  },
  {
    id: 'classics',
    label: '典籍深研',
    desc: '附带核验古籍原文与分层深挖，适合研读命理推演脉络',
    patch: {
      preset: 'classics',
      defaultTier: 'deep',
      includeClassics: true,
      enableContract: true,
      replyStyle: 'deep',
      timingMode: 'auto',
      topTaskAnchor: true,
    },
  },
  {
    id: 'raw',
    label: '纯盘面数据',
    desc: '只输出干净排盘事实与岁运，不附解读要求，方便自写提示词',
    patch: {
      preset: 'raw',
      defaultTier: 'standard',
      includeClassics: false,
      enableContract: false,
      replyStyle: 'standard',
      timingMode: 'auto',
      topTaskAnchor: false,
    },
  },
];

export function detectPromptPreset(prompt: GlobalRulesSettings['prompt']): PromptPresetId {
  if (prompt.customFramework.trim()) return 'custom';
  for (const item of PROMPT_PRESETS) {
    const p = item.patch;
    if (
      prompt.defaultTier === p.defaultTier
      && prompt.includeClassics === p.includeClassics
      && prompt.enableContract === p.enableContract
      && prompt.replyStyle === p.replyStyle
      && prompt.timingMode === p.timingMode
      && prompt.topTaskAnchor === p.topTaskAnchor
    ) {
      return item.id;
    }
  }
  return 'custom';
}

export function applyPromptPresetToSettings(
  current: GlobalRulesSettings['prompt'],
  presetId: Exclude<PromptPresetId, 'custom'>,
): GlobalRulesSettings['prompt'] {
  const found = PROMPT_PRESETS.find((item) => item.id === presetId) ?? PROMPT_PRESETS[0]!;
  return {
    ...current,
    ...found.patch,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

const enumOptions = new Map<string, readonly string[]>();
for (const section of GLOBAL_RULE_SECTIONS) {
  for (const field of section.fields) {
    if (field.kind === 'select') enumOptions.set(`${field.group}.${field.key}`, field.options.map(({ value }) => value));
  }
}
for (const [key, options] of Object.entries({
  'prompt.preset': [...PROMPT_PRESETS.map(({ id }) => id), 'custom'],
  'prompt.defaultTier': ['brief', 'standard', 'deep'],
  'prompt.replyStyle': ['standard', 'concise', 'deep'],
  'prompt.timingMode': ['auto', 'natal', 'years', 'months', 'days'],
  'time.defaultDivinationTimeMode': ['current', 'custom'],
  'time.defaultTimeStandard': ['beijing', 'true-solar'],
  'casting.preferManualMode': ['manual', 'auto'],
  'casting.liuyaoDefaultMethod': ['coins', 'manual', 'yarrow', 'time'],
  'casting.meihuaDefaultMethod': ['time', 'number', 'character', 'sound', 'direction'],
  'casting.jinkoujueDefaultMethod': ['time', 'branch', 'number', 'random'],
  'casting.tarotDefaultDrawMode': ['interactive', 'random', 'manual'],
  'casting.tarotReversalMode': ['realistic', 'balanced', 'upright-only'],
  'casting.tarotDeck': TAROT_DECK_OPTIONS.map(({ id }) => id),
  'casting.lenormandDefaultDrawMode': ['interactive', 'random', 'manual'],
  'casting.ssgwDefaultMode': ['interactive', 'random', 'manual'],
  'casting.kongmingDefaultMode': ['manual', 'random'],
  'casting.qimenDefaultMethod': ['zhuanpan', 'feipan'],
  'casting.xiaoliurenDefaultRule': ['common', 'duoneng'],
})) enumOptions.set(key, options);

function mergeGroup<T extends Record<string, unknown>>(group: keyof GlobalRulesSettings, defaults: T, raw: unknown): T {
  if (!isPlainObject(raw)) return { ...defaults };
  const result: Record<string, unknown> = { ...defaults };
  for (const key of Object.keys(defaults)) {
    const val = raw[key];
    if (typeof val !== typeof defaults[key]) continue;
    const options = enumOptions.get(`${group}.${key}`);
    if (typeof val === 'string' && options && !options.includes(val)) continue;
    if (typeof val === 'number') {
      const limit = key === 'defaultPlaceLatitude' ? 90 : 180;
      if (!Number.isFinite(val) || Math.abs(val) > limit) continue;
    }
    result[key] = val;
  }
  return result as T;
}

export function normalizeGlobalRules(parsed: unknown): GlobalRulesSettings {
  if (!isPlainObject(parsed)) return structuredClone(DEFAULT_GLOBAL_RULES);
  return {
    bazi: mergeGroup('bazi', DEFAULT_GLOBAL_RULES.bazi, parsed.bazi),
    ziwei: (() => {
      const merged = mergeGroup('ziwei', DEFAULT_GLOBAL_RULES.ziwei, parsed.ziwei);
      if (isPlainObject(parsed.ziwei) && parsed.ziwei.leapMonthMode === undefined && parsed.ziwei.fixLeap === false) {
        merged.leapMonthMode = 'same';
      }
      return merged;
    })(),
    qizheng: mergeGroup('qizheng', DEFAULT_GLOBAL_RULES.qizheng, parsed.qizheng),
    qimen: mergeGroup('qimen', DEFAULT_GLOBAL_RULES.qimen, parsed.qimen),
    liuren: mergeGroup('liuren', DEFAULT_GLOBAL_RULES.liuren, parsed.liuren),
    jinkoujue: mergeGroup('jinkoujue', DEFAULT_GLOBAL_RULES.jinkoujue, parsed.jinkoujue),
    xuankong: mergeGroup('xuankong', DEFAULT_GLOBAL_RULES.xuankong, parsed.xuankong),
    almanac: mergeGroup('almanac', DEFAULT_GLOBAL_RULES.almanac, parsed.almanac),
    hecan: mergeGroup('hecan', DEFAULT_GLOBAL_RULES.hecan, parsed.hecan),
    liuyao: mergeGroup('liuyao', DEFAULT_GLOBAL_RULES.liuyao, parsed.liuyao),
    xiaoliuren: mergeGroup('xiaoliuren', DEFAULT_GLOBAL_RULES.xiaoliuren, parsed.xiaoliuren),
    astro: mergeGroup('astro', DEFAULT_GLOBAL_RULES.astro, parsed.astro),
    prompt: (() => {
      const merged = mergeGroup('prompt', DEFAULT_GLOBAL_RULES.prompt, parsed.prompt);
      const rawPrompt = isPlainObject(parsed.prompt) ? parsed.prompt : {};
      if (rawPrompt.defaultTier === undefined && merged.includeClassics) {
        merged.defaultTier = 'deep';
      }
      merged.preset = detectPromptPreset(merged);
      return merged;
    })(),
    time: mergeGroup('time', DEFAULT_GLOBAL_RULES.time, parsed.time),
    casting: mergeGroup('casting', DEFAULT_GLOBAL_RULES.casting, parsed.casting),
  };
}

export function loadGlobalRules(): GlobalRulesSettings {
  try {
    return normalizeGlobalRules(JSON.parse(localStorage.getItem(GLOBAL_RULES_STORAGE_KEY) ?? 'null'));
  } catch {
    return structuredClone(DEFAULT_GLOBAL_RULES);
  }
}

export function saveGlobalRules(settings: GlobalRulesSettings): void {
  try {
    localStorage.setItem(GLOBAL_RULES_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 忽略隐私模式或配额限制
  }
  notifyGlobalRulesChanged(settings);
}

export function notifyGlobalRulesChanged(settings: GlobalRulesSettings): void {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(GLOBAL_RULES_CHANGED_EVENT, { detail: settings }));
  }
}

function collectDiff<T extends Record<string, unknown>>(current: T, defaults: T): Partial<T> {
  const diff: Partial<T> = {};
  for (const key of Object.keys(defaults) as Array<keyof T>) {
    if (current[key] !== defaults[key]) {
      diff[key] = current[key];
    }
  }
  return diff;
}

const ENGINE_RULE_GROUPS = [
  'bazi',
  'ziwei',
  'qizheng',
  'qimen',
  'liuren',
  'jinkoujue',
  'xuankong',
  'almanac',
  'hecan',
  'liuyao',
  'xiaoliuren',
  'astro',
  'prompt',
] as const;

function countNonDefaultRules(settings: GlobalRulesSettings): number {
  let count = 0;
  for (const group of ENGINE_RULE_GROUPS) {
    count += Object.keys(collectDiff(settings[group], DEFAULT_GLOBAL_RULES[group])).length;
  }
  return count;
}

function mergeNested(target: Record<string, unknown>, key: string, additions: Record<string, unknown>): void {
  if (!Object.keys(additions).length) return;
  const existing = isPlainObject(target[key]) ? target[key] : {};
  target[key] = { ...additions, ...existing };
}

/**
 * 将用户改动过的非默认流派规则自动注入对应术数的请求载荷。
 * 默认开启附经典依据时，也会为支持典籍的方法自动附带 includeClassics: true。
 */
export function applyGlobalRulesToPayload(
  method: Method,
  payload: unknown,
  supportsIncludeClassics: boolean,
  settings = loadGlobalRules(),
): unknown {
  if (!isPlainObject(payload)) return payload;
  const needsClassicsInjection =
    supportsIncludeClassics
    && !NON_CLASSICS_METHODS.has(method)
    && (settings.prompt.includeClassics || settings.prompt.includeClassics !== DEFAULT_GLOBAL_RULES.prompt.includeClassics);
  const needsTarotReversalInjection =
    method === 'tarot'
    && settings.casting.tarotReversalMode !== DEFAULT_GLOBAL_RULES.casting.tarotReversalMode;
  if (countNonDefaultRules(settings) === 0 && !needsClassicsInjection && !needsTarotReversalInjection) return payload;

  const next: Record<string, unknown> = { ...payload };
  let changed = false;

  if (method === 'bazi') {
    const diff = collectDiff(settings.bazi, DEFAULT_GLOBAL_RULES.bazi);
    if (Object.keys(diff).length) {
      mergeNested(next, 'rules', diff);
      changed = true;
    }
  }

  if (method === 'ziwei' || method === 'ziwei-synastry' || method === 'bazi-ziwei' || method === 'minglu') {
    const { includeTimeline: _omit, ...ziweiRuleCurrent } = settings.ziwei;
    const { includeTimeline: _omitDefault, ...ziweiRuleDefault } = DEFAULT_GLOBAL_RULES.ziwei;
    const ziweiDiff = collectDiff(ziweiRuleCurrent, ziweiRuleDefault);

    if (Object.keys(ziweiDiff).length) {
      if (method === 'ziwei') {
        mergeNested(next, 'rules', ziweiDiff);
        changed = true;
      } else if (method === 'ziwei-synastry') {
        if (isPlainObject(next.person1)) {
          const p1 = { ...next.person1 };
          mergeNested(p1, 'rules', ziweiDiff);
          next.person1 = p1;
          changed = true;
        }
        if (isPlainObject(next.person2)) {
          const p2 = { ...next.person2 };
          mergeNested(p2, 'rules', ziweiDiff);
          next.person2 = p2;
          changed = true;
        }
      } else {
        mergeNested(next, 'ziweiRules', ziweiDiff);
        changed = true;
      }
    }

    if (method === 'ziwei' && settings.ziwei.includeTimeline !== DEFAULT_GLOBAL_RULES.ziwei.includeTimeline && next.includeTimeline === undefined) {
      next.includeTimeline = settings.ziwei.includeTimeline;
      changed = true;
    }
  }

  if (method === 'instant' && (next.type === 'ziwei' || next.type === 'bazi-ziwei')) {
    if (settings.ziwei.algorithm !== DEFAULT_GLOBAL_RULES.ziwei.algorithm && next.ziweiAlgorithm === undefined) {
      next.ziweiAlgorithm = settings.ziwei.algorithm;
      changed = true;
    }
  }

  if (method === 'qizheng' || method === 'qizheng-range') {
    const diff = collectDiff(settings.qizheng, DEFAULT_GLOBAL_RULES.qizheng);
    if (Object.keys(diff).length) {
      mergeNested(next, 'options', diff);
      changed = true;
    }
  }

  if (method === 'qimen') {
    const qimenDiff = collectDiff(settings.qimen, DEFAULT_GLOBAL_RULES.qimen);
    const existingQimen = isPlainObject(next.qimen) ? next.qimen : {};
    const existingScope = typeof existingQimen.scope === 'string' ? existingQimen.scope : 'hour';
    const existingMethod = typeof existingQimen.method === 'string' ? existingQimen.method : 'zhuanpan';
    const filtered: Record<string, unknown> = { ...qimenDiff };
    if (existingScope === 'month' || existingScope === 'year') {
      delete filtered.juMethod;
    }
    if (existingMethod !== 'feipan') {
      delete filtered.feipanMode;
    }
    if (Object.keys(filtered).length) {
      mergeNested(next, 'qimen', filtered);
      changed = true;
    }
  }

  if (method === 'qimen-lifetime') {
    if (settings.qimen.juMethod === 'zhirun' && next.juMethod === undefined) {
      next.juMethod = 'zhirun';
      changed = true;
    }
  }

  if (method === 'liuren') {
    const diff = collectDiff(settings.liuren, DEFAULT_GLOBAL_RULES.liuren) as Record<string, unknown>;
    if (Object.keys(diff).length) {
      const existing = isPlainObject(next.liuren) ? next.liuren : {};
      const effectiveMode = existing.dayNightMode ?? diff.dayNightMode;
      if (effectiveMode === 'sunrise-sunset') {
        if (existing.latitude === undefined) diff.latitude = settings.time.defaultPlaceLatitude;
        if (existing.longitude === undefined) diff.longitude = settings.time.defaultPlaceLongitude;
      }
      mergeNested(next, 'liuren', diff);
      changed = true;
    }
  }

  if (method === 'jinkoujue') {
    const diff = collectDiff(settings.jinkoujue, DEFAULT_GLOBAL_RULES.jinkoujue) as Record<string, unknown>;
    if (Object.keys(diff).length) {
      const existing = isPlainObject(next.jinkoujue) ? next.jinkoujue : {};
      const effectiveMode = existing.dayNightMode ?? diff.dayNightMode;
      if (effectiveMode === 'sunrise-sunset') {
        if (existing.latitude === undefined) diff.latitude = settings.time.defaultPlaceLatitude;
        if (existing.longitude === undefined) diff.longitude = settings.time.defaultPlaceLongitude;
      }
      mergeNested(next, 'jinkoujue', diff);
      changed = true;
    }
  }

  if (method === 'xuankong' || method === 'residential') {
    const diff = collectDiff(settings.xuankong, DEFAULT_GLOBAL_RULES.xuankong);
    if (diff.hourDunMode !== undefined && next.hourDunMode === undefined) {
      next.hourDunMode = diff.hourDunMode;
      changed = true;
    }
  }

  if (method === 'almanac') {
    const diff = collectDiff(settings.almanac, DEFAULT_GLOBAL_RULES.almanac);
    if (diff.screeningMode !== undefined && next.screeningMode === undefined) {
      next.screeningMode = diff.screeningMode;
      changed = true;
    }
  }

  if (method === 'liuyao') {
    const diff = collectDiff(settings.liuyao, DEFAULT_GLOBAL_RULES.liuyao);
    if (Object.keys(diff).length) {
      mergeNested(next, 'liuyao', diff);
      changed = true;
    }
  }

  if (method === 'xiaoliuren') {
    const diff = collectDiff(settings.xiaoliuren, DEFAULT_GLOBAL_RULES.xiaoliuren);
    if (Object.keys(diff).length) {
      mergeNested(next, 'xiaoliuren', diff);
      changed = true;
    }
  }

  if (method === 'astrolabe' || method === 'astrolabe-range' || method === 'astrolabe-synastry') {
    const diff = collectDiff(settings.astro, DEFAULT_GLOBAL_RULES.astro);
    if (Object.keys(diff).length) {
      mergeNested(next, 'options', diff);
      changed = true;
    }
  }

  if (needsTarotReversalInjection) {
    const existingTarot = isPlainObject(next.tarot) ? next.tarot : {};
    if (existingTarot.manualCards === undefined && existingTarot.reversalMode === undefined) {
      mergeNested(next, 'tarot', { reversalMode: settings.casting.tarotReversalMode });
      changed = true;
    }
  }

  if (
    supportsIncludeClassics
    && !NON_CLASSICS_METHODS.has(method)
    && (settings.prompt.includeClassics || settings.prompt.includeClassics !== DEFAULT_GLOBAL_RULES.prompt.includeClassics)
  ) {
    mergeNested(next, 'prompt', { includeClassics: settings.prompt.includeClassics });
    changed = true;
  }

  return changed ? next : payload;
}

if (typeof window !== 'undefined') {
  setDefaultPromptGuidanceProvider(() => loadGlobalRules().prompt);
  setDefaultFortuneTimingModeProvider(() => loadGlobalRules().prompt.timingMode);
}
