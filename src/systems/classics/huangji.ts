import type { ClassicExcerpt, ClassicTextType } from './types';

export const HUANGJI_SUOYIN_URL =
  'https://www.shidianguji.com/zh/book/SK1574/chapter/1l9mfbfej5tm0';
export const HUANGJI_WAIPAN_VOL14_URL =
  'https://zh.wikisource.org/wiki/%E7%9A%87%E6%9E%81%E7%BB%8F%E4%B8%96%E4%B9%A6_(%E5%9B%9B%E5%BA%AB%E5%85%A8%E6%9B%B8%E6%9C%AC)/%E5%8D%B7%E5%8D%81%E5%9B%9B';

export const HUANGJI_SUOYIN_EDITION =
  '宋·张行成《皇极经世索隐·经世观物总要》（文渊阁四库全书本，识典古籍 SK1574，繁体底本简体转写） https://www.shidianguji.com/zh/book/SK1574/chapter/1l9mfbfej5tm0';
export const HUANGJI_WAIPAN_VOL14_EDITION =
  '宋·邵雍《皇极经世书（四库全书本）·卷十四·观物外篇下》（维基文库公开转录本，简体转写未逐字校勘刻本）';

export type HuangjiCycleClassic = {
  cycleType: string;
  name: string;
  sourceBook: string;
  verse: string;
  principle: string;
  modernAdvice: string;
  textType: ClassicTextType;
  edition: string;
  sourceUrl?: string;
  variantNote?: string;
  counterCondition: string;
};

function splitSourceBook(sourceBook: string): { book: string; chapter?: string } {
  const cleaned = sourceBook.replace(/[《》]/gu, '');
  const idx = cleaned.indexOf('·');
  if (idx === -1) return { book: cleaned };
  return { book: cleaned.slice(0, idx), chapter: cleaned.slice(idx + 1) };
}

/** 核对自张行成《皇极经世索隐·经世观物总要》（SK1574）与《皇极经世书·卷十四》的周期与二至二分短引。 */
const CANONICAL_HUANGJI_CYCLE_CLASSICS: Record<string, HuangjiCycleClassic> = {
  元: {
    cycleType: '元',
    name: '元 · 十二万九千六百年',
    sourceBook: '《皇极经世索隐·经世观物总要》',
    verse: '总一元有十二会、三百六十运、四千三百二十世。',
    principle: '一元由十二会组成，合三百六十运、四千三百二十世，共十二万九千六百年。',
    modernAdvice: '结合所取纪元，定位当前会、运、世在一元中的层次。',
    textType: 'verbatim',
    edition: HUANGJI_SUOYIN_EDITION,
    variantNote: '《皇极经世索隐》同段正文亦作「日为元，一甲主一元……得三百六十运而为一元」；实际纪年坐标随纪元锚点不同而整体平移。',
    counterCondition: '一元之数为经世推步大纲；通行 1984 锚点（前 67017 年）与唐尧甲辰（前 2357 年）存在约 60 年差异，更换纪元将改写全部位置。',
  },
  会: {
    cycleType: '会',
    name: '会 · 一万零八百年',
    sourceBook: '《皇极经世索隐·经世观物总要》',
    verse: '月为会，自子至亥分十二会。星为运，自甲至癸凡三周，得三十运，为一会。',
    principle: '一会包含三十运，合一万零八百年；十二会以十二地支依次命名。',
    modernAdvice: '先辨所处会次及其起止，再阅读会内的运、世位置。',
    textType: 'verbatim',
    edition: HUANGJI_SUOYIN_EDITION,
    counterCondition: '会级坐标属宏观周期参照，当前是否行入午会第十一或第十二运依所采锚点而异，不可离开纪元单断。',
  },
  运: {
    cycleType: '运',
    name: '运 · 三百六十年',
    sourceBook: '《皇极经世索隐·经世观物总要》',
    verse: '辰为世，自子至亥一周得十二世为一运。',
    principle: '一运包含十二世，每世三十年，合三百六十年。',
    modernAdvice: '把当前世次放回所属运的起止范围，比较前后周期位置。',
    textType: 'verbatim',
    edition: HUANGJI_SUOYIN_EDITION,
    counterCondition: '运之经纬仅界定三百六十年宏观阶段，仍须结合十年卦、值年卦及具体所问事件背景综合解读。',
  },
  世: {
    cycleType: '世',
    name: '世 · 三十年',
    sourceBook: '《皇极经世索隐·经世观物总要》',
    verse: '三十年为一世，则一运得三百六十年，一会得一万八百年，一元得一十二万九千六百年。',
    principle: '世是三十年的计数层级；十二世积为一运。',
    modernAdvice: '结合本世起止年，辨明目标年在三十年周期中的位置。',
    textType: 'verbatim',
    edition: HUANGJI_SUOYIN_EDITION,
    counterCondition: '三十年一世仅反映宏观世运节奏，不能直接取代具体年度或个人日常条件分析。',
  },
  年: {
    cycleType: '年',
    name: '年 · 经世层次',
    sourceBook: '《皇极经世索隐·经世观物总要》',
    verse: '会之用至年，故以会经运，始书年。',
    principle: '原文说明经世记年与会、运层次的关系。',
    modernAdvice: '阅读值年卦时，结合本次所取年序和上层周期共同理解。',
    textType: 'verbatim',
    edition: HUANGJI_SUOYIN_EDITION,
    counterCondition: '此句仅论经世编年层级；自定义整数纪元（coordinate）模式不含通行值年卦，年卦顺行推演不适用于该模式。',
  },
};

