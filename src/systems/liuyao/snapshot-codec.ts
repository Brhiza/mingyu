import { sameJsonValue } from '../../core/json-value';
import { asRecord } from '../../lib/record-coerce';
import { getLiuyaoChangeRelations, getPrimaryLiuyaoChangeRelation } from './change';

function readV1Line(value: unknown) {
  const line = asRecord(value);
  if (!line || !Object.hasOwn(line, 'changeRelation')) return value;
  const changed = asRecord(line.changedYao);
  const { changeRelation, ...current } = line;
  try {
    const relations = changed ? getLiuyaoChangeRelations(
      line.wuxing as string, changed.wuxing as string,
      line.najiaDizhi as string, changed.dizhi as string, changed.isVoid as boolean,
    ) : [];
    if (changeRelation !== getPrimaryLiuyaoChangeRelation(relations)) return value;
    if (line.changeRelations !== undefined && !sameJsonValue(line.changeRelations, relations)) return value;
    return { ...current, changeRelations: relations };
  } catch {
    return value;
  }
}

function readChart(value: unknown) {
  const data = asRecord(value);
  const lines = data?.yaosDetail;
  if (!Array.isArray(lines)) return value;
  const decoded = lines.map(readV1Line);
  return decoded.some((line, index) => line !== lines[index]) ? { ...data, yaosDetail: decoded } : value;
}

/** Read the untagged V1 single-value relation in point and range snapshots. */
export function decodeLiuyaoSnapshotData(value: unknown): unknown {
  const data = asRecord(value);
  const saved = data?.branches;
  if (data?.kind !== 'range' || !Array.isArray(saved)) return readChart(value);
  const branches = saved.map((item: unknown) => {
    const branch = asRecord(item);
    if (!branch) return item;
    const chart = readChart(branch.data);
    return chart === branch.data ? item : { ...branch, data: chart };
  });
  return branches.some((branch, index) => branch !== saved[index]) ? { ...data, branches } : value;
}
