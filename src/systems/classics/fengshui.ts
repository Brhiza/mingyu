import type { ClassicExcerpt } from './types';

export type BazhaiStarClassic = {
  star: string;
  auspice: string;
  wuxing: string;
  sourceBook: string;
  verse: string;
  nature: string;
  placementAdvice: string;
};

export type XuankongStarClassic = {
  starNumber: number;
  starName: string;
  trigram: string;
  wuxing: string;
  sourceBook: string;
  verse: string;
  timelyMeaning: string;
  untimelyMeaning: string;
};

function splitSourceBook(sourceBook: string): { book: string; chapter?: string } {
  const cleaned = sourceBook.replace(/[《》]/gu, '');
  const idx = cleaned.indexOf('·');
  if (idx === -1) return { book: cleaned };
  return { book: cleaned.slice(0, idx), chapter: cleaned.slice(idx + 1) };
}

const BAZHAI_EDITORIAL_EDITION =
  '传统八宅派游年星释义整理（非古籍原文，原典逐字出处未校定）';
const XUANKONG_EDITORIAL_EDITION =
  '传统玄空飞星九星释义整理（非古籍原文，原典逐字出处未校定）';

/**
 * 传统八宅游年八星释义整理（编者释义，非《八宅明镜》逐字原文）。
 * 已移除所有未核实的后世七言押韵诗句及宿命、医疗、恐吓性断言。
 */
const CANONICAL_BAZHAI_STAR_CLASSICS: Record<string, BazhaiStarClassic> = {
  生气: {
    star: '生气',
    auspice: '传统四吉之首',
    wuxing: '木',
    sourceBook: '八宅派游年释义',
    verse: '生气配贪狼木，传统象意偏重朝气、生发与日常活跃空间。',
    nature: '传统归为四吉位之一，象征积极拓展与人居活力。',
    placementAdvice: '传统空间布置多优先考虑常活动区、书房或采光通风良好区域，仍以采光动线实用为先。',
  },
  延年: {
    star: '延年',
    auspice: '传统四吉位',
    wuxing: '金',
    sourceBook: '八宅派游年释义',
    verse: '延年配武曲金，传统象意偏重平稳相处、秩序与长久安顿。',
    nature: '传统归为四吉位之一，象征家庭协和与稳定沟通。',
    placementAdvice: '传统空间布置常参考用于起居卧室或会客沟通区，须结合采光、隔音与户型实际条件。',
  },
  天医: {
    star: '天医',
    auspice: '传统四吉位',
    wuxing: '土',
    sourceBook: '八宅派游年释义',
    verse: '天医配巨门土，传统象意偏重休养安顿与稳健积蓄，属空间象征而非医疗手段。',
    nature: '传统归为四吉位之一，象征舒缓静养与日常安稳；身体不适须及时遵循专业医嘱。',
    placementAdvice: '传统空间布置常参考用于静养卧室或用餐区，注重清洁通风与居住舒适度。',
  },
  伏位: {
    star: '伏位',
    auspice: '传统四吉位',
    wuxing: '木',
    sourceBook: '八宅派游年释义',
    verse: '伏位配辅弼木，传统象意偏重静守、蓄力与平稳过渡。',
    nature: '传统归为四吉位之一，象征节奏平缓、适合专注与休整。',
    placementAdvice: '传统空间布置多参考用于书房、阅读角或安静休憩区。',
  },
  绝命: {
    star: '绝命',
    auspice: '传统四凶位（象意偏慎）',
    wuxing: '金',
    sourceBook: '八宅派游年释义',
    verse: '绝命配破军金，传统八宅口径列为需审慎权衡之位，象征动荡与摩擦倾向，不作宿命吉凶直断。',
    nature: '传统八宅体系将其归入四凶位，提示该方位在传统理论中偏重压力与变动感。',
    placementAdvice: '传统布置倾向将其规划为储物、过道或辅助功能区；若现实户型位于主要房间，宜以整洁采光与合理动线改善体验，无需恐慌。',
  },
  五鬼: {
    star: '五鬼',
    auspice: '传统四凶位（象意偏慎）',
    wuxing: '火',
    sourceBook: '八宅派游年释义',
    verse: '五鬼配廉贞火，传统八宅口径列为偏躁动之位，象征烦躁、口舌与杂乱干扰，不作宿命断言。',
    nature: '传统八宅体系将其归入四凶位，提示留意用火用电安全、情绪管理与环境降噪。',
    placementAdvice: '传统布置多将其用于辅助或收纳功能区；现实使用中重点保持通风整洁与消防安全即可。',
  },
  六煞: {
    star: '六煞',
    auspice: '传统四凶位（象意偏慎）',
    wuxing: '水',
    sourceBook: '八宅派游年释义',
    verse: '六煞配文曲水，传统八宅口径偏指杂思牵绊与人际沟通困扰，须结合实地环境权衡。',
    nature: '传统八宅体系将其归入四凶位，象征容易分心或情绪波动。',
    placementAdvice: '传统布置常作为次要功能区或收纳区；若作起居区，注重干燥采光与清爽收纳以提升居住舒适度。',
  },
  祸害: {
    star: '祸害',
    auspice: '传统四凶位（象意偏慎）',
    wuxing: '土',
    sourceBook: '八宅派游年释义',
    verse: '祸害配禄存土，传统八宅口径偏指琐碎耗神与小摩擦，属于轻度留意方位。',
    nature: '传统八宅体系将其归入四凶位，象征日常细节繁琐与精力分散。',
    placementAdvice: '传统布置宜保持该区域简洁有序、避免堆放杂物，优先满足现实动线与通风采光。',
  },
};

