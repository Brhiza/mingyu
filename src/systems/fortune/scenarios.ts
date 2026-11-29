import { pickSeeded } from './seed';
import { scoreSingleCalendarDay, type MinimalBaziDayContext } from './timeline';
import type { FortuneQimenSummary, FortuneScope } from './types';

export type ScenarioKey = 'career' | 'wealth' | 'relationship' | 'decision' | 'health';

export interface ScenarioBestTiming {
  label: string;
  subLabel: string;
  jumpDate?: { scope: 'daily' | 'monthly'; year: number; month: number; day?: number };
}

export interface ScenarioRescheduleTip {
  year: number;
  month: number;
  day: number;
  dateKey: string;
  label: string;
  score: number;
  reason: string;
}

export interface FortuneScenarioVerdict {
  key: ScenarioKey;
  label: string;
  score: number;
  verdict: '推荐推进' | '稳妥可行' | '建议缓行';
  tone: 'good' | 'neutral' | 'caution';
  isPrimary: boolean;
  reason: string;
  doTip: string;
  avoidTip: string;
  checkTip: string;
  bestTiming?: ScenarioBestTiming;
  rescheduleTip?: ScenarioRescheduleTip;
}

export interface ScenarioDayPick {
  year: number;
  month: number;
  day: number;
  dateKey: string;
  label: string;
  score: number;
  tag: string;
}

export interface ScenarioDayFinderResult {
  bestDays: ScenarioDayPick[];
  avoidDay?: ScenarioDayPick;
}

export interface DayPeriodSlice {
  key: 'morning' | 'afternoon' | 'evening';
  label: string;
  range: string;
  score: number;
  status: '旺' | '平' | '谨';
  tone: 'good' | 'neutral' | 'caution';
  highlightHour: string;
  summary: string;
}

export interface SevenDayBarPoint {
  dateKey: string;
  year: number;
  month: number;
  day: number;
  title: string;
  dateLabel: string;
  dayGanZhi: string;
  score: number;
  status: '偏顺' | '平稳' | '宜稳';
  tone: 'good' | 'neutral' | 'caution';
  tag: string;
}

export interface ScenarioInputData {
  scope: FortuneScope;
  calendar: {
    year: number;
    month: number;
    day: number;
    dayOfficer: string;
    ganzhi: { year: string; month: string; day: string };
  };
  qimenSummary?: FortuneQimenSummary | null;
  baziSummary?: MinimalBaziDayContext | null;
  overview: {
    overallScore: number;
    dimensions: ReadonlyArray<{
      id: string;
      label: string;
      score: number;
      trend: '旺' | '平' | '谨';
      highlight?: 'best' | 'watch';
      actionTip?: string;
      summary: string;
    }>;
    actionGuide: {
      suitable: readonly string[];
      caution: readonly string[];
    };
  };
  timeline: {
    hours?: ReadonlyArray<{
      name: string;
      range: string;
      ganzhi: string;
      twelveStar: string;
      tenGod?: string;
      score?: number;
      rating: '吉' | '平' | '慎';
      note: string;
    }>;
    days?: ReadonlyArray<{
      date: string;
      day: number;
      weekday: string;
      lunarDate: string;
      dayGanZhi: string;
      dayOfficer: string;
      twelveStar: string;
      tenGod?: string;
      score: number;
      rating: '优选' | '平稳' | '慎用';
      tag: string;
    }>;
    months?: ReadonlyArray<{
      monthIndex: number;
      jieName: string;
      startDate: string;
      endDate: string;
      monthGanZhi: string;
      tenGod?: string;
      ziweiPalace?: string;
      score: number;
      trend: '旺' | '平' | '谨';
      note: string;
    }>;
  };
}

interface VariantPool {
  dos: readonly string[];
  avoids: readonly string[];
  checks: readonly string[];
}

const SCENARIO_META: Record<
  ScenarioKey,
  {
    label: string;
    variants: Record<'good' | 'neutral' | 'caution', VariantPool>;
    preferredOfficers: Set<string>;
    preferredTenGods: Set<string>;
    preferredPalaces: Set<string>;
  }
