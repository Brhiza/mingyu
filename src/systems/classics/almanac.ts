import type { ClassicExcerpt } from './types';

export type AlmanacOfficerClassic = {
  officer: string;
  order: number;
  auspice: '传统偏宜' | '传统中平' | '传统偏慎';
  sourceBook: string;
  /** 传统择日方法释义（非古籍原文） */
  verse: string;
  suitable: string[];
  taboo: string[];
};

export const XIEJI_VOL4_WIKISOURCE_URL =
  'https://zh.wikisource.org/zh-hans/%E6%AC%BD%E5%AE%9A%E5%8D%94%E7%B4%80%E8%BE%A8%E6%96%B9%E6%9B%B8_%28%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC%29/%E5%8D%B704';
const XIEJI_VOL3_WIKISOURCE_URL =
  'https://zh.wikisource.org/zh-hans/%E6%AC%BD%E5%AE%9A%E5%8D%94%E7%B4%80%E8%BE%A8%E6%96%B9%E6%9B%B8_%28%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC%29/%E5%8D%B703';
const XIEJI_VOL5_WIKISOURCE_URL =
  'https://zh.wikisource.org/zh-hans/%E6%AC%BD%E5%AE%9A%E5%8D%94%E7%B4%80%E8%BE%A8%E6%96%B9%E6%9B%B8_%28%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC%29/%E5%8D%B705';
const XIEJI_VOL33_WIKISOURCE_URL =
  'https://zh.wikisource.org/zh-hans/%E6%AC%BD%E5%AE%9A%E5%8D%94%E7%B4%80%E8%BE%A8%E6%96%B9%E6%9B%B8_%28%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC%29/%E5%8D%B733';
const XIEJI_VOL4_EDITION =
  `清·允禄等撰《钦定协纪辨方书（四库全书本）·卷四·义例二·建除十二神》（维基文库公开转录本 ${XIEJI_VOL4_WIKISOURCE_URL}，简体转写未逐字校勘刻本）`;
const XIEJI_VOL3_EDITION =
  `清·允禄等撰《钦定协纪辨方书（四库全书本）·卷三·义例一》（维基文库公开转录本，简体转写未逐字校勘刻本）`;
const XIEJI_VOL5_EDITION =
  `清·允禄等撰《钦定协纪辨方书（四库全书本）·卷五·义例三》（维基文库公开转录本，简体转写未逐字校勘刻本）`;
const XIEJI_VOL33_EDITION =
  `清·允禄等撰《钦定协纪辨方书（四库全书本）·卷三十三·利用一》（维基文库公开转录本，简体转写未逐字校勘刻本）`;
const ALMANAC_EDITORIAL_EDITION =
  '传统历注建除十二神方法释义整理（非古籍原文，原典逐字出处未校定）';

/**
 * 传统建除十二神方法释义（编者释义，非《协纪辨方书》原文）。
 * 已移除所有后世现代七言押韵口诀与未经核实的伪托卷次归属；
 * 仅作传统择日符号体系说明，不承诺现实吉凶，亦不替代专业医疗或安全决策。
 */