export const BAZHAI_STAR_CLASSICS: Record<string, BazhaiStarClassic> = structuredClone(
  CANONICAL_BAZHAI_STAR_CLASSICS,
);

export function getBazhaiStarClassic(star: string): BazhaiStarClassic | undefined {
  if (!star) return undefined;
  for (const [key, val] of Object.entries(CANONICAL_BAZHAI_STAR_CLASSICS)) {
    if (star.includes(key)) return structuredClone(val);
  }
  return undefined;
}

/**
 * 传统玄空飞星九星释义整理（编者释义，非《紫白诀》逐字原文）。
 * 已移除所有未核实的凑对韵句及宿命、医疗、恐吓性断言。
 */
const CANONICAL_XUANKONG_STAR_CLASSICS: Record<number, XuankongStarClassic> = {
  1: {
    starNumber: 1,
    starName: '一白贪狼水星',
    trigram: '坎',
    wuxing: '水',
    sourceBook: '玄空飞星九星释义',
    verse: '一白坎水，传统象意偏重文思、沟通与人缘流动，旺衰须按所属元运与组合判别。',
    timelyMeaning: '当运生旺口径下，传统偏重学业进修、人际往来与名声积累象意。',
    untimelyMeaning: '失运受克口径下，传统提示留意情绪飘忽、精力分散与人际边界。',
  },
  2: {
    starNumber: 2,
    starName: '二黑巨门土星',
    trigram: '坤',
    wuxing: '土',
    sourceBook: '玄空飞星九星释义',
    verse: '二黑坤土，传统象意偏重厚重积蓄与沉滞提醒；涉及健康问题须以现代医学检查为准。',
    timelyMeaning: '当运生旺口径下，传统偏重不动产管理、稳健积累与务实守成象意。',
    untimelyMeaning: '失运受克口径下，传统归为需静守留意的方位，日常重通风清洁与规律作息。',
  },
  3: {
    starNumber: 3,
    starName: '三碧禄存木星',
    trigram: '震',
    wuxing: '木',
    sourceBook: '玄空飞星九星释义',
    verse: '三碧震木，传统象意偏重行动力与直率冲击，失衡时易显争执与急躁。',
    timelyMeaning: '当运生旺口径下，传统偏重开拓进取、敢于推进与节奏明快象意。',
    untimelyMeaning: '失运受克口径下，传统提示防范沟通摩擦、口舌争议与冲动决策。',
  },
  4: {
    starNumber: 4,
    starName: '四绿文曲木星',
    trigram: '巽',
    wuxing: '木',
    sourceBook: '玄空飞星九星释义',
    verse: '四绿巽木，传统象意偏重文书学习、审美表达与信息交流。',
    timelyMeaning: '当运生旺口径下，传统偏重学习写作、文艺创作与协调沟通象意。',
    untimelyMeaning: '失运受克口径下，传统提示防范思虑摇摆、分心拖延与关系边界不清。',
  },
  5: {
    starNumber: 5,
    starName: '五黄廉贞土星',
    trigram: '中宫',
    wuxing: '土',
    sourceBook: '玄空飞星九星释义',
    verse: '五黄居中土，传统玄空体系视其为宜静不宜贸然折腾的强变动符号，不作宿命凶灾恐吓。',
    timelyMeaning: '当运生旺口径下，传统偏重居中统筹与格局稳固象意。',
    untimelyMeaning: '失运受克口径下，传统布置多建议保持该区域整洁安静、减少频繁改建扰动。',
  },
  6: {
    starNumber: 6,
    starName: '六白武曲金星',
    trigram: '乾',
    wuxing: '金',
    sourceBook: '玄空飞星九星释义',
    verse: '六白乾金，传统象意偏重秩序、规则执行与专业权威。',
    timelyMeaning: '当运生旺口径下，传统偏重管理统筹、制度执行与外部助力象意。',
    untimelyMeaning: '失运受克口径下，传统提示防范行事刚硬、沟通生疏与压力偏重。',
  },
  7: {
    starNumber: 7,
    starName: '七赤破军金星',
    trigram: '兑',
    wuxing: '金',
    sourceBook: '玄空飞星九星释义',
    verse: '七赤兑金，传统象意偏重言语表达、商贸往来与变化折损提醒。',
    timelyMeaning: '当运生旺口径下，传统偏重沟通讲演、咨询协商与市场交流象意。',
    untimelyMeaning: '失运受克口径下，传统提示防范言辞失当、财务疏漏与门窗财物安全。',
  },
  8: {
    starNumber: 8,
    starName: '八白左辅土星',
    trigram: '艮',
    wuxing: '土',
    sourceBook: '玄空飞星九星释义',
    verse: '八白艮土，传统象意偏重踏实积累、守成稳健与有序推进。',
    timelyMeaning: '当运生旺口径下，传统偏重务实经营、资产规划与稳步积累象意。',
    untimelyMeaning: '失运受克口径下，传统提示留意节奏偏缓、保守停滞与劳逸平衡。',
  },
  9: {
    starNumber: 9,
    starName: '九紫右弼火星',
    trigram: '离',
    wuxing: '火',
    sourceBook: '玄空飞星九星释义',
    verse: '九紫离火，传统象意偏重明朗活跃、文化传播与喜庆社交，旺衰须结合元运与双星组合权衡。',
    timelyMeaning: '当运生旺口径下，传统偏重文化创意、品牌传播与人际喜庆象意。',
    untimelyMeaning: '失运受克口径下，传统提示留意用火用电安全、情绪急躁与作息休整。',
  },
};

