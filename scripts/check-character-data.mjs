import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { characterVersion } from './character-version.mjs';

const WUXING_ELEMENTS = ['木', '火', '土', '金', '水'];
const VALID_SHULI_LEVELS = new Set(['大吉', '吉', '半吉', '凶', '半凶', '大凶']);
const EXPLICIT_REF_STROKE_EXCEPTIONS = new Map([[111, { char: '王', kangxiStrokes: 4, refStrokes: 5 }]]);

function readJson(filePath) {
  return JSON.parse(readFileSync(filePath, 'utf8'));
}

export function verifyCharacterData(root = dirname(dirname(fileURLToPath(import.meta.url)))) {
  const charDir = join(root, 'src/data/characters');
  const { version } = readJson(join(charDir, 'version.json'));
  const actualVersion = characterVersion(charDir);
  if (version !== actualVersion) {
    throw new Error(`字库版本哈希不一致：expected=${actualVersion}, actual=${version}`);
  }

  const index = readJson(join(charDir, 'index.json'));
  const searchOrder = readJson(join(charDir, 'search-order.json'));
  const sancai = readJson(join(charDir, 'sancai.json'));
  const surnameReadings = readJson(join(charDir, 'surname-readings.json'));
  const shuli81 = readJson(join(charDir, 'shuli-81.json'));
  const numerology80 = readJson(join(root, 'src/systems/number-numerology.json'));

  const { glyphs, records } = index;
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error('字库 index.json records 不能为空。');
  }

  const searchOrderSet = new Set();
  for (const id of searchOrder) {
    if (!Number.isInteger(id) || id < 0 || id >= records.length) {
      throw new Error(`search-order.json 包含越界索引：${id}`);
    }
    if (searchOrderSet.has(id)) {
      throw new Error(`search-order.json 包含重复索引：${id}`);
    }
    searchOrderSet.add(id);
  }

  const glyphTargets = new Set(Object.values(glyphs));
  for (const [glyph, id] of Object.entries(glyphs)) {
    if (!Number.isInteger(id) || id < 0 || id >= records.length) {
      throw new Error(`glyphs["${glyph}"] 指向越界索引 ${id}`);
    }
    if (records[id][0] === '—') {
      throw new Error(`glyphs["${glyph}"] 指向了保留槽位 #${id}`);
    }
  }

  const seenPrimaryChars = new Set();
  let activeCount = 0;
  let unnormalizedPinyinCount = 0;
  for (let id = 0; id < records.length; id++) {
    const row = records[id];
    const [char, simplified, traditional, kangxiStrokes, , , pinyin] = row;
    if (char === '—') continue;
    activeCount++;
    if (seenPrimaryChars.has(char)) {
      throw new Error(`字库存在重复主字头：${char} (#${id})`);
    }
    seenPrimaryChars.add(char);
    if (!Number.isInteger(kangxiStrokes) || kangxiStrokes <= 0) {
      throw new Error(`字目 #${id}「${char}」康熙笔画无效：${kangxiStrokes}`);
    }
    if (!searchOrderSet.has(id) && !glyphTargets.has(id)) {
      throw new Error(`有效字目 #${id}「${char}」既不在 search-order.json 也不在 glyphs 中`);
    }
    for (const [label, form] of [['主字头', char], ['简体', simplified], ['繁体', traditional]]) {
      if (form && form !== '—' && glyphs[form] === undefined) {
        throw new Error(`字目 #${id}「${char}」声明的${label}「${form}」无法通过 glyphs 查得`);
      }
    }
    if (typeof pinyin === 'string' && /[ɑɡ]/u.test(pinyin)) {
      unnormalizedPinyinCount++;
    }
  }

  // 校验 64 个分片结构（按 id % 32 分片）与显式康熙笔画标注一致性
  let explicitKangxiChecked = 0;
  for (let shardIdx = 0; shardIdx < 32; shardIdx++) {
    const pad = String(shardIdx).padStart(2, '0');
    const defs = readJson(join(charDir, `definitions-${pad}.json`));
    const refs = readJson(join(charDir, `references-${pad}.json`));
    for (const [idStr, text] of Object.entries(refs)) {
      const id = Number(idStr);
      if (!Number.isInteger(id) || id < 0 || id >= records.length || id % 32 !== shardIdx) {
        throw new Error(`references-${pad}.json 键 ${idStr} 落入错误分片`);
      }
      if (typeof text !== 'string') continue;
      const strokeMatch = /康熙筆[畫画][：:]\s*(\d+)/.exec(text);
      if (strokeMatch) {
        explicitKangxiChecked++;
        const refStrokes = Number(strokeMatch[1]);
        const expected = EXPLICIT_REF_STROKE_EXCEPTIONS.get(id);
        if (expected) {
          if (records[id][0] !== expected.char || records[id][3] !== expected.kangxiStrokes || refStrokes !== expected.refStrokes) {
            throw new Error(`特例字目 #${id} 与契约不符`);
          }
        } else if (records[id][3] !== refStrokes) {
          throw new Error(`#` + `${id}「${records[id][0]}」索引笔画(${records[id][3]})与原文康熙筆畫(${refStrokes})矛盾`);
        }
      }
    }
    for (const idStr of Object.keys(defs)) {
      const id = Number(idStr);
      if (!Number.isInteger(id) || id < 0 || id >= records.length || id % 32 !== shardIdx) {
        throw new Error(`definitions-${pad}.json 键 ${idStr} 落入错误分片`);
      }
    }
  }

  // 校验 125 组三才配置完整性
  for (const a of WUXING_ELEMENTS) {
    for (const b of WUXING_ELEMENTS) {
      for (const c of WUXING_ELEMENTS) {
        const key = `${a}${b}${c}`;
        const entry = sancai[key];
        if (!entry || !entry.combo || !entry.tian_ren || !entry.ren_di || !entry.level || !entry.text) {
          throw new Error(`sancai.json 缺少或损坏三才组合：${key}`);
        }
      }
    }
  }
  if (Object.keys(sancai).length !== 125) {
    throw new Error(`sancai.json 应精确包含 125 组，实际为 ${Object.keys(sancai).length}`);
  }

  // 校验 81 数理完整性与无矛盾（含 shuli-81 overrides）
  const combinedShuli = [...numerology80, shuli81].map((entry, idx) => {
    const override = shuli81.overrides?.[String(idx + 1)];
    return override ? { ...entry, ...override } : entry;
  });
  if (combinedShuli.length !== 81) {
    throw new Error(`数理表总数应为 81，实际为 ${combinedShuli.length}`);
  }
  for (let idx = 0; idx < combinedShuli.length; idx++) {
    const item = combinedShuli[idx];
    const num = idx + 1;
    if (!VALID_SHULI_LEVELS.has(item.level) || !item.poem || !item.text || !item.keywords) {
      throw new Error(`第 ${num} 数理字段缺失或等级非法：${JSON.stringify(item)}`);
    }
    const isJixiong = item.level.includes('吉') && item.keywords.includes('半吉') && !item.level.includes('半');
    if (isJixiong) {
      throw new Error(`第 ${num} 数理 level("${item.level}") 与 keywords("${item.keywords}") 存在矛盾`);
    }
    if (num === 46 && item.poem !== '罗网系身') {
      throw new Error(`第 46 数理标题应为「罗网系身」，实际为「${item.poem}」`);
    }
  }

  // 校验姓氏读音表非空
  for (const [surname, reading] of Object.entries(surnameReadings)) {
    if (!surname || typeof reading !== 'string' || !reading.trim()) {
      throw new Error(`surname-readings.json 存在空读音：${surname}`);
    }
  }

  return {
    version,
    recordsTotal: records.length,
    activeCount,
    glyphCount: Object.keys(glyphs).length,
    explicitKangxiChecked,
    unnormalizedPinyinCount,
    sancaiCount: Object.keys(sancai).length,
    shuliCount: combinedShuli.length,
    surnameCount: Object.keys(surnameReadings).length,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = verifyCharacterData();
  console.log(
    `字库质检通过：${report.activeCount} 有效字目 / ${report.glyphCount} 字形，康熙原文核对 ${report.explicitKangxiChecked} 条，三才 ${report.sancaiCount} 组，数理 ${report.shuliCount} 条，单姓专读 ${report.surnameCount} 条（version=${report.version.slice(0, 12)}...）`,
  );
}
