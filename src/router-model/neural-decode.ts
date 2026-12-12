import { neuralArtifact, type PackedPool, type PackedTrunk, type HeadTemps, type MultiTaskArtifact } from './neural-artifact';
import { decodeBase64Int8, decodeMatrix as decodeLinear, decodeLayerNorm, type DecodedMatrix, type DecodedLayerNorm } from './model-decode';

export interface DecodedPool {
  q0: Float64Array;
  q1: Float64Array;
  lnMean: DecodedLayerNorm;
  lnA0: DecodedLayerNorm;
  lnA1: DecodedLayerNorm;
}

export interface DecodedTrunk {
  proj: DecodedMatrix;
  lnIn: DecodedLayerNorm;
  fc1: DecodedMatrix;
  fc2: DecodedMatrix;
  lnOut: DecodedLayerNorm;
}

export interface DecodedRuntime {
  artifact: MultiTaskArtifact;
  vocabulary: Map<string, number>;
  idf: Float64Array;
  embW: Int8Array;
  embScales: Float64Array;
  poolA: DecodedPool;
  poolB1: DecodedPool;
  poolB2: DecodedPool;
  trunkA: DecodedTrunk;
  trunkB1: DecodedTrunk;
  trunkB2: DecodedTrunk;
  fcB2ToB1: DecodedMatrix;
  lnFuseB1: DecodedLayerNorm;
  fcB1ToB2: DecodedMatrix;
  lnFuseB2: DecodedLayerNorm;
  fcB1ToA: DecodedMatrix;
  fcB2ToA: DecodedMatrix;
  lnFuseA: DecodedLayerNorm;
  heads: {
    method: DecodedMatrix;
    topic: DecodedMatrix;
    framework: DecodedMatrix;
    relationship: DecodedMatrix;
    timeIntent: DecodedMatrix;
    qualityFlags: DecodedMatrix;
    interactionMode: DecodedMatrix;
    emotionalTone: DecodedMatrix;
  };
  embedHead?: { fc1: DecodedMatrix; fc2: DecodedMatrix };
  temps: HeadTemps;
  scratch: {
    meanVec: Float64Array;
    a0Vec: Float64Array;
    a1Vec: Float64Array;
    h0: Float64Array;
    projBuf: Float64Array;
    hIn: Float64Array;
    hidden: Float64Array;
    h2: Float64Array;
    featA: Float64Array;
    featB1: Float64Array;
    featB2: Float64Array;
    geluB1: Float64Array;
    geluB2: Float64Array;
    cross1: Float64Array;
    cross2: Float64Array;
    outA: Float64Array;
    outB1: Float64Array;
    outB2: Float64Array;
    topicLogits: Float64Array;
    fwLogits: Float64Array;
    relLogits: Float64Array;
    tiLogits: Float64Array;
    qfLogits: Float64Array;
    imLogits: Float64Array;
    toneLogits: Float64Array;
    embedIn: Float64Array;
    embedHid: Float64Array;
    embedGelu: Float64Array;
    embedOut: Float64Array;
    s0: Float64Array;
    s1: Float64Array;
  };
}

let decoded: DecodedRuntime | null = null;

function decodePool(spec: PackedPool): DecodedPool {
  return {
    q0: Float64Array.from(spec.attnQ[0]),
    q1: Float64Array.from(spec.attnQ[1]),
    lnMean: decodeLayerNorm(spec.lnMean),
    lnA0: decodeLayerNorm(spec.lnA0),
    lnA1: decodeLayerNorm(spec.lnA1),
  };
}

function decodeTrunk(spec: PackedTrunk): DecodedTrunk {
  return {
    proj: decodeLinear(spec.proj),
    lnIn: decodeLayerNorm(spec.lnIn),
    fc1: decodeLinear(spec.fc1),
    fc2: decodeLinear(spec.fc2),
    lnOut: decodeLayerNorm(spec.lnOut),
  };
}

