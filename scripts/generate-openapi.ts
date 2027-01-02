import { z } from 'zod';
import { APP_VERSION } from '../src/app-version';
import { resolveApiOrigin } from '../src/brand-config';
import { createCalculateRequest, methodEnglishLabels, methodIds, methodLabels } from '../src/schemas/index';
import { isoTime, outputLanguage } from '../src/schemas/shared';
import { getMethodJsonSchema, getRepromptJsonSchema } from '../src/core/method-discovery';
import { domainErrorBodySchema } from '../src/core/domain-error';
import { methodExamples } from './method-examples.mjs';

const jsonObject = z.looseObject({});
const responseFields = {
  version: z.string(),
  method: z.enum(methodIds),
  currentTime: isoTime,
  prompt: z.looseObject({ text: z.string() }),
  outputLanguage,
};
const calculateResponseFields = {
  ...responseFields,
  promptOptions: jsonObject.optional(),
  summary: z.looseObject({
    title: z.string(),
    tags: z.array(z.string()).optional(),
    lines: z.array(z.string()).optional(),
  }).optional(),
};
const fullResponse = z.looseObject({
  ...calculateResponseFields,
  data: jsonObject.describe('Method-specific calculation result / 依术数而定的完整盘面与结果'),
}).meta({ not: { required: ['repromptToken'] } });
const compactResponse = z.strictObject({
  ...calculateResponseFields,
  repromptToken: z.string().min(1),
  pagination: z.strictObject({
    range: jsonObject.optional(),
    page: jsonObject.optional(),
    comparison: jsonObject.optional(),
    period: jsonObject.optional(),
  }).optional(),
});
const repromptResponse = z.strictObject({
  ...responseFields,
  source: z.literal('caller-supplied-result'),
});

function stripSchemaDialect<T>(value: T): T {
  if (Array.isArray(value)) return value.map(stripSchemaDialect) as T;
  if (!value || typeof value !== 'object') return value;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === '$schema') continue;
    out[key] = stripSchemaDialect(entry);
  }
  return out as T;
}

