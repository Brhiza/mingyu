import { globalRuleChoices, type GlobalRuleFieldDescriptor, type GlobalRuleSectionDescriptor, type GlobalRulesSettings } from './web-settings';

function select<Group extends keyof GlobalRulesSettings, Key extends keyof GlobalRulesSettings[Group] & string>(
  group: Group, key: Key, label: string, ...labels: string[]
): GlobalRuleFieldDescriptor {
  const options = globalRuleChoices(group, key).map((value, index) => ({ value, label: labels[index] ?? value }));
  return { kind: 'select', id: `gs-${group}-${key}`, group, key, label, options };
}

function checkbox<Group extends keyof GlobalRulesSettings, Key extends keyof GlobalRulesSettings[Group] & string>(
  group: Group, key: Key, label: string,
): GlobalRuleFieldDescriptor {
  return { kind: 'checkbox', id: `gs-${group}-${key}`, group, key, label };
}

const section = (title: string, fields: GlobalRuleFieldDescriptor[]): GlobalRuleSectionDescriptor => ({ title, fields });

export const GLOBAL_RULE_SECTIONS: GlobalRuleSectionDescriptor[] = [
  section('全局历法与时间分界（早晚子时 / 换月 / 换年 / 闰月）', [
    select('bazi', 'ziHourMode', '八字早晚子时换日', '23:00 换次日日柱（主流默认）', '分早晚子时（23–24点保留当日日柱）'),
    select('bazi', 'nightZiStemMode', '晚子时天干（仅分早晚子时生效）', '按次日日干起时干（默认）', '按当日日干起时干'),
    select('bazi', 'yearBoundary', '八字年柱换年口径', '立春换年（主流默认）', '正月初一换年', '冬至换年'),
    select('bazi', 'solarTermMode', '八字月柱节气分界', '精确交节时刻换月（默认）', '交节当日整日换月（00:00起）'),
    select('ziwei', 'dayDivide', '紫微晚子时日界', '23:00 进位至次日（默认）', '保留当日（00:00 换日）'),
    select('ziwei', 'yearDivide', '紫微本命年界口径', '农历正月初一（默认）', '立春精确时刻'),
    select('ziwei', 'horoscopeDivide', '紫微月柱及运限年月（即时盘仅月柱）', '农历正月换年、农历月分月（默认）', '立春换年、交节瞬时换月'),
    select('liuyao', 'ziHourMode', '六爻晚子时换日', '23:00 换日柱（默认）', '00:00 换日柱'),
    select('meihua', 'ziHourMode', '梅花晚子时换日', '23:00 换日柱与农历日期（默认）', '00:00 换日柱与农历日期，晚子时干仍从次日'),
    select('xiaoliuren', 'ziHourMode', '小六壬晚子时换日', '00:00 换日（默认）', '23:00 换入次日农历'),
    select('xiaoliuren', 'leapMonthMode', '小六壬闰月折算', '闰月沿用本月序（默认）', '闰月按下一月算', '十五日前按本月、后按下月'),
    select('ziwei', 'leapMonthMode', '紫微闰月折算口径', '初一至十五按本月、十六日起按下月（默认）', '闰月全部沿用本月月序', '闰月全部按次月处理'),
  ]),
  section('八字流派与格局神煞口径', [
    select('bazi', 'patternMode', '格局取法口径', '先特殊格后普通格（默认）', '月令本气优先', '特殊格后先核金神火制，其他外格作兼象'),
    select('bazi', 'commanderMode', '月令人元司令分野表', '《三命通会/滴天髓》折中表（默认）', '《渊海子平》古法表（四孟月 7/5/18）'),
    select('bazi', 'shenshaBaseMode', '神煞起例基准（贵人/三合类）', '年柱与日柱同查（默认·最主流）', '子平重日主：仅以日柱查', '古法重年命：仅以年柱查'),
    select('bazi', 'xueTangMode', '学堂 / 词馆查法',
      '年柱纳音五行查地支（默认·最主流）', '十天干十二长生查法（含丁酉学堂）', '《三命通会》正学堂/正词馆（干支同见）', '纳音 + 天干长生双查',
    ),
    select('bazi', 'tianYiMode', '天乙贵人口诀', '通行口诀：甲戊庚牛羊、六辛逢马虎（默认）', '古诀：甲戊兼牛羊、庚辛逢马虎'),
    select('bazi', 'tianGuanMode', '天官贵人口诀', '《三命通会》五虎遁正官位（默认）', '《五行精纪》别本口诀（丁酉戊丑）'),
    select('bazi', 'yangRenMode', '羊刃神煞查法', '阴阳十干皆取帝旺刃（默认）', '子平正统：五阳干有刃、阴干无刃', '五阴干顺取冠带刃（辰未戌丑）'),
    select('bazi', 'kongWangMode', '旬空查法', '仅以日柱查旬空（默认）', '日柱兼查年柱旬空'),
    select('bazi', 'hongYanMode', '红艳煞查法', '主流口诀：甲乙皆午，仅查日干（默认）', '古诀分取：甲午乙申，仅查日干', '年干日干同查（主流表）'),
    select('bazi', 'tongZiMode', '童子煞查法', '季节+纳音合并查日支与时支（默认）', '古法仅查时支', '真童子：季节与纳音口诀须同中'),
    select('bazi', 'deXiuMode', '德秀贵人查法', '通行单干查表（默认·与主流排盘一致）', '古法严论：须德与完整秀对同见'),
    select('bazi', 'tianLuoMode', '天罗地网查法', '年/日支戌亥、辰巳互见（默认）', '《三命通会》古法：火命戌亥、水土命辰巳', '四柱任意地支戌亥/辰巳互见'),
    select('bazi', 'sanQiMode', '三奇贵人查法', '顺排连珠：含壬癸辛与辛壬癸（默认）', '古本严序：仅顺排甲戊庚/乙丙丁/壬癸辛', '宽松不限序：四柱三干同见即中'),
    select('bazi', 'guChenMode', '孤辰 / 寡宿基准', '传统古法：仅以年支查（默认）', '年支与日支同查'),
    select('bazi', 'fortuneRule', '大运起运折算', '精确到分秒折算（默认）', '按整日取整折算（三日一年）'),
    select('bazi', 'earthRule', '十二长生口径', '火土同宫（默认·戊寅己酉）', '水土同宫（戊申己卯）', '五行不分阴阳均顺行（土起寅）'),
    select('bazi', 'mingGongMethod', '八字命身宫（须开启辅助宫位）', '卯宫安命·传统（默认）', '按中气过宫校正命宫', '紫微农历法安命身（闰月十六日起作次月）'),
    checkbox('bazi', 'includeExtraPalaces', '输出命宫 / 身宫 / 胎元 / 胎息'),
  ]),
  section('紫微斗数与七政四余口径', [
    select('ziwei', 'algorithm', '紫微安星流派', '通行《全书》版（默认）', '中州派（王亭之安星）', '北派飞星精简（截空单星）'),
    select('ziwei', 'mutagenSchool', '紫微四化口诀流派',
      '通行 / 飞星主流（默认）', '中州派（王亭之：庚阳武府同）', '占验派（庚：阳武同相）', '《全书》古法（戊日科·庚同阴·壬府科）', '天府化科派（庚壬天府科）',
    ),
    select('ziwei', 'brightnessSchool', '紫微庙旺表流派',
      '现行标准庙旺表（默认）', '《紫微斗数全书·星垣论》校勘口径', '王亭之中州星表口径',
    ),
    select('ziwei', 'kuiYueMode', '紫微辛年魁钺安星', '通用口诀：辛年魁午钺寅（默认）', '《全书》古本异说：辛年魁寅钺午'),
    select('ziwei', 'shangShiMode', '紫微天伤天使安星', '随安星流派自动切换（默认）', '固定天伤仆役 / 天使疾厄', '中州法：阴男阳女互换'),
    select('ziwei', 'plateType', '紫微天地人三盘', '天盘·命宫立极（默认）', '地盘·身宫立极', '人盘·福德宫立极'),
    select('ziwei', 'tianmaMode', '紫微天马起法', '按生年地支起年马（默认）', '按生月地支起月马'),
    select('ziwei', 'ageDivide', '紫微虚岁与小限分界', '按农历新年换岁（默认）', '按公历出生日换岁'),
    select('qizheng', 'mingGongMethod', '七政立命宫与命度', '太阳加生时顺数至卯安命（默认）', '出生地地平真上升点立命'),
    select('qizheng', 'nodeModel', '七政罗睺/计都交点模型', '天文真月交点（默认）', '莫希尔平均月交点'),
    checkbox('ziwei', 'includeTimeline', '附带紫微十二大限与流月时间线'),
  ]),
  section('奇门 / 六壬 / 金口诀 / 占星', [
    select('qimen', 'juMethod', '奇门定局法', '拆补法（默认）', '置闰法', '茅山道人法'),
    select('qimen', 'centerPalace', '奇门中五寄宫', '一律寄坤二宫（默认）', '阳遁寄艮八、阴遁寄坤二'),
    select('qimen', 'feipanMode', '飞盘奇门排布模式', '星飞门转（九星飞宫、门神环转，默认）', '九宫全飞（鸣法/统宗，含中门，不寄宫）'),
    select('liuren', 'guiRenTable', '大六壬贵人起例', '甲戊庚牛羊（通行，默认）', '甲羊戊庚牛（古本）'),
    select('liuren', 'dayNightMode', '大六壬昼夜贵人分界', '卯至申为昼、酉至寅为夜（默认）', '按占时与出生地/默认地实际日出日落'),
    select('liuren', 'shehaiMode', '大六壬涉害课取法', '涉害深者优先，复等比孟仲季（《大全》默认）', '所临地盘孟仲季优先（《指南》见机察微）'),
    select('jinkoujue', 'guiRenTable', '金口诀贵人起例', '甲戊庚牛羊（通行，默认）', '甲羊戊庚牛（古本）'),
    select('jinkoujue', 'dayNightMode', '金口诀昼夜贵人分界', '卯至申为昼、酉至寅为夜（默认）', '按占时与出生地/默认地实际日出日落'),
    select('astro', 'houseSystem', '西洋星盘宫位制',
      '普拉西德制（默认）', '整宫制', '等宫制', '科赫制', '波菲利制', '雷吉奥蒙塔努斯制', '坎帕努斯制', '阿尔卡比特制', '莫里努斯制', '子午圈制',
      '波利希-佩奇制（顶点制）', '维洛等宫制',
    ),
    select('astro', 'termsMode', '古典占星界主星（Terms）', '埃及界·希腊化主流（默认）', '托勒密界·古典/卜卦复兴'),
    select('astro', 'lotOfFortuneMode', '西洋星盘福点昼夜公式', '分昼夜翻转·希腊化主流（默认）', '托勒密恒用昼式（不分昼夜）'),
    select('astro', 'firdariaSchool', '法达星限流派（Firdaria）', '比鲁尼（夜盘月亮起，水星后接交点·默认）', '博纳蒂（夜盘月亮起，火星后接交点）'),
    checkbox('astro', 'includeAsteroids', '西洋星盘附带四大主小行星（谷神/智神/婚神/灶神）'),
    select('vedic', 'ayanamsa', '印度占星岁差口径（Ayanamsa）',
      'Lahiri 拉希里（印度官定默认）', 'Raman 拉曼口径', 'Krishnamurti (KP)', 'Fagan-Bradley 西方恒星', 'Yukteshwar 尤克特斯瓦',
    ),
    select('vedic', 'nodeModel', '印度占星南北交点（Rahu/Ketu）', '真交点（True Node·默认）', '平交点（Mean Node）'),
    select('vedic', 'perspective', '印度占星八部合婚视角', '双方对称（默认）', '甲方为男方（P1 依男方口诀）', '乙方为男方（P2 依男方口诀）'),
    select('qimenLifetime', 'method', '奇门终身局排盘式', '转盘奇门（默认）', '飞盘奇门'),
    select('qimenLifetime', 'stageModel', '奇门终身局行限模型',
      '十年干支大运（默认）', '四柱四限（年月日起分限）', '九宫巡行（逐宫顺逆）', '符使交参（值符值使交替）',
    ),
    select('suyao', 'leapMonthPolicy', '宿曜占星闰月分界', '沿用本月月序（默认）', '十五日前本月、十六日起次月'),
    select('suyao', 'oxMergeRule', '宿曜二十七宿牛宿归并', '值日归女、值年归斗（默认）', '值日、值年均归女', '值日、值年均归斗'),
    select('humanDesign', 'nodeModel', '人类图南北交点模型', '真交点（True Node·默认）', '平交点（Mean Node）'),
  ]),
  section('风水 / 择日 / 合参口径', [
    select('bazhai', 'yearBoundary', '八宅命卦年界', '立春实际交节（默认）', '农历正月初一（北京时间零点）'),
    select('xuankong', 'hourDunMode', '玄空流时紫白换遁分界', '冬至、夏至节气日换遁（默认）', '冬夏至前后最近甲子日（与日家一致）'),
    select('almanac', 'screeningMode', '黄历择日初筛严格度', '标准分级（清晰提示不暗箱一票掩盖，默认）', '严格初筛（未明列宜、交节与大煞直列限制）'),
    select('hecan', 'missingLocationPolicy', '全术数合参缺出生地坐标时', '跳过强依赖经纬度盘（不套用北京坐标，默认）', '按默认出生地经纬度估算并注明'),
  ]),
];