const SUPPLEMENTAL_HUANGJI_CLASSICS: Record<string, HuangjiCycleClassic> = {
  观物外篇: {
    cycleType: '观物外篇',
    name: '冬至阴极与二至二分象数',
    sourceBook: '《皇极经世书·卷十四·观物外篇下》',
    verse: '冬至之子，中阴之极；春分之卯，中阳之中；夏至之午，中阳之极；秋分之酉，中阴之中。',
    principle: '阐明冬至起年界及二至二分阴阳消长枢纽。',
    modernAdvice: '对照交节与子半划分，分清气化节律界限与钟表时段口径。',
    textType: 'verbatim',
    edition: HUANGJI_WAIPAN_VOL14_EDITION,
    sourceUrl: HUANGJI_WAIPAN_VOL14_URL,
    counterCondition: '外篇系门人张崏记述之象数原理；年月日时直卦尚参《皇极经世书绪言》平分十五日映射与子半时段，与实测节气长度有别。',
  },
};

export const HUANGJI_CYCLE_CLASSICS: Record<string, HuangjiCycleClassic> = structuredClone(
  CANONICAL_HUANGJI_CYCLE_CLASSICS,
);

export function getHuangjiCycleClassic(cycle: string): HuangjiCycleClassic | undefined {
  if (typeof cycle !== 'string') return undefined;
  if (Object.hasOwn(CANONICAL_HUANGJI_CYCLE_CLASSICS, cycle)) {
    return { ...CANONICAL_HUANGJI_CYCLE_CLASSICS[cycle] };
  }
  if (Object.hasOwn(SUPPLEMENTAL_HUANGJI_CLASSICS, cycle)) {
    return { ...SUPPLEMENTAL_HUANGJI_CLASSICS[cycle] };
  }
  return undefined;
}

function toHuangjiExcerpt(entry: HuangjiCycleClassic): ClassicExcerpt {
  const { book, chapter } = splitSourceBook(entry.sourceBook);
  const url = entry.sourceUrl ?? HUANGJI_SUOYIN_URL;
  const provEdition = entry.sourceUrl
    ? entry.edition
    : '宋·张行成《皇极经世索隐·经世观物总要》（文渊阁四库全书本，识典古籍 SK1574，繁体底本简体转写）';
  return {
    book,
    chapter,
    title: entry.name,
    quote: entry.verse,
    textType: entry.textType,
    edition: entry.edition,
    school: '皇极经世（元会运世 / 先天圆图体系）',
    provenance: {
      status: 'verified',
      edition: provEdition,
      sourceUrl: url,
    },
    variantNote: entry.variantNote,
    explanation: `${entry.principle} ${entry.modernAdvice}`,
    condition: `皇极周期为${entry.cycleType}`,
    counterCondition: entry.counterCondition,
  };
}

/**
 * 按皇极经世周期层级筛选典籍片段；未传入周期时返回全部五个层级。
 */
export function selectHuangjiClassics(cycles?: readonly string[]): ClassicExcerpt[] {
  const targets =
    cycles && cycles.length > 0 ? cycles : Object.keys(CANONICAL_HUANGJI_CYCLE_CLASSICS);
  const seen = new Set<string>();
  const excerpts: ClassicExcerpt[] = [];

  for (const cycle of targets) {
    const trimmed = cycle.trim();
    const entry = getHuangjiCycleClassic(trimmed);
    if (!entry || seen.has(entry.cycleType)) continue;
    seen.add(entry.cycleType);
    excerpts.push(toHuangjiExcerpt(entry));
  }

  return excerpts;
}
