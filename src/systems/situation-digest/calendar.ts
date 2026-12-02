import type { DigestRecord } from './types';

export function digestAlmanac(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const recObj = rec.recommendations as {
    preferredDays?: Array<{ date?: string; weekday?: string; dayOfficer?: string; bestHours?: Array<{ name?: string }> }>;
    secondaryDays?: Array<{ date?: string }>;
    cautionDays?: Array<{ date?: string }>;
  } | undefined;
  if (recObj) {
    const pref = recObj.preferredDays ?? [];
    const top = pref.slice(0, 3).map((d) => `${d.date}(${d.dayOfficer}日${d.bestHours?.[0]?.name ? `·${d.bestHours[0].name}` : ''})`).join('；');
    lines.push(
      `择吉筛选：优选 ${pref.length} 天、次选 ${(recObj.secondaryDays ?? []).length} 天、慎用 ${(recObj.cautionDays ?? []).length} 天${top ? `；首选：${top}` : ''}。`,
    );
  }
  return lines;
}

export function digestWuyunLiuqi(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const mov = rec.annualMovement as { name?: string; element?: string; strength?: string } | undefined;
  const sitian = rec.sitian as { name?: string } | undefined;
  const zaiquan = rec.zaiquan as { name?: string } | undefined;
  if (mov?.name || sitian?.name) {
    lines.push(
      `年度运气骨架：岁运${mov?.name ?? ''}（${mov?.element ?? ''}${mov?.strength ?? ''}），上半年${sitian?.name ?? ''}司天，下半年${zaiquan?.name ?? ''}在泉。`,
    );
  }
  return lines;
}

export function digestHuangjiJingshi(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const fc = rec.forecast as {
    hexagrams?: {
      annual?: { name?: string; ganzhi?: string };
      decade?: { hexagram?: { name?: string } };
      sixtyYear?: { hexagram?: { name?: string } };
      yun?: { hexagram?: { name?: string } };
    };
  } | undefined;
  const pos = rec.position as {
    hui?: { indexInYuan?: number };
    yun?: { indexInYuan?: number };
    shi?: { indexInYuan?: number };
  } | undefined;
  const h = fc?.hexagrams;
  if (h?.annual?.name) {
    lines.push(
      `周期主线：值年卦「${h.annual.name}${h.annual.ganzhi ? `·${h.annual.ganzhi}` : ''}」${h.decade?.hexagram?.name ? `、十年卦「${h.decade.hexagram.name}」` : ''}${h.sixtyYear?.hexagram?.name ? `、六十年统卦「${h.sixtyYear.hexagram.name}」` : ''}${h.yun?.hexagram?.name ? `、运卦「${h.yun.hexagram.name}」` : ''}。`,
    );
  } else if (pos?.hui || pos?.yun || pos?.shi) {
    lines.push(
      `周期坐标：第${pos.hui?.indexInYuan ?? '?'}会、第${pos.yun?.indexInYuan ?? '?'}运、第${pos.shi?.indexInYuan ?? '?'}世。`,
    );
  }
  return lines;
}

export function digestTaiyi(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const yy = typeof rec.yinYang === 'string' ? rec.yinYang : '';
  const ju = rec.bureau ?? rec.juNumber ?? rec.ju;
  const pos = typeof rec.taiyiPosition === 'string' ? rec.taiyiPosition : '';
  const host = rec.lordCount ?? rec.hostCount ?? rec.zhuSuan;
  const guest = rec.guestCount ?? rec.keSuan;
  const fixed = rec.setCount ?? rec.fixedCount ?? rec.dingSuan;
  const summaryParts = [
    ju !== undefined ? `${yy}${ju}局${pos ? `（太乙落${pos}）` : ''}` : '',
    host !== undefined ? `主算${host}` : '',
    guest !== undefined ? `客算${guest}` : '',
    fixed !== undefined ? `定算${fixed}` : '',
  ].filter(Boolean);
  const adjudication = rec.adjudication as { outcome?: string; initiative?: string } | undefined;
  const verdict = [adjudication?.outcome, adjudication?.initiative].filter(Boolean).join('、');
  if (summaryParts.length) lines.push(`主客定局：${summaryParts.join('、')}${verdict ? `；裁定${verdict}` : ''}。`);
  return lines;
}

export function digestInstant(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const basis = rec.basis as { localDateTime?: string; timezone?: number } | undefined;
  const bazi = rec.bazi as { pillars?: Record<string, { ganZhi?: string }>; patternOverview?: { pattern?: string } } | undefined;
  const ziwei = rec.ziwei as { soulBranch?: string; fiveElementsClass?: string } | undefined;
  const astro = rec.astrolabe as { points?: Array<{ id?: string; sign?: string }>; angles?: Array<{ id?: string; sign?: string }> } | undefined;
  const qz = rec.qizheng as { mingGong?: string; mingZhu?: string } | undefined;
  const parts: string[] = [];
  if (bazi?.pillars) {
    parts.push(`即时四柱 ${['year', 'month', 'day', 'hour'].map((k) => bazi.pillars?.[k]?.ganZhi ?? '').join(' ')}（${bazi.patternOverview?.pattern ?? ''}）`);
  }
  if (ziwei?.soulBranch) {
    parts.push(`即时紫微命宫${ziwei.soulBranch}（${ziwei.fiveElementsClass ?? ''}）`);
  }
  if (astro?.points) {
    parts.push(`即时星盘太阳${astro.points.find((p) => p.id === 'sun')?.sign ?? ''}、月亮${astro.points.find((p) => p.id === 'moon')?.sign ?? ''}`);
  }
  if (qz?.mingGong) {
    parts.push(`即时七政命宫${qz.mingGong}（命主${qz.mingZhu ?? ''}）`);
  }
  if (parts.length || basis?.localDateTime) {
    lines.push(`即时盘骨架：${basis?.localDateTime ?? ''}｜${parts.join('；') || '已按所选时刻起盘'}。`);
  }
  return lines;
}

export function digestMaya(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const kin = typeof rec.kin === 'number' ? rec.kin : undefined;
  const fullName = typeof rec.fullName === 'string' ? rec.fullName : '';
  const wavespell = rec.wavespell as { nameZh?: string; day?: number } | undefined;
  const composite = rec.composite as { compositeKin?: number; compositeNode?: { fullName?: string } } | undefined;
  if (kin && fullName) {
    lines.push(`玛雅主线：Kin ${kin} ${fullName}（${wavespell?.nameZh ?? ''} 第${wavespell?.day ?? '?'}天）${composite?.compositeKin ? `；合盘 Kin ${composite.compositeKin} ${composite.compositeNode?.fullName ?? ''}` : ''}。`);
  }
  return lines;
}
