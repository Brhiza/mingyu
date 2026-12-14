// 保留签谱原始资料，展示与解读仅引用当签。
function parseChineseSignNumber(token: string): number {
  if (/^\d+$/u.test(token)) return Number(token);
  const digits: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
  if (token === '十') return 10;
  const parts = token.split('十');
  if (parts.length === 1) return digits[parts[0]] ?? Number.NaN;
  const tens = parts[0] ? (digits[parts[0]] ?? Number.NaN) : 1;
  const ones = parts[1] ? (digits[parts[1]] ?? Number.NaN) : 0;
  return tens * 10 + ones;
}

export function currentSignStory(story: string, number: number) {
  return story.split(/(?<=[。！？!?])\s*/u).map((sentence) => sentence.trim()).filter((sentence) => {
    const references = [...sentence.matchAll(/第\s*(\d+|[一二三四五六七八九十]{1,3})\s*签/gu)];
    return references.every((match) => parseChineseSignNumber(match[1]) === number) && !sentence.includes('全方位的多');
  }).join('');
}
