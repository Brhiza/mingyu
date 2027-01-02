import { createReadStream } from 'node:fs';
import { DomainError } from '../core/domain-error';
import { normalizeOutputLanguage } from '../core/output-language';

interface ParsedArgs {
  command?: string;
  positionals: string[];
  flags: Map<string, string | boolean>;
}

const jsonInputValues = ['method', 'input', 'input-file', 'lang', 'output-language'];
const commonValues = ['output'];
const commandValues: Record<string, readonly string[]> = {
  methods: [],
  schema: ['method'],
  prompts: ['method'],
  calculate: jsonInputValues,
  reprompt: [...jsonInputValues, 'result', 'result-file',
    'token', 'token-file', 'question', 'current-time', 'prompt'],
};
const commandBooleans: Record<string, readonly string[]> = {
  calculate: ['stdin', 'compact'],
  reprompt: ['stdin'],
};

export function parseArgs(argv: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | boolean>();
  const setFlag = (key: string, value: string | boolean) => {
    if (flags.has(key) && flags.get(key) !== value) {
      throw new DomainError('INPUT_VALIDATION_ERROR', `选项 --${key} 重复提供且值不一致。`, { path: key });
    }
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
    if (token === '-v') { setFlag('version', true); continue; }
    if (!token.startsWith('--')) {
      if (token.startsWith('-') && token !== '-') {
        throw new DomainError('INPUT_VALIDATION_ERROR', `未知选项：${token}。`, { path: '' });
      }
      positionals.push(token);
      continue;
    }
    const eq = token.indexOf('=');
    const key = token.slice(2, eq === -1 ? undefined : eq);
    if (allValues.has(key)) {
      const value = eq === -1 ? argv[i + 1] : token.slice(eq + 1);
      if (!value || (eq === -1 && (value.startsWith('--') || value === '-h'))) {
        throw new DomainError('INPUT_VALIDATION_ERROR', `--${key} 缺少参数值。`, { path: key });
      }
      setFlag(key, value);
      if (eq === -1) i++;
    } else {
      const value = eq === -1 ? undefined : token.slice(eq + 1);
      if (value !== undefined && value !== 'true' && value !== 'false') {
        throw new DomainError('INPUT_VALIDATION_ERROR', `--${key} 只接受 true 或 false。`, { path: key });
      }
      setFlag(key, value === undefined || value === 'true');
    }
  }

  const [command, ...rest] = positionals;
  if (flagBool(flags, 'version') && !command) {
    return { command: 'version', positionals: [], flags };
  }
  if (command === 'help' || flagBool(flags, 'help')) {
    return { command: 'help', positionals: rest, flags };
  }
  if (command && !Object.hasOwn(commandValues, command)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', `未知命令：${command}。运行 --help 查看可用命令。`, { path: '' });
  }
  const allowed = new Set(['help', 'version', 'pretty', ...commonValues, ...(commandValues[command ?? ''] ?? []),
    ...(Object.hasOwn(commandBooleans, command ?? '') ? commandBooleans[command!] : [])]);
  for (const key of flags.keys()) {
    if (!allowed.has(key)) {
      throw new DomainError('INPUT_VALIDATION_ERROR', `${command ?? 'CLI'} 不支持 --${key}。`, { path: key });
    }
  }
  if (flags.has('lang') && flags.has('output-language') &&
      normalizeOutputLanguage(flags.get('lang')) !== normalizeOutputLanguage(flags.get('output-language'))) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '选项 --lang 与 --output-language 的值不一致。', { path: 'outputLanguage' });
  }
  const maxPositionals = command === 'reprompt' ? 2
    : command === 'calculate' ? (flags.has('method') ? 1 : 2)
    : command === 'schema' || command === 'prompts' ? (flags.has('method') ? 0 : 1)
    : 0;
  if (rest.length > maxPositionals) {
    throw new DomainError('INPUT_VALIDATION_ERROR', `${command} 的位置参数过多。`, { path: '' });
  }
  return { command, positionals: rest, flags };
}

export function flagString(flags: Map<string, string | boolean>, name: string): string | undefined {
  const value = flags.get(name);
  return typeof value === 'string' ? value : undefined;
}

export function readLanguageFlag(flags: ParsedArgs['flags']): string | undefined {
  return flagString(flags, 'lang') ?? flagString(flags, 'output-language');
}

