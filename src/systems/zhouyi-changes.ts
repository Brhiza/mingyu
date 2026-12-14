import type { Hexagram } from './zhouyi-text';
import { trigrams } from './trigrams';

const trigramLines = new Map(Object.values(trigrams).map(({ name, lines }) => [name, lines]));
type Structure = Pick<Hexagram, 'lower' | 'upper'>;

/** 经文的 positionName 仅为“初爻”等位置名，不含阴阳。自下卦初爻向上读卦画。 */
export function isYangLine(h: Structure, position: number) {
  const lines = trigramLines.get(position <= 3 ? h.lower : h.upper);
  if (!lines || !Number.isInteger(position) || position < 1 || position > 6) throw new Error('卦画或爻位无效。');
  return lines[(position - 1) % 3] === 1;
}

export function zhouyiLineName(h: Structure, position: number) {
  const polarity = isYangLine(h, position) ? '九' : '六';
  if (position === 1 || position === 6) return (position === 1 ? '初' : '上') + polarity;
  return polarity + '初二三四五上'[position - 1];
}

type Passage = {
  source: '本卦' | '之卦';
  hexagramId: number;
  name: string;
  label: string;
  position?: number;
  text: string;
};

/** 《易学启蒙通释》卷下·考变占。初爻为 1，按位置组合顺序定三变的前、后十卦。 */
export function selectChangePassages(original: Hexagram, changed: Hexagram, moving: readonly number[]) {
  const movingLines = [...moving].sort((a, b) => a - b);
  const fixedLines = [1, 2, 3, 4, 5, 6].filter((pos) => !movingLines.includes(pos));
  if (movingLines.length + fixedLines.length !== 6) throw new Error('动爻位置须为不重复的 1–6。');
  const passage = (record: Hexagram, label: string, text: string): Passage => ({
    source: record === original ? '本卦' : '之卦', hexagramId: record.id, name: record.name, label, text,
  });
  const judgment = (record: Hexagram) => passage(record, '卦辞', record.guaCi);
  const line = (record: Hexagram, position: number) => {
    const yao = record.yaos.find((item) => item.position === position);
    if (!yao) throw new Error('周易变占所需爻辞不完整。');
    return { ...passage(record, zhouyiLineName(record, position), yao.yaoCi), position };
  };
  const result = (rule: string, primary: Passage, secondary?: Passage) => ({
    movingLines, changedId: changed.id, changedName: changed.name, rule, primary, ...(secondary ? { secondary } : {}),
  });
  switch (movingLines.length) {
    case 0: return result('静卦取本卦卦辞', judgment(original));
    case 1: return result('一变取本卦动爻', line(original, movingLines[0]));
    case 2: return result('二变取本卦两动爻，以上爻为主', line(original, movingLines[1]), line(original, movingLines[0]));
    case 3:
      // C(5,2) = 10。乾之否至恒为前十，乾之益至泰为后十。
      return movingLines[0] === 1
        ? result('三变前十卦主贞，兼看之卦', judgment(original), judgment(changed))
        : result('三变后十卦主悔，兼看本卦', judgment(changed), judgment(original));
    case 4: return result('四变取之卦两静爻，以下爻为主', line(changed, fixedLines[0]), line(changed, fixedLines[1]));
    case 5: return result('五变取之卦唯一静爻', line(changed, fixedLines[0]));
    default:
      if (original.id === 1 || original.id === 2) {
        const label = original.id === 1 ? '用九' : '用六';
        if (!original.yongCi) throw new Error(`周易变占缺少${label}。`);
        return result(`六变取${label}`, passage(original, label, original.yongCi));
      }
      return result('六变取之卦卦辞', judgment(changed));
  }
}

export type ZhouyiChange = ReturnType<typeof selectChangePassages>;

export function describeChange(change: ZhouyiChange) {
  const describe = ({ source, name, label, text }: Passage) => `${source}《${name}》${label}「${text}」`;
  const transition = change.movingLines.length ? `${change.movingLines.join('、')}爻动，之卦《${change.changedName}》` : '六爻皆静';
  return `朱熹变占（${transition}）· ${change.rule}。主取${describe(change.primary)}${change.secondary ? `，参看${describe(change.secondary)}` : ''}。`;
}
