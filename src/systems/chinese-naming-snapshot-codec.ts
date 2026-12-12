import { sameJsonValue } from '../core/json-value';
import { snapshotTampered } from '../core/snapshot-verify';
import { asRecord } from '../lib/record-coerce';
import type { analyzeChineseNamingRelations, NamingDataPayload } from './chinese-naming-relations';

type NamingRelations = Omit<ReturnType<typeof analyzeChineseNamingRelations>, 'text'>;

/** Read the untagged revisions against the chart reconstructed from the saved input. */
export function decodeChineseNamingSnapshot(
  raw: unknown,
  data: NamingDataPayload,
  relations: NamingRelations,
): NamingDataPayload & { relations: NamingRelations } {
  const current = { ...data, relations };
  const saved = asRecord(raw);
  if (saved) {
    // V1 omitted relations. V2 stored relations before the cross-name and taboo fields.
    if (saved.relations === undefined) {
      if (sameJsonValue(saved, data)) return current;
    } else {
      const savedRelations = asRecord(saved.relations);
      if (savedRelations) {
        const { crossHomophoneConflictCount, crossHomophoneCandidates, tabooConflictCount, tabooAlerts, ...v2 } = relations;
        const addedFields = { crossHomophoneConflictCount, crossHomophoneCandidates, tabooConflictCount, tabooAlerts };
        const v3 = Object.keys(addedFields).some((key) => savedRelations[key] !== undefined);
        if (sameJsonValue(saved, v3 ? current : { ...data, relations: v2 })) return current;
      }
    }
  }
  throw snapshotTampered('起名结果与输入不一致。');
}
