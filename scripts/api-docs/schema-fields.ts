import { readFileSync } from 'node:fs';
import { z } from 'zod';
import { getPromptCatalog } from '../../src/catalog';
import { domainErrorBodySchema, domainErrorStatuses } from '../../src/core/domain-error';
import { getMethodJsonSchema, getRepromptJsonSchema } from '../../src/core/method-discovery';
import { METHOD_CATEGORY_GROUPS, type MethodCategoryGroup } from '../../src/method-registry';
import { inputSchemas, methodEnglishLabels, methodIds, methodLabels, type Method } from '../../src/schemas/index';
import { calendarExamples, methodExamples } from '../method-examples.mjs';

export const LOCAL_API_ORIGIN = 'http://127.0.0.1:8787';
export { calendarExamples };

type JsonSchemaNode = Record<string, unknown>;

export interface FieldRow {
  path: string;
  type: string;
  required: boolean;
  description: string;
}

export interface MethodDocEntry {
  method: Method;
  label: string;
  enLabel: string;
  description: string;
  promptSummary: string;
  fields: FieldRow[];
  examplePayload: { method: Method; input: unknown };
}

export interface MethodDocGroup {
  group: MethodCategoryGroup;
  entries: MethodDocEntry[];
}

export interface ProtocolSummary {
  reprompt: string[];
  errors: string[];
  codes: string[];
}

export interface ApiDocsModel {
  methodCount: number;
  protocol: ProtocolSummary;
  groups: MethodDocGroup[];
}

export function pythonClientExample(origin: string): string {
  const client = readFileSync(new URL('../../examples/http_client.py', import.meta.url), 'utf8');
  const noRedirect = /^class NoRedirect\(HTTPRedirectHandler\):\r?\n(?:    .+\r?\n)+/m.exec(client)?.[0].trimEnd();
  if (!noRedirect) throw new Error('Python HTTP 客户端缺少 NoRedirect 处理器');
  return `import json
import os
from urllib.request import HTTPRedirectHandler, Request, build_opener

${noRedirect}


BASE_URL = (os.getenv('MINGYU_BASE_URL') or ${JSON.stringify(origin)}).rstrip('/')
ACCESS_TOKEN = os.getenv('MINGYU_ACCESS_TOKEN', '')
opener = build_opener(NoRedirect())


def post_api(path, payload):
    headers = {'content-type': 'application/json'}
    if ACCESS_TOKEN:
        headers['authorization'] = f'Bearer {ACCESS_TOKEN}'
    req = Request(f'{BASE_URL}{path}', data=json.dumps(payload, ensure_ascii=False).encode('utf-8'),
                  headers=headers, method='POST')
    with opener.open(req, timeout=30) as resp:
        return json.load(resp)


first = post_api('/api/calculate', {
    'method': 'tarot',
    'input': {'question': '近期工作应注意什么？', 'tarot': {'spread': 'three'}},
    'responseMode': 'compact',
})
print(first['prompt']['text'])
followup = post_api('/api/prompt', {
    'repromptToken': first['repromptToken'],
    'question': '针对这组牌，接下来可以如何行动？',
})
print(followup['prompt']['text'])`;
}

function protocolFields(): ProtocolSummary {
  const reprompt = getRepromptJsonSchema(methodIds);
  const errors = z.toJSONSchema(domainErrorBodySchema);
  return {
    reprompt: Object.keys(reprompt.properties ?? {}),
    errors: Object.keys(errors.properties ?? {}),
    codes: Object.entries(domainErrorStatuses).map(([code, status]) => `${code} (${status})`),
  };
}

function summarizeType(node: JsonSchemaNode): string {
  if ('const' in node) return `const ${JSON.stringify(node.const)}`;
  if (Array.isArray(node.enum)) {
    const preview = node.enum.slice(0, 8).map((v) => JSON.stringify(v)).join(' | ');
    return node.enum.length > 8 ? `enum(${preview} ...共${node.enum.length}项)` : `enum(${preview})`;
  }
  if (node.type === 'object' && node.properties && typeof node.properties === 'object') {
    return 'object';
  }
  const union = (node.oneOf ?? node.anyOf) as JsonSchemaNode[] | undefined;
  if (Array.isArray(union)) {
    const parts = union.map((branch) => {
      if (branch.type === 'object' && branch.properties && typeof branch.properties === 'object') {
        const props = branch.properties as Record<string, JsonSchemaNode>;
        const discriminator = props.kind?.const ?? props.mode?.const ?? props.method?.const;
        if (discriminator !== undefined) return `object(kind/mode=${JSON.stringify(discriminator)})`;
      }
      return summarizeType(branch);
    });
    return [...new Set(parts)].join(' | ');
  }
  if (node.type === 'array') {
    const items = node.items as JsonSchemaNode | undefined;
    return items ? `array<${summarizeType(items)}>` : 'array';
  }
  if (typeof node.type === 'string') {
    const bounds: string[] = [];
    if (typeof node.minimum === 'number') bounds.push(`>=${node.minimum}`);
    if (typeof node.maximum === 'number') bounds.push(`<=${node.maximum}`);
    if (node.format) bounds.push(String(node.format));
    return bounds.length ? `${node.type} (${bounds.join(', ')})` : node.type;
  }
  return 'unknown';
}

