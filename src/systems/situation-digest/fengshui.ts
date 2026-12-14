import rules from './field-rules.json';
import { analyzeYangZhaiSanYao } from '../bazhai/sanyao';
import { extractSanYaoAndCourtsFromQuestion } from '../bazhai/sanyao-prompt';
import { arrayField, digestFields, extractDigest } from './fields';
import type { DigestRecord } from './types';

type SanYaoScope = { houseGua?: string; mingGua?: string };
function sanYaoSummaryLine(question: string, scopes: SanYaoScope[]): string | false {
  const parsed = extractSanYaoAndCourtsFromQuestion(question);
  const { door, master, stove, stoveFacing } = parsed;
  if (!parsed.explicitSanYao || !door || !master || !stove) return false;
  try {
    const unique = new Map(scopes.map(scope => [[scope.houseGua, scope.mingGua].join('/'), scope]));
    const lines = [...unique.values()].map(({ houseGua: house, mingGua }) => {
      const sanYao = analyzeYangZhaiSanYao({ door, master, stove, stoveFacing, house, mingGua });
      const taboos = sanYao.taboos.length
        ? `；忌讳：${sanYao.taboos.map((t) => `${t.title}(${t.severity})`).join('、')}`
        : '；未触三要核心禁忌';
      const label = unique.size > 1 ? `若为${mingGua ?? ''}命${house ?? ''}宅，` : '';
      return `${label}${sanYao.verdict.summary.replace(/。$/u, '')}${taboos}。`;
    });
    return lines.join(' ');
  } catch {
    return false;
  }
}

export function digestResidential(rec: DigestRecord, question = ''): string[] {
  const agreements = arrayField<{ level?: string; title?: string }>(rec.agreements);
  const topAgreements = agreements.slice(0, 2);
  const extraTaboo = agreements.slice(2).find((a) => /警示|禁忌|冲突|五黄|二黑|煞/u.test(`${a.level ?? ''}${a.title ?? ''}`));
  const shownAgreements = extraTaboo ? [...topAgreements, extraTaboo] : topAgreements;
  const advice = arrayField<string>(rec.advice);
  const bazhai = rec.bazhai as { comparisons?: Array<{ houseGua?: string; mingGua?: string }> } | undefined;
  const houses = arrayField<{ houseGua?: string }>(rec.houses);
  const sanYaoLine = sanYaoSummaryLine(question, bazhai?.comparisons?.length ? bazhai.comparisons : houses);
  return digestFields([
    ['风水分层重点', shownAgreements.length > 0 && shownAgreements.map(({ level, title }) => `[${level ?? ''}] ${title ?? ''}`).join('；') + '。'],
    ['阳宅三要', sanYaoLine],
    ['', advice.length > 0 && `首要调整建议：${advice[0]}`],
  ]);
}

type Direction = { direction: string };
export function digestBazhai(rec: DigestRecord, question = ''): string[] {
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
  const explicitSanYao = sanYaoSummaryLine(question, comparisons.length ? comparisons : palaces.map(p => ({ mingGua: p.gua })));
  const tabooHint = !explicitSanYao && (comparisons.length > 0 || arrayField(rec.housePalaces).length > 0)
    ? `阳宅三要禁忌：灶忌压乾（火烧天门）与兑（火克兑金），${comparisons.some((c) => c.houseGua === '坎' || c.houseGua === '离') ? '坎离宅尤避门灶水火相射，' : ''}门主宜同组并避绝命/五鬼凶方。`
    : false;
  const extra = digestFields([
    ['阳宅三要', explicitSanYao],
    ['', tabooHint],
  ]);
  const base = (birth?.years?.length ?? 0) > 1 && birth?.rule ? [birth.rule, ...lines] : lines;
  return [...base, ...extra];
}

export function digestXuankong(rec: DigestRecord): string[] {
  const charts = arrayField<{ period?: { yuan?: string; yun?: number }; sitMountain?: string; facingMountain?: string;
    formation?: string; combinations?: Array<{ name?: string; evidence?: { scope?: string } }> }>(rec.charts);
  const boundaryTag = rec.periodBoundary === '交界双候选' ? '·元运交界' : '';
  const label = (charts.length > 1 ? '飞星候选' : '飞星主线') + boundaryTag;
  return charts.flatMap((c) => {
    const combos = c.combinations
      ?.filter((item) => item.evidence?.scope !== '单宫')
      .slice(0, 3)
      .map((item) => item.name)
      .filter(Boolean)
      .join('、');
    return extractDigest({ ...c, label, combinations: combos ? '；关键组合：' + combos : '' }, rules.housing);
  });
}