export function generateOpenApiDocument(serverUrl = resolveApiOrigin()) {
  const methodInputSchemas = Object.fromEntries(
    methodIds.map((method) => [method, stripSchemaDialect(getMethodJsonSchema(method, methodIds))]),
  );
  const calculateInputComponents = Object.fromEntries(
    methodIds.map((method) => [`CalculateInput-${method}`, methodInputSchemas[method]]),
  );

  const serviceError = (description: string) => ({
    description,
    content: { 'application/json': { schema: { $ref: '#/components/schemas/ServiceError' } } },
  });
  const remoteErrors = {
    '422': serviceError('Computational budget exceeded / 超出远端计算预算'),
    '503': serviceError('Required data temporarily unavailable / 计算所需资源暂不可用'),
  };
  const unauthorized = serviceError('Missing or invalid Bearer token / 缺少或无效访问令牌');
  return {
    openapi: '3.1.0',
    info: {
      title: 'Mingyu V2 (命语 V2) HTTP REST API',
      version: APP_VERSION,
      description:
        `Stateless Chinese & Western metaphysics calculation and AI prompt engine covering ${methodIds.length} methods (BaZi, Zi Wei Dou Shu, Qi Men Dun Jia, Western Astrology, Tarot, Feng Shui, Almanac, Classics). Supports responseMode: "compact" with repromptToken and optional outputLanguage ("en", "zh-TW", "ja", "ko", "vi", or any language). / 无状态传统术数与占星排盘及 AI 提示词服务，覆盖 ${methodIds.length} 种术数与典籍入口。`,
      license: {
        name: 'MIT',
      },
    },
    servers: [
      {
        url: serverUrl,
        description: 'Current deployment endpoint / 当前部署服务端点',
      },
    ],
    security: [{}, { bearerAuth: [] }],
    components: {
      securitySchemes: {
        bearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Optional Bearer token when ACCESS_TOKEN is configured on the server. / 可选访问令牌，仅当服务端配置 ACCESS_TOKEN 时需要。',
        },
      },
      schemas: stripSchemaDialect({
        ...calculateInputComponents,
        MethodId: {
          type: 'string',
          enum: [...methodIds],
          description: `Enabled ${methodIds.length} method IDs / 已开放的 ${methodIds.length} 种术数方法标识`,
        },
        CalculateRequest: {
          ...z.toJSONSchema(createCalculateRequest(methodIds), { io: 'input' }),
          oneOf: methodIds.map((method) => ({
            type: 'object',
            required: ['method', 'input'],
            properties: {
              method: { const: method },
              input: { $ref: `#/components/schemas/CalculateInput-${method}` },
            },
          })),
          example: {
            method: 'bazi',
            input: methodExamples.bazi,
            responseMode: 'compact',
            outputLanguage: 'en',
          },
        },
        RepromptRequest: getRepromptJsonSchema(methodIds),
        CalculateResponse: {
          oneOf: [
            { $ref: '#/components/schemas/FullCalculateResponse' },
            { $ref: '#/components/schemas/CompactCalculateResponse' },
          ],
        },
        FullCalculateResponse: z.toJSONSchema(fullResponse),
        CompactCalculateResponse: z.toJSONSchema(compactResponse),
        RepromptResponse: z.toJSONSchema(repromptResponse),
        ServiceError: z.toJSONSchema(domainErrorBodySchema),
      }),
    },
    paths: {
      '/api/health': {
        get: {
          operationId: 'getHealth',
          summary: 'Health check / 健康检查',
          responses: {
            '401': unauthorized,
            '200': {
              description: 'Service is healthy / 服务状态正常',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      status: { type: 'string', example: 'ok' },
                      version: { type: 'string', example: APP_VERSION },
                      methodsCount: { type: 'integer', example: methodIds.length },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/methods': {
        get: {
          operationId: 'listMethods',
          summary: 'List enabled method IDs / 列出当前开放的所有术数方法',
          responses: {
            '401': unauthorized,
            '200': {
              description: 'List of enabled method IDs / 成功返回方法 ID 列表',
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: {
                      methods: { type: 'array', items: { $ref: '#/components/schemas/MethodId' } },
                    },
                  },
                },
              },
            },
          },
        },
      },
      '/api/schema': {
        get: {
          operationId: 'getMethodSchema',
          summary: 'Get input JSON Schema for one or all methods / 查询术数输入 JSON Schema',
          parameters: [
            {
              name: 'method',
              in: 'query',
              required: false,
              schema: { $ref: '#/components/schemas/MethodId' },
              description: 'Target method ID; omit for all enabled methods. / 指定单个术数方法名；省略返回全部。',
            },
          ],
          responses: {
            '401': unauthorized,
            '200': { description: 'Method schema(s) and reprompt schema / 返回输入 Schema 与追问 Schema' },
            '400': { description: 'Unknown method or duplicate query param / 方法不存在或参数重复' },
          },
        },
      },
      '/api/prompts': {
        get: {
          operationId: 'getPromptCatalog',
          summary: 'Get prompt topics, schools, and scopes / 查询提示词主题、流派与范围选项',
          parameters: [
            {
              name: 'method',
              in: 'query',
              required: false,
              schema: { $ref: '#/components/schemas/MethodId' },
            },
          ],
          responses: {
            '401': unauthorized,
            '200': { description: 'Prompt catalog / 返回提示词目录' },
            '400': { description: 'Unknown method or duplicate query param / 方法不存在或参数重复' },
          },
        },
      },
      '/api/calculate': {
        post: {
          operationId: 'calculate',
          summary: 'Run deterministic chart/divination calculation & build AI prompt / 执行排盘计算并返回结果与 AI 提示词',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/CalculateRequest' },
              },
            },
          },
          responses: {
            '401': unauthorized,
            '200': {
              description: 'Success, returns full data or a compact reprompt token / 计算成功，返回完整盘面或紧凑追问令牌',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/CalculateResponse' } } },
            },
            '400': serviceError('Validation error or disabled method / 参数校验失败或方法未启用'),
            '413': serviceError('Request body exceeds 1 MiB / 请求体超过 1 MiB'),
            '415': serviceError('Content-Type must be application/json / 请求须使用 application/json'),
            '500': serviceError('Internal error / 服务内部错误'),
            ...remoteErrors,
          },
        },
      },
      '/api/prompt': {
        post: {
          operationId: 'reprompt',
          summary: 'Follow-up prompt from prior result or repromptToken without re-casting / 基于原结果或 repromptToken 免重排追问',
          requestBody: {
            required: true,
            content: {
              'application/json': {
                schema: { $ref: '#/components/schemas/RepromptRequest' },
              },
            },
          },
          responses: {
            '401': unauthorized,
            '200': {
              description: 'Follow-up prompt generated / 生成追问提示词成功',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/RepromptResponse' } } },
            },
            '400': serviceError('Invalid arguments or tampered chart / 参数无效或盘面不一致'),
            '413': serviceError('Request body exceeds 1 MiB / 请求体超过 1 MiB'),
            '415': serviceError('Content-Type must be application/json / 请求须使用 application/json'),
            '500': serviceError('Internal error / 服务内部错误'),
            ...remoteErrors,
          },
        },
      },
    },
    'x-mingyu-method-labels': methodLabels,
    'x-mingyu-method-english-labels': methodEnglishLabels,
    'x-mingyu-method-schemas': methodInputSchemas,
  };
}