export function flagBool(flags: Map<string, string | boolean>, name: string): boolean {
  return flags.get(name) === true || flags.get(name) === 'true';
}

export const MAX_CLI_STDIN_BYTES = 16 * 1024 * 1024;
export const MAX_CLI_FILE_BYTES = 64 * 1024 * 1024;

export function isBrokenPipeError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' && 'code' in error && error.code === 'EPIPE');
}

export function installBrokenPipeHandler(
  stream: Pick<NodeJS.WritableStream, 'on'>,
  onBrokenPipe?: () => void,
): (error: unknown) => void {
  const handler = (error: unknown) => {
    if (isBrokenPipeError(error)) {
      onBrokenPipe?.();
      return;
    }
    throw error;
  };
  stream.on('error', handler);
  return handler;
}

export async function readCliFile(filePath: string, label: string): Promise<string> {
  const stream = createReadStream(filePath);
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  try {
    for await (const chunk of stream) {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      totalBytes += buf.byteLength;
      if (totalBytes > MAX_CLI_FILE_BYTES) {
        stream.destroy();
        throw new DomainError('PAYLOAD_TOO_LARGE', `${label}超出 64 MiB 上限，请精简文件后重试。`, { path: '' });
      }
      chunks.push(buf);
    }
    return Buffer.concat(chunks, totalBytes).toString('utf8');
  } catch (error) {
    stream.destroy();
    if (error instanceof DomainError) throw error;
    const code = error && typeof error === 'object' && 'code' in error ? error.code : undefined;
    if (code === 'ENOENT') {
      throw new DomainError('INPUT_VALIDATION_ERROR', `${label}不存在：${filePath}`, { path: '', cause: error });
    }
    if (code === 'EISDIR') {
      throw new DomainError('INPUT_VALIDATION_ERROR', `${label}路径是目录而非文件：${filePath}`, { path: '', cause: error });
    }
    if (code === 'ENOTDIR') {
      throw new DomainError('INPUT_VALIDATION_ERROR', `${label}父路径包含非目录文件：${filePath}`, { path: '', cause: error });
    }
    if (code === 'EACCES' || code === 'EPERM') {
      throw new DomainError('INPUT_VALIDATION_ERROR', `无权限读取${label}：${filePath}`, { path: '', cause: error });
    }
    throw error;
  }
}

function assertStdinSize(byteLength: number): void {
  if (byteLength > MAX_CLI_STDIN_BYTES) {
    throw new DomainError('PAYLOAD_TOO_LARGE', '标准输入超出 16 MiB 上限，请改用 --input-file 传入或精简请求体。', { path: 'input' });
  }
}

async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of process.stdin) {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    totalBytes += buf.byteLength;
    if (totalBytes > MAX_CLI_STDIN_BYTES) {
      process.stdin.destroy?.();
      assertStdinSize(totalBytes);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, totalBytes).toString('utf8');
}

export async function resolveJsonInput(
  flags: ParsedArgs['flags'],
  positionalJson?: string,
  stdinText?: string,
): Promise<unknown> {
  const readStdin = async () => {
    if (stdinText !== undefined) {
      assertStdinSize(Buffer.byteLength(stdinText, 'utf8'));
      return stdinText;
    }
    return readStdinText();
  };
  const inputFile = flagString(flags, 'input-file');
  if (inputFile) return JSON.parse(await readCliFile(inputFile, '输入文件'));
  const inline = flagString(flags, 'input') ?? positionalJson;
  if (inline !== undefined) return JSON.parse(inline === '-' ? await readStdin() : inline);
  const explicitStdin = flags.get('stdin');
  if (explicitStdin === false) {
    throw new DomainError('INPUT_VALIDATION_ERROR', '已通过 --stdin=false 禁用标准输入，请改用 --input 或 --input-file。', { path: 'input' });
  }
  if (flagBool(flags, 'stdin') || stdinText !== undefined || !process.stdin.isTTY) {
    const text = (await readStdin()).trim();
    if (text) return JSON.parse(text);
  }
  throw new DomainError('INPUT_VALIDATION_ERROR', '缺少 JSON 输入，请使用 --input \'...\'、--input-file <路径> 或标准输入传入。', { path: 'input' });
}

export function countJsonSources(flags: ParsedArgs['flags'], positionalJson?: string) {
  return Number(flags.has('input')) + Number(flags.has('input-file'))
    + Number(flagBool(flags, 'stdin')) + Number(positionalJson !== undefined);
}
