import rules from './field-rules.json';
import { arrayField, digestFields, extractDigest } from './fields';
import type { DigestRecord } from './types';

export function digestResidential(rec: DigestRecord): string[] {
  const agreements = arrayField<{ level?: string; title?: string }>(rec.agreements).slice(0, 2);
  const advice = arrayField<string>(rec.advice);
  return digestFields([
    ['风水分层重点', agreements.length > 0 && agreements.map(({ level, title }) => `[${level ?? ''}] ${title ?? ''}`).join('；') + '。'],
    ['', advice.length > 0 && `首要调整建议：${advice[0]}`],
  ]);
}

type Direction = { direction: string };
export function digestBazhai(rec: DigestRecord): string[] {
  const comparisons = arrayField<{ year?: number | null; mingGua: string; sitMountain: string; houseGua: string;
    match: string; mingGroup: string; houseGroup: string; directions: Array<Direction & { ming: string; mingLuck: string }> }>(rec.comparisons);
  const palaces = arrayField<{ year?: number | null; gua: string; palaces: Array<Direction & { label: string; luck: string }> }>(rec.mingPalaces);
  const birth = rec.birth as { years?: number[]; rule?: string } | undefined;
  const measurement = rec.measurement as { candidates?: unknown[] } | undefined;
  const year = (value?: number | null) => typeof value === 'number' ? `立春年取 ${value} 年，` : '';
  const multi = (measurement?.candidates?.length ?? 0) > 1;
  const tail = (label: string, dirs: string[]) => dirs.length ? `；${label}：${dirs.join('、')}。` : '。';
  const lines = comparisons.length ? comparisons.map((c) => {
    const dirs = c.directions.flatMap((d) => d.mingLuck === '吉' ? [`${d.direction}(${d.ming})`] : []);
    const scope = multi ? `若复测坐向落在${c.sitMountain}山，` : '';
    return `命宅对照：${year(c.year)}${scope}命卦${c.mingGua}（${c.mingGroup}）配${c.sitMountain}山${c.houseGua}宅（${c.houseGroup}），${c.match}${tail('命卦四吉方', dirs)}`;
  }) : palaces.map((p) => {
    const dirs = p.palaces.flatMap((d) => d.luck === '吉' ? [`${d.direction}(${d.label})`] : []);
    return `命卦主线：${year(p.year)}${p.gua}命${tail('四吉方', dirs)}`;
  });
  return (birth?.years?.length ?? 0) > 1 && birth?.rule ? [birth.rule, ...lines] : lines;
}

export function digestXuankong(rec: DigestRecord): string[] {
  const charts = arrayField<{ period?: { yuan?: string; yun?: number }; sitMountain?: string; facingMountain?: string;
    formation?: string; combinations?: Array<{ name?: string }> }>(rec.charts);
  const label = charts.length > 1 ? '飞星候选' : '飞星主线';
  return charts.flatMap((c) => {
    const combos = c.combinations?.slice(0, 3).map((item) => item.name).filter(Boolean).join('、');
    return extractDigest({ ...c, label, combinations: combos ? '；关键组合：' + combos : '' }, rules.housing);
  });
}
