import rules from './field-rules.json';
import { formatSections, kvLines } from '../shared/declarative';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getBranchWuxing, getStemWuxing, isKe, isSheng } from '../calendar';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { getLunarDayAt } from '../lunar-calendar';
import { parseQuestionContext } from '../question-context';
import { arrayField, digestFields, extractDigest, textField } from './fields';
import type { DigestRecord } from './types';

type PlateEntry = { groundBranch?: string; heavenBranch?: string; branch?: string; god?: string; general?: string };
function cycleOffset(cycle: readonly string[], value: string, steps: number): string {
  return cycle[((cycle.indexOf(value) + steps) % cycle.length + cycle.length) % cycle.length];
}

export function buildLiurenLifeYearSection(
  question: string, chartTimestamp: number, plate: ReadonlyArray<PlateEntry>, voidBranches: readonly string[] = [],
): string {
  const { birthYear, gender } = parseQuestionContext(question);
  if (!birthYear) return '';
  const time = typeof chartTimestamp === 'number' && Number.isFinite(chartTimestamp) ? chartTimestamp : Date.now();
  const nominalAge = Math.max(1, getLunarDayAt(time).getYear() - birthYear + 1);
  const birthCycle = getYearSixtyCycle(birthYear);
  const steps = nominalAge - 1;
  const year = (stem: string, branch: string, offset: number) =>
    cycleOffset(HEAVENLY_STEMS, stem, offset) + cycleOffset(EARTHLY_BRANCHES, branch, offset);
  const male = year('丙', '寅', steps), female = year('壬', '申', -steps);
  const describe = (label: string, branch: string) => {
    const ground = plate.find((entry) => (entry.groundBranch ?? entry.branch) === branch);
    const heaven = plate.find((entry) => (entry.heavenBranch ?? entry.branch) === branch);
    const god = (entry: PlateEntry) => {
      const name = entry.god ?? entry.general ?? '';
      return name ? '乘' + name : '';
    };
    const notes = [
      ground && `地盘${branch}上见${ground.heavenBranch ? '天盘' + ground.heavenBranch : ''}${god(ground)}`,
      heaven && `天盘${branch}${god(heaven)}${heaven.groundBranch ? '临' + heaven.groundBranch : ''}`,
      voidBranches.includes(branch) && '落旬空',
    ];
    return [`${label}（${branch}）`, notes.filter(Boolean).join('；') || '待结合四课三传参看'] as const;
  };
  const selected = gender === '男' ? male : gender === '女' ? female : undefined;
  const lines = kvLines([
    ['本命年柱', `${birthCycle}（虚岁${nominalAge}岁）`], describe('本命落位', birthCycle.slice(1, 2)),
    ...(selected ? [
      [gender === '男' ? '男命行年（1岁丙寅顺行）' : '女命行年（1岁壬申逆行）', selected] as const,
      describe('行年落位', selected.slice(1, 2)),
    ] : [['行年参考', `男命在${male}（${male.slice(1, 2)}），女命在${female}（${female.slice(1, 2)}）（补选性别可精准锁定）`] as const]),
  ]);
  return formatSections([{ title: '本命与行年', lines }]);
}

export function buildJinkoujueLifeYearSection(
  question: string,
  chartTimestamp: number,
  positions: {
    guiShen: { stem?: string; branch: string; god?: string };
    jiangShen: { stem?: string; branch: string };
    diFen: { branch: string };
  },
  voidBranches: readonly string[] = [],
): string {
  const { birthYear, gender } = parseQuestionContext(question);
  if (!birthYear) return '';
  const time = typeof chartTimestamp === 'number' && Number.isFinite(chartTimestamp) ? chartTimestamp : Date.now();
  const nominalAge = Math.max(1, getLunarDayAt(time).getYear() - birthYear + 1);
  const birthCycle = getYearSixtyCycle(birthYear);
  const steps = nominalAge - 1;
  const year = (stem: string, branch: string, offset: number) =>
    cycleOffset(HEAVENLY_STEMS, stem, offset) + cycleOffset(EARTHLY_BRANCHES, branch, offset);
  const male = year('丙', '寅', steps), female = year('壬', '申', -steps);
  const describe = (label: string, branch: string) => {
    const notes: string[] = [];
    if (positions.guiShen.branch === branch) {
      notes.push(`临贵神${positions.guiShen.stem ?? ''}${branch}${positions.guiShen.god ? `乘${positions.guiShen.god}` : ''}`);
    }
    if (positions.jiangShen.branch === branch) {
      notes.push(`临将神${positions.jiangShen.stem ?? ''}${branch}`);
    }
    if (positions.diFen.branch === branch) {
      notes.push(`临地分${branch}`);
    }
    if (voidBranches.includes(branch)) notes.push('落旬空');
    return [`${label}（${branch}）`, notes.join('；') || '待结合四位与用爻参看'] as const;
  };
  const selected = gender === '男' ? male : gender === '女' ? female : undefined;
  const lines = kvLines([
    ['本命年柱', `${birthCycle}（虚岁${nominalAge}岁）`], describe('本命落位', birthCycle.slice(1, 2)),
    ...(selected ? [
      [gender === '男' ? '男命行年（1岁丙寅顺行）' : '女命行年（1岁壬申逆行）', selected] as const,
      describe('行年落位', selected.slice(1, 2)),
    ] : [['行年参考', `男命在${male}（${male.slice(1, 2)}），女命在${female}（${female.slice(1, 2)}）（补选性别可精准锁定）`] as const]),
  ]);
  return formatSections([{ title: '本命与行年', lines }]);
}

