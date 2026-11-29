import stemPairNames from '../qimen/stem-pair-names.json';
import { dedupeExcerpts, type ClassicExcerpt } from './types';

interface QimenStemPairSpec {
  name: string;
  type: 'good' | 'bad' | 'neutral';
  summary: string;
}

interface QimenStemVariantMeta {
  /** 《奇门法窍》/《奇门遁甲秘笈大全》等通行后世刻本异名或分歧说明 */
  variantNote?: string;
  /** 格局互斥、反证或失效边界 */
  counterCondition?: string;
  /** 分类标签 */
  category?: string;
}

interface QimenStarEntry {
  star: string;
  verse: string;
  nature: string;
  modernAdvice: string;
}

interface QimenDoorEntry {
  door: string;
  verse: string;
  modernAdvice: string;
}

interface QimenDeityEntry {
  deity: string;
  verse: string;
  modernAdvice: string;
}

const STEM_PAIR_TABLE = stemPairNames as Record<string, QimenStemPairSpec>;

const STEM_PAIR_VARIANT_META: Record<string, QimenStemVariantMeta> = {
  戊丙: {
    category: '十干克应·三奇贵格',
    variantNote: '《奇门遁甲统宗》《御定奇门宝鉴》称「青龙返首」，《奇门法窍》《秘笈大全》亦作「青龙反首」；注意方向为天盘戊加地盘丙，反向丙加戊为「飞鸟跌穴」。',
    counterCondition: '若同宫逢门迫、戊落震3击刑、戊落乾6入墓或旬空，则吉格折损乃至反凶（参见《烟波钓叟歌》「入墓休囚吉事危」）。',
  },
  丙戊: {
    category: '十干克应·三奇贵格',
    variantNote: '方向为天盘丙加地盘戊（飞鸟跌穴），切勿与天盘戊加地盘丙（青龙返首）混同。',
    counterCondition: '若同宫逢门迫、丙落乾6入墓或旬空，须先论折损与填实/冲空条件，不可径断大吉。',
  },
  戊戊: {
    variantNote: '《奇门遁甲统宗》称「青龙出地」，《奇门法窍》《秘笈大全》称「青龙伏吟」（主静守阻滞，吉凶口径分歧显著）。',
  },
  戊乙: {
    variantNote: '《统宗》称「青龙入云」，《法窍》《秘笈大全》称「青龙合会」。',
  },
  戊己: {
    variantNote: '《统宗》称「青龙合灵」（偏吉），《法窍》《秘笈大全》称「贵人入狱」（偏凶）；判读须注明所据派别并结合门星旺衰。',
  },
  戊庚: {
    variantNote: '《统宗》称「青龙符格」，《法窍》《秘笈大全》称「值符飞宫」。',
  },
  戊辛: {
    variantNote: '《统宗》称「青龙失惊」，《法窍》《秘笈大全》称「青龙折足」。',
  },
  戊壬: {
    variantNote: '《统宗》称「青龙网罗」，《法窍》《秘笈大全》称「青龙入天牢」。',
  },
  乙丙: {
    variantNote: '《统宗》称「奇仪得顺」（提示问婚防离），《法窍》《秘笈大全》称「奇仪顺遂」。',
  },
  乙丁: {
    variantNote: '《统宗》称「朱雀入江」（偏阻滞），《法窍》《秘笈大全》称「奇仪相佐/奇全相佐」（偏吉）；流派吉凶分化大，须核门星旺衰。',
  },
  乙戊: {
    variantNote: '《统宗》称「阴中返阳」，《法窍》《秘笈大全》称「阴害阳门」。',
  },
  乙己: {
    category: '十干克应·门迫入墓',
    variantNote: '《统宗》称「日奇入雾」，《法窍》《秘笈大全》称「日奇入墓」。',
    counterCondition: '须与天盘乙落坤2宫（未墓）之「三奇入墓」区分：此格系天盘乙加地盘己之干格，门吉尚有救应。',
  },
  乙辛: {
    category: '十干克应·凶格刑悖',
    variantNote: '方向为天盘乙加地盘辛（青龙逃走），反向天盘辛加地盘乙为「白虎猖狂」。',
    counterCondition: '若逢开休生吉门或值符护持，凶势可减半；无吉门则主散失、退避。',
  },
  辛乙: {
    category: '十干克应·凶格刑悖',
    variantNote: '方向为天盘辛加地盘乙（白虎猖狂），反向天盘乙加地盘辛为「青龙逃走」。',
    counterCondition: '天盘辛金克地盘乙木，逢伤死惊白虎则凶势尤重，得吉门旺相仅主缓和。',
  },
  丙乙: {
    variantNote: '《统宗》称「月奇浮云」，《法窍》《秘笈大全》称「日月并行」。',
  },
  丙庚: {
    category: '十干克应·凶格刑悖',
    variantNote: '方向为天盘丙加地盘庚（荧入太白），反向天盘庚加地盘丙为「太白入荧」（贼必来/利主不利客）。',
  },
  庚丙: {
    category: '十干克应·凶格刑悖',
    variantNote: '方向为天盘庚加地盘丙（太白入荧），反向天盘丙加地盘庚为「荧入太白」（贼必去/门户破败）。',
  },
  丙辛: {
    variantNote: '《统宗》称「月精合佑」，《法窍》《秘笈大全》称「日月相会」。',
  },
  丁乙: {
    variantNote: '《统宗》称「为人遁」，《法窍》《秘笈大全》称「人遁/玉女伏底」。',
  },
  丁丙: {
    variantNote: '《统宗》称「加中复奇」，《法窍》《秘笈大全》称「星随月转」。',
  },
  丁壬: {
    variantNote: '《统宗》称「丁壬化木」，《法窍》《秘笈大全》称「星奇得使/五神互合」。',
  },
  丁癸: {
    category: '十干克应·凶格刑悖',
    variantNote: '方向为天盘丁加地盘癸（朱雀投江），反向天盘癸加地盘丁为「螣蛇夭矫」。',
  },
  癸丁: {
    category: '十干克应·凶格刑悖',
    variantNote: '方向为天盘癸加地盘丁（螣蛇夭矫），反向天盘丁加地盘癸为「朱雀投江」。',
  },
  庚戊: {
    variantNote: '《统宗》称「刑青龙格」，《法窍》《秘笈大全》称「天乙伏宫」。',
  },
  庚辛: {
    variantNote: '《统宗》称「干格白虎」，《法窍》《秘笈大全》称「白虎干格」。',
  },
  辛丁: {
    variantNote: '《统宗》称「狱神入奇」，《法窍》《秘笈大全》称「狱神得奇」。',
  },
  辛癸: {
    variantNote: '《统宗》称「直格华盖」（偏吉），《法窍》《秘笈大全》称「天牢华盖」（偏凶），须注明口径分歧。',
  },
  壬戊: {
    variantNote: '《统宗》称「蛇化为龙」，《法窍》《秘笈大全》称「小蛇化龙」。',
  },
  癸戊: {
    variantNote: '《统宗》称「罗网青龙」，《法窍》《秘笈大全》称「天乙会合」。',
  },
  癸辛: {
    variantNote: '《统宗》称「狱入天牢」，《法窍》《秘笈大全》称「网盖天牢」。',
  },
};

