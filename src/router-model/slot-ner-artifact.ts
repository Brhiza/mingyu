import slotWeightsJson from './slot-weights.json' with { type: 'json' };
import type { PackedMatrix as PackedMat, PackedLayerNorm as PackedLN } from './model-decode';

export interface SlotNerArtifact {
  version: string;
  bioTags: string[];
  dims: { vocab: number; charEmb: number; charFeat: number; conv: number; gruHidden: number };
  vocab: string[];
  charEmb: PackedMat;
  conv1: PackedMat;
  ln1: PackedLN;
  conv2: PackedMat;
  ln2: PackedLN;
  gruFwdIh: PackedMat;
  gruFwdHh: PackedMat;
  gruBwdIh: PackedMat;
  gruBwdHh: PackedMat;
  fcEmit: PackedMat;
  crf: { start: number[]; end: number[]; trans: number[][] };
}

export const slotNerArtifact = slotWeightsJson as unknown as SlotNerArtifact;
