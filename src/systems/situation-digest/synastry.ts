import { getSynastryRelationshipOption, type SynastryRelationship } from '../focus-presets';
import { resolveNatalMinor } from '../shared/natal-age';
import { promptSynastryNames } from '../../prompt/prompt-question';
import { sanitizeMinorRomanceWording } from '../minor-guard';
import type { ParsedQuestionContext } from '../question-context';
import synastryCatalog from '../ziwei/data/independent-ziwei-synastry-catalog.json';
const focusPalaces = synastryCatalog.RELATION_FOCUS_PALACES as Record<string, readonly string[]>;
import { arrayField, digestFields } from './fields';
import { normalizeZiweiPalaceName } from '../ziwei/index';
import type { DigestRecord } from './types';

type Pair<T> = { person1?: T; person2?: T };
type PartialBirth = { year?: number; month?: number; day?: number; birth?: { year?: number; month?: number; day?: number } };
function parties(rec: DigestRecord, ctx: ParsedQuestionContext, useInput = true) {
  const input = rec.input as (Pair<{ name?: string } & PartialBirth> & { relationship?: SynastryRelationship; referenceTime?: string }) | undefined;
  const b1 = input?.person1?.birth ?? input?.person1;
  const b2 = input?.person2?.birth ?? input?.person2;
  const birth1 = typeof b1?.year === 'number' ? { ...b1, year: b1.year } : undefined;
  const birth2 = typeof b2?.year === 'number' ? { ...b2, year: b2.year } : undefined;
  const refIso = input?.referenceTime
    ?? (rec.compatibility as { fortuneComparison?: { referenceTime?: string } } | undefined)?.fortuneComparison?.referenceTime;
  const isMinor = resolveNatalMinor([birth1, birth2], refIso, ctx.rawQuestion);
  let rel = (useInput ? input?.relationship : undefined) ?? ctx.synastryRelationship ?? 'general';
  if (isMinor && rel === 'marriage') rel = 'children';
  const label = getSynastryRelationshipOption(rel).tagLabel;
  const { person1: p1, person2: p2 } = promptSynastryNames(input);
  const rename = (text: string) => text.replace(/第一人|第二人/g, (name) => name === '第一人' ? p1 : p2);
  return { rel, label, p1, p2, rename, isMinor };
}