> = {
  career: {
    label: '工作推进',
    variants: {
      good: {
        dos: [
          '优先推进卡住的关键项目，主动找拍板人汇报拿资源',
          '把最难或最需要跨团队协同的一件事放在上午先拿结果',
          '顺手把阶段成果公开同步给相关方，更容易拿到正面回应',
          '主动认领关键节点职责，趁气场顺时把交付推进一截',
        ],
        avoids: [
          '同时铺开太多支线，把主线精力拆散',
          '明明能当面一句话对齐，却在群里来回拉扯半天',
          '因推进顺遂而口头揽下超出工时的额外承诺',
          '只顾着做不留书面同步，功劳或进度被忽略',
        ],
        checks: [
          '关键交付标准、截止时间和最终拍板人是否已当面对齐',
          '上下游依赖的人和物料是否都已经确认到位',
          '汇报前是否准备了可直接拍板的一页核心结论',
        ],
      },
      neutral: {
        dos: [
          '按既定清单稳步完成手头交付与流程审批',
          '集中清理积压待办，先把确定能闭环的事收口',
          '做好文档沉淀、版本整理与次日工作排期',
          '按规则把手头分工交代清楚，稳妥推进常规任务',
        ],
        avoids: [
          '临近交付节点再临时推翻原有方案结构',
          '在证据和材料没备齐前提前去催最后结论',
          '同时插进太多临时杂事打乱既定节奏',
          '靠猜测别人的想法来推进跨组协作',
        ],
        checks: [
          '今日要交的东西是否留出了至少半小时自查缓冲',
          '口头沟通完的事项是否发了一段简短文字确认',
          '今天的工作量与精力是否匹配，有无必须延后的低优项',
        ],
      },
      caution: {
        dos: [
          '先完成无需多方扯皮的独立基础活，把风险控制在内部',
          '把大任务拆成最小一步先落地，其余重要推进往后挪',
          '专注修补旧方案漏洞、备份资料与内部对账',
          '遇临时变动先保留书面记录，稳住自己节奏不慌乱',
        ],
        avoids: [
          '在人多嘴杂或情绪偏冲时当场拍板揽硬担',
          '硬碰硬顶撞关键合作方或急着要对方当场表态',
          '盲目启动全新高难度支线任务',
          '忽视流程细节而急于求成，留下返工隐患',
        ],
        checks: [
          '如果今天出了临时状况，手头有没有可立即切换的 B 方案',
          '涉及责任归属的边界是否已用文字写清留痕',
          '是否已把非紧急的公开汇报顺延到更顺的一天',
        ],
      },
    },
    preferredOfficers: new Set(['成', '开', '定', '建', '执']),
    preferredTenGods: new Set(['正官', '七杀', '正印', '食神']),
    preferredPalaces: new Set(['官禄', '父母']),
  },
  wealth: {
    label: '钱财消费',
    variants: {
      good: {
        dos: [
          '适合催收尾款、对账核单、谈合作报价或落实正财收入',
          '盘点闲置资产与订阅开支，趁势谈拢实在的利益条件',
          '把能直接换回确定回报的商务跟进放在最前面',
          '适合理清家庭或团队预算配比，做稳健的中长线规划',
        ],
        avoids: [
          '因为手头宽裕或心情好就冲动升级消费',
          '看到别人晒收益就临时跟风追高加杠杆',
          '谈钱只谈大致比例不落具体结算节点',
          '因面子不好意思提回款或确认违约条件',
        ],
        checks: [
          '这笔进账或合作的结算周期、税费与发票是否已写清楚',
          '追加投入的上限和最坏回撤是否在承受范围内',
          '折扣或优惠背后有没有隐形长期捆绑条款',
        ],
      },
      neutral: {
        dos: [
          '按日常预算稳妥花销，花半小时核对近期流水与账单',
          '处理水电房租、报销对账和常规采购即可',
          '对比至少两家报价再买大件，守住稳健性价比',
          '保持常规储蓄与现金流留存，小步推进正财事项',
        ],
        avoids: [
          '刷短视频或直播间时情绪化凑单囤货',
          '替他人做借贷担保或垫付大额不明款项',
          '只听口头画饼就急着预付定金或年费',
          '为了凑满减而买原本不需要的东西',
        ],
        checks: [
          '下单前问自己一句：三天后还会同样需要它吗',
          '账户流动性是否足够覆盖未来三个月的固定开销',
          '每一笔对外付款是否保留了完整凭证与收据',
        ],
      },
      caution: {
        dos: [
          '今日严格守住现金流，只付必要生活开支、其余暂缓',
          '把钱花在止损、退订无效服务或核查潜在漏财项上',
          '涉及投资理财一律只看不动，等信号转稳再出手',
          '对任何“限时高回报/熟人内部价”先搁置一天再说',
        ],
        avoids: [
          '大额消费、冲动转款、借钱给他人或追涨买仓',
          '在疲惫、焦虑或酒局应酬氛围里拍板出钱',
          '签署信息不透明、退出机制模糊的资金协议',
          '为了人情面子硬撑着买单请客',
        ],
        checks: [
          '如果这笔钱拿不回来或延迟半年回款，会影响生活吗',
          '对方催着今天必须打款的理由是否真的经得起推敲',
          '卡包和自动扣费列表里有没有长期没用却还在扣钱的项目',
        ],
      },
    },
    preferredOfficers: new Set(['满', '收', '成', '开']),
    preferredTenGods: new Set(['正财', '偏财', '食神']),
    preferredPalaces: new Set(['财帛', '田宅', '兄弟']),
  },
  relationship: {
    label: '感情社交',
    variants: {
      good: {
        dos: [
          '非常适合约见重要的人吃饭聊心、拉近默契或破冰认识新朋友',
          '把心里感谢或欣赏直接说出来，容易换来加倍温暖回应',
          '适合组织一场轻松小聚，或主动修复之前有点僵的关系',
          '陪家人伴侣散步聊聊天，日常小细节最能攒下好感',
        ],
        avoids: [
          '只顾着自己倾诉输出，忘了给对方留表达空间',
          '在轻松聚会里硬拉着别人谈沉重的利益说教',
          '答应了邀约却临时放鸽子或一直低头刷手机',
          '把对方的好意当成理所当然、忘了及时回应',
        ],
        checks: [
          '见面或通话前有没有先确认好双方都舒服的时间与地点',
          '今天表达的重点是“想解决什么”，还是只是一时情绪宣泄',
          '对方真正看重的点，自己是否真正听进去了',
        ],
      },
      neutral: {
        dos: [
          '保持真诚礼貌与轻松倾听，日常问候点到为止最舒服',
          '用具体行动代替空话，比如顺手带杯饮品或及时回复消息',
          '处理日常人情往来与温和叙旧，留一点独处呼吸空间',
          '先理清自己真实感受，再用平和语气和伴侣商量家务分工',
        ],
        avoids: [
          '在琐碎家常或用词细节上反复追问较真',
          '把工作上的压力和坏心情直接带回家里',
          '过度揣测对方没说出口的话而自己生闷气',
          '勉强自己参加明显消耗精力的无效应酬',
        ],
        checks: [
          '自己此刻是真的想沟通，还是只是需要半小时独处充电',
          '如果觉得对方语气冲，是否先核实过对方是不是刚忙完太累',
          '社交结束时间是否留出余量，不影响今晚正常休息',
        ],
      },
      caution: {
        dos: [
          '今日宜静少争，给彼此留出独处缓冲时间比硬聊更有效',
          '有事用简短客观的句子沟通事实，不谈情绪对错',
          '遇到容易起摩擦的话题先挂起，约定改天精力好时再谈',
          '把注意力收回到照顾好自己，减少不必要的群聊辩论',
        ],
        avoids: [
          '在情绪上头或睡前疲惫时翻旧账、发长段落指责',
          '用冷暴力、阴阳怪气或试探性反话刺激对方',
          '轻信第三方传话，没有当面核实就先入为主下结论',
          '带着火气去见关键客户或长辈亲友',
        ],
        checks: [
          '这条让人不舒服的消息，能不能先放 15 分钟冷静后再回',
          '争执到底是为了赢这一句，还是为了这段关系长久舒服',
          '重要约会或敏感谈话是否可以顺延到情绪更稳的一天',
        ],
      },
    },
    preferredOfficers: new Set(['满', '定', '开', '成']),
    preferredTenGods: new Set(['正印', '食神', '正财', '偏财']),
    preferredPalaces: new Set(['夫妻', '交友', '子女']),
  },
  decision: {
    label: '签约决策',
    variants: {
      good: {
        dos: [
          '适合落锤敲定悬而未决的大方案、签合同或明确长期分工',
          '趁判断清晰时做取舍减法，把拖延已久的选择正式定下来',
          '主动发出正式邀约、提交申请或确立新的合作规则',
          '重要谈判可直奔核心条件，今天更容易一次谈出明确结果',
        ],
        avoids: [
          '大方向对了就忽略附件里的违约责任与退出条款',
          '只顾着当下爽快成交，没留半年后的复盘修改口子',
          '临门一脚因过度追求十全十美而反复拖延错失窗口',
          '依赖口头默认而不做最终书面确认',
        ],
        checks: [
          '最坏情况的止损底线和退出机制是否已写进协议里',
          '决定背后有没有核心证据支撑，还是只凭一时直觉乐观',
          '关键条款的日期、金额、验收标准是否无歧义',
        ],
      },
      neutral: {
        dos: [
          '先把利弊清单和备选方案列在纸上，二次复核后再签字',
          '适合推进中等颗粒度的日常决定，重大长约多比对一家',
          '先做小成本试水验证反馈，再决定要不要全面铺开',
          '把需要第三方审批或法务过目的材料今天先递出去',
        ],
        avoids: [
          '仅凭对方画的口头大饼就立刻放弃现有稳妥退路',
          '被“今天不签明天涨价”的催促话术带着仓促下单',
          '一次同时做三个以上互相关联的重大变动',
          '在关键信息还缺一块的情况下直接做不可逆决定',
        ],
        checks: [
          '这项决定如果不急着今天拍板，再等两天会损失什么吗',
          '核心假设如果有一条不成立，自己能否承担对应代价',
          '是否已找一个立场客观的局外人帮忙挑过一次毛病',
        ],
      },
      caution: {
        dos: [
          '今日宜收集情报、核查底细与拆解风险，关键拍板一律延后',
          '把精力用在叫停明显不划算的旧安排、及时修正路线',
          '如果非签不可，务必加上可缓冲、可退出的试行期条款',
          '先确认所有口头承诺的真实兑现能力，见实锤再动',
        ],
        avoids: [
          '在信息不明、心情急躁或时间逼迫下签不可逆长约',
          '赌运气式地孤注一掷或一次性切换全新赛道',
          '没看清附件和违约赔付比例就草率按下确认键',
          '听信小道消息就推翻原有稳健计划',
        ],
        checks: [
          '如果把这项重大决策推迟到下个优选日，结果会不会稳得多',
          '对方隐瞒或含糊其辞的那部分信息，今天查清楚了吗',
          '一旦出现突发变数，自己的退路和时间缓冲够不够',
        ],
      },
    },
    preferredOfficers: new Set(['定', '成', '开']),
    preferredTenGods: new Set(['正官', '正印', '偏印', '正财']),
    preferredPalaces: new Set(['命宫', '迁移', '官禄']),
  },
  health: {
    label: '身心出行',
    variants: {
      good: {
        dos: [
          '精力与恢复力在线，适合适度运动、换环境走动或外出办事',
          '顺着好状态把作息校准，下午晒晒太阳或散步半小时很解乏',
          '短途出差、拜访客户或户外活动相对顺畅，轻装出发即可',
          '适合做一次身体检查、按摩理疗或整理居家睡眠环境',
        ],
        avoids: [
          '仗着今天精力足就透支熬夜、连续高强度连轴转',
          '运动前不热身直接上大重量或突然猛冲',
          '外出行程排得太满，没留路上塞车与吃饭时间',
          '白天猛喝冰饮浓茶代替正常补水与休息',
        ],
        checks: [
          '出门前随身证件、充电宝和天气变化都核对过了吗',
          '今晚准备几点放下手机、给身体留足七小时以上睡眠',
          '工作间隙有没有设置站起来伸展喝水的提醒',
        ],
      },
      neutral: {
        dos: [
          '保持三餐温热规律与工间起身活动，晚上提前半小时洗漱',
          '按常规节奏出门通勤或短途办事，留出十分钟路上余量',
          '感到犯困或烦躁时站起来喝杯温水、眺望远方五分钟',
          '晚上适合泡脚、听轻音乐或散步，帮大脑平稳降速',
        ],
        avoids: [
          '连续久坐不动超过两小时，或低头刷屏到深夜',
          '用重油辛辣、冰冷外卖或宵夜来补偿一天的疲惫',
          '赶时间踩点出门而一路急躁赶车',
          '忽略肩颈酸痛、胃部不适或眼干等身体小信号',
        ],
        checks: [
          '今天喝够温水了吗？午饭后有没有眯眼休息十分钟',
          '出行路线是不是避开了易堵或施工路段',
          '睡前一小时能否关掉让人焦虑的信息流',
        ],
      },
      caution: {
        dos: [
          '今日优先保睡眠与省精力，把非必要聚会和长途奔波往后挪',
          '出行提前二十分钟出发，开车步行都放慢半拍保平安',
          '饮食清淡温润、注意保暖护腰颈，有不舒服及时去医院看看',
          '把工作强度调到温和档，只做必须做完的事就早点休息',
        ],
        avoids: [
          '开快车赶夜路、疲劳驾驶或进行高对抗剧烈运动',
          '带病硬撑熬夜、大量饮酒或情绪激动时做高空/机械操作',
          '临时增加长途转乘、复杂登山涉水等高耗能行程',
          '在身体已经发出倦怠警报时还强迫自己高效输出',
        ],
        checks: [
          '今天这场非出门不可的行程，能不能改成线上沟通或改天',
          '交通延误备选方案、雨具保暖衣物和应急药品带齐了吗',
          '此刻是不是把手机静音、好好睡一觉比什么都管用',
        ],
      },
    },
    preferredOfficers: new Set(['除', '平', '成', '定']),
    preferredTenGods: new Set(['食神', '正印', '比肩']),
    preferredPalaces: new Set(['疾厄', '福德']),
  },
};

