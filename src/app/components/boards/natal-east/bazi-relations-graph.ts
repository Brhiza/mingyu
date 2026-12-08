import { branchFormationGroups, halfGroups } from '../../../../systems/bazi/natal-facts';
import {
  getSanxingPairType,
  isBranch,
  isLiuchong,
  isLiuhai,
  isLiuhe,
  isLiupo,
  isStem,
  isStemChong,
  isStemHe,
  LIUHE_WUXING,
  TIAN_GAN_HE,
} from '../../../../systems/ganzhi-foundation';
import { getWuxing } from '../shared/wuxing';

export interface GraphPillarColumn {
  key: string;
  label: string;
  caption?: string;
  gan: string;
  zhi: string;
  stemElement?: string;
  branchElement?: string;
  isUnknown?: boolean;
}

export type RelationTone = 'good' | 'warn' | 'bad';

export interface RelationNode {
  col: number;
  char: string;
  element?: string;
}

export interface RelationEdge {
  id: string;
  kind: string;
  label: string;
  text: string;
  tone: RelationTone;
  cols: number[];
  nodes: RelationNode[];
  minCol: number;
  maxCol: number;
  track: number;
}

export interface RelationGraphData {
  columns: GraphPillarColumn[];
  stemEdges: RelationEdge[];
  branchEdges: RelationEdge[];
  stemTrackCount: number;
  branchTrackCount: number;
  stemNotes: string[];
  branchNotes: string[];
}

const HALF_PAIRS = halfGroups.map((group) => ({
  ...group,
  pairs: new Set([group.members, group.members[1] + group.members[0]]),
}));

function packTracks(rawEdges: Omit<RelationEdge, 'track'>[]): { edges: RelationEdge[]; trackCount: number } {
  const sorted = [...rawEdges].sort((a, b) => {
    const spanDiff = (a.maxCol - a.minCol) - (b.maxCol - b.minCol);
    if (spanDiff !== 0) return spanDiff;
    if (a.minCol !== b.minCol) return a.minCol - b.minCol;
    return a.id.localeCompare(b.id);
  });
  const trackEndCols: number[] = [];
  const edges = sorted.map((edge) => {
    let track = trackEndCols.findIndex((endCol) => edge.minCol > endCol);
    if (track < 0) {
      track = trackEndCols.length;
      trackEndCols.push(edge.maxCol);
    } else {
      trackEndCols[track] = edge.maxCol;
    }
    return { ...edge, track };
  });
  return { edges, trackCount: trackEndCols.length };
}

function makeEdge(
  id: string,
  kind: string,
  label: string,
  text: string,
  tone: RelationTone,
  nodes: RelationNode[],
): Omit<RelationEdge, 'track'> {
  const cols = nodes.map(({ col }) => col);
  return {
    id,
    kind,
    label,
    text,
    tone,
    cols,
    nodes,
    minCol: cols[0]!,
    maxCol: cols[cols.length - 1]!,
  };
}

