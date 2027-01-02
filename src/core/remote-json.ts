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

function firstNonWhitespaceIndex(text: string): number {
  for (let index = 0; index < text.length; index++) {
    const char = text.charCodeAt(index);
    if (char !== 32 && char !== 9 && char !== 10 && char !== 13) return index;
  }
  return -1;
}

export function checkRemoteJsonPrefix(text: string) {
  // Scan the entire JSON payload in a single O(N) pass before JSON.parse so
  // padded bodies cannot bypass a prefix window. The parsed check enforces the
  // lower maxObjectFields limit everywhere except range-branch metrics.
  const start = firstNonWhitespaceIndex(text);
  if (start < 0) return;
  const len = text.length;
  const rootChar = text.charCodeAt(start);
  if (rootChar !== 123 && rootChar !== 91) return;
  const maxDepth = snapshotStructureLimits.depth;
  const maxEntries = snapshotStructureLimits.nodes;
  const containerKind = new Uint8Array(maxDepth + 1);
  const containerCount = new Int32Array(maxDepth + 1);
  const containerHasValue = new Uint8Array(maxDepth + 1);
  let depth = 0;
  let totalEntries = 0;
  // Track nextSlash monotonically across the whole payload so sparse backslashes
  // never trigger repeated O(N) scans from short string literals.
  let nextSlash = text.indexOf('\\', start);
  if (nextSlash < 0) nextSlash = len;
  for (let index = start; index < len; index++) {
    const char = text.charCodeAt(index);
    if (char === 34) {
      if (depth > 0 && containerKind[depth] === 2) containerHasValue[depth] = 1;
      let pos = index + 1;
      let nextQuote = text.indexOf('"', pos);
      if (nextQuote < 0) return;
      while (nextSlash < nextQuote) {
        if (nextSlash >= pos) {
          pos = nextSlash + 2;
          if (nextQuote < pos) {
            nextQuote = text.indexOf('"', pos);
            if (nextQuote < 0) return;
          }
        }
        nextSlash = text.indexOf('\\', pos);
        if (nextSlash < 0) nextSlash = len;
      }
      index = nextQuote;
    } else if (char === 123 || char === 91) {
      if (depth > 0 && containerKind[depth] === 2) containerHasValue[depth] = 1;
      if (depth >= maxDepth) throw new RemoteInputStructureError();
      depth++;
      containerKind[depth] = char === 123 ? 1 : 2;
      containerCount[depth] = 0;
      containerHasValue[depth] = 0;
    } else if (char === 125) {
      if (depth > 0 && containerKind[depth] === 1) depth--;
    } else if (char === 93) {
      if (depth > 0 && containerKind[depth] === 2) {
        if (containerHasValue[depth]
          && (++containerCount[depth] > maxSnapshotArrayLength || ++totalEntries > maxEntries)) {
          throw new RemoteInputStructureError();
        }
        depth--;
      }
    } else if (char === 58) {
      if (depth > 0 && containerKind[depth] === 1
        && (++containerCount[depth] > maxMetricFields || ++totalEntries > maxEntries)) {
        throw new RemoteInputStructureError();
      }
    } else if (char === 44) {
      if (depth > 0 && containerKind[depth] === 2) {
        if (++containerCount[depth] > maxSnapshotArrayLength || ++totalEntries > maxEntries) {
          throw new RemoteInputStructureError();
        }
        containerHasValue[depth] = 0;
      }
    } else if (char > 32 && depth > 0 && containerKind[depth] === 2) {
      containerHasValue[depth] = 1;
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
      const record = node as Record<string, unknown>;
      let fieldCount = 0;
      for (const field in record) {
        if (Object.hasOwn(record, field)) fieldCount++;
      }
      remainingFields -= fieldCount;
      if (remainingFields < 0 || fieldCount > remainingNodes) throw new RemoteInputStructureError();
      if (fieldCount > maxObjectFields) {
        if (!metrics || fieldCount > maxMetricFields) throw new RemoteInputStructureError();
        for (const field in record) {
          if (Object.hasOwn(record, field) && !isMetric(record[field])) throw new RemoteInputStructureError();
        }
      }
      for (const field in record) {
        if (Object.hasOwn(record, field)) visit(record[field], depth + 1, false, rangeBranch && field === 'metrics');
      }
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
