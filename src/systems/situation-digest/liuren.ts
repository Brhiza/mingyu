import rules from './field-rules.json';
import { formatSections, kvLines } from '../shared/declarative';
import { EARTHLY_BRANCHES, HEAVENLY_STEMS, getBranchWuxing, getStemWuxing, isChong, isHe, isKe, isSheng } from '../calendar';
import { getYearSixtyCycle, isLiuhai } from '../ganzhi-foundation';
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
  const birthBranch = birthCycle.slice(1, 2);
  const yearBranch = selected?.slice(1, 2);
  const birthYearRel = yearBranch
    ? (isChong(birthBranch, yearBranch) ? `（行年${yearBranch}六冲本命${birthBranch}，防变动奔波）`
      : isHe(birthBranch, yearBranch) ? `（行年${yearBranch}六合本命${birthBranch}，易得牵合）`
      : isLiuhai(birthBranch, yearBranch) ? `（行年${yearBranch}六害本命${birthBranch}，防暗损）` : '')
    : '';
  const lines = kvLines([
    ['本命年柱', `${birthCycle}（虚岁${nominalAge}岁）`], describe('本命落位', birthBranch),
    ...(selected ? [
      [gender === '男' ? '男命行年（1岁丙寅顺行）' : '女命行年（1岁壬申逆行）', `${selected}${birthYearRel}`] as const,
      describe('行年落位', yearBranch!),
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
function transmissionBalance(
  transmissions: Transmission[],
  dayStem: string,
  pattern: string,
  isCareerOffer = false,
  dayBranch = '',
  monthBranch = '',
): string | undefined {
  if (transmissions.length !== 3) return undefined;
  const [first, middle, last] = transmissions.map((t) => t.wuxing || (t.branch ? getBranchWuxing(t.branch) : ''));
  const stem = dayStem ? getStemWuxing(dayStem) : '';
  const strong = (t: Transmission) => ['旺', '相'].includes(t.seasonState ?? '')
    && !t.isVoid
    && !(t.branch && monthBranch && isChong(t.branch, monthBranch))
    && !(t.branch && dayBranch && isChong(t.branch, dayBranch));
  const firstStrong = strong(transmissions[0]), lastStrong = strong(transmissions[2]);
  const supports = (a: string, b: string) => a && b && (a === b || isSheng(a, b));
  const harms = (element: string) => element && stem && isKe(element, stem);
  const voids = transmissions.filter((t) => t.isVoid);
  const [t0, t1, t2] = transmissions;
  const transDamaged = Boolean(
    (t0?.branch && t2?.branch && isChong(t0.branch, t2.branch))
    || (t0?.branch && t1?.branch && isLiuhai(t0.branch, t1.branch))
    || (t1?.branch && t2?.branch && isLiuhai(t1.branch, t2.branch))
    || (t0?.branch && t2?.branch && isLiuhai(t0.branch, t2.branch))
    || ['囚', '死'].includes(t1?.seasonState ?? ''),
  );
  const middleMediates = Boolean(!transmissions[1]?.isVoid && first && middle && last && isSheng(last, middle) && isSheng(middle, first));
  const childStripsOfficer = Boolean(isCareerOffer && harms(first) && first && last && isKe(last, first) && (!middleMediates || transDamaged));
  const trend = voids.length ? `空亡待填（${voids.map((t) => t.stage).join('、')}落空）`
    : childStripsOfficer ? (middleMediates && transDamaged ? '子孙克官（递生受冲害空衰折损，防offer受阻）' : '子孙克官（问职防剥官/offer受阻）')
      : (isCareerOffer && middleMediates && harms(first) && first && last && isKe(last, first)) ? '末生中、中生初（递生通关化克为生）'
        : supports(first, middle) && supports(middle, last) && firstStrong && lastStrong && !harms(last) ? '顺生递进'
          : (!firstStrong || harms(first)) && lastStrong ? '先阻后通'
            : (!firstStrong || harms(first)) && !lastStrong ? '先阻后折'
              : firstStrong && (!lastStrong || harms(last)) ? '先顺后折'
                : pattern === '伏吟' || pattern === '反吟' ? `${pattern}滞缓/反复` : '递传互制';
  return `${transmissions.map((t) => (t.branch ?? '') + (t.isVoid ? '(空)' : '')).join('→')}呈「${trend}」。`;
}

export function digestLiuren(rec: DigestRecord, question = ''): string[] {
  const rule = textField(rec.transmissionRule) || '大六壬四课三传', pattern = textField(rec.transmissionPattern);
  const ganzhi = rec.ganzhi as { day?: string; month?: string } | undefined;
  const day = ganzhi?.day?.[0] ?? '';
  const dayBranch = ganzhi?.day?.slice(-1) ?? '';
  const monthBranch = ganzhi?.month?.slice(-1) ?? '';
  const warnings = (rec.evidenceAnalysis as Evidence | undefined)?.counterEvidenceFacts;
  const isCareerOffer = /(?:求职|面试|定岗|晋升|升职|考公|录用|offer)/iu.test(question);
  const firstWarn = warnings?.[0]?.promptText ?? '';
  const activeWarn = rule.includes('元首') && firstWarn.startsWith('第一课') && firstWarn.includes('上克下')
    ? (warnings?.[1]?.promptText ?? '')
    : firstWarn;
  const extraKeyWarns = (warnings ?? [])
    .filter((w) => w.promptText && /日禄|日德|朱雀|天乙贵人|父母/.test(w.promptText) && w.promptText !== activeWarn)
    .map((w) => w.promptText!.replace(/（[^）]*）/gu, ''))
    .slice(0, 3);
  const combinedWarn = [activeWarn, ...extraKeyWarns].filter(Boolean).join('；');
  return digestFields([
    ['课传主线', `${rule}${pattern && pattern !== '递传' ? `（传态${pattern}）` : ''}，干支及天将顺逆并看。`],
    ['三传制衡', transmissionBalance(arrayField<Transmission>(rec.threeTransmissions), day, pattern, isCareerOffer, dayBranch, monthBranch)],
    ['', combinedWarn ? `反证提醒：${combinedWarn}` : undefined],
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
