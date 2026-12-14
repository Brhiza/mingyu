import type { KinNode } from '../maya';
import { mod } from '../shared/declarative';

export const wavespellIndex = (kin: number) => Math.floor((kin - 1) / 13);
export const analogOf = (seal: number) => mod(18 - seal, 20) + 1;
export const antipodeOf = (seal: number) => (seal - 1 + 10) % 20 + 1;
export const guideOf = ({ seal, tone }: Pick<KinNode, 'kin' | 'seal' | 'tone'>) => (seal.id - 1 + [8, 0, 12, 4, 16][tone.id % 5]) % 20 + 1;

export function mayaResonance(natal: Pick<KinNode, 'kin' | 'seal' | 'tone'>, other: KinNode) {
  const matches: string[] = [];
  if (wavespellIndex(other.kin) === wavespellIndex(natal.kin)) matches.push('同波符');
  if (other.tone.id === natal.tone.id) matches.push(`同${natal.tone.nameZh}调性`);
  if (other.seal.id === natal.seal.id) matches.push('同图腾');
  else if (other.seal.color === natal.seal.color) matches.push(`同${natal.seal.colorZh}色系`);
  if (other.seal.id === analogOf(natal.seal.id)) matches.push('支持位共振');
  if (other.seal.id === antipodeOf(natal.seal.id)) matches.push('挑战位张力');
  if (other.kin + natal.kin === 261) matches.push('隐藏推动共振');
  if (other.seal.id === guideOf(natal)) matches.push('指引位呼应');
  return matches;
}