const SCENARIO_ORDER: ScenarioKey[] = ['career', 'wealth', 'relationship', 'decision', 'health'];
const WEEKDAY_NAMES = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

function isAwakeHour(range: string): boolean {
  return (
    !range.startsWith('00:') &&
    !range.startsWith('01:') &&
    !range.startsWith('03:') &&
    !range.startsWith('05:') &&
    !range.startsWith('23:')
  );
}

function toVerdictTone(score: number): { verdict: FortuneScenarioVerdict['verdict']; tone: FortuneScenarioVerdict['tone'] } {
  if (score >= 78) return { verdict: '推荐推进', tone: 'good' };
  if (score >= 62) return { verdict: '稳妥可行', tone: 'neutral' };
  return { verdict: '建议缓行', tone: 'caution' };
}

function toPlainDayTag(rating: '优选' | '平稳' | '慎用'): string {
  if (rating === '优选') return '优选窗口';
  if (rating === '慎用') return '宜缓少动';
  return '节奏平稳';
}

function toPlainDayReason(rating: '优选' | '平稳' | '慎用', key?: ScenarioKey): string {
  if (rating === '优选') {
    switch (key) {
      case 'career':
        return '推进与沟通顺手度高，适合安排汇报、面试或关键推进';
      case 'wealth':
        return '洽谈条件与资金流转更顺，适合谈报价、对账或签约';
      case 'relationship':
        return '气氛温和融洽，适合约见重要的人、表态或缓和关系';
      case 'decision':
        return '思路清晰、外部阻力偏小，适合落锤敲定重要事项';
      case 'health':
        return '精力与外出节奏较顺，适合出行办事或调整状态';
      default:
        return '整体顺手度较高，适合安排重点事项';
    }
  }
  if (rating === '慎用') {
    return '这天临时变数和消耗偏多，重要约定或大额决定尽量避开';
  }
  return '整体节奏较稳，按既定计划推进不易出错';
}

