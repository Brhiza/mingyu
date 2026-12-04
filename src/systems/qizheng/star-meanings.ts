import starMeaningsData from './star-meanings-tables.json';
// 依据旧项目对十一曜的现代整理提炼；不是经校核的古籍原文。
const meanings: Record<string, string> = starMeaningsData.meanings;

export function renderQizhengStarMeanings(stars: readonly { name: string }[]) {
  const lines = stars.map(({ name }) => {
    const meaning = meanings[name];
    if (!meaning) throw new Error(`缺少七政星曜取象参考：${name}`);
    return `${name}：${meaning}`;
  });
  return `【十一曜传统取象参考】\n${lines.join('\n')}\n以上为项目整理的传统取象，未经古籍原文校核，不是对本盘的事实断言；须结合宫位、庙旺、吊照与资料限制分析。`;
}
