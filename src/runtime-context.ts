import type { QizhengPeriodShard } from './qizheng-period-data';
import type { CharacterIndexLoader, CharacterShardLoader } from './character-data';
import type { PromptGuidanceOptions } from './prompt-guidance';
import type { PromptProfile } from './prompt-profile';
import type { StaticDatasetLoader } from './static-data';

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
}
