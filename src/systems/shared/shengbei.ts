import type { randomContext } from '../random';

export const BEI_KINDS = ['sacred', 'laugh', 'yin'] as const;
export type BeiKind = (typeof BEI_KINDS)[number];
export type BeiFace = 'yang' | 'yin';
export type RecastStatus = 'resolved' | 'suspended' | 'pending';
export type Recast = { slot: 0 | 1 | 2 | 3; throws: BeiKind[] };
export const MAX_RECASTS = 3;

export function rollPhysicalBei(rng: ReturnType<typeof randomContext>): { kind: BeiKind; pair: readonly [BeiFace, BeiFace] } {
  const faceA: BeiFace = rng.integer(2) === 0 ? 'yang' : 'yin';
  const faceB: BeiFace = rng.integer(2) === 0 ? 'yang' : 'yin';
  const kind = faceA !== faceB ? 'sacred' : faceA === 'yang' ? 'laugh' : 'yin';
  return { kind, pair: [faceA, faceB] };
}

/** 仅用于原掷为笑杯的槽。落圣、阴即止，第三次仍笑则悬。 */
export function recastStatus(throws: readonly BeiKind[] = []): RecastStatus {
  if (throws.length && throws.at(-1) !== 'laugh') return 'resolved';
  return throws.length >= MAX_RECASTS ? 'suspended' : 'pending';
}

export function hasExtraRecast(throws: readonly BeiKind[]) {
  return throws.slice(0, -1).some(kind => kind !== 'laugh');
}

/** 先依位掷满四筶，随后按原槽顺序逐位复掷，末次双面供界面展示。 */
export function rollSanshanCast(rng: ReturnType<typeof randomContext>) {
  const roll = () => rollPhysicalBei(rng);
  const first = [roll(), roll(), roll(), roll()];
  const casts = first.map(item => item.kind) as [BeiKind, BeiKind, BeiKind, BeiKind];
  let lastPair = first[3].pair;
  const recasts: Recast[] = [];
  for (const slot of [0, 1, 2, 3] as const) {
    if (casts[slot] !== 'laugh') continue;
    const throws: BeiKind[] = [];
    while (recastStatus(throws) === 'pending') {
      const next = roll();
      throws.push(next.kind);
      lastPair = next.pair;
    }
    recasts.push({ slot, throws });
  }
  return { casts, recasts, lastPair };
}
