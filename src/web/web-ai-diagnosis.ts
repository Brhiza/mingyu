import { BUILTIN_AI_BASE_URL, builtinAiTokenHeaders, listModels, type AiConfig } from '../ai';
import { optionalString } from './browser-storage';
import { normalizeWebAiDraft, readBuiltinAiToken } from './web-ai-core';

export interface AiConnectionDiagnosis {
  ok: boolean;
  latencyMs: number;
  modelsCount?: number;
  modelFound?: boolean;
  message: string;
  hint?: string;
}

export interface BuiltinAiStatus {
  builtinEnabled: boolean;
  model?: string;
  tokenRequired?: boolean;
  reason?: string;
}

let cachedBuiltinAiModel: string | undefined;

export function getCachedBuiltinAiModel(): string | undefined {
  return cachedBuiltinAiModel;
}

export function clearCachedBuiltinAiModel(): void {
  cachedBuiltinAiModel = undefined;
}

export function formatWebAiModelLabel(
  config: Pick<AiConfig, 'baseUrl' | 'model'>,
  builtinModel?: string,
): string {
  const raw = config.model.trim();
  if (config.baseUrl.trim() === BUILTIN_AI_BASE_URL || raw === 'builtin') {
    return builtinModel?.trim() || cachedBuiltinAiModel || '站内模型';
  }
  return raw || 'AI 解读';
}

export async function fetchBuiltinAiStatus(
  fetcher: typeof fetch = fetch,
  token = readBuiltinAiToken(),
  signal?: AbortSignal,
): Promise<BuiltinAiStatus> {
  try {
    const res = await fetcher('/api/ai/status', {
      cache: 'no-store', credentials: 'same-origin', redirect: 'error', headers: builtinAiTokenHeaders(token), signal,
    });
    if (!res.ok && res.status !== 401) {
      cachedBuiltinAiModel = undefined;
      return { builtinEnabled: false };
    }
    const data = (await res.json()) as {
      builtinEnabled?: unknown; available?: unknown; model?: unknown; tokenRequired?: unknown; reason?: unknown;
    };
    const model = optionalString(data.model)?.trim();
    const available = res.ok && (data.available ?? data.builtinEnabled) === true;
    cachedBuiltinAiModel = available && model ? model : undefined;
    return {
      builtinEnabled: available,
      ...(available && model && { model }),
      ...(data.tokenRequired === true ? { tokenRequired: true } : {}),
      ...(typeof data.reason === 'string' ? { reason: data.reason } : {}),
    };
  } catch (err) {
    if (signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { builtinEnabled: Boolean(cachedBuiltinAiModel), ...(cachedBuiltinAiModel ? { model: cachedBuiltinAiModel } : {}) };
    }
    cachedBuiltinAiModel = undefined;
    return { builtinEnabled: false };
  }
}

const HTTP_DIAGNOSES: ReadonlyArray<readonly [status: string, diagnosis: Pick<AiConnectionDiagnosis, 'message' | 'hint'>]> = [
  ['401', {
    message: '密钥认证未通过（401）：API 密钥无效或已失效。',
    hint: '请核对密钥是否复制完整（前后不能有空格），或在服务商后台重新生成密钥。',
  }],
  ['402', { message: '账户余额不足（402）：请前往对应服务商后台充值或切换有额度的密钥。' }],
  ['403', { message: '无访问权限（403）：密钥可能缺少模型调用权限，或当前地区受限。' }],
  ['404', { message: '接口路径不存在（404）：请检查地址末尾是否漏写了 /v1。' }],
  ['429', { message: '请求频率超限或配额已用尽（429）：请稍等片刻或更换密钥/模型。' }],
];

const CONNECTION_DIAGNOSES = [
  {
    matches: (error: unknown) => error instanceof Error && error.name === 'TimeoutError',
    message: '连接超时（超过 12 秒无响应）。',
    hint: '请检查当前网络、代理设置，或确认该服务商地址是否可从本机访问。',
  },
  {
    matches: (_error: unknown, message: string) => /failed to fetch|load failed|networkerror/i.test(message),
    message: '浏览器无法直连该接口（跨域限制或网络不可达）。',
    hint: '请换用支持浏览器直连的服务商/中转站，或直接用结果页「复制提示词」免配置粘贴给任意 AI。',
  },
];

export async function diagnoseWebAiConnection(
  cfg: Pick<AiConfig, 'baseUrl' | 'apiKey' | 'model'>,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<AiConnectionDiagnosis> {
  let draft: AiConfig;
  try {
    draft = normalizeWebAiDraft(cfg);
  } catch (err) {
    return { ok: false, latencyMs: 0, message: (err as Error).message };
  }
  const { model } = draft;
  const startedAt = Date.now();
  const latency = () => Math.max(1, Date.now() - startedAt);
  try {
    const models = await listModels(draft, fetchImpl, signal);
    const latencyMs = latency();
    const modelsCount = models.length;
    const measured = `耗时 ${latencyMs}ms`;
    const base = { ok: true, latencyMs, modelsCount };
    if (modelsCount && model) {
      const modelFound = models.includes(model);
      return {
        ...base, modelFound,
        ...(modelFound
          ? { message: `连通正常（${measured}，发现 ${modelsCount} 个可用模型，已确认包含「${model}」）` }
          : {
              message: `接口已连通（${measured}，共 ${modelsCount} 个模型），但列表里未显式出现「${model}」`,
              hint: '部分中转站会隐藏或别名映射模型名；如果确认名称无误，直接保存使用即可。',
            }),
      };
    }
    return { ...base, message: `接口已连通（${measured}${modelsCount ? `，返回 ${modelsCount} 个模型` : ''}）` };
  } catch (err) {
    const failure = { ok: false, latencyMs: latency() };
    const raw = err instanceof Error ? err.message : '';
    const diagnosed = CONNECTION_DIAGNOSES.find(({ matches }) => matches(err, raw));
    if (diagnosed) return { ...failure, message: diagnosed.message, hint: diagnosed.hint };
    const knownStatus = HTTP_DIAGNOSES.find(([status]) => new RegExp(`(?:^|[^\\d])${status}(?:[^\\d]|$)`).test(raw));
    return { ...failure, ...(knownStatus?.[1] ?? { message: raw || '连接检测失败，请检查接口地址、密钥与网络。' }) };
  }
}