export function digestBaziSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const { rel, label, p1, p2, rename, isMinor } = parties(rec, ctx);
  const compat = rec.compatibility as {
    dayMasterRelation?: { person1Stem?: string; person2Stem?: string; person1ToPerson2?: string;
      person2AsPerson1TenGod?: string; person1AsPerson2TenGod?: string };
    spousePalaceDeep?: { isTianDeHe?: boolean; isTianKeDiChong?: boolean; judgment?: string };
    usefulGodComplementarity?: { level?: string; judgment?: string };
    synastryBalance?: { dayPillarPattern?: string; dayPillarDisplayPattern?: string; overallBalanceTag?: string; usefulDirection?: string; usefulTensions?: string[]; crossPillarModulations?: string[] };
    fortuneComparison?: { sharedYear?: string; person1?: { dayun?: { ganZhi?: string; overallTendency?: string } | null; yearTendency?: { overallTendency?: string } }; person2?: { dayun?: { ganZhi?: string; overallTendency?: string } | null; yearTendency?: { overallTendency?: string } }; crossDayunRelations?: Array<{ name?: string }> };
    annualSync?: { startYear?: number; endYear?: number; syncWindowsSummary?: string; years?: Array<{ year?: number; span?: string; syncAssessment?: string; resonanceWindow?: string }> };
  } | undefined;
  if (!compat) return [`合盘场景：${label}；当前处于多时辰候选比较阶段，选定双方时辰后可展开逐项细论。`];
  const { dayMasterRelation: dm, spousePalaceDeep: spouse, usefulGodComplementarity: useful, synastryBalance: balance, fortuneComparison: fc, annualSync: sync } = compat;
  const extra = balance?.crossPillarModulations?.[0] ?? balance?.usefulTensions?.[0];
  const badge = spouse?.isTianDeHe ? '天地德合 · ' : spouse?.isTianKeDiChong ? '天克地冲 · ' : '';
  const discountNote = balance?.usefulTensions?.find((t) => t.startsWith('喜用打折：'));
  const shortLevel = useful?.level
    ? `${useful.level}${balance?.usefulDirection ? `（${rename(balance.usefulDirection)}${discountNote ? '·主用受合刑打折' : ''}）` : ''}`
    : undefined;
  const syncNote = sync?.years?.length
    ? (() => {
        const paired = sync.years.filter(y => y.syncAssessment);
        const summary = !isMinor && (rel === 'marriage' || rel === 'general') ? sync.syncWindowsSummary
          : sync.syncWindowsSummary?.replace(/同步动婚引动期/g, '双盘日柱岁运共振期');
        if (summary) return `${sync.startYear}–${sync.endYear}年：${summary}`;
        const smooth = paired.filter((y) => y.syncAssessment === '同向顺遂').map((y) => y.span);
        const stress = paired.filter((y) => y.syncAssessment === '同步承压').map((y) => y.span);
        const parts = [
          smooth.length ? `同向顺遂 ${smooth.join('、')}` : '',
          stress.length ? `同步承压 ${stress.join('、')}` : '',
        ].filter(Boolean);
        return `${sync.startYear}–${sync.endYear}年：${parts.join('；') || `共同有效流年 ${new Set(paired.map(y => y.year)).size} 年，共 ${paired.length} 段`}`;
      })()
    : fc?.sharedYear
      ? `参考流年${fc.sharedYear}（${p1}${fc.person1?.yearTendency?.overallTendency ?? ''} / ${p2}${fc.person2?.yearTendency?.overallTendency ?? ''}）${fc.crossDayunRelations?.length ? `；大运${fc.crossDayunRelations.map((r) => r.name).join('、')}` : ''}`
      : undefined;
  const lines = digestFields([
    [`合盘场景（${label}）｜日主互动`, dm?.person1Stem && dm.person2Stem
      && `${p1}（${dm.person1Stem}）与 ${p2}（${dm.person2Stem}）${dm.person1ToPerson2 ?? ''}，互为${dm.person2AsPerson1TenGod ?? '—'} / ${dm.person1AsPerson2TenGod ?? '—'}。`],
    ['喜用互补', shortLevel ? shortLevel + '（明细见下方用神裁定对照）。' : undefined],
    ['夫妻宫合参', !isMinor && rel === 'marriage' && spouse?.judgment && badge + spouse.judgment],
    ['干支制衡', balance && `日柱「${balance.dayPillarDisplayPattern ?? balance.dayPillarPattern ?? ''}」、全盘「${balance.overallBalanceTag ?? ''}」${extra ? '；' + rename(extra) : ''}。`],
    ['年度共振', syncNote ? `${syncNote}。` : undefined],
  ]);
  return isMinor ? lines.map(sanitizeMinorRomanceWording) : lines;
}

type Natal = { soulBranch?: string; fiveElementsClass?: string };
const jiStatuses = [
  ['有缓冲', '有缓冲'], ['吉煞并见（须防叠忌/交战）', '吉煞并见'], ['叠忌承压', '叠忌承压'], ['无明解', '无明解'],
] as const;

