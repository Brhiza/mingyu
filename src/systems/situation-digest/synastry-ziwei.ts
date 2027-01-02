import { sanitizeMinorRomanceWording } from '../minor-guard';
import type { ParsedQuestionContext } from '../question-context';
import synastryCatalog from '../ziwei/data/independent-ziwei-synastry-catalog.json';
import { normalizeZiweiPalaceName } from '../ziwei/index';
import { digestFields } from './fields';
import { parties, type Pair } from './synastry-shared';
import type { DigestRecord } from './types';

const focusPalaces = synastryCatalog.RELATION_FOCUS_PALACES as Record<string, readonly string[]>;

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
