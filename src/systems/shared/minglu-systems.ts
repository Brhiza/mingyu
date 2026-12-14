import { asRecord as object } from '../../lib/record-coerce';

type MingluSystem = 'ziwei' | 'astrolabe' | 'bazhai' | 'qizheng' | 'qimenLifetime' | 'vedic' | 'suyao' | 'humanDesign' | 'maya';

export function includesMingluSystem(include: unknown, system: MingluSystem) {
  const flags = object(include);
  const defaultEnabled = system === 'ziwei' || system === 'astrolabe' || system === 'bazhai';
  return flags?.[system] === undefined
    ? defaultEnabled || flags?.all === true
    : flags[system] === true;
}
