import { writeFile } from 'node:fs/promises';
import { APP_VERSION } from './app-version';
import { type Method } from './core';
import { getPromptCatalog } from './catalog';
import { enabledMethods } from './core/enabled-methods';
import { methodLabels } from './schemas/index';
import { DomainError, formatDomainErrorBody, unsupportedMethod } from './core/domain-error';
import { normalizeToolOutputLanguage } from './core/tool-input-normalizer';
import { executeCalculateDetailed, executeReprompt, getMethodJsonSchema, getRepromptJsonSchema } from './core/service';
import {
  countJsonSources, flagBool, flagString, isBrokenPipeError, parseArgs, readCliFile, readLanguageFlag, resolveJsonInput,
} from './lib/cli-options';

export interface CliRunIo {
  stdinText?: string;
  env?: Record<string, string | undefined>;
  availableMethods?: readonly Method[];
  stdout?: (chunk: string) => void;
  stderr?: (chunk: string) => void;
}

function assertEnabledMethod(value: string | undefined, enabled: readonly Method[]): Method {
  if (!value) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '缺少术数方法名（例如 bazi、ziwei、liuyao）。', { path: 'method' });
  }
  if (!enabled.includes(value as Method)) {
    throw unsupportedMethod(`术数不存在或未启用：${value}`);
  }
  return value as Method;
}

function buildHelpText(): string {
  return [
    '命语 V2 本地命令行工具 / Mingyu V2 Standalone CLI (mingyu.mjs)',
    '',
    '用法 / Usage:',
    '  node mingyu.mjs methods',
    '  node mingyu.mjs schema [method]',
    '  node mingyu.mjs prompts [method]',
    '  node mingyu.mjs calculate <method> [--input <json> | --input-file <path>] [--lang <tag>] [--output <path>] [--compact] [--pretty]',
    '  node mingyu.mjs calculate --method <method> <json>',
    '  node mingyu.mjs reprompt [method] (--result-file <path> | --token <token> | --token-file <path>) --question <text> [--lang <tag>] [--prompt <json>] [--current-time <iso>] [--output <path>] [--pretty]',
    '',
    '说明 / Notes:',
    '  - --lang <tag> (或 --output-language <tag>)：可选指定 AI 解读输出语言（如 en、zh-TW、ja、ko、vi 或任意语言）；省略默认简体中文。',
    '  - calculate 传入 --compact 时，仅打印摘要、prompt.text 与 repromptToken（省 Token），--output 仍保存完整盘面文件。',
    '  - calculate 与 reprompt 均支持通过管道（stdin）直接传入 JSON；可用 ENABLED_METHODS 环境变量限制开放方法。',
    '  - reprompt 仅接受一种原盘来源。命令行可补齐 JSON 中省略的追问参数；重复提供的 method 与 question 必须一致。',
  ].join('\n');
}

async function emitOutput(
  stdoutData: unknown,
  flags: Map<string, string | boolean>,
  writeStdout: (chunk: string) => void,
  fileData: unknown = stdoutData,
) {
  const pretty = flagBool(flags, 'pretty');
  const outputPath = flagString(flags, 'output');
  if (outputPath) {
    const fileJson = JSON.stringify(fileData, null, pretty ? 2 : undefined);
    try {
      await writeFile(outputPath, `${fileJson}\n`, 'utf8');
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
      if (code === 'ENOENT') {
        throw new DomainError('INPUT_VALIDATION_ERROR', `输出目录不存在：${outputPath}`, { path: 'output', cause: error });
      }
      if (code === 'EISDIR') {
        throw new DomainError('INPUT_VALIDATION_ERROR', `输出路径是目录而非文件：${outputPath}`, { path: 'output', cause: error });
      }
      if (code === 'ENOTDIR') {
        throw new DomainError('INPUT_VALIDATION_ERROR', `输出路径父级包含非目录文件：${outputPath}`, { path: 'output', cause: error });
      }
      if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
        throw new DomainError('INPUT_VALIDATION_ERROR', `无权限写入输出文件：${outputPath}`, { path: 'output', cause: error });
      }
      if (code === 'ENOSPC') {
        throw new DomainError('INTERNAL_ERROR', `磁盘空间不足，无法写入输出文件：${outputPath}`, { path: 'output', cause: error });
      }
      throw error;
    }
  }
  const stdoutJson = JSON.stringify(stdoutData, null, pretty ? 2 : undefined);
  writeStdout(`${stdoutJson}\n`);
}