export const XUANKONG_STAR_CLASSICS: Record<number, XuankongStarClassic> = structuredClone(
  CANONICAL_XUANKONG_STAR_CLASSICS,
);

export function getXuankongStarClassic(
  starNumber: number | string,
): XuankongStarClassic | undefined {
  const num = typeof starNumber === 'number' ? starNumber : Number(starNumber);
  if (!Number.isInteger(num) || num < 1 || num > 9) return undefined;
  return structuredClone(CANONICAL_XUANKONG_STAR_CLASSICS[num]);
}

export interface BazhaiClassicsContext {
  schools?: readonly string[];
  scopeNote?: string;
  includeVerifiedAnchors?: boolean;
}

export interface XuankongClassicsContext {
  yun?: number;
  schools?: readonly string[];
  scopeNote?: string;
  includeVerifiedAnchors?: boolean;
  isSubstitutePlate?: boolean;
}

const YANGZHAI_SHISHU_VOL675_URL =
  'https://zh.wikisource.org/zh-hans/%E6%AC%BD%E5%AE%9A%E5%8F%A4%E4%BB%8A%E5%9C%96%E6%9B%B8%E9%9B%86%E6%88%90/%E5%8D%9A%E7%89%A9%E5%BD%99%E7%B7%A8/%E8%97%9D%E8%A1%93%E5%85%B8/%E7%AC%AC675%E5%8D%B7';
