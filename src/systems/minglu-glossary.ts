export interface MingluGlossaryEntry {
  term: string;
  category: '干支' | '十神' | '神煞' | '星曜' | '格局' | '宫位' | '占星' | '风水' | '八字' | '七政四余' | '奇门' | '印度占星' | '宿曜' | '人类图' | '玛雅历';
  pinyin: string;
  shortDesc: string;
  fullDesc: string;
  classicSource?: string;
  relatedTerms: readonly string[];
}

export const ORIGINAL_MINGLU_GLOSSARY_ENTRIES: readonly MingluGlossaryEntry[] = [
  { term: '甲木', category: '干支', pinyin: 'jiǎ mù', shortDesc: '阳木，位居十干之首，常取参天大木之象。', fullDesc: '甲为阳木。《滴天髓》以参天之木为喻，指出旺木得火而敷荣；春秋取用分别随原局气势而变。', classicSource: '《滴天髓·天干论·甲木》：“甲木参天，脱胎要火。”', relatedTerms: ['乙木', '阳木', '天干五合', '仁'] },
  { term: '乙木', category: '干支', pinyin: 'yǐ mù', shortDesc: '阴木，象征花草藤萝、枝叶柔木。', fullDesc: '乙为阴木，古籍以柔木、藤萝为喻。《滴天髓》分别讨论得丙丁、系甲木及虚湿之地等组合。', classicSource: '《滴天髓·天干论·乙木》：“乙木虽柔，刲羊解牛。”', relatedTerms: ['甲木', '藤萝系甲', '阴木'] },
  { term: '丙火', category: '干支', pinyin: 'bǐng huǒ', shortDesc: '阳火，传统常以烈火、日光取象。', fullDesc: '丙为阳火。《滴天髓》以猛烈之火论其与庚辛金、旺水及木火之势的不同关系；具体强弱和取用仍看组合。', classicSource: '《滴天髓·天干论·丙火》：“丙火猛烈，欺霜侮雪。”', relatedTerms: ['丁火', '壬水', '水火既济', '礼'] },
  { term: '丁火', category: '干支', pinyin: 'dīng huǒ', shortDesc: '阴火，古籍取柔中有明之象。', fullDesc: '丁为阴火。《滴天髓》取柔中有明之象，并以秋冬得甲木为条件讨论其生扶。', classicSource: '《滴天髓·天干论·丁火》：“丁火柔中，内性昭融。”', relatedTerms: ['丙火', '阴火', '文明'] },
  { term: '戊土', category: '干支', pinyin: 'wù tǔ', shortDesc: '阳土，传统常取山冈厚土之象。', fullDesc: '戊为阳土。《滴天髓》以固重、喜润恶燥论其气象，并指出坐寅或申时冲动根气的条件。', classicSource: '《滴天髓·天干论·戊土》：“戊土固重，既中且正。”', relatedTerms: ['己土', '厚德载物', '信'] },
  { term: '己土', category: '干支', pinyin: 'jǐ tǔ', shortDesc: '阴土，古籍取卑湿蓄藏之象。', fullDesc: '己为阴土，古籍以田园湿土取象。《滴天髓》论其蓄藏与生木、纳水的关系，火金多少也有不同条件。', classicSource: '《滴天髓·天干论·己土》：“己土卑湿，中正蓄藏。”', relatedTerms: ['戊土', '田园之土'] },
  { term: '庚金', category: '干支', pinyin: 'gēng jīn', shortDesc: '阳金，古籍取刚强带煞之象。', fullDesc: '庚为阳金。《滴天髓》以刚强带煞为喻，分别讨论得水、得火及土之燥湿的影响。', classicSource: '《滴天髓·天干论·庚金》：“庚金带煞，刚强为最。”', relatedTerms: ['辛金', '丁火', '义'] },
  { term: '辛金', category: '干支', pinyin: 'xīn jīn', shortDesc: '阴金，古籍取温润清柔之象。', fullDesc: '辛为阴金。《滴天髓》取温润清柔之象，论及厚土埋金、水多秀金与寒热配合。', classicSource: '《滴天髓·天干论·辛金》：“辛金软弱，温润而清。”', relatedTerms: ['庚金', '壬水淘洗'] },
  { term: '壬水', category: '干支', pinyin: 'rén shuǐ', shortDesc: '阳水，古籍取汪洋周流之象。', fullDesc: '壬为阳水。《滴天髓》以汪洋周流论之，同时分别讨论通根、透癸、从化等情形。', classicSource: '《滴天髓·天干论·壬水》：“壬水汪洋，能泄金气。”', relatedTerms: ['癸水', '戊土防洪', '智'] },
  { term: '癸水', category: '干支', pinyin: 'guǐ shuǐ', shortDesc: '阴水，古籍取至弱而能化之象。', fullDesc: '癸为阴水。《滴天髓》以至弱、通达作比喻，后文论及合戊见火等化气条件。', classicSource: '《滴天髓·天干论·癸水》：“癸水至弱，达于天津。”', relatedTerms: ['壬水', '雨露之水'] },
  { term: '正官', category: '十神', pinyin: 'zhèng guān', shortDesc: '克我而阴阳相配者，常用来表示约束、规范与职分。', fullDesc: '正官是克制日主且阴阳相配的十神。正官格重视财印相辅，以及伤官克官、官杀混杂等条件。', classicSource: '《子平真诠·论正官》：“官以克身，虽与七煞有别，终受彼制。”', relatedTerms: ['七杀', '官印相生', '伤官见官'] },
  { term: '七杀', category: '十神', pinyin: 'qī shā', shortDesc: '克我而阴阳同性者，亦称偏官，取象于制约与压力。', fullDesc: '七杀又称偏官。其格局作用随日主强弱、制杀及化杀等配合而变。', classicSource: '《渊海子平·论七杀》：“夫七杀者，亦名偏官。”', relatedTerms: ['食神制杀', '杀印相生', '羊刃驾杀'] },
  { term: '正印', category: '十神', pinyin: 'zhèng yìn', shortDesc: '生我而阴阳相配者，常取庇护、学识与资助之象。', fullDesc: '正印是生扶日主且阴阳相配的十神。印格须看印的根气、官星生印及财星坏印等配合。', classicSource: '《三命通会·卷六·论印绶》：“印绶者，乃五行生我之名。”', relatedTerms: ['偏印', '财星破印', '官印相生'] },
  { term: '偏印', category: '十神', pinyin: 'piān yìn', shortDesc: '生我而阴阳同性者，亦称枭神，取象于偏向性的生扶。', fullDesc: '偏印与正印同属生我之神，阴阳关系不同。原典所论“倒食”着重偏印克制食神、影响食神生财的配合。', classicSource: '《渊海子平·论倒食》：“用食神亦忌见之。”', relatedTerms: ['枭神夺食', '直觉与偏门智慧'] },
  { term: '正财', category: '十神', pinyin: 'zhèng cái', shortDesc: '我克而阴阳相配者，属财星，取象于可支配的资源。', fullDesc: '正财是日主所克且阴阳相配的十神。财格论中须看日主能否任财、食伤生财、比劫争财及财生官等条件。', classicSource: '《子平真诠·论财》：“财为我克，使用之物也，以能生官，所以为美。”', relatedTerms: ['偏财', '比劫夺财', '食伤生财'] },
  { term: '偏财', category: '十神', pinyin: 'piān cái', shortDesc: '我克而阴阳同性者，属财星，传统称为众人之财。', fullDesc: '偏财是日主所克且阴阳同性的十神。传统将其与共享、流动的财源相联系，格局作用随财星旺衰、比劫及食伤等配置而变。', classicSource: '《渊海子平·论偏财》：“偏财者，乃众人之财也。”', relatedTerms: ['正财', '偏财格', '商机运作'] },
  { term: '食神', category: '十神', pinyin: 'shí shén', shortDesc: '我生而阴阳同性者，属食伤，取象于日主的输出与生发。', fullDesc: '食神是日主所生且阴阳同性的十神。格局中可考察食神生财、食神制杀及偏印克食等组合。', classicSource: '《三命通会·卷六·论食神》：“食神一名寿星，一名爵星。”', relatedTerms: ['食神生财', '食神制杀', '寿星'] },
  { term: '伤官', category: '十神', pinyin: 'shāng guān', shortDesc: '我生而阴阳相配者，属食伤，取象于日主的输出与表达。', fullDesc: '伤官是日主所生且阴阳相配的十神。伤官格须分辨见官、用财、配印等不同条件。', classicSource: '《渊海子平·论伤官》：“伤官者，我生彼之谓也；以阳见阴，阴见阳。”', relatedTerms: ['伤官见官', '伤官配印', '伤官生财'] },
  { term: '比肩', category: '十神', pinyin: 'bǐ jiān', shortDesc: '与日主五行相同、阴阳同性者，属比劫。', fullDesc: '比肩与日主五行和阴阳属性均相同。传统格局论将其视作同类帮身或争财的一种因素，具体作用取决于日主强弱及财官配置。', relatedTerms: ['劫财', '比劫帮身', '同侪竞争'] },
  { term: '劫财', category: '十神', pinyin: 'jié cái', shortDesc: '与日主五行相同、阴阳相配者，属比劫。', fullDesc: '劫财与日主五行相同而阴阳相配。传统论法既讨论同类帮身，也讨论争财，其作用随日主强弱和财星配置而变。', classicSource: '《渊海子平·论劫财》：“如乙见甲为劫财。”', relatedTerms: ['比肩', '羊刃', '比劫夺财'] },
  { term: '天乙贵人', category: '神煞', pinyin: 'tiān yǐ guì rén', shortDesc: '八字神煞之一，传统取贵人扶助之象。', fullDesc: '天乙贵人按天干查相应地支，是传统八字神煞的贵人取象；具体解读结合四柱格局。', relatedTerms: ['太极贵人', '天德贵人', '吉神'] },
  { term: '文昌贵人', category: '神煞', pinyin: 'wén chāng guì rén', shortDesc: '八字神煞之一，传统取文思与学业之象。', fullDesc: '文昌贵人按天干与地支关系查取，常用于文思、学业方面的传统取象；此条属于八字神煞体系。', relatedTerms: ['学堂词馆', '食神', '科名'] },
  { term: '驿马', category: '神煞', pinyin: 'yì mǎ', shortDesc: '八字神煞之一，传统取行旅、迁动之象。', fullDesc: '驿马按三合局与所冲地支查取，传统用作行旅、迁动的象征；解读结合所临十神、旺衰与四柱关系。', relatedTerms: ['禄马交驰', '财禄夹马', '迁移'] },
  { term: '华盖', category: '神煞', pinyin: 'huá gài', shortDesc: '八字神煞之一，传统取清静、专注之象。', fullDesc: '华盖按三合局墓库地支查取，因宝盖之象常与清静、宗教或艺术联系。', relatedTerms: ['孤辰寡宿', '艺术灵性'] },
  { term: '羊刃', category: '神煞', pinyin: 'yáng rèn', shortDesc: '八字神煞之一，传统取刚强、竞争之象。', fullDesc: '阳刃古法以五阳干取刃：甲卯、丙戊午、庚酉、壬子；另有神煞查法兼取阴干刃位。格局论结合七杀、印绶及日主强弱等配合。', classicSource: '《渊海子平·论阳刃》：“如命中有刃，不可便言凶。”', relatedTerms: ['七杀', '羊刃驾杀', '帝旺'] },
  { term: '咸池（桃花）', category: '神煞', pinyin: 'xián chí', shortDesc: '八字神煞之一，又称桃花，传统取情感与交际之象。', fullDesc: '咸池又称桃花，按三合局及沐浴之地等传统关系查取。古法将其与情感、交际联系。', relatedTerms: ['红鸾天喜', '沐浴', '艺术人缘'] },
  { term: '紫微星', category: '星曜', pinyin: 'zǐ wēi xīng', shortDesc: '紫微斗数主星，属土，古籍称中天尊星、帝座。', fullDesc: '紫微星在传统斗数中取帝座之象。古籍重视其庙旺及辅弼、昌曲等会照条件。', classicSource: '《紫微斗数全书·卷一·问紫微所主若何》：“紫微属土，乃中天之尊星为帝座。”', relatedTerms: ['天府星', '君臣庆会', '北斗星系'] },
  { term: '天府星', category: '星曜', pinyin: 'tiān fǔ xīng', shortDesc: '紫微斗数南斗主星，属土，传统取财库之象。', fullDesc: '天府星在斗数中属南斗，古籍将其与财帛、田宅、衣禄相联系，同时讨论会吉、受煞及所居宫位等条件。', classicSource: '《紫微斗数全书·卷一·问天府所主若何》：“天府属土，南斗主令第一星也。”', relatedTerms: ['紫微星', '府相朝垣', '南斗星系'] },
  { term: '生年四化', category: '格局', pinyin: 'shēng nián sì huà', shortDesc: '紫微斗数依出生年干所定的化禄、化权、化科、化忌。', fullDesc: '生年四化由年干确定四类化曜，传统以化禄、化权、化科、化忌描述星曜作用的变化。解读结合实际化曜、落宫及会照。', relatedTerms: ['化禄', '化权', '化科', '化忌'] },
  { term: '三方四正', category: '宫位', pinyin: 'sān fāng sì zhèng', shortDesc: '斗数中本宫、两处三合宫与对宫的合参范围。', fullDesc: '以某宫为本宫，连同两处三合宫和相对的对宫，合称三方四正。斗数中合参这些宫位的星曜及四化。', relatedTerms: ['对宫', '三合宫', '宫位会照'] },
  { term: '上升星座', category: '占星', pinyin: 'shàng shēng xīng zuò', shortDesc: '出生时东方地平线与黄道的交点，其黄道位置对应上升星座。', fullDesc: '上升点（Ascendant）是黄道与当地东方地平线的交点；其黄经落入的黄道十二宫区段称为上升星座。象限分宫制多以上升点为第一宫宫头；整宫制以其所在区段的起点为第一宫宫头。', relatedTerms: ['天顶MC', '太阳星座', '月亮星座'] },
  { term: '天顶', category: '占星', pinyin: 'tiān dǐng', shortDesc: '黄道与当地子午圈的上中天交点，常用于职业取象。', fullDesc: '天顶（Midheaven / Medium Coeli，MC）是黄道与当地子午圈的上中天交点，占星中常联系职业和公共角色。在普拉西德等象限分宫制中通常为第十宫宫头。', relatedTerms: ['上升点ASC', '第十宫', '职业成就'] },
  { term: '八宅游年', category: '风水', pinyin: 'bā zhái yóu nián', shortDesc: '八宅风水中按宅卦推算八方游星的传统方法。', fullDesc: '八宅游年依宅卦推算生气、延年、天医、伏位、绝命、五鬼、六煞、祸害八种游星方位。传统将其分为四吉、四凶，用于宅内方位分析。', relatedTerms: ['本命卦', '生气', '延年', '天医', '伏位'] },
];

