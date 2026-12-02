import { dedupeExcerpts, type ClassicExcerpt } from './types';
import { selectYilinClassic } from './yilin';
import { selectZhouyiWingClassics, type ZhouyiEdition } from '../zhouyi-text';

interface LiuyaoCategoryEntry {
  category:
    | 'wealth'
    | 'career'
    | 'marriage'
    | 'health'
    | 'travel'
    | 'lost'
    | 'litigation'
    | 'house';
  title: string;
  book: string;
  chapter: string;
  verse: string;
  explanation: string;
}

interface LiuyaoMovementEntry {
  key: string;
  trigger: string;
  book: string;
  chapter?: string;
  originalVerse: string;
  generalMeaning: string;
}

/**
 * 六爻分类占断取用要旨（编者释义，非《黄金策》逐字原文）
 */
const CANONICAL_LIUYAO_CATEGORIES: LiuyaoCategoryEntry[] = [
  {
    category: 'wealth',
    title: '黄金策 · 求财取用要旨',
    book: '黄金策',
    chapter: '分类篇',
    verse: '传统六爻占财以妻财为用神、子孙为原神、兄弟为忌神，须结合月日旺衰、动变与空破综合评估资金流向与损耗风险，不以单爻径断盈亏。',
    explanation:
      '以妻财为用神，子孙为原神，兄弟为忌神，官鬼为泄神；财源与克耗须合看全盘生克与现实财务边界。',
  },
  {
    category: 'career',
    title: '黄金策 · 事业取用要旨',
    book: '黄金策',
    chapter: '分类篇',
    verse: '传统六爻占公职与事业常以官鬼为用神、父母为原神（主文书职责）、子孙为忌神，须合看世爻承任能力与月日扶抑。',
    explanation:
      '以官鬼为用神，父母为原神（主文书权责），子孙为克制因素，兄弟为竞争线索；须结合盘面旺衰与现实条件评估。',
  },
  {
    category: 'marriage',
    title: '黄金策 · 婚姻取用要旨',
    book: '黄金策',
    chapter: '分类篇',
    verse:
      '传统六爻占婚恋常参看世应生合冲克及对应财官用神，重点观察双方互动节奏、合冲动静与现实沟通条件。',
    explanation:
      '传统口径男占参妻财、女占参官鬼，并合看世应生克比和与六合、六冲等结构线索。',
  },
  {
    category: 'health',
    title: '黄金策 · 健康取用要旨',
    book: '黄金策',
    chapter: '分类篇',
    verse: '传统六爻以官鬼象征病扰线索、子孙象征调养与医药象意、世爻象征当事人元气；仅作传统文化象征参考，任何身心不适均须以专业医疗诊断为准。',
    explanation: '以官鬼、子孙与世爻旺衰观察传统象意，不作医学诊断或预后断言。',
  },
  {
    category: 'travel',
    title: '黄金策 · 出行取用要旨',
    book: '黄金策',
    chapter: '分类篇',
    verse: '传统六爻占出行以世爻表自身、应爻表目的地，结合子孙、官鬼、兄弟动静与空破观察行程顺逆及潜在阻滞。',
    explanation:
      '以世爻为自身，应爻为目的地，合看动变与月日扶抑以提示行程筹备与备选预案。',
  },
  {
    category: 'lost',
    title: '黄金策 · 失物取用要旨',
    book: '黄金策',
    chapter: '分类篇',
    verse: '传统六爻占寻物依物品属性取用神，结合内外卦、伏藏、空亡与六神方位线索整理排查方向，不作绝对寻回承诺。',
    explanation:
      '以所失之物对应六亲为用神（钱物参妻财，文书车船参父母等），内外卦与卦宫方位仅作排查参考。',
  },
  {
    category: 'litigation',
    title: '黄金策 · 纠纷取用要旨',
    book: '黄金策',
    chapter: '分类篇',
    verse:
      '传统六爻占纠纷以世应分双方态势、官鬼象裁判规则、父母象文书证据、子孙象和解缓冲；仅作传统视角参考，现实须依据法律程序与客观证据。',
    explanation: '世为我方，应为对方，官鬼象裁断机制，父母象案卷文书；不可据此替代专业法律评估或断言胜负。',
  },
  {
    category: 'house',
    title: '黄金策 · 家宅取用要旨',
    book: '黄金策',
    chapter: '分类篇',
    verse:
      '传统六爻占家宅兼看父母、官鬼、子孙、兄弟及六爻爻位分布，用于梳理居住安稳度与日常维护留意点。',
    explanation:
      '传统口径以初至六爻分象宅基、房屋、门户、人丁与梁柱，须结合实际居住环境判断。',
  },
];

