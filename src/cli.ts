import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { calculate, type Method } from './core';
import { getPromptCatalog } from './catalog';
import { enabledInputSchema, enabledMethods } from './mcp';
import { createRepromptRequest, methodLabels } from './schemas/index';
import { toCompactResult, type CompactableCalculationResult } from './core/compact';
import { reprompt } from './reprompt';
import { DomainError, formatDomainErrorBody, unsupportedMethod } from './core/domain-error';
import { normalizeAgentToolInput, normalizeToolOutputLanguage } from './core/tool-input-normalizer';
import { countJsonSources, flagBool, flagString, parseArgs, readLanguageFlag, resolveJsonInput } from './lib/cli-options';

declare const __MINGYU_CLI_METHODS__: readonly Method[] | undefined;

function assertEnabledMethod(value: string | undefined, enabled: readonly Method[]): Method {
  if (!value) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '缺少术数方法名（例如 bazi、ziwei、liuyao）。', { path: 'method' });
  }
  if (!enabled.includes(value as Method)) {
    throw unsupportedMethod(`术数不存在或未启用：${value}`);
  }
  return value as Method;
}

function printHelp() {
  const text = [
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
  process.stdout.write(`${text}\n`);
}

async function emitOutput(stdoutData: unknown, flags: Map<string, string | boolean>, fileData: unknown = stdoutData) {
  const pretty = flagBool(flags, 'pretty');
  const outputPath = flagString(flags, 'output');
  if (outputPath) {
    const fileJson = JSON.stringify(fileData, null, pretty ? 2 : undefined);
    await writeFile(outputPath, `${fileJson}\n`, 'utf8');
  }
  const stdoutJson = JSON.stringify(stdoutData, null, pretty ? 2 : undefined);
  process.stdout.write(`${stdoutJson}\n`);
}

async function main() {
  const { command, positionals, flags } = parseArgs(process.argv.slice(2));
  if (!command || command === 'help' || flagBool(flags, 'help')) {
    printHelp();
    return;
  }

  const available = typeof __MINGYU_CLI_METHODS__ === 'undefined' ? undefined : __MINGYU_CLI_METHODS__;
  const enabled = enabledMethods(process.env.ENABLED_METHODS, available);

  if (command === 'methods') {
    const labels = Object.fromEntries(enabled.map((m) => [m, methodLabels[m]]));
    return emitOutput({ methods: enabled, labels }, flags);
  }

  if (command === 'schema' || command === 'prompts') {
    const target = flagString(flags, 'method') ?? positionals[0];
    const selected = target ? [assertEnabledMethod(target, enabled)] : [...enabled];
    const payload = command === 'prompts' ? { methods: getPromptCatalog(selected) } : {
      methods: Object.fromEntries(selected.map((method) => [method, z.toJSONSchema(enabledInputSchema(method, enabled))])),
      reprompt: z.toJSONSchema(createRepromptRequest(selected)),
    };
    return emitOutput(payload, flags);
  }

  if (command === 'calculate') {
    const methodFlag = flagString(flags, 'method');
    const method = assertEnabledMethod(methodFlag ?? positionals[0], enabled);
    const json = positionals[methodFlag ? 0 : 1];
    const sources = countJsonSources(flags, json);
    if (sources > 1) throw new Error('计算只能提供一种 JSON 输入来源。');
    const rawInput = await resolveJsonInput(flags, json);
    const normalized = normalizeAgentToolInput(method, rawInput, { outputLanguage: readLanguageFlag(flags) });
    const input = enabledInputSchema(method, enabled).parse(normalized);
    const result = await calculate(method, input, { enabledMethods: enabled }) as CompactableCalculationResult;
    const stdoutData = flagBool(flags, 'compact') ? await toCompactResult(result) : result;
    return emitOutput(stdoutData, flags, result);
  }

  if (command === 'reprompt') {
    const [first, second, ...extra] = positionals;
    const firstIsJson = first === '-' || /^\s*[\[{]/.test(first ?? '');
    const positionalMethod = firstIsJson ? undefined : first;
    const positionalJson = firstIsJson ? first : second;
    if (extra.length || (firstIsJson && second !== undefined)) throw new Error('追问的位置参数过多。');

    const sources = ['result-file', 'result', 'token-file', 'token'].filter((key) => flags.has(key));
    const payloadSources = countJsonSources(flags, positionalJson);
    if (sources.length + payloadSources > 1) {
      throw new Error('追问输入来源冲突：--result/--result-file、--token/--token-file 与 JSON 请求体只能提供一种。');
    }

    const source = sources[0];
    let rawPayload: unknown;
    if (source) {
      const value = flagString(flags, source)!;
      const text = source.endsWith('-file') ? (await readFile(value, 'utf8')).trim() : value;
      rawPayload = source.startsWith('token') ? { repromptToken: text } : { result: JSON.parse(text) };
    } else {
      rawPayload = await resolveJsonInput(flags, positionalJson);
    }
    if (!rawPayload || typeof rawPayload !== 'object' || Array.isArray(rawPayload)) {
      throw new DomainError('INPUT_VALIDATION_ERROR', '追问请求体必须是 JSON 对象。', { path: '' });
    }
    const request = { ...rawPayload } as Record<string, unknown>;
    // An explicit null must reach the shared request schema unchanged.
    if (request.method !== null) {
      const savedMethod = request.result && typeof request.result === 'object' && 'method' in request.result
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

    return emitOutput(await reprompt(request, { enabledMethods: enabled }), flags);
  }

  throw new Error(`未知命令：${command}。运行 --help 查看可用命令。`);
}

main().catch((error) => {
  const payload = formatDomainErrorBody(error, {
    legacyInputPath: 'input',
    internalMessage: error instanceof Error ? error.message : String(error),
  });
  process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`);
  process.exitCode = 1;
});
