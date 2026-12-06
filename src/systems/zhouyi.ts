import type { z } from 'zod';
import type { zhouyiInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { getHexagramById, getRelatedHexagrams } from './huangji/hexagram';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { ensureZhouyiTextsLoaded, ensureZhouyiWingsLoaded, findHexagram, getAllWings, buildExcerpt, formatZhouyiSource, paginateZhouyiEntries, searchWings, source, sourceUrl, type Hexagram, type WingSearchParams } from './zhouyi-text';

type Input = z.infer<typeof zhouyiInput>;
type Query = Input['query'];

export { getAllWings };
export function searchZhouyiWings(params: WingSearchParams = {}) {
  return searchWings(params);
}

function fields(item: Hexagram) {
  return [
    { field: '卦名', text: item.name }, { field: '卦辞', text: item.guaCi }, { field: '彖辞', text: item.tuanCi }, { field: '大象', text: item.daXiang },
    ...(item.wenYan ? [{ field: '文言', text: item.wenYan }] : []), ...(item.yongCi ? [{ field: '用辞', text: item.yongCi }] : []),
    ...item.yaos.flatMap((line) => [{ field: `${line.positionName}爻辞`, text: line.yaoCi }, { field: `${line.positionName}小象`, text: line.xiaoXiang }]),
  ];
}
async function calculate(query: Query, context?: RuntimeContext) {
  const load = context?.staticDataset;
  if (query.kind === 'hexagram') {
    const hexagrams = await ensureZhouyiTextsLoaded(load);
    const record = findHexagram(query.id ?? query.name!, hexagrams);
    if (!record) throw inputError('未找到该卦；请提供六十四卦卦序、全名或简称。', 'query');
    const { sourceRevision, shortName, ...content } = structuredClone(record);
    const hexagram = { ...content, shortName, yaos: query.line ? content.yaos.filter((line) => line.position === query.line) : content.yaos, sourceUrl: sourceUrl(record) };
    return { input: { query }, result: { kind: 'hexagram' as const, hexagram }, source: { ...source } };
  }
  if (query.kind === 'wings') {
    const wings = await ensureZhouyiWingsLoaded(load);
    const wingsResult = searchWings(query, wings);
    return { input: { query }, result: { kind: 'wings' as const, ...wingsResult }, source: { ...source } };
  }
  const hexagrams = await ensureZhouyiTextsLoaded(load);
  const entries = hexagrams.flatMap((item) => {
    const matches = fields(item).flatMap(({ field, text }) => {
      const excerpt = buildExcerpt(text, query.text, 20);
      return excerpt === undefined ? [] : [{ field, excerpt }];
    });
    return matches.length ? [{ id: item.id, name: item.name, shortName: item.shortName, matches: matches.slice(0, 3), omittedMatches: Math.max(0, matches.length - 3), sourceUrl: sourceUrl(item) }] : [];
  });
  const page = paginateZhouyiEntries(entries, query.offset ?? 0, query.limit ?? 10);
  return { input: { query }, result: { kind: 'search' as const, ...page }, source: { ...source } };
}
type Data = Awaited<ReturnType<typeof calculate>>;

function formatHexagramStructure(id: number): string {
  const h = getHexagramById(id);
  if (!h) return '';
  const { mutual: hu, opposite: cuo, reversed: zong } = getRelatedHexagrams(h);
  return `卦体结构：上卦${h.upper}、下卦${h.lower}（${h.symbol}）；互卦：${hu?.name ?? '待考'}；错卦（旁通卦）：${cuo?.name ?? '待考'}；综卦（反对卦）：${zong?.name ?? '待考'}。`;
}

function pageDescription(page: { offset: number; limit: number; items: readonly unknown[] }, unit: string): string {
  const position = page.items.length
    ? `当前展示第 ${page.offset + 1}–${page.offset + page.items.length} ${unit}`
    : '当前页无结果';
  return `${position}，上限 ${page.limit}`;
}

function render(data: Data, question: string) {
  let body: string;
  if (data.result.kind === 'hexagram') {
    const h = data.result.hexagram;
    const structLine = formatHexagramStructure(h.id);
    const lines = [
      `第${h.id}卦：${h.name}（简称：${h.shortName}）`,
      structLine,
      `卦辞：${h.guaCi}`,
      `彖辞：${h.tuanCi}`,
      `大象：${h.daXiang}`,
      h.yongCi ? `用辞：${h.yongCi}` : '',
      h.wenYan ? `文言：${h.wenYan}` : '',
      ...h.yaos.map((y) => `${y.positionName}（第${y.position}爻）：${y.yaoCi}｜小象：${y.xiaoXiang}`),
    ].filter(Boolean);
    body = lines.join('\n');
  } else if (data.result.kind === 'wings') {
    body = [
      `共匹配十翼 ${data.result.total} 篇（${pageDescription(data.result, '条')}）：`,
      ...data.result.items.map((item) => `《${item.wing}·${item.chapter}》${item.title}：${item.text}`),
      ...(data.result.total > data.result.items.length ? [`注：仅展示当前分页，不得据此断言全文仅此几篇或补写未展示篇章原文。`] : []),
    ].join('\n\n');
  } else {
    body = [
      `共匹配 ${data.result.total} 卦（${pageDescription(data.result, '卦')}）：`,
      ...data.result.items.map((item) => {
        const omit = item.omittedMatches > 0 ? `（另有 ${item.omittedMatches} 处匹配未展开）` : '';
        return `第${item.id}卦 ${item.name}：${item.matches.map((m) => `［${m.field}］${m.excerpt}`).join('；')}${omit}`;
      }),
      ...(data.result.total > data.result.items.length ? [`注：以上为分页摘要，不得据此断言《周易》全文仅此几处或补写未展示卦爻原文。`] : []),
    ].join('\n');
  }
  const text = [`【周易资料】\n${body}`, `【来源】\n${formatZhouyiSource(data.source)}`,
    '【任务】\n本查询仅用于经文/十翼核检，非起卦占断；请根据所列经文回答，区分原文与解释，严禁补造未提供的篇章、注疏原文（如《周易本义》《伊川易传》）或现实事实。', `【问题】\n${question}`].join('\n\n');
  return { text };
}
export function buildZhouyiPromptMeta(data: { result: { kind: string } }): PromptMeta {
  return {
    uncertainTime: false,
    isPaginated: data.result.kind !== 'hexagram',
    hasExactCrossBalance: false,
  };
}
export async function zhouyi(input: Input, context?: RuntimeContext) {
  const data = await calculate(input.query, context);
  const question = input.question?.trim() || '请解释这些周易经文。';
  const summaryLine =
    data.result.kind === 'hexagram'
      ? data.result.hexagram.name
      : data.result.kind === 'wings'
        ? `匹配十翼 ${data.result.total} 篇`
        : `匹配 ${data.result.total} 卦`;
  return { data, summary: { title: '周易经文查询', lines: [summaryLine] }, prompt: render(data, question), promptMeta: buildZhouyiPromptMeta(data) };
}
export async function promptForZhouyi(value: unknown, input: Input, question: string, context?: RuntimeContext) {
  const expected = await calculate(input.query, context);
  assertSavedSnapshotMatch(value, expected, '周易资料与保存的查询不一致。');
  return render(expected, question);
}
