import bodyNoise from './body-noise.json';

const titles = {
  'task': '任务',
  'contract': '解读与交付契约',
  'custom-framework': '用户自定义规则框架',
  'report-format': 'AI 报告输出规范',
  'output-language': 'Output Language / 输出语言',
  'task-anchor': '问事锚点',
  'selection': '解读选择',
  'situation': '局势要点',
  'time': '时间',
  'bazi-overview': '八字命盘概况',
  'ziwei-overview': '紫微命盘概况',
  'bazi-birth-window': '八字出生时段',
  'bazi-pattern-relations': '格局组合与互制关系',
  'bazi-useful-god': '用神裁定与落位',
  'bazi-cycles': '大运',
  'bazi-timing-summary': '岁运动态与格局引动（压平精要）',
  'bazi-timing-snapshot': '指定时刻岁运',
  'bazi-candidate-spirits': '候选时段：神煞仅列与共同项的差异',
  'ziwei-current-limit': '当前大限参考',
  'ziwei-timing-summary': '运限动态与流年四化（压平精要）',
  'astro-ephemeris': '星历提醒',
  'qizheng-natal': '七政四余本命',
  'qizheng-range': '七政四余出生时间范围',
  'qizheng-range-differences': '分支差异速览',
  'qizheng-range-events': '周期事件出生范围',
  'qizheng-stars': '十一星',
  'qizheng-aspects': '吊照',
  'qizheng-stem-transforms': '十干化曜',
  'qizheng-patterns': '古典格局',
  'qizheng-balance': '恩用仇难与星曜制衡关系',
  'spirits': '神煞',
  'theme': '主题',
  'school-evidence': '流派算法口径核验',
  'school-consensus': '跨流派共识与分歧研判',
  'bazhai-star-relations': '星宫生克',
  'bazhai-pattern-relations': '方位格局与理气制衡关系',
  'minglu-overview': '命录综合资料（V2 聚合）',
  'minglu-omissions': '未计算项目与原因',
  'minglu-focus': '重点',
  'astro-natal': '西洋星盘本命',
  'astro-natal-aspects': '本命相位',
  'astro-placements': '星体与计算点',
  'astro-progressions': '推运参考',
  'astro-transits': '行运快照',
  'bazi-natal': '八字命盘',
  'ziwei-natal': '紫微斗数',
  'qimen-patterns': '盘面格局',
  'qimen-palaces': '九宫',
  'vedic-natal': '本命、九分盘、十分盘与月宿',
  'vedic-house-rulers': '十二整宫与宫主飞宫',
  'suyao-natal': '本命宿曜基础盘',
  'suyao-timing': '《宿曜经》二十七宿（含凌犯/流年流月）',
  'human-design-core': '核心机械架构',
  'human-design-centers': '能量中心与通道分布',
  'maya-seal': '主印记与 13 月亮定位',
  'maya-oracle': '五方神谕（Oracle）',
  'qimen-focus': '事项用神落宫',
  'qimen-focus-relations': '奇门专轴用神生克',
} as const;

type KnownSectionId = keyof typeof titles;
export type PromptSectionId = KnownSectionId | 'plain' | 'chapter' | 'named-framework'
  | 'limits' | 'classics' | 'chapter-topic-evidence' | 'romance-evidence' | 'qizheng-range-branch' | `legacy:${string}` | `minglu-chapter:${string}`;

export function promptSectionHeader(id: KnownSectionId): string {
  return `【${titles[id]}】`;
}

const idsByHeader = new Map(Object.keys(titles).map((id) => [
  promptSectionHeader(id as KnownSectionId), id as KnownSectionId,
]));

const classicsHeaders = new Set(bodyNoise.classicsHeaders);
const limitHeaders = new Set([
  '【限制与任务】', '【限制】', '【问事范围】', '【计算口径】', '【计算限制】', '【适用边界】',
  '【资料边界】', '【传统依据】', '【传统语境】', '【模型口径】', '【资料口径】', '【口径】',
  '【推运限制】', '【出生时天文背景】',
]);

/** Compatibility for engine output and saved text created before section IDs. */
export function promptSectionId(header: string): PromptSectionId {
  if (!header) return 'plain';
  const exact = idsByHeader.get(header);
  if (exact) return exact;
  if (/^【(?:指定|推荐)解读框架：/.test(header)) return 'named-framework';
  if (/^【[一二三四五六七八九十]+、/.test(header)) return 'chapter';
  if (/^【(?:区间|本页)分支 \d+】$/.test(header)) return 'qizheng-range-branch';
  if (/^【(?:分支 \d+ · )?七政四余本命/.test(header)) return 'qizheng-natal';
  if (/^【(?:分支 \d+ · )?十一星/.test(header)) return 'qizheng-stars';
  if (/^【(?:分支 \d+ · )?十干化曜】$/.test(header)) return 'qizheng-stem-transforms';
  if (header === '【命录综合资料】') return 'minglu-overview';
  if (/^【当前(?:大|运)限参考/.test(header)) return 'ziwei-current-limit';
  if (classicsHeaders.has(header)) return 'classics';
  if (limitHeaders.has(header)) return 'limits';
  if (/^【(?:星盘|印占|七政|宿曜|人类图|玛雅|八宅)占事专轴/u.test(header)) return 'chapter-topic-evidence';
  if (/^【(?:感情|桃花|婚恋|姻缘)/u.test(header)) return 'romance-evidence';
  return `legacy:${header}`;
}