function pickScenarioBestHour(
  key: ScenarioKey,
  hours: NonNullable<ScenarioInputData['timeline']['hours']>,
): ScenarioBestTiming | undefined {
  const meta = SCENARIO_META[key];
  const awake = hours.filter((h) => isAwakeHour(h.range));
  const pool = awake.length > 0 ? awake : hours;
  if (!pool.length) return undefined;

  const ranked = [...pool].sort((a, b) => {
    const aTenBonus = a.tenGod && meta.preferredTenGods.has(a.tenGod) ? 5 : 0;
    const bTenBonus = b.tenGod && meta.preferredTenGods.has(b.tenGod) ? 5 : 0;
    const aScore = (a.score ?? (a.rating === '吉' ? 76 : a.rating === '平' ? 66 : 54)) + aTenBonus;
    const bScore = (b.score ?? (b.rating === '吉' ? 76 : b.rating === '平' ? 66 : 54)) + bTenBonus;
    return bScore - aScore;
  });
  const best = ranked[0]!;
  const cleanRange = best.range.replace('-', '–');
  return {
    label: `最佳时段：${cleanRange}`,
    subLabel:
      best.rating === '吉'
        ? '全天这段状态最顺，重点沟通或推进优先排这里'
        : best.rating === '慎'
          ? '全天整体偏紧，这段更适合先做准备、暂缓重决策'
          : '这段节奏较稳，按正常计划推进即可',
  };
}

