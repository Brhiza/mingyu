import { decodeLiuyaoSnapshotData } from '../../systems/liuyao/snapshot-codec';
import { asRecord } from '../../lib/record-coerce';

/** Prepare an original for display while keeping the stored bytes available for backup. */
export function readDivinationResultSnapshot(method: string, result: unknown): unknown {
  const snapshot = asRecord(result);
  if (!snapshot) return result;
  if (method === 'liuyao') {
    const data = decodeLiuyaoSnapshotData(snapshot.data);
    return data === snapshot.data ? result : { ...snapshot, data };
  }
  if (method === 'random-divination') {
    const data = asRecord(snapshot.data);
    if (data?.selectedMethod === 'liuyao' && asRecord(data.result)?.method === 'liuyao') {
      const nested = readDivinationResultSnapshot('liuyao', data.result);
      if (nested !== data.result) return { ...snapshot, data: { ...data, result: nested } };
    }
  }
  return result;
}
