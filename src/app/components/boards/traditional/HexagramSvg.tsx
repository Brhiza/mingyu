import { trigrams } from '../../../../systems/trigrams';

const trigramList = Object.values(trigrams);
export const TRIGRAM_SYMBOLS = new Map(trigramList.map(({ name, symbol }) => [name, symbol]));
export const TRIGRAM_LINES = new Map(trigramList.map(({ name, lines }) => [name, lines.map(Boolean)]));
const trigramNames = new Map(trigramList.map(({ name, lines }) => [lines.join(''), name]));

export function trigramName(lines: readonly boolean[], offset: number) {
  const bits = [lines[offset], lines[offset + 1], lines[offset + 2]].map((isYang) => isYang ? '1' : '0');
  return trigramNames.get(bits.join('')) ?? '';
}

const YAO_GEOMETRY = {
  hexagram: { x: 2, width: 116, gap: 16, height: 10, corner: 2 },
  huangji: { x: 4, width: 56, gap: 8, height: 4, corner: 1 },
} as const;

export function YaoBars({ yang, y, className, variant }: {
  yang: boolean;
  y: number;
  className: string;
  variant: keyof typeof YAO_GEOMETRY;
}) {
  const { x, width, gap, height, corner } = YAO_GEOMETRY[variant];
  const half = (width - gap) / 2;
  return (
    <>
      <rect x={x} y={y} width={yang ? width : half} height={height} rx={corner} className={className} />
      {!yang && <rect x={x + half + gap} y={y} width={half} height={height} rx={corner} className={className} />}
    </>
  );
}