export const MINGLU_GLOSSARY_ENTRIES: readonly MingluGlossaryEntry[] = [
  ...ORIGINAL_MINGLU_GLOSSARY_ENTRIES,
  { term: '三垣', category: '八字', pinyin: 'sān yuán', shortDesc: '胎元、命宫和身宫是四柱之外的辅助坐标，命录并列显示胎息。', fullDesc: '胎元由月柱推算，胎息由日柱干支的合配推算，命宫与身宫还要用到出生月和时。', relatedTerms: ['胎元', '命宫', '身宫', '胎息'] },
  { term: '外格', category: '格局', pinyin: 'wài gé', shortDesc: '普通月令格之外的特殊格局，如从格、专旺等。', fullDesc: '须核对整局气势、根气及逆势干支，再判断成格条件。', relatedTerms: ['格局', '从格', '专旺'] },
  { term: '三柱降级', category: '八字', pinyin: 'sān zhù jiàng jí', shortDesc: '未知时辰时以年、月、日柱为主，时柱留空。', fullDesc: '节气与换日边界可能令前三柱也有候选，起运可在条件足够时给出区间。', relatedTerms: ['时辰', '区间估算大运'] },
  { term: '命度', category: '七政四余', pinyin: 'mìng dù', shortDesc: '命宫起点所落的二十八宿及宿内度数。', fullDesc: '命度所属宿的主曜称度主，取法随安命与宿度规则变化。', relatedTerms: ['命宫', '度主'] },
  { term: '恩用仇难', category: '七政四余', pinyin: 'ēn yòng chóu nàn', shortDesc: '以命主为基准区分星曜的生扶、应用与制约角色。', fullDesc: '依昼夜和生克归类，具体作用还需核对星曜躔度与照会。', relatedTerms: ['命主', '躔度'] },
  { term: '四余', category: '七政四余', pinyin: 'sì yú', shortDesc: '七政体系中的罗睺、计都、月孛、紫气。', fullDesc: '命录按七政引擎所用规则取交点、月孛与紫气，四余为历算点。', relatedTerms: ['罗睺', '计都', '月孛', '紫气'] },
  { term: '洞微大限', category: '七政四余', pinyin: 'dòng wēi dà xiàn', shortDesc: '洞微行限按宫序和年分划分人生阶段。', fullDesc: '当前盘面可列常法定式参考，精确交限另须核定命度与出童限。', relatedTerms: ['命度', '小限'] },
  { term: '值符值使', category: '奇门', pinyin: 'zhí fú zhí shǐ', shortDesc: '奇门局中由旬首确定的主值九星与八门。', fullDesc: '值符是当值主星，值使是当值门，二者依时干或时序落宫。', relatedTerms: ['旬首', '九宫', '八门'] },
  { term: '奇门空亡', category: '奇门', pinyin: 'qí mén kōng wáng', shortDesc: '时柱所属旬中未被配到天干的两个地支及其落宫。', fullDesc: '盘上以旬空所对应的宫位作标记，结合该宫门、星、神使用。', relatedTerms: ['旬空', '年命落宫'] },
  { term: '年命落宫', category: '奇门', pinyin: 'nián mìng luò gōng', shortDesc: '出生年干在奇门终身局中的落宫。', fullDesc: '甲年须按六甲遁于六仪定位，可分天盘与地盘核对。', relatedTerms: ['六甲', '奇门空亡'] },
  { term: '恒星黄道', category: '印度占星', pinyin: 'héng xīng huáng dào', shortDesc: '以恒星参照确定黄道起点的坐标体系。', fullDesc: '以岁差值将回归黄经换算为恒星黄经，本盘印占默认 Lahiri 口径。', relatedTerms: ['岁差', '纳沙特拉'] },
  { term: '纳沙特拉', category: '印度占星', pinyin: 'nà shā tè lā', shortDesc: 'Nakshatra，即把黄道等分为二十七段的印度月宿。', fullDesc: '每宿再分四足，出生月亮所在宿是常用的本命月宿。', relatedTerms: ['恒星黄道', '达莎大运'] },
  { term: '达莎大运', category: '印度占星', pinyin: 'dá shā dà yùn', shortDesc: 'Vimshottari Dasha 是按九曜顺序推演的 120 年周期。', fullDesc: '第一段主星和剩余时长由出生月亮所在宿及其宿内位置决定。', relatedTerms: ['纳沙特拉', '大运'] },
  { term: 'D9九分盘', category: '印度占星', pinyin: 'jiǔ fēn pán', shortDesc: 'Navamsa，把每个黄道星座等分九段所得的分盘。', fullDesc: '盘中各星按本命黄经映射到新星座，常用来复核本命行星力量与关系主题。', relatedTerms: ['恒星黄道', '灵魂星'] },
  { term: '灵魂星', category: '印度占星', pinyin: 'líng hún xīng', shortDesc: 'Atmakaraka，贾米尼体系中按星座内度数选出的主星。', fullDesc: '本盘采用七颗传统行星中座内度数最高者，用于观察个人主题。', relatedTerms: ['D9九分盘', '纳沙特拉'] },
  { term: '本命二十七宿', category: '宿曜', pinyin: 'běn mìng èr shí qī xiù', shortDesc: '宿曜按出生日期或月亮位置确定的本命宿。', fullDesc: '农历查表和恒星黄道实算各有一套口径，结果可能跨宿。', relatedTerms: ['农历宿与天文真宿', '纳沙特拉'] },
  { term: '农历宿与天文真宿', category: '宿曜', pinyin: 'nóng lì xiù yǔ tiān wén zhēn xiù', shortDesc: '农历宿按月日查表，天文真宿按月亮恒星黄经实算。', fullDesc: '出生时辰未知时，天文真宿仅能按代表时刻作参考。', relatedTerms: ['本命二十七宿', '恒星黄道'] },
  { term: '能量类型与策略', category: '人类图', pinyin: 'néng liàng lèi xíng yǔ cè lüè', shortDesc: '类型由能量中心的定义和连通确定，策略随类型而定。', fullDesc: '例如骶骨中心有定义属于生产者群，是否有动力中心连至喉中心再区分细类。', relatedTerms: ['内在权威', '定义与通道'] },
  { term: '内在权威', category: '人类图', pinyin: 'nèi zài quán wēi', shortDesc: '依已定义中心及其优先顺序确定的决策类别。', fullDesc: '情绪中心有定义时取情绪权威，其余情况按中心定义继续判断。', relatedTerms: ['能量类型与策略'] },
  { term: '人生角色', category: '人类图', pinyin: 'rén shēng jué sè', shortDesc: '由个性太阳与设计太阳的爻数组成的两位数字。', fullDesc: '例如 3/5，前一位取个性盘太阳爻，后一位取设计盘太阳爻。', relatedTerms: ['闸门', '定义与通道'] },
  { term: '定义与通道', category: '人类图', pinyin: 'dìng yì yǔ tōng dào', shortDesc: '通道两端闸门同时激活时连接中心，连通区域决定定义类型。', fullDesc: '只有一端激活的悬空闸门不会单独定义中心。', relatedTerms: ['闸门', '能量类型与策略'] },
  { term: '卓尔金Kin', category: '玛雅历', pinyin: 'zhuó ěr jīn Kin', shortDesc: '命录按 Dreamspell 口径使用 260 日循环的编号。', fullDesc: '20 个太阳图腾与 13 个银河音调配对，每一组在一轮中出现一次。', relatedTerms: ['银河音调', '波符'] },
  { term: '银河音调', category: '玛雅历', pinyin: 'yín hé yīn diào', shortDesc: '卓尔金日序中从 1 至 13 循环的序号。', fullDesc: '它和太阳图腾共同构成当天印记，也给出在波符中的日次。', relatedTerms: ['卓尔金Kin', '波符'] },
  { term: '波符', category: '玛雅历', pinyin: 'bō fú', shortDesc: 'Dreamspell 中连续 13 个 Kin 组成的一段。', fullDesc: '以第 1 天的太阳图腾命名，一轮 260 日共有 20 个波符。', relatedTerms: ['卓尔金Kin', '银河音调'] },
];

