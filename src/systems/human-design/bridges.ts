import { CHANNELS, type CenterId, type ChannelMeta } from './constants';
import type { HumanDesignData } from '../human-design';

/** 一个缺门可能同时接通多条通道。只记录新增通道实际连接的本命连通分量。 */
export function bridgeTopology(data: Pick<HumanDesignData, 'definition' | 'activatedGates'>) {
  const centerToComponent = new Map<CenterId, number>();
  data.definition.components.forEach((component, index) => component.forEach(center => centerToComponent.set(center, index)));
  const natalSet = new Set(data.activatedGates.map(g => g.gate));
  const crossIslandChannels: ChannelMeta[] = [];
  const byGate = new Map<number, { channels: ChannelMeta[]; islands: Set<number> }>();
  for (const ch of CHANNELS) {
    const first = centerToComponent.get(ch.centers[0]);
    const second = centerToComponent.get(ch.centers[1]);
    if (first !== undefined && second !== undefined && first !== second) crossIslandChannels.push(ch);
    const [a, b] = ch.gates;
    if (natalSet.has(a) === natalSet.has(b)) continue;
    const missing = natalSet.has(a) ? b : a;
    const bridge = byGate.get(missing) ?? { channels: [], islands: new Set<number>() };
    bridge.channels.push(ch);
    if (first !== undefined) bridge.islands.add(first);
    if (second !== undefined) bridge.islands.add(second);
    byGate.set(missing, bridge);
  }
  const bridges = [...byGate].flatMap(([missing, { channels, islands }]) => {
    if (islands.size < 2) return [];
    const linked = [...islands].sort((a, b) => a - b).map(i => i + 1);
    const involved = channels.filter(ch => ch.centers.every(center => centerToComponent.has(center))
      ? centerToComponent.get(ch.centers[0]) !== centerToComponent.get(ch.centers[1])
      : ch.centers.some(center => centerToComponent.has(center)));
    const label = involved.map(ch => ch.id).join('+') + '缺' + missing;
    return [{ missing, linked, channels: involved, label }];
  });
  return { centerToComponent, bridges, crossIslandChannels };
}
