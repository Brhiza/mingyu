import { MAX_VECTOR_OUTLINE_POINTS, type VectorPoint } from './fengshui-store';

export interface CropBox {
  padX: number;
  padY: number;
  nw: number;
  nh: number;
  origWidth: number;
  origHeight: number;
}

export interface Component {
  id: number;
  pixels: number[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  area: number;
}

export function clampPct(v: number): number {
  return Math.round(Math.min(99, Math.max(1, v)) * 10) / 10;
}

export function gridToPct(gx: number, gy: number, box: CropBox): VectorPoint {
  const rx = ((gx - box.padX) / Math.max(1, box.nw)) * 100;
  const ry = ((gy - box.padY) / Math.max(1, box.nh)) * 100;
  return { x: clampPct(rx), y: clampPct(ry) };
}

export function findConnectedComponents(
  mask: Uint8Array,
  size: number,
  predicate: (val: number) => boolean,
  eightConn = false,
): { labels: Int32Array; components: Component[] } {
  const labels = new Int32Array(size * size);
  const components: Component[] = [];
  const queue = new Int32Array(size * size);
  const dx4 = [1, -1, 0, 0];
  const dy4 = [0, 0, 1, -1];
  const dx8 = [1, -1, 0, 0, 1, 1, -1, -1];
  const dy8 = [0, 0, 1, -1, 1, -1, 1, -1];
  const dx = eightConn ? dx8 : dx4;
  const dy = eightConn ? dy8 : dy4;

  let nextId = 1;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const start = y * size + x;
      if (labels[start] !== 0 || !predicate(mask[start]!)) continue;
      const id = nextId++;
      let head = 0;
      let tail = 0;
      queue[tail++] = start;
      labels[start] = id;
      const pixels: number[] = [];
      let minX = x;
      let maxX = x;
      let minY = y;
      let maxY = y;

      while (head < tail) {
        const cur = queue[head++]!;
        pixels.push(cur);
        const cy = Math.floor(cur / size);
        const cx = cur - cy * size;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;

        for (let k = 0; k < dx.length; k++) {
          const nx = cx + dx[k]!;
          const ny = cy + dy[k]!;
          if (nx < 0 || nx >= size || ny < 0 || ny >= size) continue;
          const nIdx = ny * size + nx;
          if (labels[nIdx] === 0 && predicate(mask[nIdx]!)) {
            labels[nIdx] = id;
            queue[tail++] = nIdx;
          }
        }
      }
      components.push({ id, pixels, minX, maxX, minY, maxY, area: pixels.length });
    }
  }
  components.sort((a, b) => b.area - a.area);
  return { labels, components };
}

export function pointLineDist(p: VectorPoint, a: VectorPoint, b: VectorPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) return Math.hypot(p.x - a.x, p.y - a.y);
  return Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
}

export function douglasPeucker(pts: VectorPoint[], eps: number): VectorPoint[] {
  if (pts.length <= 2) return pts;
  let maxDist = 0;
  let idx = 0;
  const first = pts[0]!;
  const last = pts[pts.length - 1]!;
  for (let i = 1; i < pts.length - 1; i++) {
    const d = pointLineDist(pts[i]!, first, last);
    if (d > maxDist) {
      maxDist = d;
      idx = i;
    }
  }
  if (maxDist > eps) {
    const left = douglasPeucker(pts.slice(0, idx + 1), eps);
    const right = douglasPeucker(pts.slice(idx), eps);
    return [...left.slice(0, -1), ...right];
  }
  return [first, last];
}

export function traceOuterOutline(occ: Uint8Array, size: number, box: CropBox): VectorPoint[] {
  let startX = -1;
  let startY = -1;
  outer: for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (occ[y * size + x]) {
        startX = x;
        startY = y;
        break outer;
      }
    }
  }
  if (startX < 0) return [];

  const dirs = [
    [-1, 0], [-1, -1], [0, -1], [1, -1],
    [1, 0], [1, 1], [0, 1], [-1, 1],
  ];
  const startEnterDir = 0;
  const contour: VectorPoint[] = [];
  const visitedEdges = new Set<number>();
  let cx = startX;
  let cy = startY;
  let enterDir = startEnterDir;
  const maxSteps = size * size * 2;

  for (let step = 0; step < maxSteps; step++) {
    let found = false;
    let chosenDir = -1;
    let nx = cx;
    let ny = cy;
    for (let k = 0; k < 8; k++) {
      const d = (enterDir + k) % 8;
      const tx = cx + dirs[d]![0]!;
      const ty = cy + dirs[d]![1]!;
      if (tx >= 0 && tx < size && ty >= 0 && ty < size && occ[ty * size + tx]) {
        chosenDir = d;
        nx = tx;
        ny = ty;
        found = true;
        break;
      }
    }
    if (!found) break;
    // Jacob's stopping criterion: stop when revisiting the directed boundary edge or (startX, startY, startEnterDir).
    const edgeKey = (cy * size + cx) * 8 + chosenDir;
    if (visitedEdges.has(edgeKey)) break;
    visitedEdges.add(edgeKey);
    contour.push({ x: cx + 0.5, y: cy + 0.5 });
    cx = nx;
    cy = ny;
    enterDir = (chosenDir + 5) % 8;
    if (cx === startX && cy === startY && enterDir === startEnterDir) break;
  }

  if (contour.length < 4) return [];
  const mid = Math.floor(contour.length / 2);
  const h1 = douglasPeucker(contour.slice(0, mid + 1), 1.8);
  const h2 = douglasPeucker([...contour.slice(mid), contour[0]!], 1.8);
  const poly = [...h1.slice(0, -1), ...h2.slice(0, -1)];

  for (let i = 0; i < poly.length; i++) {
    const cur = poly[i]!;
    const nxt = poly[(i + 1) % poly.length]!;
    if (Math.abs(cur.x - nxt.x) < 2.2) {
      const mx = (cur.x + nxt.x) / 2;
      cur.x = mx;
      nxt.x = mx;
    }
    if (Math.abs(cur.y - nxt.y) < 2.2) {
      const my = (cur.y + nxt.y) / 2;
      cur.y = my;
      nxt.y = my;
    }
  }

  const mapped = poly.map((p) => gridToPct(p.x, p.y, box));
  const cleaned: VectorPoint[] = [];
  for (let i = 0; i < mapped.length; i++) {
    const prev = mapped[(i - 1 + mapped.length) % mapped.length]!;
    const cur = mapped[i]!;
    const next = mapped[(i + 1) % mapped.length]!;
    if (Math.hypot(cur.x - prev.x, cur.y - prev.y) < 2.5) continue;
    if (pointLineDist(cur, prev, next) < 1.5) continue;
    cleaned.push(cur);
  }
  return cleaned.slice(0, MAX_VECTOR_OUTLINE_POINTS);
}
