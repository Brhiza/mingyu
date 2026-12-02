import type { ChannelMeta, CircuitGroupId, SubCircuitId } from './constants';

type Group = Exclude<CircuitGroupId, 'integration'>;
type Share = { count: number; ratio: number };

export const CIRCUIT_GROUP_LABELS: Record<Group, string> = {
  individual: '个体', tribal: '部落', collective: '集体',
};

export const SUBCIRCUIT_LABELS: Record<SubCircuitId, string> = {
  integration: '整合', knowing: '知晓', centering: '自我中心',
  ego: '意志', defense: '防卫', understanding: '理解', sensing: '感知',
};

export function calculateCircuitryBalance(definedChannels: readonly ChannelMeta[]) {
  const groupCounts: Record<Group, number> = { individual: 0, tribal: 0, collective: 0 };
  const subCounts: Record<SubCircuitId, number> = {
    integration: 0, knowing: 0, centering: 0, ego: 0, defense: 0, understanding: 0, sensing: 0,
  };
  for (const { circuitGroup, subCircuit } of definedChannels) {
    // Integration has its own subcircuit and contributes to the individual total.
    groupCounts[circuitGroup === 'integration' ? 'individual' : circuitGroup]++;
    subCounts[subCircuit]++;
  }
  const totalDefinedChannels = definedChannels.length;
  const shares = <Key extends string>(counts: Record<Key, number>) =>
    Object.fromEntries(Object.entries<number>(counts).map(([key, count]) => [
      key, { count, ratio: totalDefinedChannels ? count / totalDefinedChannels : 0 },
    ])) as Record<Key, Share>;
  return { totalDefinedChannels, groups: shares(groupCounts), subcircuits: shares(subCounts) };
}
