import { fnv1a32 } from '../shared/hash';

export { fnv1a32 as fnv1aHash };

export function pickSeeded<T>(items: readonly T[], seedText: string, offset = 0): T {
  return items[(fnv1a32(seedText) + offset * 17) % items.length]!;
}
