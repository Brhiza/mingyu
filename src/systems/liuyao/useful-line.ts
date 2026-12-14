import type { LiuyaoYaoDetail } from './types';

type UsefulLine = Pick<LiuyaoYaoDetail, 'position' | 'sixRelative'> &
  Partial<Pick<LiuyaoYaoDetail, 'isWorld' | 'isResponse' | 'isChanging' | 'isHiddenMove' | 'isVoid' | 'isMonthBreak' | 'isDayBreak'>> & {
    seasonState?: string;
  };
type Candidate = { references: readonly { source: '本卦' | '伏神'; position: number }[] };

const priorities = [
  ['明动优先', (line: UsefulLine) => Boolean(line.isChanging)],
  ['暗动优先', (line: UsefulLine) => Boolean(!line.isChanging && line.isHiddenMove)],
  ['不空不破优先', (line: UsefulLine) => !(line.isVoid || line.isMonthBreak || line.isDayBreak)],
  ['持世优先', (line: UsefulLine) => Boolean(line.isWorld)],
  ['临应优先', (line: UsefulLine) => Boolean(line.isResponse)],
  ['旺相优先', (line: UsefulLine) => line.seasonState === '旺'],
  ['旺相优先', (line: UsefulLine) => line.seasonState === '相'],
] as const;

function rank(line: UsefulLine) {
  return priorities.reduce((value, [, test]) => value * 2 + Number(test(line)), 0);
}

/** 理由取与次选爻比较最先分出高低的规则。 */
export function usefulLineReason(main: UsefulLine, others: UsefulLine[]) {
  const runner = others.reduce((a, b) => rank(a) >= rank(b) ? a : b);
  return priorities.find(([, test]) => test(main) !== test(runner))?.[0] ?? '同级按爻序';
}

/** 用神两现先取明动、次取暗动，再辨空破与持世临应，末以旺相定先后。 */
export function selectLiuyaoUsefulLine<T extends UsefulLine>(
  lines: readonly T[], candidate?: Candidate | null, focusRelative?: string,
): T | undefined {
  const positions = candidate && new Set(candidate.references.filter((ref) => ref.source === '本卦').map((ref) => ref.position));
  let selected: T | undefined;
  for (const line of lines) {
    if (positions ? !positions.has(line.position) : line.sixRelative !== focusRelative) continue;
    if (!selected || rank(line) > rank(selected)) selected = line;
  }
  return selected;
}

/** 复合问事多用神（如财+子孙+世爻）旺衰及空破汇总，辅助防顾此失彼。 */
export function summarizeMultiUsefulLines<T extends UsefulLine>(
  lines: readonly T[],
  relatives: readonly string[],
): string {
  const parts = relatives.map((rel) => {
    const pick = selectLiuyaoUsefulLine(lines, null, rel);
    if (!pick) return `${rel}：未现（须查伏神）`;
    const flags = [
      pick.isChanging ? '动' : pick.isHiddenMove ? '暗动' : '静',
      pick.isVoid ? '旬空' : '',
      pick.isMonthBreak ? '月破' : '',
      pick.isDayBreak ? '日破' : '',
      pick.seasonState ?? '',
    ].filter(Boolean).join('·');
    return `${rel}(第${pick.position}爻·${flags})`;
  });
  return parts.join('｜');
}
