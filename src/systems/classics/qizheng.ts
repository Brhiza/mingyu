import type { ClassicExcerpt } from './types';

export type QizhengStarClassic = {
  star: string;
  category: '七政' | '四余';
  wuxing: string;
  sourceBook: string;
  verse: string;
  nature: string;
  interpretation: string;
  textType: 'verbatim' | 'paraphrase';
  edition: string;
  sourceUrl?: string;
  counterCondition: string;
  variantNote?: string;
};

function splitSourceBook(sourceBook: string): { book: string; chapter?: string } {
  const cleaned = sourceBook.replace(/[《》]/gu, '');
  const idx = cleaned.indexOf('·');
  if (idx === -1) return { book: cleaned };
  return { book: cleaned.slice(0, idx), chapter: cleaned.slice(idx + 1) };
}

const XINGXUE_VOL_URL = (vol: number) =>
  `https://zh.wikisource.org/wiki/%E6%98%9F%E5%AD%B8%E5%A4%A7%E6%88%90_(%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC)/%E5%8D%B7${vol}`;

const QIZHENG_STAR_ALIASES: Record<string, string> = {
  日: '太阳',
  太阳: '太阳',
  月: '太阴',
  太阴: '太阴',
  木: '木星',
  岁星: '木星',
  木星: '木星',
  火: '火星',
  荧惑: '火星',
  火星: '火星',
  土: '土星',
  镇星: '土星',
  土星: '土星',
  金: '金星',
  太白: '金星',
  金星: '金星',
  水: '水星',
  辰星: '水星',
  水星: '水星',
  炁: '紫炁',
  气: '紫炁',
  紫气: '紫炁',
  紫炁: '紫炁',
  孛: '月孛',
  月孛: '月孛',
  罗: '罗睺',
  罗睺: '罗睺',
  计: '计都',
  计都: '计都',
};

/**
 * 七政四余十一曜典籍库：太阳、太阴、木星、火星、土星、金星、水星、紫炁、月孛、计都
 * 均已核对文渊阁四库全书本《星学大成》公开原文；罗睺暂维持编者释义直至逐字出处核定。
 */