function scoreScenarioForDay(
  key: ScenarioKey,
  year: number,
  month: number,
  day: number,
  bazi?: MinimalBaziDayContext | null,
): { day: ReturnType<typeof scoreSingleCalendarDay>; weighted: number } | null {
  try {
    const meta = SCENARIO_META[key];
    const scored = scoreSingleCalendarDay(year, month, day, bazi);
    const officerClean = scored.dayOfficer.replace(/[日值神]/g, '').slice(0, 1);
    const officerBonus = meta.preferredOfficers.has(officerClean) ? 5 : 0;
    const tenGodBonus = scored.tenGod && meta.preferredTenGods.has(scored.tenGod) ? 4 : 0;
    return { day: scored, weighted: scored.score + officerBonus + tenGodBonus };
  } catch {
    return null;
  }
}

/** 扫描未来 N 天，为特定生活场景选出最值得安排的 3 天和最应避开的 1 天 */
export function findBestDaysForScenario(
  key: ScenarioKey,
  year: number,
  month: number,
  day: number,
  bazi?: MinimalBaziDayContext | null,
  days = 14,
): ScenarioDayFinderResult {
  const candidates: Array<{ pick: ScenarioDayPick; weighted: number }> = [];

  for (let offset = 1; offset <= days; offset += 1) {
    const dt = new Date(Date.UTC(year, month - 1, day + offset));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    if (y < 1900 || y > 2100) continue;

    const evaluated = scoreScenarioForDay(key, y, m, d, bazi);
    if (!evaluated) continue;
    const weekday = WEEKDAY_NAMES[dt.getUTCDay()] ?? '';
    const label =
      offset === 1
        ? `明天 ${m}/${d} ${weekday}`
        : offset === 2
          ? `后天 ${m}/${d} ${weekday}`
          : `${m}月${d}日 ${weekday}`;
    candidates.push({
      weighted: evaluated.weighted,
      pick: {
        year: y,
        month: m,
        day: d,
        dateKey: evaluated.day.date,
        label,
        score: evaluated.day.score,
        tag: `${toPlainDayTag(evaluated.day.rating)} · ${toPlainDayReason(evaluated.day.rating, key)}`,
      },
    });
  }

  const byBest = [...candidates].sort((a, b) => b.weighted - a.weighted);
  const byWorst = [...candidates].sort((a, b) => a.weighted - b.weighted);
  const avoidCandidate = byWorst[0];

  return {
    bestDays: byBest.slice(0, 3).map((x) => x.pick),
    ...(avoidCandidate && avoidCandidate.pick.score < 63 ? { avoidDay: avoidCandidate.pick } : {}),
  };
}

