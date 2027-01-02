import { zodLocalesPlugin } from './zod-locales-plugin.mjs';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { register } from 'tsx/esm/api';
import { build } from 'vite';
import { bundleLicensePlugin } from './bundle-licenses.mjs';
import { CLI_PRESETS as PRESETS } from './verify-cli-presets.mjs';

const { values } = parseArgs({
  args: process.argv.slice(process.argv[2] === '--' ? 3 : 2),
  options: {
    methods: { type: 'string' },
    preset: { type: 'string' },
    name: { type: 'string' },
    'out-dir': { type: 'string' },
    'list-presets': { type: 'boolean' },
  },
});
if (values['list-presets']) {
  console.log('可用预设分组：');
  for (const [name, methods] of Object.entries(PRESETS)) {
    console.log(`  ${name}: ${methods.join(', ')}`);
  }
  process.exit(0);
}

if (values.preset && values.methods) {
  throw new Error('--preset 与 --methods 不能同时指定。');
}
if (values.preset && !Object.hasOwn(PRESETS, values.preset)) {
  throw new Error(`未知预设：${values.preset}。运行 --list-presets 查看可用预设。`);
}
const requestedMethods = values.preset
  ? PRESETS[values.preset]
  : (values.methods ?? '').split(',').map((method) => method.trim()).filter(Boolean);
if (!requestedMethods.length) {
  throw new Error('用法：node scripts/build-cli-variant.mjs --preset <预设名> 或 --methods <方法1,方法2> [--name <输出后缀>]');
}
const keepMethods = new Set(requestedMethods);
const suffix = values.name ?? values.preset ?? requestedMethods[0];
if (!/^[a-z0-9][a-z0-9_-]*$/i.test(suffix)) {
  throw new Error(`无效的输出后缀：${suffix}`);
}

const isIdentStart = (ch) => /[A-Za-z_$]/.test(ch);
const isIdentPart = (ch) => /[A-Za-z0-9_$]/.test(ch);

function skipSpaceAndComments(code, pos) {
  const len = code.length;
  while (pos < len) {
    const ch = code[pos];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { pos++; continue; }
    if (ch === '/' && code[pos + 1] === '/') {
      pos += 2;
      while (pos < len && code[pos] !== '\n') pos++;
      continue;
    }
    if (ch === '/' && code[pos + 1] === '*') {
      pos += 2;
      while (pos < len && !(code[pos] === '*' && code[pos + 1] === '/')) pos++;
      pos = Math.min(len, pos + 2);
      continue;
    }
    break;
  }
  return pos;
}

function skipQuoted(code, pos, quote) {
  pos++;
  while (pos < code.length) {
    if (code[pos] === '\\') { pos += 2; continue; }
    if (code[pos] === quote) return pos + 1;
    pos++;
  }
  throw new Error(`未闭合的字符串字面量（偏移 ${pos}）`);
}

function skipTemplate(code, pos) {
  pos++;
  while (pos < code.length) {
    if (code[pos] === '\\') { pos += 2; continue; }
    if (code[pos] === '`') return pos + 1;
    if (code[pos] === '$' && code[pos + 1] === '{') {
      pos = findMatchingClose(code, pos + 1, '{', '}') + 1;
      continue;
    }
    pos++;
  }
  throw new Error(`未闭合的模板字符串（偏移 ${pos}）`);
}

function skipRegex(code, pos) {
  pos++;
  let inClass = false;
  while (pos < code.length) {
    const ch = code[pos];
    if (ch === '\\') { pos += 2; continue; }
    if (ch === '[') inClass = true;
    else if (ch === ']') inClass = false;
    else if (ch === '/' && !inClass) {
      pos++;
      while (pos < code.length && /[a-z]/i.test(code[pos])) pos++;
      return pos;
    }
    pos++;
  }
  throw new Error(`未闭合的正则字面量（偏移 ${pos}）`);
}