async function executeCliArgs(argv: string[], io: CliRunIo): Promise<void> {
  const writeStdout = io.stdout ?? ((chunk: string) => process.stdout.write(chunk));
  const { command, positionals, flags } = parseArgs(argv);
  if (command === 'version') {
    writeStdout(`${APP_VERSION}\n`);
    return;
  }
  if (!command || command === 'help' || flagBool(flags, 'help')) {
    writeStdout(`${buildHelpText()}\n`);
    return;
  }

  const env = io.env ?? process.env;
  const enabled = enabledMethods(env.ENABLED_METHODS, io.availableMethods);

  if (command === 'methods') {
    const labels = Object.fromEntries(enabled.map((m) => [m, methodLabels[m]]));
    return emitOutput({ methods: enabled, labels }, flags, writeStdout);
  }

  if (command === 'schema' || command === 'prompts') {
    const target = flagString(flags, 'method') ?? positionals[0];
    const selected = target ? [assertEnabledMethod(target, enabled)] : [...enabled];
    const payload = command === 'prompts' ? { methods: getPromptCatalog(selected) } : {
      methods: Object.fromEntries(selected.map((method) => [method, getMethodJsonSchema(method, enabled)])),
      reprompt: getRepromptJsonSchema(selected),
    };
    return emitOutput(payload, flags, writeStdout);
  }

  if (command === 'calculate') {
    const methodFlag = flagString(flags, 'method');
    const method = assertEnabledMethod(methodFlag ?? positionals[0], enabled);
    const json = positionals[methodFlag ? 0 : 1];
    const sources = countJsonSources(flags, json);
    if (sources > 1) throw new DomainError('INPUT_VALIDATION_ERROR', '计算只能提供一种 JSON 输入来源。', { path: 'input' });
    const rawInput = await resolveJsonInput(flags, json, io.stdinText);
    const { response, fullResult } = await executeCalculateDetailed({
      method,
      input: rawInput as Record<string, unknown>,
      responseMode: flagBool(flags, 'compact') ? 'compact' : 'full',
      enabled,
      normalize: true,
      normalizerOptions: { outputLanguage: readLanguageFlag(flags) },
    });
    return emitOutput(response, flags, writeStdout, fullResult);
  }

  if (command === 'reprompt') {
    const [first, second, ...extra] = positionals;
    const firstIsJson = first === '-' || /^\s*[\[{]/.test(first ?? '');
    const positionalMethod = firstIsJson ? undefined : first;
    const positionalJson = firstIsJson ? first : second;
    if (extra.length || (firstIsJson && second !== undefined)) {
      throw new DomainError('INPUT_VALIDATION_ERROR', '追问的位置参数过多。', { path: '' });
    }

    const sources = ['result-file', 'result', 'token-file', 'token'].filter((key) => flags.has(key));
    const payloadSources = countJsonSources(flags, positionalJson);
    if (sources.length + payloadSources > 1) {
      throw new DomainError('INPUT_VALIDATION_ERROR', '追问输入来源冲突：--result/--result-file、--token/--token-file 与 JSON 请求体只能提供一种。', { path: '' });
    }

    const source = sources[0];
    let rawPayload: unknown;
    if (source) {
      const value = flagString(flags, source)!;
      const text = source.endsWith('-file')
        ? (await readCliFile(value, source.startsWith('token') ? '令牌文件' : '原盘文件')).trim()
        : value;
      rawPayload = source.startsWith('token') ? { repromptToken: text } : { result: JSON.parse(text) };
    } else {
      rawPayload = await resolveJsonInput(flags, positionalJson, io.stdinText);
    }
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      throw new DomainError('INPUT_VALIDATION_ERROR', '追问请求体必须是 JSON 对象。', { path: '' });
    }
    const request = { ...rawPayload } as Record<string, unknown>;
    // An explicit null must reach the shared request schema unchanged.
    if (request.method !== null) {
      const savedMethod = request.result && typeof request.result === 'object' && !Array.isArray(request.result) && 'method' in request.result
        ? request.result.method : undefined;
      const flagMethod = flagString(flags, 'method');
      const methods = [flagMethod, positionalMethod, request.method, savedMethod].filter((method) => method !== undefined);
      if ((flagMethod !== undefined || positionalMethod !== undefined) && new Set(methods).size > 1) {
        throw new DomainError('REPROMPT_METHOD_MISMATCH', '追问方法冲突：命令行、请求体与原盘中的 method 必须一致。', { path: 'method' });
      }
      if (methods.length) request.method = flagMethod ?? positionalMethod ?? request.method ?? savedMethod;
    }

    normalizeToolOutputLanguage(request, readLanguageFlag(flags));
    const overrides = {
      question: flagString(flags, 'question'),
      currentTime: flagString(flags, 'current-time'),
    };
    for (const [key, value] of Object.entries(overrides)) {
      if (value === undefined) continue;
      if (Object.hasOwn(request, key) && request[key] !== value) {
        throw new DomainError('INPUT_VALIDATION_ERROR', `追问参数冲突：命令行与请求体中的 ${key} 必须一致。`, { path: key });
      }
      request[key] = value;
    }
    const promptRaw = flagString(flags, 'prompt');
    if (promptRaw !== undefined) {
      if (Object.hasOwn(request, 'prompt')) throw new DomainError('INPUT_VALIDATION_ERROR', '追问参数冲突：不能同时在请求体与命令行提供 prompt。', { path: 'prompt' });
      request.prompt = JSON.parse(promptRaw);
    }

    return emitOutput(await executeReprompt({ request, enabled }), flags, writeStdout);
  }
}

export async function runCli(argv: string[], io: CliRunIo = {}): Promise<number> {
  const writeStdout = io.stdout ?? ((chunk: string) => { process.stdout.write(chunk); });
  const writeStderr = io.stderr ?? ((chunk: string) => { process.stderr.write(chunk); });
  const safeStdout = (chunk: string) => {
    try {
      writeStdout(chunk);
    } catch (error) {
      if (!isBrokenPipeError(error)) throw error;
    }
  };
  try {
    await executeCliArgs(argv, { ...io, stdout: safeStdout });
    return 0;
  } catch (error) {
    if (isBrokenPipeError(error)) return 0;
    const payload = formatDomainErrorBody(error, {
      internalMessage: error instanceof Error ? error.message : String(error),
    });
    try {
      writeStderr(`${JSON.stringify(payload, null, 2)}\n`);
    } catch (writeError) {
      if (!isBrokenPipeError(writeError)) throw writeError;
    }
    return 1;
  }
}