function findRescheduleDay(
  key: ScenarioKey,
  year: number,
  month: number,
  day: number,
  currentScore: number,
  bazi?: MinimalBaziDayContext | null,
): ScenarioRescheduleTip | undefined {
  const found = findBestDaysForScenario(key, year, month, day, bazi, 7);
  const top = found.bestDays[0];
  if (!top) return undefined;
  if (top.score >= Math.max(74, currentScore + 5)) {
    const rating: '优选' | '平稳' | '慎用' =
      top.score >= 76 ? '优选' : top.score <= 56 ? '慎用' : '平稳';
    return {
      year: top.year,
      month: top.month,
      day: top.day,
      dateKey: top.dateKey,
      label: top.label,
      score: top.score,
      reason: toPlainDayReason(rating, key),
    };
  }
  return undefined;
}

function adaptCopyForScope(text: string, scope: FortuneScope): string {
  if (scope === 'daily' || !text) return text;
  const scopeLabel = scope === 'monthly' ? '本月' : '今年';
  return text
    .replace('今天喝够温水了吗？午饭后有没有眯眼休息十分钟', '作息和饮水节奏是否规律，有没有留出恢复精力的小憩')
    .replace('如果今天出了临时状况', '如果本阶段出现临时变动')
    .replace('今天的工作量与精力是否匹配', '近期工作量与精力是否匹配')
    .replace('今天这场非出门不可的行程', '近期非必要的外出奔波')
    .replace('被“今天不签明天涨价”的催促话术带着仓促下单', '被“限时涨价”类催促话术带着仓促下单')
    .replace(/今日|今天/g, scopeLabel);
}