function canStartRegex(code, slashPos) {
  let prev = slashPos - 1;
  while (prev >= 0 && /\s/.test(code[prev])) prev--;
  if (prev < 0) return true;
  const ch = code[prev];
  if ('=(:,;[!&|?{}~^+-*%<>'.includes(ch)) return true;
  if (isIdentPart(ch)) {
    let start = prev;
    while (start > 0 && isIdentPart(code[start - 1])) start--;
    const word = code.slice(start, prev + 1);
    return word === 'return' || word === 'throw' || word === 'case' || word === 'typeof' || word === 'void' || word === 'in' || word === 'of';
  }
  return false;
}

function advanceToken(code, pos) {
  const ch = code[pos];
  if (ch === "'" || ch === '"') return skipQuoted(code, pos, ch);
  if (ch === '`') return skipTemplate(code, pos);
  if (ch === '/' && code[pos + 1] === '/') {
    pos += 2;
    while (pos < code.length && code[pos] !== '\n') pos++;
    return pos;
  }
  if (ch === '/' && code[pos + 1] === '*') {
    pos += 2;
    while (pos < code.length && !(code[pos] === '*' && code[pos + 1] === '/')) pos++;
    return Math.min(code.length, pos + 2);
  }
  if (ch === '/' && canStartRegex(code, pos)) return skipRegex(code, pos);
  return pos + 1;
}

function findMatchingClose(code, openPos, openCh, closeCh) {
  let depth = 0;
  for (let pos = openPos; pos < code.length;) {
    const ch = code[pos];
    if (ch === openCh) { depth++; pos++; continue; }
    if (ch === closeCh) {
      depth--;
      if (depth === 0) return pos;
      pos++;
      continue;
    }
    pos = advanceToken(code, pos);
  }
  throw new Error(`未找到匹配的 ${closeCh}（起始偏移 ${openPos}）`);
}

function findTableObjectOpen(code, file, tableName) {
  for (let pos = 0; pos < code.length;) {
    const ch = code[pos];
    if (ch === "'" || ch === '"' || ch === '`' || ch === '/') {
      pos = advanceToken(code, pos);
      continue;
    }
    if (isIdentStart(ch) && code.startsWith('const', pos) && (pos === 0 || !isIdentPart(code[pos - 1])) && !isIdentPart(code[pos + 5] ?? '')) {
      let cur = skipSpaceAndComments(code, pos + 5);
      if (code.startsWith(tableName, cur) && !isIdentPart(code[cur + tableName.length] ?? '')) {
        cur = skipSpaceAndComments(code, cur + tableName.length);
        // Optional TS type annotation `: ... =`
        if (code[cur] === ':') {
          cur++;
          let dParen = 0, dBracket = 0, dBrace = 0, dAngle = 0;
          while (cur < code.length) {
            const c = code[cur];
            if (c === '=' && code[cur + 1] !== '>' && dParen === 0 && dBracket === 0 && dBrace === 0 && dAngle === 0) break;
            if (c === '(') dParen++; else if (c === ')') dParen--;
            else if (c === '[') dBracket++; else if (c === ']') dBracket--;
            else if (c === '{') dBrace++; else if (c === '}') dBrace--;
            else if (c === '<') dAngle++; else if (c === '>' && code[cur - 1] !== '=') dAngle = Math.max(0, dAngle - 1);
            cur = advanceToken(code, cur);
          }
        }
        if (code[cur] === '=') {
          cur = skipSpaceAndComments(code, cur + 1);
          if (code[cur] === '{') return cur;
        }
      }
      pos += 5;
      continue;
    }
    pos++;
  }
  throw new Error(`${file} 中找不到方法表 ${tableName}`);
}

