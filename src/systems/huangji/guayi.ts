import { getHexagramByShortName, toBottomUpLines } from './hexagram';
import { HUANGJI_CIRCLE_HEXAGRAMS } from './standard';

const CARDINALS = ['乾', '坤', '坎', '离'] as const;
const FOUR_DIVISIONS = ['日', '月', '星', '辰'] as const;
const POSITIONS_PER_QI = 16;
const QI_COUNT = 24;
const LINES_PER_POSITION = 4;
const LINES_PER_SLOT = 6;
const REGULAR_POSITIONS = QI_COUNT * (POSITIONS_PER_QI - 1);

export const HUANGJI_GUAYI_SOURCES = [
  {
    title: '张行成《皇极经世索隐》卷下（四库全书本）',
    scope: '四象与正闰之数。十六位各十五正卦，合二百四十，通闰为二百五十六。四库本据《永乐大典》辑为二卷。',
    url: 'https://zh.wikisource.org/zh-hant/皇極經世索隱_(四庫全書本)/卷下',
  },
  {
    title: '朱彝尊《经义考》卷二百七十一·拟经四',
    scope: '邵子《皇极经世书》条引张行成说，四爻直一运，一元图载三百八十四运，二十四闰位散于二十四气首。同卷另将《索隐》著录为一卷并注未见。',
    url: 'https://zh.wikisource.org/wiki/經義考_(四庫全書本)/全覽10',
  },
  {
    title: '张行成《易通变》卷九',
    scope: '六十四卦各有四个中爻，以一爻为一位，合二百五十六。',
    url: 'https://www.shidianguji.com/book/SK1576/chapter/1lb3kgmkrmxwp',
  },
] as const;

export const HUANGJI_GUAYI_LIMITATION =
  '挂一图采用本项目的坐标配列：复起六十卦，各配四中爻；乾坤坎离各留四位，依次分配至二十四气首。会取首运，世按运内四爻各领三世，年取本运内三百六十序。起卦、定序属重建口径，图闰与公历闰日、农历闰月各有独立历法。';

const regularHexagrams = HUANGJI_CIRCLE_HEXAGRAMS;
const chartSlots = [...regularHexagrams, ...CARDINALS].flatMap((name) => {
  const lines = toBottomUpLines(getHexagramByShortName(name).binarySymbol);
  return FOUR_DIVISIONS.map((division, index) => ({
    hexagram: name,
    middleLine: index + 2,
    divisionIndex: index + 1,
    division,
    yinYang: lines[index + 1] === '1' ? '阳' as const : '阴' as const,
  }));
});

/** 一元图内的一基序。每气首为闰，其余十五位依正序推进。 */
export function locateHuangjiGuayiPosition(chartPosition: number) {
  if (!Number.isInteger(chartPosition) || chartPosition < 1 || chartPosition > 384) {
    throw new RangeError('挂一图位须为1至384。');
  }
  const offset = chartPosition - 1;
  // 挂一图内部二十四组的一基图序，与交节时刻无关。
  const qiIndex = Math.floor(offset / POSITIONS_PER_QI) + 1;
  const positionInQi = offset % POSITIONS_PER_QI;
  const isIntercalary = positionInQi === 0;
  const regularIndex = offset - qiIndex + 1;
  const lineOffset = isIntercalary
    ? REGULAR_POSITIONS * LINES_PER_POSITION + (qiIndex - 1) * LINES_PER_POSITION
    : (regularIndex - 1) * LINES_PER_POSITION;

  // 四爻直运，六爻成卦。以整数爻坐标衔接二者，允许一运跨两个挂一卦位。
  const lines = FOUR_DIVISIONS.map((_, index) => {
    const absoluteLine = lineOffset + index;
    const sequenceIndex = Math.floor(absoluteLine / LINES_PER_SLOT);
    return {
      sequence: sequenceIndex + 1,
      ...chartSlots[sequenceIndex],
      line: absoluteLine % LINES_PER_SLOT + 1,
      isIntercalary,
    };
  });
  return { chartPosition, qiIndex, regularIndex: isIntercalary ? null : regularIndex, isIntercalary, lines };
}

function locateRegularPosition(regularIndex: number) {
  const qiOffset = Math.floor((regularIndex - 1) / (POSITIONS_PER_QI - 1));
  return locateHuangjiGuayiPosition(regularIndex + qiOffset + 1);
}

/** 输入本元已过年数，年、会、运、世共用同一图坐标定义。 */
export function calculateHuangjiGuayi(offsetInYuan: number) {
  if (!Number.isInteger(offsetInYuan) || offsetInYuan < 0 || offsetInYuan >= 129_600) {
    throw new RangeError('挂一图本元内已过年数须为0至129599。');
  }
  const yunIndex = Math.floor(offsetInYuan / 360) + 1;
  const yun = locateRegularPosition(yunIndex);
  const yearInYun = offsetInYuan % 360;
  const shiInYun = Math.floor(yearInYun / 30) + 1;
  return {
    model: '张行成挂一图·坐标重建',
    hui: locateRegularPosition(Math.floor((yunIndex - 1) / 30) * 30 + 1),
    yun,
    shi: { indexInYun: shiInYun, chartPosition: yun.chartPosition, ...yun.lines[Math.floor((shiInYun - 1) / 3)] },
    year: locateRegularPosition(yearInYun + 1),
    qiIntercalary: locateHuangjiGuayiPosition((yun.qiIndex - 1) * POSITIONS_PER_QI + 1),
  };
}

export function formatHuangjiGuayi(data: ReturnType<typeof calculateHuangjiGuayi>) {
  const format = (item: typeof data.yun.lines[number]) => `第${item.sequence}位${item.hexagram}·${item.division}策`;
  return `挂一图：会首${format(data.hui.lines[0])}、运首${format(data.yun.lines[0])}、本世${format(data.shi)}、本年首${format(data.year.lines[0])}；本运属第${data.yun.qiIndex}气，气首第${data.qiIntercalary.chartPosition}位为图闰。依据《皇极经世索隐》卷下、《经义考》卷二百七十一。`;
}