export const DUNJIA_YANYI_VOL1_URL =
  'https://zh.wikisource.org/zh-hans/%E9%81%81%E7%94%B2%E6%BC%94%E7%BE%A9_%28%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC%29/%E5%8D%B71';
const DUNJIA_YANYI_VOL1_EDITION =
  `明·程道生辑《遁甲演义（四库全书本）·卷一》（维基文库公开转录本 ${DUNJIA_YANYI_VOL1_URL}，简体转写未逐字校勘刻本）`;
const QIMEN_EDITORIAL_EDITION =
  '奇门遁甲传统象意编者释义（非古籍原文，原典逐字出处未校定）';

const QIMEN_STAR_CLASSICS: Record<string, QimenStarEntry> = {
  天蓬星: {
    star: '天蓬星',
    verse: '天蓬属坎水，传统象意偏重谋略筹划、隐匿变通与波动风险提醒，须合看门神旺衰与格局条件。',
    nature: '传统归为坎水之星，多以胆略、变通及暗中损耗两面象意论之。',
    modernAdvice:
      '传统取象偏向方案筹划、防守复盘与调研准备；涉及财务或重大决策须以现实风险评估为准，不作单星吉凶断言。',
  },
  天任星: {
    star: '天任星',
    verse: '天任属艮土，传统归为小吉之星，象意偏重踏实积累、守成稳健与循序推进。',
    nature: '传统归为艮土之星，多以务实、宽厚与承托力论之。',
    modernAdvice:
      '传统取象偏向稳步推进、基础建设、求职合作与长期整理；仍须核对同宫门迫、入墓、空亡等限制条件。',
  },
  天冲星: {
    star: '天冲星',
    verse: '天冲属震木，传统归为小吉之星，象意偏重行动力、果决响应与突破节奏。',
    nature: '传统归为震木之星，多以迅捷、执行力与急性摩擦两面象意论之。',
    modernAdvice:
      '传统取象偏向需要快速响应的推进事项；若节奏过急易生疏漏，须结合现实条件与反证因素审慎权衡。',
  },
  天辅星: {
    star: '天辅星',
    verse: '天辅属巽木，传统归为上吉文星，象意偏重学习教研、文书沟通与协助配合。',
    nature: '传统归为巽木之星，多以文化、教育、沟通协调论之。',
    modernAdvice:
      '传统取象偏向学习备考、文书梳理、沟通协商与团队协同；若逢空亡、门迫或煞格则须折减论断。',
  },
  天禽星: {
    star: '天禽星',
    verse: '天禽居中土，传统归为上吉之星，象意偏重居中协调、持重与全局平衡。',
    nature: '传统居中宫土位，多以中正、稳妥与统筹调和论之，实盘常依寄宫法则随宫合参。',
    modernAdvice:
      '传统取象偏向居中协调与综合规划，但并非无条件顺遂，须结合所寄宫位的八门、八神与干格实算结果判断。',
  },
  天心星: {
    star: '天心星',
    verse: '天心属乾金，传统归为上吉之星，象意偏重统筹规划、条理管理与制度方法。',
    nature: '传统归为乾金之星，古籍亦兼取方药、计谋与管理象意，但现代健康问题须严格遵循专业医疗意见。',
    modernAdvice:
      '传统取象偏向方案设计、组织管理与规范化推进；不得将星曜象意当作医疗或财务承诺。',
  },
  天柱星: {
    star: '天柱星',
    verse: '天柱属兑金，传统归为小凶之星，象意偏重言辞辩论、挑剔检视与口舌折损提醒。',
    nature: '传统归为兑金之星，多以口才辨析、审视纠偏及争议损耗两面论之。',
    modernAdvice:
      '传统取象偏向审阅纠错、合规核查与辩析讨论；提示留意沟通分歧与条款细节，不作必然受损之断。',
  },
  天芮星: {
    star: '天芮星',
    verse: '天芮属坤土，传统归为偏重问题排查与习学之星，象意提示留意漏洞、迟滞与状态调养。',
    nature: '传统归为坤土之星，多以待修补的缺陷、学习钻研与沉滞象意论之。',
    modernAdvice:
      '传统取象偏向发现流程隐患、静心学习与复盘整改；如涉身体不适请以专业医学检查为准，不以盘面替代诊疗。',
  },
  天英星: {
    star: '天英星',
    verse: '天英属离火，传统归为小凶之星，象意偏重外显表达、声名展示与躁急虚浮提醒。',
    nature: '传统归为离火之星，多以文书展示、光鲜外象及急躁易耗两面论之。',
    modernAdvice:
      '传统取象偏向信息发布与形象呈现；同时提示核实细节真伪、防范急躁冲动，不对借贷或财务作指令性判断。',
  },
};

