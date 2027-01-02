import type { z } from 'zod';
import type { zhouyiInput } from '../schemas/index';
import type { RuntimeContext } from '../core/runtime-context';
import { flipHexagramLine, getHexagramById, getRelatedHexagrams } from './huangji/hexagram';
import { describeChange, isYangLine, selectChangePassages, zhouyiLineName } from './zhouyi-changes';
import { inputError, serviceUnavailableError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { zhouyiEightPalace, zhouyiSchoolEvidence } from './school-algorithms/zhouyi';
import type { PromptMeta } from '../prompt/prompt-meta';
import { ensureZhouyiTextsLoaded, ensureZhouyiWingsLoaded, findHexagram, getAllWings, buildExcerpt, paginateZhouyiEntries, searchWings, selectZhouyiWingClassics, source, type Hexagram, type WingSearchParams, type ZhouyiWingEntry } from './zhouyi-text';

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
    ...item.yaos.flatMap((line) => {
      const label = zhouyiLineName(item, line.position);
      return [{ field: `${label}爻辞`, text: line.yaoCi }, { field: `${label}小象`, text: line.xiaoXiang }];
    }),
  ];
}

async function calculate(query: Query, context?: RuntimeContext) {
  const load = context?.staticDataset;
  if (query.kind === 'hexagram') {
    const hexagrams = await ensureZhouyiTextsLoaded(load);
    const record = findHexagram(query.id ?? query.name!, hexagrams);
    if (!record) throw inputError('未找到该卦；请提供六十四卦卦序、全名或简称。', 'query');
    const { sourceRevision, shortName, ...content } = structuredClone(record);
    const hexagram = { ...content, shortName, yaos: query.line ? content.yaos.filter((line) => line.position === query.line) : content.yaos };
    const moving = query.movingLines;
    let change;
    if (moving) {
      const base = getHexagramById(record.id);
      const changed = base && findHexagram(moving.reduce(flipHexagramLine, base).id, hexagrams);
      if (!changed) throw serviceUnavailableError('周易变占所需卦画或经文不完整。');
      change = selectChangePassages(record, changed, moving);
    }
    const eightPalace = zhouyiEightPalace(record.id, query.line);
    return { input: { query }, result: { kind: 'hexagram' as const, hexagram, eightPalace, ...(change ? { change } : {}) }, source: { ...source } };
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
    return matches.length ? [{ id: item.id, name: item.name, shortName: item.shortName, matches }] : [];
  });
  const page = paginateZhouyiEntries(entries, query.offset ?? 0, query.limit ?? 10);
  return { input: { query }, result: { kind: 'search' as const, ...page }, source: { ...source } };
}
type Data = Awaited<ReturnType<typeof calculate>>;

function formatHexagramStructure(id: number): string {
  const h = getHexagramById(id);
  if (!h) return '';
  const { mutual: hu, opposite: cuo, reversed: zong } = getRelatedHexagrams(h);
  const huDetail = hu ? `${hu.name}（上互${hu.upper}3–5爻·下互${hu.lower}2–4爻；互辞：${hu.description}）` : '待考';
  return `卦体结构：上卦${h.upper}、下卦${h.lower}（${h.symbol}）；互卦：${huDetail}；错卦（旁通卦）：${cuo?.name ?? '待考'}；综卦（反对卦）：${zong?.name ?? '待考'}。`;
}

function pageDescription(page: { offset: number; limit: number; items: readonly unknown[] }, unit: string): string {
  const position = page.items.length
    ? `当前展示第 ${page.offset + 1}–${page.offset + page.items.length} ${unit}`
    : '当前页无结果';
  return `${position}，上限 ${page.limit}`;
}

