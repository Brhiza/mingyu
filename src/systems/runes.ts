import type { z } from 'zod';
import { formatSchoolGuidance } from '../prompt-selection';
import type { runesInput } from '../schema';
import { randomContext } from './random';
import { buildMethodSituationDigest } from './situation-digest';

export type RuneAett = 'freyr' | 'heimdall' | 'tyr';
export type RuneSpreadType = 'single' | 'three' | 'five' | 'nine';
export type ThreeSpreadMode = 'time' | 'situation';

export interface RuneDefinition {
  number: number;
  id: string;
  symbol: string;
  nameOldNorse: string;
  nameZh: string;
  phonetic: string;
  aett: RuneAett;
  aettZh: string;
  element: 'fire' | 'water' | 'earth' | 'air' | 'ice' | 'light';
  elementZh: string;
  reversible: boolean;
  keywords: string[];
  uprightMeaning: string;
  reversedMeaning: string;
  merkstaveAdvisory: string;
}

export interface DrawnRune {
  positionIndex: number;
  positionName: string;
  positionRole: string;
  rune: RuneDefinition;
  reversed: boolean;
  orientationLabel: '正位' | '逆位' | '正向（对称无逆位）';
  orientationNote: string | null;
  activeMeaning: string;
}

export interface RunesData {
  spread: RuneSpreadType;
  spreadNameZh: string;
  threeMode?: ThreeSpreadMode;
  allowReversed: boolean;
  timestamp: number;
  drawMethod: string;
  drawn: DrawnRune[];
  limitations: string[];
}

export const RUNES_SCHOOL_LABELS = {
  'elder-futhark': {
    label: '古弗萨克传统意象派（Elder Futhark 符义与正逆位）',
    task: '逐符结合牌位职责、正逆位（对称不可逆符结合默克位警示）与古诺尔斯原义解析处境。',
    basis: '24 枚古弗萨克卢恩符文核心诗意（Rune Poems）与正逆位传统',
  },
  aettir: {
    label: '三埃特与元素流变派（Freyr / Heimdall / Tyr）',
    task: '分析所抽符文在三大埃特（创造物质/宿命淬炼/群体秩序）与火水风土冰光元素中的结构倾侧。',
    basis: 'Elder Futhark 三埃特八分结构与自然元素分布',
  },
} as const;

export const NON_REVERSIBLE_RUNE_IDS = new Set<string>([
  'gebo',
  'hagalaz',
  'nauthiz',
  'isa',
  'jera',
  'eihwaz',
  'sowilo',
  'ingwaz',
  'dagaz',
]);