const CANONICAL_QIZHENG_STAR_CLASSICS: Record<string, QizhengStarClassic> = {
  太阳: {
    star: '太阳',
    category: '七政',
    wuxing: '阳火',
    sourceBook: '星学大成·卷十八·三辰通载·太阳论',
    verse: '太阳日宿，火之精，一名密星，其色红赤，其性宽厚，人君之象，父之所配，与众星同道，诸星皆畏服。',
    nature: '传统象意偏向光明公开、父兄长上、组织领导与自我主张。',
    interpretation: '得时得垣且少克制时较易展现号召力；失令受克时宜防急躁冒进或精力透支。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷十八·三辰通载·太阳论》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(18),
    counterCondition: '夜生见日则其明背，若与火土罗计同临子辰弱宫或失令受克，反须水木清润或庙旺宫位制衡，不可独尊吉象。',
  },
  太阴: {
    star: '太阴',
    category: '七政',
    wuxing: '阴水',
    sourceBook: '星学大成·卷十九·三辰通载·太阴星',
    verse: '太阴月宿，水之精，一名莫星，其色青白，其性仁慈，人臣之象，母之所配，其行宫度有迟疾，弦前行疾，弦后行迟。',
    nature: '传统象意偏向柔和包容、家庭田宅、内在敏感度与日常积累。',
    interpretation: '配置平和时利于稳步蓄积与照料关系；受克或失令时易情绪起伏、顾虑偏多。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷十九·三辰通载·太阴星》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(19),
    counterCondition: '虽重夜生太阴，然下弦减力，若圆望同会罗计则防交蚀，且忌土孛伤克及卯丑弱地，须察月相盈亏与恩星照护。',
  },
  木星: {
    star: '木星',
    category: '七政',
    wuxing: '阳木',
    sourceBook: '星学大成·卷十四·三辰通载·木星论',
    verse: '木德东方岁星，君子之象，每一年住一宫，十二年满一周天，其色青，其性仁慈，乃福德之星。',
    nature: '传统象意偏向学术教育、口碑信誉、视野拓展与师友助力。',
    interpretation: '配置得宜时利于学习深造与长期规划；失衡或过度扩张时亦须防止眼高手低。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷十四·三辰通载·木星论》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(14),
    counterCondition: '木虽称福德，若入留、伏、逆段或落巳申弱宫，则福力大减；且木遇紫炁须防「余奴犯主」，仍须四时旺衰与金星裁制合参。',
  },
  火星: {
    star: '火星',
    category: '七政',
    wuxing: '阳火',
    sourceBook: '星学大成·卷十五·三辰通载·火星论',
    verse: '火德南方荧惑星也，一名虚汉星，又名灵汉星，其色赤，其性礼，执法之象，履道而明，民安国泰。',
    nature: '传统象意偏向执行魄力、竞争开拓与直率决断。',
    interpretation: '得令有制时利于攻坚克难与实务推进；失令无制时须留意情绪冲动、口舌摩擦与安全隐患。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷十五·三辰通载·火星论》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(15),
    counterCondition: '昼生忌火虽为常例，然若火居命主、禄主或庙旺之垣且得水星既济、恩用相生，反成掌权执行之象，不可一概以昼火论凶。',
  },
  土星: {
    star: '土星',
    category: '七政',
    wuxing: '阳土',
    sourceBook: '星学大成·卷十六·三辰通载·土星论',
    verse: '土德镇星，土之精也，一名地罗睺，建中宫之气，其色黄，其性信，女主之象，光明顺道所在为福。',
    nature: '传统象意偏向沉稳守信、制度边界、长期工程与不动产管理。',
    interpretation: '配置稳健时利于夯实根基与长线经营；受制过重时易感推进迟缓、压力偏沉。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷十六·三辰通载·土星论》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(16),
    counterCondition: '土重昼夜喜忌（夜生常忌土，然若土居木度或为命主、禄元且得木炁疏通、生旺得垣，反主厚重掌印，不得单凭夜生土即断滞厄）。',
  },
  金星: {
    star: '金星',
    category: '七政',
    wuxing: '阴金',
    sourceBook: '星学大成·卷十六·三辰通载·太白金星论',
    verse: '金星，太白之精，一名那颉星，建西方之气，其色白，其性义，将军之象。',
    nature: '传统象意偏向艺术设计、人际审美、商贸往来与情感表达。',
    interpretation: '配置协调时利于创意设计、合作沟通与务实理账；失衡时须防过度消费或关系摇摆。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷十六·三辰通载·太白金星论》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(16),
    counterCondition: '金星须分顺行与留伏逆段，最防与月孛计罗或昼火同宫激克，亦忌木金交战失衡而缺水通关。',
  },
  水星: {
    star: '水星',
    category: '七政',
    wuxing: '阴水',
    sourceBook: '星学大成·卷十七·三辰通载·水德辰星',
    verse: '水星，辰星之精也，一名滴星，一名龟星，建北方之气，其色黑，其性智，廷尉之象，出没依期，光明泽润，岁丰民泰。',
    nature: '传统象意偏向逻辑梳理、写作表达、商贸流通与技术研究。',
    interpretation: '配置清晰时利于研发、写作、谈判与信息整合；受扰时易思路分散或沟通误会。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷十七·三辰通载·水德辰星》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(17),
    counterCondition: '水星贴日而行最重伏见顺逆，若入留、逆、伏段或见土计克水、月孛混浊，则谋略多反复；秋水得金生则清，无助则散。',
  },
  紫炁: {
    star: '紫炁',
    category: '四余',
    wuxing: '木余',
    sourceBook: '星学大成·卷十九·三辰通载·天乙紫炁星',
    verse: '天乙紫炁星，续木之余，吉祥之曜也，一名景星，乃天华盖之气，百川雾露之源，又名道德之星。',
    nature: '传统象意偏向人文哲思、独立修持与淡泊自守。',
    interpretation: '配置平和时利于专注研究与内心定力；过于孤守时亦须兼顾现实协作。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷十九·三辰通载·天乙紫炁星》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(19),
    counterCondition: '紫炁虽号景星，然若木命人见之或与木星同宫，须防「余奴犯主」减损木力或流于清高孤守，亦须先辨均速历元差异。',
  },
  月孛: {
    star: '月孛',
    category: '四余',
    wuxing: '水余',
    sourceBook: '星学大成·卷二十·三辰通载·太月孛星论',
    verse: '太乙月孛星，属水之余，天暗之宿也，一名彗星，一名妖星，一名天哭毛头星，隐行于天。',
    nature: '传统象意偏向敏锐洞察、破格思路与较强的情绪穿透力。',
    interpretation: '引导得当时利于创新突破与深度分析；缺乏边界时须防隐秘是非与情绪内耗。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷二十·三辰通载·太月孛星论》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(20),
    counterCondition: '月孛非一味凶宿：夜生阴方或水命无余奴犯主且有吉星护持时，可显机敏破局之力；然最忌水命犯主或混金犯罗计。',
  },
  罗睺: {
    star: '罗睺',
    category: '四余',
    wuxing: '火余',
    sourceBook: '果老星宗·十一曜星性释义',
    verse: '传统四余体系以罗睺为火余，多象征强烈进取心、魄力与变动张力；得制化可助开拓，失制则易添急躁纠纷。',
    nature: '传统象意偏向开拓突破、敢于承担与强驱动力。',
    interpretation: '有制化时利于阶段性攻坚与业务开拓；失衡时须防操之过急与合规边界风险。',
    textType: 'paraphrase',
    edition: '编者释义（综括传统《果老星宗》《星学大成》罗睺星性，非古刻本逐字原文）',
    counterCondition: '罗睺兼有武权与变动两面，须先明确本盘采用「升交为罗」或「降交为罗」口径，并防同宫日月交蚀与火命余奴犯主。',
  },
  计都: {
    star: '计都',
    category: '四余',
    wuxing: '土余',
    sourceBook: '星学大成·卷二十二·三辰通载·天尾计都星',
    verse: '计都为天尾星，配属土之精，豹尾黑道之宿也，擅行于天，与罗睺相对，逆行天道。',
    nature: '传统象意偏向谨慎风控、隐蔽积累、长期耐力与技术深耕。',
    interpretation: '配置得宜时利于后台研发、风控审查与低调布局；失衡时须防过度多疑与自我封闭。',
    textType: 'verbatim',
    edition: '明·万民英撰《星学大成（四库全书本）·卷二十二·三辰通载·天尾计都星》（维基文库公开转录本，简体转写未逐字校勘刻本）',
    sourceUrl: XINGXUE_VOL_URL(22),
    counterCondition: '计都虽称黑道宿曜，然若得戌亥庙旺或无土命余奴犯主、无日月交蚀相冲，反主沉稳谋断，不可单以凶名吓断。',
  },
};

