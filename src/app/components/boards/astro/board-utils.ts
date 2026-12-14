import '../shared/boards-common.css';
import './astro.css';
import type { Method } from '../../../../schemas/index';
import { readTypedBoardData, type MethodData } from '../shared/method-types';
import type { BoardComponentProps } from '../shared/types';

export const ASTRO_PLANET_GLYPHS: Record<string, string> = {
  sun: '☉', moon: '☽', mercury: '☿', venus: '♀', mars: '♂', jupiter: '♃', saturn: '♄', uranus: '♅',
  neptune: '♆', pluto: '♇', chiron: '⚷', true_node: '☊', mean_node: '☊', south_node: '☋',
  fortune: '⊗', ceres: '⚳', pallas: '⚴', juno: '⚵', vesta: '⚶',
};

export function readTypedAstroBoardData<M extends Method>(props: BoardComponentProps): MethodData<M> | undefined {
  return readTypedBoardData<M>(props);
}

// 旧记录可能只保留图形所需点位，缺时间或时区时不从当前环境推定。
export function savedSkyLabel(label: () => string | undefined) {
  try {
    return label();
  } catch {
    return undefined;
  }
}
