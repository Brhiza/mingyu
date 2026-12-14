// 爻线从初爻到三爻，自下而上。
export const trigrams: Record<number, { name: string; symbol: string; nature: string; element: string; lines: number[] }> = {
  1: { name: '乾', symbol: '☰', nature: '天', element: '金', lines: [1, 1, 1] },
  2: { name: '兑', symbol: '☱', nature: '泽', element: '金', lines: [1, 1, 0] },
  3: { name: '离', symbol: '☲', nature: '火', element: '火', lines: [1, 0, 1] },
  4: { name: '震', symbol: '☳', nature: '雷', element: '木', lines: [1, 0, 0] },
  5: { name: '巽', symbol: '☴', nature: '风', element: '木', lines: [0, 1, 1] },
  6: { name: '坎', symbol: '☵', nature: '水', element: '水', lines: [0, 1, 0] },
  7: { name: '艮', symbol: '☶', nature: '山', element: '土', lines: [0, 0, 1] },
  8: { name: '坤', symbol: '☷', nature: '地', element: '土', lines: [0, 0, 0] },
};

const trigramsByLines = new Map(Object.entries(trigrams).map(([index, trigram]) => [
  trigram.lines.join(''), { index: Number(index), trigram },
]));

export function findTrigramByBottomUpLines(lines: readonly number[]) {
  return trigramsByLines.get(lines.join(''));
}

export const TRIGRAM_ELEMENTS: Readonly<Record<string, string>> = Object.fromEntries(
  Object.values(trigrams).map((t) => [t.name, t.element]),
);

/** 后天八卦（洛书九宫数：坎1、坤2、震3、巽4、乾6、兑7、艮8、离9）。 */
export const HOUTIAN_TRIGRAM_NUMBERS: Readonly<Record<string, number>> = {
  坎: 1, 坤: 2, 震: 3, 巽: 4, 乾: 6, 兑: 7, 艮: 8, 离: 9,
};

/** 八卦纳甲天干映射（京房纳甲法：乾纳甲壬，坤纳乙癸，艮纳丙，兑纳丁，坎纳戊，离纳己，震纳庚，巽纳辛）。 */
export const TRIGRAM_NAJIA_STEMS: Readonly<Record<string, readonly string[]>> = {
  乾: ['甲', '壬'], 坤: ['乙', '癸'], 艮: ['丙'], 兑: ['丁'],
  坎: ['戊'], 离: ['己'], 震: ['庚'], 巽: ['辛'],
};
