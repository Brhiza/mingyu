/** 一个即时盘只能解读已排出的子盘，八字紫微合盘可同时选用两组。 */
export const instantSchoolSystems = {
  ziping: 'bazi', tiaohou: 'bazi',
  sanhe: 'ziwei', feixing: 'ziwei',
  'western-classical': 'astrolabe', 'western-modern': 'astrolabe',
  guolao: 'qizheng', qintang: 'qizheng',
} as const;
export const instantChartTypes = ['bazi', 'ziwei', 'bazi-ziwei', 'astrolabe', 'qizheng'] as const;
export type InstantChartType = typeof instantChartTypes[number];
export type InstantSchool = keyof typeof instantSchoolSystems;
export const instantSchoolIds = Object.keys(instantSchoolSystems) as InstantSchool[];

export function instantSchoolApplies(type: unknown, school: string) {
  if (!Object.hasOwn(instantSchoolSystems, school)) return false;
  const system = instantSchoolSystems[school as InstantSchool];
  return type === system || (type === 'bazi-ziwei' && (system === 'bazi' || system === 'ziwei'));
}
