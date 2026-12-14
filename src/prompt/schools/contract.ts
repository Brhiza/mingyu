const suffixes = {
  single: {
    normal: '引本盘具体事实，说明结论成立和受限条件。',
    brief: '据本盘列成立与受限条件。',
  },
  multiple: {
    normal: '按所选顺序分述各法的盘面依据与反证，再列同向、分歧及其原因，不投票或合分。',
    brief: '依次列本盘正反证、异同与成因，不投票或合分。',
  },
  boundary: {
    normal: '以原排盘口径为准，缺项或不适用须指出，不换盘补算。',
    brief: '注明缺项与不适用处，不换盘补算。',
  },
};

export function readingContract(steps: readonly string[]): string {
  if (!steps.length) return '';
  const compare = steps.length > 1 ? suffixes.multiple : suffixes.single;
  return `解读次序：${steps.join('。')}。${compare.normal}${suffixes.boundary.normal}`;
}

/** 只精简引擎自己的通用尾句，保留每一派的步骤、标签和取证边界。 */
export function compactReadingContract(line: string): string {
  for (const rule of [suffixes.single, suffixes.multiple]) {
    const tail = rule.normal + suffixes.boundary.normal;
    if (line.endsWith(tail)) return line.slice(0, -tail.length) + rule.brief + suffixes.boundary.brief;
  }
  return line;
}
