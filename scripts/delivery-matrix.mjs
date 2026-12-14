import { methodExamples } from './method-examples.mjs';

export const instantCases = {
  'bazi-ziwei': ['ziping', 'tiaohou', 'sanhe', 'feixing'],
  bazi: ['ziping', 'tiaohou'],
  ziwei: ['sanhe', 'feixing'],
  astrolabe: ['western-modern', 'western-classical'],
  qizheng: ['guolao', 'qintang'],
};
export const withoutSchools = new Set(['random-divination', 'calendar', 'character-query', 'bazi-reverse']);

// 以发布示例为独立清单，核对真正运行且通过的用例。文件被改名、删除或误用日常抽样时都不能静默通过。
export function deliveryMatrix() {
  const methods = Object.keys(methodExamples);
  const schools = methods.filter(id => !withoutSchools.has(id));
  if (methods.length !== 48 || schools.length !== 44) throw Error('请复核 48 项发布示例与 44 项流派清单');
  const types = methods.flatMap(id => id === 'instant' ? Object.keys(instantCases).map(type => id + ' / ' + type) : id);
  return new Set([
    ...methods.map(id => '盘面 → 初排、追问、压缩复盘 · ' + id),
    ...methods.map(id => 'HTTP、MCP、CLI 排盘及网页直连与紧凑复盘 · ' + id),
    ...types.map(id => '流派在初排、压缩复盘、追问改选和各端交付一致 · ' + id),
    ...schools.map(id => '换题逆序、去派与旧选择隔离 · ' + id),
    ...schools.map(id => '逐法反序核证，多选保留每项单选的实盘事实 · ' + id),
  ]);
}