const QIMEN_DOOR_CLASSICS: Record<string, QimenDoorEntry> = {
  开门: {
    door: '开门',
    verse: '开门属乾金，传统归为三吉门之一，象意偏重公开推进、启动沟通与制度性事务。',
    modernAdvice:
      '传统取象偏向公开发起、求职沟通与协作推进；若逢门迫、入墓、空亡或凶格，须明确提示阻力与限制。',
  },
  休门: {
    door: '休门',
    verse: '休门属坎水，传统归为三吉门之一，象意偏重休整缓冲、和缓沟通与人际协调。',
    modernAdvice:
      '传统取象偏向休整复盘、缓和矛盾与温和协商，节奏偏稳健而不宜急进冒动。',
  },
  生门: {
    door: '生门',
    verse: '生门属艮土，传统归为三吉门之一，象意偏重生长积累、经营运营与日常建设。',
    modernAdvice:
      '传统取象偏向日常经营、长期筹划与稳步积累；不构成金融或地产投资指令，亦不替代专业医疗判断。',
  },
  伤门: {
    door: '伤门',
    verse: '伤门属震木，传统象意偏重竞争博弈、碰撞损耗与主动清理，提示防范摩擦与意外。',
    modernAdvice:
      '传统取象偏向明确边界、追索核查与竞争性事务；提示留意沟通冲突与安全防护，不作医疗或手术决策依据。',
  },
  杜门: {
    door: '杜门',
    verse: '杜门属巽木，传统象意偏重闭藏保密、防守收敛与信息受阻。',
    modernAdvice:
      '传统取象偏向内部研发、保密整理与防守观察；若事项重公开拓展，则须留意信息流通与沟通瓶颈。',
  },
  景门: {
    door: '景门',
    verse: '景门属离火，传统象意偏重文书契约、信息传播、考试展示与外象声势。',
    modernAdvice:
      '传统取象偏向方案呈现、文书起草与传播沟通；同时提示防范信息夸大、条款疏漏与情绪焦躁。',
  },
  死门: {
    door: '死门',
    verse: '死门属坤土，传统象意偏重停滞收束、结束旧阶段与清理遗留，不作宿命吉凶恐吓。',
    modernAdvice:
      '传统取象偏向阶段收尾、复盘止损与清理历史遗留问题；涉及商业开业或健康就医须依现实专业评估决定。',
  },
  惊门: {
    door: '惊门',
    verse: '惊门属兑金，传统象意偏重口舌辨析、警觉提醒与突发消息带来的情绪波动。',
    modernAdvice:
      '传统取象偏向风险预警、法务辩析与核验疑点；提示保持冷静核查事实，不宜受情绪牵引匆忙拍板。',
  },
};