export function ensureDecoded(): DecodedRuntime {
  if (decoded) return decoded;
  const artifact = neuralArtifact;
  const { embed, branch, hidden } = artifact.dims;
  const heads = {
    method: decodeLinear(artifact.heads.method),
    topic: decodeLinear(artifact.heads.topic),
    framework: decodeLinear(artifact.heads.framework),
    relationship: decodeLinear(artifact.heads.relationship),
    timeIntent: decodeLinear(artifact.heads.time_intent),
    qualityFlags: decodeLinear(artifact.heads.quality_flags),
    interactionMode: decodeLinear(artifact.heads.interaction_mode),
    emotionalTone: decodeLinear(artifact.heads.emotional_tone),
  };
  const temps: HeadTemps = artifact.headTemps ?? {
    method: 1,
    topic: 1,
    framework: 1,
    relationship: 1,
    time_intent: 1,
    quality_flags: [1, 1],
    interaction_mode: 1,
    emotional_tone: 1,
  };
  const embedHead = artifact.embedHead
    ? { fc1: decodeLinear(artifact.embedHead.fc1), fc2: decodeLinear(artifact.embedHead.fc2) }
    : undefined;
  decoded = {
    artifact,
    vocabulary: new Map(artifact.vocab.map((word, index) => [word, index])),
    idf: Float64Array.from(artifact.idf),
    embW: decodeBase64Int8(artifact.emb.wInt8),
    embScales: Float64Array.from(artifact.emb.scales),
    poolA: decodePool(artifact.poolA),
    poolB1: decodePool(artifact.poolB1),
    poolB2: decodePool(artifact.poolB2),
    trunkA: decodeTrunk(artifact.trunkA),
    trunkB1: decodeTrunk(artifact.trunkB1),
    trunkB2: decodeTrunk(artifact.trunkB2),
    fcB2ToB1: decodeLinear(artifact.fcB2ToB1),
    lnFuseB1: decodeLayerNorm(artifact.lnFuseB1),
    fcB1ToB2: decodeLinear(artifact.fcB1ToB2),
    lnFuseB2: decodeLayerNorm(artifact.lnFuseB2),
    fcB1ToA: decodeLinear(artifact.fcB1ToA),
    fcB2ToA: decodeLinear(artifact.fcB2ToA),
    lnFuseA: decodeLayerNorm(artifact.lnFuseA),
    heads,
    ...(embedHead && { embedHead }),
    temps,
    scratch: {
      meanVec: new Float64Array(embed),
      a0Vec: new Float64Array(embed),
      a1Vec: new Float64Array(embed),
      h0: new Float64Array(embed * 3),
      projBuf: new Float64Array(branch),
      hIn: new Float64Array(branch),
      hidden: new Float64Array(hidden),
      h2: new Float64Array(branch),
      featA: new Float64Array(branch),
      featB1: new Float64Array(branch),
      featB2: new Float64Array(branch),
      geluB1: new Float64Array(branch),
      geluB2: new Float64Array(branch),
      cross1: new Float64Array(branch),
      cross2: new Float64Array(branch),
      outA: new Float64Array(branch),
      outB1: new Float64Array(branch),
      outB2: new Float64Array(branch),
      topicLogits: new Float64Array(heads.topic.rows),
      fwLogits: new Float64Array(heads.framework.rows),
      relLogits: new Float64Array(heads.relationship.rows),
      tiLogits: new Float64Array(heads.timeIntent.rows),
      qfLogits: new Float64Array(heads.qualityFlags.rows),
      imLogits: new Float64Array(heads.interactionMode.rows),
      toneLogits: new Float64Array(heads.emotionalTone.rows),
      embedIn: new Float64Array(branch * 2),
      embedHid: new Float64Array(embedHead?.fc1.rows ?? 192),
      embedGelu: new Float64Array(embedHead?.fc1.rows ?? 192),
      embedOut: new Float64Array(embedHead?.fc2.rows ?? 128),
      s0: new Float64Array(256),
      s1: new Float64Array(256),
    },
  };
  return decoded;
}
