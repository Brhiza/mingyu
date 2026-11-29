import { dedupeExcerpts, type ClassicExcerpt } from './types';

interface LiurenTransmissionEntry {
  rule: string;
  category: string;
  summary: string;
  verse: string;
  modernAdvice: string;
}

interface LiurenLessonPatternEntry {
  pattern: string;
  verse: string;
  modernAdvice: string;
}

interface LiurenGeneralEntry {
  general: string;
  wuxing: string;
  polarity: string;
  auspice: string;
  verse: string;
  modernAdvice: string;
}

/**
 * 《大六壬大全》卷一“起例”九宗门取传歌诀与释义
 */
const CANONICAL_LIUREN_TRANSMISSIONS: Record<string, LiurenTransmissionEntry> = {
  重审: {
    rule: '重审',
    category: '贼克法（下贼上）',
    summary: '四课只有一处下贼上，以下贼上之上神为初传发用。',
    verse: '取课先从下贼呼，如无下贼上克初。初传之上名中次，中上加临是末居。',
    modernAdvice: '下克上为顺理成章、由内而外的革新与爆发。自身动机纯正，虽有震荡终能顺遂。',
  },
  元首: {
    rule: '元首',
    category: '贼克法（上克下）',
    summary: '四课无下贼上，只有一处上克下，以上克下之上神为初传发用。',
    verse: '取课先从下贼呼，如无下贼上克初。初传之上名中次，中上加临是末居。',
    modernAdvice: '上级、制度或主管力量发号施令，利于管理、晋升、正道求谋，宜尊崇规则。',
  },
  '知一/比用': {
    rule: '知一/比用',
    category: '知一法（比用）',
    summary: '四课见多处相克，取与日干阴阳同类的上神发用。',
    verse: '常将天日比神用，阳日用阳阴用阴。若或俱比俱不比，立法别有涉害陈。',
    modernAdvice: '多项选择或竞争中，选择与自身性格、定位最契合的路径，志同道合者助益最大。',
  },
  涉害: {
    rule: '涉害',
    category: '涉害法',
    summary: '多处贼克且比用仍多，比较上神归本家途中涉克深浅取发用。',
    verse: '涉害行来本家止，路逢多克为用取。孟深仲浅季当休，复等柔辰刚日宜。',
    modernAdvice: '事态复杂，需经历多重考验与磨砺。唯有坚持不懈、踏实攻坚，方能最终破局。',
  },
  遥克: {
    rule: '遥克',
    category: '遥克法（蒿矢/弹射）',
    summary: '四课无上下克，取上神与日干遥克者发用；神克干为蒿矢，干克神为弹射。',
    verse: '先取神遥克其日，如无方取日来遥。……择与日干比者用，阳日用阳阴用阴。',
    modernAdvice: '外部远距离因素影响大局，应提高警惕，注意防范外部突发信息或远程收益。',
  },
  昴星: {
    rule: '昴星',
    category: '昴星法（虎视/掩目）',
    summary:
      '四课全备且无上下克、无遥克；阳日初传取地盘酉上神，中传支上、末传干上；阴日初传取天盘酉下神，中传干上、末传支上。',
    verse: '无遥无克昴星穷，阳仰阴俯酉位中。刚日先辰而后日，柔日先日而后辰。',
    modernAdvice: '局势混沌不明，切忌轻举妄动。宜暗中观察蓄力，待机而动。',
  },
  别责: {
    rule: '别责',
    category: '别责法',
    summary:
      '四课不全而三课备，无上下克、无遥克；阳日取合干寄宫上神，阴日取日支前三合支本身为初传，中末均取干上神。',
    verse: '四课不全三课备，无遥无克别责例。刚日干合上头神，柔日支前三合取。',
    modernAdvice: '常规手段难以破局，宜另辟蹊径，借助外部跨界资源或贵人借力化解。',
  },
  八专: {
    rule: '八专',
    category: '八专法',
    summary:
      '甲寅、庚申、丁未、己未、癸丑日干支同位；有上下克先取克，无克按八专取传：阳日从干上神顺数三位，阴日从第四课上神逆数三位，连本位数，中末均取干上神。',
    verse: '两课无克号八专，阳日日阳顺行三。阴日辰阴逆三位，中末总向日上眠。',
    modernAdvice: '环境狭窄或资源集中，容易因个人独断而产生盲点，宜博采众长、谨慎决策。',
  },
  伏吟: {
    rule: '伏吟',
    category: '伏吟法',
    summary: '天地盘逐位重合不移，不动之象；有克取克，无克刚日取干上、柔日取支上。',
    verse: '伏吟有克还为用，无克刚干柔取辰。……若也自刑为发用，次传颠倒日辰并。',
    modernAdvice: '大局停滞固化，不宜主动开拓。宜整理内务、修养身心、巩固现有盘子。',
  },
  返吟: {
    rule: '返吟',
    category: '返吟法',
    summary: '天盘十二位与地盘逐位相冲，极动之象；有克取克，无克按井栏射起传。',
    verse: '返吟有克亦为用，无克别有井栏名。若知六日该无克，丑未同干丁己辛。',
    modernAdvice: '变动剧烈、反复无常，计划常需快速调整。宜顺应变化、灵活机动、防范突发反复。',
  },
};