const QIMEN_DEITY_CLASSICS: Record<string, QimenDeityEntry> = {
  值符: {
    deity: '值符',
    verse: '值符为八神之首，传统象意偏重主轴纲领、规则背书与高层协调力量。',
    modernAdvice:
      '传统归为偏正面的统筹符号，但仍受落宫门迫、空亡、入墓与格局制约，不可断为无条件成功。',
  },
  螣蛇: {
    deity: '螣蛇',
    verse: '螣蛇传统象意偏重反复多变、信息缠绕与主观焦虑感。',
    modernAdvice:
      '传统取象提示留意条款变更、信息不确定与情绪起伏，宜以书面核实与稳步节奏应对。',
  },
  太阴: {
    deity: '太阴',
    verse: '太阴传统象意偏重细致周密、幕后筹划与温和缓冲。',
    modernAdvice:
      '传统取象偏向低调准备、细节推敲与私下沟通协调，不宜张扬冒进。',
  },
  六合: {
    deity: '六合',
    verse: '六合传统象意偏重协作撮合、多方沟通与关系维系。',
    modernAdvice:
      '传统取象偏向合作协商、居间协调与多方共识整理，仍须结合干格与门星核对现实条件。',
  },
  白虎: {
    deity: '白虎',
    verse: '白虎传统象意偏重刚烈压力、严峻规则与行动阻力提醒，不作宿命凶灾断言。',
    modernAdvice:
      '传统取象偏向严肃攻坚、规范执行与风险警示；日常重安全合规与情绪克制即可。',
  },
  玄武: {
    deity: '玄武',
    verse: '玄武传统象意偏重信息模糊、隐蔽变量与遗漏损耗提醒。',
    modernAdvice:
      '传统取象提示加强信息核验、凭证留存与权限管理，防范沟通失真或细节疏漏。',
  },
  九地: {
    deity: '九地',
    verse: '九地传统象意偏重沉稳守成、节奏偏缓与长周期积累。',
    modernAdvice:
      '传统取象偏向防守蓄力与稳步规划，节奏通常偏慢，不构成任何具体金融或置业投资指令。',
  },
  九天: {
    deity: '九天',
    verse: '九天传统象意偏重远景规划、主动拓展与外向交流。',
    modernAdvice:
      '传统取象偏向长远视野、外地拓展与公开表达，同时须防目标过高而脱离现实约束。',
  },
};

