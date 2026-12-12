import { slotNerArtifact, type SlotNerArtifact } from './slot-ner-artifact';
import { decodeMatrix as decodeMat, decodeLayerNorm as decodeLN, type DecodedMatrixWithOptionalBias as DecodedMat, type DecodedLayerNorm as DecodedLN } from './model-decode';

interface DecodedSlotRuntime {
  artifact: SlotNerArtifact;
  charMap: Map<string, number>;
  charEmb: DecodedMat;
  conv1: DecodedMat;
  ln1: DecodedLN;
  conv2: DecodedMat;
  ln2: DecodedLN;
  gruFwdIh: DecodedMat;
  gruFwdHh: DecodedMat;
  gruBwdIh: DecodedMat;
  gruBwdHh: DecodedMat;
  fcEmit: DecodedMat;
  crfStart: Float64Array;
  crfEnd: Float64Array;
  crfTrans: Float64Array;
}

let decodedSlot: DecodedSlotRuntime | null = null;

export function ensureSlotRuntime(): DecodedSlotRuntime {
  if (decodedSlot) return decodedSlot;
  const artifact = slotNerArtifact;
  const numTags = artifact.bioTags.length;
  const crfTrans = new Float64Array(numTags * numTags);
  for (let i = 0; i < numTags; i++) {
    const row = artifact.crf.trans[i]!;
    for (let j = 0; j < numTags; j++) crfTrans[i * numTags + j] = row[j]!;
  }
  decodedSlot = {
    artifact,
    charMap: new Map(artifact.vocab.map((ch, idx) => [ch, idx])),
    charEmb: decodeMat(artifact.charEmb),
    conv1: decodeMat(artifact.conv1),
    ln1: decodeLN(artifact.ln1),
    conv2: decodeMat(artifact.conv2),
    ln2: decodeLN(artifact.ln2),
    gruFwdIh: decodeMat(artifact.gruFwdIh),
    gruFwdHh: decodeMat(artifact.gruFwdHh),
    gruBwdIh: decodeMat(artifact.gruBwdIh),
    gruBwdHh: decodeMat(artifact.gruBwdHh),
    fcEmit: decodeMat(artifact.fcEmit),
    crfStart: Float64Array.from(artifact.crf.start),
    crfEnd: Float64Array.from(artifact.crf.end),
    crfTrans,
  };
  return decodedSlot;
}