const CANONICAL_ALMANAC_OFFICER_CLASSICS: Record<string, AlmanacOfficerClassic> = {
  建: {
    officer: '建日',
    order: 1,
    auspice: '传统偏宜',
    sourceBook: '传统历注·建除十二神',
    verse: '建为月建当值之辰，传统历注取“建始立端”之意，常用于启动与筹划类事项参考，须兼核当日冲煞。',
    suitable: ['出行', '上任', '筹划启动'],
    taboo: ['动土破土', '开仓'],
  },
  除: {
    officer: '除日',
    order: 2,
    auspice: '传统偏宜',
    sourceBook: '传统历注·建除十二神',
    verse: '除取“除旧布新”之义，传统历注偏向清理整顿与扫除旧务参考；涉及健康医疗须以现代医嘱为准。',
    suitable: ['扫舍', '清理整顿', '沐浴'],
    taboo: ['嫁娶', '开市'],
  },
  满: {
    officer: '满日',
    order: 3,
    auspice: '传统偏宜',
    sourceBook: '传统历注·建除十二神',
    verse: '满取丰盈圆满之意，古注亦提示“满则必溢”，传统多用于庆贺、交易立券参考，仍须审度分寸。',
    suitable: ['开市', '交易', '立券', '纳畜'],
    taboo: ['动土', '求医服药'],
  },
  平: {
    officer: '平日',
    order: 4,
    auspice: '传统中平',
    sourceBook: '传统历注·建除十二神',
    verse: '平取平整均衡之象，传统历注偏向日常修整与常规事务参考，不作大起大落之象论。',
    suitable: ['修路', '涂抹', '日常整理'],
    taboo: ['祈福', '嫁娶'],
  },
  定: {
    officer: '定日',
    order: 5,
    auspice: '传统偏宜',
    sourceBook: '传统历注·建除十二神',
    verse: '定取安定、确定之义，传统多归入签约订盟与日常安顿类参考，忌与岁破月破同日混论。',
    suitable: ['纳采', '订盟', '安床', '开市'],
    taboo: ['诉讼', '出师'],
  },
  执: {
    officer: '执日',
    order: 6,
    auspice: '传统偏宜',
    sourceBook: '传统历注·建除十二神',
    verse: '执取执守、维系之义，传统偏向守成、建制与签约执行类参考，不偏于大举迁移变动。',
    suitable: ['祭祀', '立券', '守成建制'],
    taboo: ['搬迁', '出财'],
  },
  破: {
    officer: '破日',
    order: 7,
    auspice: '传统偏慎',
    sourceBook: '传统历注·建除十二神',
    verse: '破为与月建相冲之辰，传统历注以“冲破拆解”取象，一般归为重大喜庆审慎日，仅作拆除清理参考。',
    suitable: ['破屋', '拆卸', '清理旧物'],
    taboo: ['开张', '嫁娶', '出行', '签约'],
  },
  危: {
    officer: '危日',
    order: 8,
    auspice: '传统中平',
    sourceBook: '传统历注·建除十二神',
    verse: '危取高处临险、须加审慎之义，传统历注提示循规谨慎，不宜贸然涉险，不可作宿命凶断。',
    suitable: ['安床', '祭祀', '审慎筹备'],
    taboo: ['登高履险', '涉水冒险'],
  },
  成: {
    officer: '成日',
    order: 9,
    auspice: '传统偏宜',
    sourceBook: '传统历注·建除十二神',
    verse: '成取成就、落成之义，传统多归入开业、入学、签约等常规事项参考，须一并核对同日神煞冲突。',
    suitable: ['开业', '嫁娶', '入学', '签约', '出行'],
    taboo: ['诉讼', '动土开池'],
  },
  收: {
    officer: '收日',
    order: 10,
    auspice: '传统偏宜',
    sourceBook: '传统历注·建除十二神',
    verse: '收取收敛、纳藏之义，传统偏向收纳整理、归档盘点与日常交易参考，不偏于铺张扩张。',
    suitable: ['开仓', '收纳盘点', '交易'],
    taboo: ['出行', '放债'],
  },
  开: {
    officer: '开日',
    order: 11,
    auspice: '传统偏宜',
    sourceBook: '传统历注·建除十二神',
    verse: '开取开通、开启之义，传统常归入开市、开工、出行等开启类事项参考，仍须核对参与人冲克与时辰限制。',
    suitable: ['开市', '开工', '出行', '嫁娶'],
    taboo: ['破土', '安葬'],
  },
  闭: {
    officer: '闭日',
    order: 12,
    auspice: '传统偏慎',
    sourceBook: '传统历注·建除十二神',
    verse: '闭取闭藏、收束之义，传统偏向修补围护、整理内务参考，一般不归入公开扩张类事项。',
    suitable: ['修补仓廪', '补垣', '筑堤', '内务整理'],
    taboo: ['开张', '出行', '嫁娶'],
  },
};

export const ALMANAC_OFFICER_CLASSICS: Record<string, AlmanacOfficerClassic> = structuredClone(
  CANONICAL_ALMANAC_OFFICER_CLASSICS,
);

