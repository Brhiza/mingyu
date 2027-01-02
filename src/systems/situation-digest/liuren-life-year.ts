import { formatSections, kvLines } from '../shared/declarative';
import { isLiuchong as isChong, isLiuhe as isHe, isLiuhai } from '../ganzhi-foundation';
import { resolveLiurenLifeYear } from '../liuren/life-year';

function provisionalBirth(
  life: NonNullable<ReturnType<typeof resolveLiurenLifeYear>>,
  describe: (label: string, branch: string) => readonly [string, string],
) {
  return formatSections([{ title: '所报本命待确认', lines: kvLines([
    ['所报生年', life.birthCycle + (life.precise ? '（按出生日期换算农历年）' : '（未核春节前后）')],
    describe('本命落位', life.birthCycle[1]),
    ['取用限制', '主体待确认，仅列所报生年落位。请明确本人及性别，暂不据此取行年或年命救应。'],
  ]) }]);
}

type PlateEntry = { groundBranch?: string; heavenBranch?: string; branch?: string; god?: string; general?: string };

export function buildLiurenLifeYearSection(
  question: string, chartTimestamp: number, plate: ReadonlyArray<PlateEntry>, voidBranches: readonly string[] = [],
): string {
  const life = resolveLiurenLifeYear(question, chartTimestamp);
  if (!life) return '';
  const { gender, birthCycle, nominalAge, selected, male, female, precise } = life;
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
  if (life.pendingSubject) return provisionalBirth(life, describe);
  const birthBranch = birthCycle.slice(1, 2);
  const yearBranch = selected?.slice(1, 2);
  const birthYearRel = yearBranch
    ? (isChong(birthBranch, yearBranch) ? `（行年${yearBranch}六冲本命${birthBranch}，防变动奔波）`
      : isHe(birthBranch, yearBranch) ? `（行年${yearBranch}六合本命${birthBranch}，易得牵合）`
      : isLiuhai(birthBranch, yearBranch) ? `（行年${yearBranch}六害本命${birthBranch}，防暗损）` : '')
    : '';
  const lines = kvLines([
    ['本命年柱', `${birthCycle}（虚岁${nominalAge}岁）${precise ? "，按出生日期换算农历年" : "，仅按所报生年取支，未核春节前后"}`], describe('本命落位', birthBranch),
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
  const life = resolveLiurenLifeYear(question, chartTimestamp);
  if (!life) return '';
  const { gender, birthCycle, nominalAge, selected, male, female, precise } = life;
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
  if (life.pendingSubject) return provisionalBirth(life, describe);
  const lines = kvLines([
    ['本命年柱', `${birthCycle}（虚岁${nominalAge}岁）${precise ? "，按出生日期换算农历年" : "，仅按所报生年取支，未核春节前后"}`], describe('本命落位', birthCycle.slice(1, 2)),
    ...(selected ? [
      [gender === '男' ? '男命行年（1岁丙寅顺行）' : '女命行年（1岁壬申逆行）', selected] as const,
      describe('行年落位', selected.slice(1, 2)),
    ] : [['行年参考', `男命在${male}（${male.slice(1, 2)}），女命在${female}（${female.slice(1, 2)}）（补选性别可精准锁定）`] as const]),
  ]);
  return formatSections([{ title: '本命与行年', lines }]);
}
