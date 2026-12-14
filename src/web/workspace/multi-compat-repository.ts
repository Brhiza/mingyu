import { asRecord } from '../../lib/record-coerce';
import { isSynastryRelationship, type SynastryRelationship } from '../../systems/synastry-relationships';
import type { PersonalCase } from './cases-store';
import { formatCompatPrecisionNote, inspectPersonBirthCompleteness } from './birth-completeness';
import type { CompatibilityChartTabId } from './chart-tabs';
import { COMPAT_SYSTEM_META } from './multi-compat-selection';

export interface CompatComputedEntry {
  systemId: CompatibilityChartTabId;
  payload: Record<string, unknown>;
  result: {
    currentTime?: string;
    summary?: { title?: string; lines?: string[] };
    prompt?: { text: string };
    data?: unknown;
  };
}

export interface CompatOverviewCard {
  systemId: CompatibilityChartTabId;
  label: string;
  headline: string;
  highlights: string[];
  precisionNote?: string;
}

export interface CompatOverviewError {
  systemId: CompatibilityChartTabId;
  label: string;
  reason: string;
}

export interface MultiCompatData {
  kind: 'multi-compat';
  person1Name: string;
  person2Name: string;
  relationship: SynastryRelationship;
  relationshipLabel: string;
  selectedSystems: CompatibilityChartTabId[];
  cards: CompatOverviewCard[];
  errors: CompatOverviewError[];
  computedResults: Partial<Record<CompatibilityChartTabId, CompatComputedEntry>>;
}

export function restoreMultiCompatData(raw: unknown, person1?: PersonalCase, person2?: PersonalCase): MultiCompatData | undefined {
  const value = asRecord(raw);
  if (!value || value.kind !== 'multi-compat' ||
      typeof value.person1Name !== 'string' || typeof value.person2Name !== 'string' ||
      typeof value.relationship !== 'string' || !isSynastryRelationship(value.relationship) ||
      typeof value.relationshipLabel !== 'string' ||
      !Array.isArray(value.selectedSystems) || !value.selectedSystems.length ||
      !Array.isArray(value.cards) || !asRecord(value.computedResults)) return;

  const pending = new Set(value.selectedSystems);
  if (pending.size !== value.selectedSystems.length ||
      value.selectedSystems.some((id) => typeof id !== 'string' || !Object.hasOwn(COMPAT_SYSTEM_META, id))) return;
  const p1 = person1 && inspectPersonBirthCompleteness(person1);
  const p2 = person2 && inspectPersonBirthCompleteness(person2);
  const computed = value.computedResults as Record<string, unknown>;
  for (const item of value.cards) {
    const card = asRecord(item);
    if (!card || !pending.delete(card.systemId) || typeof card.label !== 'string' ||
        typeof card.headline !== 'string' || !card.headline.trim() || !Array.isArray(card.highlights) ||
        card.highlights.some((line) => typeof line !== 'string') ||
        (card.precisionNote !== undefined && typeof card.precisionNote !== 'string')) return;
    const id = card.systemId as CompatibilityChartTabId;
    const entry = asRecord(computed[id]);
    if (entry?.systemId !== id || !asRecord(entry.payload) || !asRecord(entry.result)) return;
    if (p1 && p2 && (card.precisionNote ?? null) !== formatCompatPrecisionNote(p1, p2, id)) return;
  }
  const errors = value.errors === undefined ? [] : value.errors;
  if (!Array.isArray(errors) || errors.some((item) => {
    const error = asRecord(item);
    return !error || !pending.delete(error.systemId) || typeof error.label !== 'string' || typeof error.reason !== 'string';
  })) return;
  if (pending.size || Object.keys(computed).length !== value.cards.length) return;
  return { ...(value as unknown as Omit<MultiCompatData, 'errors'>), errors };
}