const CATEGORY_ALIASES: Record<string, LiuyaoCategoryEntry['category']> = {
  wealth: 'wealth',
  求财: 'wealth',
  财运: 'wealth',
  caifu: 'wealth',
  career: 'career',
  求官: 'career',
  事业: 'career',
  shiye: 'career',
  marriage: 'marriage',
  婚姻: 'marriage',
  感情: 'marriage',
  ganqing: 'marriage',
  health: 'health',
  疾病: 'health',
  健康: 'health',
  travel: 'travel',
  出行: 'travel',
  lost: 'lost',
  失物: 'lost',
  litigation: 'litigation',
  词讼: 'litigation',
  官司: 'litigation',
  house: 'house',
  家宅: 'house',
};

/**
 * 六爻动变进退与生克核心规则（编者释义，非原典逐字原文）
 */
const CANONICAL_LIUYAO_MOVEMENT_CHANGES: LiuyaoMovementEntry[] = [
  {
    key: 'change_advance',
    trigger: '动化进神',
    book: '增删卜易',
    originalVerse: '动爻化进神表示该爻力量由弱向强递进，吉凶方向须视其为用神、原神抑或忌神，并合看月日空破而定。',
    generalMeaning:
      '爻支按同五行进序变化（如寅化卯、申化酉、丑化辰等），传统上表示态势延续增强，但是否有利仍取决于用忌身份与空破制化。',
  },
  {
    key: 'change_retreat',
    trigger: '动化退神',
    book: '增删卜易',
    originalVerse: '动爻化退神表示该爻力量趋于减弱或收缩，须区分所退者为用神还是忌神，不可一概论凶。',
    generalMeaning: '爻支按同五行退序变化（如卯化寅、酉化申、未化辰等），传统上表示势头衰减；用神化退主后劲偏弱，忌神化退反主阻力减轻。',
  },
  {
    key: 'change_birth',
    trigger: '动化回头生',
    book: '黄金策',
    originalVerse: '动爻变出之爻反生本爻，传统称为回头生，表示本爻自带持续补益来源，但仍受月破、旬空及他爻克制制约。',
    generalMeaning: '变出之爻反生本爻（如木爻化子水、火爻化卯木），代表后劲有源；须结合用忌与月日旺衰综合衡量。',
  },
  {
    key: 'change_clash',
    trigger: '动化回头克',
    book: '黄金策',
    originalVerse: '动爻变出之爻反克本爻，传统称为回头克，表示该爻行动过程中易遇自身结构制约或后续反作用力。',
    generalMeaning: '变出之爻反克本爻（如木爻化申金、金爻化午火），代表推进中易受内部牵制或方案反噬，须提前评估风险边界。',
  },
];

