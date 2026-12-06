import type { BoardComponentProps } from '../shared/types';
import { EasternSynastry } from './EasternSynastry';
import { ZiweiNatalBoard } from './ZiweiBoard';

export function ZiweiSynastryBoard(props: BoardComponentProps) {
  return <EasternSynastry {...props} ziwei natalBoard={ZiweiNatalBoard} />;
}