export const QIZHENG_STAR_CLASSICS: Record<string, QizhengStarClassic> = structuredClone(
  CANONICAL_QIZHENG_STAR_CLASSICS,
);

export function getQizhengStarClassic(star: string): QizhengStarClassic | undefined {
  if (!star) return undefined;
  const trimmed = star.trim();
  const base = trimmed.replace(/[（(].*$/, '').trim();
  const mapped = QIZHENG_STAR_ALIASES[trimmed] ?? QIZHENG_STAR_ALIASES[base];
  if (mapped && Object.hasOwn(CANONICAL_QIZHENG_STAR_CLASSICS, mapped)) {
    return structuredClone(CANONICAL_QIZHENG_STAR_CLASSICS[mapped]);
  }
  for (const [key, val] of Object.entries(CANONICAL_QIZHENG_STAR_CLASSICS)) {
    if (trimmed.includes(key)) return structuredClone(val);
  }
  return undefined;
}

export interface QizhengClassicsContext {
  schools?: readonly string[];
  scopeNote?: string;
}

/**
 * 按七政四余星曜列表筛选匹配的《星学大成》核定原典或编者释义片段。
 */
export function selectQizhengClassics(
  stars: readonly string[],
  context?: QizhengClassicsContext,
): ClassicExcerpt[] {
  const seen = new Set<string>();
  const excerpts: ClassicExcerpt[] = [];
  const schoolText = context?.schools?.length
    ? `七政四余（当前口径：${context.schools.join('、')}）`
    : '七政四余（《果老星宗》《星学大成》体系）';

  for (const star of stars) {
    const entry = getQizhengStarClassic(star);
    if (!entry || seen.has(entry.star)) continue;
    seen.add(entry.star);

    const { book, chapter } = splitSourceBook(entry.sourceBook);
    const isVerbatim = entry.textType === 'verbatim' && Boolean(entry.sourceUrl);
    excerpts.push({
      book,
      chapter,
      title: `${entry.star}（${entry.category} · ${entry.wuxing}）`,
      quote: entry.verse,
      textType: entry.textType,
      edition: entry.edition,
      school: schoolText,
      explanation: `${entry.nature} ${entry.interpretation}`,
      condition: context?.scopeNote
        ? `${context.scopeNote}焦点星曜见${entry.star}`
        : `七政四余焦点星曜见${entry.star}`,
      counterCondition: entry.counterCondition,
      ...(isVerbatim
        ? {
            provenance: {
              status: 'verified' as const,
              edition: entry.edition,
              sourceUrl: entry.sourceUrl!,
            },
          }
        : {
            verificationNote: '《星学大成·卷二十一·罗睺》完整论断逐字原文待核定；本条暂保持编者平实释义（非原文），解读时不得充作古籍原句。',
            provenance: {
              status: 'editorial' as const,
              edition: entry.edition,
              note: '原典逐字出处待进一步核定，本条为编者对传统四余星性的释义（非古籍逐字原文）。',
            },
          }),
    });
  }

  return excerpts;
}