export function buildBaziRelationGraph(columns: readonly GraphPillarColumn[]): RelationGraphData {
  const validStems: Array<{ col: number; colData: GraphPillarColumn }> = [];
  const validBranches: Array<{ col: number; colData: GraphPillarColumn }> = [];
  columns.forEach((colData, col) => {
    if (colData.isUnknown) return;
    if (colData.gan && isStem(colData.gan)) validStems.push({ col, colData });
    if (colData.zhi && isBranch(colData.zhi)) validBranches.push({ col, colData });
  });

  const stemRaw: Omit<RelationEdge, 'track'>[] = [];
  const stemNotes: string[] = [];
  for (let i = 0; i < validStems.length; i++) {
    for (let j = i + 1; j < validStems.length; j++) {
      const a = validStems[i]!;
      const b = validStems[j]!;
      const ganA = a.colData.gan;
      const ganB = b.colData.gan;
      const elA = a.colData.stemElement ?? getWuxing(ganA);
      const elB = b.colData.stemElement ?? getWuxing(ganB);
      const nodes: RelationNode[] = [
        { col: a.col, char: ganA, element: elA },
        { col: b.col, char: ganB, element: elB },
      ];
      const pair = `${ganA}${ganB}`;
      if (isStemHe(ganA, ganB)) {
        const wuxing = TIAN_GAN_HE[ganA as keyof typeof TIAN_GAN_HE]?.wuxing ?? '';
        const text = `${pair}可合化为${wuxing}`;
        stemNotes.push(text);
        stemRaw.push(makeEdge(`stem-he-${a.col}-${b.col}`, 'tianhe', `合化${wuxing}`, text, 'good', nodes));
      } else if (isStemChong(ganA, ganB)) {
        const text = `${pair}可相冲`;
        stemNotes.push(text);
        stemRaw.push(makeEdge(`stem-chong-${a.col}-${b.col}`, 'tianchong', '相冲', text, 'bad', nodes));
      }
    }
  }

  const branchRaw: Omit<RelationEdge, 'track'>[] = [];
  const branchNotes: string[] = [];
  const coveredTriplePairs = new Set<string>();

  for (let i = 0; i < validBranches.length; i++) {
    for (let j = i + 1; j < validBranches.length; j++) {
      for (let k = j + 1; k < validBranches.length; k++) {
        const a = validBranches[i]!;
        const b = validBranches[j]!;
        const c = validBranches[k]!;
        const zhis = [a.colData.zhi, b.colData.zhi, c.colData.zhi];
        const members = new Set(zhis);
        if (members.size !== 3) continue;
        for (const group of branchFormationGroups) {
          if (![...group.members].every((member) => members.has(member))) continue;
          const shortType = group.name === '三合局' ? '三合' : '三会';
          const label = `${shortType}${group.element}`;
          const text = `${zhis.join('')}${shortType}${group.element}局`;
          branchNotes.push(text);
          branchRaw.push(makeEdge(
            `branch-triple-${group.name}-${a.col}-${b.col}-${c.col}`,
            group.name,
            label,
            text,
            'good',
            [a, b, c].map((item) => ({
              col: item.col,
              char: item.colData.zhi,
              element: item.colData.branchElement ?? getWuxing(item.colData.zhi),
            })),
          ));
          for (const [p1, p2] of [[a.col, b.col], [a.col, c.col], [b.col, c.col]]) {
            coveredTriplePairs.add(`${p1}:${p2}:${group.element}`);
          }
        }
      }
    }
  }

  for (let i = 0; i < validBranches.length; i++) {
    for (let j = i + 1; j < validBranches.length; j++) {
      const a = validBranches[i]!;
      const b = validBranches[j]!;
      const zhiA = a.colData.zhi;
      const zhiB = b.colData.zhi;
      const pair = `${zhiA}${zhiB}`;
      const nodes: RelationNode[] = [
        { col: a.col, char: zhiA, element: a.colData.branchElement ?? getWuxing(zhiA) },
        { col: b.col, char: zhiB, element: b.colData.branchElement ?? getWuxing(zhiB) },
      ];
      if (isLiuhe(zhiA, zhiB)) {
        const wuxing = LIUHE_WUXING[zhiA as keyof typeof LIUHE_WUXING] ?? '';
        const text = `${pair}六合为${wuxing}`;
        branchNotes.push(text);
        branchRaw.push(makeEdge(`branch-liuhe-${a.col}-${b.col}`, 'liuhe', `六合${wuxing}`, text, 'good', nodes));
      }
      for (const half of HALF_PAIRS) {
        if (!half.pairs.has(pair)) continue;
        if (coveredTriplePairs.has(`${a.col}:${b.col}:${half.element}`)) continue;
        const text = `${pair}可半合为${half.element}`;
        branchNotes.push(text);
        branchRaw.push(makeEdge(`branch-banhe-${a.col}-${b.col}-${half.element}`, 'banhe', `半合${half.element}`, text, 'good', nodes));
      }
      if (isLiuchong(zhiA, zhiB)) {
        const text = `${pair}可相冲`;
        branchNotes.push(text);
        branchRaw.push(makeEdge(`branch-chong-${a.col}-${b.col}`, 'liuchong', '相冲', text, 'bad', nodes));
      }
      if (isLiuhai(zhiA, zhiB)) {
        const text = `${pair}可相害`;
        branchNotes.push(text);
        branchRaw.push(makeEdge(`branch-hai-${a.col}-${b.col}`, 'liuhai', '相害', text, 'warn', nodes));
      }
      if (isLiupo(zhiA, zhiB)) {
        const text = `${pair}可相破`;
        branchNotes.push(text);
        branchRaw.push(makeEdge(`branch-po-${a.col}-${b.col}`, 'po', '相破', text, 'warn', nodes));
      }
      const xingSubtype = getSanxingPairType(zhiA, zhiB);
      if (xingSubtype) {
        const isSelf = xingSubtype === '自刑';
        const label = isSelf ? '自刑' : '相刑';
        const text = isSelf ? `${pair}可自刑` : `${pair}相刑`;
        branchNotes.push(text);
        branchRaw.push(makeEdge(`branch-xing-${a.col}-${b.col}`, 'xing', label, text, 'warn', nodes));
      }
    }
  }

  const packedStems = packTracks(stemRaw);
  const packedBranches = packTracks(branchRaw);

  return {
    columns: [...columns],
    stemEdges: packedStems.edges,
    branchEdges: packedBranches.edges,
    stemTrackCount: packedStems.trackCount,
    branchTrackCount: packedBranches.trackCount,
    stemNotes: Array.from(new Set(stemNotes)),
    branchNotes: Array.from(new Set(branchNotes)),
  };
}