export const ELDER_FUTHARK_RUNES: readonly RuneDefinition[] = [
  { number: 1, id: 'fehu', symbol: 'ᚠ', nameOldNorse: 'Fehu', nameZh: '费胡（财富与牛群）', phonetic: 'f', aett: 'freyr', aettZh: '弗雷埃特（创造与物质）', element: 'fire', elementZh: '火', reversible: true, keywords: ['流动财富', '初始资源', '丰盛馈赠', '行动力'], uprightMeaning: '物质收获、资金流动顺畅、努力得偿所愿、新计划启动的能量储备。', reversedMeaning: '财务损耗、资源错配、贪执守财或进展受阻，需检查收支与投入回报。', merkstaveAdvisory: '警惕因短视或过度执着占有而导致资源停滞。' },
  { number: 2, id: 'uruz', symbol: 'ᚢ', nameOldNorse: 'Uruz', nameZh: '乌鲁兹（原牛之力）', phonetic: 'u', aett: 'freyr', aettZh: '弗雷埃特（创造与物质）', element: 'earth', elementZh: '土', reversible: true, keywords: ['原始生命力', '体魄健康', '意志韧性', '蜕变成形'], uprightMeaning: '充沛的体力与胆识、突破瓶颈、面对现实重塑新局面的野性力量。', reversedMeaning: '精力透支、意志消沉、错过契机或冲动蛮干导致体力耗损。', merkstaveAdvisory: '防精力分散与盲目硬碰硬，需休养生息重整力量。' },
  { number: 3, id: 'thurisaz', symbol: 'ᚦ', nameOldNorse: 'Thurisaz', nameZh: '苏里萨兹（巨人之棘）', phonetic: 'th', aett: 'freyr', aettZh: '弗雷埃特（创造与物质）', element: 'fire', elementZh: '火', reversible: true, keywords: ['雷神之锤', '界限防卫', '危机破局', '静观其变'], uprightMeaning: '强力防御与果断清障；重大行动前的必要停顿与审慎考量。', reversedMeaning: '固执拒谏、防御过当误伤贵人，或情绪失控招致反噬。', merkstaveAdvisory: '切忌冲动出击，先厘清真威胁与自我防卫执念。' },
  { number: 4, id: 'ansuz', symbol: 'ᚨ', nameOldNorse: 'Ansuz', nameZh: '安苏兹（阿萨神谕）', phonetic: 'a', aett: 'freyr', aettZh: '弗雷埃特（创造与物质）', element: 'air', elementZh: '风', reversible: true, keywords: ['神圣讯息', '言语沟通', '导师指点', '灵感启示'], uprightMeaning: '关键信息传达、口才文书顺利、长辈或智者提点、灵光一现。', reversedMeaning: '误解沟通、流言干扰、信息不透明或拒绝倾听忠告。', merkstaveAdvisory: '复核契约与信息来源，警惕失真承诺或言语失察。' },
  { number: 5, id: 'raidho', symbol: 'ᚱ', nameOldNorse: 'Raidho', nameZh: '莱德霍（旅途车轮）', phonetic: 'r', aett: 'freyr', aettZh: '弗雷埃特（创造与物质）', element: 'air', elementZh: '风', reversible: true, keywords: ['旅程迁移', '秩序节奏', '正道推进', '法律公正'], uprightMeaning: '行程顺遂、步调协调、搬迁出差、按规则稳步迈向目标。', reversedMeaning: '行程延误、节奏失调、计划改道或人际步调不一致。', merkstaveAdvisory: '出行与契约宜留余量，忌强求按原定死板日程推进。' },
  { number: 6, id: 'kenaz', symbol: 'ᚲ', nameOldNorse: 'Kenaz', nameZh: '肯纳兹（智慧火炬）', phonetic: 'k', aett: 'freyr', aettZh: '弗雷埃特（创造与物质）', element: 'fire', elementZh: '火', reversible: true, keywords: ['光明洞察', '技艺专精', '创造热情', '拨云见日'], uprightMeaning: '真相显明、学习钻研大进、艺术灵感迸发、关系回暖升温。', reversedMeaning: '视野受蒙、灵感枯竭、暗箱隐情或热情冷却熄灭。', merkstaveAdvisory: '勿在混沌不清时盲目表态，先重新点亮内在专注。' },
  { number: 7, id: 'gebo', symbol: 'ᚷ', nameOldNorse: 'Gebo', nameZh: '盖博（礼物与契约）', phonetic: 'g', aett: 'freyr', aettZh: '弗雷埃特（创造与物质）', element: 'air', elementZh: '风', reversible: false, keywords: ['对等交换', '合作盟约', '赠予与感恩', '平衡伙伴'], uprightMeaning: '平等互惠的伙伴关系、良缘缔结、恰如其分的赠予与双赢合作。', reversedMeaning: '【对称无逆位】警惕不对等付出、人情绑架或合作失衡。', merkstaveAdvisory: '默克位警示：勿让付出失衡或陷入单方面消耗，守住对等契约精神。' },
  { number: 8, id: 'wunjo', symbol: 'ᚹ', nameOldNorse: 'Wunjo', nameZh: '乌乔（喜悦与圆满）', phonetic: 'w', aett: 'freyr', aettZh: '弗雷埃特（创造与物质）', element: 'earth', elementZh: '土', reversible: true, keywords: ['欣喜共融', '愿望达成', '团队和谐', '归属感'], uprightMeaning: '由衷的喜悦、阶段性收获、团队融洽与心理舒展。', reversedMeaning: '期望落空、短暂郁结、强颜欢笑或群体内部隐性摩擦。', merkstaveAdvisory: '勿沉溺虚浮享乐或压抑真实不满，直面内心微恙。' },
  { number: 9, id: 'hagalaz', symbol: 'ᚺ', nameOldNorse: 'Hagalaz', nameZh: '哈加拉兹（冰雹突变）', phonetic: 'h', aett: 'heimdall', aettZh: '海姆达尔埃特（宿命与淬炼）', element: 'ice', elementZh: '冰/水', reversible: false, keywords: ['不可抗力', '骤变破局', '外力洗礼', '破而后立'], uprightMeaning: '突如其来的环境剧变打破旧结构，迫使人清醒面对并迎来雨过天晴的净化。', reversedMeaning: '【对称无逆位】剧烈动荡与延迟，切忌对抗大势。', merkstaveAdvisory: '默克位警示：接纳不可控之变，稳住核心即可化危机为清洗契机。' },
  { number: 10, id: 'nauthiz', symbol: 'ᚾ', nameOldNorse: 'Nauthiz', nameZh: '诺西兹（需求与磨砺）', phonetic: 'n', aett: 'heimdall', aettZh: '海姆达尔埃特（宿命与淬炼）', element: 'fire', elementZh: '火', reversible: false, keywords: ['匮乏考验', '内在需求', '延迟忍耐', '擦火自救'], uprightMeaning: '面对限制与压力时磨砺出的克制与自救力，迫使你区分「想要」与「真正需要」。', reversedMeaning: '【对称无逆位】焦虑急躁、捉襟见肘，需先收敛欲望稳固根本。', merkstaveAdvisory: '默克位警示：戒急用忍，苦境正是锻造内在定力的火石。' },
  { number: 11, id: 'isa', symbol: 'ᛁ', nameOldNorse: 'Isa', nameZh: '伊萨（坚冰与静止）', phonetic: 'i', aett: 'heimdall', aettZh: '海姆达尔埃特（宿命与淬炼）', element: 'ice', elementZh: '冰', reversible: false, keywords: ['冻结等待', '冷静抽离', '内在聚焦', '蓄势待春'], uprightMeaning: '外在事务暂入冰封停滞期，宜按兵不动、冷静沉淀、保存实力等待解冻。', reversedMeaning: '【对称无逆位】冷漠孤立或停滞拖延，不可强行破冰。', merkstaveAdvisory: '默克位警示：莫把冷静变成冷酷封闭，暂停是为了看清暗流。' },
  { number: 12, id: 'jera', symbol: 'ᛃ', nameOldNorse: 'Jera', nameZh: '耶拉（丰收与循环）', phonetic: 'j', aett: 'heimdall', aettZh: '海姆达尔埃特（宿命与淬炼）', element: 'earth', elementZh: '土', reversible: false, keywords: ['因果成熟', '四季轮转', '辛勤回报', '顺时而作'], uprightMeaning: '一分耕耘一分收获，经年积累迎来瓜熟蒂落，万事自有其自然周期。', reversedMeaning: '【对称无逆位】时机未到而强求收割，或既往疏漏显化后果。', merkstaveAdvisory: '默克位警示：尊重时间法则，莫拔苗助长，亦须坦然承担因果。' },
  { number: 13, id: 'eihwaz', symbol: 'ᛇ', nameOldNorse: 'Eihwaz', nameZh: '埃瓦兹（紫杉世界树）', phonetic: 'ei', aett: 'heimdall', aettZh: '海姆达尔埃特（宿命与淬炼）', element: 'earth', elementZh: '土', reversible: false, keywords: ['坚韧中轴', '生死转化', '持久耐力', '幕后守护'], uprightMeaning: '如千年紫杉般深根稳固，连接天地两端，在漫长考验中保持深沉定力与保护力。', reversedMeaning: '【对称无逆位】过度执迷控制或逃避必要蜕变。', merkstaveAdvisory: '默克位警示：莫惧怕旧阶段结束，唯有根基深厚方能贯通上下。' },
  { number: 14, id: 'perthro', symbol: 'ᛈ', nameOldNorse: 'Perthro', nameZh: '佩索（命运骰杯）', phonetic: 'p', aett: 'heimdall', aettZh: '海姆达尔埃特（宿命与淬炼）', element: 'water', elementZh: '水', reversible: true, keywords: ['未知机缘', '隐藏秘密', '命运博弈', '直觉洞见'], uprightMeaning: '隐秘真相浮现、意外惊喜降临、玄学直觉敏锐、未曾预料的良机。', reversedMeaning: '隐情作祟、期望偏差、受困宿命感或投机失手。', merkstaveAdvisory: '切忌孤注一掷的侥幸赌博，先看清台面下的隐性条件。' },
  { number: 15, id: 'algiz', symbol: 'ᛉ', nameOldNorse: 'Algiz', nameZh: '阿尔吉兹（麋鹿守护）', phonetic: 'z', aett: 'heimdall', aettZh: '海姆达尔埃特（宿命与淬炼）', element: 'air', elementZh: '风', reversible: true, keywords: ['神圣庇护', '警觉天线', '贵人护持', '边界安全'], uprightMeaning: '直觉预警精准、获得强大保护与支持、化险为夷的避风港。', reversedMeaning: '防线疏漏、忽略内心警报、错信他人或陷入脆弱易感状态。', merkstaveAdvisory: '立即检视个人安全感与人际边界，莫轻信无端献殷勤。' },
  { number: 16, id: 'sowilo', symbol: 'ᛊ', nameOldNorse: 'Sowilo', nameZh: '索维洛（太阳胜利）', phonetic: 's', aett: 'heimdall', aettZh: '海姆达尔埃特（宿命与淬炼）', element: 'light', elementZh: '光/火', reversible: false, keywords: ['光明成功', '生命荣耀', '健康活力', '方向明晰'], uprightMeaning: '驱散阴霾的太阳光芒，明确的方向感、荣誉胜利、身心能量充盈。', reversedMeaning: '【对称无逆位】过度曝光耗能、急功近利或自我中心灼伤他人。', merkstaveAdvisory: '默克位警示：光芒过盛亦须留阴凉休息，戒骄戒躁防过劳。' },
  { number: 17, id: 'tiwaz', symbol: 'ᛏ', nameOldNorse: 'Tiwaz', nameZh: '提瓦兹（战神正义）', phonetic: 't', aett: 'tyr', aettZh: '提尔埃特（群体与归宿）', element: 'air', elementZh: '风', reversible: true, keywords: ['决断勇气', '公平法理', '荣誉担当', '聚焦突围'], uprightMeaning: '正义得伸、理性勇毅、为值得的理想做出取舍与承诺并获胜。', reversedMeaning: '优柔寡断、动机失衡、不公遭遇或盲目好胜导致精力折损。', merkstaveAdvisory: '检视自身是否因好强或缺乏坚持而失掉原则准星。' },
  { number: 18, id: 'berkano', symbol: 'ᛒ', nameOldNorse: 'Berkano', nameZh: '贝尔卡诺（白桦新生）', phonetic: 'b', aett: 'tyr', aettZh: '提尔埃特（群体与归宿）', element: 'earth', elementZh: '土', reversible: true, keywords: ['孕育成长', '温和疗愈', '家庭滋养', '温柔新生'], uprightMeaning: '新项目萌芽、家庭和睦、身心温柔修复、充满希望的孵化期。', reversedMeaning: '成长迟缓、家庭琐事牵绊、创意难产或过度控制反扼杀生机。', merkstaveAdvisory: '给事物呼吸生长的时间，莫因焦虑而频繁拔苗查看。' },
  { number: 19, id: 'ehwaz', symbol: 'ᛖ', nameOldNorse: 'Ehwaz', nameZh: '埃瓦兹（骏马协行）', phonetic: 'e', aett: 'tyr', aettZh: '提尔埃特（群体与归宿）', element: 'earth', elementZh: '土', reversible: true, keywords: ['默契协力', '稳步推进', '迁徙变动', '互信同行'], uprightMeaning: '人马合一的默契合作、工作与伴侣步调一致、顺畅迁移与进展。', reversedMeaning: '搭档心生龃龉、方向各异、躁动想逃离或进展卡顿。', merkstaveAdvisory: '先对齐彼此目标与信任，再谈加速奔跑。' },
  { number: 20, id: 'mannaz', symbol: 'ᛗ', nameOldNorse: 'Mannaz', nameZh: '曼纳兹（人类与社群）', phonetic: 'm', aett: 'tyr', aettZh: '提尔埃特（群体与归宿）', element: 'air', elementZh: '风', reversible: true, keywords: ['自我认知', '团队协作', '人脉助力', '人文理性'], uprightMeaning: '客观审视自我、融入团队获得助力、理性规划与共同利益协调。', reversedMeaning: '自我疏离、固步自封、人际隔阂或被群体压力裹挟。', merkstaveAdvisory: '勿陷入孤芳自赏或回避合作，亦勿在人群中迷失独立判断。' },
  { number: 21, id: 'laguz', symbol: 'ᛚ', nameOldNorse: 'Laguz', nameZh: '拉古兹（水流直觉）', phonetic: 'l', aett: 'tyr', aettZh: '提尔埃特（群体与归宿）', element: 'water', elementZh: '水', reversible: true, keywords: ['潜意识流', '灵性敏感', '顺势而行', '情绪潮汐'], uprightMeaning: '直觉与梦境极具指引力、柔能克刚、顺应时势自然流畅前行。', reversedMeaning: '情绪泛滥、逃避现实、直觉被恐惧淹没或陷入迷茫漩涡。', merkstaveAdvisory: '厘清情绪投射与真实直觉，避免在混乱水波中轻易下锚。' },
  { number: 22, id: 'ingwaz', symbol: 'ᛜ', nameOldNorse: 'Ingwaz', nameZh: '英格瓦兹（种子孕育）', phonetic: 'ng', aett: 'tyr', aettZh: '提尔埃特（群体与归宿）', element: 'earth', elementZh: '土', reversible: false, keywords: ['潜能完满', '静默孵化', '段落收官', '蓄力新生'], uprightMeaning: '内在潜能已集结完毕，旧周期圆满收束，正于静默安全中孕育全新诞生。', reversedMeaning: '【对称无逆位】未完成事项牵绊或过早泄劲，需要完整收尾。', merkstaveAdvisory: '默克位警示：耐住破壳前的最后安静，妥善结清旧账再启新篇。' },
  { number: 23, id: 'othala', symbol: 'ᛟ', nameOldNorse: 'Othala', nameZh: '奥萨拉（祖产传承）', phonetic: 'o', aett: 'tyr', aettZh: '提尔埃特（群体与归宿）', element: 'earth', elementZh: '土', reversible: true, keywords: ['家业根基', '血脉遗产', '核心领地', '经验继承'], uprightMeaning: '家族支持、房产资产稳固、继承前人智慧与资源并稳步守成。', reversedMeaning: '家宅羁绊、陈规束缚、传承分歧或盲目抛弃立身根基。', merkstaveAdvisory: '审视哪些传统值得保留、哪些旧包袱亟须更新放手。' },
  { number: 24, id: 'dagaz', symbol: 'ᛞ', nameOldNorse: 'Dagaz', nameZh: '达加兹（黎明破晓）', phonetic: 'd', aett: 'tyr', aettZh: '提尔埃特（群体与归宿）', element: 'light', elementZh: '光/火', reversible: false, keywords: ['黑夜尽头', '意识跃迁', '转折曙光', '合一平衡'], uprightMeaning: '漫长黑暗迎来破晓时刻，对立两极融合转化，生命进入豁然开朗的新境界。', reversedMeaning: '【对称无逆位】对剧烈转变心存犹疑，未能及时把握破晓窗口。', merkstaveAdvisory: '默克位警示：莫恋栈昨夜旧梦，清醒迎接迎面而来的光亮转折。' },
] as const;

