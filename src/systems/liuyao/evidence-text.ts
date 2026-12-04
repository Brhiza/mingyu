import tables from './data/evidence-data.json';
import type {
  LiuyaoLineFact, LiuyaoHiddenSpiritFact, LiuyaoLineCoverageFact,
  LiuyaoHiddenSpiritCoverageFact, LiuyaoUsefulGodCandidate, LiuyaoUsefulGodSelectionFact,
  LiuyaoGodChainItem, LiuyaoTraditionalSymbolFact, LiuyaoTimingSummaryFact,
  LiuyaoCounterEvidenceFact, LiuyaoCounterSummaryFact,
} from './evidence-types';

interface FactText {
  line: LiuyaoLineFact;
  hiddenSpirit: LiuyaoHiddenSpiritFact;
  lineCoverage: LiuyaoLineCoverageFact;
  hiddenSpiritCoverage: LiuyaoHiddenSpiritCoverageFact;
  usefulGodCandidate: LiuyaoUsefulGodCandidate;
  usefulGodSelection: LiuyaoUsefulGodSelectionFact;
  godChainItem: LiuyaoGodChainItem;
  traditionalSymbol: LiuyaoTraditionalSymbolFact;
  timingSummary: LiuyaoTimingSummaryFact;
  counterEvidence: LiuyaoCounterEvidenceFact;
  counterSummary: LiuyaoCounterSummaryFact;
}
type SourceVariants = { counterEvidence: 'tabooActive' | 'sixClash' | 'fanfu' };
type SourceVariant<Key> = Key extends keyof SourceVariants ? SourceVariants[Key] : never;

export function evidenceText<Key extends keyof FactText>(key: Key, variant?: SourceVariant<Key>) {
  const entry: { limitation: string; sources: string[]; variants?: Record<string, string[]> } = tables.factText[key];
  const sources = variant ? entry.variants![variant] : entry.sources;
  return { sources: [...sources], limitation: entry.limitation as FactText[Key]['limitation'] };
}