function analyzeYaoPositions(id: number) {
  const meta = getHexagramById(id);
  if (!meta) return null;
  const yaoYang = new Map<number, boolean>([1, 2, 3, 4, 5, 6].map((pos) => [pos, isYangLine(meta, pos)]));
  const rightPos = [1, 2, 3, 4, 5, 6].filter((pos) => (pos % 2 === 1) === yaoYang.get(pos));
  const wrongPos = [1, 2, 3, 4, 5, 6].filter((pos) => (pos % 2 === 1) !== yaoYang.get(pos));
  const pairs = ([[1, 4], [2, 5], [3, 6]] as const)
    .filter(([a, b]) => yaoYang.get(a) !== yaoYang.get(b))
    .map(([a, b]) => `${a}-${b}`);
  const middle2 = yaoYang.get(2) ? '二刚居中(未正)' : '二柔居中且正';
  const middle5 = yaoYang.get(5) ? '五刚居中且正' : '五柔居中(未正)';
  const qinBi: string[] = [];
  const chengGang: string[] = [];
  const shunCheng: string[] = [];
  for (let pos = 1; pos < 6; pos++) {
    const lowYang = yaoYang.get(pos);
    const upYang = yaoYang.get(pos + 1);
    if (lowYang !== upYang) {
      qinBi.push(`${pos}-${pos + 1}`);
      if (lowYang && !upYang) chengGang.push(`${pos + 1}乘${pos}刚`);
      if (!lowYang && upYang) shunCheng.push(`${pos}承${pos + 1}阳`);
    }
  }
  return { yaoYang, rightPos, wrongPos, pairs, middle2, middle5, qinBi, chengGang, shunCheng };
}

