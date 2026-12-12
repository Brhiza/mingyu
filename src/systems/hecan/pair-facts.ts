import pairing from './data/pair-rules.json';
import type { HecanPairedCorroboration, HecanPairedFactItem, HecanSystemId } from './meta';

const { pairMetadata, factCopy } = pairing;

export function pairedResult(id: keyof typeof pairMetadata, items: HecanPairedFactItem[], selected?: HecanSystemId[]): HecanPairedCorroboration {
  const { title, basis, boundary } = pairMetadata[id];
  const systems = selected ?? ('systems' in pairMetadata[id] ? pairMetadata[id].systems as HecanSystemId[] : []);
  return { id, title, systems: [...systems], basis, items, boundary };
}

type FactMeta = Omit<HecanPairedFactItem, 'signals'>;
type FactCopy = Pick<FactMeta, 'topic'> & Partial<Omit<FactMeta, 'topic'>>;
const factCatalog = factCopy as Record<keyof typeof factCopy, FactCopy>;

export function fact(id: keyof typeof factCopy, signals: string[], overrides?: Partial<FactMeta>): HecanPairedFactItem {
  const copy = factCatalog[id];
  return {
    topic: overrides?.topic ?? copy.topic,
    signals,
    condition: overrides?.condition ?? copy.condition ?? '',
    kind: overrides?.kind ?? copy.kind ?? 'complement',
  };
}
