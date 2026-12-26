import { asRecord } from '../lib/record-coerce';

export class RemoteInputStructureError extends Error {
  constructor() {
    super('请求资料的字段、列表或嵌套层级超过远端校验限制。');
  }
}

const maxObjectFields = 512;
export const maxMetricFields = 1_024;
export const maxSnapshotArrayLength = 4_096;
const inputStructureLimits = { nodes: 2_000, fields: 1_024, array: 256, depth: 16 };
// Full saved charts can have tens of thousands of nodes and year-long result lists.
const snapshotStructureLimits = { nodes: 64_000, fields: 64_000, array: maxSnapshotArrayLength, depth: 32 };

export function checkRemoteJsonPrefix(text: string) {
  // Use the widest valid object here. The parsed check enforces the lower
  // limit everywhere except range-branch metrics.
  if (text.length < 4_096 || !text.trimStart().startsWith('{')) return;
  const end = Math.min(text.length, 32_768);
  const objectWidths: number[] = [];
  let inString = false;
  for (let index = 0; index < end; index++) {
    const char = text.charCodeAt(index);
    if (char === 34) inString = !inString;
    else if (inString) {
      if (char === 92) index++;
    } else if (char === 123) objectWidths.push(0);
    else if (char === 125) objectWidths.pop();
    else if (char === 58 && objectWidths.length && ++objectWidths[objectWidths.length - 1] > maxMetricFields) {
      throw new RemoteInputStructureError();
    }
  }
}

export function checkRemoteRequestStructure(source: unknown, snapshotPath: readonly string[] = []) {
  const snapshot = snapshotPath.length
    ? asRecord(snapshotPath.reduce<unknown>((value, key) => asRecord(value)?.[key], source))
    : undefined;
  const rangeBranches = snapshot?.method === 'astrolabe-range' || snapshot?.method === 'qizheng-range'
    ? asRecord(snapshot.data)?.branches : undefined;

  function isMetric(value: unknown) {
    const metric = asRecord(value);
    if (!metric) return false;
    const fields = Object.keys(metric);
    return fields.length === (Object.hasOwn(metric, 'circularPeriod') ? 5 : 4)
      && ['first', 'last', 'min', 'max'].every((field) => Object.hasOwn(metric, field))
      && fields.every((field) => typeof metric[field] === 'number' && Number.isFinite(metric[field]));
  }

  function check(value: unknown, limits: typeof inputStructureLimits, skip?: object) {
    let remainingNodes = limits.nodes;
    let remainingFields = limits.fields;
    function visit(node: unknown, depth: number, rangeBranch = false, metrics = false) {
      if (skip && node === skip) return;
      if (--remainingNodes < 0 || depth > limits.depth) throw new RemoteInputStructureError();
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) {
        if (node.length > limits.array || node.length > remainingNodes) throw new RemoteInputStructureError();
        for (const item of node) visit(item, depth + 1, node === rangeBranches);
        return;
      }
      const fields = Object.keys(node);
      const record = node as Record<string, unknown>;
      remainingFields -= fields.length;
      if (remainingFields < 0 || fields.length > remainingNodes || (fields.length > maxObjectFields
          && (!metrics || fields.length > maxMetricFields || !fields.every((field) => isMetric(record[field]))))) {
        throw new RemoteInputStructureError();
      }
      for (const field of fields) visit(record[field], depth + 1, false, rangeBranch && field === 'metrics');
    }
    visit(value, 0);
  }

  check(source, inputStructureLimits, snapshot);
  if (snapshot) check(snapshot, snapshotStructureLimits);
}

/** 对远端传入 JSON 应用字段宽度与嵌套上限，已存盘快照走较宽额度。 */
export function checkRemoteJsonStructure(value: unknown, snapshot?: readonly string[] | 'root') {
  if (snapshot === 'root') {
    checkRemoteRequestStructure({ result: value }, ['result']);
  } else {
    checkRemoteRequestStructure(value, snapshot);
  }
}