function render(data: Data, question: string, wings?: readonly ZhouyiWingEntry[], options?: Input['prompt']) {
  let body: string;
  if (data.result.kind === 'hexagram') {
    const h = data.result.hexagram;
    const structLine = formatHexagramStructure(h.id);
    const wantsShuogua = options?.schools?.includes('xiangshu') || /(?:十翼|说卦|取象|类象|八卦|卦象)/u.test(question);
    const meta = getHexagramById(h.id);
    const shuoguaQuotes = wantsShuogua && meta && wings?.length
      ? selectZhouyiWingClassics({
          trigrams: [meta.upper, meta.lower],
          edition: { hexagrams: [], wings },
        })
          .filter((item) => item.book === '周易·说卦传')
          .map((item) => `《说卦传·${item.title}》：${item.quote}`)
      : [];
    const basePos = analyzeYaoPositions(h.id);
    const yaoCheckLines: string[] = [];
    if (basePos) {
      if (h.yaos.length === 6) {
        yaoCheckLines.push(
          `爻位校核：当位[${basePos.rightPos.join('、') || '无'}]｜失位[${basePos.wrongPos.join('、') || '无'}]｜得中[${basePos.middle2}，${basePos.middle5}]｜正应[${basePos.pairs.join('、') || '全不应'}]｜亲比[${basePos.qinBi.join('、') || '无'}]${basePos.shunCheng.length ? `｜顺承[${basePos.shunCheng.join('、')}]` : ''}${basePos.chengGang.length ? `｜乘刚警戒[${basePos.chengGang.join('、')}]` : ''}；变爻取舍（朱熹法）：静取本卦，一二变取本卦动爻（两动主上），三变兼取本卦与之卦（前十主贞，后十主悔），四五变取之卦静爻（两静主下），六变乾坤取用九或用六，余取之卦卦辞。`,
        );
      } else if (h.yaos.length === 1) {
        const pos = h.yaos[0]!.position;
        const isRight = basePos.rightPos.includes(pos);
        const isMid = pos === 2 || pos === 5;
        const mate = pos <= 3 ? pos + 3 : pos - 3;
        const hasResp = basePos.pairs.includes(pos <= 3 ? `${pos}-${mate}` : `${mate}-${pos}`);
        const adj = [pos - 1, pos + 1].filter((p) => p >= 1 && p <= 6 && basePos.yaoYang.get(p) !== basePos.yaoYang.get(pos));
        yaoCheckLines.push(
          `单爻位校核（第${pos}爻${zhouyiLineName(h, pos)}）：${isRight ? '当位' : '失位'}${isMid ? '·得中' : ''}｜正应[${hasResp ? `与第${mate}爻正应` : `与第${mate}爻不应`}]｜亲比[${adj.length ? `第${adj.join('、')}爻` : '无'}]`,
        );
      }
    }
    const changedDiffLines: string[] = [];
    if (data.result.change && basePos) {
      const chg = data.result.change;
      const chgStruct = formatHexagramStructure(chg.changedId);
      const chgPos = analyzeYaoPositions(chg.changedId);
      if (chgStruct) changedDiffLines.push(`之卦${chgStruct.replace(/^卦体结构：/u, '结构：')}`);
      if (chgPos) {
        const movingDiff = chg.movingLines.map((pos) => {
          const fromRight = basePos.rightPos.includes(pos);
          const toRight = chgPos.rightPos.includes(pos);
          return `第${pos}爻(${fromRight ? '当位' : '失位'}→${toRight ? '当位' : '失位'})`;
        }).join('、');
        const gainedPairs = chgPos.pairs.filter((p) => !basePos.pairs.includes(p));
        const lostPairs = basePos.pairs.filter((p) => !chgPos.pairs.includes(p));
        changedDiffLines.push(
          `之卦爻位变化：当位[${basePos.rightPos.length}→${chgPos.rightPos.length}爻]｜正应[${basePos.pairs.join('、') || '无'} → ${chgPos.pairs.join('、') || '无'}]${gainedPairs.length ? `（增正应${gainedPairs.join('、')}）` : ''}${lostPairs.length ? `（失正应${lostPairs.join('、')}）` : ''}${movingDiff ? `｜动爻变位：${movingDiff}` : ''}。`,
        );
      }
    }
    const lines = [
      `第${h.id}卦：${h.name}（简称：${h.shortName}）`,
      structLine,
      data.result.change ? describeChange(data.result.change) : '',
      ...changedDiffLines,
      ...yaoCheckLines,
      `卦辞：${h.guaCi}`,
      `彖辞：${h.tuanCi}`,
      `大象：${h.daXiang}`,
      h.yongCi ? `用辞：${h.yongCi}` : '',
      h.wenYan ? `文言：${h.wenYan}` : '',
      ...h.yaos.map((y) => `${zhouyiLineName(h, y.position)}（第${y.position}爻）：${y.yaoCi}｜小象：${y.xiaoXiang}`),
      ...shuoguaQuotes,
    ].filter(Boolean);
    body = lines.join('\n');
  } else if (data.result.kind === 'wings') {
    body = [
      `共匹配十翼 ${data.result.total} 篇（${pageDescription(data.result, '条')}）：`,
      ...data.result.items.map((item) => {
        const heading = item.title.startsWith('《') ? item.title : `《${item.wing}·${item.chapter}》${item.title}`;
        return `${heading}：${item.text}`;
      }),
      ...(data.result.total > data.result.items.length ? [`注：仅展示当前分页，不得据此断言全文仅此几篇。`] : []),
    ].join('\n\n');
  } else {
    body = [
      `共匹配 ${data.result.total} 卦（${pageDescription(data.result, '卦')}）：`,
      ...data.result.items.map((item) => `第${item.id}卦 ${item.name}：${item.matches.map((m) => `［${m.field}］${m.excerpt}`).join('；')}`),
      ...(data.result.total > data.result.items.length ? [`注：以上为分页摘要，不得据此断言《周易》全文仅此几处。`] : []),
    ].join('\n');
  }
  const text = [`【周易资料】\n${body}\n版本：项目转录简体《周易》（未做全面异文校勘）。`, zhouyiSchoolEvidence(options, data.result), `【问题】\n${question}`].filter(Boolean).join('\n\n');
  return { text };
}
export function buildZhouyiPromptMeta(data: { result?: { kind?: string } } | null | undefined): PromptMeta {
  const result = data?.result && typeof data.result === 'object' ? data.result : undefined;
  return {
    uncertainTime: false,
    isPaginated: Boolean(result && result.kind !== 'hexagram'),
    hasExactCrossBalance: false,
  };
}
export async function zhouyi(input: Input, context?: RuntimeContext) {
  const data = await calculate(input.query, context);
  const question = input.question?.trim() || '请解释这些周易经文。';
  const wings = data.result.kind === 'hexagram' ? await ensureZhouyiWingsLoaded(context?.staticDataset) : undefined;
  const summaryLine =
    data.result.kind === 'hexagram'
      ? data.result.hexagram.name
      : data.result.kind === 'wings'
        ? `匹配十翼 ${data.result.total} 篇`
        : `匹配 ${data.result.total} 卦`;
  return { data, summary: { title: '周易经文查询', lines: [summaryLine] }, prompt: render(data, question, wings, input.prompt), promptMeta: buildZhouyiPromptMeta(data) };
}
export async function promptForZhouyi(value: unknown, input: Input, question: string, context?: RuntimeContext) {
  const expected = await calculate(input.query, context);
  assertSavedSnapshotMatch(value, expected, '周易资料与保存的查询不一致。');
  const wings = expected.result.kind === 'hexagram' ? await ensureZhouyiWingsLoaded(context?.staticDataset) : undefined;
  return render(expected, question, wings, input.prompt);
}
