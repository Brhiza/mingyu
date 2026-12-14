import type { QizhengPeriodShard } from '../data/loaders/qizheng-period-data';
import type { CharacterIndexLoader, CharacterShardLoader } from '../data/loaders/character-data';
import type { PromptGuidanceOptions } from '../prompt/prompt-guidance';
import type { PromptProfile } from '../prompt/prompt-profile';
import type { StaticDatasetLoader } from '../data/loaders/static-data';

// 仅供服务内部一次性转换。调用方提供同名布尔值不能借出命录私有缓存。
export const EPHEMERAL_COMPACT_DATA = Symbol('ephemeral compact response');

export type AsteroidName = 'ceres' | 'pallas' | 'juno' | 'vesta';
export interface RuntimeContext {
  signal?: AbortSignal;
  checkCandidatePairs?: (first: number, second: number) => void;
  characterShard?: CharacterShardLoader;
  characterIndex?: CharacterIndexLoader;
  asteroidData?: (name: AsteroidName) => Promise<unknown>;
  qizhengPeriodData?: (shard: string) => Promise<QizhengPeriodShard>;
  staticDataset?: StaticDatasetLoader;
  enabledMethods?: readonly string[];
  promptGuidance?: PromptGuidanceOptions;
  promptProfile?: PromptProfile;
  /** Web Agent 同步接收当前这一盘的解读边界，不写入公开响应或追问令牌。 */
  onAgentGuardrails?: (guardrails: string) => void;
  remoteSnapshot?: boolean;
  remoteDirectResponse?: boolean;
  /** 内部标记：仅当上层在精简模式消费并丢弃完整 data 时设置，允许重引擎跳过对外防御性深拷贝。 */
  ephemeralCompactData?: typeof EPHEMERAL_COMPACT_DATA;
}
