export type PalaceKey = 'kan' | 'gen' | 'zhen' | 'xun' | 'li' | 'kun' | 'dui' | 'qian' | 'center';
export type CombinationKind = 'auspicious' | 'inauspicious';

export interface XuankongPalaceResult {
  readonly key: PalaceKey;
  readonly name: string;
  readonly direction: string;
  readonly earth: number;
  readonly row: 0 | 1 | 2;
  readonly col: 0 | 1 | 2;
  readonly period: number;
  readonly mountain: number;
  readonly water: number;
}

type StarPlate = 'period' | 'mountain' | 'water';
type DirectionalPlate = Exclude<StarPlate, 'period'>;
type PalaceStars = Pick<XuankongPalaceResult, 'key' | 'earth' | StarPlate>;
type CombinationEvidence =
  | { rule: 'parent-sanban' | 'consecutive-sanban'; matches: readonly PalaceStars[] }
  | { rule: 'sum-ten'; plates: readonly [StarPlate, StarPlate]; matches: readonly PalaceStars[] }
  | { rule: 'same-palace' | 'opposite-palace'; plate: DirectionalPlate; scope: '全盘' | '单宫'; matches: readonly PalaceStars[] }
  | { rule: 'period-same-palace'; plate: DirectionalPlate; scope: '全盘' | '单宫'; matches: readonly PalaceStars[]; source: string }
  | { rule: 'center-confinement'; plate: DirectionalPlate; natalYun: number; evaluationYun: number; centerStar: number; waterFivePalace: PalaceKey | null }
  | { rule: 'seven-star-robbery'; triad: '离宫' | '坎宫'; facingPalace: PalaceKey; natalYun: number;
      waterStars: readonly number[]; matches: readonly PalaceStars[]; blockedBy: readonly string[];
      evaluationYun: number; confinementYun: number; confined: boolean;
      sittingWaterStar: number; sittingConfined: boolean; centerWaterStar: number; centerConfined: boolean };

export interface XuankongCombination {
  readonly name: string;
  readonly kind: CombinationKind;
  readonly palaces?: readonly PalaceKey[];
  readonly evidence: CombinationEvidence;
  readonly note: string;
}

const LI_TRIAD = ['qian', 'zhen', 'li'] as const;
const KAN_TRIAD = ['kan', 'xun', 'dui'] as const;
const plateLabels = { mountain: '山星', water: '向星' } as const;

const toStars = ({ key, earth, period, mountain, water }: XuankongPalaceResult): PalaceStars =>
  ({ key, earth, period, mountain, water });
const isParentGroup = (a: number, b: number, c: number) =>
  a !== b && a !== c && b !== c && a % 3 === b % 3 && b % 3 === c % 3;

function isConsecutive(a: number, b: number, c: number) {
  if (a === b || a === c || b === c) return false;
  const low = Math.min(a, b, c), high = Math.max(a, b, c);
  if (high - low === 2) return true;
  // 九星周流首尾相接，八九一、九一二亦可成珠。
  const middle = a + b + c - low - high;
  return low === 1 && high === 9 && (middle === 2 || middle === 8);
}

function detectSanban(palaces: readonly XuankongPalaceResult[], out: XuankongCombination[]) {
  if (palaces.every(({ period, mountain, water }) => isParentGroup(period, mountain, water))) {
    out.push({
      name: '父母三般卦', kind: 'auspicious',
      evidence: { rule: 'parent-sanban', matches: palaces.map(toStars) },
      note: '九宫运、山、向三星逐宫成一四七、二五八或三六九，传统取三元通气，仍核形峦与当令星。',
    });
  } else if (palaces.every(({ period, mountain, water }) => isConsecutive(period, mountain, water))) {
    out.push({
      name: '连珠三般卦', kind: 'auspicious',
      evidence: { rule: 'consecutive-sanban', matches: palaces.map(toStars) },
      note: '九宫运、山、向三星逐宫为相连三数，按九星周流首尾相接，仍核坐向和实地旺衰。',
    });
  }
}