/** 经核实的奇门经典原典条文与规则释义（仅在当前盘面实际命中对应规则时触发） */
const VERIFIED_QIMEN_RULE_EXCERPTS: Record<string, ClassicExcerpt> = {
  九星总论: {
    book: '遁甲演义',
    chapter: '卷一·九星总论',
    title: '九星阴阳与吉凶分等',
    quote: '蓬任冲辅禽阳星，英芮柱心阴宿名。辅禽心星为上吉，冲任小吉未全亨。大凶逢芮不堪遇，小凶英柱不精明。',
    textType: 'verbatim',
    provenance: {
      status: 'verified',
      sourceUrl: DUNJIA_YANYI_VOL1_URL,
      edition: DUNJIA_YANYI_VOL1_EDITION,
    },
    edition: DUNJIA_YANYI_VOL1_EDITION,
    explanation: '原典概括九星阴阳属性与传统吉凶分等，属于古法符号分类基准；实盘仍须结合月令旺衰、八门、干格与四害综合权衡。',
    school: '《遁甲演义》/传统时家奇门口径',
    condition: '当前盘面涉及值符九星判读',
    counterCondition: '单星吉凶标签不可脱离落宫旺衰、门迫、入墓、空亡及现实约束直接下结论。',
  },
  八门总论: {
    book: '遁甲演义',
    chapter: '卷一·八门总论',
    title: '八门传统用事分属',
    quote: '八门若遇开休生，诸事逢之总称情。伤宜捕猎终须获，杜好邀遮及隐形，景上投书并破阵，惊能擒讼有声名，若问死门何所主，只宜吊死与行刑。',
    textType: 'verbatim',
    provenance: {
      status: 'verified',
      sourceUrl: DUNJIA_YANYI_VOL1_URL,
      edition: DUNJIA_YANYI_VOL1_EDITION,
    },
    edition: DUNJIA_YANYI_VOL1_EDITION,
    explanation: '原典概括古代兵家与传统择事对开、休、生、伤、杜、景、惊、死八门的象征分工；现代使用仅作传统象意参考，不作必然成败承诺。',
    school: '《遁甲演义》/传统时家奇门口径',
    condition: '当前盘面涉及值使八门判读',
    counterCondition: '吉门逢门迫、入墓、旬空或五不遇时均会折损，须并列呈现限制条件与反证。',
  },
  门迫: {
    book: '烟波钓叟歌',
    chapter: '八门迫制',
    title: '门迫（门克宫）',
    quote: '门制其宫是迫雄',
    textType: 'verbatim',
    provenance: {
      status: 'verified',
      sourceUrl: 'https://zh.wikisource.org/wiki/%E7%85%99%E6%B3%A2%E9%87%A3%E5%8F%9F%E6%AD%8C',
      edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）',
    },
    edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）',
    explanation: '八门五行反克所落地盘宫位为门迫（如开门属金落震3/巽4木宫、生门属土落坎1水宫），吉门受迫吉力折损，凶门受迫阻力偏重。',
    school: '时家转盘/飞盘通用格局',
    variantNote: '「迫雄」各刻本及排印本亦作「迫宫」。',
    condition: '盘面检出八门五行克所落宫位五行',
    counterCondition: '若该宫门星旺相或得奇仪相扶，可略缓阻力，但仍以行动受阻、内耗折损论，不可按无迫纯吉断。',
  },
  入墓: {
    book: '烟波钓叟歌',
    chapter: '入墓休囚',
    title: '天干入墓总诀',
    quote: '十干加符若加错，入墓休囚吉事危',
    textType: 'verbatim',
    provenance: {
      status: 'verified',
      sourceUrl: 'https://zh.wikisource.org/wiki/%E7%85%99%E6%B3%A2%E9%87%A3%E5%8F%9F%E6%AD%8C',
      edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）',
    },
    edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）',
    explanation: '天干落入墓库之宫主气机收敛、藏而不显，逢吉格亦易折损或拖延难成。',
    school: '《奇门遁甲统宗》三奇六仪入墓口径',
    condition: '盘面检出天盘主干或中宫寄干落入对应墓宫',
    variantNote: '「加符」维基文库《烟波钓叟歌》及四库全书本《遁甲演义》作「加伏」，「入墓」亦作「入库」。《奇门遁甲统宗》三奇入墓口径以乙入坤2(未)、丙入乾6(戌)、丁入艮8(丑)；本引擎统一采用乙癸坤2(未)、丙戊乾6(戌)、丁己庚辛艮8(丑)、壬巽4(辰)。阴干逆行长生别派作乙入乾6(戌)、辛入巽4(辰)，须标明流派口径。',
    counterCondition: '若逢值时冲墓或旺相有力，可待冲破墓库之期再显用；原局逢墓先论迟滞与减力。',
  },
  三奇入墓: {
    book: '奇门遁甲统宗',
    chapter: '三奇入墓',
    title: '三奇入墓宫位',
    quote: '乙奇入坤二宫（未墓）、丙奇入乾六宫（戌墓）、丁奇入艮八宫（丑墓），皆作三奇入墓论。',
    textType: 'paraphrase',
    provenance: {
      status: 'editorial',
      edition: '综括《奇门遁甲统宗·三奇入墓歌》宫位规则提要（非逐字原典）',
      note: '本条为三奇入墓宫位规则释义，非《奇门遁甲统宗》逐字原典。',
    },
    edition: '综括《奇门遁甲统宗·三奇入墓歌》宫位规则提要（非逐字原典）',
    explanation: '乙奇落坤2、丙奇落乾6、丁奇落艮8为三奇入墓，奇力受藏难以舒展。',
    school: '《奇门遁甲统宗》口径',
    condition: '天盘乙落坤2、丙落乾6或丁落艮8',
    variantNote: '另见阴干逆行长生派以乙入乾6(戌)为墓，推演时须与本引擎坤2(未)口径区隔说明。',
  },
  击刑: {
    book: '烟波钓叟歌',
    chapter: '六仪击刑',
    title: '六仪击刑',
    quote: '六仪击刑何太凶，甲子值符愁向东',
    textType: 'verbatim',
    provenance: {
      status: 'verified',
      sourceUrl: 'https://zh.wikisource.org/wiki/%E7%85%99%E6%B3%A2%E9%87%A3%E5%8F%9F%E6%AD%8C',
      edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）',
    },
    edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）',
    explanation: '六甲隐于六仪，落入与旬首地支相刑之宫（甲子戊震3、甲戌己坤2、甲申庚艮8、甲午辛离9、甲辰壬巽4、甲寅癸巽4）为击刑，主别扭受损、折损难安。',
    school: '通行奇门六仪击刑口径',
    condition: '天盘主干或寄干落入六仪相刑宫位',
    counterCondition: '若同宫并见吉格（如青龙返首逢戊落震3），须以「吉格受刑折损/先顺后折」反证，不可径作纯吉。',
  },
  三奇得使: {
    book: '烟波钓叟歌',
    chapter: '三奇得使',
    title: '三奇得使',
    quote: '三奇得使诚堪使，六甲遇之非小补',
    textType: 'verbatim',
    provenance: {
      status: 'verified',
      sourceUrl: 'https://zh.wikisource.org/wiki/%E7%85%99%E6%B3%A2%E9%87%A3%E5%8F%9F%E6%AD%8C',
      edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）；兼参《御定奇门宝鉴》',
    },
    edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）；兼参《御定奇门宝鉴》',
    explanation: '天盘三奇加临值使或六甲所遁之宫（或值使吉门加奇），传统主助力与推进条件较顺。',
    school: '《烟波钓叟歌》/《御定奇门宝鉴》双口径',
    condition: '盘面实际命中三奇得使',
    counterCondition: '若同宫遇门迫、入墓或旬空，得使之力受掣肘，须待出空或解迫方验。',
  },
  三遁: {
    book: '烟波钓叟歌',
    chapter: '三遁格',
    title: '天遁/地遁/人遁',
    quote: '天地人分三遁名，天遁月精华盖临',
    textType: 'verbatim',
    provenance: {
      status: 'verified',
      sourceUrl: 'https://zh.wikisource.org/wiki/%E7%85%99%E6%B3%A2%E9%87%A3%E5%8F%9F%E6%AD%8C',
      edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）',
    },
    edition: '旧题宋·赵普《烟波钓叟歌》（维基文库公开转录本 https://zh.wikisource.org/wiki/煙波釣叟歌，简体转写未逐字校勘刻本）',
    explanation: '天遁（丙+生门+地盘丁/戊）、地遁（乙+开门+地盘己）、人遁（丁+休门+太阴）为传统上吉隐蔽成事之格。',
    school: '《烟波钓叟歌》/《奇门遁甲统宗》口径',
    condition: '盘面实际命中天遁、地遁或人遁',
    variantNote: '天遁地盘《统宗》兼见地盘丁与地盘戊两说，本引擎已同步核验。',
    counterCondition: '逢门迫、入墓、旬空或五不遇时则吉格减力。',
  },
  玉女守门: {
    book: '御定奇门宝鉴',
    chapter: '吉格·玉女守门',
    title: '玉女守门',
    quote: '地盘六丁守直使之门也。',
    textType: 'verbatim',
    provenance: {
      status: 'verified',
      sourceUrl: 'https://ctext.org/wiki.pl?if=gb&res=413913',
      edition: '清康熙《御定奇门宝鉴》（四库本/中国哲学书电子化计划公开转录本 https://ctext.org/wiki.pl?if=gb&res=413913，简体转写未逐字校勘刻本）',
    },
    edition: '清康熙《御定奇门宝鉴》（四库本/中国哲学书电子化计划公开转录本 https://ctext.org/wiki.pl?if=gb&res=413913，简体转写未逐字校勘刻本）',
    explanation: '值使之门加临地盘丁奇，传统主宴会、和合与低调协商之象。',
    school: '《御定奇门宝鉴》口径',
    condition: '值使门落宫地盘为丁',
    counterCondition: '若值使门属凶门且门迫，则吉象受限。',
  },
};