export function digestZiweiSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const { rel, label, p1, p2, rename, isMinor } = parties(rec, ctx);
  const selected = rec.selected as { natal?: Pair<Natal>; evidence?: {
    overlays?: Array<{ sourcePerson?: string; sourcePalace?: string; targetPalace?: string; earthlyBranch?: string }>;
    crossMutagens?: unknown[]; flyingBalance?: {
      luPattern?: string;
      jiModulations?: Array<{
        direction?: string; targetBranch?: string; sourcePalace?: string; targetPalace?: string;
        star?: string; sourceType?: string; status?: string; reliefFactors?: string[];
      }>;
    };
  } } | undefined;
  const evidence = selected?.evidence;
  if (!evidence) return [`合盘场景：${label}；当前为紫微出生时段对比阶段，请先确认双方时辰候选。`];
  const focus = new Set(focusPalaces[rel] ?? ['命', '福德']);
  const qText = (rec.input as { question?: string } | undefined)?.question ?? '';
  if (rel === 'marriage' && /(?:异地|跨城|同城|定居|搬迁|迁居|两地|出差|出海)/u.test(qText)) {
    focus.add('迁移');
    focus.add('田宅');
  }
  const overlays = (evidence.overlays ?? []).filter((item) => item.sourcePerson === 'person1'
    && [item.sourcePalace, item.targetPalace].some((palace) => focus.has(normalizeZiweiPalaceName(palace ?? '')))).slice(0, 3);
  const cross = evidence.crossMutagens?.length ?? 0;
  const lu = evidence.flyingBalance?.luPattern, ji = evidence.flyingBalance?.jiModulations ?? [];
  const flyJi = ji.filter((item) => item.sourceType !== '生年化忌' && !item.sourcePalace?.includes('来因同源生年'));
  const birthJi = ji.filter((item) => item.sourceType === '生年化忌' || item.sourcePalace?.includes('来因同源生年'));
  const fmtBreakdown = (items: typeof ji) => {
    const byStatus = new Map<string, Set<string>>();
    for (const item of items) {
      if (!item.status) continue;
      const set = byStatus.get(item.status) ?? new Set<string>();
      set.add(`${item.direction ?? ''}:${item.targetBranch ?? set.size}`);
      byStatus.set(item.status, set);
    }
    return jiStatuses.flatMap(([status, name]) => {
      const palCount = byStatus.get(status)?.size ?? 0;
      const pathCount = items.filter((item) => item.status === status).length;
      if (!pathCount) return [];
      return [palCount && palCount !== pathCount ? `${palCount} 宫（${pathCount} 路）${name}` : `${pathCount} 处${name}`];
    }).join('、');
  };
  const distinctFlyPalaces = new Set(flyJi.map((item) => `${item.direction ?? ''}:${item.targetBranch ?? ''}`)).size;
  const jiRank = (status?: string) => (status === '叠忌承压' ? 0 : status === '无明解' ? 1 : status?.startsWith('吉煞并见') ? 2 : 3);
  const topFlyPaths = [...flyJi]
    .sort((a, b) => jiRank(a.status) - jiRank(b.status))
    .slice(0, 2)
    .map((item) => {
      const dir = item.direction === 'person1->person2' ? `${p1}→${p2}` : item.direction === 'person2->person1' ? `${p2}→${p1}` : '';
      const src = item.sourcePalace ?? '';
      const dst = item.targetPalace ?? '';
      const star = item.star ? `${item.star}忌` : '忌';
      const relief = item.reliefFactors?.length ? `·${item.reliefFactors[0]}` : '';
      const tag = item.status === '吉煞并见（须防叠忌/交战）' ? '吉煞并见' : (item.status ?? '');
      return `${dir} ${src}化${star}入${dst}[${tag}${relief}]`;
    });
  const flyNote = flyJi.length
    ? `；关键宫飞忌 ${flyJi.length} 处（落 ${distinctFlyPalaces} 宫：${fmtBreakdown(flyJi)}${topFlyPaths.length ? `；代表路径：${topFlyPaths.join('、')}` : ''}）`
    : '；未见核心宫飞忌直冲';
  const birthJiNote = birthJi.length ? `；跨盘生年化忌入关键宫 ${birthJi.length} 处（${fmtBreakdown(birthJi)}）` : '';
  const jiNote = `${flyNote}${birthJiNote}`;
  const n1 = selected.natal?.person1, n2 = selected.natal?.person2;
  const describe = (natal: Natal) => `命宫${natal.soulBranch ?? ''}（${natal.fiveElementsClass ?? ''}）`;
  const zSync = rec.annualSync as {
    startYear?: number; endYear?: number;
    years?: Array<{ year?: number; span?: string; status?: string; decadalOverlap?: { sameDecadalBranch?: boolean }; yearlyOverlap?: { sameBranch?: boolean; yearlyBranch?: string } }>;
  } | undefined;
  const zHoroscope = rec.horoscopeComparison as {
    person1?: { decadalPeriod?: { kind?: string }; decadal?: { natalPalace?: string }; yearly?: { natalPalace?: string } };
    person2?: { decadalPeriod?: { kind?: string }; decadal?: { natalPalace?: string }; yearly?: { natalPalace?: string } };
  } | undefined;
  const zTimingNote = zSync?.years?.length
    ? (() => {
        const paired = zSync.years.filter(y => y.status === 'ok');
        const sameLimits = paired.filter(y => y.decadalOverlap?.sameDecadalBranch).map(y => y.span);
        return `${zSync.startYear}–${zSync.endYear}年有效同步 ${new Set(paired.map(y => y.year)).size} 年，共 ${paired.length} 段${sameLimits.length ? `，运限同支叠合：${sameLimits.join('、')}` : ''}。`;
      })()
    : zHoroscope?.person1 && zHoroscope.person2
      ? `${p1}${zHoroscope.person1.decadalPeriod?.kind === 'childhood' ? '童限' : '大限'}${zHoroscope.person1.decadal?.natalPalace ?? ''}/流年${zHoroscope.person1.yearly?.natalPalace ?? ''} × ${p2}${zHoroscope.person2.decadalPeriod?.kind === 'childhood' ? '童限' : '大限'}${zHoroscope.person2.decadal?.natalPalace ?? ''}/流年${zHoroscope.person2.yearly?.natalPalace ?? ''}。`
      : undefined;
  const lines = digestFields([
    [`合盘场景（${label}）｜命盘底色`, n1 && n2 && `${p1} ${describe(n1)}，${p2} ${describe(n2)}。`],
    ['重点宫位叠合', overlays.length > 0
      && overlays.map((item) => `${p1}${item.sourcePalace}叠${p2}${item.targetPalace}（${item.earthlyBranch}宫）`).join('；') + '。'],
    lu ? ['双向飞化制衡', `${rename(lu)}${jiNote}（生年跨盘四化 ${cross} 处）。`]
      : ['跨盘生年四化牵引', `共检出 ${cross} 处同名星跨盘落宫对照，可结合飞星互参强弱。`],
    ['年度运限共振', zTimingNote],
  ]);
  return isMinor ? lines.map(sanitizeMinorRomanceWording) : lines;
}