export function buildScenarioVerdicts(input: ScenarioInputData): FortuneScenarioVerdict[] {
  const { scope, calendar, qimenSummary, baziSummary, overview, timeline } = input;
  const dimMap = new Map(overview.dimensions.map((d) => [d.id, d]));

  const primaryKey: ScenarioKey =
    (overview.dimensions.find((d) => d.highlight === 'best')?.id as ScenarioKey | undefined) ??
    ([...overview.dimensions].sort((a, b) => b.score - a.score)[0]?.id as ScenarioKey | undefined) ??
    'career';

  const dateSeed = `${scope}:${calendar.year}-${calendar.month}-${calendar.day}:${calendar.ganzhi.day}:${qimenSummary?.zhiShi ?? ''}:${baziSummary?.dayMaster ?? ''}`;

  return SCENARIO_ORDER.map((key, idx) => {
    const meta = SCENARIO_META[key];
    const dim = dimMap.get(key);
    const score = dim?.score ?? overview.overallScore;
    const { verdict, tone } = toVerdictTone(score);
    const seed = `${dateSeed}:${key}`;

    const rawSummary = (dim?.summary ?? '').replace(/；建议[^。]*。?$/u, '').replace(/。+$/u, '');
    const dirHint =
      tone === 'caution' && qimenSummary?.avoidDirection && (key === 'health' || key === 'decision')
        ? `（尽量少往${qimenSummary.avoidDirection}方远行或折腾）`
        : '';
    const reason = adaptCopyForScope(
      `${rawSummary || `${meta.label}${scope === 'daily' ? '今日' : scope === 'monthly' ? '本月' : '今年'}处于${verdict}区间`}${dirHint}`,
      scope,
    );

    const pool = meta.variants[tone];
    const pickedDo = pickSeeded(pool.dos, seed, idx);
    const pickedAvoid = pickSeeded(pool.avoids, seed, idx + 3);
    const pickedCheck = pickSeeded(pool.checks, seed, idx + 7);

    // 若算法本身给出强特化提示（非兜底句），在 tone === 'good' 或 'caution' 时优先采用
    const algoTip = dim?.actionTip?.trim() ?? '';
    const useAlgoDo = Boolean(
      algoTip &&
      tone === 'good' &&
      !['先完成最核心的一件交付', '控制冲动开支，重要账目留凭据', '先听清对方诉求再表达态度', '大事多核对一遍条件再落锤'].includes(algoTip),
    );
    const doTip = adaptCopyForScope(useAlgoDo ? algoTip : pickedDo, scope);
    const avoidTip = adaptCopyForScope(pickedAvoid, scope);
    const checkTip = adaptCopyForScope(pickedCheck, scope);

    let bestTiming: ScenarioBestTiming | undefined;
    let rescheduleTip: ScenarioRescheduleTip | undefined;

    if (scope === 'daily') {
      if (timeline.hours) {
        bestTiming = pickScenarioBestHour(key, timeline.hours);
      }
      if (score < 70) {
        rescheduleTip = findRescheduleDay(key, calendar.year, calendar.month, calendar.day, score, baziSummary);
      }
    } else if (scope === 'monthly' && timeline.days?.length) {
      const rankedDays = [...timeline.days].sort((a, b) => {
        const aOff = meta.preferredOfficers.has(a.dayOfficer.slice(0, 1)) ? 4 : 0;
        const bOff = meta.preferredOfficers.has(b.dayOfficer.slice(0, 1)) ? 4 : 0;
        const aTg = a.tenGod && meta.preferredTenGods.has(a.tenGod) ? 4 : 0;
        const bTg = b.tenGod && meta.preferredTenGods.has(b.tenGod) ? 4 : 0;
        return b.score + bOff + bTg - (a.score + aOff + aTg);
      });
      const bestDay = rankedDays[0]!;
      bestTiming = {
        label: `本月最佳：${Number(bestDay.date.slice(5, 7))}月${bestDay.day}日 ${bestDay.weekday}（${bestDay.score}分）`,
        subLabel: toPlainDayReason(bestDay.rating, key),
        jumpDate: {
          scope: 'daily',
          year: Number(bestDay.date.slice(0, 4)),
          month: Number(bestDay.date.slice(5, 7)),
          day: bestDay.day,
        },
      };
    } else if (scope === 'yearly' && timeline.months?.length) {
      const rankedMonths = [...timeline.months].sort((a, b) => {
        const aTg = a.tenGod && meta.preferredTenGods.has(a.tenGod) ? 4 : 0;
        const bTg = b.tenGod && meta.preferredTenGods.has(b.tenGod) ? 4 : 0;
        const aPal = a.ziweiPalace && meta.preferredPalaces.has(a.ziweiPalace) ? 3 : 0;
        const bPal = b.ziweiPalace && meta.preferredPalaces.has(b.ziweiPalace) ? 3 : 0;
        return b.score + bTg + bPal - (a.score + aTg + aPal);
      });
      const bestMonth = rankedMonths[0]!;
      const ym = /^(\d{4})-(\d{2})/.exec(bestMonth.startDate);
      const monthNumLabel = ym ? `${Number(ym[2])}月` : bestMonth.jieName;
      bestTiming = {
        label: `全年最佳：${monthNumLabel}（${bestMonth.jieName}后 · ${bestMonth.score}分）`,
        subLabel:
          bestMonth.trend === '旺'
            ? `${bestMonth.startDate.slice(5)} ~ ${bestMonth.endDate.slice(5)} · 全年机会最集中的发力月，适合重点推进`
            : `${bestMonth.startDate.slice(5)} ~ ${bestMonth.endDate.slice(5)} · 全年节奏相对较稳的推进月`,
        ...(ym ? { jumpDate: { scope: 'monthly' as const, year: Number(ym[1]), month: Number(ym[2]) } } : {}),
      };
    }

    return {
      key,
      label: meta.label,
      score,
      verdict,
      tone,
      isPrimary: key === primaryKey,
      reason,
      doTip,
      avoidTip,
      checkTip,
      ...(bestTiming ? { bestTiming } : {}),
      ...(rescheduleTip ? { rescheduleTip } : {}),
    };
  });
}

