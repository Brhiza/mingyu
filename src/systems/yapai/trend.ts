import type { YapaiTopicData } from './topic-focus';

export const yapaiSectionTitle = {
  'classic-three': '三副牌面', 'classical-full': '三轮牌面', 'single-set': '单副牌面', pair: '双牌牌面',
} as const;

// The middle group matters. Equal endpoints can conceal a peak or trough.
export function describeYapaiSequence(values: readonly number[]): string {
  if (values.length !== 3) return '';
  const [a, b, c] = values;
  if (a === b && b === c) return '三段持平';
  if (a === b) return c > b ? '先平后升' : '先平后降';
  if (b === c) return b > a ? '先升后平' : '先降后平';
  if (a < b) return b < c ? '逐段递增' : '先升后降';
  return b > c ? '逐段递减' : '先降后升';
}

export function yapaiTrendFacts(data: YapaiTopicData) {
  const wen = data.tiles.filter(t => t.category === 'wen').length;
  const values = data.classical
    ? data.classical.rounds.map(r => r.openings)
    : data.groups.map(g => g.indices.reduce((total, i) => total + data.tiles[i].totalPips, 0));
  const direction = describeYapaiSequence(values);
  const trend = direction ? `${data.classical ? '三轮计开' : '三副点数'} ${values.join('→')}（${direction}）` : '';
  return { wen, wu: data.tiles.length - wen, trend, pipBalance: Math.sign(data.redPips - data.blackPips) };
}
