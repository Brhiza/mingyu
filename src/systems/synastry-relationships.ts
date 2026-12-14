export const SYNASTRY_RELATIONSHIP_VALUES = [
  'general', 'marriage', 'career', 'workplace', 'friendship',
  'children', 'parents', 'siblings', 'mentor', 'inlaws',
] as const;
export type SynastryRelationship = (typeof SYNASTRY_RELATIONSHIP_VALUES)[number];

export function isSynastryRelationship(value: string): value is SynastryRelationship {
  return SYNASTRY_RELATIONSHIP_VALUES.some((item) => item === value);
}
