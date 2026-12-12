import { readFile } from 'node:fs/promises';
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
  if (command && command !== 'help' && !Object.hasOwn(commandValues, command)) {
    throw new DomainError('INPUT_VALIDATION_ERROR', `未知命令：${command}。`, { path: '' });
  }
  const allowed = new Set(['help', 'pretty', ...commonValues, ...(commandValues[command ?? ''] ?? []),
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

async function readStdinText(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function resolveJsonInput(
  flags: ParsedArgs['flags'],
  positionalJson?: string,
  stdinText?: string,
): Promise<unknown> {
  const readStdin = async () => (stdinText !== undefined ? stdinText : readStdinText());
  const inputFile = flagString(flags, 'input-file');
  if (inputFile) return JSON.parse(await readFile(inputFile, 'utf8'));
  const inline = flagString(flags, 'input') ?? positionalJson;
  if (inline !== undefined) return JSON.parse(inline === '-' ? await readStdin() : inline);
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
