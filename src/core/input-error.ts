import type { ZodIssue } from 'zod';

import { errorFieldLabels } from './input-field-labels';

interface InputIssue {
  path?: PropertyKey[];
  message?: string;
  code?: string;
  expected?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  keys?: string[];
}

const typeNames: Record<string, string> = {
  string: '文字',
  number: '数字',
  int: '整数',
  boolean: '选项',
  array: '列表',
  object: '完整资料',
};

const MAX_INPUT_ISSUES = 25;
const MAX_ISSUE_MESSAGE = 160;
const MAX_ISSUE_PATH = 256;
const MAX_INPUT_MESSAGE = 1_024;
const MAX_ISSUE_METADATA_SIZE = 2_048;
const MAX_ISSUE_METADATA_DEPTH = 16;
const MAX_ISSUE_KEYS = 10;

function shorten(value: string, limit: number): string {
  return value.length <= limit ? value : value.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

function fieldLabel(key: string): string {
  return Object.hasOwn(errorFieldLabels, key) ? errorFieldLabels[key] : key;
}

export function formatInputIssueMessage(issue: InputIssue, unknownKey?: string): string {
  if (issue.code === 'unrecognized_keys') {
    const field = unknownKey === undefined ? '' : `（${shorten(fieldLabel(unknownKey), 80)}）`;
    return `包含未识别的字段${field}，请检查输入。`;
  }
  if (issue.code === 'custom' && issue.message) return issue.message;
  if (issue.message && /^[\u4e00-\u9fff]/.test(issue.message)) return issue.message;
  switch (issue.code) {
    case 'invalid_type':
      return `请填写有效的${typeNames[issue.expected ?? ''] ?? '资料'}。`;
    case 'too_small':
      return `数值或长度${issue.inclusive === false ? '必须大于' : '不能小于'} ${issue.minimum}。`;
    case 'too_big':
      return `数值或长度${issue.inclusive === false ? '必须小于' : '不能大于'} ${issue.maximum}。`;
    case 'invalid_format':
      return '格式不正确，请检查输入。';
    case 'invalid_value':
      return '所选取值不在支持范围内，请重新选择。';
    case 'invalid_union':
      return '填写的数据结构不完整或格式不匹配，请检查输入。';
    default:
      if (!issue.message) return '输入无效，请检查填写内容。';
      return /[\u4e00-\u9fff]/.test(issue.message) ? issue.message : '输入内容格式或取值不符合要求，请检查后重试。';
  }
}

function* boundedInputIssues<T extends InputIssue>(issues: readonly T[], prefix: readonly PropertyKey[] = []) {
  let remainingIssues = MAX_INPUT_ISSUES;
  for (const issue of issues) {
    if (remainingIssues === 0) break;
    const path: (string | number)[] = [];
    let remainingPath = MAX_ISSUE_PATH;
    for (const part of [...prefix.slice(0, MAX_ISSUE_PATH), ...(issue.path ?? []).slice(0, MAX_ISSUE_PATH)]) {
      if (remainingPath <= 0) break;
      const bounded = typeof part === 'number' ? part : shorten(String(part), remainingPath);
      path.push(bounded);
      remainingPath -= String(bounded).length + 1;
    }
    const code = issue.code ?? 'custom';
    if (code === 'unrecognized_keys' && issue.keys?.length) {
      for (const unknownKey of issue.keys.slice(0, remainingIssues)) {
        remainingIssues--;
        yield {
          issue,
          path: remainingPath > 0 ? [...path, shorten(unknownKey, remainingPath)] : path,
          code,
          unknownKey,
        };
      }
    } else {
      remainingIssues--;
      yield { issue, path, code, unknownKey: undefined };
    }
  }
}

export function collectInputIssues(issues: readonly InputIssue[], prefix: readonly PropertyKey[] = []) {
  return Array.from(boundedInputIssues(issues, prefix), ({ issue, path, code, unknownKey }) => ({
    path,
    message: shorten(formatInputIssueMessage(issue, unknownKey), MAX_ISSUE_MESSAGE),
    code,
  }));
}

// Union branches and refinement parameters can contain nested metadata. Share one budget across each issue.
function boundIssueMetadata(value: unknown, budget: { remaining: number }, depth = 0): unknown {
  budget.remaining--;
  if (depth >= MAX_ISSUE_METADATA_DEPTH) return undefined;
  if (typeof value === 'bigint') value = value.toString();
  if (typeof value === 'string') {
    if (budget.remaining === 0) return '';
    const bounded = shorten(value, Math.min(MAX_ISSUE_MESSAGE, budget.remaining));
    budget.remaining -= bounded.length;
    return bounded;
  }
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const bounded: unknown[] = [];
    for (let i = 0; i < value.length && budget.remaining > 0; i++) {
      bounded.push(boundIssueMetadata(value[i], budget, depth + 1));
    }
    return bounded;
  }
  const record = value as Record<string, unknown>;
  const entries: [string, unknown][] = [];
  for (const key in record) {
    if (budget.remaining <= 1) break;
    if (!Object.hasOwn(record, key)) continue;
    const boundedKey = shorten(key, Math.min(MAX_ISSUE_MESSAGE, budget.remaining - 1));
    budget.remaining -= boundedKey.length;
    let property = record[key];
    if (record.code === 'unrecognized_keys') {
      if (key === 'message') property = formatInputIssueMessage({ code: 'unrecognized_keys' });
      if (key === 'keys' && Array.isArray(property)) property = property.slice(0, MAX_ISSUE_KEYS);
    }
    entries.push([boundedKey, boundIssueMetadata(property, budget, depth + 1)]);
  }
  return Object.fromEntries(entries);
}

export function serializeZodIssues(issues: readonly ZodIssue[]) {
  return Array.from(boundedInputIssues(issues), ({ issue, path, code, unknownKey }) => {
    if (code === 'unrecognized_keys') {
      // Each expanded issue describes one field. Copying the full list would multiply the payload.
      const keys = unknownKey === undefined ? [] : [shorten(unknownKey, MAX_ISSUE_MESSAGE)];
      return { path, message: formatInputIssueMessage(issue, unknownKey), code, keys };
    }
    const { path: _path, message, code: _code, ...metadata } = issue;
    const boundedMetadata = boundIssueMetadata(metadata, { remaining: MAX_ISSUE_METADATA_SIZE }) as Record<string, unknown>;
    return { ...boundedMetadata, path, message: shorten(message, MAX_ISSUE_MESSAGE), code };
  });
}

export function formatCollectedInputIssues(issues: ReturnType<typeof collectInputIssues>): string {
  const message = issues.map(({ path, message }) => {
    const field = path.length ? path.map((part) => fieldLabel(String(part))).join(' / ') : '资料';
    return `${field}：${message}`;
  }).join('\n');
  return shorten(message, MAX_INPUT_MESSAGE);
}

export function formatInputError(error: unknown): string {
  if (error && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues)) {
    const first: unknown = error.issues[0];
    if (error instanceof Error && typeof first === 'object' && first !== null
        && 'path' in first && typeof first.path === 'string') return error.message;
    return formatCollectedInputIssues(collectInputIssues(error.issues));
  }
  if (error instanceof SyntaxError) return '参数格式有误，请检查输入内容。';
  if (error instanceof Error) {
    const msg = error.message.trim();
    if (msg && /[\u4e00-\u9fff]/.test(msg)) return msg;
    return '排盘参数有误或计算未完成，请检查输入资料。';
  }
  return '计算失败';
}
