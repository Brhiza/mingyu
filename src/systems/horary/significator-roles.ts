// 宫主是盘面事实。月亮代领只用于能组成两颗不同征象星的成事路径。
export function horaryRoles(querent?: string | null, quesited?: string | null) {
  const same = Boolean(querent && querent === quesited);
  const fallbackToMoon = same && querent !== 'moon';
  const sharedMoon = same && !fallbackToMoon;
  const gap = !querent || !quesited
    ? '主客宫主资料不全，无法比较征象星'
    : sharedMoon ? '主客同为月亮，月亮不能再代领，缺少独立的两颗征象星' : '';
  const note = gap || (fallbackToMoon ? '同主星由月亮代领问卜者' : '');
  return { fallbackToMoon, sharedMoon, gap, note };
}

// 一颗星兼任两种角色时，同一对接触只计一次。null 既可能是无相位，也可能根本不可比较。
export function horaryAspectRows(querent?: string | null, quesited?: string | null) {
  const seen = new Map<string, string>();
  const pairs = [
    ['querentToQuesited', '1宫主 ↔ 事体主', querent, quesited],
    ['moonToQuesited', '月亮 ↔ 事体主', 'moon', quesited],
    ['moonToQuerent', '月亮 ↔ 1宫主', 'moon', querent],
  ] as const;
  return pairs.map(([key, label, a, b]) => {
    if (!a || !b) return { key, label, reason: '宫主缺失，不可比较' };
    if (a === b) return { key, label, reason: '同一颗星，不作自身相位比较' };
    const pair = [a, b].sort().join(':');
    const first = seen.get(pair);
    if (!first) seen.set(pair, label);
    return { key, label, reason: first ? `与“${first}”为同一对，不重复计证` : '' };
  });
}