function detectHeshi(palaces: readonly XuankongPalaceResult[], out: XuankongCombination[]) {
  for (const [name, a, b, pair] of [
    ['山星合十', 'period', 'mountain', '运星与山星'],
    ['向星合十', 'period', 'water', '运星与向星'],
    ['山向合十', 'mountain', 'water', '山星与向星'],
  ] as const) {
    if (palaces.every((palace) => palace[a] + palace[b] === 10)) {
      out.push({
        name, kind: 'auspicious',
        evidence: { rule: 'sum-ten', plates: [a, b], matches: palaces.map(toStars) },
        note: `全局九宫${pair}逐宫合十，传统以夫妇合十取通气，仍须合参坐向与水路。`,
      });
    }
  }
}

function detectFanFuYin(palaces: readonly XuankongPalaceResult[], out: XuankongCombination[], evaluationYun: number) {
  // 元旦盘是五入中顺飞；山向盘逐宫等于地盘为伏，等于对宫地盘为反。
  for (const plate of ['mountain', 'water'] as const) {
    const same = palaces.filter((p) => p[plate] === p.earth);
    const opposite = palaces.filter((p) => p[plate] + p.earth === 10);
    const whole = same.length === 9 ? same : opposite.length === 9 ? opposite : undefined;
    for (const [name, rule, matches, condition] of [
      ['伏吟', 'same-palace', same, '同于元旦盘本宫'],
      ['反吟', 'opposite-palace', opposite, '同于元旦盘对宫，亦与本宫合十'],
    ] as const) {
      if (!matches.length || (whole && matches !== whole)) continue;
      const scope = whole ? '全盘' : '单宫';
      out.push({
        name: `${scope}${name}（${plateLabels[plate]}）`, kind: 'inauspicious',
        ...(!whole ? { palaces: matches.map((p) => p.key) } : {}),
        evidence: { rule, plate, scope, matches: matches.map(toStars) },
        note: `${plateLabels[plate]}${condition}。${whole ? '以全盘格局论，须结合形峦与时令。' : '仅列各宫数值相合处，仍须核实形气。'}`,
      });
    }
    const periodMatches = palaces.filter((p) => p[plate] === p.period && !(plate === 'water' && p.water === evaluationYun));
    if (plate === 'water' && periodMatches.length) {
      const scope = periodMatches.length === 9 ? '全盘' : '单宫';
      out.push({
        name: `${scope}伏吟（${plateLabels[plate]}与运星）`, kind: 'inauspicious',
        ...(scope === '单宫' ? { palaces: periodMatches.map((p) => p.key) } : {}),
        evidence: { rule: 'period-same-palace', plate, scope, matches: periodMatches.map(toStars), source: '《沈氏玄空学》卷二〈论反吟伏吟〉祖绵按语' },
        note: `${plateLabels[plate]}与运盘本宫同数，按祖绵以运盘为对照的伏吟例记录（当令旺星同数除外）。`,
      });
    }
  }
}

function detectRuQiu(
  natalYun: number, evaluationYun: number, center: XuankongPalaceResult,
  palaces: readonly XuankongPalaceResult[], out: XuankongCombination[],
) {
  // 卷二〈论令星入囚〉：五黄居中免囚；向盘五黄所临是门路、水口的核查方。
  if (evaluationYun === 5) return;
  for (const plate of ['mountain', 'water'] as const) {
    if (center[plate] !== evaluationYun) continue;
    const waterFive = plate === 'water' ? palaces.find((p) => p.water === 5) : undefined;
    out.push({
      name: `${plateLabels[plate]}入囚`, kind: 'inauspicious', palaces: ['center'],
      evidence: { rule: 'center-confinement', plate, natalYun, evaluationYun, centerStar: center[plate], waterFivePalace: waterFive?.key ?? null },
      note: `${evaluationYun}运令星与原盘中宫${plateLabels[plate]}同数。${waterFive
        ? `按沈氏〈论令星入囚〉，查向盘五黄落${waterFive.name}宫，阳宅有门路、阴宅有水可论囚不住，须验实地。`
        : '山盘记入中现象，水口解囚条文针对向盘；人丁取象仍须核实坐方形峦。'}`,
    });
  }
}

