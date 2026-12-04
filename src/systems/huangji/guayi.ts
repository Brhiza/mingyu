import tables from './data/guayi-data.json';
import { getHexagramByShortName, toBottomUpLines } from './hexagram';
import { HUANGJI_CIRCLE_HEXAGRAMS } from './standard';

const CARDINALS = tables.CARDINALS;
const FOUR_DIVISIONS = tables.FOUR_DIVISIONS as unknown as readonly ("日" | "月" | "星" | "辰")[];
const POSITIONS_PER_QI = 16;
const QI_COUNT = 24;
const LINES_PER_POSITION = 4;
const LINES_PER_SLOT = 6;
const REGULAR_POSITIONS = QI_COUNT * (POSITIONS_PER_QI - 1);

export const HUANGJI_GUAYI_SOURCES = tables.HUANGJI_GUAYI_SOURCES;

export const HUANGJI_GUAYI_LIMITATION =
  tables.HUANGJI_GUAYI_LIMITATION;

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
