import catalog from './data/flying-trace-catalog.json';
import { MUTAGEN_LABELS } from './constants';
import type { Mutagen, MutagenSchool } from './types';

type Palace = {
  index: number;
  name: string;
  earthlyBranch: string;
  heavenlyStem: string;
  flyingTransformations: readonly { mutagen: Mutagen; star: string; targetIndex: number }[];
};
const focusPalaces = catalog.focusPalaces;
const opposite = (index: number) => (index + 6) % 12;

function palaceRef({ index, name, earthlyBranch }: Palace) {
  return { index, name, earthlyBranch };
}

export function buildZiweiFlyingTrace(palaces: readonly Palace[], mutagenSchool: MutagenSchool) {
  const byIndex = new Map(palaces.map((palace) => [palace.index, palace]));
  const edges = palaces.map((palace) => palace.flyingTransformations.map(({ mutagen, star, targetIndex }) => {
    const target = byIndex.get(targetIndex)!;
    const source = { ...palaceRef(palace), heavenlyStem: palace.heavenlyStem };
    const direction = targetIndex === palace.index ? 'centrifugal'
      : targetIndex === opposite(palace.index) ? 'centripetal' : 'between-palaces';
    const conflicted = mutagen === '忌' ? byIndex.get(opposite(targetIndex)) : undefined;
    return {
      source, target: palaceRef(target), mutagen, star, direction,
      ...(conflicted ? { jiClash: { target: palaceRef(conflicted), returnsToSource: conflicted.index === palace.index } } : {}),
    };
  })).flat();
  const bySource = new Map(palaces.map((palace) =>
    [palace.index, new Map<Mutagen, (typeof edges)[number]>()]));
  for (const flight of edges) bySource.get(flight.source.index)!.set(flight.mutagen, flight);

  const ordered = [...palaces].sort((a, b) => {
    const priority = (palace: Palace) => focusPalaces.includes(palace.name) ? focusPalaces.indexOf(palace.name) : focusPalaces.length;
    return priority(a) - priority(b) || a.index - b.index;
  });
  const seenCycles = new Set<string>();
  const allSources = ordered.map((palace) => {
    const flights = MUTAGEN_LABELS.flatMap((mutagen) => {
      const flight = bySource.get(palace.index)?.get(mutagen);
      return flight ? [flight] : [];
    });
    const cycles = flights.flatMap((flight) => {
      const path = [flight];
      const visited = new Set([palace.index]);
      let next = flight.target.index;
      while (!visited.has(next)) {
        visited.add(next);
        const edge = bySource.get(next)?.get(flight.mutagen);
        if (!edge) return [];
        path.push(edge);
        next = edge.target.index;
      }
      if (next !== palace.index) return [];
      const indices = path.map((edge) => edge.source.index);
      const first = indices.indexOf(Math.min(...indices));
      const stableKey = `${flight.mutagen}:${[...indices.slice(first), ...indices.slice(0, first)].join(',')}`;
      if (seenCycles.has(stableKey)) return [];
      seenCycles.add(stableKey);
      return [{ mutagen: flight.mutagen, path, stableKey }];
    });
    return {
      palace: palaceRef(palace),
      flights,
      incomingCentripetal: edges.filter((flight) => flight.target.index === palace.index && flight.direction === 'centripetal'),
      cycles,
    };
  });
  const sources = allSources.filter(({ palace }) => focusPalaces.includes(palace.name))
    .map((source) => ({ ...source, cycles: source.cycles.filter(({ path }) => path.length > 1) }));

  return {
    mutagenSchool, sources,
    cycles: allSources.flatMap((source) => source.cycles),
    basis: '以本命宫干与化星实际落宫为据。本宫飞回本宫为离心自化，对宫宫干飞入本宫为本宫向心自化。化忌入宫后另标落宫的对宫为受冲位。同化续飞回起点才列回路。',
  };
}

export type ZiweiFlyingTrace = ReturnType<typeof buildZiweiFlyingTrace>;

export function formatZiweiFlyingTrace(trace: ZiweiFlyingTrace, options?: { compact?: boolean }) {
  const fmt = (item: ZiweiFlyingTrace['sources'][number]['flights'][number]) => {
    const { source, target, star, mutagen, direction, jiClash } = item;
    const motion = direction === 'centrifugal' ? '（离心自化）'
      : direction === 'centripetal' ? '（落宫向心自化）' : '';
    return `${source.name}${source.earthlyBranch}${source.heavenlyStem}干化${mutagen}${star}→${target.name}${target.earthlyBranch}${motion}${jiClash ? `→忌冲${jiClash.target.name}${jiClash.target.earthlyBranch}` : ''}`;
  };
  if (options?.compact) {
    const lines = new Set<string>();
    for (const { palace, flights, incomingCentripetal, cycles } of trace.sources) {
      for (const f of flights) {
        if (f.direction !== 'normal' || f.jiClash) lines.add(fmt(f));
      }
      for (const f of incomingCentripetal) lines.add(fmt(f));
      for (const { mutagen, path } of cycles) {
        lines.add(`${palace.name}化${mutagen}回路：${[palace.name, ...path.map((edge) => edge.target.name)].join('→')}`);
      }
    }
    for (const { mutagen, path } of trace.cycles) {
      if (focusPalaces.includes(path[0].source.name)) continue;
      if (path.length === 1) {
        if (path[0].direction !== 'normal' || path[0].jiClash) lines.add(fmt(path[0]));
      } else {
        lines.add(`${path[0].source.name}化${mutagen}回路：${[path[0].source.name, ...path.map((edge) => edge.target.name)].join('→')}`);
      }
    }
    return [...lines].join('\n');
  }
  return [...trace.sources.map(({ palace, flights, incomingCentripetal, cycles }) => [
    flights.map(fmt).join('；'),
    ...incomingCentripetal.map(fmt),
    ...cycles.map(({ mutagen, path }) => `${palace.name}化${mutagen}回路：${[palace.name, ...path.map((edge) => edge.target.name)].join('→')}`),
  ].join('\n')), ...trace.cycles.filter(({ path }) => !focusPalaces.includes(path[0].source.name)).map(({ mutagen, path }) => {
    const { source } = path[0];
    return path.length === 1 ? fmt(path[0]) : `${source.name}化${mutagen}回路：${[source.name, ...path.map((edge) => edge.target.name)].join('→')}`;
  }), ...(trace.sources.some((s) => s.flights.length || s.incomingCentripetal.length || s.cycles.length) ? [] : [])].filter(Boolean).join('\n');
}
