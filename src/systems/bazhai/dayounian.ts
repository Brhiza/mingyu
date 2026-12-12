import { inputError } from '../../core/domain-error-base';
import { isKe, isSheng } from '../calendar';
import { mountains, mountainTrigram, trigrams } from '../compass';
import tables from './foundation-data.json';

export type BazhaiTrigram = '坎' | '艮' | '震' | '巽' | '离' | '坤' | '兑' | '乾';
export type BazhaiStarLabel = '伏位' | '生气' | '五鬼' | '延年' | '六煞' | '祸害' | '天医' | '绝命';
export type YaoBit = 0 | 1;
export type TrigramYaoBits = readonly [YaoBit, YaoBit, YaoBit]; // [初爻(下), 中爻, 上爻]
export type FlippedYaoLine = '本宫' | '上爻' | '中爻' | '初爻';
export type StarPalaceRelation = '星与宫比和' | '星生宫' | '宫生星' | '星克宫' | '宫克星';

/** 八卦三爻二进制编码：[初爻(下), 中爻, 上爻]，1=阳、0=阴。 */
const TRIGRAM_BITS: Record<BazhaiTrigram, TrigramYaoBits> = {
  乾: [1, 1, 1],
  兑: [1, 1, 0],
  离: [1, 0, 1],
  震: [1, 0, 0],
  巽: [0, 1, 1],
  坎: [0, 1, 0],
  艮: [0, 0, 1],
  坤: [0, 0, 0],
};

const BITS_TO_TRIGRAM: Record<string, BazhaiTrigram> = Object.fromEntries(
  Object.entries(TRIGRAM_BITS).map(([gua, bits]) => [bits.join(''), gua as BazhaiTrigram]),
);

const DIRECTION_BY_TRIGRAM: Record<BazhaiTrigram, string> = Object.fromEntries(
  trigrams.map((gua, idx) => [gua, tables.directions[idx]!]),
) as Record<BazhaiTrigram, string>;

const TRIGRAM_BY_DIRECTION: Record<string, BazhaiTrigram> = Object.fromEntries(
  tables.directions.map((dir, idx) => [dir, trigrams[idx] as BazhaiTrigram]),
);

const STAR_ELEMENTS = tables.starElements as Record<BazhaiStarLabel, readonly string[]>;
const PALACE_ELEMENTS = tables.palaceElements as Record<BazhaiTrigram, string>;
const TRIGRAM_PROFILES = tables.trigramProfiles as Record<
  BazhaiTrigram,
  { familyRole: string; houseBranch: string; bodyParts: string; element: string }
>;
const LUCKY_SET: ReadonlySet<string> = new Set(tables.luck);

/** 大游年翻卦法固定次序：本宫伏位起，依次翻 上→中→初→中→上→中→初，得 生气→五鬼→延年→六煞→祸害→天医→绝命。 */
export const DA_YOU_NIAN_FLIP_SEQUENCE: ReadonlyArray<{
  step: number;
  flippedLine: FlippedYaoLine;
  bitIndex: 0 | 1 | 2 | null;
  label: BazhaiStarLabel;
}> = [
  { step: 0, flippedLine: '本宫', bitIndex: null, label: '伏位' },
  { step: 1, flippedLine: '上爻', bitIndex: 2, label: '生气' },
  { step: 2, flippedLine: '中爻', bitIndex: 1, label: '五鬼' },
  { step: 3, flippedLine: '初爻', bitIndex: 0, label: '延年' },
  { step: 4, flippedLine: '中爻', bitIndex: 1, label: '六煞' },
  { step: 5, flippedLine: '上爻', bitIndex: 2, label: '祸害' },
  { step: 6, flippedLine: '中爻', bitIndex: 1, label: '天医' },
  { step: 7, flippedLine: '初爻', bitIndex: 0, label: '绝命' },
];

export interface ResolvedBazhaiGua {
  input: string;
  gua: BazhaiTrigram;
  direction: string;
  element: string;
  group: '东四' | '西四';
  familyRole: string;
  bodyParts: string;
}

export interface DaYouNianStep {
  step: number;
  flippedLine: FlippedYaoLine;
  fromGua: BazhaiTrigram;
  toGua: BazhaiTrigram;
  direction: string;
  palaceElement: string;
  yaoBits: TrigramYaoBits;
  label: BazhaiStarLabel;
  starName: string;
  starElement: string;
  luck: '吉' | '凶';
  starPalaceRelation: StarPalaceRelation;
}

export interface DaYouNianChain {
  baseGua: BazhaiTrigram;
  baseGroup: '东四' | '西四';
  baseElement: string;
  baseDirection: string;
  steps: readonly DaYouNianStep[];
  palaceMap: Readonly<Record<BazhaiTrigram, DaYouNianStep>>;
}

export interface MultiCourtStep {
  courtIndex: number;
  fromGua: BazhaiTrigram;
  toGua: BazhaiTrigram;
  toDirection: string;
  label: BazhaiStarLabel;
  starName: string;
  starElement: string;
  palaceElement: string;
  luck: '吉' | '凶';
  starPalaceRelation: StarPalaceRelation;
  /** 从大门（首重）直接翻至本进的静态参考星。 */
  fromDoorLabel: BazhaiStarLabel;
  fromDoorLuck: '吉' | '凶';
}