export const RUNE_MAP = new Map<string, RuneDefinition>(ELDER_FUTHARK_RUNES.map((r) => [r.id, r]));

export const RUNE_SPREADS: Record<
  RuneSpreadType,
  { nameZh: string; count: number; slots: (mode?: ThreeSpreadMode) => Array<{ name: string; role: string }> }
> = {
  single: {
    nameZh: '单符直断阵',
    count: 1,
    slots: () => [{ name: '核心启示', role: '直指当下核心问题与最关键行动指引' }],
  },
  three: {
    nameZh: '三符流转阵',
    count: 3,
    slots: (mode = 'time') =>
      mode === 'situation'
        ? [
            { name: '现状', role: '当前所处局势与核心态势' },
            { name: '阻碍/课题', role: '主要阻力、考验或需面对的内外张力' },
            { name: '建议', role: '破局方向与最佳应对策略' },
          ]
        : [
            { name: '过去', role: '事件根源与既有铺垫' },
            { name: '现在', role: '当下处境与主导能量' },
            { name: '未来', role: '按当前轨迹发展的走向与结果' },
          ],
  },
  five: {
    nameZh: '五符十字阵',
    count: 5,
    slots: () => [
      { name: '现状核心', role: '事件中心主题与问卜者当前立足点' },
      { name: '当前挑战', role: '交叉阻滞或亟需克服的考验' },
      { name: '深层根源', role: '潜意识动因、既往伏笔与根基' },
      { name: '近期助力', role: '可调用的资源、新变量或贵人契机' },
      { name: '最终趋势', role: '综合演化后的阶段性归宿' },
    ],
  },
  nine: {
    nameZh: '九符奥丁之网',
    count: 9,
    slots: () => [
      { name: '1·过去根基', role: '远因与宿命背景' },
      { name: '2·当下课题', role: '眼前显化的主要事态' },
      { name: '3·未知变数', role: '尚未明朗的潜在变量' },
      { name: '4·内在动力', role: '真实心念与潜意识驱动' },
      { name: '5·核心枢纽', role: '贯穿全局的阵眼所在' },
      { name: '6·外在环境', role: '外部人际、现实客观约束' },
      { name: '7·阻碍警示', role: '潜伏风险或不可忽视的提醒' },
      { name: '8·潜在助力', role: '可供借力突破的支点' },
      { name: '9·最终归宿', role: '整张奥丁之网汇聚的终局启示' },
    ],
  },
};

