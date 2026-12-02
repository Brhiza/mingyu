// Keep this UI metadata in sync with lenormand-data.json.
export const LENORMAND_SPREAD_LIST: ReadonlyArray<{
  id: string;
  name: string;
  cardCount: number;
  positions: readonly string[];
}> = [
  {
    id: 'single',
    name: '单牌线索',
    cardCount: 1,
    positions: ['核心线索'],
  },
  {
    id: 'three',
    name: '三牌事件线',
    cardCount: 3,
    positions: ['起因', '现状', '走向'],
  },
  {
    id: 'five',
    name: '五牌十字阵',
    cardCount: 5,
    positions: ['过去背景', '当前处境', '隐藏因素', '外在助力', '最终走向'],
  },
  {
    id: 'relationship',
    name: '关系牌阵',
    cardCount: 5,
    positions: ['你的状态', '对方状态', '关系纽带', '隐藏因素', '后续走向'],
  },
  {
    id: 'decision',
    name: '选择牌阵',
    cardCount: 6,
    positions: ['当前处境', '选择A', '选择A走向', '选择B', '选择B走向', '关键建议'],
  },
  {
    id: 'nine',
    name: '九宫牌阵',
    cardCount: 9,
    positions: ['左上', '上方', '右上', '左侧', '核心', '右侧', '左下', '下方', '右下'],
  },
  {
    id: 'element',
    name: '元素牌阵',
    cardCount: 4,
    positions: ['火（行动/能量）', '水（情感/直觉）', '风（思维/沟通）', '土（物质/根基）'],
  },
  {
    id: 'grandTableau',
    name: '大桌牌阵',
    cardCount: 36,
    positions: [
      '第1宫（骑士宫）', '第2宫（三叶草宫）', '第3宫（船宫）', '第4宫（房子宫）',
      '第5宫（树宫）', '第6宫（云宫）', '第7宫（蛇宫）', '第8宫（棺材宫）',
      '第9宫（花束宫）', '第10宫（镰刀宫）', '第11宫（鞭子宫）', '第12宫（鸟宫）',
      '第13宫（孩子宫）', '第14宫（狐狸宫）', '第15宫（熊宫）', '第16宫（星星宫）',
      '第17宫（鹳宫）', '第18宫（狗宫）', '第19宫（塔宫）', '第20宫（花园宫）',
      '第21宫（山宫）', '第22宫（路宫）', '第23宫（老鼠宫）', '第24宫（心宫）',
      '第25宫（戒指宫）', '第26宫（书宫）', '第27宫（信宫）', '第28宫（男士宫）',
      '第29宫（女士宫）', '第30宫（百合宫）', '第31宫（太阳宫）', '第32宫（月亮宫）',
      '第33宫（钥匙宫）', '第34宫（鱼宫）', '第35宫（锚宫）', '第36宫（十字架宫）',
    ],
  },
];