type Transmission = { stage?: string; branch?: string; wuxing?: string; seasonState?: string; isVoid?: boolean };
type Evidence = { counterEvidenceFacts?: Array<{ promptText?: string }> };
function transmissionBalance(transmissions: Transmission[], dayStem: string, pattern: string): string | undefined {
  if (transmissions.length !== 3) return undefined;
  const [first, middle, last] = transmissions.map((t) => t.wuxing || (t.branch ? getBranchWuxing(t.branch) : ''));
  const stem = dayStem ? getStemWuxing(dayStem) : '';
  const strong = (t: Transmission) => ['旺', '相'].includes(t.seasonState ?? '') && !t.isVoid;
  const firstStrong = strong(transmissions[0]), lastStrong = strong(transmissions[2]);
  const supports = (a: string, b: string) => a && b && (a === b || isSheng(a, b));
  const harms = (element: string) => element && stem && isKe(element, stem);
  const voids = transmissions.filter((t) => t.isVoid);
  const trend = voids.length ? `空亡待填（${voids.map((t) => t.stage).join('、')}落空）`
    : supports(first, middle) && supports(middle, last) && firstStrong && lastStrong && !harms(last) ? '顺生递进'
      : (!firstStrong || harms(first)) && lastStrong ? '先阻后通' : firstStrong && (!lastStrong || harms(last)) ? '先顺后折'
        : pattern === '伏吟' || pattern === '反吟' ? `${pattern}滞缓/反复` : '递传互制';
  return `${transmissions.map((t) => (t.branch ?? '') + (t.isVoid ? '(空)' : '')).join('→')}呈「${trend}」。`;
}

export function digestLiuren(rec: DigestRecord): string[] {
  const rule = textField(rec.transmissionRule) || '大六壬四课三传', pattern = textField(rec.transmissionPattern);
  const day = (rec.ganzhi as { day?: string } | undefined)?.day?.[0] ?? '';
  const warnings = (rec.evidenceAnalysis as Evidence | undefined)?.counterEvidenceFacts;
  return digestFields([
    ['课传主线', `${rule}${pattern ? `（传态${pattern}）` : ''}，干支及天将顺逆并看。`],
    ['三传制衡', transmissionBalance(arrayField<Transmission>(rec.threeTransmissions), day, pattern)],
    ['', warnings?.length ? `反证提醒：${warnings[0]?.promptText ?? ''}` : undefined],
  ]);
}

export function digestJinkoujue(rec: DigestRecord): string[] {
  const position = (rec.yinYangUse as { usePosition?: string } | undefined)?.usePosition;
  const warning = (rec.evidenceAnalysis as Evidence | undefined)?.counterEvidenceFacts?.[0]?.promptText;
  return extractDigest({
    ...(rec.positions as DigestRecord | undefined), use: position ? `；以${position}发用` : '',
    moves: arrayField<{ name?: string }>(rec.movements).map((item) => item.name).filter(Boolean).join('、'),
    warning: warning?.replace('，力量条件偏弱', ''),
  }, rules.jinkoujue);
}

export const digestXiaoliuren = (rec: DigestRecord): string[] => extractDigest(rec, rules.xiaoliuren);
