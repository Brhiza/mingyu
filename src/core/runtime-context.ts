import type { QizhengPeriodShard } from '../data/loaders/qizheng-period-data';
import type { CharacterIndexLoader, CharacterShardLoader } from '../data/loaders/character-data';
import type { PromptGuidanceOptions } from '../prompt/prompt-guidance';
import type { PromptProfile } from '../prompt/prompt-profile';
import type { StaticDatasetLoader } from '../data/loaders/static-data';

export type AsteroidName = 'ceres' | 'pallas' | 'juno' | 'vesta';
export interface RuntimeContext {
  checkCandidatePairs?: (first: number, second: number) => void;
  characterShard?: CharacterShardLoader;
  characterIndex?: CharacterIndexLoader;
  asteroidData?: (name: AsteroidName) => Promise<unknown>;
  qizhengPeriodData?: (shard: string) => Promise<QizhengPeriodShard>;
  staticDataset?: StaticDatasetLoader;
  enabledMethods?: readonly string[];
  promptGuidance?: PromptGuidanceOptions;
  promptProfile?: PromptProfile;
  remoteSnapshot?: boolean;
  remoteDirectResponse?: boolean;
  /** 内部标记：仅当上层在精简模式消费并丢弃完整 data 时设置，允许重引擎跳过对外防御性深拷贝。 */
  ephemeralCompactData?: boolean;
}
