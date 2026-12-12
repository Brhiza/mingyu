import weightsJson from './weights.json' with { type: 'json' };
import { type MethodId } from './features';
import { type EmotionalToneId, type InteractionModeId, type TimeIntentId } from './runtime-hook';
import type { TopicId } from './topic-domain-map';

interface PackedLinear {
  rows: number;
  cols: number;
  wInt8: string;
  scales: number[];
  bias: number[];
}

interface PackedEmb {
  rows: number;
  cols: number;
  wInt8: string;
  scales: number[];
}

interface PackedLayerNorm {
  weight: number[];
  bias: number[];
}

export interface PackedPool {
  attnQ: number[][];
  lnMean: PackedLayerNorm;
  lnA0: PackedLayerNorm;
  lnA1: PackedLayerNorm;
}

export interface PackedTrunk {
  proj: PackedLinear;
  lnIn: PackedLayerNorm;
  fc1: PackedLinear;
  fc2: PackedLinear;
  lnOut: PackedLayerNorm;
}

export interface HeadTemps {
  method: number;
  topic: number;
  framework: number;
  relationship: number;
  time_intent: number;
  quality_flags: [number, number];
  interaction_mode: number;
  emotional_tone: number;
}

export interface MultiTaskArtifact {
  version: string;
  methods: MethodId[];
  topics: TopicId[];
  frameworks: string[];
  relationships: string[];
  timeIntents: TimeIntentId[];
  interactionModes: InteractionModeId[];
  emotionalTones: EmotionalToneId[];
  dims: { vocab: number; hashBuckets: number; embed: number; branch: number; hidden: number };
  oovIdf: number;
  oovAttnPenalty: number;
  vocab: string[];
  idf: number[];
  emb: PackedEmb;
  poolA: PackedPool;
  poolB1: PackedPool;
  poolB2: PackedPool;
  trunkA: PackedTrunk;
  trunkB1: PackedTrunk;
  trunkB2: PackedTrunk;
  fcB2ToB1: PackedLinear;
  lnFuseB1: PackedLayerNorm;
  fcB1ToB2: PackedLinear;
  lnFuseB2: PackedLayerNorm;
  fcB1ToA: PackedLinear;
  fcB2ToA: PackedLinear;
  lnFuseA: PackedLayerNorm;
  heads: {
    method: PackedLinear;
    topic: PackedLinear;
    framework: PackedLinear;
    relationship: PackedLinear;
    time_intent: PackedLinear;
    quality_flags: PackedLinear;
    interaction_mode: PackedLinear;
    emotional_tone: PackedLinear;
  };
  embedHead?: { fc1: PackedLinear; fc2: PackedLinear };
  headTemps?: HeadTemps;
}

export const neuralArtifact = weightsJson as unknown as MultiTaskArtifact;
