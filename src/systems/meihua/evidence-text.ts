import tables from './data/evidence-data.json';
import type {
  MeihuaTraditionalFact, MeihuaYaoFact, MeihuaYaoCoverageFact,
  MeihuaStageCoverageFact, MeihuaTransitionFact, MeihuaCounterEvidenceFact,
  MeihuaTimingFact, MeihuaSummaryFact, MeihuaTimingSummaryFact,
  MeihuaCounterSummaryFact,
} from './evidence-types';

interface FactText {
  traditional: MeihuaTraditionalFact;
  yao: MeihuaYaoFact;
  yaoCoverage: MeihuaYaoCoverageFact;
  stageCoverage: MeihuaStageCoverageFact;
  transition: MeihuaTransitionFact;
  counterEvidence: MeihuaCounterEvidenceFact;
  timing: MeihuaTimingFact;
  summary: MeihuaSummaryFact;
  timingSummary: MeihuaTimingSummaryFact;
  counterSummary: MeihuaCounterSummaryFact;
}
type SourceVariants = { timing: 'deadlineBoundary'; traditional: 'yaoSources'; counterEvidence: 'partyBalance' | 'originToResultReversal' };
type SourceVariant<Key> = Key extends keyof SourceVariants ? SourceVariants[Key] : never;

export function evidenceText<Key extends keyof FactText>(key: Key, variant?: SourceVariant<Key>) {
  const entry: { limitation: string; sources: string[]; variants?: Record<string, string[]> } = tables.factText[key];
  const sources = variant ? entry.variants![variant] : entry.sources;
  return { sources: [...sources], limitation: entry.limitation as FactText[Key]['limitation'] };
}