export function buildDayPeriodRhythm(
  hours?: NonNullable<ScenarioInputData['timeline']['hours']>,
): DayPeriodSlice[] {
  if (!hours?.length) return [];

  const buckets: Array<{
    key: DayPeriodSlice['key'];
    label: string;
    range: string;
    matchRanges: Set<string>;
  }> = [
    {
      key: 'morning',
      label: '上午',
      range: '07:00–13:00',
      matchRanges: new Set(['07:00-09:00', '09:00-11:00', '11:00-13:00']),
    },
    {
      key: 'afternoon',
      label: '下午',
      range: '13:00–19:00',
      matchRanges: new Set(['13:00-15:00', '15:00-17:00', '17:00-19:00']),
    },
    {
      key: 'evening',
      label: '晚间',
      range: '19:00–23:00',
      matchRanges: new Set(['19:00-21:00', '21:00-23:00']),
    },
  ];

  return buckets.map((bucket) => {
    const slice = hours.filter((h) => bucket.matchRanges.has(h.range));
    const scores = slice.map((h) => h.score ?? (h.rating === '吉' ? 80 : h.rating === '平' ? 70 : 56));
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : 70;
    const status: DayPeriodSlice['status'] = avg >= 77 ? '旺' : avg >= 62 ? '平' : '谨';
    const tone: DayPeriodSlice['tone'] = status === '旺' ? 'good' : status === '谨' ? 'caution' : 'neutral';

    const bestHour = [...slice].sort(
      (a, b) => (b.score ?? (b.rating === '吉' ? 78 : 65)) - (a.score ?? (a.rating === '吉' ? 78 : 65)),
    )[0];
    const cautionHour = slice.find((h) => h.rating === '慎');

    const bestRange = bestHour?.range.replace('-', '–');
    const cautionRange = cautionHour?.range.replace('-', '–');
    const highlightHour =
      tone === 'caution' && cautionRange
        ? `${cautionRange} 宜缓`
        : bestRange
          ? `${bestRange} 最顺`
          : bucket.range;

    const summary =
      tone === 'good'
        ? '效率高，宜推进要事与当面沟通'
        : tone === 'caution'
          ? '波动略多，放缓节奏少重拍板'
          : '节奏平稳，按计划推进收尾';

    return {
      key: bucket.key,
      label: bucket.label,
      range: bucket.range,
      score: avg,
      status,
      tone,
      highlightHour,
      summary,
    };
  });
}

export function buildSevenDayBarPoints(
  year: number,
  month: number,
  day: number,
  baziSummary?: MinimalBaziDayContext | null,
): SevenDayBarPoint[] {
  const points: SevenDayBarPoint[] = [];

  for (let offset = 1; offset <= 7; offset += 1) {
    const dt = new Date(Date.UTC(year, month - 1, day + offset));
    const y = dt.getUTCFullYear();
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    if (y < 1900 || y > 2100) continue;

    const weekday = WEEKDAY_NAMES[dt.getUTCDay()] ?? '';
    const title = offset === 1 ? '明天' : offset === 2 ? '后天' : weekday;
    const dateLabel = `${m}/${d}`;

    try {
      const scored = scoreSingleCalendarDay(y, m, d, baziSummary);
      const tone: SevenDayBarPoint['tone'] =
        scored.rating === '优选' ? 'good' : scored.rating === '慎用' ? 'caution' : 'neutral';
      const status: SevenDayBarPoint['status'] =
        tone === 'good' ? '偏顺' : tone === 'caution' ? '宜稳' : '平稳';
      points.push({
        dateKey: scored.date,
        year: y,
        month: m,
        day: d,
        title,
        dateLabel,
        dayGanZhi: scored.dayGanZhi,
        score: scored.score,
        status,
        tone,
        tag: scored.rating === '优选' ? '状态偏顺' : scored.rating === '慎用' ? '少硬碰硬' : '节奏平稳',
      });
    } catch {
      const dateKey = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      points.push({
        dateKey,
        year: y,
        month: m,
        day: d,
        title,
        dateLabel,
        dayGanZhi: '',
        score: 68,
        status: '平稳',
        tone: 'neutral',
        tag: '平稳',
      });
    }
  }

  return points;
}
