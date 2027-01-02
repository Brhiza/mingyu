import type { z } from 'zod';
import type { characterQueryInput } from '../schemas/index';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { promptInlineValue } from '../prompt/prompt-question';
import { lookupCharacters, searchCharacters } from './characters';
import { summarizeMultiCharNumerology } from './naming-foundation';
import { wrapLinesByItem } from './prompt-format';
import type { CharacterIndexLoader, CharacterShardLoader } from '../data/loaders/character-data';

type Input = z.infer<typeof characterQueryInput>;
async function dataFor(query: Input['query'], loadShard?: CharacterShardLoader, loadIndex?: CharacterIndexLoader) {
  if (query.kind === 'text') return { query, result: await lookupCharacters(query.text, query.includeReferences ?? true, loadShard, loadIndex) };
  return { query, result: await searchCharacters(query, loadShard, loadIndex) };
}
type Data = Awaited<ReturnType<typeof dataFor>>;
function formatKangxiText(text: string): string {
  const out: string[] = [];
  for (const rawLine of text.split('\n')) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.length <= 240) {
      out.push(line);
      continue;
    }
    const clauses = line
      .split(/\u3000+(?=又)|(?<=。)\s*(?=又)|(?=○按)/u)
      .flatMap((part) => (part.length > 240 ? part.split(/(?<=。)/u) : [part]))
      .map((part) => part.trim())
      .filter(Boolean);
    out.push(...wrapLinesByItem(clauses, ' ', 240));
  }
  return out.join('\n');
}

function render(data: Data, question: string) {
  const entries = 'characters' in data.result ? data.result.characters.map(({ char, detail }) => {
    if (!detail) return `【${char}】字典资料缺失。`;
    return [`【${char}】\n简体${detail.simplified}；繁体${detail.traditional}；姓名学康熙笔画${detail.kangxiStrokes}，简体${detail.simplifiedStrokes ?? '待考'}画、繁体${detail.traditionalStrokes ?? '待考'}画。`,
      `读音：${detail.pinyin ?? '待考'}${detail.readingNote ? `；${detail.readingNote}` : ''}。部首${detail.radical ?? '待考'}，结构${detail.structure ?? '待考'}，姓名学五行${detail.wuxing ?? '待考'}。`,
      `字义：${(detail.definition ?? '待考').replace(/。；/g, '。')}${detail.strokeNote ? `\n笔画说明：${detail.strokeNote}` : ''}`,
      ...('kangxiText' in detail ? [`康熙字典原文：${detail.kangxiText ? `\n${formatKangxiText(detail.kangxiText)}` : '未收录。'}`] : []),
    ].join('\n');
  }).join('\n\n') : 'items' in data.result ? data.result.items.map((item) =>
    `${item.char}（${item.pinyin ?? '待考'}，康熙${item.kangxiStrokes}画，${item.wuxing ?? '五行待考'}，部首${item.radical ?? '待考'}，结构${item.structure ?? '待考'}）：${item.definition ?? '字义待考'}`,
  ).join('\n') || '当前页无匹配汉字。' : '';
  const section = 'items' in data.result
    ? (() => {
        const stats = data.result.total > 0 && 'facetStats' in data.result ? data.result.facetStats : undefined;
        const wxLine = stats ? Object.entries(stats.byWuxing).filter(([, c]) => c > 0).map(([k, c]) => `${k}${c}`).join('/') : '';
        const strokeLine = stats ? Object.entries(stats.byStrokeRange).filter(([, c]) => c > 0).map(([k, c]) => `${k}画:${c}`).join('/') : '';
        const structLine = stats ? Object.entries(stats.byStructure).filter(([, c]) => c > 0).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, c]) => `${k}${c}`).join('/') : '';
        const facetLine = stats ? `\n全命中分布：五行[${wxLine}]｜康熙笔画[${strokeLine}]｜结构[${structLine}]。` : '';
        return `共 ${data.result.total} 字${data.result.items.length ? `（当前第 ${data.result.offset + 1}–${data.result.offset + data.result.items.length} 字${data.result.nextOffset !== null ? `，下一页起点 ${data.result.nextOffset}` : ''}）` : ''}；仅含摘要字段，未载入《康熙字典》原文。${facetLine}`;
      })()
    : data.query.kind === 'text' && data.query.includeReferences === false ? '本次查询未载入《康熙字典》原文。' : '';
  const multiCharSummary = 'characters' in data.result && data.result.characters.length > 1
    ? data.result.totalKangxiStrokes === null
      ? `未收录${data.result.unknownCharacters.join('、')}，不合计全串笔画、数理或相邻五行关系。`
      : summarizeMultiCharNumerology(data.result.characters.flatMap((c) => (c.detail ? [{ char: c.char, kangxiStrokes: c.detail.kangxiStrokes, wuxing: c.detail.wuxing, radical: c.detail.radical }] : [])))
    : '';
  const filters = data.query.kind === 'search' ? [
    data.query.commonOnly === false ? '全字库' : '仅常用字',
    data.query.strokes && `康熙${data.query.strokes}画`,
    data.query.strokesMin && `最少${data.query.strokesMin}画`,
    data.query.strokesMax && `最多${data.query.strokesMax}画`,
    data.query.wuxing && `五行${data.query.wuxing}`,
    data.query.radical && `部首${promptInlineValue(data.query.radical)}`,
    data.query.pinyin && `拼音前缀${data.query.pinyin}`,
  ].filter(Boolean).join('，') : '';
  const body = [filters, section, entries, multiCharSummary ? `【多字测字辅助参考】\n${multiCharSummary}` : ''].filter(Boolean).join('\n');
  const text = [
    body ? ('items' in data.result ? `【汉字筛选】\n${body}` : body) : '',
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
export function buildCharacterQueryPromptMeta(data: { result?: Record<string, unknown> } | null | undefined): PromptMeta {
  const result = data?.result && typeof data.result === 'object' ? data.result : undefined;
  return {
    uncertainTime: false,
    isPaginated: Boolean(result && 'items' in result),
    hasExactCrossBalance: false,
  };
}
export async function characterQuery(input: Input, loadShard?: CharacterShardLoader, loadIndex?: CharacterIndexLoader) {
  const data = await dataFor(input.query, loadShard, loadIndex);
  const count = 'characters' in data.result ? data.result.characters.length : data.result.items.length;
  return { data, summary: { title: '汉字查询', lines: [`本次返回 ${count} 字`] }, prompt: render(data, input.question), promptMeta: buildCharacterQueryPromptMeta(data) };
}
export async function promptForSavedCharacterQuery(
  data: unknown,
  query: Input['query'],
  question: string,
  loadShard?: CharacterShardLoader,
  loadIndex?: CharacterIndexLoader,
) {
  const expected = await dataFor(query, loadShard, loadIndex);
  assertSavedSnapshotMatch(data, expected, '汉字查询结果与输入不一致。');
  return render(expected, question);
}
