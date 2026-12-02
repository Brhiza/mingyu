import { getSynastryRelationshipOption, type SynastryRelationship } from '../focus-presets';
import type { ParsedQuestionContext } from '../question-context';
import { normalizeDigestPalaceName } from './ziwei';
import type { DigestRecord } from './types';

export function digestBaziSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const lines: string[] = [];
  const inp = rec.input as {
    relationship?: SynastryRelationship;
    person1?: { name?: string };
    person2?: { name?: string };
  } | undefined;
  const rel = inp?.relationship ?? ctx.synastryRelationship ?? 'general';
  const relLabel = getSynastryRelationshipOption(rel).tagLabel;
  const p1Name = inp?.person1?.name?.trim() || '第一人';
  const p2Name = inp?.person2?.name?.trim() || '第二人';
  const compat = rec.compatibility as {
    dayMasterRelation?: {
      person1Stem?: string;
      person2Stem?: string;
      person1ToPerson2?: string;
      person2ToPerson1?: string;
      person2AsPerson1TenGod?: string;
      person1AsPerson2TenGod?: string;
    };
    spousePalaceDeep?: {
      isTianDeHe?: boolean;
      isTianKeDiChong?: boolean;
      judgment?: string;
    };
    usefulGodComplementarity?: { level?: string; judgment?: string };
    synastryBalance?: {
      usefulDirection?: string;
      dayPillarPattern?: string;
      overallBalanceTag?: string;
      usefulTensions?: string[];
      crossPillarModulations?: string[];
    };
  } | null | undefined;
  if (!compat) {
    lines.push(`合盘场景：${relLabel}；当前处于多时辰候选比较阶段，选定双方时辰后可展开逐项细论。`);
    return lines;
  }
  const dm = compat.dayMasterRelation;
  if (dm?.person1Stem && dm?.person2Stem) {
    lines.push(
      `合盘场景（${relLabel}）｜日主互动：${p1Name}（${dm.person1Stem}）与 ${p2Name}（${dm.person2Stem}）${dm.person1ToPerson2 ?? ''}，互为${dm.person2AsPerson1TenGod ?? '—'} / ${dm.person1AsPerson2TenGod ?? '—'}。`,
    );
  }
  if (compat.usefulGodComplementarity?.level) {
    const replaceNames = (text: string) =>
      text.replace(/第一人|第二人/g, (t) => (t === '第一人' ? p1Name : p2Name));
    const j = replaceNames(compat.usefulGodComplementarity.judgment ?? '').replace(/。$/u, '');
    lines.push(
      `喜用互补：${compat.usefulGodComplementarity.level}${j ? `（${j}）` : ''}。`,
    );
  }
  if (rel === 'marriage' && compat.spousePalaceDeep?.judgment) {
    const spBadge = compat.spousePalaceDeep.isTianDeHe
      ? '天地德合 · '
      : compat.spousePalaceDeep.isTianKeDiChong
        ? '天克地冲 · '
        : '';
    lines.push(`夫妻宫合参：${spBadge}${compat.spousePalaceDeep.judgment}`);
  }
  if (compat.synastryBalance) {
    const sb = compat.synastryBalance;
    const replaceNames = (text: string) =>
      text.replace(/第一人|第二人/g, (t) => (t === '第一人' ? p1Name : p2Name));
    const extra = sb.crossPillarModulations?.[0] ?? sb.usefulTensions?.[0] ?? '';
    lines.push(
      `干支制衡：日柱「${sb.dayPillarPattern ?? ''}」、全盘「${sb.overallBalanceTag ?? ''}」${extra ? `；${replaceNames(extra)}` : ''}。`,
    );
  }
  return lines;
}

