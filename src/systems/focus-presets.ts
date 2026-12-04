import type { Method } from '../schemas/index';
import data from './situation-digest/focus-presets.json';

export const SYNASTRY_RELATIONSHIP_VALUES = [
  'general', 'marriage', 'career', 'workplace', 'friendship',
  'children', 'parents', 'siblings', 'mentor', 'inlaws',
] as const;
export type SynastryRelationship = (typeof SYNASTRY_RELATIONSHIP_VALUES)[number];

export interface SynastryRelationshipOption {
  value: SynastryRelationship;
  label: string;
  tagLabel: string;
  stageOptions: ReadonlyArray<{ value: string; label: string }>;
}

export const SYNASTRY_RELATIONSHIP_OPTIONS = data.relationships as ReadonlyArray<SynastryRelationshipOption>;

export function isSynastryRelationship(value: string): value is SynastryRelationship {
  return SYNASTRY_RELATIONSHIP_OPTIONS.some((item) => item.value === value);
}

export function getSynastryRelationshipOption(value?: string): SynastryRelationshipOption {
  return SYNASTRY_RELATIONSHIP_OPTIONS.find((item) => item.value === value) ?? SYNASTRY_RELATIONSHIP_OPTIONS[0];
}

export interface QuickFocusPreset {
  label: string;
  prompt: string;
  relationship?: SynastryRelationship;
}

const compatibility = data.compatibility as readonly QuickFocusPreset[];
const byMethod = new Map<string, readonly QuickFocusPreset[]>(
  Object.entries(data.methods).flatMap(([group, methods]) => methods.map((method) =>
    [method, group === 'compatibility' ? compatibility : data[group as keyof typeof data.methods]] as const)),
);

export function resolveFocusPresetsForContext(
  mode: 'personal' | 'compatibility' | 'divination', method: Method,
): ReadonlyArray<QuickFocusPreset> {
  if (mode === 'compatibility') return compatibility;
  return byMethod.get(method)
    ?? (mode === 'divination' ? data.traditional : data.natal);
}