const STEM_TERM_MAP: Record<string, string> = {
  甲: '甲木', 乙: '乙木', 丙: '丙火', 丁: '丁火', 戊: '戊土',
  己: '己土', 庚: '庚金', 辛: '辛金', 壬: '壬水', 癸: '癸水',
};

export function selectMingluGlossary(options: {
  dayStems: readonly string[];
  tenGods: readonly string[];
  shenshaNames: readonly string[];
  ziweiStars: readonly string[];
  hasZiwei: boolean;
  hasAstrolabe: boolean;
  hasBazhai: boolean;
  additionalTerms?: readonly string[];
}): MingluGlossaryEntry[] {
  const matchedTerms = new Set(options.additionalTerms);
  for (const stem of options.dayStems) {
    if (STEM_TERM_MAP[stem]) matchedTerms.add(STEM_TERM_MAP[stem]);
  }
  for (const tg of options.tenGods) matchedTerms.add(tg);
  for (const ss of options.shenshaNames) {
    if (ss === '咸池' || ss === '桃花') matchedTerms.add('咸池（桃花）');
    else matchedTerms.add(ss);
  }
  if (options.hasZiwei) {
    matchedTerms.add('生年四化');
    matchedTerms.add('三方四正');
    if (options.ziweiStars.includes('紫微')) matchedTerms.add('紫微星');
    if (options.ziweiStars.includes('天府')) matchedTerms.add('天府星');
  }
  if (options.hasAstrolabe) {
    matchedTerms.add('上升星座');
    matchedTerms.add('天顶');
  }
  if (options.hasBazhai) {
    matchedTerms.add('八宅游年');
  }
  return MINGLU_GLOSSARY_ENTRIES
    .filter((entry) => matchedTerms.has(entry.term))
    .map((entry) => ({
      ...entry,
      relatedTerms: [...entry.relatedTerms],
    }));
}