function methodTable(code, file, tableName) {
  const openPos = findTableObjectOpen(code, file, tableName);
  const closePos = findMatchingClose(code, openPos, '{', '}');
  const entries = [];
  let pos = skipSpaceAndComments(code, openPos + 1);

  while (pos < closePos) {
    let method;
    if (code[pos] === "'" || code[pos] === '"') {
      const endQuote = skipQuoted(code, pos, code[pos]);
      method = code.slice(pos + 1, endQuote - 1);
      pos = endQuote;
    } else if (isIdentStart(code[pos])) {
      let end = pos + 1;
      while (end < closePos && isIdentPart(code[end])) end++;
      method = code.slice(pos, end);
      pos = end;
    } else {
      throw new Error(`无法裁剪 ${tableName} 中的属性：${code.slice(pos, Math.min(closePos, pos + 40))}`);
    }

    pos = skipSpaceAndComments(code, pos);
    if (code[pos] !== ':') {
      throw new Error(`无法裁剪 ${tableName} 中的属性：${method}`);
    }
    const start = skipSpaceAndComments(code, pos + 1);
    let end = start;
    let dParen = 0, dBracket = 0, dBrace = 0;
    while (end < closePos) {
      const ch = code[end];
      if (ch === ',' && dParen === 0 && dBracket === 0 && dBrace === 0) break;
      if (ch === '(') dParen++; else if (ch === ')') dParen--;
      else if (ch === '[') dBracket++; else if (ch === ']') dBracket--;
      else if (ch === '{') dBrace++; else if (ch === '}') dBrace--;
      end = advanceToken(code, end);
    }
    let trimmedEnd = end;
    while (trimmedEnd > start && /\s/.test(code[trimmedEnd - 1])) trimmedEnd--;
    entries.push({ method, start, end: trimmedEnd });
    pos = end < closePos && code[end] === ',' ? skipSpaceAndComments(code, end + 1) : end;
  }

  return entries;
}

function pruneMethodTable(code, file, tableName) {
  const omitted = methodTable(code, file, tableName).filter(({ method }) => !keepMethods.has(method));
  for (const { method, start, end } of omitted.reverse()) {
    const text = `async () => { throw new Error(${JSON.stringify(`当前单科精简包未包含术数：${method}`)}); }`;
    code = code.slice(0, start) + text + code.slice(end);
  }
  return { code, map: null };
}

const prunePlugin = {
  name: 'mingyu-prune-methods',
  enforce: 'pre',
  transform(code, id) {
    const file = id.replaceAll('\\', '/');
    if (file.endsWith('/src/calculate.ts')) {
      return pruneMethodTable(code, file, 'calculators');
    }
    const handlerFile = /\/src\/prompt\/reprompt\/(birth|divination|reference)\.ts$/.exec(file);
    if (handlerFile) {
      return pruneMethodTable(code, file, `${handlerFile[1]}Handlers`);
    }
    return null;
  },
};

const rootDir = resolve(import.meta.dirname, '..');
const calculatorFile = join(rootDir, 'src', 'calculate.ts');
const available = new Set(methodTable(readFileSync(calculatorFile, 'utf8'), calculatorFile, 'calculators').map(({ method }) => method));
const unknown = [...keepMethods].filter((method) => !available.has(method));
if (unknown.length) throw new Error(`未知术数：${unknown.join(', ')}`);
const { unregister } = register();
const { enabledRandomDivinationMethods } = await import('../src/core/random-methods.ts').finally(unregister);
if (keepMethods.has('random-divination') && !enabledRandomDivinationMethods([...keepMethods]).length) {
  throw new Error('random-divination 需要同时包含候选术数，例如 meihua 或 tarot。');
}
const outDir = values['out-dir'] ? resolve(values['out-dir']) : join(rootDir, 'dist-cli');
const fileName = `mingyu-${suffix}.mjs`;

await build({
  root: rootDir,
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  define: { __MINGYU_BROWSER_ASSETS__: 'false', __MINGYU_WORKER_ASSETS__: 'false', __MINGYU_CLI_METHODS__: JSON.stringify([...keepMethods]) },
  ssr: { target: 'node', noExternal: true },
  plugins: [zodLocalesPlugin(), prunePlugin, bundleLicensePlugin(rootDir, 'cli')],
  build: {
    ssr: 'src/cli.ts',
    outDir,
    emptyOutDir: false,
    target: 'node22',
    minify: true,
    rolldownOptions: {
      output: {
        entryFileNames: fileName,
        codeSplitting: false,
      },
    },
  },
});

const outPath = join(outDir, fileName);
const sizeBytes = statSync(outPath).size;
console.log(`已生成单科精简包：${outPath} (${(sizeBytes / 1024).toFixed(1)} KiB, 包含方法: ${[...keepMethods].join(', ')})`);