const TRANSMISSION_MATCH_PATTERNS: Array<[RegExp, string]> = [
  [/伏吟/, '伏吟'],
  [/返吟|反吟/, '返吟'],
  [/遥克/, '遥克'],
  [/八专/, '八专'],
  [/别责/, '别责'],
  [/昴星/, '昴星'],
  [/涉害/, '涉害'],
  [/知一|比用/, '知一/比用'],
  [/重审/, '重审'],
  [/元首/, '元首'],
];

const LIUREN_EDITORIAL_EDITION =
  '大六壬传统课体与天将象意编者释义（非古籍原文，原典逐字出处未校定）';

/**
 * 大六壬常见课体编者释义（非《六壬指南》逐字原文；已移除后世拟编七言韵文与绝对化表述）
 */
const CANONICAL_LIUREN_LESSON_PATTERNS: Record<string, LiurenLessonPatternEntry> = {
  斩关: {
    pattern: '斩关课',
    verse: '传统课体释义：魁罡加临日辰发用多作斩关之象，象征突破阻隔与外动契机，须结合旺衰空破核验。',
    modernAdvice: '传统取象偏向打破僵局、出行沟通或推进新事项，但仍受空亡、受克与现实条件制约。',
  },
  闭口: {
    pattern: '闭口课',
    verse: '传统课体释义：旬尾加旬首或禄空成象多作闭口之象，象征信息闭塞、沟通受阻或暂宜收敛。',
    modernAdvice: '传统取象提示留意沟通不畅与信息保留，宜审慎表达并核实事实依据。',
  },
  玄胎: {
    pattern: '玄胎课',
    verse: '传统课体释义：四孟相传或孟神成局多作玄胎之象，象征事物处于酝酿与起步阶段。',
    modernAdvice: '传统取象偏向早期筹备与渐进培育，节奏通常偏缓，不构成金融或项目投资指令。',
  },
  铸印: {
    pattern: '铸印课',
    verse: '传统课体释义：巳戌卯组合入传多作铸印之象，象征文书资质、制度职权与规范成形。',
    modernAdvice: '传统取象偏向资格认证、文书签约与制度性事务，仍须核对课传空破与现实条件。',
  },
  斫轮: {
    pattern: '斫轮课',
    verse: '传统课体释义：卯木加庚辛或申酉受克雕琢多作斫轮之象，象征经由打磨约束而后成器。',
    modernAdvice: '传统取象偏向技术攻坚与规范打磨，提示推进过程多有阻力与反复。',
  },
};

/**
 * 大六壬十二天将传统象意编者释义（非《大六壬大全·天将篇》逐字原文；已移除后世拟编七言韵文与绝对化断言）
 */
