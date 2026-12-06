import { getSynastryRelationshipOption, type SynastryRelationship } from '../focus-presets';
import type { ParsedQuestionContext } from '../question-context';
import synastryCatalog from '../ziwei/data/independent-ziwei-synastry-catalog.json';
const focusPalaces = synastryCatalog.RELATION_FOCUS_PALACES as Record<string, readonly string[]>;
import { arrayField, digestFields } from './fields';
import { normalizeZiweiPalaceName } from '../ziwei/index';
import type { DigestRecord } from './types';

type Pair<T> = { person1?: T; person2?: T };
function parties(rec: DigestRecord, ctx: ParsedQuestionContext, useInput = true) {
  const input = rec.input as (Pair<{ name?: string }> & { relationship?: SynastryRelationship }) | undefined;
  const rel = (useInput ? input?.relationship : undefined) ?? ctx.synastryRelationship ?? 'general';
  const label = getSynastryRelationshipOption(rel).tagLabel;
  const p1 = input?.person1?.name?.trim() || '第一人', p2 = input?.person2?.name?.trim() || '第二人';
  const rename = (text: string) => text.replace(/第一人|第二人/g, (name) => name === '第一人' ? p1 : p2);
  return { rel, label, p1, p2, rename };
}

export function digestBaziSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const { rel, label, p1, p2, rename } = parties(rec, ctx);
  const compat = rec.compatibility as {
    dayMasterRelation?: { person1Stem?: string; person2Stem?: string; person1ToPerson2?: string;
      person2AsPerson1TenGod?: string; person1AsPerson2TenGod?: string };
    spousePalaceDeep?: { isTianDeHe?: boolean; isTianKeDiChong?: boolean; judgment?: string };
    usefulGodComplementarity?: { level?: string; judgment?: string };
    synastryBalance?: { dayPillarPattern?: string; overallBalanceTag?: string; usefulTensions?: string[]; crossPillarModulations?: string[] };
  } | undefined;
  if (!compat) return [`合盘场景：${label}；当前处于多时辰候选比较阶段，选定双方时辰后可展开逐项细论。`];
  const { dayMasterRelation: dm, spousePalaceDeep: spouse, usefulGodComplementarity: useful, synastryBalance: balance } = compat;
  const judgment = rename(useful?.judgment ?? '').replace(/。$/u, '');
  const extra = balance?.crossPillarModulations?.[0] ?? balance?.usefulTensions?.[0];
  const badge = spouse?.isTianDeHe ? '天地德合 · ' : spouse?.isTianKeDiChong ? '天克地冲 · ' : '';
  return digestFields([
    [`合盘场景（${label}）｜日主互动`, dm?.person1Stem && dm.person2Stem
      && `${p1}（${dm.person1Stem}）与 ${p2}（${dm.person2Stem}）${dm.person1ToPerson2 ?? ''}，互为${dm.person2AsPerson1TenGod ?? '—'} / ${dm.person1AsPerson2TenGod ?? '—'}。`],
    ['喜用互补', useful?.level && useful.level + (judgment ? `（${judgment}）` : '') + '。'],
    ['夫妻宫合参', rel === 'marriage' && spouse?.judgment && badge + spouse.judgment],
    ['干支制衡', balance && `日柱「${balance.dayPillarPattern ?? ''}」、全盘「${balance.overallBalanceTag ?? ''}」${extra ? '；' + rename(extra) : ''}。`],
  ]);
}

type Natal = { soulBranch?: string; fiveElementsClass?: string };
const jiStatuses = [
  ['有缓冲', '有缓冲'], ['吉煞并见（须防叠忌/交战）', '吉煞并见'], ['叠忌承压', '叠忌承压'], ['无明解', '无明解'],
] as const;

