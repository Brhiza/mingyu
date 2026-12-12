import type { LiuyaoYaoDetail } from './types';

type UsefulLine = Pick<LiuyaoYaoDetail, 'position' | 'sixRelative'> &
  Partial<Pick<LiuyaoYaoDetail, 'isWorld' | 'isResponse' | 'isChanging' | 'isHiddenMove' | 'isVoid' | 'isMonthBreak' | 'isDayBreak'>> & {
    seasonState?: string;
  };
type Candidate = { references: readonly { source: '本卦' | '伏神'; position: number }[] };

/** 用神两现先取明动、次取暗动，再辨空破与持世临应，末以旺相定先后。 */
export function selectLiuyaoUsefulLine<T extends UsefulLine>(
  lines: readonly T[], candidate?: Candidate | null, focusRelative?: string,
): T | undefined {
  const positions = candidate && new Set(candidate.references.filter((ref) => ref.source === '本卦').map((ref) => ref.position));
  const priority = (line: UsefulLine) =>
    (line.isChanging ? 64 : line.isHiddenMove ? 32 : 0)
    + (line.isVoid || line.isMonthBreak || line.isDayBreak ? 0 : 16)
    + (line.isWorld ? 8 : line.isResponse ? 4 : 0)
    + (line.seasonState === '旺' ? 2 : line.seasonState === '相' ? 1 : 0);
  let selected: T | undefined;
  for (const line of lines) {
    if (positions ? !positions.has(line.position) : line.sixRelative !== focusRelative) continue;
    if (!selected || priority(line) > priority(selected)) selected = line;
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
