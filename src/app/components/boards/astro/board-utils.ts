import '../shared/boards-common.css';
import './astro.css';
import type { Method } from '../../../../schemas/index';
import { readTypedBoardData, type MethodData } from '../shared/method-types';
import { asRecord, type BoardComponentProps, unwrapBoardData } from '../shared/types';

export const ASTRO_PLANET_GLYPHS: Record<string, string> = {
  sun: '☉', moon: '☽', mercury: '☿', venus: '♀', mars: '♂', jupiter: '♃', saturn: '♄', uranus: '♅',
  neptune: '♆', pluto: '♇', chiron: '⚷', true_node: '☊', mean_node: '☊', south_node: '☋',
  fortune: '⊗', ceres: '⚳', pallas: '⚴', juno: '⚵', vesta: '⚶',
};

export function readBoardData({ data, result }: BoardComponentProps) {
  return asRecord(unwrapBoardData(data)) ?? asRecord(unwrapBoardData(result));
}

export function readTypedAstroBoardData<M extends Method>(props: BoardComponentProps): MethodData<M> | undefined {
  return readTypedBoardData<M>(props);
}