const CANONICAL_LIUREN_GENERALS: Record<string, LiurenGeneralEntry> = {
  贵人: {
    general: '贵人',
    wuxing: '土',
    polarity: '阴',
    auspice: '传统偏吉',
    verse: '贵人为十二天将之首，传统象意偏重制度支持、长辈或主管协调力量，须合看乘神旺衰与空破。',
    modernAdvice: '传统取象偏向高层协调与正规渠道助力，仍受所乘天盘地支生克与空破制约，不可断为必然顺遂。',
  },
  螣蛇: {
    general: '螣蛇',
    wuxing: '火',
    polarity: '阴',
    auspice: '传统偏慎',
    verse: '螣蛇传统象意偏重惊疑反复、情绪紧张与信息波折，须结合所乘地支生克判断轻重。',
    modernAdvice: '传统取象提示防范焦虑误判、信息变动与文书疏漏，宜冷静核实。',
  },
  朱雀: {
    general: '朱雀',
    wuxing: '火',
    polarity: '阳',
    auspice: '传统中偏慎',
    verse: '朱雀传统象意偏重文书、消息传播与言语争辩，吉凶视乘神生克与所问事类而分。',
    modernAdvice: '传统取象偏向信息往来、文书沟通，同时提示防范口舌分歧与条款误解。',
  },
  六合: {
    general: '六合',
    wuxing: '木',
    polarity: '阴',
    auspice: '传统偏吉',
    verse: '六合传统象意偏重合作、撮合、协议与人际协调，须结合乘神生克与空破权衡。',
    modernAdvice: '传统取象偏向谈判协商、居间合作与关系维系，不作单将成事承诺。',
  },
  勾陈: {
    general: '勾陈',
    wuxing: '土',
    polarity: '阳',
    auspice: '传统偏慎',
    verse: '勾陈传统象意偏重迟滞牵连、争执拉扯与权属边界问题。',
    modernAdvice: '传统取象提示留意流程拖延、反复沟通与权责界定，宜做好书面记录。',
  },
  青龙: {
    general: '青龙',
    wuxing: '木',
    polarity: '阳',
    auspice: '传统偏吉',
    verse: '青龙传统象意偏重喜庆、资源增益与顺畅推进，但仍以所乘天盘地支生克为主。',
    modernAdvice: '传统取象偏向常规增益与喜庆往来；若乘神空破受克，则吉象折损。',
  },
  天空: {
    general: '天空',
    wuxing: '土',
    polarity: '阳',
    auspice: '中性',
    verse: '天空传统象意偏重空泛、预期落差、契约不实或思辨研究。',
    modernAdvice: '传统取象提示核查承诺真实性与落地条件，偏向思路探索而不宜轻信空头许诺。',
  },
  白虎: {
    general: '白虎',
    wuxing: '金',
    polarity: '阳',
    auspice: '传统偏慎',
    verse: '白虎传统象意偏重刚烈压力、急迫变动与阻力提醒，不作宿命伤灾恐吓。',
    modernAdvice: '传统取象提示重视安全规范、健康体检与冲突降级，具体健康问题须遵医嘱。',
  },
  太常: {
    general: '太常',
    wuxing: '土',
    polarity: '阴',
    auspice: '传统偏吉',
    verse: '太常传统象意偏重衣食日常、礼仪往来、常规职务与安稳守常。',
    modernAdvice: '传统取象偏向日常聚会、礼节合作与循规推进。',
  },
  玄武: {
    general: '玄武',
    wuxing: '水',
    polarity: '阴',
    auspice: '传统偏慎',
    verse: '玄武传统象意偏重隐晦不明、信息失真与疏漏损耗提醒。',
    modernAdvice: '传统取象提示核验信息来源、财务账目与风控细节，防范误导与遗漏。',
  },
  太阴: {
    general: '太阴',
    wuxing: '金',
    polarity: '阴',
    auspice: '传统偏吉',
    verse: '太阴传统象意偏重隐蔽筹划、细密安排与幕后缓冲助力。',
    modernAdvice: '传统取象偏向低调准备、审慎规划与私下沟通协调。',
  },
  天后: {
    general: '天后',
    wuxing: '水',
    polarity: '阳',
    auspice: '传统偏吉',
    verse: '天后传统象意偏重温和照顾、家庭沟通与善后调和。',
    modernAdvice: '传统取象偏向家庭事务、情感沟通与柔性协调。',
  },
};

const TRANSMISSION_VARIANT_NOTES: Record<string, string> = {
  涉害: '涉害取法存在「先比涉害深浅再看孟仲季」与「先孟仲季直取」之流派分歧（《六壬指南》与《六壬大全》通行口径均须注明）。',
  别责: '阳日干合上神与阴日支前三合取法为通行本口径；别责多主缺课借力。',
  八专: '八专日干支同位，有克仍须先取贼克，无克方依顺三逆三之例。',
  伏吟: '伏吟无克刚干柔辰，若自刑发用则中末传取冲/刑转折，各派细节以盘面实算为准。',
  返吟: '返吟无克按井栏射取驿马发用，六阴日无克与有克须严格区分。',
};

export interface LiurenGuaTiClassicInput {
  name: string;
  sourceTitle: string;
  sourceQuote: string;
  sourceUrl?: string;
  sourceQuoteType?: 'verbatim' | 'paraphrase' | 'pending';
  sourceNote?: string;
  matchedConditions?: string[];
}