const CANONICAL_LIUYAO_STRUCTURE_RULES: Record<string, LiuyaoMovementEntry> = {
  伏神: {
    key: 'hidden_spirit',
    trigger: '飞伏神藏透',
    book: '增删卜易',
    chapter: '飞伏神章',
    originalVerse: '本卦缺用神而取伏神时，传统重点核查飞神与伏神的生克关系、日月生扶及伏神是否空破受制，以此判断线索何时显明。',
    generalMeaning: '本卦缺失某个六亲时，由本宫首卦借出伏神作线索；待冲开飞神、出空或得月日帮扶时较易显形。',
  },
  六冲卦: {
    key: 'six_clash',
    trigger: '六冲卦象',
    book: '黄金策',
    chapter: '千金赋',
    originalVerse: '六冲卦上下爻位相冲，传统多象节奏急促、聚散分明或变动较快；利解纷拆障与短周期处理，不利单凭静态维持长久稳态。',
    generalMeaning: '六爻上下皆冲，代表事情节奏急促、聚散分明；具体利弊须视所问事项是求稳还是求解脱。',
  },
  六合卦: {
    key: 'six_harmony',
    trigger: '六合卦象',
    book: '黄金策',
    chapter: '千金赋',
    originalVerse: '六合卦上下爻位相合，传统多象联结、协商与延续；利于撮合合作与稳步推进，若问脱身止损则须防牵连拖延。',
    generalMeaning: '六爻两两相合，利于缔结关系、谈判撮合与稳步推进，但遇到希望快速抽身之事反主牵绊。',
  },
  反吟: {
    key: 'fan_yin',
    trigger: '卦遇反吟',
    book: '增删卜易',
    chapter: '反吟伏吟章',
    originalVerse: '卦遇反吟多指卦象或爻支反复冲克，传统提示事务推进易出现来回拉扯或二次调整，宜预留备选方案。',
    generalMeaning: '本卦与变卦干支冲克反复，代表推进中易有来回折腾，宜分阶段复核。',
  },
  伏吟: {
    key: 'fu_yin',
    trigger: '卦遇伏吟',
    book: '增删卜易',
    chapter: '反吟伏吟章',
    originalVerse: '卦遇伏吟指本变卦爻支重逢停滞，传统多象局面胶着、推进偏慢，宜保持耐心并观察外部转机节点。',
    generalMeaning: '本变卦爻支重逢不动或同支相吟，说明局势偏闷局卡顿，宜耐心等待条件成熟。',
  },
};

const ZENGSHAN_VOL2_URL = 'https://zh.wikisource.org/wiki/增刪卜易/卷二';
const HUANGJINC_URL = 'https://zh.wikisource.org/wiki/黃金策';

