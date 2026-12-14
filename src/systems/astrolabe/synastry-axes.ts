export const axes = [['asc', 'desc'], ['mc', 'ic'], ['true_node', 'south_node']] as const;
const mirrorToPrimary = new Map<string, string>(axes.map(([primary, mirror]) => [mirror, primary]));
export const canonicalAxisId = (id: string) => mirrorToPrimary.get(id) ?? id;

/** 五大相位的推运命中按「动点→本命点」有向配对。只在两端都命中时优先主端。
 * 例如对南交点拱 4.5° 可入返照盘，镜像的北交点六合却超出 4°，不能直接删南交点。
 * 保持实际入选项的原排序；旧摘要无点 ID 时不猜测轴对。 */
export function uniqueFlowAxisContacts<T extends {
  moving?: unknown; natal?: unknown; transitBody?: unknown; natalPoint?: unknown;
}>(items: readonly T[]): T[] {
  const chosen = new Map<string, { index: number; penalty: number }>();
  const omitted = new Set<number>();
  items.forEach((item, index) => {
    const moving = item.moving ?? item.transitBody;
    const natal = item.natal ?? item.natalPoint;
    if (typeof moving !== 'string' || typeof natal !== 'string' || !moving || !natal) return;
    const a = canonicalAxisId(moving), b = canonicalAxisId(natal);
    const key = `${a}:${b}`;
    const penalty = Number(moving !== a) + Number(natal !== b);
    const prev = chosen.get(key);
    if (prev && prev.penalty <= penalty) {
      omitted.add(index);
      return;
    }
    if (prev) omitted.add(prev.index);
    chosen.set(key, { index, penalty });
  });
  return items.filter((_, index) => !omitted.has(index));
}
export const axisSelectionNote = '上升/下降、天顶/天底、北/南交点按轴去重。跨盘与中点盘先取命中主端较多者，再比相对容许度。同等命中优先保留上升、天顶、北交点，同轴优先保留黄经较小的主端。行运与年度同步按每人、每颗动星分别去重。';

type Point = { id: string; longitude: number };
type Aspect = { orbRatio: number; deviation: number };
type Ranked<T extends Aspect> = { penalty: number; mirror: number; entry: T };

// A主端/B对端与A对端/B主端在几何上等价。两者都命中时若按遍历顺序取第一条，
// 交换两人就可能将上升替换为下降，改变沟通分。这里只对等价轴容忍浮点尾差，不放宽命中容许度。
export function retainAxisMatch<T extends Aspect>(matches: Map<string, Ranked<T>>, key: string, a: Point, b: Point, entry: T) {
  const firstMirror = mirrorToPrimary.has(a.id);
  const penalty = Number(firstMirror) + Number(mirrorToPrimary.has(b.id));
  const main = firstMirror ? b : a;
  const mirror = penalty === 1 ? axes.findIndex(([id]) => id === main.id) * 360 + main.longitude : 0;
  const old = matches.get(key);
  if (old) {
    const ratioDelta = entry.orbRatio - old.entry.orbRatio;
    const degreeDelta = entry.deviation - old.entry.deviation;
    const order = penalty - old.penalty || (Math.abs(ratioDelta) > 1e-10 ? ratioDelta : 0)
      || (Math.abs(degreeDelta) > 1e-10 ? degreeDelta : 0) || mirror - old.mirror;
    if (order >= 0) return;
  }
  matches.set(key, { penalty, mirror, entry });
}
