import { zodLocalesPlugin } from './zod-locales-plugin.mjs';
import { readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { register } from 'tsx/esm/api';
import ts from 'typescript';
import { build } from 'vite';
import { bundleLicensePlugin } from './bundle-licenses.mjs';

const PRESETS = {
  bazi: ['bazi', 'bazi-synastry', 'bazi-reverse'],
  ziwei: ['ziwei', 'ziwei-synastry'],
  'bazi-ziwei': ['bazi', 'bazi-synastry', 'bazi-reverse', 'ziwei', 'ziwei-synastry', 'bazi-ziwei'],
  divination: ['liuyao', 'meihua', 'qimen', 'liuren', 'xiaoliuren', 'jinkoujue', 'tarot', 'lenormand'],
  fengshui: ['bazhai', 'xuankong', 'residential', 'almanac'],
  astrology: ['astrolabe', 'astrolabe-synastry', 'astrolabe-range', 'qizheng', 'qizheng-range'],
};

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

function methodTable(code, file, tableName) {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true);
  const table = source.statements
    .filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === tableName);
  const initializer = table?.initializer;
  const object = initializer && ts.isSatisfiesExpression(initializer) ? initializer.expression : initializer;
  if (!object || !ts.isObjectLiteralExpression(object)) {
    throw new Error(`${file} 中找不到方法表 ${tableName}`);
  }

  return object.properties.map((property) => {
    if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
      throw new Error(`无法裁剪 ${tableName} 中的属性：${property.getText(source)}`);
    }
    return { method: property.name.text, start: property.initializer.getStart(source), end: property.initializer.end };
  });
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
    minify: 'esbuild',
    rollupOptions: {
      output: {
        entryFileNames: fileName,
        inlineDynamicImports: true,
      },
    },
  },
});

const outPath = join(outDir, fileName);
const sizeBytes = statSync(outPath).size;
console.log(`已生成单科精简包：${outPath} (${(sizeBytes / 1024).toFixed(1)} KiB, 包含方法: ${[...keepMethods].join(', ')})`);
