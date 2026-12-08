import type { TopicId } from './topic-domain-map';

export type TimeIntentId = 'none' | 'instant_event' | 'short_term' | 'medium_term' | 'lifetime';
export type InteractionModeId = 'single_natal' | 'two_person' | 'single_event';
export type EmotionalToneId = 'neutral' | 'anxious' | 'urgent_crisis' | 'exploratory';

export interface HeadPrediction<T extends string> {
  top: T;
  confidence: number;
  second?: T;
  secondConfidence?: number;
  probs: Record<T, number>;
}

export interface MultiTaskPrediction {
  methodLogits: Float64Array;
  methodProbs: Float64Array;
  topic: HeadPrediction<TopicId>;
  framework: HeadPrediction<string>;
  relationship: HeadPrediction<string>;
  timeIntent: HeadPrediction<TimeIntentId>;
  qualityFlags: { hasStage: number; hasTime: number };
  interactionMode: HeadPrediction<InteractionModeId>;
  emotionalTone: HeadPrediction<EmotionalToneId>;
}

export interface MultiTaskPredictOptions {
  birthTimeStatus?: string;
  traditionPref?: string;
  depthPref?: string;
  hasManualCast?: boolean;
  hasHouseFacing?: boolean;
}

export type MultiTaskPredictor = (
  query: string,
  options?: MultiTaskPredictOptions,
) => MultiTaskPrediction;

let registeredPredictor: MultiTaskPredictor | null = null;

/**
 * 由 neural-engine 在按需加载后注册，使共享轻量模块在不静态依赖模型权重的前提下使用神经推理。
 */
export function registerMultiTaskPredictor(predictor: MultiTaskPredictor | null): void {
  registeredPredictor = predictor;
}

export function getMultiTaskPredictor(): MultiTaskPredictor | null {
  return registeredPredictor;
}

export type SemanticEmbedder = (query: string) => Float32Array;
let registeredEmbedder: SemanticEmbedder | null = null;

export function registerSemanticEmbedder(embedder: SemanticEmbedder | null): void {
  registeredEmbedder = embedder;
}

export function getSemanticEmbedder(): SemanticEmbedder | null {
  return registeredEmbedder;
}

/** 计算两个已 L2 归一化的向量之间的余弦相似度。 */
export function cosineSimilarity(a: Float32Array, b: Float32Array): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  for (let i = 0; i < len; i++) dot += a[i]! * b[i]!;
  return dot;
}

export type SlotEntityType = 'DATE' | 'TIME' | 'LOC' | 'GENDER' | 'ROLE' | 'REL_AGE' | 'NAME' | 'QUEST';

export interface ExtractedSlotSpan {
  type: SlotEntityType;
  text: string;
  start: number;
  end: number;
}

export type SlotExtractor = (text: string) => ExtractedSlotSpan[];
let registeredSlotExtractor: SlotExtractor | null = null;

export function registerSlotExtractor(extractor: SlotExtractor | null): void {
  registeredSlotExtractor = extractor;
}

export function getSlotExtractor(): SlotExtractor | null {
  return registeredSlotExtractor;
}
