import { readFile, writeFile } from 'node:fs/promises';
import { z } from 'zod';
import { calculate, inputSchemas, type Method } from './core';
import { getPromptCatalog } from './catalog';
import { enabledInputSchema, enabledMethods } from './mcp';
import { randomDivinationSchema } from './systems/random-divination';
import { createRepromptRequest, methodLabels } from './schema';
import { toCompactResult, type CompactableCalculationResult } from './compact';
import { reprompt } from './reprompt';
import { DomainError, formatDomainErrorBody, unsupportedMethod } from './domain-error';
import { normalizeAgentToolInput } from './tool-input-normalizer';

declare const __MINGYU_CLI_METHODS__: readonly Method[] | undefined;

interface ParsedArgs {
  command?: string;
  positionals: string[];
  flags: Map<string, string | boolean>;
}

const commonValues = ['output'];
const commandValues: Record<string, readonly string[]> = {
  methods: [],
  schema: ['method'],
  prompts: ['method'],
  calculate: ['method', 'input', 'input-file', 'lang', 'output-language'],
  reprompt: ['method', 'input', 'input-file', 'lang', 'output-language', 'result', 'result-file',
    'token', 'token-file', 'question', 'current-time', 'prompt'],
};
const commandBooleans: Record<string, readonly string[]> = {
  calculate: ['stdin', 'compact'],
  reprompt: ['stdin'],
};

function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | boolean>();
  const setFlag = (key: string, value: string | boolean) => {
    if (flags.has(key) && flags.get(key) !== value) throw new Error(`选项 --${key} 重复提供且值不一致。`);
    flags.set(key, value);
  };
  // Flags may precede the command. The group of value-taking names is shared
  // for scanning, then each flag is checked against the selected command.
  const allValues = new Set([...commonValues, ...Object.values(commandValues).flat()]);

  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token === '-h') { setFlag('help', true); continue; }
    if (!token.startsWith('--')) {
      if (token.startsWith('-') && token !== '-') throw new Error(`未知选项：${token}。`);
      positionals.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    const key = token.slice(2, eq === -1 ? undefined : eq);
    if (allValues.has(key)) {
      const value = eq === -1 ? argv[i + 1] : token.slice(eq + 1);
      if (!value || (eq === -1 && (value.startsWith('--') || value === '-h'))) throw new Error(`--${key} 缺少参数值。`);
      setFlag(key, value);
      if (eq === -1) i++;
    } else {
      const value = eq === -1 ? undefined : token.slice(eq + 1);
      if (value !== undefined && value !== 'true' && value !== 'false') throw new Error(`--${key} 只接受 true 或 false。`);
      setFlag(key, value === undefined || value === 'true');
    }
  }

  const [command, ...rest] = positionals;
  if (command && command !== 'help' && !Object.hasOwn(commandValues, command)) throw new Error(`未知命令：${command}。`);
  const allowed = new Set(['help', 'pretty', ...commonValues, ...(commandValues[command ?? ''] ?? []),
    ...(Object.hasOwn(commandBooleans, command ?? '') ? commandBooleans[command!] : [])]);
  for (const key of flags.keys()) if (!allowed.has(key)) throw new Error(`${command ?? 'CLI'} 不支持 --${key}。`);
  if (flags.has('lang') && flags.has('output-language') && flags.get('lang') !== flags.get('output-language')) {
    throw new Error('选项 --lang 与 --output-language 的值不一致。');
  }
  const maxPositionals = command === 'reprompt' ? 2
    : command === 'calculate' ? (flags.has('method') ? 1 : 2)
    : command === 'schema' || command === 'prompts' ? (flags.has('method') ? 0 : 1)
    : 0;
  if (rest.length > maxPositionals) throw new Error(`${command} 的位置参数过多。`);
  return { command, positionals: rest, flags };
}

function flagString(flags: Map<string, string | boolean>, name: string): string | undefined {
  const value = flags.get(name);
  return typeof value === 'string' ? value : undefined;
}

function flagBool(flags: Map<string, string | boolean>, name: string): boolean {
  return flags.get(name) === true || flags.get(name) === 'true';
}