const YANGZHAI_SHISHU_VOL676_URL =
  'https://zh.wikisource.org/zh-hans/%E6%AC%BD%E5%AE%9A%E5%8F%A4%E4%BB%8A%E5%9C%96%E6%9B%B8%E9%9B%86%E6%88%90/%E5%8D%9A%E7%89%A9%E5%BD%99%E7%B7%A8/%E8%97%9D%E8%A1%93%E5%85%B8/%E7%AC%AC676%E5%8D%B7';
const QINGNANG_AOYU_URL = 'https://zh.wikisource.org/wiki/%E9%9D%92%E5%9B%8A%E5%A5%A7%E8%AA%9E';
const QINGNANG_XU_URL = 'https://zh.wikisource.org/wiki/%E9%9D%92%E5%9B%8A%E5%BA%8F';
const TIANYUJING_VOL3_URL =
  'https://zh.wikisource.org/wiki/%E5%A4%A9%E7%8E%89%E7%B6%93_(%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC)/%E5%8D%B73';

/**
 * 按八宅游年星列表筛选匹配的典籍参考；默认附《阳宅十书》已核原典（传 `includeVerifiedAnchors: false` 可省略）。
 */
export function selectBazhaiClassics(
  stars: readonly string[],
  context?: BazhaiClassicsContext,
): ClassicExcerpt[] {
  const seen = new Set<string>();
  const excerpts: ClassicExcerpt[] = [];
  const schoolText = context?.schools?.length
    ? `八宅派（当前口径：${context.schools.join('、')}）`
    : '八宅派（传统游年体系）';

  if (context?.includeVerifiedAnchors !== false) {
    const vol1Edition = '明·王君荣撰《阳宅十书·卷一·论宅外形第一》（《钦定古今图书集成·博物汇编·艺术典·第675卷》维基文库公开转录本，简体转写未逐字校勘刻本）';
    const vol2Edition = '明·王君荣撰《阳宅十书·卷二·论大游年第三》（《钦定古今图书集成·博物汇编·艺术典·第676卷》维基文库公开转录本，简体转写未逐字校勘刻本）';
    excerpts.push(
      {
        book: '阳宅十书',
        chapter: '卷一·论宅外形第一',
        title: '外形为主·内形为次',
        quote: '人之居处，宜以大地山河为主，其来脉气势最大，关系人祸福，最为切要。若大形不善，总内形得法，终不全吉。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          edition: vol1Edition,
          sourceUrl: YANGZHAI_SHISHU_VOL675_URL,
        },
        edition: vol1Edition,
        school: schoolText,
        explanation: '传统阳宅先看外部山川地形、道路采光与通风大局，次看室内九星方位配属。',
        condition: context?.scopeNote ? `${context.scopeNote}（形峦理气先后总纲）` : '八宅/阳宅形峦理气权衡',
        counterCondition: '八宅命卦游年属内局理气之法；若屋外形局闭塞冲射或建筑通风采光不良，室内吉方亦不可离大形单论。',
      },
      {
        book: '阳宅十书',
        chapter: '卷二·论大游年第三',
        title: '大游年吉星得地法则',
        quote: '天上九星，为地下之九宫，司人间祸福，其应如响。然吉星惟三，凶星乃六，若吉星不得地处，亦皆反凶，益见求福之难，免祸之不易也。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          edition: vol2Edition,
          sourceUrl: YANGZHAI_SHISHU_VOL676_URL,
        },
        edition: vol2Edition,
        school: schoolText,
        variantNote: '《阳宅十书》按三吉（生气、延年、天医）五凶加辅弼共六星分论，通行《八宅明镜》则将伏位并入四吉之一；古语“祸福”仅作空间得地失地之譬喻。',
        explanation: '指出游年吉星尚须居于宽敞明亮、相生得地之处方显其用，不可仅凭方位吉名忽略实际空间条件。',
        condition: context?.scopeNote ? `${context.scopeNote}（游年吉星得地校验）` : '八宅游年星位排布对照',
        counterCondition: '所谓“吉星不得地”系指采光潮湿、动线逼仄或星宫受克等失调条件；不作宿命吉凶或医疗归因。',
      },
    );
  }

  for (const star of stars) {
    const entry = getBazhaiStarClassic(star);
    if (!entry || seen.has(entry.star)) continue;
    seen.add(entry.star);

    const { book, chapter } = splitSourceBook(entry.sourceBook);
    excerpts.push({
      book,
      chapter,
      title: `${entry.star}（${entry.wuxing} · ${entry.auspice}）`,
      quote: entry.verse,
      textType: 'paraphrase',
      provenance: {
        status: 'editorial',
        edition: BAZHAI_EDITORIAL_EDITION,
        note: '原典逐字出处未校定，已移除后世押韵诗句；此处仅为编者释义（非原文），不作宿命或医疗断言。',
      },
      edition: BAZHAI_EDITORIAL_EDITION,
      school: schoolText,
      explanation: `${entry.nature} ${entry.placementAdvice}`,
      condition: context?.scopeNote
        ? `${context.scopeNote}见${entry.star}`
        : `八宅焦点游年星见${entry.star}`,
      counterCondition: '八宅游年星须结合星宫五行生克、命宅同组/异组、罗盘测量误差及实地采光通风与生活实用动线合参，不可脱离实地单论。',
    });
  }

  return excerpts;
}