function buildDrawnRune(
  rune: RuneDefinition,
  reversedInput: boolean,
  positionIndex: number,
  positionName: string,
  positionRole: string,
): DrawnRune {
  if (!rune.reversible) {
    return {
      positionIndex,
      positionName,
      positionRole,
      rune,
      reversed: false,
      orientationLabel: '正向（对称无逆位）',
      orientationNote: `对称不可逆符文（无物理逆位；默克位警示仅供参详：${rune.merkstaveAdvisory}）`,
      activeMeaning: rune.uprightMeaning,
    };
  }
  const reversed = Boolean(reversedInput);
  return {
    positionIndex,
    positionName,
    positionRole,
    rune,
    reversed,
    orientationLabel: reversed ? '逆位' : '正位',
    orientationNote: null,
    activeMeaning: reversed ? rune.reversedMeaning : rune.uprightMeaning,
  };
}

type Input = z.infer<typeof runesInput>;

export function calculateRunesData(
  input: Input['runes'] | undefined,
  now = new Date().toISOString(),
  randomSource?: () => number,
): RunesData {
  const spread: RuneSpreadType = input?.spread ?? 'three';
  const cfg = RUNE_SPREADS[spread];
  const allowReversed = input?.allowReversed ?? true;
  const threeMode: ThreeSpreadMode | undefined = spread === 'three' ? (input?.threeMode ?? 'time') : undefined;
  const slots = cfg.slots(threeMode);
  const manual = input?.manualRunes;

  const drawn: DrawnRune[] = [];
  let drawMethod: string;

  if (manual) {
    if (manual.length !== cfg.count) {
      throw new Error(`${cfg.nameZh}需要按牌位录入 ${cfg.count} 枚卢恩符文。`);
    }
    const seen = new Set<string>();
    drawMethod = '用户按牌位手工录入';
    for (const [idx, item] of manual.entries()) {
      const def = RUNE_MAP.get(item.id.toLowerCase());
      if (!def) throw new Error(`第 ${idx + 1} 枚卢恩符文无效：${item.id}`);
      if (seen.has(def.id)) throw new Error(`同一牌阵不能重复录入符文：${def.nameOldNorse}`);
      seen.add(def.id);
      if (!def.reversible && item.reversed === true) {
        throw new Error(`对称不可逆符文 ${def.nameOldNorse}(${def.symbol}) 物理上无逆位，禁止设为 reversed: true`);
      }
      if (item.reversed && !allowReversed) throw new Error(`第 ${idx + 1} 枚卢恩符文录入为逆位，但本次设置禁止逆位。`);
      const slot = slots[idx]!;
      drawn.push(buildDrawnRune(def, Boolean(item.reversed), idx + 1, slot.name, slot.role));
    }
  } else {
    drawMethod = allowReversed
      ? 'Fisher-Yates 洗袋抽取并按 50% 概率定正逆位（9枚对称符强制正向）'
      : 'Fisher-Yates 洗袋抽取（仅正位）';
    const random = randomContext(randomSource);
    const bag = ELDER_FUTHARK_RUNES.map((rune) => ({
      rune,
      reversed: allowReversed && rune.reversible ? random.sample() < 0.5 : false,
    }));
    for (let i = bag.length - 1; i > 0; i--) {
      const target = random.integer(i + 1);
      [bag[i], bag[target]] = [bag[target], bag[i]];
    }
    for (let i = 0; i < cfg.count; i++) {
      const { rune, reversed } = bag[i]!;
      const slot = slots[i]!;
      drawn.push(buildDrawnRune(rune, reversed, i + 1, slot.name, slot.role));
    }
  }

  return {
    spread,
    spreadNameZh: cfg.nameZh,
    ...(threeMode ? { threeMode } : {}),
    allowReversed,
    timestamp: new Date(now).getTime(),
    drawMethod,
    drawn,
    limitations: [
      '古弗萨克 24 符中 9 枚几何中心对称符文（Gebo/Hagalaz/Nauthiz/Isa/Jera/Eihwaz/Sowilo/Ingwaz/Dagaz）无物理逆位，仅在警示层参考默克位。',
      '追问一律沿用本次已抽符阵快照，禁止重抽。',
    ],
  };
}