function detectDaJie(
  period: number, evaluationYun: number, formation: string, facingPalace: PalaceKey,
  palaces: readonly XuankongPalaceResult[], out: XuankongCombination[],
) {
  if (formation !== '双星到向') return;
  // 卷一〈论七星打劫〉：离组为真、坎组为假，星数随运在三组之间轮转。
  const group = LI_TRIAD.some((key) => key === facingPalace) ? LI_TRIAD
    : KAN_TRIAD.some((key) => key === facingPalace) ? KAN_TRIAD : undefined;
  if (!group) return;
  const matches = group.map((key) => palaces.find((p) => p.key === key)!);
  const [a, b, c] = matches;
  if (!isParentGroup(a.water, b.water, c.water)) return;

  const blockedBy = out.filter((item) => item.evidence.rule === 'same-palace' && item.evidence.scope === '全盘'
    || item.evidence.rule === 'opposite-palace' && item.evidence.scope === '全盘' && item.evidence.plate === 'mountain')
    .map((item) => item.name);
  const truth = group === LI_TRIAD;
  const facing = matches.find((p) => p.key === facingPalace)!;
  const sitting = palaces.find((p) => p.earth + facing.earth === 10)!;
  const centerWaterStar = palaces.find((p) => p.key === 'center')!.water;
  const confinementYun = sitting.water;
  // 卷二〈论令星入囚〉：五黄居中当令免囚，打劫双派（坐宫向星 vs 中宫向星）同步豁免。
  const confined = evaluationYun !== 5 && confinementYun === evaluationYun;
  const centerConfined = evaluationYun !== 5 && centerWaterStar === evaluationYun;
  const waterStars = matches.map((p) => p.water);
  const fiveExemptNote = evaluationYun === 5 && (confinementYun === 5 || centerWaterStar === 5) ? '（五黄当令居中免囚）' : '';
  const centerDualNote = centerWaterStar !== confinementYun
    ? `；中宫向星派${centerWaterStar}运论囚${centerConfined ? '（已逢该运）' : ''}`
    : '';
  out.push({
    name: truth ? '七星真打劫' : '七星假打劫',
    kind: blockedBy.length || confined ? 'inauspicious' : 'auspicious',
    palaces: group,
    evidence: { rule: 'seven-star-robbery', triad: truth ? '离宫' : '坎宫', facingPalace, natalYun: period,
      waterStars, matches: matches.map(toStars), blockedBy, evaluationYun, confinementYun, confined,
      sittingWaterStar: confinementYun, sittingConfined: confined, centerWaterStar, centerConfined },
    note: `双星会向，${matches.map((p) => p.name).join('、')}三宫向星为${waterStars.join('、')}。须核实三宫通气及${truth ? '乾' : '巽'}方形势。`
      + (blockedBy.length ? `盘犯${blockedBy.join('、')}，此打劫局受制。` : '')
      + `按打劫入囚表法，向盘坐宫星${confinementYun}当令时论囚${confined ? '，已逢该运' : ''}${fiveExemptNote}${centerDualNote}。`,
  });
}

/** 检测玄空九宫星盘的传统格局，保留逐宫判定证据。 */
export function detectXuankongCombinations(
  period: number,
  formation: string,
  facingPalace: PalaceKey,
  palaces: readonly XuankongPalaceResult[],
  evaluationYun: number = period,
): readonly XuankongCombination[] {
  const center = palaces.find((p) => p.key === 'center');
  if (palaces.length !== 9 || !center) throw new Error('格局检测须提供九宫与中宫。');
  const out: XuankongCombination[] = [];
  detectSanban(palaces, out);
  detectHeshi(palaces, out);
  detectFanFuYin(palaces, out, evaluationYun);
  detectRuQiu(period, evaluationYun, center, palaces, out);
  detectDaJie(period, evaluationYun, formation, facingPalace, palaces, out);
  return out;
}