const classicalSynastryPoints = new Set(['太阳', '月亮', '水星', '金星', '火星', '木星', '土星', '上升', '中天', '下降', '天底']);
export function digestAstrolabeSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const { label, p1, p2, isMinor } = parties(rec, ctx, false);
  const aspects = [...arrayField<{ person1Name?: string; person2Name?: string; label?: string; deviation?: number }>(rec.aspects)]
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const personal = aspects.filter((a) =>
    classicalSynastryPoints.has(a.person1Name ?? '') && classicalSynastryPoints.has(a.person2Name ?? ''));
  const top = (personal.length ? personal : aspects).slice(0, 3).map((a) =>
    `${p1}${a.person1Name ?? ''}与${p2}${a.person2Name ?? ''}${a.label ?? ''}${typeof a.deviation === 'number' ? `(${a.deviation.toFixed(1)}°)` : ''}`).join('；');
  const counts = rec.counts as { matchedAspects?: number; returnedAspects?: number } | undefined;
  const suffix = top ? `（${personal.length ? '紧密个人相位' : '紧密跨盘相位'}：${top}）` : '';
  const receptions = arrayField(rec.receptions).length;
  const composite = rec.composite as { ascendant?: { sign?: string }; totalAspects?: number } | undefined;
  const annualSync = rec.annualSync as {
    startYear?: number; endYear?: number;
    years?: Array<{ year?: number; sharedBodies?: string[]; validFrom?: string | null }>;
  } | undefined;
  const transits = rec.transits as {
    toPerson1?: Array<{ transitName?: string; label?: string; natalName?: string }>;
    toPerson2?: Array<{ transitName?: string; label?: string; natalName?: string }>;
  } | undefined;
  const compPart = composite?.ascendant?.sign
    ? `组合盘上升${composite.ascendant.sign}${composite.totalAspects ? `（内部相位 ${composite.totalAspects} 条）` : ''}`
    : '';
  const triggered = annualSync?.years?.filter((y) => (y.sharedBodies?.length ?? 0) > 0) ?? [];
  const syncHits = triggered
    .slice(0, 3)
    .map((y) => `${y.year}年(${y.sharedBodies!.slice(0, 2).join('/')}${y.sharedBodies!.length > 2 ? '等' + y.sharedBodies!.length + '星' : ''})`)
    .join('、');
  const syncPart = annualSync
    ? (syncHits ? `${annualSync.startYear}–${annualSync.endYear}年外行星同引动（共${triggered.length}年）：${syncHits}`
      : annualSync.years?.some(y => y.validFrom) ? '双方均已出生的有效问期内未检出同星引动' : '所选年份没有双方均已出生的有效问期')
    : transits
      ? `行运命中 ${p1}${transits.toPerson1?.length ?? 0}条 / ${p2}${transits.toPerson2?.length ?? 0}条`
      : '';
  const comboNote = [compPart, syncPart].filter(Boolean).join('；');
  const lines = digestFields([
    [`合盘场景（${label}）｜星盘互动`, `共命中 ${counts?.matchedAspects ?? aspects.length} 条主要跨盘相位，返回 ${counts?.returnedAspects ?? aspects.length} 条${suffix}。`],
    ['接纳与互容', receptions ? `检出 ${receptions} 组古典互容或接纳，关系张力较有缓冲余地。`
      : '当前计算点未见互容或接纳，重在对照落宫与相位实际互动。'],
    ['组合与同步', comboNote ? `${comboNote}。` : undefined],
  ]);
  return isMinor ? lines.map(sanitizeMinorRomanceWording) : lines;
}
