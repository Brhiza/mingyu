import labels from './data/pillar-labels.json';
import type { PillarName } from './pillars';

export const pillarLabels: Readonly<Record<PillarName, string>> = labels.full;
export const shortPillarLabels: Readonly<Record<PillarName, string>> = labels.short;
export const pillarPositions = Object.keys(shortPillarLabels) as readonly PillarName[];
