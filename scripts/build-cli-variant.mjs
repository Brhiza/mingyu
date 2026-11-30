import { statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import ts from 'typescript';
import { build } from 'vite';
import { cliLicensePlugin } from './bundle-licenses.mjs';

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

function pruneMethodTable(code, file, tableName) {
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

  const available = new Set();
  const replacements = [];
  for (const property of object.properties) {
    if (!ts.isPropertyAssignment(property) || !(ts.isIdentifier(property.name) || ts.isStringLiteral(property.name))) {
      throw new Error(`无法裁剪 ${tableName} 中的属性：${property.getText(source)}`);
    }
    const method = property.name.text;
    available.add(method);
    if (!keepMethods.has(method)) {
      replacements.push({
        start: property.initializer.getStart(source),
        end: property.initializer.end,
        text: `async () => { throw new Error(${JSON.stringify(`当前单科精简包未包含术数：${method}`)}); }`,
      });
    }
  }
  if (tableName === 'calculators') {
    const unknown = [...keepMethods].filter((method) => !available.has(method));
    if (unknown.length) throw new Error(`未知术数：${unknown.join(', ')}`);
  }

  for (const { start, end, text } of replacements.reverse()) {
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
    const handlerFile = /\/src\/reprompt\/(birth|divination|reference)\.ts$/.exec(file);
    if (handlerFile) {
      return pruneMethodTable(code, file, `${handlerFile[1]}Handlers`);
    }
    if (file.endsWith('/src/cli.ts')) {
      const original = "import { enabledMethods } from './mcp';";
      if (!code.includes(original)) throw new Error('CLI 中找不到 enabledMethods 导入。');
      return { code: code.replace(original, `const enabledMethods = () => ${JSON.stringify([...keepMethods])};`), map: null };
    }
    return null;
  },
};

const rootDir = resolve(import.meta.dirname, '..');
const outDir = values['out-dir'] ? resolve(values['out-dir']) : join(rootDir, 'dist-cli');
const fileName = `mingyu-${suffix}.mjs`;

await build({
  root: rootDir,
  configFile: false,
  publicDir: false,
  logLevel: 'warn',
  define: { __MINGYU_BROWSER_ASSETS__: 'false', __MINGYU_WORKER_ASSETS__: 'false' },
  ssr: { target: 'node', noExternal: true },
  plugins: [prunePlugin, cliLicensePlugin(rootDir)],
  build: {
    ssr: 'src/cli.ts',
    outDir,
    emptyOutDir: false,
    target: 'node20',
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