function verifyAndNormalizeSavedRunes(value: unknown): RunesData {
  const data = (value && typeof value === 'object' ? value : undefined) as RunesData | undefined;
  if (!data || !Object.hasOwn(RUNE_SPREADS, data.spread) || !Array.isArray(data.drawn)) {
    throw new Error('卢恩符文牌阵资料不完整。');
  }
  const cfg = RUNE_SPREADS[data.spread];
  if (data.spreadNameZh !== cfg.nameZh || data.drawn.length !== cfg.count) {
    throw new Error('防篡改校验失败：卢恩牌阵名称或符文数量不一致。');
  }
  const slots = cfg.slots(data.threeMode);
  const seen = new Set<string>();
  const normalized: DrawnRune[] = data.drawn.map((item, idx) => {
    const def = RUNE_MAP.get(item?.rune?.id);
    if (!def) {
      throw new Error(`防篡改校验失败：非法卢恩符文 ID "${item?.rune?.id}"`);
    }
    if (seen.has(def.id)) {
      throw new Error(`防篡改校验失败：出现重复卢恩符文 "${def.id}"`);
    }
    seen.add(def.id);
    if (typeof item.reversed !== 'boolean') {
      throw new Error(`防篡改校验失败：第 ${idx + 1} 枚符文正逆位状态缺失`);
    }
    if (!def.reversible && item.reversed === true) {
      throw new Error(`防篡改校验失败：对称不可逆符文 ${def.nameOldNorse} (${def.symbol}) 禁止伪造 reversed: true`);
    }
    const expectedSlot = slots[idx]!;
    if (item.positionName !== expectedSlot.name || item.positionRole !== expectedSlot.role) {
      throw new Error(`防篡改校验失败：第 ${idx + 1} 枚符文牌位信息不一致`);
    }
    return buildDrawnRune(def, item.reversed, idx + 1, expectedSlot.name, expectedSlot.role);
  });
  return { ...data, drawn: normalized };
}

