import type { LiuyaoYaoDetail } from './types';

type UsefulLine = Pick<LiuyaoYaoDetail, 'position' | 'sixRelative'> &
  Partial<Pick<LiuyaoYaoDetail, 'isWorld' | 'isChanging' | 'isHiddenMove' | 'isVoid' | 'isMonthBreak' | 'isDayBreak'>>;
type Candidate = { references: readonly { source: '本卦' | '伏神'; position: number }[] };

/** 用神两现先取明动、次取暗动，再辨空破，最后以持世定先后。 */
export function selectLiuyaoUsefulLine<T extends UsefulLine>(
  lines: readonly T[], candidate?: Candidate | null, focusRelative?: string,
): T | undefined {
  const positions = candidate && new Set(candidate.references.filter((ref) => ref.source === '本卦').map((ref) => ref.position));
  const priority = (line: UsefulLine) => (line.isChanging ? 8 : line.isHiddenMove ? 4 : 0)
    + (line.isVoid || line.isMonthBreak || line.isDayBreak ? 0 : 2) + Number(Boolean(line.isWorld));
  let selected: T | undefined;
  for (const line of lines) {
    if (positions ? !positions.has(line.position) : line.sixRelative !== focusRelative) continue;
    if (!selected || priority(line) > priority(selected)) selected = line;
  }
  return selected;
}
