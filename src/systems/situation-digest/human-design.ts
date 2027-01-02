import rules from './field-rules.json';
import { arrayField, digestFields, extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestHumanDesign(rec: DigestRecord): string[] {
  const channels = arrayField<{ id?: string }>(rec.definedChannels).map((channel) => channel.id).filter(Boolean).join('、');
  const base = extractDigest({ ...rec, channels: channels || '无（全开放反映者）' }, rules.humanDesign);
  const composite = rec.composite as {
    newlyDefinedCenters?: string[];
    channels?: { dominance?: unknown[] };
  } | undefined;
  if (composite) {
    const domCount = composite.channels?.dominance?.length ?? 0;
    const newCenters = composite.newlyDefinedCenters?.length ?? 0;
    return [
      ...base,
      ...digestFields([
        ['合图张力', `主导通道 ${domCount} 条，合图新点亮中心 ${newCenters} 个。`],
      ]),
    ];
  }
  const def = rec.definition as { nameZh?: string; componentCount?: number } | undefined;
  const definedCount = arrayField(rec.definedCenters).length;
  const openCount = arrayField(rec.undefinedCenters).length;
  return [
    ...base,
    ...digestFields([
      ['中心结构', (definedCount || openCount) && `${def?.nameZh ?? '能量中心'}（${definedCount} 定义 / ${openCount} 开放）。`],
    ]),
  ];
}