export function digestZiweiSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const lines: string[] = [];
  const inp = rec.input as {
    relationship?: SynastryRelationship;
    person1?: { name?: string };
    person2?: { name?: string };
  } | undefined;
  const rel = inp?.relationship ?? ctx.synastryRelationship ?? 'general';
  const relLabel = getSynastryRelationshipOption(rel).tagLabel;
  const p1Name = inp?.person1?.name?.trim() || '第一人';
  const p2Name = inp?.person2?.name?.trim() || '第二人';
  const selected = rec.selected as {
    natal?: {
      person1?: { soul?: string; body?: string; soulBranch?: string; fiveElementsClass?: string };
      person2?: { soul?: string; body?: string; soulBranch?: string; fiveElementsClass?: string };
    };
    evidence?: {
      overlays?: Array<{
        sourcePerson?: string;
        sourcePalace?: string;
        targetPalace?: string;
        earthlyBranch?: string;
        sourceMajorStars?: string[];
        targetMajorStars?: string[];
      }>;
      crossMutagens?: Array<{ kind?: string; mutagen?: string; star?: string; targetPalace?: string }>;
      flyingBalance?: {
        luPattern?: string;
        jiModulations?: Array<{ status?: string; targetPalace?: string; star?: string }>;
      };
    };
  } | null | undefined;
  if (!selected?.evidence) {
    lines.push(`合盘场景：${relLabel}；当前为紫微出生时段对比阶段，请先确认双方时辰候选。`);
    return lines;
  }
  const focusPalaceMap: Record<SynastryRelationship, string[]> = {
    general: ['命', '福德', '夫妻', '交友', '官禄'],
    marriage: ['命', '夫妻', '福德'],
    career: ['命', '官禄', '财帛', '交友'],
    workplace: ['命', '官禄', '交友', '父母'],
    friendship: ['命', '交友', '福德'],
    children: ['命', '子女', '田宅'],
    parents: ['命', '父母', '田宅'],
    siblings: ['命', '兄弟', '田宅'],
    mentor: ['命', '父母', '交友', '官禄'],
    inlaws: ['命', '父母', '田宅', '夫妻'],
  };
  const focusNames = new Set(focusPalaceMap[rel] ?? ['命', '福德']);
  const overlays = (selected.evidence.overlays ?? []).filter(
    (o) =>
      o.sourcePerson === 'person1' &&
      (focusNames.has(normalizeDigestPalaceName(o.sourcePalace ?? '')) ||
        focusNames.has(normalizeDigestPalaceName(o.targetPalace ?? ''))),
  );
  const n1 = selected.natal?.person1;
  const n2 = selected.natal?.person2;
  if (n1 && n2) {
    lines.push(
      `合盘场景（${relLabel}）｜命盘底色：${p1Name} 命宫${n1.soulBranch ?? ''}（${n1.fiveElementsClass ?? ''}），${p2Name} 命宫${n2.soulBranch ?? ''}（${n2.fiveElementsClass ?? ''}）。`,
    );
  }
  if (overlays.length) {
    lines.push(
      `重点宫位叠合：${overlays.slice(0, 3).map((o) => `${p1Name}${o.sourcePalace}叠${p2Name}${o.targetPalace}（${o.earthlyBranch}宫）`).join('；')}。`,
    );
  }
  const crossCount = selected.evidence.crossMutagens?.length ?? 0;
  const fb = selected.evidence.flyingBalance;
  if (fb?.luPattern) {
    const replaceNames = (text: string) =>
      text.replace(/第一人|第二人/g, (t) => (t === '第一人' ? p1Name : p2Name));
    const jiList = fb.jiModulations ?? [];
    const buffered = jiList.filter((j) => j.status === '有缓冲').length;
    const mixed = jiList.filter((j) => j.status === '吉煞并见（须防叠忌/交战）').length;
    const stacked = jiList.filter((j) => j.status === '叠忌承压').length;
    const unrelieved = jiList.filter((j) => j.status === '无明解').length;
    const jiBreakdown = [
      buffered ? `${buffered} 处有缓冲` : '',
      mixed ? `${mixed} 处吉煞并见` : '',
      stacked ? `${stacked} 处叠忌承压` : '',
      unrelieved ? `${unrelieved} 处无明解` : '',
    ].filter(Boolean).join('、');
    const jiNote = jiList.length
      ? `；关键宫飞忌 ${jiList.length} 处（${jiBreakdown}）`
      : '；未见核心宫飞忌直冲';
    lines.push(`双向飞化制衡：${replaceNames(fb.luPattern)}${jiNote}（生年跨盘四化 ${crossCount} 处）。`);
  } else {
    lines.push(`跨盘生年四化牵引：共检出 ${crossCount} 处同名星跨盘落宫对照，可结合飞星互参强弱。`);
  }
  return lines;
}

export function digestAstrolabeSynastry(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const lines: string[] = [];
  const inp = rec.input as { person1?: { name?: string }; person2?: { name?: string } } | undefined;
  const rel = ctx.synastryRelationship ?? 'general';
  const relLabel = getSynastryRelationshipOption(rel).tagLabel;
  const p1Name = inp?.person1?.name?.trim() || '第一人';
  const p2Name = inp?.person2?.name?.trim() || '第二人';
  const aspects = Array.isArray(rec.aspects)
    ? (rec.aspects as Array<{ person1Name?: string; person2Name?: string; label?: string; deviation?: number }>)
    : [];
  const receptions = Array.isArray(rec.receptions) ? rec.receptions : [];
  const PERSONAL_STAR_OR_ANGLE = new Set(['太阳', '月亮', '水星', '金星', '火星', '上升', '中天', '下降', '天底']);
  const isPersonal = (name?: string) => Boolean(name && PERSONAL_STAR_OR_ANGLE.has(name));
  const personalAspects = [...aspects]
    .filter((a) => isPersonal(a.person1Name) || isPersonal(a.person2Name))
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const chosenSynAspects = (personalAspects.length ? personalAspects
    : [...aspects].sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99))).slice(0, 3);
  const counts = rec.counts as { matchedAspects?: number; returnedAspects?: number } | undefined;
  const matched = counts?.matchedAspects ?? aspects.length;
  const returned = counts?.returnedAspects ?? aspects.length;
  const aspectLabel = personalAspects.length ? '紧密个人相位' : '紧密跨盘相位';
  const topAspects = chosenSynAspects
    .map((a) => `${p1Name}${a.person1Name ?? ''}与${p2Name}${a.person2Name ?? ''}${a.label ?? ''}${typeof a.deviation === 'number' ? `(${a.deviation.toFixed(1)}°)` : ''}`)
    .join('；');
  lines.push(
    `合盘场景（${relLabel}）｜星盘互动：共命中 ${matched} 条主要跨盘相位，返回 ${returned} 条${topAspects ? `（${aspectLabel}：${topAspects}）` : ''}。`,
  );
  lines.push(
    receptions.length
      ? `接纳与互溶：检出 ${receptions.length} 组古典守护互溶或接纳，关系张力较有缓冲余地。`
      : '接纳与互溶：当前计算点未见守护互溶，重在对照落宫与相位实际互动。',
  );
  return lines;
}
