import type { DigestRecord } from './types';

export function digestResidential(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const agreements = Array.isArray(rec.agreements)
    ? (rec.agreements as Array<{ level?: string; title?: string; detail?: string }>)
    : [];
  const advice = Array.isArray(rec.advice) ? (rec.advice as string[]) : [];
  if (agreements.length) {
    lines.push(
      `风水分层重点：${agreements.slice(0, 2).map((a) => `[${a.level ?? ''}] ${a.title ?? ''}`).join('；')}。`,
    );
  }
  if (advice.length) {
    lines.push(`首要调整建议：${advice[0]}`);
  }
  return lines;
}

export function digestBazhai(rec: DigestRecord): string[] {
  const comps = Array.isArray(rec.comparisons) ? rec.comparisons as Array<{
    year?: number | null; mingGua: string; sitMountain: string; houseGua: string; match: string;
    mingGroup: string; houseGroup: string;
    directions: Array<{ direction: string; ming: string; mingLuck: string }>;
  }> : [];
  const mingPalaces = Array.isArray(rec.mingPalaces) ? rec.mingPalaces as Array<{
    year?: number | null; gua: string; palaces: Array<{ direction: string; label: string; luck: string }>;
  }> : [];
  const birth = rec.birth as { years?: number[]; rule?: string } | undefined;
  const measurement = rec.measurement as { candidates?: Array<{ sitMountain: string }> } | undefined;
  const yearLabel = (year?: number | null) => typeof year === 'number' ? `立春年取 ${year} 年，` : '';
  const multiMountains = (measurement?.candidates?.length ?? 0) > 1;
  const lines = comps.length
    ? comps.map((c) => {
      const goodDirs = c.directions.filter((d) => d.mingLuck === '吉').map((d) => `${d.direction}(${d.ming})`).join('、');
      const condition = multiMountains ? `若复测坐向落在${c.sitMountain}山，` : '';
      return `命宅对照：${yearLabel(c.year)}${condition}命卦${c.mingGua}（${c.mingGroup}）配${c.sitMountain}山${c.houseGua}宅（${c.houseGroup}），${c.match}${goodDirs ? `；命卦四吉方：${goodDirs}` : ''}。`;
    })
    : mingPalaces.map((mp) => {
      const goodDirs = mp.palaces.filter((d) => d.luck === '吉').map((d) => `${d.direction}(${d.label})`).join('、');
      return `命卦主线：${yearLabel(mp.year)}${mp.gua}命${goodDirs ? `；四吉方：${goodDirs}` : ''}。`;
    });
  if ((birth?.years?.length ?? 0) > 1 && birth?.rule) lines.unshift(birth.rule);
  return lines;
}

export function digestXuankong(rec: DigestRecord): string[] {
  const charts = Array.isArray(rec.charts)
    ? (rec.charts as Array<{ period?: { yuan?: string; yun?: number }; sitMountain?: string; facingMountain?: string; formation?: string; combinations?: Array<{ name?: string }> }>)
    : [];
  const label = charts.length > 1 ? '飞星候选' : '飞星主线';
  return charts.map((c) => {
    const combos = (c.combinations ?? []).slice(0, 3).map((x) => x.name).filter(Boolean);
    return `${label}：${c.period?.yuan ?? ''}${c.period?.yun ?? ''}运 ${c.sitMountain ?? ''}山${c.facingMountain ?? ''}向（${c.formation ?? ''}）${combos.length ? `；关键组合：${combos.join('、')}` : ''}。`;
  });
}