function collectFields(
  node: JsonSchemaNode,
  prefix = '',
  required = false,
  depth = 0,
  out: FieldRow[] = [],
): FieldRow[] {
  if (depth > 4) return out;
  const union = (node.oneOf ?? node.anyOf) as JsonSchemaNode[] | undefined;

  if (node.type === 'object' && node.properties && typeof node.properties === 'object') {
    const props = node.properties as Record<string, JsonSchemaNode>;
    const reqSet = new Set(Array.isArray(node.required) ? (node.required as string[]) : []);
    for (const [key, child] of Object.entries(props)) {
      const childPath = prefix ? `${prefix}.${key}` : key;
      const isReq = reqSet.has(key);
      const descParts: string[] = [];
      if (typeof child.description === 'string') descParts.push(child.description);
      if (Array.isArray(child.enum) && child.enum.length > 8) {
        descParts.push(`全部枚举：${child.enum.map((v) => `\`${String(v)}\``).join(' / ')}`);
      }
      out.push({
        path: childPath,
        type: summarizeType(child),
        required: isReq,
        description: descParts.join('；') || '-',
      });
      if (child.type === 'object' && child.properties) {
        collectFields(child, childPath, isReq, depth + 1, out);
      } else if (child.type === 'array' && child.items && typeof child.items === 'object') {
        const itemSchema = child.items as JsonSchemaNode;
        if (itemSchema.type === 'object' && itemSchema.properties) {
          collectFields(itemSchema, `${childPath}[]`, false, depth + 1, out);
        }
      } else if (Array.isArray(child.oneOf ?? child.anyOf)) {
        const branches = (child.oneOf ?? child.anyOf) as JsonSchemaNode[];
        for (const branch of branches) {
          if (branch.type === 'object' && branch.properties) {
            const branchProps = branch.properties as Record<string, JsonSchemaNode>;
            const tag = branchProps.kind?.const ?? branchProps.mode?.const ?? branchProps.method?.const;
            const branchPrefix = tag !== undefined ? `${childPath}[${String(tag)}]` : `${childPath}[分支]`;
            collectFields(branch, branchPrefix, false, depth + 1, out);
          }
        }
      }
    }
    return out;
  }

  if (Array.isArray(union)) {
    for (const branch of union) {
      if (branch.type === 'object' && branch.properties) {
        const branchProps = branch.properties as Record<string, JsonSchemaNode>;
        const tag = branchProps.kind?.const ?? branchProps.mode?.const ?? branchProps.method?.const;
        const branchPrefix = tag !== undefined
          ? `${prefix ? `${prefix}` : ''}[${String(tag)}]`
          : `${prefix ? `${prefix}` : ''}[分支]`;
        collectFields(branch, branchPrefix, required, depth + 1, out);
      }
    }
  }
  return out;
}

function formatPromptCatalogSummary(entry: unknown): string {
  if (!entry || typeof entry !== 'object') return '无额外提示词选项。';
  const parts: string[] = [];
  for (const [k, v] of Object.entries(entry as Record<string, unknown>)) {
    if (k === 'note' && typeof v === 'string') {
      parts.push(`说明：${v}`);
      continue;
    }
    if (Array.isArray(v)) {
      const items = v.map((item) => {
        if (typeof item === 'string') return `\`${item}\``;
        if (item && typeof item === 'object' && 'id' in item) {
          const obj = item as { id: string; label?: string };
          return obj.label ? `\`${obj.id}\`(${obj.label})` : `\`${obj.id}\``;
        }
        return JSON.stringify(item);
      });
      parts.push(`\`${k}\`: ${items.join('、')}`);
    } else if (v && typeof v === 'object') {
      parts.push(`\`${k}\`: ${JSON.stringify(v)}`);
    } else {
      parts.push(`\`${k}\`: \`${String(v)}\``);
    }
  }
  return parts.join('；') || '无额外提示词选项。';
}

function verifyCategoryCoverage(): void {
  const listed = METHOD_CATEGORY_GROUPS.flatMap((g) => g.methods);
  const missing = methodIds.filter((m) => !listed.includes(m));
  if (missing.length) {
    throw new Error(`API 文档分类遗漏方法：${missing.join(', ')}`);
  }
}

export function buildApiDocsModel(): ApiDocsModel {
  verifyCategoryCoverage();
  const catalog = getPromptCatalog(methodIds) as Record<string, unknown>;
  const groups: MethodDocGroup[] = METHOD_CATEGORY_GROUPS.map((group) => ({
    group,
    entries: group.methods.map((method) => {
      const schema = getMethodJsonSchema(method, methodIds) as JsonSchemaNode;
      return {
        method,
        label: methodLabels[method],
        enLabel: methodEnglishLabels[method],
        description: inputSchemas[method].description ?? methodLabels[method],
        promptSummary: formatPromptCatalogSummary(catalog[method]),
        fields: collectFields(schema),
        examplePayload: { method, input: methodExamples[method] },
      };
    }),
  }));
  return {
    methodCount: methodIds.length,
    protocol: protocolFields(),
    groups,
  };
}