export function getAlmanacOfficerClassic(officer: string): AlmanacOfficerClassic | undefined {
  if (!officer) return undefined;
  const clean = officer.replace(/[日值神]/gu, '').slice(0, 1);
  const key = [clean, officer].find((value) =>
    Object.hasOwn(CANONICAL_ALMANAC_OFFICER_CLASSICS, value),
  );
  return key === undefined ? undefined : structuredClone(CANONICAL_ALMANAC_OFFICER_CLASSICS[key]);
}

export interface AlmanacClassicsContext {
  schools?: readonly string[];
  scopeNote?: string;
  gods?: readonly string[];
}

/**
 * 按建除十二神值日名称筛选匹配的《钦定协纪辨方书·卷四》建除总论节录与编者方法释义。
 */
export function selectAlmanacClassics(
  officers: readonly string[],
  context?: AlmanacClassicsContext,
): ClassicExcerpt[] {
  const seen = new Set<string>();
  const matchedEntries: AlmanacOfficerClassic[] = [];
  const schoolText = context?.schools?.length
    ? `择日建除十二神（当前口径：${context.schools.join('、')}）`
    : '择日通书/建除十二神';

  for (const officer of officers) {
    const entry = getAlmanacOfficerClassic(officer);
    if (!entry || seen.has(entry.officer)) continue;
    seen.add(entry.officer);
    matchedEntries.push(entry);
  }

  if (matchedEntries.length === 0) {
    return [];
  }

  const excerpts: ClassicExcerpt[] = [
    {
      book: '钦定协纪辨方书',
      chapter: '卷四·义例二·建除十二神',
      title: '建除总义',
      quote: '按建者一月之主，故从建起义，而参伍于十二辰，古之所谓建除家言也。建次为除，除旧布新，月之相气也。',
      textType: 'verbatim',
      provenance: {
        status: 'verified',
        sourceUrl: XIEJI_VOL4_WIKISOURCE_URL,
        edition: XIEJI_VOL4_EDITION,
      },
      edition: XIEJI_VOL4_EDITION,
      school: schoolText,
      explanation: '此段为传统历法对建除十二神以月建为纲顺排十二辰的体例说明，属于传统术数方法源流，不承诺现实吉凶结果。',
      condition: context?.scopeNote
        ? `${context.scopeNote}涉及建除值日（${matchedEntries.map((e) => e.officer).join('、')}）`
        : `建除十二神值日（${matchedEntries.map((e) => e.officer).join('、')}）`,
      counterCondition: '建除仅属历注维度之一，须与当日岁破/月破、神煞宜忌冲突、四离四绝及参与人冲克一并核对；医疗、财务及安全决策须以现实专业意见为准。',
    },
  ];

  for (const entry of matchedEntries) {
    excerpts.push({
      book: '传统历注',
      chapter: '建除十二神方法释义',
      title: `${entry.officer}（${entry.auspice}）`,
      quote: entry.verse,
      textType: 'paraphrase',
      provenance: {
        status: 'editorial',
        edition: ALMANAC_EDITORIAL_EDITION,
        note: '原典逐字出处未校定，此处为现代编者对传统择日符号体例的释义（非古籍原文），不承诺现实吉凶。',
      },
      edition: ALMANAC_EDITORIAL_EDITION,
      school: schoolText,
      explanation: `传统参考项：${entry.suitable.join('、')}；传统偏慎项：${entry.taboo.join('、')}。`,
      condition: context?.scopeNote
        ? `${context.scopeNote}值${entry.officer}`
        : `建除十二神值${entry.officer}`,
      counterCondition: '建除值日须与当日岁破/月破、神煞宜忌冲突、四离四绝、交节时刻及参与人年日支冲克合参，不可单凭建除名定吉凶。',
    });
  }

  if (context?.gods?.length) {
    const godSet = new Set(context.gods);
    excerpts.push({
      book: '钦定协纪辨方书',
      chapter: '卷三十三·利用一·选择要论',
      title: '选择体用总纲',
      quote: '选择之道，有体有用：龙山方向之一定者，体也；年月日时之无定者，用也。',
      textType: 'verbatim',
      provenance: {
        status: 'verified',
        sourceUrl: XIEJI_VOL33_WIKISOURCE_URL,
        edition: XIEJI_VOL33_EDITION,
      },
      edition: XIEJI_VOL33_EDITION,
      school: schoolText,
      explanation: '说明正统择吉重山向/主事与四柱年月日时的体用配合，不能脱离具体事项与参与人单论吉神名号。',
      condition: context.scopeNote ? `${context.scopeNote}（择吉体用原则）` : '黄历择吉体用总纲',
      counterCondition: '神煞名号仅示传统历注象意，岁破月破与具体禁忌仍需逐项比对，实际行程以安全合规为准。',
    });
    if (godSet.has('天德') || godSet.has('天德合')) {
      excerpts.push({
        book: '钦定协纪辨方书',
        chapter: '卷五·义例三·天德',
        title: '十二月天德取例',
        quote: '堪舆经曰：天德者，正月丁，二月坤，三月壬，四月辛，五月乾，六月甲，七月癸，八月艮，九月丙，十月乙，十一月巽，十二月庚。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          sourceUrl: XIEJI_VOL5_WIKISOURCE_URL,
          edition: XIEJI_VOL5_EDITION,
        },
        edition: XIEJI_VOL5_EDITION,
        school: schoolText,
        variantNote: '四库全书电子转录本“五月乾”偶作简体“干”，实即乾卦（亥宫）；二五八十一四仲月依坤乾艮巽四卦借支申亥寅巳起例。',
        explanation: '载明十二月天德在四孟四仲四季之起例规则，其中卯午酉子四仲月依八卦借支申亥寅巳计算。',
        condition: `${context.scopeNote ?? '所选日期'}命中天德或天德合`,
        counterCondition: '月令吉神“天德”须与大黄道十二值神同名之“天德（宝光）”严格区分，且逢岁破月破仍须避忌。',
      });
    }
    if (godSet.has('十恶大败')) {
      excerpts.push({
        book: '钦定协纪辨方书',
        chapter: '卷五·义例三·无禄日',
        title: '无禄日（十恶大败）正统口径',
        quote: '甲辰、乙巳、庚辰、辛巳、丙申、戊戌、丁亥、己丑、壬申、癸亥，此十日禄皆落空故云无禄。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          sourceUrl: XIEJI_VOL5_WIKISOURCE_URL,
          edition: XIEJI_VOL5_EDITION,
        },
        edition: XIEJI_VOL5_EDITION,
        school: schoolText,
        variantNote: '《钦定协纪辨方书·卷五》实引《御定星历考原》并辨正「惟随各年及本命避之，填实则不空」，与民间通书概忌十日口径不同。',
        explanation: '交代无禄日（十恶大败）的由来及其与岁命干支禄空与否的流派分歧。',
        condition: `${context.scopeNote ?? '所选日期'}命中十恶大败日柱`,
        counterCondition: '若年柱、月柱或太岁填实其禄，正统《协纪》不概作无禄避忌，输出须兼注通书与正统口径差异。',
      });
    }
    if (godSet.has('岁破')) {
      excerpts.push({
        book: '钦定协纪辨方书',
        chapter: '卷三·义例一·三煞',
        title: '三煞与岁冲方位',
        quote: '三煞者，三合五行当旺之冲，故有宜向不宜坐之说，如申子辰合水局，水旺于北方，南方其冲也，故三煞在南方巳午未，余仿此。',
        textType: 'verbatim',
        provenance: {
          status: 'verified',
          sourceUrl: XIEJI_VOL3_WIKISOURCE_URL,
          edition: XIEJI_VOL3_EDITION,
        },
        edition: XIEJI_VOL3_EDITION,
        school: schoolText,
        explanation: '说明年支三煞方位按三合旺方对冲确定，主修造动土方位避忌。',
        condition: `${context.scopeNote ?? '所选日期'}涉及岁破或年神煞方位`,
        counterCondition: '岁破、三煞主要司修造动土及坐山方位禁忌，日常出行或一般文书事务应结合具体事项宜忌与人支冲克权衡。',
      });
    }
  }

  return excerpts;
}
