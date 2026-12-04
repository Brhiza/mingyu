import { EARTHLY_BRANCHES } from '../shared/ganzhi-constants';
/** 《武备志》卷一百六十九。十六位顺行；八正宫与八间辰交替。 */
const RING = '子丑艮寅卯辰巽巳午未坤申酉戌乾亥';
const BRANCHES: readonly string[] = EARTHLY_BRANCHES;
const PALACE_NUMBERS = [8, 3, 4, 9, 2, 7, 6, 1] as const;
const TAIYI_PATH = '乾午艮卯酉坤子巽';

const wrap = (offset: number, length: number) => (offset % length + length) % length;

export function positiveOneBased(value: number, cycle: number): number {
  const remainder = wrap(value, cycle);
  return remainder === 0 ? cycle : remainder;
}

export type TaiyiDun = '阳遁' | '阴遁';

function shiftedPosition(position: string, source: string, target: string) {
  return RING[wrap(RING.indexOf(position) - RING.indexOf(source) + RING.indexOf(target), 16)];
}

function advanceSkyEye(offset: number, yin: boolean) {
  const start = RING.indexOf(yin ? '寅' : '申');
  const stops = yin ? '艮巽' : '乾坤';
  let residence = offset % 18;
  for (let step = 0; step < 16; step++) {
    const position = RING[(start + step) % 16];
    residence -= stops.includes(position) ? 2 : 1;
    if (residence < 0) return position;
  }
  throw new Error('太乙文昌十八位超出范围。');
}

function walkCount(eye: string, taiyi: string) {
  let index = RING.indexOf(eye);
  const end = RING.indexOf(taiyi);
  if (index === end) return PALACE_NUMBERS[end / 2];
  let count = index % 2;
  while (index !== end) {
    if (index % 2 === 0) count += PALACE_NUMBERS[index / 2];
    index = (index + 1) % 16;
  }
  return count;
}

/** 立成默认甲子起支；实际四计可以传入本计地支，以重排天轮及定目。 */
export function calculateTaiyiBureau(bureau: number, dun: TaiyiDun, branch?: string) {
  if (!Number.isInteger(bureau) || bureau < 1 || bureau > 72) throw new RangeError('太乙局数须为1至72。');
  if (dun !== '阳遁' && dun !== '阴遁') throw new RangeError('太乙遁式无效。');
  const branchIndex = branch === undefined ? (bureau - 1) % 12 : BRANCHES.indexOf(branch);
  if (branch !== undefined && (branch.length !== 1 || branchIndex < 0)) throw new RangeError('太乙本计地支无效。');
  const yin = dun === '阴遁';
  const palaceStep = Math.floor((bureau - 1) / 3) % 8;
  const taiyiPosition = TAIYI_PATH[yin ? 7 - palaceStep : palaceStep];
  const wenChangPosition = advanceSkyEye(bureau - 1, yin);
  const jiShenPosition = BRANCHES[wrap((yin ? 8 : 2) - branchIndex, 12)];
  const shiJiPosition = shiftedPosition(wenChangPosition, jiShenPosition, '艮');
  const setEyePosition = shiftedPosition(
    wenChangPosition,
    BRANCHES[wrap(1 - branchIndex, 12)],
    BRANCHES[branchIndex],
  );
  return {
    taiyiPosition,
    taiyiPalace: PALACE_NUMBERS[RING.indexOf(taiyiPosition) / 2],
    wenChangPosition,
    jiShenPosition,
    shiJiPosition,
    setEyePosition,
    lordCount: walkCount(wenChangPosition, taiyiPosition),
    guestCount: walkCount(shiJiPosition, taiyiPosition),
    setCount: walkCount(setEyePosition, taiyiPosition),
  };
}

/** 十六神以四组三支夹一维定位。保留本位与正宫／间辰归属。 */
export function calculateTaiyiSixteenGodPositions() {
  return Array.from({ length: 16 }, (_, index) => {
    const sector = Math.floor(index / 4);
    const step = index % 4;
    const position = step === 2 ? '艮巽坤乾'[sector] : BRANCHES[sector * 3 + step - Number(step === 3)];
    return {
      position,
      palace: PALACE_NUMBERS[(index + index % 2) / 2 % 8],
      kind: index % 2 === 0 ? '正宫' : '间辰',
    };
  });
}
