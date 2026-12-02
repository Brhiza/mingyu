import type { DigestRecord } from './types';

export function digestMinglu(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const baziObj = rec.bazi as { chart?: { pillars?: Record<string, { gan?: string; zhi?: string }>; strength?: { status?: string }; patternOverview?: { pattern?: string }; usefulGod?: { favorableWuxing?: string[]; unfavorableWuxing?: string[] } } } | undefined;
  const ziweiObj = rec.ziwei as { natal?: { soulBranch?: string; fiveElementsClass?: string; palaces?: Array<{ name?: string; majorStars?: Array<{ name?: string }> }> } } | undefined;
  const astroObj = rec.astrolabe as { points?: Array<{ id?: string; sign?: string; house?: number }>; angles?: Array<{ id?: string; sign?: string }> } | undefined;
  const corr = rec.baziZiweiCorroboration as {
    crossSystemBalance?: {
      dataStatus?: string;
      resonances?: unknown[];
      complements?: unknown[];
      tensions?: unknown[];
      incomparable?: string[];
    };
  } | null | undefined;
  const bz = baziObj?.chart;
  if (bz?.pillars?.day?.gan && bz.pillars.month?.zhi) {
    const fav = bz.usefulGod?.favorableWuxing?.join('、') || '';
    lines.push(
      `八字骨架：${bz.pillars.day.gan}日主生于${bz.pillars.month.zhi}月（${bz.strength?.status ?? ''}），主格「${bz.patternOverview?.pattern ?? ''}」${fav ? `，喜用[${fav}]` : ''}。`,
    );
  }
  if (ziweiObj?.natal?.soulBranch) {
    const mingStars = ziweiObj.natal.palaces?.find((p) => p.name === '命宫')?.majorStars?.map((s) => s.name).join('、') || '借对宫';
    lines.push(
      `紫微与星盘：紫微命宫${ziweiObj.natal.soulBranch}（${mingStars}·${ziweiObj.natal.fiveElementsClass ?? ''}）${astroObj?.points ? `；星盘上升${astroObj.angles?.find((a) => a.id === 'asc')?.sign ?? ''}、太阳${astroObj.points.find((p) => p.id === 'sun')?.sign ?? ''}、月亮${astroObj.points.find((p) => p.id === 'moon')?.sign ?? ''}` : ''}。`,
    );
  }
  const bal = corr?.crossSystemBalance;
  if (bal) {
    if ((bal.incomparable?.length ?? 0) > 0) {
      lines.push('八字×紫微结构化核验：因输入或资料不足无法比较，请分别按单盘事实参看。');
    } else if ((bal.resonances?.length ?? 0) > 0 || (bal.tensions?.length ?? 0) > 0 || (bal.complements?.length ?? 0) > 0) {
      lines.push(
        `八字×紫微结构化核验：检出 ${bal.resonances?.length ?? 0} 项同向条件、${bal.complements?.length ?? 0} 项互补线索、${bal.tensions?.length ?? 0} 项冲突/张力（仅限八字×紫微同确切出生时刻，其余体系独立呈现）。`,
      );
    }
  }
  return lines;
}

export function digestBaziReverse(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const inp = rec.input as { pillars?: { year?: string; month?: string; day?: string; hour?: string }; startYear?: number; endYear?: number } | undefined;
  const cands = Array.isArray(rec.candidates) ? (rec.candidates as Array<{ start?: string; end?: string }>) : [];
  const pillarStr = inp?.pillars ? [inp.pillars.year, inp.pillars.month, inp.pillars.day, inp.pillars.hour].filter(Boolean).join(' ') : '';
  lines.push(
    `反推主线：四柱「${pillarStr}」在 ${inp?.startYear ?? ''}–${inp?.endYear ?? ''} 年间共命中 ${cands.length} 个候选时段。`,
  );
  if (cands.length) {
    lines.push(
      `时间窗口：首段起于 ${cands[0].start ?? ''}；末段止于 ${cands.at(-1)?.end ?? ''}。`,
    );
  }
  return lines;
}