export function selectLiuyaoClassics({
  movingCount,
  hasFuShen,
  category,
  changeTypes,
  isSixClash,
  isSixHarmony,
  fanFuYin,
  originalHexagram,
  changedHexagram,
  hasVoid,
  voidStatus,
  hasMonthBreak,
  monthBreakRescued,
  hasTabooClash,
  tabooMitigation,
  schools,
  zhouyiEdition,
  yilinEntries,
}: {
  movingCount?: number;
  hasFuShen?: boolean;
  category?: string;
  changeTypes?: readonly string[];
  isSixClash?: boolean;
  isSixHarmony?: boolean;
  fanFuYin?: string;
  originalHexagram?: string;
  changedHexagram?: string;
  hasVoid?: boolean;
  voidStatus?: string;
  hasMonthBreak?: boolean;
  monthBreakRescued?: boolean;
  hasTabooClash?: boolean;
  tabooMitigation?: string;
  schools?: readonly string[];
  zhouyiEdition?: ZhouyiEdition;
  yilinEntries?: readonly string[];
} = {}): ClassicExcerpt[] {
  const results: ClassicExcerpt[] = [];
  const schoolLabel = schools?.length ? schools.join(' / ') : '京房纳甲 / 《增删卜易》《黄金策》通论';

  if (category) {
    const normalized = CATEGORY_ALIASES[category.trim()];
    const matched = CANONICAL_LIUYAO_CATEGORIES.find(
      (c) => c.category === (normalized ?? category.trim()),
    );
    if (matched) {
      results.push({
        book: matched.book,
        chapter: matched.chapter,
        title: matched.title,
        quote: matched.verse,
        textType: 'paraphrase',
        edition: '《黄金策》分类取用规则编者释义（非逐字原文）',
        school: schoolLabel,
        explanation: matched.explanation,
        condition: matched.title.replace('黄金策 · ', ''),
        verificationNote: '本段为编者对《黄金策》分类取用要旨的平实释义，非古籍逐字原文；实断须以本卦用神旺衰与反证为准。',
        provenance: {
          status: 'editorial',
          edition: '《黄金策》分类取用规则编者释义（非逐字原文）',
          note: '分类占断诸篇原典逐字版本未逐条校勘，本条仅提供平实释义。',
        },
      });
    }
  }

  // 若调用方传入了实际动变列表，则精确只匹配本卦真正出现的动变规则（避免张冠李戴）
  if (changeTypes !== undefined) {
    const joined = changeTypes.join(' ');
    for (const rule of CANONICAL_LIUYAO_MOVEMENT_CHANGES) {
      const token = rule.trigger.replace(/^动化/, '');
      if (joined.includes(token)) {
        results.push({
          book: rule.book,
          chapter: rule.chapter,
          title: rule.trigger,
          quote: rule.originalVerse,
          textType: 'paraphrase',
          edition: `《${rule.book}》动变规则编者释义（非逐字原文）`,
          school: schoolLabel,
          explanation: rule.generalMeaning,
          condition: `本卦命中${rule.trigger}`,
          verificationNote: '本段为动变进退/回头生克编者释义概括，非原典逐字原文。',
          provenance: {
            status: 'editorial',
            edition: `《${rule.book}》动变规则编者释义（非逐字原文）`,
            note: '非古籍逐字直引，仅概括传统动变规则。',
          },
        });
      }
    }
  } else if (typeof movingCount === 'number' && movingCount > 0) {
    for (const rule of CANONICAL_LIUYAO_MOVEMENT_CHANGES) {
      results.push({
        book: rule.book,
        chapter: rule.chapter,
        title: rule.trigger,
        quote: rule.originalVerse,
        textType: 'paraphrase',
        edition: `《${rule.book}》动变规则编者释义（非逐字原文）`,
        school: schoolLabel,
        explanation: rule.generalMeaning,
        condition: `共 ${movingCount} 爻发动`,
        verificationNote: '本段为动变规则编者释义概括，非原典逐字原文。',
        provenance: {
          status: 'editorial',
          edition: `《${rule.book}》动变规则编者释义（非逐字原文）`,
          note: '非古籍逐字直引，仅概括传统动变规则。',
        },
      });
    }
  }

  // 经核实原典直引：仅在本卦实际命中对应条件时注入
  if (hasVoid) {
    const edition =
      `清·野鹤老人著、李我平辑《增删卜易·卷二·旬空章第二十六》（维基文库公开转录本 ${ZENGSHAN_VOL2_URL}，简体转写未逐字校勘刻本）`;
    results.push({
      book: '增删卜易',
      chapter: '卷二·旬空章',
      title: '真空与假空辨析',
      quote: '旺不为空，动不为空，有日建动爻生扶者不为空，动而化空、伏而旺相皆不为空。月破为空，有卦不动为空，伏而被克为空，真空为空。',
      textType: 'verbatim',
      edition,
      school: schoolLabel,
      variantNote: '维基文库公开转录本作「有卦不动为空」，故宫藏本、锦章书局本等善本多作「有气不动为空」或「无气不动为空」；《卜筮正宗》《火珠林》对「动不为空」「化空」在近占与远占中的轻重细分略有差异。',
      explanation: '旬空须辨真假：得月日旺相、明动暗动或动爻生扶者为假空，出空填实仍有用；休囚死绝、月破兼空或受克无救者近真空。',
      condition: `本卦命中旬空${voidStatus ? `（当前核验：${voidStatus}）` : ''}`,
      counterCondition: voidStatus?.includes('真空')
        ? '当前主轴/用神命中真空反证，不得径按出空即成吉断'
        : voidStatus?.includes('假空')
          ? '当前虽属假空，但出空填实或冲实前仍存阶段性虚耗与延迟'
          : undefined,
      provenance: {
        status: 'verified',
        sourceUrl: ZENGSHAN_VOL2_URL,
        edition,
      },
    });
  }

  if (hasMonthBreak) {
    const edition =
      `清·野鹤老人著、李我平辑《增删卜易·卷二·月破章第二十七》（维基文库公开转录本 ${ZENGSHAN_VOL2_URL}，简体转写未逐字校勘刻本）`;
    results.push({
      book: '增删卜易',
      chapter: '卷二·月破章',
      title: '月破与日辰动爻救应',
      quote: '既动则有祸福之基，目下虽破，出月则不破，今日虽破，实破之日则不破，合之日则不破。',
      textType: 'verbatim',
      edition,
      school: schoolLabel,
      variantNote: '古法有视月破全无用者，《增删卜易》明辨月破得日辰动爻生合或出月填合则有救；静爻月破再逢日冲作日破不作暗动。',
      explanation: '月破并非一概绝望，须核查是否得日辰、动爻生合救应，以及是否兼逢旬空或动化回头克。',
      condition: `本卦命中月破（${monthBreakRescued ? '有日辰或动爻生合救应' : '未见日辰动爻生合救应'}）`,
      counterCondition: monthBreakRescued
        ? '虽有生合救应，目下仍带月破波折，须待逢合或出月填实'
        : '无日辰动爻生合救应，目下月破反证较重，不宜乐观速断',
      provenance: {
        status: 'verified',
        sourceUrl: ZENGSHAN_VOL2_URL,
        edition,
      },
    });
  }

  if (hasTabooClash) {
    const edition =
      `旧题明·刘伯温《黄金策·总断千金赋》（维基文库公开转录本 ${HUANGJINC_URL}，简体转写未逐字校勘刻本）`;
    results.push({
      book: '黄金策',
      chapter: '总断千金赋',
      title: '日月主宰与原忌制化',
      quote: '日辰为六爻之主宰，喜其灭项以安刘；月建乃万卦之提纲，岂可助桀而为虐。',
      textType: 'verbatim',
      edition,
      school: schoolLabel,
      variantNote: '维基文库《黄金策》（《卜筮正宗》所载）作「万卦之提纲」，《增删卜易·卷四》所引传本亦作「万卜之提纲」。',
      explanation: '忌神发动克用神时，须以月建日辰及动变核验：日辰动爻能制忌神或原神同动贪生忘克则有救；月日反助忌神则克害加重。',
      condition: '本卦命中忌神明动/暗动克制用神',
      counterCondition: tabooMitigation || '未见原神同动通关或忌神自损，须明确说明忌神克用风险',
      provenance: {
        status: 'verified',
        sourceUrl: HUANGJINC_URL,
        edition,
      },
    });
  }

  if (isSixClash) {
    const r = CANONICAL_LIUYAO_STRUCTURE_RULES['六冲卦']!;
    results.push({
      book: r.book,
      chapter: r.chapter,
      title: r.trigger,
      quote: r.originalVerse,
      textType: 'paraphrase',
      edition: '《黄金策·千金赋》六冲规则编者释义（非逐字原文）',
      school: schoolLabel,
      explanation: r.generalMeaning,
      condition: '主卦或变卦六冲',
      counterCondition: '久谋、合作、婚恋等图稳之事逢六冲主散；解纷、脱困等短周期事项反利快速厘清',
      verificationNote: '本段为六冲规则编者释义概括，非原典逐字原文。',
      provenance: {
        status: 'editorial',
        edition: '《黄金策·千金赋》六冲规则编者释义（非逐字原文）',
        note: '非古籍逐字直引，仅概括六冲结构规则。',
      },
    });
  }
  if (isSixHarmony) {
    const r = CANONICAL_LIUYAO_STRUCTURE_RULES['六合卦']!;
    results.push({
      book: r.book,
      chapter: r.chapter,
      title: r.trigger,
      quote: r.originalVerse,
      textType: 'paraphrase',
      edition: '《黄金策·千金赋》六合规则编者释义（非逐字原文）',
      school: schoolLabel,
      explanation: r.generalMeaning,
      condition: '主卦或变卦六合',
      counterCondition: '若占解约、止损、脱身之事，逢六合反主牵连难断',
      verificationNote: '本段为六合规则编者释义概括，非原典逐字原文。',
      provenance: {
        status: 'editorial',
        edition: '《黄金策·千金赋》六合规则编者释义（非逐字原文）',
        note: '非古籍逐字直引，仅概括六合结构规则。',
      },
    });
  }
  if (fanFuYin?.includes('反吟')) {
    const r = CANONICAL_LIUYAO_STRUCTURE_RULES['反吟']!;
    results.push({
      book: r.book,
      chapter: r.chapter,
      title: r.trigger,
      quote: r.originalVerse,
      textType: 'paraphrase',
      edition: '《增删卜易·反吟伏吟章》规则编者释义（非逐字原文）',
      school: schoolLabel,
      explanation: r.generalMeaning,
      condition: '卦象反吟',
      counterCondition: '《增删卜易·反吟伏吟章》注明：若用神旺相不变冲克者，虽则反复，事亦必成；不可一见反吟即断全败',
      verificationNote: '本段为反吟规则编者释义概括，非原典逐字原文。',
      provenance: {
        status: 'editorial',
        edition: '《增删卜易·反吟伏吟章》规则编者释义（非逐字原文）',
        note: '非古籍逐字直引，仅概括反吟结构规则。',
      },
    });
  }
  if (fanFuYin?.includes('伏吟')) {
    const r = CANONICAL_LIUYAO_STRUCTURE_RULES['伏吟']!;
    results.push({
      book: r.book,
      chapter: r.chapter,
      title: r.trigger,
      quote: r.originalVerse,
      textType: 'paraphrase',
      edition: '《增删卜易·反吟伏吟章》规则编者释义（非逐字原文）',
      school: schoolLabel,
      explanation: r.generalMeaning,
      condition: '卦象伏吟',
      counterCondition: '《增删卜易·反吟伏吟章》注明：若用神旺相、得日月动爻生扶或逢冲开，事虽淹迟终有可成之期',
      verificationNote: '本段为伏吟规则编者释义概括，非原典逐字原文。',
      provenance: {
        status: 'editorial',
        edition: '《增删卜易·反吟伏吟章》规则编者释义（非逐字原文）',
        note: '非古籍逐字直引，仅概括伏吟结构规则。',
      },
    });
  }
  if (hasFuShen) {
    const edition =
      `旧题明·刘伯温《黄金策·总断千金赋》（维基文库公开转录本 ${HUANGJINC_URL}，简体转写未逐字校勘刻本）`;
    results.push({
      book: '黄金策',
      chapter: '总断千金赋',
      title: '飞伏神藏透（空下伏神）',
      quote: '空下伏神，易于引拔；制中弱主，难以维持。',
      textType: 'verbatim',
      edition,
      school: schoolLabel,
      explanation: '本卦缺用神而取伏神时，最喜飞神生伏、飞神旬空月破受冲利于引拔透出；若飞神克伏且伏神休囚空破，则难以出伏成用。',
      condition: '本卦带伏神',
      counterCondition: '《增删卜易·飞伏神章》注明：用神旺相遇空，出空则出；若飞神临破、绝、休囚或入墓，伏神亦易引拔透出，非一概闭塞',
      provenance: {
        status: 'verified',
        sourceUrl: HUANGJINC_URL,
        edition,
      },
    });
  }

  const yilinExcerpt = selectYilinClassic({
    baseHexagram: originalHexagram,
    targetHexagram: changedHexagram,
    entries: yilinEntries,
  });
  if (yilinExcerpt) {
    results.push(yilinExcerpt);
  }

  results.push(
    ...selectZhouyiWingClassics({
      originalHexagram,
      changedHexagram,
      movingCount,
      edition: zhouyiEdition,
    }),
  );

  return dedupeExcerpts(results);
}
