// Keep this UI metadata in sync with tarot-data.json.
export const TAROT_SPREAD_LIST: ReadonlyArray<{
  id: string;
  name: string;
  cardCount: number;
  positions: readonly string[];
  description: string;
}> = [
  {
    id: 'single',
    name: '单牌指引',
    cardCount: 1,
    description: '以一张牌给出当前问题的核心线索，适合快速聚焦当下状态。',
    positions: ['当前指引'],
  },
  {
    id: 'three',
    name: '时间流牌阵',
    cardCount: 3,
    description: '按过去、现在、未来梳理事件脉络，适合观察趋势推进。',
    positions: ['过去', '现在', '未来'],
  },
  {
    id: 'love',
    name: '爱情牌阵',
    cardCount: 5,
    description: '从双方状态、关系现状、建议与走向观察亲密关系。',
    positions: ['你的内心', '对方的内心', '关系现状', '发展建议', '未来走向'],
  },
  {
    id: 'career',
    name: '事业牌阵',
    cardCount: 6,
    description: '从现状、优势、挑战、机会、行动与结果观察事业议题。',
    positions: ['当前状况', '优势', '挑战', '机会', '行动建议', '结果'],
  },
  {
    id: 'decision',
    name: '选择牌阵',
    cardCount: 6,
    description: '比较两个选择的条件与走向，适合需要权衡取舍的问题。',
    positions: ['现状', '选择A', '选择A结果', '选择B', '选择B结果', '最佳建议'],
  },
  {
    id: 'celtic',
    name: '凯尔特十字',
    cardCount: 10,
    description: '从背景、阻碍、环境、态度与结果多层观察复杂问题。',
    positions: ['当前状况', '挑战/阻碍', '目标与潜能', '现实基础', '过去影响', '近期未来', '你的态度', '外界影响', '希望与恐惧', '最终结果'],
  },
  {
    id: 'chakra',
    name: '七脉轮牌阵',
    cardCount: 7,
    description: '按七个脉轮位置观察身心状态与能量侧重。',
    positions: ['海底轮(生存)', '脐轮(情感)', '太阳轮(意志)', '心轮(爱)', '喉轮(表达)', '眉心轮(直觉)', '顶轮(灵性)'],
  },
  {
    id: 'year',
    name: '年运牌阵',
    cardCount: 12,
    description: '按年度阶段与主题位置观察一整年的重点变化。',
    positions: ['整体运势', '1-3月', '4-6月', '7-9月', '10-12月', '爱情', '事业', '财运', '健康', '建议', '挑战', '机遇'],
  },
  {
    id: 'mindBodySpirit',
    name: '身心灵牌阵',
    cardCount: 3,
    description: '检视个人在思想、情感和精神层面的状态，找到内在平衡与和谐。',
    positions: ['心灵/思想', '身体/行动', '精神/灵性'],
  },
  {
    id: 'horseshoe',
    name: '马蹄铁牌阵',
    cardCount: 7,
    description: '对特定问题提供一个全面的概述，涵盖过去、现在、未来、建议和最终结果等七个方面。',
    positions: ['过去的影响', '现在的状况', '未来的发展', '给你的建议', '环境的影响', '你的希望与恐惧', '最终的结果'],
  },
  {
    id: 'holyTriangle',
    name: '圣三角牌阵',
    cardCount: 3,
    description: '从问题根源、当前状况与发展结果快速把握一件事的主线。',
    positions: ['问题根源', '当前状况', '发展结果'],
  },
  {
    id: 'universal',
    name: '万能牌阵',
    cardCount: 5,
    description: '从现状、阻力、可用资源、行动与趋势观察通用问题。',
    positions: ['当前状况', '主要阻力', '可用资源', '建议行动', '发展趋势'],
  },
  {
    id: 'fourElements',
    name: '四元素牌阵',
    cardCount: 5,
    description: '从行动、情感、思考和现实基础四个层面检视问题。',
    positions: ['核心主题', '火元素·行动', '水元素·情感', '风元素·思考', '土元素·现实'],
  },
  {
    id: 'hexagram',
    name: '六芒星牌阵',
    cardCount: 7,
    description: '以内外因素与显隐力量交叉观察复杂问题。',
    positions: ['过去的影响', '当前的状况', '未来的趋势', '可采取的方法', '外在环境', '隐藏因素', '核心结论'],
  },
  {
    id: 'relationship',
    name: '关系牌阵',
    cardCount: 6,
    description: '对照双方的状态、需求与互动模式，观察关系走向。',
    positions: ['你的状态', '对方的状态', '你的需求', '对方的需求', '关系核心', '关系走向'],
  },
  {
    id: 'wealth',
    name: '财富牌阵',
    cardCount: 5,
    description: '检视当前财务状态、收入机会、潜在风险与改善路径。',
    positions: ['当前财务状态', '收入机会', '支出与风险', '可用资源', '改善建议'],
  },
  {
    id: 'problemSolving',
    name: '问题解决牌阵',
    cardCount: 5,
    description: '拆解问题的表象、根源、阻力、突破口与行动结果。',
    positions: ['问题表象', '根本原因', '主要阻力', '突破方向', '行动结果'],
  },
  {
    id: 'twelveHouses',
    name: '十二宫牌阵',
    cardCount: 12,
    description: '按十二个生活领域展开全景观察，适合周期性综合复盘。',
    positions: [
      '自我与外在', '金钱与价值', '学习与沟通', '家庭与根基',
      '创造与恋爱', '工作与日常', '伴侣与合作', '共享资源与转变',
      '远行与信念', '事业与名望', '社群与愿景', '潜意识与休整',
    ],
  },
];

export const TAROT_SPREAD_CATEGORIES: ReadonlyArray<{
  id: 'common' | 'love' | 'career' | 'deep';
  label: string;
  spreadIds: readonly string[];
}> = [
  {
    id: 'common',
    label: '常用通用',
    spreadIds: ['single', 'three', 'holyTriangle', 'fourElements'],
  },
  {
    id: 'love',
    label: '感情人际',
    spreadIds: ['love', 'relationship', 'decision'],
  },
  {
    id: 'career',
    label: '事业财富',
    spreadIds: ['career', 'wealth', 'problemSolving', 'horseshoe'],
  },
  {
    id: 'deep',
    label: '深度全息',
    spreadIds: ['celtic', 'year', 'twelveHouses', 'chakra', 'mindBodySpirit', 'hexagram', 'universal'],
  },
];