function calcStarPalaceRelation(starElement: string, palaceElement: string): StarPalaceRelation {
  if (starElement === palaceElement) return '星与宫比和';
  if (isSheng(starElement, palaceElement)) return '星生宫';
  if (isSheng(palaceElement, starElement)) return '宫生星';
  if (isKe(starElement, palaceElement)) return '星克宫';
  return '宫克星';
}

/** 将八卦名、八方位（如“正北”“东南”）或二十四山（如“子”“巽”）统一解析为规范八卦及五行属性。 */
export function resolveBazhaiGua(raw: string): ResolvedBazhaiGua {
  const cleaned = raw.trim().replace(/^正(?=[东南西北]$)/u, '').replace(/[宫方]$/u, '');
  let gua: BazhaiTrigram | undefined;
  if (trigrams.includes(cleaned)) {
    gua = cleaned as BazhaiTrigram;
  } else if (Object.hasOwn(TRIGRAM_BY_DIRECTION, cleaned)) {
    gua = TRIGRAM_BY_DIRECTION[cleaned];
  } else if (mountains.includes(cleaned)) {
    gua = mountainTrigram(cleaned) as BazhaiTrigram;
  }
  if (!gua) {
    throw inputError(`无法识别八宅方位或卦名：${raw}`, 'house');
  }
  const profile = TRIGRAM_PROFILES[gua];
  return {
    input: raw,
    gua,
    direction: DIRECTION_BY_TRIGRAM[gua],
    element: PALACE_ELEMENTS[gua],
    group: '坎离震巽'.includes(gua) ? '东四' : '西四',
    familyRole: profile.familyRole,
    bodyParts: profile.bodyParts,
  };
}

/** 按大游年翻卦口诀（上→中→初→中→上→中→初）逐爻推演八宫游年星与星宫生克。 */
export function deriveDaYouNianChain(baseGuaOrDir: string): DaYouNianChain {
  const base = resolveBazhaiGua(baseGuaOrDir);
  let currentGua = base.gua;
  let currentBits: [YaoBit, YaoBit, YaoBit] = [...TRIGRAM_BITS[base.gua]];
  const steps: DaYouNianStep[] = [];
  const palaceMap = {} as Record<BazhaiTrigram, DaYouNianStep>;

  for (const spec of DA_YOU_NIAN_FLIP_SEQUENCE) {
    const fromGua = currentGua;
    if (spec.bitIndex !== null) {
      currentBits = [...currentBits] as [YaoBit, YaoBit, YaoBit];
      currentBits[spec.bitIndex] = currentBits[spec.bitIndex] === 1 ? 0 : 1;
      currentGua = BITS_TO_TRIGRAM[currentBits.join('')]!;
    }
    const [starName, starElement] = STAR_ELEMENTS[spec.label];
    const palaceElement = PALACE_ELEMENTS[currentGua];
    const entry: DaYouNianStep = {
      step: spec.step,
      flippedLine: spec.flippedLine,
      fromGua,
      toGua: currentGua,
      direction: DIRECTION_BY_TRIGRAM[currentGua],
      palaceElement,
      yaoBits: [...currentBits] as TrigramYaoBits,
      label: spec.label,
      starName,
      starElement,
      luck: LUCKY_SET.has(spec.label) ? '吉' : '凶',
      starPalaceRelation: calcStarPalaceRelation(starElement, palaceElement),
    };
    steps.push(entry);
    palaceMap[currentGua] = entry;
  }

  return {
    baseGua: base.gua,
    baseGroup: base.group,
    baseElement: base.element,
    baseDirection: base.direction,
    steps,
    palaceMap,
  };
}

/** 《阳宅三要》动宅/变宅多进穿宫翻卦：从大门起游年逐重翻至各进主屋，并对照大门直翻静态参考。 */
export function deriveMultiCourtDaYouNian(door: string, courts: readonly string[]): MultiCourtStep[] {
  if (!courts.length) {
    throw inputError('多进穿宫翻卦须至少提供一进目标方位。', 'house');
  }
  const doorResolved = resolveBazhaiGua(door);
  const doorChain = deriveDaYouNianChain(doorResolved.gua);
  let prevGua = doorResolved.gua;
  return courts.map((court, idx) => {
    const target = resolveBazhaiGua(court);
    const chain = prevGua === doorResolved.gua ? doorChain : deriveDaYouNianChain(prevGua);
    const step = chain.palaceMap[target.gua];
    const fromDoor = doorChain.palaceMap[target.gua];
    prevGua = target.gua;
    return {
      courtIndex: idx + 1,
      fromGua: step.fromGua,
      toGua: step.toGua,
      toDirection: step.direction,
      label: step.label,
      starName: step.starName,
      starElement: step.starElement,
      palaceElement: step.palaceElement,
      luck: step.luck,
      starPalaceRelation: step.starPalaceRelation,
      fromDoorLabel: fromDoor.label,
      fromDoorLuck: fromDoor.luck,
    };
  });
}