export function selectLiurenClassics({
  transmissionRule,
  generals,
  lessonPatterns,
  guaTiFacts,
  schools,
}: {
  transmissionRule?: string;
  generals?: string[];
  lessonPatterns?: string[];
  guaTiFacts?: readonly LiurenGuaTiClassicInput[];
  schools?: readonly string[];
} = {}): ClassicExcerpt[] {
  const results: ClassicExcerpt[] = [];
  const schoolLabel = schools?.length ? schools.join(' / ') : '《大六壬大全》/《六壬指南》通行口径';

  if (transmissionRule) {
    const matchedKey = TRANSMISSION_MATCH_PATTERNS.find(([re]) => re.test(transmissionRule))?.[1];
    if (matchedKey) {
      const entry = CANONICAL_LIUREN_TRANSMISSIONS[matchedKey];
      results.push({
        book: '大六壬大全',
        chapter: '卷一·起例·九宗门',
        title: `${entry.rule}（${entry.category}）`,
        quote: entry.verse,
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          sourceUrl: 'https://zh.wikisource.org/wiki/%E5%85%AD%E5%A3%AC%E5%A4%A7%E5%85%A8_(%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC)/%E5%8D%B701',
          edition: '明·郭载騋校《六壬大全·卷一·起例》（维基文库四库全书本公开转录 https://zh.wikisource.org/wiki/六壬大全_(四庫全書本)/卷01，简体转写未逐字校勘刻本）',
        },
        edition: '明·郭载騋校《六壬大全·卷一·起例》（维基文库四库全书本公开转录 https://zh.wikisource.org/wiki/六壬大全_(四庫全書本)/卷01，简体转写未逐字校勘刻本）',
        school: schoolLabel,
        variantNote: TRANSMISSION_VARIANT_NOTES[matchedKey],
        explanation: `${entry.summary} ${entry.modernAdvice}`,
        condition: `当前课盘命中${transmissionRule}（归入${entry.rule}）`,
        counterCondition: '九宗门仅定三传取用顺序，若初传落旬空、日辰入墓、刑冲破害或天将乘神受克，须结合全局旺衰与年命综合权衡。',
      });
    }
  }

  // 优先注入经盘面实算并附带可复查出处的课体（guaTiFacts），缺少 sourceQuoteType 时安全降级为 pending（出处待核），绝不默认视为 verbatim
  const emittedGuaTiKeys = new Set<string>();
  if (guaTiFacts?.length) {
    for (const fact of guaTiFacts) {
      emittedGuaTiKeys.add(fact.name);
      const titleMatch = fact.sourceTitle.match(/^《([^》]+)》[·\s]*(.*)$/);
      const cleanBook = titleMatch?.[1] || fact.sourceTitle.replace(/[《》]/g, '').split('·')[0] || '六壬指南';
      const chapterPart =
        titleMatch?.[2] ||
        (fact.sourceTitle.includes('·') ? fact.sourceTitle.split('·').slice(1).join('·') : '三传课体');
      const quoteType = fact.sourceQuoteType ?? 'pending';
      const baseExplanation = fact.matchedConditions?.length
        ? `本课实算命中：${fact.matchedConditions.join('；')}。`
        : '';
      const noteText = fact.sourceNote ? `${fact.sourceNote}` : '课体只限定结构取象，须与日干旺衰、空亡和三传生克合参。';
      const variantNote = fact.sourceNote?.includes('《订讹》')
        ? '《课经集》以四下俱贼上为绝嗣（四上俱克下为无禄）；四库全书本《六壬大全》卷七「無祿絶嗣課」另录《订讹》记有「无禄」「绝嗣」名称互换异说，实断须并查贵人、天德月德、禄马与解神救应。'
        : undefined;
      results.push({
        book: cleanBook,
        chapter: chapterPart,
        title: fact.name,
        quote: fact.sourceQuote.replace(/\n+/g, ' '),
        textType: quoteType,
        provenance:
          quoteType === 'verbatim'
            ? {
                status: fact.sourceUrl ? 'verified' : 'unverified',
                ...(fact.sourceUrl ? { sourceUrl: fact.sourceUrl } : {}),
                edition: `${fact.sourceTitle}${fact.sourceUrl ? `（公开底本：${fact.sourceUrl}）` : ''}`,
              }
            : quoteType === 'paraphrase'
              ? {
                  status: 'editorial',
                  ...(fact.sourceUrl ? { sourceUrl: fact.sourceUrl } : {}),
                  edition: `${fact.sourceTitle}（规则口径释义，非逐字原典${fact.sourceUrl ? `；可复查底本：${fact.sourceUrl}` : ''}）`,
                }
              : {
                  status: 'unverified',
                  note: '出处待核：未声明核验文本性质',
                },
        edition:
          quoteType === 'paraphrase'
            ? `${fact.sourceTitle}（规则口径释义，非逐字原典${fact.sourceUrl ? `；可复查底本：${fact.sourceUrl}` : ''}）`
            : `${fact.sourceTitle}${fact.sourceUrl ? `（公开底本：${fact.sourceUrl}）` : ''}`,
        school: schoolLabel,
        ...(variantNote ? { variantNote } : {}),
        explanation: `${baseExplanation}${noteText}`,
        condition: `盘面命中${fact.name}`,
        ...(quoteType !== 'verbatim'
          ? {
              verificationNote:
                '本条为依据所附章节整理之规则释义/口径提要，非整段逐字原典直引；原书上下文请查对应公开链接。',
            }
          : {}),
      });
    }
  }

  if (lessonPatterns?.length) {
    for (const raw of lessonPatterns) {
      if (!raw) continue;
      for (const [key, entry] of Object.entries(CANONICAL_LIUREN_LESSON_PATTERNS)) {
        if (raw.includes(key) && ![...emittedGuaTiKeys].some((name) => name.includes(key))) {
          results.push({
            book: '大六壬课体释义',
            chapter: '传统课体象意',
            title: entry.pattern,
            quote: entry.verse,
            textType: 'paraphrase',
            provenance: {
              status: 'editorial',
              edition: LIUREN_EDITORIAL_EDITION,
              note: '原典逐字出处未校定，已移除未核实七言韵文；此处仅为编者释义（非原文）。',
            },
            edition: LIUREN_EDITORIAL_EDITION,
            school: schoolLabel,
            explanation: entry.modernAdvice,
            condition: `课体标签命中${key}`,
            counterCondition: '课体仅限定结构参考，须结合日干旺衰、空破与三传生克综合判读。',
          });
        }
      }
    }
  }

  if (generals?.length) {
    const matchedGenerals = new Set<string>();
    for (const raw of generals) {
      if (!raw) continue;
      for (const [key, entry] of Object.entries(CANONICAL_LIUREN_GENERALS)) {
        if (raw.includes(key) && !matchedGenerals.has(key)) {
          matchedGenerals.add(key);
          results.push({
            book: '大六壬天将释义',
            chapter: '十二天将象意',
            title: entry.general,
            quote: entry.verse,
            textType: 'paraphrase',
            provenance: {
              status: 'editorial',
              edition: LIUREN_EDITORIAL_EDITION,
              note: '原典逐字出处未校定，已移除未核实七言韵文；此处仅为编者释义（非原文）。',
            },
            edition: LIUREN_EDITORIAL_EDITION,
            school: schoolLabel,
            explanation: entry.modernAdvice,
            condition: `课传入用天将：${entry.general}（五行${entry.wuxing} · ${entry.polarity} · ${entry.auspice}）`,
            counterCondition: '十二天将须重所乘天盘地支与日干生克旺衰及空破，不可机械套用吉凶标签。',
          });
        }
      }
    }
    if (matchedGenerals.size > 0) {
      results.push({
        book: '六壬大全',
        chapter: '卷二·天将总论',
        title: '天将专取乘神决之',
        quote: '凡壬课吉凶系于天将，五行虽各有所属，而用者专取天盘乘神决之。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          sourceUrl: 'https://zh.wikisource.org/wiki/%E5%85%AD%E5%A3%AC%E5%A4%A7%E5%85%A8_(%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC)/%E5%8D%B702',
          edition: '明·郭载騋校《六壬大全·卷二·天将总论》（维基文库四库全书本公开转录 https://zh.wikisource.org/wiki/六壬大全_(四庫全書本)/卷02，简体转写未逐字校勘刻本）',
        },
        edition: '明·郭载騋校《六壬大全·卷二·天将总论》（维基文库四库全书本公开转录 https://zh.wikisource.org/wiki/六壬大全_(四庫全書本)/卷02，简体转写未逐字校勘刻本）',
        school: schoolLabel,
        explanation: '断十二天将吉凶，不能只看青龙贵人等吉凶名号，必须先看其所乘天盘地支与日干、月令的生克旺衰与空破。',
        condition: `课传命中天将（${[...matchedGenerals].join('、')}）`,
      });
    }
  }

  return dedupeExcerpts(results);
}
