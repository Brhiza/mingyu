import type { GlobalRuleSectionDescriptor } from './web-settings';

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