function matchStar(zhiFu: string): QimenStarEntry | undefined {
  const clean = zhiFu.replace(/星$/, '');
  const key = [zhiFu, `${clean}星`].find((val) => Object.hasOwn(QIMEN_STAR_CLASSICS, val));
  return key ? QIMEN_STAR_CLASSICS[key] : undefined;
}

function matchDoor(zhiShi: string): QimenDoorEntry | undefined {
  const clean = zhiShi.replace(/门$/, '');
  const key = [zhiShi, `${clean}门`].find((val) => Object.hasOwn(QIMEN_DOOR_CLASSICS, val));
  return key ? QIMEN_DOOR_CLASSICS[key] : undefined;
}

function parseStemPair(raw: string): { heaven: string; earth: string; compact: string; display: string } | null {
  const cleaned = raw.trim();
  if (!cleaned) return null;
  if (cleaned.includes('+')) {
    const [heaven, earth] = cleaned.split('+').map((s) => s.trim());
    if (heaven?.length === 1 && earth?.length === 1) {
      return { heaven, earth, compact: `${heaven}${earth}`, display: `${heaven}+${earth}` };
    }
    return null;
  }
  if (cleaned.length === 2) {
    return { heaven: cleaned[0], earth: cleaned[1], compact: cleaned, display: `${cleaned[0]}+${cleaned[1]}` };
  }
  return null;
}

