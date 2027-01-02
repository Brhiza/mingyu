import { formatCappedList } from '../shared/list-format';
import catalog from './data/flying-trace-catalog.json';
import { MUTAGEN_LABELS } from './constants';
import { resolveHiddenCombinePalace, resolveOppositePalaceIndex } from './palace-utils';
import type { Mutagen, MutagenSchool } from './types';

type Palace = {
  index: number;
  name: string;
  earthlyBranch: string;
  heavenlyStem: string;
  flyingTransformations: readonly { mutagen: Mutagen; star: string; targetIndex: number }[];
};

const focusPalaces = catalog.focusPalaces;
const opposite = resolveOppositePalaceIndex;

function palaceRef({ index, name, earthlyBranch }: Palace) {
  return { index, name, earthlyBranch };
}

export function buildZiweiFlyingTrace(palaces: readonly Palace[], mutagenSchool: MutagenSchool) {
  const byIndex = new Map(palaces.map((palace) => [palace.index, palace]));
  const hiddenByIndex = new Map(palaces.map((palace) => [palace.index, resolveHiddenCombinePalace(palaces, palace)]));

  const edges = palaces.map((palace) => palace.flyingTransformations.map(({ mutagen, star, targetIndex }) => {
    const target = byIndex.get(targetIndex)!;
    const source = { ...palaceRef(palace), heavenlyStem: palace.heavenlyStem };
    const direction = targetIndex === palace.index ? 'centrifugal'
      : targetIndex === opposite(palace.index) ? 'centripetal' : 'between-palaces';
    const conflicted = mutagen === '忌' ? byIndex.get(opposite(targetIndex)) : undefined;
    const hiddenPartner = hiddenByIndex.get(palace.index);
    const isHiddenCombineTarget = Boolean(hiddenPartner && hiddenPartner.index === targetIndex);
    const hiddenClashPartner = conflicted ? hiddenByIndex.get(conflicted.index) : undefined;
    return {
      source,
      target: palaceRef(target),
      mutagen,
      star,
      direction,
      ...(isHiddenCombineTarget ? { isHiddenCombineTarget: true } : {}),
      ...(conflicted
        ? {
            jiClash: {
              target: palaceRef(conflicted),
              returnsToSource: conflicted.index === palace.index,
              ...(hiddenClashPartner?.index === palace.index ? { clashesSourceHiddenCombine: true } : {}),
            },
          }
        : {}),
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
    const hiddenPartner = hiddenByIndex.get(palace.index);
    const outgoingHidden = flights.filter((f) => hiddenPartner && f.target.index === hiddenPartner.index);
    const incomingHidden = hiddenPartner
      ? edges.filter((f) => f.source.index === hiddenPartner.index && f.target.index === palace.index)
      : [];
    return {
      palace: palaceRef(palace),
      flights,
      incomingCentripetal: edges.filter((flight) => flight.target.index === palace.index && flight.direction === 'centripetal'),
      cycles,
      ...(hiddenPartner
        ? {
            hiddenCombine: {
              partner: palaceRef(hiddenPartner),
              outgoing: outgoingHidden,
              incoming: incomingHidden,
            },
          }
        : {}),
    };
  });

  const sources = allSources.filter(({ palace }) => focusPalaces.includes(palace.name))
    .map((source) => ({ ...source, cycles: source.cycles.filter(({ path }) => path.length > 1) }));

  // 跨化连环飞化追踪（从核心宫位起飞：禄转忌、忌转禄、忌转忌）
  const chains: Array<{
    kind: 'lu-to-ji' | 'ji-to-lu' | 'ji-to-ji';
    label: string;
    steps: (typeof edges)[number][];
  }> = [];
  const seenChains = new Set<string>();
  for (const src of sources) {
    const lu = src.flights.find((f) => f.mutagen === '禄');
    const ji = src.flights.find((f) => f.mutagen === '忌');
    if (lu && lu.target.index !== src.palace.index) {
      const nextJi = bySource.get(lu.target.index)?.get('忌');
      if (nextJi) {
        const key = `lu-to-ji:${lu.source.index}-${lu.target.index}-${nextJi.target.index}`;
        if (!seenChains.has(key)) {
          seenChains.add(key);
          chains.push({ kind: 'lu-to-ji', label: '禄转忌', steps: [lu, nextJi] });
        }
      }
    }
    if (ji && ji.target.index !== src.palace.index) {
      const nextLu = bySource.get(ji.target.index)?.get('禄');
      if (nextLu) {
        const key = `ji-to-lu:${ji.source.index}-${ji.target.index}-${nextLu.target.index}`;
        if (!seenChains.has(key)) {
          seenChains.add(key);
          chains.push({ kind: 'ji-to-lu', label: '忌转禄', steps: [ji, nextLu] });
        }
      }
      const nextJi = bySource.get(ji.target.index)?.get('忌');
      if (nextJi && nextJi.target.index !== ji.target.index) {
        const key = `ji-to-ji:${ji.source.index}-${ji.target.index}-${nextJi.target.index}`;
        if (!seenChains.has(key)) {
          seenChains.add(key);
          chains.push({ kind: 'ji-to-ji', label: '连环追忌', steps: [ji, nextJi] });
        }
      }
    }
  }

  // 通用三步有向图 DFS 飞化追踪引擎（替换固定模板，自动识别顺禄、转忌、忌追忌且防环路）
  const deepChains: Array<{ label: string; steps: [(typeof edges)[number], (typeof edges)[number], (typeof edges)[number]] }> = [];
  const seenDeep = new Set<string>();
  const classifyChain = (s1: (typeof edges)[number], s2: (typeof edges)[number], s3: (typeof edges)[number]): string | null => {
    const seq = `${s1.mutagen}${s2.mutagen}${s3.mutagen}`;
    if (seq === '禄禄忌' || seq === '禄忌忌' || seq === '忌禄忌') return `${s1.mutagen}→${s2.mutagen}→忌`;
    if (s1.mutagen !== '忌' && s2.mutagen !== '忌' && s3.mutagen === '禄') return `${s1.mutagen}→${s2.mutagen}拱禄`;
    if (seq === '忌忌忌') return '三忌连追';
    return null;
  };
  for (const src of sources) {
    for (const m1 of MUTAGEN_LABELS) {
      const s1 = bySource.get(src.palace.index)?.get(m1);
      if (!s1 || s1.target.index === s1.source.index) continue;
      for (const m2 of MUTAGEN_LABELS) {
        const s2 = bySource.get(s1.target.index)?.get(m2);
        if (!s2 || s2.target.index === s2.source.index || s2.target.index === s1.source.index) continue;
        for (const m3 of MUTAGEN_LABELS) {
          const s3 = bySource.get(s2.target.index)?.get(m3);
          if (!s3 || s3.target.index === s3.source.index || s3.target.index === s1.target.index) continue;
          const label = classifyChain(s1, s2, s3);
          if (!label) continue;
          const key = `${label}:${s1.source.index}-${s1.target.index}-${s2.target.index}-${s3.target.index}`;
          if (!seenDeep.has(key)) {
            seenDeep.add(key);
            deepChains.push({ label, steps: [s1, s2, s3] });
          }
        }
      }
    }
  }

  // 六合暗合宫成对闭环（子丑/寅亥/卯戌/辰酉/巳申/午未）
  const seenPairs = new Set<string>();
  const hiddenCombines: Array<{
    palaceA: ReturnType<typeof palaceRef>;
    palaceB: ReturnType<typeof palaceRef>;
    aToB: (typeof edges)[number][];
    bToA: (typeof edges)[number][];
    mutualKind?: '同化互化' | '禄忌互牵' | '暗合互化';
  }> = [];
  for (const palace of [...palaces].sort((a, b) => a.index - b.index)) {
    const partner = hiddenByIndex.get(palace.index);
    if (!partner || partner.index === palace.index) continue;
    const minIdx = Math.min(palace.index, partner.index);
    const maxIdx = Math.max(palace.index, partner.index);
    const pairKey = `${minIdx}-${maxIdx}`;
    if (seenPairs.has(pairKey)) continue;
    seenPairs.add(pairKey);
    const a = byIndex.get(minIdx)!;
    const b = byIndex.get(maxIdx)!;
    const aToB = edges.filter((e) => e.source.index === a.index && e.target.index === b.index);
    const bToA = edges.filter((e) => e.source.index === b.index && e.target.index === a.index);
    let mutualKind: '同化互化' | '禄忌互牵' | '暗合互化' | undefined;
    if (aToB.length && bToA.length) {
      const sameMut = aToB.some((x) => bToA.some((y) => x.mutagen === y.mutagen));
      const luJi = (aToB.some((x) => x.mutagen === '禄') && bToA.some((y) => y.mutagen === '忌'))
        || (aToB.some((x) => x.mutagen === '忌') && bToA.some((y) => y.mutagen === '禄'));
      mutualKind = sameMut ? '同化互化' : luJi ? '禄忌互牵' : '暗合互化';
    }
    hiddenCombines.push({
      palaceA: palaceRef(a),
      palaceB: palaceRef(b),
      aToB,
      bToA,
      ...(mutualKind ? { mutualKind } : {}),
    });
  }

  return {
    mutagenSchool,
    sources,
    cycles: allSources.flatMap((source) => source.cycles),
    centripetal: edges.filter((flight) => flight.direction === 'centripetal'),
    chains,
    deepChains,
    hiddenCombines,
    basis: '以本命宫干与化星实际落宫为据。本宫飞回本宫为离心自化，对宫宫干飞入本宫为向心飞入（须与本宫自发之离心自化区分）。化忌入宫后另标落宫的对宫为受冲位。同化续飞回起点列闭环，另追踪核心宫跨化连环转飞及六合暗合宫（子丑/寅亥/卯戌/辰酉/巳申/午未）暗合联动。',
  };
}

export type ZiweiFlyingTrace = ReturnType<typeof buildZiweiFlyingTrace>;

export function formatZiweiFlyingTrace(trace: ZiweiFlyingTrace, options?: { compact?: boolean; cyclesOnly?: boolean }) {
  const fmt = (item: ZiweiFlyingTrace['sources'][number]['flights'][number]) => {
    const { source, target, star, mutagen, direction, jiClash } = item;
    const motion = direction === 'centrifugal' ? '（离心自化）'
      : direction === 'centripetal' && mutagen === '忌' ? `（由${source.name}飞忌向心射入对宫${target.name}·非${target.name}离心自化）`
      : direction === 'centripetal' ? `（由${source.name}向心飞入对宫${target.name}·照冲发射宫，非${target.name}离心自化）` : '';
    return `${source.name}${source.earthlyBranch}${source.heavenlyStem}干化${mutagen}${star}→${target.name}${target.earthlyBranch}${motion}${jiClash ? `→忌冲${jiClash.target.name}${jiClash.target.earthlyBranch}` : ''}`;
  };
  const hiddenLines = (trace.hiddenCombines ?? [])
    .filter((pair) => pair.mutualKind || (
      (focusPalaces.includes(pair.palaceA.name) || focusPalaces.includes(pair.palaceB.name))
      && [...pair.aToB, ...pair.bToA].some((f) => f.mutagen === '禄' || f.mutagen === '忌')
    ))
    .map((pair) => {
      const arrows = [...pair.aToB, ...pair.bToA]
        .map((f) => `${f.source.name}化${f.mutagen}${f.star}→${f.target.name}${f.jiClash ? `(冲${f.jiClash.target.name})` : ''}`)
        .join('；');
      return `${pair.palaceA.name}${pair.palaceA.earthlyBranch}↔${pair.palaceB.name}${pair.palaceB.earthlyBranch}${pair.mutualKind ? `[${pair.mutualKind}]` : ''}：${arrows}`;
    });
  const rawChains = (trace.chains ?? [])
    .filter((c) => c.steps.some((s) => s.jiClash?.returnsToSource || focusPalaces.includes(s.target.name)))
    .sort((a, b) => Number(b.steps.some((s) => s.jiClash?.returnsToSource)) - Number(a.steps.some((s) => s.jiClash?.returnsToSource)));
  const chainText = formatCappedList(rawChains, 6, {
    sep: '\n',
    unit: '条',
    render: (c) => {
      const [first, second] = c.steps;
      const clashNote = second.jiClash ? `→冲${second.jiClash.target.name}` : '';
      return `${c.label}：${first.source.name}化${first.mutagen}${first.star}→${second.source.name}化${second.mutagen}${second.star}→${second.target.name}${clashNote}`;
    },
  });
  const rawDeepChains = (trace.deepChains ?? [])
    .filter((c) => c.steps.some((s) => focusPalaces.includes(s.target.name) || focusPalaces.includes(s.source.name)));
  const deepChainText = formatCappedList(rawDeepChains, 2, {
    sep: '\n',
    unit: '条',
    render: (c) => {
      const [s1, s2, s3] = c.steps;
      const clashNote = s3.jiClash ? `→冲${s3.jiClash.target.name}` : '';
      return `${c.label}：${s1.source.name}化${s1.mutagen}${s1.star}→${s2.source.name}化${s2.mutagen}${s2.star}→${s3.source.name}化${s3.mutagen}${s3.star}→${s3.target.name}${clashNote}`;
    },
  });
  const chainLines = chainText ? [chainText] : [];
  const deepChainLines = deepChainText ? [deepChainText] : [];

  if (options?.compact) {
    const cycleLines = new Set<string>();
    const selfOrClashLines = new Set<string>();
    for (const { palace, flights, incomingCentripetal, cycles } of trace.sources) {
      for (const f of flights) {
        if (options.cyclesOnly) {
          if (f.direction !== 'between-palaces' || f.jiClash?.returnsToSource) selfOrClashLines.add(fmt(f));
        } else if (f.direction !== 'between-palaces' || f.jiClash) {
          selfOrClashLines.add(fmt(f));
        }
      }
      for (const f of incomingCentripetal) selfOrClashLines.add(fmt(f));
      for (const { mutagen, path } of cycles) {
        cycleLines.add(`${palace.name}化${mutagen}回路：${[palace.name, ...path.map((edge) => edge.target.name)].join('→')}`);
      }
    }
    for (const { mutagen, path } of trace.cycles) {
      if (focusPalaces.includes(path[0].source.name)) continue;
      if (path.length === 1) {
        if (options.cyclesOnly) {
          if (path[0].direction !== 'between-palaces' || path[0].jiClash?.returnsToSource) selfOrClashLines.add(fmt(path[0]));
        } else if (path[0].direction !== 'between-palaces' || path[0].jiClash) {
          selfOrClashLines.add(fmt(path[0]));
        }
      } else {
        cycleLines.add(`${path[0].source.name}化${mutagen}回路：${[path[0].source.name, ...path.map((edge) => edge.target.name)].join('→')}`);
      }
    }
    for (const f of trace.centripetal ?? []) {
      selfOrClashLines.add(fmt(f));
    }
    const blocks = [
      cycleLines.size ? `多宫闭环：\n${[...cycleLines].join('\n')}` : '多宫闭环：无多宫互化闭合回路。',
      selfOrClashLines.size ? `单宫自化/对宫射入：\n${[...selfOrClashLines].join('\n')}` : '',
      !options.cyclesOnly && hiddenLines.length ? `暗合宫联动：\n${hiddenLines.join('\n')}` : '',
      !options.cyclesOnly && chainLines.length ? `连环飞化：\n${chainLines.join('\n')}` : '',
    ].filter(Boolean);
    return blocks.join('\n') || '未见多宫互化闭合回路或核心自化忌冲。';
  }
  const seenFlights = new Set<string>();
  const flightKey = (item: ZiweiFlyingTrace['sources'][number]['flights'][number]) =>
    `${item.source.index}:${item.mutagen}:${item.target.index}`;
  const takeUniqueFlights = (items: readonly ZiweiFlyingTrace['sources'][number]['flights'][number][]) =>
    items.filter((item) => {
      const k = flightKey(item);
      if (seenFlights.has(k)) return false;
      seenFlights.add(k);
      return true;
    });
  return [
    ...trace.sources.map(({ palace, flights, incomingCentripetal, cycles }) => {
      const uniqueFlights = takeUniqueFlights(flights);
      const uniqueIncoming = takeUniqueFlights(incomingCentripetal);
      return [
        uniqueFlights.length ? uniqueFlights.map(fmt).join('；') : '',
        ...uniqueIncoming.map(fmt),
        ...cycles.map(({ mutagen, path }) => `${palace.name}化${mutagen}回路：${[palace.name, ...path.map((edge) => edge.target.name)].join('→')}`),
      ].filter(Boolean).join('\n');
    }),
    ...trace.cycles.filter(({ path }) => !focusPalaces.includes(path[0].source.name)).map(({ mutagen, path }) => {
      const { source } = path[0];
      if (path.length === 1) {
        const k = flightKey(path[0]);
        if (seenFlights.has(k)) return '';
        seenFlights.add(k);
        return fmt(path[0]);
      }
      return `${source.name}化${mutagen}回路：${[source.name, ...path.map((edge) => edge.target.name)].join('→')}`;
    }),
    ...(hiddenLines.length ? [`暗合宫联动：\n${hiddenLines.join('\n')}`] : []),
    ...(chainLines.length ? [`连环飞化：\n${chainLines.join('\n')}`] : []),
    ...(deepChainLines.length ? [`三步深层飞化：\n${deepChainLines.join('\n')}`] : []),
  ].filter(Boolean).join('\n');
}