export function digestZiweiSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const { rel, label, p1, p2, rename } = parties(rec, ctx);
  const selected = rec.selected as { natal?: Pair<Natal>; evidence?: {
    overlays?: Array<{ sourcePerson?: string; sourcePalace?: string; targetPalace?: string; earthlyBranch?: string }>;
    crossMutagens?: unknown[]; flyingBalance?: { luPattern?: string; jiModulations?: Array<{ status?: string }> };
  } } | undefined;
  const evidence = selected?.evidence;
  if (!evidence) return [`合盘场景：${label}；当前为紫微出生时段对比阶段，请先确认双方时辰候选。`];
  const focus = new Set(focusPalaces[rel] ?? ['命', '福德']);
  const overlays = (evidence.overlays ?? []).filter((item) => item.sourcePerson === 'person1'
    && [item.sourcePalace, item.targetPalace].some((palace) => focus.has(normalizeZiweiPalaceName(palace ?? '')))).slice(0, 3);
  const cross = evidence.crossMutagens?.length ?? 0;
  const lu = evidence.flyingBalance?.luPattern, ji = evidence.flyingBalance?.jiModulations ?? [];
  const breakdown = jiStatuses.flatMap(([status, name]) => {
    const count = ji.filter((item) => item.status === status).length;
    return count ? [`${count} 处${name}`] : [];
  }).join('、');
  const jiNote = ji.length ? `；关键宫飞忌 ${ji.length} 处（${breakdown}）` : '；未见核心宫飞忌直冲';
  const n1 = selected.natal?.person1, n2 = selected.natal?.person2;
  const describe = (natal: Natal) => `命宫${natal.soulBranch ?? ''}（${natal.fiveElementsClass ?? ''}）`;
  return digestFields([
    [`合盘场景（${label}）｜命盘底色`, n1 && n2 && `${p1} ${describe(n1)}，${p2} ${describe(n2)}。`],
    ['重点宫位叠合', overlays.length > 0
      && overlays.map((item) => `${p1}${item.sourcePalace}叠${p2}${item.targetPalace}（${item.earthlyBranch}宫）`).join('；') + '。'],
    lu ? ['双向飞化制衡', `${rename(lu)}${jiNote}（生年跨盘四化 ${cross} 处）。`]
      : ['跨盘生年四化牵引', `共检出 ${cross} 处同名星跨盘落宫对照，可结合飞星互参强弱。`],
  ]);
}

const personalPoints = new Set(['太阳', '月亮', '水星', '金星', '火星', '上升', '中天', '下降', '天底']);
export function digestAstrolabeSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const { label, p1, p2 } = parties(rec, ctx, false);
  const aspects = [...arrayField<{ person1Name?: string; person2Name?: string; label?: string; deviation?: number }>(rec.aspects)]
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const personal = aspects.filter((a) => personalPoints.has(a.person1Name ?? '') || personalPoints.has(a.person2Name ?? ''));
  const top = (personal.length ? personal : aspects).slice(0, 3).map((a) =>
    `${p1}${a.person1Name ?? ''}与${p2}${a.person2Name ?? ''}${a.label ?? ''}${typeof a.deviation === 'number' ? `(${a.deviation.toFixed(1)}°)` : ''}`).join('；');
  const counts = rec.counts as { matchedAspects?: number; returnedAspects?: number } | undefined;
  const suffix = top ? `（${personal.length ? '紧密个人相位' : '紧密跨盘相位'}：${top}）` : '';
  const receptions = arrayField(rec.receptions).length;
  return digestFields([
    [`合盘场景（${label}）｜星盘互动`, `共命中 ${counts?.matchedAspects ?? aspects.length} 条主要跨盘相位，返回 ${counts?.returnedAspects ?? aspects.length} 条${suffix}。`],
    ['接纳与互溶', receptions ? `检出 ${receptions} 组古典守护互溶或接纳，关系张力较有缓冲余地。`
      : '当前计算点未见守护互溶，重在对照落宫与相位实际互动。'],
  ]);
}