async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function resolveJsonInput(
  flags: Map<string, string | boolean>,
  positionalJson?: string,
  required = true,
): Promise<unknown> {
  const inputFile = flagString(flags, 'input-file');
  if (inputFile) {
    return JSON.parse(await readFile(inputFile, 'utf8'));
  }
  const inline = flagString(flags, 'input') ?? positionalJson;
  if (inline !== undefined) {
    if (inline === '-') {
      return JSON.parse(await readStdinText());
    }
    return JSON.parse(inline);
  }
  if (flagBool(flags, 'stdin') || !process.stdin.isTTY) {
    const text = (await readStdinText()).trim();
    if (text) return JSON.parse(text);
  }
  if (!required) return undefined;
  throw new Error('缺少 JSON 输入，请使用 --input \'...\'、--input-file <路径> 或标准输入传入。');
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
    await emitOutput({ methods: enabled, labels }, flags);
    return;
  }

  if (command === 'schema') {
    const target = flagString(flags, 'method') ?? positionals[0];
    const selected = target ? [assertEnabledMethod(target, enabled)] : [...enabled];
    await emitOutput(
      {
        methods: Object.fromEntries(selected.map((m) => [m, z.toJSONSchema(m === 'random-divination' ? randomDivinationSchema(enabled) : inputSchemas[m])])),
        reprompt: z.toJSONSchema(createRepromptRequest(selected)),
      },
      flags,
    );
    return;
  }

  if (command === 'prompts') {
    const target = flagString(flags, 'method') ?? positionals[0];
    const selected = target ? [assertEnabledMethod(target, enabled)] : [...enabled];
    await emitOutput({ methods: getPromptCatalog(selected) }, flags);
    return;
  }

  if (command === 'calculate') {
    const methodFlag = flagString(flags, 'method');
    const method = assertEnabledMethod(methodFlag ?? positionals[0], enabled);
    const json = positionals[methodFlag ? 0 : 1];
    const sources = Number(flags.has('input')) + Number(flags.has('input-file'))
      + Number(flagBool(flags, 'stdin')) + Number(json !== undefined);
    if (sources > 1) throw new Error('计算只能提供一种 JSON 输入来源。');
    const rawInput = await resolveJsonInput(flags, json);
    const langFlag = flagString(flags, 'lang') ?? flagString(flags, 'output-language');
    const mergedRaw =
      langFlag && rawInput && typeof rawInput === 'object' && !Array.isArray(rawInput) && !('outputLanguage' in rawInput)
        ? { ...(rawInput as Record<string, unknown>), outputLanguage: langFlag }
        : rawInput;
    const input = enabledInputSchema(method, enabled).parse(normalizeAgentToolInput(method, mergedRaw));
    const result = await calculate(method, input, { enabledMethods: enabled }) as CompactableCalculationResult;
    const stdoutData = flagBool(flags, 'compact') ? await toCompactResult(result) : result;
    await emitOutput(stdoutData, flags, result);
    return;
  }

  if (command === 'reprompt') {
    const [first, second, ...extra] = positionals;
    const firstIsJson = first === '-' || /^\s*[\[{]/.test(first ?? '');
    const positionalMethod = firstIsJson ? undefined : first;
    const positionalJson = firstIsJson ? first : second;
    if (extra.length || (firstIsJson && second !== undefined)) throw new Error('追问的位置参数过多。');

    const sources = ['result-file', 'result', 'token-file', 'token'].filter((key) => flags.has(key));
    const payloadSources = Number(flags.has('input')) + Number(flags.has('input-file'))
      + Number(flagBool(flags, 'stdin')) + Number(positionalJson !== undefined);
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

    const overrides = {
      question: flagString(flags, 'question'),
      currentTime: flagString(flags, 'current-time'),
      outputLanguage: flagString(flags, 'lang') ?? flagString(flags, 'output-language'),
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

    const result = await reprompt(request, { enabledMethods: enabled });
    await emitOutput(result, flags);
    return;
  }

  throw new Error(`未知命令：${command}。运行 --help 查看可用命令。`);
}

main().catch((error) => {
  const payload = formatDomainErrorBody(error, {
    legacy: 'cli',
    legacyInputPath: 'input',
    internalMessage: error instanceof Error ? error.message : String(error),
  });
  if (error instanceof SyntaxError) payload.error = error.message;
  process.stderr.write(`${JSON.stringify(payload, null, 2)}\n`);
  process.exitCode = 1;
});
