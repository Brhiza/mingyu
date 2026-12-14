import groupA from './a.json';
import groupB from './b.json';
import groupC from './c.json';

// 网站构建和非浏览器入口共用同一份解读目录，不另维护 ID 清单。
export function buildSchoolIdentifiers(): Record<string, string[]> {
  const entries: Record<string, object | string> = { ...groupA, ...groupB, ...groupC };
  return Object.fromEntries(Object.entries(entries).map(([method, entry]) => {
    const source = typeof entry === 'string' ? entries[entry] : entry;
    return [method, Object.keys(source)];
  }));
}