function renderRunesPrompt(data: RunesData, question: string, options: Input['prompt'], now: string) {
  const aettCounts: Record<RuneAett, number> = { freyr: 0, heimdall: 0, tyr: 0 };
  const elementCounts: Record<string, number> = {};
  for (const d of data.drawn) {
    aettCounts[d.rune.aett] += 1;
    elementCounts[d.rune.elementZh] = (elementCounts[d.rune.elementZh] ?? 0) + 1;
  }

  const slotLines = data.drawn
    .map((d) =>
      [
        `- [${d.positionIndex}] ${d.positionName}（${d.positionRole}）`,
        `  符文：${d.rune.symbol} ${d.rune.nameOldNorse} · ${d.rune.nameZh} ｜ ${d.orientationLabel}`,
        `  属性：${d.rune.aettZh} ｜ 元素：${d.rune.elementZh} ｜ 关键词：${d.rune.keywords.join('、')}`,
        `  释义：${d.activeMeaning}${d.orientationNote ? `\n  附注：${d.orientationNote}` : ''}`,
      ].join('\n'),
    )
    .join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, RUNES_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '传统依据',
  });
  const digestLines = buildMethodSituationDigest('runes', data, question);

  const text = [
    `【古弗萨克卢恩符文（Elder Futhark 24符）】\n牌阵：${data.spreadNameZh}（共 ${data.drawn.length} 枚${data.allowReversed ? '，启用正逆位' : '，仅正位'}）；方式：${data.drawMethod}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【提示词参考时间】\n${now}`,
    `【符阵结构与抽符明细】\n- 埃特分布：弗雷 ${aettCounts.freyr} / 海姆达尔 ${aettCounts.heimdall} / 提尔 ${aettCounts.tyr}\n- 元素分布：${Object.entries(elementCounts).map(([k, v]) => `${k}×${v}`).join('，')}\n${slotLines}`,
    schoolSection,
    `【任务】\n严格围绕已抽取的卢恩符号、埃特/元素倾向、正逆位（与对称不可逆符文之默克位警示）解析当前问题；严禁虚构未抽出的符文。`,
    `【限制】\n${data.limitations.join('\n')}`,
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { text };
}

export async function runes(input: Input, now = new Date().toISOString(), randomSource?: () => number) {
  const data = calculateRunesData(input.runes, now, randomSource);
  return {
    data,
    summary: {
      title: `卢恩 · ${data.spreadNameZh}`,
      tags: [`牌阵：${data.spreadNameZh}`, `数量：${data.drawn.length}枚`],
      lines: data.drawn.map((d) => `${d.positionName}：${d.rune.symbol} ${d.rune.nameOldNorse}（${d.orientationLabel}）`),
    },
    prompt: renderRunesPrompt(data, input.question, input.prompt, now),
  };
}

export async function promptForSavedRunes(
  value: unknown,
  question: string,
  options: Input['prompt'],
  now = new Date().toISOString(),
) {
  const data = verifyAndNormalizeSavedRunes(value);
  return renderRunesPrompt(data, question, options, now);
}
