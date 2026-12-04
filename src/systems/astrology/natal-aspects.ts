import natalAspectsData from './natal-aspects-tables.json';
/** Native natal aspect rules; the 30% strength cutoff is applied separately. */
export const natalAspectRules = natalAspectsData.natalAspectRules.map(({ type, label, angle, orb }) => [type, label, angle, orb] as const);