function auspiceLabel(type: QimenStemPairSpec['type'], compact: string): string {
  if (compact === '戊丙' || compact === '丙戊') return '大吉';
  if (compact === '乙辛' || compact === '辛乙' || compact === '丁癸' || compact === '癸丁' || compact === '丙庚') {
    return '大凶';
  }
  return type === 'good' ? '吉' : type === 'bad' ? '凶' : '平';
}

export interface SelectQimenClassicsInput {
  zhiFu?: string;
  zhiShi?: string;
  deities?: string[];
  stemPairs?: string[];
  /** 盘面实际命中的格局名称/标签（如 门迫、击刑、入墓、三奇得使、天遁、玉女守门等） */
  hitPatterns?: string[];
  hasMenPo?: boolean;
  hasRuMu?: boolean;
  hasJiXing?: boolean;
  schools?: string[];
}

export function selectQimenClassics({
  zhiFu,
  zhiShi,
  deities,
  stemPairs,
  hitPatterns,
  hasMenPo,
  hasRuMu,
  hasJiXing,
}: SelectQimenClassicsInput = {}): ClassicExcerpt[] {
  const results: ClassicExcerpt[] = [];
  const patternPool = (hitPatterns ?? []).join(' ');

  // 1. 优先加入盘面实际命中的已核原典规则（门迫/入墓/击刑/三遁/三奇得使/玉女守门）
  if (hasMenPo || patternPool.includes('门迫')) {
    results.push(VERIFIED_QIMEN_RULE_EXCERPTS.门迫);
  }
  if (hasJiXing || patternPool.includes('击刑')) {
    results.push(VERIFIED_QIMEN_RULE_EXCERPTS.击刑);
  }
  if (
    patternPool.includes('日奇入墓')
    || patternPool.includes('月奇入墓')
    || patternPool.includes('星奇入墓')
    || /入墓（[^）]*[乙丙丁]/.test(patternPool)
  ) {
    results.push(VERIFIED_QIMEN_RULE_EXCERPTS.三奇入墓);
  }
  if (hasRuMu || patternPool.includes('入墓')) {
    results.push(VERIFIED_QIMEN_RULE_EXCERPTS.入墓);
  }
  if (patternPool.includes('三奇得使')) {
    results.push(VERIFIED_QIMEN_RULE_EXCERPTS.三奇得使);
  }
  if (/(?:天遁|地遁|人遁)/.test(patternPool)) {
    results.push(VERIFIED_QIMEN_RULE_EXCERPTS.三遁);
  }
  if (patternPool.includes('玉女守门')) {
    results.push(VERIFIED_QIMEN_RULE_EXCERPTS.玉女守门);
  }

  // 2. 实际命中的十干克应（完整覆盖 81 组，显式标明「天盘干加地盘干」方向，标注为编者释义）
  if (stemPairs?.length) {
    for (const raw of stemPairs) {
      const parsed = parseStemPair(raw);
      if (!parsed || !Object.hasOwn(STEM_PAIR_TABLE, parsed.compact)) continue;
      const spec = STEM_PAIR_TABLE[parsed.compact];
      const meta = STEM_PAIR_VARIANT_META[parsed.compact];
      const auspice = auspiceLabel(spec.type, parsed.compact);
      results.push({
        book: '奇门遁甲统宗',
        chapter: meta?.category ?? '十干克应',
        title: `天盘${parsed.heaven}加地盘${parsed.earth}（${spec.name}）`,
        quote: spec.summary,
        textType: 'paraphrase',
        provenance: {
          status: 'editorial',
          edition: '同步本引擎《奇门遁甲统宗》/《御定奇门宝鉴》八十一格口径提要（非逐字原典）',
          note: '十干克应原典断辞在各传本用字不一，此处以编者释义呈现，不作逐字古文引用。',
        },
        edition: '同步本引擎《奇门遁甲统宗》/《御定奇门宝鉴》八十一格口径提要（非逐字原典）',
        school: '天盘干加地盘干（上干为天盘、下干为地盘）',
        condition: `天盘${parsed.heaven}+地盘${parsed.earth} · ${auspice}`,
        ...(meta?.counterCondition ? { counterCondition: meta.counterCondition } : {}),
        ...(meta?.variantNote ? { variantNote: meta.variantNote } : {}),
      });
    }
  }

  // 3. 值符九星、值使八门与重点八神：优先附已核验《遁甲演义·卷一》总论原典节录，单星/单门/单神仅作编者释义（非原文）
  if (zhiFu) {
    const star = matchStar(zhiFu.trim());
    if (star) {
      results.push(VERIFIED_QIMEN_RULE_EXCERPTS.九星总论);
      results.push({
        book: '奇门传统象意整理',
        chapter: '九星象意释义',
        title: star.star,
        quote: star.verse,
        textType: 'paraphrase',
        provenance: {
          status: 'editorial',
          edition: QIMEN_EDITORIAL_EDITION,
          note: '已移除未核实的七言韵句；本条为编者对传统九星象征含义与边界条件的释义（非古籍原文）。',
        },
        edition: QIMEN_EDITORIAL_EDITION,
        explanation: `${star.nature} ${star.modernAdvice}`,
        condition: `值符星：${star.star}`,
        counterCondition: '九星象意须结合月令旺衰、八门、八神、天干克应及四害条件综合判读，不得作确定性现实指令。',
      });
    }
  }

  if (zhiShi) {
    const door = matchDoor(zhiShi.trim());
    if (door) {
      results.push(VERIFIED_QIMEN_RULE_EXCERPTS.八门总论);
      results.push({
        book: '奇门传统象意整理',
        chapter: '八门象意释义',
        title: door.door,
        quote: door.verse,
        textType: 'paraphrase',
        provenance: {
          status: 'editorial',
          edition: QIMEN_EDITORIAL_EDITION,
          note: '已移除未核实的七言韵句；本条为编者对传统八门象征含义与边界条件的释义（非古籍原文）。',
        },
        edition: QIMEN_EDITORIAL_EDITION,
        explanation: door.modernAdvice,
        condition: `值使门：${door.door}`,
        counterCondition: '八门象意受门迫、空亡、入墓与格局制约，不代表现实必然结果，也不构成医疗、投资或安全指令。',
      });
    }
  }

  if (deities?.length) {
    for (const raw of deities) {
      const key = raw?.trim();
      if (!key || !Object.hasOwn(QIMEN_DEITY_CLASSICS, key)) continue;
      const deity = QIMEN_DEITY_CLASSICS[key];
      results.push({
        book: '奇门传统象意整理',
        chapter: '八神象意释义',
        title: deity.deity,
        quote: deity.verse,
        textType: 'paraphrase',
        provenance: {
          status: 'editorial',
          edition: QIMEN_EDITORIAL_EDITION,
          note: '已移除未核实的七言韵句；本条为编者对传统八神象征含义与边界条件的释义（非古籍原文）。',
        },
        edition: QIMEN_EDITORIAL_EDITION,
        explanation: deity.modernAdvice,
        condition: `命中八神：${deity.deity}`,
        counterCondition: '八神仅作辅助象意参考，须服从用神落宫整体生克、门星旺衰与现实条件约束。',
      });
    }
  }

  return dedupeExcerpts(results);
}