/**
 * 按玄空飞星数字列表（1-9）筛选匹配的典籍参考；默认附四库《青囊》《天玉经》已核原典（传 `includeVerifiedAnchors: false` 可省略）。
 */
export function selectXuankongClassics(
  stars: readonly number[],
  context?: XuankongClassicsContext,
): ClassicExcerpt[] {
  const seen = new Set<number>();
  const excerpts: ClassicExcerpt[] = [];
  const schoolText = context?.schools?.length
    ? `玄空飞星（当前口径：${context.schools.join('、')}）`
    : '玄空飞星（传统九星体系）';

  if (context?.includeVerifiedAnchors !== false) {
    const aoyuEdition = '旧题唐·杨筠松撰《青囊奥语》（维基文库四库全书本公开转录本，简体转写未逐字校勘刻本）';
    const xuEdition = '旧题唐·曾文辿撰《青囊序》（维基文库四库全书本公开转录本，简体转写未逐字校勘刻本）';
    const tianyuEdition = '旧题唐·杨筠松撰《天玉经（四库全书本）·卷三》（维基文库公开转录本，简体转写未逐字校勘刻本）';
    excerpts.push(
      {
        book: '青囊奥语',
        chapter: '四库全书本',
        title: '二十四山阴阳顺逆总纲',
        quote: '颠颠倒，二十四山有珠宝；顺逆行，二十四山有火坑。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          edition: aoyuEdition,
          sourceUrl: QINGNANG_AOYU_URL,
        },
        edition: aoyuEdition,
        school: schoolText,
        variantNote: '清代四库本多避讳改“玄空”为“元空”，古语“珠宝”“火坑”指阴阳顺逆挨星当令与失位之喻。',
        explanation: '阐明玄空二十四山依三元龙阴阳顺逆飞布挨星的核心原则。',
        condition: context?.scopeNote ? `${context.scopeNote}（阴阳顺逆飞布总纲）` : '玄空飞星排盘',
        counterCondition: '飞星顺逆得令须结合山向形峦配合、元运更替与建筑实际采光通风验证，不可空言星盘定休咎。',
      },
      {
        book: '青囊序',
        chapter: '四库全书本',
        title: '山水龙神动静分治',
        quote: '山上龙神不下水，水里龙神不上山。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          edition: xuEdition,
          sourceUrl: QINGNANG_XU_URL,
        },
        edition: xuEdition,
        school: schoolText,
        explanation: '指明当旺山星宜处静靠坐实、当旺向星宜处通透动气或水路纳气之处。',
        condition: context?.scopeNote ? `${context.scopeNote}（山星静守与向星纳气分工）` : '玄空山向双星与人宅动静分工',
        counterCondition: '若现代住宅室外无真山实水或户型动静分布恰反，须按门路、窗户、卧床实况灵活对照，不作机械吉凶直断。',
      },
      {
        book: '天玉经',
        chapter: '卷三·内传下',
        title: '父母三般卦与七星打劫',
        quote: '识得父母三般卦，便是真神路；北斗七星去打劫，离宫要相合。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          edition: tianyuEdition,
          sourceUrl: TIANYUJING_VOL3_URL,
        },
        edition: tianyuEdition,
        school: schoolText,
        explanation: '指出父母三般卦与七星打劫须三宫通气见水相合方成救应之势。',
        condition: context?.scopeNote ? `${context.scopeNote}（三般卦/打劫救应参验）` : '玄空组合格局核验',
        counterCondition: '七星打劫严格受制于山星全盘伏吟、全盘反吟及实地三宫能否同时开门通气，绝不可见数字三宫即妄称必发。',
      },
    );
    if (context?.isSubstitutePlate) {
      excerpts.push({
        book: '青囊奥语',
        chapter: '四库全书本',
        title: '兼向替星古诀',
        quote: '坤壬乙，巨门从头出；艮丙辛，位位是破军；巽辰亥，尽是武曲位；甲癸申，贪狼一路行。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          edition: aoyuEdition,
          sourceUrl: QINGNANG_AOYU_URL,
        },
        edition: aoyuEdition,
        school: schoolText,
        variantNote: '四句古诀仅涵 12 山，沈氏玄空另并参《从师随笔》十三替星全诀，各派亦兼分 ±3° 与 ±4.5° 起替边界。',
        explanation: '用于兼向超界启用替星飞布时提示传统挨星替卦出处。',
        condition: context?.scopeNote ? `${context.scopeNote}（替卦起星模式）` : '玄空兼向替卦排盘',
        counterCondition: '替卦须实地精准核定兼向度数与北向基准，避免落入出卦大空亡或跨界骑缝区域。',
      });
    }
  }

  for (const star of stars) {
    const entry = getXuankongStarClassic(star);
    if (!entry || seen.has(entry.starNumber)) continue;
    seen.add(entry.starNumber);

    const { book, chapter } = splitSourceBook(entry.sourceBook);
    const yunNote = context?.yun !== undefined ? `（当前${context.yun}运）` : '';
    excerpts.push({
      book,
      chapter,
      title: `${entry.starName}（${entry.trigram}宫 · ${entry.wuxing}）`,
      quote: entry.verse,
      textType: 'paraphrase',
      provenance: {
        status: 'editorial',
        edition: XUANKONG_EDITORIAL_EDITION,
        note: '原典逐字出处未校定，已移除未核实凑对韵句；此处仅为编者释义（非原文），不作宿命或医疗断言。',
      },
      edition: XUANKONG_EDITORIAL_EDITION,
      school: schoolText,
      explanation: `当运参考：${entry.timelyMeaning} 失运参考：${entry.untimelyMeaning}`,
      condition: context?.scopeNote
        ? `${context.scopeNote}焦点飞星见${entry.starNumber}${yunNote}`
        : `玄空焦点飞星见${entry.starNumber}${yunNote}`,
      counterCondition: '九星象意以元运旺衰、山向双星组合、流年叠临及实地建筑采光通风安全为准，不可孤立放大单星吉凶。',
    });
  }

  return excerpts;
}
