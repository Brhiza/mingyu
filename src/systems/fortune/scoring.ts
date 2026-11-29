import {
  getBranchWuxing,
  getNayinWuxing,
  getSixtyCycleIndex,
  getStemWuxing,
  isKe,
  isSheng,
  SHENG_BY_MAP,
  SHENG_MAP,
  WUXING,
} from '../ganzhi-foundation';
import {
  CHANGSHENG_ZERO_SCORE,
  clampRange,
  computeEffectiveScale,
  DAY_OFFICER_ZERO_SCORE,
  isValidTwoCharGanZhi,
  mapZScoreToScore,
  SCOPE_RHO,
  scoreBaziWuxingDebiased,
  scoreDayMonthBranchRelation,
  scoreMonthVsYearGanZhi,
  scoreNayinRelation,
  scorePillarFlow,
  scoreTenGodWithTone,
  scoreZiweiLayerZeroMean,
  TABOO_MEAN_OFFSET,
  TABOO_PENALTY,
  toTier,
  toTrend,
  TWELVE_STAR_ZERO_SCORE,
  WUYUN_STEP_ZERO_SCORE,
  type DimId,
} from './calibration';
import { buildModernActionGuide } from './almanac-modern';
import { pickSeeded } from './seed';
import type {
  DailyHourSlice,
  FortuneCalendarContext,
  FortuneDimension,
  FortuneOverview,
  FortuneQimenSummary,
  FortuneScoreFactor,
  FortuneScope,
  MonthlyDaySlice,
  PersonalAstrolabeSummary,
  PersonalBaziSummary,
  PersonalZiweiSummary,
  YearlyMonthSlice,
} from './types';

type MatchTone = 'fav' | 'unfav' | 'neutral';
const DIM_IDS: readonly DimId[] = ['career', 'wealth', 'relationship', 'health', 'decision'];

interface DimReason {
  weight: number;
  text: string;
  tip?: string;
}

const WUXING_COLORS: Record<string, string[]> = {
  木: ['翠绿', '青色', '墨绿', '竹青', '松柏绿', '青碧'],
  火: ['朱红', '暖橙', '绛紫', '绯红', '珊瑚红', '赤霞红'],
  土: ['米黄', '焦糖', '暖咖', '浅驼', '麦穗黄', '杏黄'],
  金: ['银白', '浅金', '珍珠白', '月光银', '香槟金', '米白'],
  水: ['海蓝', '玄黑', '烟青', '藏青', '雾蓝', '墨黑'],
};

const WUXING_DIRECTIONS: Record<string, string[]> = {
  木: ['正东', '东南'],
  火: ['正南'],
  土: ['西南', '东北'],
  金: ['正西', '西北'],
  水: ['正北'],
};

const DIR_NORM_MAP: Record<string, string> = {
  东: '正东',
  南: '正南',
  西: '正西',
  北: '正北',
  正东: '正东',
  正南: '正南',
  正西: '正西',
  正北: '正北',
  东南: '东南',
  西南: '西南',
  东北: '东北',
  西北: '西北',
  坎一宫: '正北',
  坤二宫: '西南',
  震三宫: '正东',
  巽四宫: '东南',
  乾六宫: '西北',
  兑七宫: '正西',
  艮八宫: '东北',
  离九宫: '正南',
};

function normalizeDirection(dir?: string): string | null {
  if (!dir) return null;
  const clean = dir.replace(/方$/u, '').trim();
  if (!clean || clean === '中' || clean === '中央' || clean === '中五宫') return null;
  return DIR_NORM_MAP[clean] ?? clean;
}

const YANG_STEMS = new Set(['甲', '丙', '戊', '庚', '壬']);

function resolveDynamicLuckyWuxing(
  activeGz: string,
  bazi?: PersonalBaziSummary | null,
): string[] {
  const pStem = activeGz[0] ?? '甲';
  const pBranch = activeGz[1] ?? '子';
  const pStemEl = getStemWuxing(pStem);
  const pBranchEl = getBranchWuxing(pBranch);
  const pNayinEl = isValidTwoCharGanZhi(activeGz) ? getNayinWuxing(activeGz) : pStemEl;
  const cycleIdx = isValidTwoCharGanZhi(activeGz) ? getSixtyCycleIndex(activeGz) : 0;

  if (bazi?.favorableWuxing.length) {
    const unfav = new Set(bazi.unfavorableWuxing);
    const pool = [...new Set(bazi.favorableWuxing)];
    if (pool.length < 2) {
      const fav0 = pool[0]!;
      const candidates = [
        ...WUXING.filter((w) => !pool.includes(w) && !unfav.has(w) && isSheng(pBranchEl, w) && isSheng(w, fav0)),
        ...WUXING.filter((w) => !pool.includes(w) && !unfav.has(w) && isSheng(w, fav0)),
        ...WUXING.filter((w) => !pool.includes(w) && !unfav.has(w) && isSheng(fav0, w)),
        ...WUXING.filter((w) => !pool.includes(w) && !unfav.has(w)),
      ];
      if (candidates[0]) pool.push(candidates[0]);
    }

    const branchIsUnfav = unfav.has(pBranchEl);
    const stemIsUnfav = unfav.has(pStemEl);
    const scored = pool.map((w, idx) => {
      let weight = 0;
      if (branchIsUnfav && isSheng(pBranchEl, w)) weight += 5.0;
      if (stemIsUnfav && isSheng(pStemEl, w)) weight += 3.0;
      if (pBranchEl === w || isSheng(pBranchEl, w)) weight += 3.0;
      if (pStemEl === w || isSheng(pStemEl, w)) weight += 2.0;
      if (pNayinEl === w) weight += 1.5;
      // 当多个喜用当期得分相近时，随六十甲子序号自然轮换主辅位置
      const tieRotate = ((cycleIdx + idx) % pool.length) * 0.4;
      return { w, score: weight + tieRotate, idx };
    });

    scored.sort((a, b) => b.score - a.score || a.idx - b.idx);
    return scored.slice(0, 2).map((item) => item.w);
  }

  const secondary = pBranchEl !== pStemEl ? pBranchEl : SHENG_MAP[pStemEl] ?? SHENG_BY_MAP[pStemEl];
  return secondary && secondary !== pStemEl ? [pStemEl, secondary] : [pStemEl];
}

function buildDynamicLuckyColors(
  luckyWuxing: readonly string[],
  cycleIdx: number,
  month: number,
  day: number,
): string[] {
  const primaryPool = WUXING_COLORS[luckyWuxing[0] ?? '木'] ?? WUXING_COLORS['木']!;
  const secondaryPool = WUXING_COLORS[luckyWuxing[1] ?? luckyWuxing[0] ?? '木'] ?? primaryPool;
  const result: string[] = [];

  const first = primaryPool[(cycleIdx + month) % primaryPool.length]!;
  result.push(first);

  for (let step = 0; step < secondaryPool.length; step += 1) {
    const pick = secondaryPool[(cycleIdx + day + 2 + step) % secondaryPool.length]!;
    if (!result.includes(pick)) {
      result.push(pick);
      break;
    }
  }
  for (let step = 0; step < primaryPool.length; step += 1) {
    const pick = primaryPool[(cycleIdx + day + 4 + step) % primaryPool.length]!;
    if (!result.includes(pick)) {
      result.push(pick);
      break;
    }
  }
  return result.slice(0, 3);
}

function buildDynamicLuckyDirections(params: {
  scope: FortuneScope;
  luckyWuxing: readonly string[];
  cycleIdx: number;
  topDimId?: DimId;
  calendar: FortuneCalendarContext;
  qimen?: FortuneQimenSummary | null;
}): string[] {
  const { scope, luckyWuxing, cycleIdx, topDimId, calendar, qimen } = params;
  const avoidDir = normalizeDirection(qimen?.avoidDirection);
  const candidates: Array<string | undefined> = [];

  if (scope === 'daily') {
    if (topDimId === 'wealth') {
      candidates.push(calendar.dailyDirections.wealth, qimen?.goodDirection, calendar.dailyDirections.mascot);
    } else if (topDimId === 'relationship') {
      candidates.push(calendar.dailyDirections.joy, qimen?.goodDirection, calendar.dailyDirections.yinGui);
    } else if (topDimId === 'health') {
      candidates.push(calendar.dailyDirections.mascot, qimen?.goodDirection, calendar.dailyDirections.joy);
    } else {
      candidates.push(calendar.dailyDirections.yangGui, qimen?.goodDirection, calendar.dailyDirections.wealth);
    }
  } else {
    candidates.push(qimen?.goodDirection);
    if (qimen?.zhiShi && ['开门', '生门', '休门', '景门'].includes(qimen.zhiShi)) {
      candidates.push(qimen.zhiShiDirection);
    }
    candidates.push(qimen?.horseDirection);
  }

  for (const wx of luckyWuxing) {
    const dirs = [...(WUXING_DIRECTIONS[wx] ?? [])];
    if (dirs.length > 1 && cycleIdx % 2 === 1) {
      dirs.reverse();
    }
    candidates.push(...dirs);
  }

  if (scope === 'daily') {
    candidates.push(
      calendar.dailyDirections.wealth,
      calendar.dailyDirections.joy,
      calendar.dailyDirections.mascot,
    );
  }

  const normalized = [
    ...new Set(
      candidates
        .map((d) => normalizeDirection(d))
        .filter((d): d is string => Boolean(d)),
    ),
  ];
  const safe = avoidDir ? normalized.filter((d) => d !== avoidDir) : normalized;
  return (safe.length >= 2 ? safe : normalized).slice(0, 3);
}

function buildDynamicLuckyNums(luckyWuxing: readonly string[], activeGz: string): number[] {
  const isYang = YANG_STEMS.has(activeGz[0] ?? '甲');
  const pool = [...new Set(luckyWuxing.flatMap((w) => WUXING_NUMBERS[w] ?? []))];
  const sorted = [...pool].sort((a, b) => {
    const aOdd = a % 2 === 1;
    const bOdd = b % 2 === 1;
    if (aOdd !== bOdd) return (isYang ? aOdd : !aOdd) ? -1 : 1;
    return 0;
  });
  return sorted.slice(0, 4);
}

const WUXING_NUMBERS: Record<string, number[]> = {
  木: [3, 8],
  火: [2, 7],
  土: [5, 0],
  金: [4, 9],
  水: [1, 6],
};

const HUANGDAO_STARS = new Set(['青龙', '明堂', '金匮', '天德', '玉堂', '司命']);
const HEIDAO_STARS = new Set(['天刑', '朱雀', '白虎', '天牢', '玄武', '勾陈']);

/** 奇门八门精准定向（不偏置 career，使每天主打场景真实轮动） */
const QIMEN_DOOR_PROFILES: Record<
  string,
  {
    impact: number;
    dims: Partial<Record<DimId, number>>;
    archetype: string;
    detail: string;
    headlines: string[];
  }
> = {
  开门: {
    impact: 7,
    dims: { career: 6, decision: 5, relationship: 2 },
    archetype: '宜主动出击',
    detail: '机会窗口打开，适合主动汇报、开启新任务、面试或对外谈大事。',
    headlines: [
      '机会入口打开，优先推进最需要表态或开口的关键事',
      '外部阻力偏小，适合把压着的新计划直接推上桌面',
      '正面对接效率高，重要汇报或求援今天开口更容易成',
    ],
  },
  生门: {
    impact: 7,
    dims: { wealth: 9, health: 2, career: 2 },
    archetype: '利谈钱回款',
    detail: '财气与生长力偏旺，利于谈报价、催回款、做小额试水或打理现金流。',
    headlines: [
      '资源与回报流转加快，适合谈报价、催回款或敲定预算',
      '正财生长信号明显，把精力放在最能换回结果的事上',
      '利于盘活手头资源与商务合作，小步落地最容易见效',
    ],
  },
  休门: {
    impact: 5,
    dims: { health: 7, relationship: 6, decision: -1 },
    archetype: '宜聊天破冰',
    detail: '气氛柔和顺畅，利于约见聚会、修复关系、谈心商量与调整作息。',
    headlines: [
      '气场温和舒展，适合约人聊天、拉近默契与顺便休整',
      '今天宜柔不宜硬，用商量代替催促反而能把事情谈顺',
      '人情温度在线，适合维系关系、调解分歧与恢复精力',
      '沟通气氛很放松，适合约老朋友叙旧或缓和之前的小隔阂',
      '不用把自己逼太紧，把人际温度和作息节奏理顺最有收获',
    ],
  },
  景门: {
    impact: 3,
    dims: { relationship: 5, career: 4, decision: -2 },
    archetype: '利展示表达',
    detail: '适合发布成果、方案展示、公开沟通与社交露面，同时留意把承诺落实到纸面。',
    headlines: [
      '适合对外展示、汇报成果和把想法说清，记得落成书面记录',
      '曝光度与表达感较强，把成绩拿出来谈比闷头干更有效',
      '消息传播速度快，公开沟通加分但别只顾着好看忽略细节',
      '适合做路演、提案或公开交流，重点把核心亮点讲透',
    ],
  },
  杜门: {
    impact: -1,
    dims: { decision: 4, health: 2, relationship: -6, career: -1 },
    archetype: '宜静心打磨',
    detail: '外部沟通偏闷，最适合关起门来研究资料、打磨方案与做内部准备。',
    headlines: [
      '今天不适合大张旗鼓社交，适合关门打磨方案与核清底账',
      '外部反馈偏慢或不够透明，把节奏收回来做幕后准备最稳',
      '宜静不宜噪，独自啃完技术活或查漏补缺最有收获',
      '减少无效应酬，沉下心把资料整理和内部复盘做扎实',
    ],
  },
  伤门: {
    impact: -5,
    dims: { career: 1, health: -6, relationship: -6, wealth: -2 },
    archetype: '防急躁摩擦',
    detail: '冲劲足但易起摩擦，只宜处理积压硬骨头，极忌与人硬碰硬。',
    headlines: [
      '情绪和火候偏冲，适合自己处理积压难题，少当面争高下',
      '行动带锋芒、说话容易伤人，今天发消息前先缓一分钟',
      '精力容易耗在摩擦和返工上，抓大放小别在琐事里较劲',
      '遇事易急躁上火，只啃硬任务、把敏感谈判改到明天',
    ],
  },
  死门: {
    impact: -8,
    dims: { wealth: -7, health: -5, decision: -7, career: -5 },
    archetype: '宜止损收尾',
    detail: '利于断舍离、结清旧账、停掉低效投入，重大开新与大额决策宜往后放。',
    headlines: [
      '今天不适合开新坑或下重注，最利清旧账、止损与断舍离',
      '推进阻力较大，把该结束的收口了结比强推新局更有收获',
      '能量偏沉宜守不宜攻，减少非必要开销与消耗性社交',
      '只做收尾、结算与精简减法，重大决定留给顺遂日再敲定',
      '适合叫停长期低效的消耗项，早点休息蓄力就是最好的安排',
    ],
  },
  惊门: {
    impact: -6,
    dims: { decision: -7, relationship: -6, health: -4 },
    archetype: '先核实再定',
    detail: '消息面多变、易有口舌误传或临时变动，重要决定务必交叉核实后再定。',
    headlines: [
      '临时变数与传言偏多，听到消息先核实两遍再做回应',
      '容易因突发状况打乱原计划，今天日程务必留出机动余量',
      '口舌误会信号上升，重要约定尽量留字据、少口头拍胸脯',
    ],
  },
};

const QIMEN_GOD_EFFECTS: Record<
  string,
  { impact: number; dims: Partial<Record<DimId, number>>; reason: string; tip: string }
> = {
  值符: { impact: 4, dims: { career: 3, decision: 3 }, reason: '有权威与主心骨托底，走正规流程更容易通过', tip: '关键事直接找拍板人沟通' },
  六合: { impact: 4, dims: { relationship: 5, wealth: 2 }, reason: '合作磋商气氛好，适合拉齐共识与谈成互利条件', tip: '主动撮合协作或约谈条件' },
  太阴: { impact: 2, dims: { decision: 3, health: 2 }, reason: '适合私下细致盘算、做幕后筹划与查细则', tip: '把条款细节多看一遍' },
  九天: { impact: 3, dims: { career: 3, decision: 2 }, reason: '适合立高目标、外拓跑动或争取更大舞台', tip: '主动跨出舒适圈一步' },
  九地: { impact: 1, dims: { wealth: 2, health: 2 }, reason: '基调沉稳踏实，适合按长线节奏慢工出细活', tip: '不求快，守住稳健现金流' },
  白虎: { impact: -5, dims: { health: -5, relationship: -4 }, reason: '火气偏重，易有磕碰、急躁冲突或身体紧绷', tip: '开车慢一点，说话软三分' },
  玄武: { impact: -5, dims: { wealth: -5, decision: -4 }, reason: '信息不够透明，需防承诺兑现打折或冲动破财', tip: '转账签字前核清对手底细' },
  螣蛇: { impact: -4, dims: { decision: -4, health: -3 }, reason: '容易思虑反复、纠结细节或临时改主意', tip: '选定一个可行方案先做起来' },
};

/** 12 建除日现代生活语义映射（对称加减，避免单边给 career 虚高加分） */
const DUTY_PROFILES: Record<
  string,
  {
    impact: number;
    dims: Partial<Record<DimId, number>>;
    keyword: string;
    detail: string;
    suitable: string[];
    caution: string[];
    plainNote: string;
  }
> = {
  建: {
    impact: 2,
    dims: { career: 2, decision: 2 },
    keyword: '启新定调',
    detail: '建日主确立方向，适合开会定调、起草新计划，不宜草率签死长约。',
    suitable: ['制定新计划', '明确目标分工'],
    caution: ['草率签长约'],
    plainNote: '适合给接下来定方向立规矩',
  },
  除: {
    impact: 3,
    dims: { health: 5, decision: 3 },
    keyword: '清零焕新',
    detail: '除日主扫除积弊与清理负担，极利断舍离、修补漏洞、体检与了结旧账。',
    suitable: ['清理积压任务', '断舍离与体检'],
    caution: ['盲目开新坑'],
    plainNote: '最适合大扫除、体检和清理遗留问题',
  },
  满: {
    impact: 4,
    dims: { wealth: 5, relationship: 4 },
    keyword: '丰盈聚气',
    detail: '满日主充盈聚气，适合商务约见、团队聚餐、盘点收获，注意防满溢透支。',
    suitable: ['约见客户/聚会', '盘点资源成果'],
    caution: ['透支消费或贪多'],
    plainNote: '聚人气和资源的好日子，别贪多就行',
  },
  平: {
    impact: 0,
    dims: { health: 2 },
    keyword: '平稳日常',
    detail: '平日气息匀净，适合按部就班完成常规交付与打磨细节。',
    suitable: ['稳步交付日常', '打磨方案细节'],
    caution: ['强求意外突破'],
    plainNote: '节奏平稳均匀，把日常工作做扎实',
  },
  定: {
    impact: 5,
    dims: { decision: 6, relationship: 2 },
    keyword: '落锤定案',
    detail: '定日主稳定落定，适合敲定方案、签署确认、建立约定。',
    suitable: ['敲定方案签约', '明确承诺与分工'],
    caution: ['朝令夕改'],
    plainNote: '适合落锤定案、签合同或把约定定下来',
  },
  执: {
    impact: 1,
    dims: { career: 3, decision: 1 },
    keyword: '专注执行',
    detail: '执日重在照章落实，适合埋头攻克既定任务，不宜频繁变道。',
    suitable: ['照计划专注执行', '跟进流程审批'],
    caution: ['临时改变主意'],
    plainNote: '按既定计划埋头推进最出活',
  },
  破: {
    impact: -7,
    dims: { decision: -6, relationship: -4, wealth: -3, career: -2 },
    keyword: '破旧止损',
    detail: '破日主破耗变动，不适合签约或开启新局，适合拆旧改错与主动止损。',
    suitable: ['复盘纠偏与止损', '清理风险隐患'],
    caution: ['签重要合同', '大额开支或搬迁'],
    plainNote: '破耗日宜拆旧止损，大事和签约往后挪',
  },
  危: {
    impact: -4,
    dims: { decision: -4, health: -4 },
    keyword: '居安留白',
    detail: '危日主高处需慎，做事易遇临时变量，重在核查安全边界。',
    suitable: ['多做备份与核查', '轻负荷稳妥收尾'],
    caution: ['高风险冒进', '赶夜路或超负荷'],
    plainNote: '存在意外变量，做事留足备份与余地',
  },
  成: {
    impact: 6,
    dims: { career: 4, wealth: 5, decision: 5 },
    keyword: '顺水成事',
    detail: '成日主收成促成，利于关键汇报、商务签约与收尾交付。',
    suitable: ['关键汇报与交付', '商务签约洽谈'],
    caution: ['拖延错过窗口'],
    plainNote: '顺水成事的日子，把压着的事一口气收尾',
  },
  收: {
    impact: 2,
    dims: { wealth: 5, health: 2 },
    keyword: '回笼归档',
    detail: '收日主收敛回收，适合催收账款、总结复盘与资产归拢。',
    suitable: ['财务对账回款', '阶段总结归档'],
    caution: ['大举外扩支出'],
    plainNote: '适合收拢款项、整理账目与复盘归档',
  },
  开: {
    impact: 5,
    dims: { career: 4, relationship: 4, decision: 3 },
    keyword: '开局通达',
    detail: '开日主通达展露，利于主动外联、启动新事项与拜访沟通。',
    suitable: ['启动新项目', '主动外联拜访'],
    caution: ['闭门犹豫不决'],
    plainNote: '通达外向的日子，适合主动联络与新开局',
  },
  闭: {
    impact: -4,
    dims: { decision: -4, relationship: -3, health: 2 },
    keyword: '闭关蓄力',
    detail: '闭日主收敛蛰伏，适合独立思考、补觉修养，不适合高调社交。',
    suitable: ['独立研读与规划', '提前休息蓄力'],
    caution: ['强行外拓社交', '仓促表态拍板'],
    plainNote: '宜收心蓄力与早睡，重要外部动作先缓缓',
  },
};

const SOLAR_TERM_CARE: Record<string, string> = {
  立春: '初春少熬夜多伸展，防春寒反复',
  雨水: '湿气渐起，饮食清淡温润护脾胃',
  惊蛰: '情绪起伏时先深呼吸再回应',
  春分: '把作息与工作节奏调回规律',
  清明: '踏青换气有助于疏解久坐疲惫',
  谷雨: '下午犯困可起身走动十分钟',
  立夏: '昼长渐热，注意午间小憩养心神',
  小满: '少冰饮防闷热烦躁',
  芒种: '出汗后及时补水补电解质',
  夏至: '避免暴晒与高强度熬夜连轴',
  小暑: '重要沟通尽量放在凉爽清晨',
  大暑: '防暑降燥，留足睡眠修复精力',
  立秋: '早晚转凉，注意颈肩保暖补水',
  处暑: '工作切分小块避免秋乏拖延',
  白露: '昼夜温差大，晚间添衣防受凉',
  秋分: '宜收敛心神、饮食温和滋润',
  寒露: '热水泡脚有助于改善入睡',
  霜降: '护好关节与肠胃，少生冷刺激',
  立冬: '顺应冬藏，减少无效消耗保睡眠',
  小雪: '天冷防沉闷，多晒太阳吃温热食物',
  大雪: '严寒主藏，保暖防跌稳住精力底线',
  冬至: '早睡养元气，适合静心复盘',
  小寒: '岁末最寒，防过劳透支',
  大寒: '岁末收官放平心态，注意护心保暖',
};

interface TenGodProfile {
  fav: { score: number; dims: Partial<Record<DimId, number>>; tag: string; detail: string; tip: string; headline: string };
  unfav: { score: number; dims: Partial<Record<DimId, number>>; tag: string; detail: string; tip: string; headline: string };
  neutral: { score: number; dims: Partial<Record<DimId, number>>; tag: string; detail: string; tip: string; headline: string };
}

const TEN_GOD_PROFILES: Record<string, TenGodProfile> = {
  比肩: {
    fav: { score: 4, dims: { career: 4, relationship: 3, decision: 4, health: 3 }, tag: '同辈协力', detail: '今天个人主见与笃定感较强，适合独立主导或和同伴并肩兜底。', tip: '把最拿手的硬事亲自拿起来推进', headline: '主见与执行手感都很稳，适合亲自领跑关键任务' },
    unfav: { score: -4, dims: { wealth: -5, relationship: -3, decision: -2 }, tag: '防争竞分流', detail: '容易意见固执或被同辈分流资源，涉及利益分工务必提前写清。', tip: '遇分歧少硬顶，先把分工与账目写清', headline: '容易与人意见相左或资源分流，先把责权写清再动手' },
    neutral: { score: 1, dims: { career: 2, decision: 2, health: 2 }, tag: '自主推进', detail: '独立行动力在线，适合按自己节奏收尾手头事项。', tip: '先完成独立可控的核心待办', headline: '独立做事效率较高，按自己的节奏推进即可' },
  },
  劫财: {
    fav: { score: 3, dims: { relationship: 5, career: 3, decision: 2 }, tag: '借力破局', detail: '今天社交破冰力很强，适合组局拉人手一起快速推进。', tip: '主动找靠谱伙伴拼船更快出结果', headline: '人脉借力很顺手，适合拉上靠谱伙伴一起破局' },
    unfav: { score: -6, dims: { wealth: -8, relationship: -3, decision: -4 }, tag: '慎破财人情', detail: '最需防人情绑架、冲动消费或账目不清导致的意外多花钱。', tip: '捂紧钱包，拒绝冲动请客与跟风投入', headline: '今天容易为人情面子或冲动买单，守住钱包和边界最要紧' },
    neutral: { score: -2, dims: { wealth: -4, decision: -2 }, tag: '社交防耗', detail: '人际走动偏多且开销易增，合作重在明晰预算上限。', tip: '涉及钱款往来务必留凭证、定上限', headline: '人际往来活跃但花销偏快，重大开销先设上限' },
  },
  食神: {
    fav: { score: 6, dims: { wealth: 5, relationship: 5, health: 5, career: 4 }, tag: '才华生财', detail: '今天状态松弛有灵气，利于创意输出、温和沟通与口碑兑现。', tip: '把好点子落成方案或主动展示成果', headline: '状态松弛灵感足，适合输出好方案、谈柔和沟通与享生活' },
    unfav: { score: -3, dims: { career: -3, decision: -3 }, tag: '防散漫拖延', detail: '容易图安逸放松或节奏偏散，建议先交完正事再休息娱乐。', tip: '先卡住截止时间交完正事再休闲', headline: '今天容易犯懒拖延，先把最要紧的那件事卡点交完' },
    neutral: { score: 4, dims: { relationship: 4, health: 4, wealth: 3 }, tag: '温润产出', detail: '思路舒展从容，适合创作、汇报与朋友温和叙旧。', tip: '用温和沟通替代硬碰硬更能成事', headline: '气氛温和从容，适合顺畅交流、梳理想法与照顾好自己' },
  },
  伤官: {
    fav: { score: 4, dims: { career: 5, wealth: 5, decision: 3, relationship: -1 }, tag: '破壁出彩', detail: '今天脑子转得快、敏锐有爆发力，利于攻克难题与拿出亮点。', tip: '抓紧灵感高峰出干货，表达留三分余地', headline: '脑子转得快、破题能力强，适合攻克难点，说话注意留余地' },
    unfav: { score: -6, dims: { relationship: -7, career: -3, decision: -4, health: -2 }, tag: '防口舌锋芒', detail: '容易挑剔急躁或说话太冲、言多必失，忌在气头上发长消息。', tip: '重要消息写完先放十分钟再发，少当面挑刺', headline: '今天嘴比脑子快、容易惹来口舌摩擦，重要回复先压一压' },
    neutral: { score: 0, dims: { wealth: 3, relationship: -4, decision: -1 }, tag: '锋芒慎言', detail: '点子多但言辞偏直，把锋芒用在改方案而非争辩。', tip: '对事不对人，把冲劲用在完善作品上', headline: '有冲劲有主意但言辞偏锐，把精力花在做事上少斗嘴' },
  },
  偏财: {
    fav: { score: 6, dims: { wealth: 9, relationship: 4, decision: 4 }, tag: '机会流动', detail: '今天外部机会活络，利于拓展新客户、盘活人脉与争取弹性收益。', tip: '主动对接外部资源或跟进潜在商机', headline: '外部机会与资源流动加快，适合谈新合作、拓客或抓弹性回报' },
    unfav: { score: -4, dims: { wealth: -6, relationship: -2, decision: -3 }, tag: '防浮躁散财', detail: '容易心浮贪快或为面子应酬买单，看似热闹其实留不住收益。', tip: '警惕“快钱”与临时邀约，守住现金流', headline: '表面机会多但容易虚耗散财，守住稳健现金流比赶热闹重要' },
    neutral: { score: 2, dims: { wealth: 5, relationship: 2 }, tag: '人脉流转', detail: '信息流动性强，适合小步试探与拓宽视野。', tip: '多看多聊，大额投入先核本金风险', headline: '信息与人脉流转快，适合多方打听对比，大额出手先慢一步' },
  },
  正财: {
    fav: { score: 6, dims: { wealth: 8, decision: 5, career: 4 }, tag: '务实落袋', detail: '今天踏实兑现感很强，利于稳妥签约、对账与资金落袋。', tip: '优先推进能产生确定回报的正事', headline: '踏实回报感很强，适合谈实在条件、对账收款与落实契约' },
    unfav: { score: -3, dims: { health: -4, wealth: -3, career: -2 }, tag: '防琐事耗神', detail: '容易被日常琐事牵绊精力，忙忙碌碌却偏疲惫、少见大进展。', tip: '砍掉低价值杂务，把精力留给核心交付', headline: '琐碎小事容易把你拖累，今天主动做减法护住精力' },
    neutral: { score: 3, dims: { wealth: 5, decision: 3 }, tag: '稳健进账', detail: '讲究实效与一步一个脚印，适合对账收尾。', tip: '按清单稳稳收口，少做空想', headline: '讲究稳健实效，适合把账目与手头正事一笔一笔落袋' },
  },
  七杀: {
    fav: { score: 5, dims: { career: 7, decision: 5, wealth: 3, health: -1 }, tag: '攻坚立威', detail: '今天魄力与决断力飙升，利于啃硬骨头与拿下关键节点。', tip: '直面最难的那件事集中火力突破', headline: '魄力与行动力在线，今天适合直面硬骨头拿回主动权' },
    unfav: { score: -7, dims: { health: -6, relationship: -5, decision: -4, career: -2 }, tag: '防高压内耗', detail: '催逼感与对抗情绪容易加剧，硬扛容易伤睡眠和胃口。', tip: '大任务拆成三小步先做第一步，拒接无理加码', headline: '外部压力和催促偏重，拆小任务稳步扛住、别硬撑熬夜' },
    neutral: { score: -1, dims: { career: 3, health: -3, relationship: -2 }, tag: '承压推进', detail: '紧凑感加重，适合专注攻坚但要注意见缝插针休息。', tip: '抓大放小，晚间留出放空卸压时间', headline: '事情较急较满，抓紧核心重点，晚上记得给自己松绑' },
  },
  正官: {
    fav: { score: 6, dims: { career: 7, decision: 6, relationship: 4 }, tag: '秩序得助', detail: '今天条理清晰且容易拿到规则背书，利于汇报审批与正式签约。', tip: '走正规流程汇报沟通更容易拿到背书', headline: '秩序与背书顺风，适合走正式流程、汇报审批与签正规协议' },
    unfav: { score: -3, dims: { health: -4, decision: -2, career: -2 }, tag: '防束缚焦虑', detail: '容易觉得条条框框多、顾虑偏重，反而被完美主义束住手脚。', tip: '先满足底线要求，别在完美主义里内耗', headline: '条条框框和顾虑偏多，先把及格线交付出来再打磨' },
    neutral: { score: 3, dims: { career: 4, decision: 4 }, tag: '规范稳行', detail: '适合处理手续、合同、流程对齐与守约沟通。', tip: '重要沟通留好书面记录', headline: '按规则和流程推进最顺手，重要细节记得书面留痕' },
  },
  偏印: {
    fav: { score: 4, dims: { decision: 5, health: 2, career: 3 }, tag: '深度洞察', detail: '今天直觉敏锐、思考深刻，适合独立复盘与发现盲区。', tip: '留一段独处时间做深度研究或查漏', headline: '洞察力与直觉很准，适合独自复盘研究、排查方案盲区' },
    unfav: { score: -5, dims: { relationship: -5, health: -4, decision: -3 }, tag: '防钻牛角尖', detail: '容易胡思乱想或与人疏离冷战，越闲下来越容易想偏。', tip: '别在脑内空转反刍，出门走走或找人聊两句', headline: '容易钻牛角尖或生闷气，别独自反复琢磨、换个环境走动' },
    neutral: { score: 0, dims: { decision: 2, relationship: -2 }, tag: '静思复盘', detail: '适合独立整理数据与做幕后准备，社交宜简。', tip: '先做客观事实盘点，少主观揣测', headline: '适合安静做幕后整理与数据核对，减少无效社交' },
  },
  正印: {
    fav: { score: 6, dims: { health: 6, relationship: 5, decision: 5, career: 5 }, tag: '贵人护持', detail: '今天心定气和且容易得到前辈或贵人托举，利于请教求助与养精蓄锐。', tip: '卡点主动向有经验的前辈请教', headline: '心态安稳且易得贵人提点，适合请教学习与推进重要沟通' },
    unfav: { score: -3, dims: { career: -3, decision: -2, wealth: -2 }, tag: '防依赖怠惰', detail: '容易想得多动得少，因过度求稳而错过最佳出手窗口。', tip: '别等万事俱备，挑一件小事立刻启动', headline: '容易想得多动得少，挑一件确定小事立刻先动手' },
    neutral: { score: 4, dims: { health: 4, relationship: 3, decision: 3 }, tag: '涵养蓄力', detail: '气场温和包容，适合阅读备考、整理文档与养护精力。', tip: '保持温和节奏，打牢基础工作', headline: '节奏温和踏实，适合学习沉淀、梳理文档并养好精力' },
  },
};

const ZIWEI_PALACE_DIM: Record<string, { dim: DimId; scene: string }> = {
  官禄: { dim: 'career', scene: '工作进度与个人表现' },
  财帛: { dim: 'wealth', scene: '资金周转与收入回报' },
  夫妻: { dim: 'relationship', scene: '亲密关系与重要搭档' },
  交友: { dim: 'relationship', scene: '团队协作与外部人脉' },
  迁移: { dim: 'decision', scene: '外出变动与外部机遇' },
  疾厄: { dim: 'health', scene: '身体精力与情绪负荷' },
  福德: { dim: 'health', scene: '精神状态与内心松弛度' },
  命宫: { dim: 'decision', scene: '自我主见与核心决断' },
  田宅: { dim: 'wealth', scene: '居家环境与家庭资产' },
  父母: { dim: 'career', scene: '长辈上级与文书契约' },
  子女: { dim: 'relationship', scene: '创意产出与晚辈互动' },
  兄弟: { dim: 'wealth', scene: '手头现金流与同辈协作' },
};

const QIMEN_DOOR_ZERO: Record<string, number> = {
  开门: 5.0,
  生门: 5.0,
  休门: 4.0,
  景门: 2.0,
  杜门: -1.0,
  伤门: -4.0,
  惊门: -5.0,
  死门: -6.0,
};

const QIMEN_GOD_ZERO: Record<string, number> = {
  值符: 3.5,
  九天: 2.5,
  六合: 2.0,
  太阴: 1.5,
  九地: 0.5,
  玄武: -3.0,
  白虎: -3.5,
  螣蛇: -3.5,
};

const QIMEN_DOOR_PALACE_SCORE: Record<string, number> = {
  宫生门: 3.2,
  比和: 1.5,
  门生宫: -0.5,
  宫克门: -2.0,
  门迫: -3.5,
};

const WUYUN_ANNUAL_ZERO: Record<string, number> = {
  顺化: 4.0,
  同气: 2.0,
  小逆: -0.5,
  不和: -2.0,
  天刑: -3.5,
};

function mapAstroPlanetToDim(planetName: string): { dim: DimId; topic: string } {
  if (/水星/.test(planetName)) return { dim: 'decision', topic: '沟通文书与思维判断' };
  if (/金星/.test(planetName)) return { dim: 'relationship', topic: '情感人际与消费审美' };
  if (/火星/.test(planetName)) return { dim: 'career', topic: '行动力度与脾气火候' };
  if (/木星/.test(planetName)) return { dim: 'wealth', topic: '机会拓展与资源放大' };
  if (/土星/.test(planetName)) return { dim: 'career', topic: '责任压力与规则收尾' };
  if (/月亮/.test(planetName)) return { dim: 'health', topic: '情绪起伏与作息睡眠' };
  if (/太阳/.test(planetName)) return { dim: 'career', topic: '自信表现与核心目标' };
  return { dim: 'decision', topic: '阶段节奏转换' };
}

function scoreYearlyNayinHarmony(yearGz: string): number {
  if (!isValidTwoCharGanZhi(yearGz)) return 0;
  const nayinEl = getNayinWuxing(yearGz);
  const branchEl = getBranchWuxing(yearGz[1]!);
  if (nayinEl === branchEl || isSheng(branchEl, nayinEl)) return 1.4;
  if (isSheng(nayinEl, branchEl)) return 0.4;
  if (isKe(branchEl, nayinEl) || isKe(nayinEl, branchEl)) return -1.3;
  return 0;
}

export interface ScoringInput {
  scope: FortuneScope;
  calendar: FortuneCalendarContext;
  qimen?: FortuneQimenSummary | null;
  bazi?: PersonalBaziSummary | null;
  ziwei?: PersonalZiweiSummary | null;
  astrolabe?: PersonalAstrolabeSummary | null;
  wuyunSummary?: string | null;
  wuyunRelation?: string | null;
  wuyunMonthStepKind?: string | null;
  hours?: readonly DailyHourSlice[];
  monthlyDays?: readonly MonthlyDaySlice[];
  yearlyMonths?: readonly YearlyMonthSlice[];
}

export function buildFortuneOverview(input: ScoringInput): FortuneOverview {
  const {
    scope,
    calendar,
    qimen,
    bazi,
    ziwei,
    astrolabe,
    wuyunSummary,
    wuyunRelation,
    wuyunMonthStepKind,
    hours,
    monthlyDays,
    yearlyMonths,
  } = input;

  const factors: FortuneScoreFactor[] = [];
  const dimPolar: Record<DimId, number> = { career: 0, wealth: 0, relationship: 0, health: 0, decision: 0 };
  const dimReasons: Record<DimId, DimReason[]> = {
    career: [],
    wealth: [],
    relationship: [],
    health: [],
    decision: [],
  };
  const keywords = new Set<string>();

  const addDimReason = (dim: DimId, weight: number, text: string, tip?: string) => {
    dimReasons[dim].push({ weight, text, tip });
  };

  /** 将任意局部维度倾向转为严格零和向量，避免污染五维均值 */
  const pushDimPolar = (partial: Partial<Record<DimId, number>>, weight = 1) => {
    let sum = 0;
    for (const k of DIM_IDS) sum += partial[k] ?? 0;
    const mean = sum / 5;
    for (const k of DIM_IDS) {
      dimPolar[k] += ((partial[k] ?? 0) - mean) * weight;
    }
  };

  const activeSigmas: number[] = [];
  let totalDelta = 0;

  const officerClean = calendar.dayOfficer.replace(/[日值神]/g, '').slice(0, 1);
  const dutyProfile = DUTY_PROFILES[officerClean];

  // 1. 奇门局象驱动（分层解耦：月/年淡化静态值使门，加重门宫生克、主干落宫与全盘格局净差）
  let qimenArchetype: string | undefined;
  let qimenHeadlines: string[] | undefined;
  if (qimen) {
    let qimenDelta = 0;
    const doorWeight = scope === 'daily' ? 1.0 : scope === 'monthly' ? 0.3 : 0.15;
    const doorRelWeight = scope === 'daily' ? 0.6 : scope === 'monthly' ? 1.0 : 1.1;
    const godWeight = scope === 'daily' ? 0.8 : scope === 'monthly' ? 0.9 : 1.0;
    const stemPalWeight = scope === 'daily' ? 0.9 : scope === 'monthly' ? 1.1 : 1.25;
    const palaceBalWeight = scope === 'daily' ? 0.85 : scope === 'monthly' ? 1.0 : 1.05;
    const patternBalWeight = scope === 'daily' ? 0.8 : scope === 'monthly' ? 0.95 : 1.0;

    const doorProf = QIMEN_DOOR_PROFILES[qimen.zhiShi];
    if (doorProf) {
      const doorRaw = (QIMEN_DOOR_ZERO[qimen.zhiShi] ?? doorProf.impact) * doorWeight;
      qimenDelta += doorRaw;
      qimenArchetype = doorProf.archetype;
      qimenHeadlines = doorProf.headlines;
      pushDimPolar(doorProf.dims, scope === 'daily' ? 1.0 : 0.55);
      for (const [k, delta] of Object.entries(doorProf.dims) as Array<[DimId, number]>) {
        addDimReason(k, Math.abs(delta) + 3, doorProf.detail);
      }
      factors.push({
        label: `奇门${qimen.juLabel}·值使「${qimen.zhiShi}」落${qimen.zhiShiPalace}`,
        category: 'qimen',
        impact: Math.round(doorRaw * 10) / 10,
        sentiment: doorRaw > 0.3 ? 'positive' : doorRaw < -0.3 ? 'caution' : 'neutral',
        detail: doorProf.detail,
      });
    }

    if (qimen.doorPalaceRelation) {
      const relRaw = (QIMEN_DOOR_PALACE_SCORE[qimen.doorPalaceRelation] ?? 0) * doorRelWeight;
      qimenDelta += relRaw;
      if (Math.abs(relRaw) >= 0.8) {
        factors.push({
          label: `值使宫门宫「${qimen.doorPalaceRelation}」`,
          category: 'qimen',
          impact: Math.round(relRaw * 10) / 10,
          sentiment: relRaw > 0 ? 'positive' : 'caution',
          detail:
            relRaw > 0
              ? '门与宫气场顺承相助，当前核心事务推进较为得地利。'
              : '门与宫存在克制阻力，核心推进需防环境摩擦、预留缓冲。',
        });
      }
    }

    const godEffect = QIMEN_GOD_EFFECTS[qimen.zhiShiGod];
    if (godEffect) {
      const godRaw = (QIMEN_GOD_ZERO[qimen.zhiShiGod] ?? godEffect.impact) * godWeight;
      qimenDelta += godRaw;
      pushDimPolar(godEffect.dims, 0.85);
      for (const [k, delta] of Object.entries(godEffect.dims) as Array<[DimId, number]>) {
        addDimReason(k, Math.abs(delta) + 2, godEffect.reason, godEffect.tip);
      }
      factors.push({
        label: `值使同宫八神「${qimen.zhiShiGod}」`,
        category: 'qimen',
        impact: Math.round(godRaw * 10) / 10,
        sentiment: godRaw > 0 ? 'positive' : 'caution',
        detail: godEffect.reason,
      });
    }

    if (qimen.stemPalaceLevel) {
      let stemRaw =
        qimen.stemPalaceLevel === '有利'
          ? !qimen.stemPalaceMenPo && !qimen.stemPalaceVoid
            ? 4.2
            : 3.4
          : qimen.stemPalaceLevel === '风险'
            ? -0.6 - (qimen.stemPalaceMenPo || qimen.stemPalaceVoid ? 0.5 : 0)
            : 1.3;
      stemRaw *= stemPalWeight;
      qimenDelta += stemRaw;
      const scopeTag = scope === 'daily' ? '日干' : scope === 'monthly' ? '月干' : '年干';
      if (qimen.stemPalaceLevel === '有利' || qimen.stemPalaceLevel === '风险') {
        factors.push({
          label: `奇门${scopeTag}落宫「${qimen.stemPalaceLevel}」`,
          category: 'qimen',
          impact: Math.round(stemRaw * 10) / 10,
          sentiment: qimen.stemPalaceLevel === '有利' ? 'positive' : 'caution',
          detail:
            qimen.stemPalaceLevel === '有利'
              ? `${scopeTag}所临宫位星门得助，主线状态有依托。`
              : `${scopeTag}落宫承压或遇阻，重要出手前宜多一道复核。`,
        });
      }
    }

    if (qimen.zhiShiVoid) {
      qimenDelta -= 2.5;
      pushDimPolar({ decision: -4, wealth: -3, health: 1 }, 0.8);
      addDimReason('decision', 6, '承诺与推进容易出现虚空落差，先见实锤再定', '签字或付款前核实交付节点');
      factors.push({
        label: '奇门值使宫逢空亡',
        category: 'qimen',
        impact: -2.5,
        sentiment: 'caution',
        detail: '值使落宫空亡，表面计划容易打折扣或临时延后，宜留退路。',
      });
    } else {
      qimenDelta += 0.45;
    }

    const palaceDiff = qimen.goodPalaceCount - qimen.riskPalaceCount;
    const palaceBal = clampRange(palaceDiff * 1.25, -5.5, 5.5) * palaceBalWeight;
    qimenDelta += palaceBal;

    if (qimen.goodPatternCount !== undefined && qimen.badPatternCount !== undefined) {
      const patDiff = qimen.goodPatternCount - qimen.badPatternCount;
      const patMean = scope === 'daily' ? -4.5 : scope === 'monthly' ? -3.0 : -2.5;
      const patCentered = patDiff - patMean;
      const patBal = clampRange(patCentered * 0.9, -4.0, 4.0) * patternBalWeight;
      qimenDelta += patBal;
      if (qimen.topGoodPattern && patCentered >= 1.5) {
        keywords.add(qimen.topGoodPattern);
        factors.push({
          label: `奇门格局偏向有利（代表：${qimen.topGoodPattern}）`,
          category: 'qimen',
          impact: Math.round(Math.max(0.8, patBal) * 10) / 10,
          sentiment: 'positive',
          detail: '奇门全盘吉格密度高于警示格，关键节点顺水推进更有把握。',
        });
      } else if (qimen.topBadPattern && patCentered <= -1.5) {
        factors.push({
          label: `奇门盘面存警示格（代表：${qimen.topBadPattern}）`,
          category: 'qimen',
          impact: Math.round(Math.min(-0.8, patBal) * 10) / 10,
          sentiment: 'caution',
          detail: '奇门盘面警示格偏多，重要动作宜缩小试错范围、多一道复核。',
        });
      }
    } else {
      if (qimen.topGoodPattern) {
        qimenDelta += 1.5 * patternBalWeight;
        keywords.add(qimen.topGoodPattern);
        factors.push({
          label: `奇门吉格「${qimen.topGoodPattern}」`,
          category: 'qimen',
          impact: 1.5,
          sentiment: 'positive',
          detail: '奇门盘面形成有利格局组合，关键节点顺水推进更有把握。',
        });
      }
      if (qimen.topBadPattern) {
        qimenDelta -= 1.5 * patternBalWeight;
        factors.push({
          label: `奇门警示格「${qimen.topBadPattern}」`,
          category: 'qimen',
          impact: -1.5,
          sentiment: 'caution',
          detail: '奇门盘面出现阻力格局，重要动作宜缩小试错范围、多一道复核。',
        });
      }
    }

    totalDelta += qimenDelta;
    activeSigmas.push(scope === 'daily' ? 5.5 : scope === 'monthly' ? 4.5 : 4.0);
  }

  // 2. 周期基础历法气场（严格零均值）
  let calDelta = 0;
  if (scope === 'daily') {
    if (dutyProfile) {
      const dutyScore = DAY_OFFICER_ZERO_SCORE[officerClean] ?? dutyProfile.impact;
      calDelta += dutyScore;
      pushDimPolar(dutyProfile.dims, 0.9);
      for (const [k, delta] of Object.entries(dutyProfile.dims) as Array<[DimId, number]>) {
        addDimReason(k, Math.abs(delta) + 1, dutyProfile.plainNote, dutyProfile.suitable[0]);
      }
      keywords.add(`${calendar.dayOfficer}日·${dutyProfile.keyword}`);
      factors.push({
        label: `建除「${calendar.dayOfficer}」值日`,
        category: 'almanac',
        impact: dutyScore,
        sentiment: dutyScore > 0 ? 'positive' : dutyScore < 0 ? 'caution' : 'neutral',
        detail: dutyProfile.detail,
      });
    }

    const twelveScore = TWELVE_STAR_ZERO_SCORE[calendar.twelveStar] ?? 0;
    calDelta += twelveScore;
    if (HUANGDAO_STARS.has(calendar.twelveStar)) {
      pushDimPolar({ decision: 2.5, relationship: 1.5 }, 0.7);
      addDimReason('decision', 2, '外界配合度较高，日常沟通与见人办事更容易顺手', '关键沟通安排在白天');
      factors.push({
        label: `十二值神「${calendar.twelveStar}」黄道`,
        category: 'almanac',
        impact: twelveScore,
        sentiment: 'positive',
        detail: '黄道值日气场通达，沟通接洽与出门办事更易顺手。',
      });
    } else if (HEIDAO_STARS.has(calendar.twelveStar)) {
      pushDimPolar({ health: -2.5, decision: -2.0 }, 0.7);
      addDimReason('health', 2, '杂事和情绪摩擦易偏多，重在留足缓冲', '留足休息缓冲');
      factors.push({
        label: `十二值神「${calendar.twelveStar}」黑道`,
        category: 'almanac',
        impact: twelveScore,
        sentiment: 'caution',
        detail: '黑道值日主琐事偏多，重在留足缓冲、减少情绪摩擦。',
      });
    }

    if (calendar.twentyEightStarLuck === '吉') {
      calDelta += 1.8;
      pushDimPolar({ career: 2.0, health: 1.0 }, 0.6);
      factors.push({
        label: `星宿「${calendar.twentyEightStar}宿」吉度`,
        category: 'almanac',
        impact: 1.8,
        sentiment: 'positive',
        detail: `二十八宿「${calendar.twentyEightStar}宿」值日偏吉，日常出行与推进事务较平顺。`,
      });
    } else if (calendar.twentyEightStarLuck === '凶') {
      calDelta -= 2.1;
      pushDimPolar({ decision: -1.5, health: -1.5 }, 0.6);
      factors.push({
        label: `星宿「${calendar.twentyEightStar}宿」提醒`,
        category: 'almanac',
        impact: -2.1,
        sentiment: 'neutral',
        detail: `「${calendar.twentyEightStar}宿」值日，重大开工或远行宜提前核对天气与行程细节。`,
      });
    }

    const goodGodCount = calendar.goodGods?.length ?? 0;
    const goodGodNet = clampRange((goodGodCount - 1.56) * 1.2, -2.5, 3.8);
    calDelta += goodGodNet;
    if (goodGodCount >= 3) {
      pushDimPolar({ wealth: 2.0, relationship: 1.5 }, 0.65);
      factors.push({
        label: `吉神聚会（${calendar.goodGods!.slice(0, 3).join('、')}）`,
        category: 'almanac',
        impact: Math.round(goodGodNet * 10) / 10,
        sentiment: 'positive',
        detail: '正统吉神照临，做事较易遇顺风助力或良性沟通。',
      });
    }

    const dayBranch = calendar.ganzhi.day[1] ?? '子';
    const monthBranch = calendar.ganzhi.month[1] ?? '寅';
    const dmRel = scoreDayMonthBranchRelation(dayBranch, monthBranch);
    calDelta += dmRel.delta;
    if (dmRel.relationLabel) {
      factors.push({
        label: `岁时月建「${dmRel.relationLabel}」`,
        category: 'almanac',
        impact: dmRel.delta,
        sentiment: dmRel.delta > 0 ? 'positive' : 'caution',
        detail:
          dmRel.delta > 0
            ? '日支与当月节令地支相合相助，顺势推进更容易拿结果。'
            : '日支受月令相冲（月破气机），重大签约与变轨宜缓行。',
      });
    }

    calDelta += scorePillarFlow(calendar.ganzhi.day, 1.0);
    calDelta += scoreNayinRelation(calendar.ganzhi.day, calendar.ganzhi.month, 0.9);

    calDelta += TABOO_MEAN_OFFSET;
    const tabooGods = calendar.gods.filter((g) => g.luck === '凶' && Object.hasOwn(TABOO_PENALTY, g.name));
    if (tabooGods.length > 0) {
      const penalty = Math.max(
        -7.5,
        tabooGods.reduce((sum, g) => sum + (TABOO_PENALTY[g.name] ?? -2.0), 0),
      );
      calDelta += penalty;
      pushDimPolar({ decision: -5, wealth: -3, health: -1 }, 0.85);
      addDimReason('decision', 6, '今天外部阻力与变数偏多，重要签约和大额花销尽量往后放', '先做内部准备，不急着落锤');
      factors.push({
        label: `民俗神煞提示（${tabooGods.map((g) => g.name).join('、')}）`,
        category: 'almanac',
        impact: penalty,
        sentiment: 'caution',
        detail: '传统择日避忌临日，重大签约、大额支出或搬迁事宜建议谨慎或延后。',
      });
    }

    totalDelta += calDelta;
    activeSigmas.push(6.2);
  } else if (scope === 'monthly') {
    const monthCal = scoreMonthVsYearGanZhi(calendar.ganzhi.month, calendar.ganzhi.year);
    calDelta += monthCal.delta * 0.55;
    if (monthCal.tags.length > 0) {
      factors.push({
        label: `流月气机「${monthCal.tags[0]}」`,
        category: 'almanac',
        impact: Math.round(monthCal.delta * 0.55 * 10) / 10,
        sentiment: monthCal.delta >= 0 ? 'positive' : 'caution',
        detail:
          monthCal.delta >= 0
            ? '流月干支与岁君顺生相合，整体气候助推节奏。'
            : '流月与太岁存在刑冲克战，重要计划宜分步落实。',
      });
    }

    if (monthlyDays?.length) {
      const goodCount = monthlyDays.filter((d) => d.rating === '优选').length;
      const cautionCount = monthlyDays.filter((d) => d.rating === '慎用').length;
      const ratioDelta = clampRange((goodCount - cautionCount - 1.0) * 0.45, -2.6, 2.6);
      calDelta += ratioDelta;
      if (goodCount >= 7) {
        pushDimPolar({ decision: 3, career: 2 }, 0.75);
        addDimReason('decision', 4, `本月共有 ${goodCount} 个优选窗口，重要安排很充裕`, '挑优选日集中推进大事');
        factors.push({
          label: `本月优选日充足（${goodCount} 天）`,
          category: 'almanac',
          impact: Math.round(Math.max(1, ratioDelta) * 10) / 10,
          sentiment: 'positive',
          detail: `全月共 ${monthlyDays.length} 天中占 ${goodCount} 个优选日，关键事务可挑优选日集中落地。`,
        });
      } else if (cautionCount >= 6) {
        pushDimPolar({ decision: -3, health: -2 }, 0.75);
        addDimReason('decision', 4, `本月有 ${cautionCount} 个慎用留意日，重大决策注意错峰`, '避开慎用日签重要合同');
        factors.push({
          label: `本月慎用留意日偏多（${cautionCount} 天）`,
          category: 'almanac',
          impact: Math.round(Math.min(-1, ratioDelta) * 10) / 10,
          sentiment: 'caution',
          detail: `全月共有 ${cautionCount} 天存在冲克或避忌信号，重要安排建议对照下方月历错峰。`,
        });
      } else {
        factors.push({
          label: `本月吉凶分布均衡（优选 ${goodCount} 天 · 慎用 ${cautionCount} 天）`,
          category: 'almanac',
          impact: Math.round(ratioDelta * 10) / 10,
          sentiment: 'neutral',
          detail: `全月共 ${monthlyDays.length} 天，吉日与留意日错落分布，按常规节奏推进并挑优选日办大事即可。`,
        });
      }
    }

    totalDelta += calDelta;
    activeSigmas.push(4.8);
  } else {
    calDelta += scorePillarFlow(calendar.ganzhi.year, 1.3);
    calDelta += scoreYearlyNayinHarmony(calendar.ganzhi.year);

    if (yearlyMonths?.length) {
      const strongCount = yearlyMonths.filter((m) => m.trend === '旺').length;
      const cautionCount = yearlyMonths.filter((m) => m.trend === '谨').length;
      const monthBal = clampRange((strongCount - cautionCount) * 0.5, -2.5, 2.5);
      calDelta += monthBal;
      if (strongCount >= 4) {
        pushDimPolar({ career: 2.5, wealth: 2.5 }, 0.75);
        addDimReason('career', 4, `全年共有 ${strongCount} 个发力旺月，主线推进窗口宽裕`, '在旺月提前布局核心目标');
        factors.push({
          label: `全年旺月较多（${strongCount} 个月）`,
          category: 'bazi',
          impact: Math.round(Math.max(1, monthBal) * 10) / 10,
          sentiment: 'positive',
          detail: `十二流月中共有 ${strongCount} 个月趋势偏旺，推进主线计划的窗口期较为充裕。`,
        });
      } else if (cautionCount >= 4) {
        pushDimPolar({ decision: -2.5, health: -2.0 }, 0.75);
        addDimReason('decision', 4, `全年有 ${cautionCount} 个波动转折月，宜留出预案缓冲`, '重在分阶段落袋');
        factors.push({
          label: `全年波动转折月较多（${cautionCount} 个月）`,
          category: 'bazi',
          impact: Math.round(Math.min(-1, monthBal) * 10) / 10,
          sentiment: 'caution',
          detail: `十二流月中共有 ${cautionCount} 个月提示谨慎，全年宜分阶段稳步推进、预留缓冲。`,
        });
      } else {
        factors.push({
          label: `全年流月分布均衡（旺 ${strongCount} 月 · 谨 ${cautionCount} 月）`,
          category: 'bazi',
          impact: Math.round(monthBal * 10) / 10,
          sentiment: 'neutral',
          detail: '十二流月强弱交替平和，顺势在旺月发力、谨月蓄力调整即可。',
        });
      }
    }

    totalDelta += calDelta;
    activeSigmas.push(4.0);
  }

  // 干支五行天然五维极化（保证任意模式/周期都有明确生活侧重）
  const activeGzForPolar =
    scope === 'daily' ? calendar.ganzhi.day : scope === 'monthly' ? calendar.ganzhi.month : calendar.ganzhi.year;
  const activeBranchEl = getBranchWuxing(activeGzForPolar[1] ?? '子');
  const activeStemEl = getStemWuxing(activeGzForPolar[0] ?? '甲');
  const elDimMap: Record<string, DimId> = {
    木: 'career',
    火: 'relationship',
    土: 'wealth',
    金: 'decision',
    水: 'health',
  };
  pushDimPolar({ [elDimMap[activeBranchEl] ?? 'career']: 3.0 }, 1.0);
  pushDimPolar({ [elDimMap[activeStemEl] ?? 'decision']: 2.0 }, 1.0);

  // 3. 五运六气（年运背景 + 月运当步气）
  if (scope === 'yearly' && wuyunSummary) {
    const wyDelta = wuyunRelation ? (WUYUN_ANNUAL_ZERO[wuyunRelation] ?? 0) : 0;
    const wySentiment: 'positive' | 'neutral' | 'caution' =
      wyDelta > 0 ? 'positive' : wyDelta < 0 ? 'caution' : 'neutral';
    totalDelta += wyDelta;
    if (wyDelta !== 0) {
      pushDimPolar({ health: wyDelta > 0 ? 3 : -3, career: wyDelta > 0 ? 1 : -1 }, 0.8);
    }
    factors.push({
      label: `年度五运六气${wuyunRelation ? `（${wuyunRelation}）` : '节律'}`,
      category: 'wuyun',
      impact: wyDelta,
      sentiment: wySentiment,
      detail: wuyunSummary,
    });
    activeSigmas.push(3.0);
  } else if (scope === 'monthly' && wuyunMonthStepKind) {
    const wyStepDelta = WUYUN_STEP_ZERO_SCORE[wuyunMonthStepKind] ?? 0;
    totalDelta += wyStepDelta;
    if (wyStepDelta !== 0) {
      pushDimPolar({ health: wyStepDelta > 0 ? 2.5 : -2.5 }, 0.8);
      factors.push({
        label: `当月五运六气「${wuyunMonthStepKind}」`,
        category: 'wuyun',
        impact: wyStepDelta,
        sentiment: wyStepDelta > 0 ? 'positive' : 'caution',
        detail:
          wyStepDelta > 0
            ? '当月节气主客气顺承相生，身心精力与大环境节律配合度较高。'
            : '当月节气客主气略有相克起伏，注意作息调养与防燥防乏。',
      });
    }
    activeSigmas.push(2.5);
  }

  // 4. 个人八字流运分析（条件去偏 + 宏观软限幅 + 十神/宫位/长生/旬空/神煞）
  let personalHeadline: string | undefined;
  let activeTenGodTone: MatchTone = 'neutral';
  if (bazi) {
    const isUnknownHour = !isValidTwoCharGanZhi(bazi.natalPillars?.hour);
    const activePillar =
      scope === 'daily'
        ? bazi.flowDayGanZhi
        : scope === 'monthly'
          ? bazi.flowMonthGanZhi
          : bazi.flowYearGanZhi;
    const activeTenGod =
      scope === 'daily'
        ? bazi.flowTenGods.day
        : scope === 'monthly'
          ? bazi.flowTenGods.month
          : bazi.flowTenGods.year;
    const scopeName = scope === 'daily' ? '流日' : scope === 'monthly' ? '流月' : '流年';

    let baziDelta = 0;

    const wx = scoreBaziWuxingDebiased(activePillar, bazi.favorableWuxing, bazi.unfavorableWuxing);
    baziDelta += wx.delta;
    if (Math.abs(wx.delta) >= 0.4) {
      const pos = wx.delta > 0;
      const stemEl = getStemWuxing(activePillar[0] ?? '甲');
      const branchEl = getBranchWuxing(activePillar[1] ?? '子');
      if (pos) {
        pushDimPolar({ wealth: 2, health: 3, decision: 3 }, 0.85);
        keywords.add('喜用助力');
        addDimReason('health', 4, '今天整个人精力恢复比较快，心态顺畅', '保持规律饮食作息即可');
      } else {
        pushDimPolar({ health: -3, decision: -2.5 }, 0.85);
        keywords.add('逆势蓄力');
        addDimReason('health', 4, '今天身体容易觉得累或心浮气躁，别硬撑', '避免高负荷连轴转');
        addDimReason('decision', 4, '顺风度偏低，重要决策忌凭情绪硬推', '多核对一层再定');
      }
      factors.push({
        label: `${scopeName}「${activePillar}」五行${pos ? '契合喜用' : '触及忌神'}`,
        category: 'bazi',
        impact: Math.round(wx.delta * 10) / 10,
        sentiment: pos ? 'positive' : 'caution',
        detail: `${scopeName}天干属${stemEl}、地支属${branchEl}，对照日主「${bazi.dayMaster}${bazi.dayMasterElement}」（喜${bazi.favorableWuxing.join('、') || '调候平衡'}），${pos ? '能量顺畅加分' : '宜稳扎稳打、避免强求'}。`,
      });
    }

    const tgProfile = TEN_GOD_PROFILES[activeTenGod];
    if (tgProfile) {
      const toneKey: MatchTone = wx.stemTone !== 'neutral' ? wx.stemTone : wx.overallTone;
      activeTenGodTone = toneKey;
      const tgScore = scoreTenGodWithTone(activeTenGod, toneKey);
      const picked = tgProfile[toneKey];
      baziDelta += tgScore;
      personalHeadline = picked.headline;
      pushDimPolar(picked.dims, 1.0);
      for (const [k, delta] of Object.entries(picked.dims) as Array<[DimId, number]>) {
        addDimReason(k, Math.abs(delta) + 4, picked.detail, picked.tip);
      }
      keywords.add(`${activeTenGod}·${picked.tag}`);
      factors.push({
        label: `${scopeName}十神「${activeTenGod}」${toneKey === 'fav' ? '得用' : toneKey === 'unfav' ? '偏耗' : '主事'}`,
        category: 'bazi',
        impact: tgScore,
        sentiment: tgScore >= 1.5 ? 'positive' : tgScore <= -1.5 ? 'caution' : 'neutral',
        detail: picked.detail,
      });
    }

    const hits = bazi.pillarHits ?? [];
    for (const hit of hits) {
      if (hit.kind === 'clash') {
        const isCoreLayer = hit.layer === 'day' || hit.layer === 'month';
        const clashPenalty = wx.branchTone === 'unfav' ? -1.4 : isCoreLayer ? -3.8 : -2.8;
        baziDelta += clashPenalty;
        if (hit.layer === 'day') {
          pushDimPolar({ relationship: -5.5, health: -3.5 }, 1.0);
          addDimReason('relationship', 7, '伴侣沟通或自身情绪易有急躁摩擦', '遇分歧先冷处理 15 分钟');
          addDimReason('health', 5, '情绪起伏易影响睡眠与心神平稳', '今晚提早放下手机休息');
        } else if (hit.layer === 'month') {
          pushDimPolar({ career: -5.0, decision: -3.0 }, 1.0);
          addDimReason('career', 6, '工作流程或同事配合易生临时变动', '日程预留机动时间');
        } else if (hit.layer === 'year') {
          pushDimPolar({ decision: -4.0 }, 0.9);
          addDimReason('decision', 5, '外出行程或外部安排易生变量', '出门前复核时间与路线');
        } else {
          pushDimPolar({ wealth: -3.5 }, 0.9);
          addDimReason('wealth', 4, '交付收尾或计划外开支易增多', '核清预算与交付截止点');
        }
        keywords.add(`冲${hit.pillarLabel}`);
        factors.push({
          label: hit.detail,
          category: 'bazi',
          impact: clashPenalty,
          sentiment: 'caution',
          detail: `${hit.pillarLabel}受冲主变动感增强，涉及该领域事宜宜多核对、少硬碰。`,
        });
      } else if (hit.kind === 'harmony' || hit.kind === 'stem-he') {
        const harmBonus = wx.overallTone === 'fav' ? 3.0 : wx.overallTone === 'unfav' ? 1.5 : 2.4;
        baziDelta += harmBonus;
        if (hit.layer === 'day') {
          pushDimPolar({ relationship: 5.5, decision: 2.5 }, 1.0);
          addDimReason('relationship', 6, '感情亲和与谈合作默契度明显提升', '约见重要的人更容易谈拢');
        } else if (hit.layer === 'month') {
          pushDimPolar({ career: 5.0 }, 1.0);
          addDimReason('career', 5, '职场协作顺畅、易获同僚或平台接应', '主动对齐关键项目需求');
        } else {
          pushDimPolar({ wealth: 3.0, decision: 2.5 }, 0.9);
          addDimReason('wealth', 4, '资源对接较顺', '顺势推进合作磋商');
        }
        keywords.add(`合${hit.pillarLabel}`);
        factors.push({
          label: hit.detail,
          category: 'bazi',
          impact: harmBonus,
          sentiment: 'positive',
          detail: '相合主牵线搭桥与缓冲化解，有利于沟通破冰与协作落实。',
        });
      } else if (hit.kind === 'fuyin') {
        baziDelta -= 1.2;
        pushDimPolar({ decision: -2.5 }, 0.8);
        addDimReason('decision', 4, '容易在同类问题上原地打转或反复确认', '适合复盘旧事，不宜盲目开新局');
      } else if (hit.kind === 'punish' || hit.kind === 'harm') {
        baziDelta -= 1.8;
        if (hit.layer === 'day' || hit.layer === 'month') {
          pushDimPolar({ relationship: -3.5 }, 0.85);
          addDimReason('relationship', 4, '易因小细节憋闷或生暗气', '有话直说别闷在心里猜');
        }
      }
    }

    if (hits.length === 0 && bazi.interactions.length > 0) {
      const clashHits = bazi.interactions.filter((item) => /冲|刑|害/.test(item));
      const harmonyHits = bazi.interactions.filter((item) => /合|会/.test(item) && !/冲/.test(item));
      if (harmonyHits.length > 0) {
        const delta = Math.min(4.5, harmonyHits.length * 2.4);
        baziDelta += delta;
        pushDimPolar({ relationship: 3.5, decision: 2.5 }, 0.9);
        keywords.add('干支相合');
        factors.push({
          label: `命局触发相合（${harmonyHits.length}处）`,
          category: 'bazi',
          impact: delta,
          sentiment: 'positive',
          detail: `${harmonyHits.slice(0, 2).join('；')}，主合作沟通与人际协调相对顺畅。`,
        });
      }
      if (clashHits.length > 0) {
        const delta = -Math.min(6.0, clashHits.length * 2.8);
        baziDelta += delta;
        pushDimPolar({
          relationship: clashHits.some((h) => h.includes('日柱') || h.includes('夫妻')) ? -4.5 : -1.5,
          health: -2.5,
          decision: -2.5,
        });
        keywords.add('防变动冲克');
        factors.push({
          label: `命局触发刑冲（${clashHits.length}处）`,
          category: 'bazi',
          impact: delta,
          sentiment: 'caution',
          detail: `${clashHits.slice(0, 2).join('；')}，变动感增强，重要决定建议多核对一遍。`,
        });
      }
    }

    if (bazi.activeChangSheng) {
      const csDelta = CHANGSHENG_ZERO_SCORE[bazi.activeChangSheng] ?? 0;
      baziDelta += csDelta;
      if (csDelta >= 1.5) {
        pushDimPolar({ health: 3.5, career: 1.5 }, 0.85);
        addDimReason('health', 4, '自身精气神与抗压恢复较好', '可安排适度锻炼或攻坚');
      } else if (csDelta <= -1.2) {
        pushDimPolar({ health: -3.5, career: -1.0 }, 0.85);
        addDimReason('health', 4, '体力偏倦怠或情绪容易犯沉', '留足午休与晚间睡眠');
      }
    }

    if (bazi.isKongWang) {
      baziDelta -= 1.8;
      pushDimPolar({ decision: -3.0, wealth: -2.0 }, 0.85);
      addDimReason('decision', 4, '表面机会多但实际兑现偏慢', '适合规划调研，忌急着下重注');
      factors.push({
        label: `${scopeName}落入日柱旬空`,
        category: 'bazi',
        impact: -1.8,
        sentiment: 'caution',
        detail: '旬空主虚实落差，适合构思、调研或做轻试水，重要承诺需见实锤再定。',
      });
    } else {
      baziDelta += 0.33;
    }

    // 宏观背景软限幅（防止弱大运/忌神流年把日运与月运死死压扁）
    const monthWx = scoreBaziWuxingDebiased(bazi.flowMonthGanZhi, bazi.favorableWuxing, bazi.unfavorableWuxing).delta;
    const yearWx = scoreBaziWuxingDebiased(bazi.flowYearGanZhi, bazi.favorableWuxing, bazi.unfavorableWuxing).delta;
    const dayunWx = bazi.dayunGanZhi
      ? scoreBaziWuxingDebiased(bazi.dayunGanZhi, bazi.favorableWuxing, bazi.unfavorableWuxing).delta
      : 0;

    let macroRaw = 0;
    let macroCap = 4.2;
    if (scope === 'daily') {
      macroRaw = monthWx * 0.55 + yearWx * 0.3 + dayunWx * 0.15;
      macroCap = 4.2;
    } else if (scope === 'monthly') {
      macroRaw = yearWx * 0.65 + dayunWx * 0.35;
      macroCap = 4.5;
    } else {
      macroRaw = dayunWx;
      macroCap = 4.0;
    }
    const macroEnvelope = macroCap * Math.tanh(macroRaw / 5.5);
    baziDelta += macroEnvelope;

    if (scope !== 'yearly' && Math.abs(yearWx) >= 0.8) {
      factors.push({
        label: `流年「${bazi.flowYearGanZhi}」底盘气场`,
        category: 'bazi',
        impact: Math.round(macroEnvelope * 10) / 10,
        sentiment: yearWx > 0 ? 'positive' : 'caution',
        detail: `当前流年十神「${bazi.flowTenGods.year}」为阶段底色，${yearWx > 0 ? '托底有力' : '大环境消耗偏高，凡事预留缓冲'}。`,
      });
    } else if (scope === 'yearly' && bazi.dayunGanZhi && Math.abs(dayunWx) >= 0.8) {
      factors.push({
        label: `大运「${bazi.dayunGanZhi}」背景匹配`,
        category: 'bazi',
        impact: Math.round(macroEnvelope * 10) / 10,
        sentiment: dayunWx > 0 ? 'positive' : 'caution',
        detail: dayunWx > 0 ? '所在大运五行契合喜用，长期托底较稳。' : '所在大运偏离喜用，适合稳守节奏、精打细算。',
      });
    }

    let shenshaScore = 0;
    const goodShensha = bazi.shenshaHits.filter((s) => /天乙贵人|文昌|禄神|天德|月德|将星|太极/.test(s));
    if (goodShensha.length > 0) {
      const gBonus = Math.min(3.5, goodShensha.length * 1.1);
      shenshaScore += gBonus;
      pushDimPolar({ decision: 2.5, career: 2.0 }, 0.8);
      keywords.add(goodShensha[0]!);
      addDimReason('career', 4, '遇卡点易得前辈或贵人指点', '不懂就问更容易拿到关键帮助');
      factors.push({
        label: `岁运逢吉神（${goodShensha.slice(0, 2).join('、')}）`,
        category: 'bazi',
        impact: Math.round(gBonus * 10) / 10,
        sentiment: 'positive',
        detail: '遇事较易得贵人提醒、前辈助力或临门转机。',
      });
    }
    if (bazi.shenshaHits.some((s) => /驿马/.test(s))) {
      shenshaScore += 0.4;
      pushDimPolar({ career: 2.0, health: -2.0, decision: 1.0 }, 0.8);
      addDimReason('health', 3, '适合出门跑动、出差拜访或更换环境换思路', '外出注意核对交通衔接');
    }
    if (bazi.shenshaHits.some((s) => /桃花|红鸾|天喜|咸池/.test(s))) {
      shenshaScore += 1.0;
      pushDimPolar({ relationship: 4.5, decision: -1.5 }, 0.9);
      addDimReason('relationship', 4, '人缘社交磁力增强，利于约见朋友、破冰互动', '保持真诚分寸即可');
    }
    if (bazi.shenshaHits.some((s) => /华盖/.test(s))) {
      pushDimPolar({ decision: 2.5, career: 1.5, relationship: -2.0 }, 0.85);
      addDimReason('career', 3, '极适合独自搞研究、写方案或专研技艺', '给自己留一段独处专注时间');
    }
    if (bazi.shenshaHits.some((s) => /羊刃|劫煞|血刃/.test(s))) {
      shenshaScore -= 2.2;
      pushDimPolar({ health: -4.0, relationship: -1.5 }, 0.9);
      addDimReason('health', 4, '忌开快车、急躁动手或剧烈磕碰', '行动放稳半拍');
    }
    if (bazi.shenshaHits.length > 0) {
      baziDelta += clampRange(shenshaScore - 2.4, -4.5, 4.5);
    }

    if (isUnknownHour) {
      baziDelta *= 1.1;
      activeSigmas.push(scope === 'daily' ? 5.4 : scope === 'monthly' ? 4.6 : 4.2);
    } else {
      activeSigmas.push(scope === 'daily' ? 6.8 : scope === 'monthly' ? 5.8 : 5.2);
    }
    totalDelta += baziDelta;
  }

  // 5. 紫微流运叠宫 + 四化零均值质量 + 跨层共振
  if (ziwei) {
    const activePalace =
      scope === 'daily'
        ? ziwei.dailyPalace
        : scope === 'monthly'
          ? ziwei.monthlyPalace
          : ziwei.yearlyPalace;
    const activeMutagens =
      scope === 'daily'
        ? ziwei.dailyMutagens
        : scope === 'monthly'
          ? ziwei.monthlyMutagens
          : ziwei.yearlyMutagens;
    const scopeName = scope === 'daily' ? '流日' : scope === 'monthly' ? '流月' : '流年';

    const parentLuPalaces = new Set<string>([
      ...(scope === 'daily'
        ? ziwei.monthlyMutagens.filter((m) => m.mutagen === '禄' || m.mutagen === '权').map((m) => m.targetPalace.replace(/宫$/u, ''))
        : []),
      ...(scope !== 'yearly'
        ? ziwei.yearlyMutagens.filter((m) => m.mutagen === '禄' || m.mutagen === '权').map((m) => m.targetPalace.replace(/宫$/u, ''))
        : []),
    ]);
    const parentJiPalaces = new Set<string>([
      ...(scope === 'daily' ? ziwei.monthlyMutagens.filter((m) => m.mutagen === '忌').map((m) => m.targetPalace.replace(/宫$/u, '')) : []),
      ...(scope !== 'yearly' ? ziwei.yearlyMutagens.filter((m) => m.mutagen === '忌').map((m) => m.targetPalace.replace(/宫$/u, '')) : []),
    ]);

    const zwRes = scoreZiweiLayerZeroMean({
      activePalace,
      mutagens: activeMutagens,
      parentLuPalaces,
      parentJiPalaces,
    });
    totalDelta += zwRes.delta;
    activeSigmas.push(scope === 'daily' ? 4.2 : scope === 'monthly' ? 3.8 : 3.5);

    if (activePalace) {
      const palaceInfo = ZIWEI_PALACE_DIM[activePalace];
      if (palaceInfo) {
        pushDimPolar({ [palaceInfo.dim]: 2.5 }, 0.85);
        addDimReason(palaceInfo.dim, 3, `生活重心集中在${palaceInfo.scene}`, `优先打理好${palaceInfo.scene}`);
      }
      factors.push({
        label: `紫微${scopeName}叠入本命「${activePalace}宫」`,
        category: 'ziwei',
        impact: zwRes.palaceScore,
        sentiment: zwRes.palaceScore > 0 ? 'positive' : zwRes.palaceScore < 0 ? 'caution' : 'neutral',
        detail: palaceInfo ? `当前阶段精力与事件主要围绕「${palaceInfo.scene}」展开。` : `流运宫位锚定在本命${activePalace}宫。`,
      });
    }

    for (const m of zwRes.mutagenDetails) {
      const palaceMeta = ZIWEI_PALACE_DIM[m.targetPalace];
      const dimKey = palaceMeta?.dim;
      const sceneName = palaceMeta?.scene ?? `${m.targetPalace}事务`;
      if (m.mutagen === '禄') {
        if (dimKey) {
          pushDimPolar({ [dimKey]: 4.5, wealth: 2.0 }, 0.9);
          addDimReason(dimKey, 6, `${sceneName}机会与收获感明显上升`, `趁势推进${sceneName}`);
        }
        keywords.add(`化禄入${m.targetPalace}`);
        factors.push({
          label: `紫微${scopeName}${m.star}化禄入「${m.targetPalace}宫」${m.isResonanceLu ? '·叠禄' : ''}`,
          category: 'ziwei',
          impact: Math.round(m.impact * 10) / 10,
          sentiment: m.impact >= 0 ? 'positive' : 'neutral',
          detail: `资源与顺遂感落入本命${m.targetPalace}宫（${sceneName}），相关事务机会较多。`,
        });
      } else if (m.mutagen === '权') {
        if (dimKey) {
          pushDimPolar({ [dimKey]: 3.5 }, 0.85);
          addDimReason(dimKey, 5, `对${sceneName}的掌控感与推动力增强`, '主动扛起主导权');
        }
        factors.push({
          label: `紫微${scopeName}${m.star}化权入「${m.targetPalace}宫」`,
          category: 'ziwei',
          impact: Math.round(m.impact * 10) / 10,
          sentiment: m.impact > 0 ? 'positive' : m.impact < 0 ? 'caution' : 'neutral',
          detail: `掌控感与推动力集中于本命${m.targetPalace}宫，适合主动担当、避免态度过硬。`,
        });
      } else if (m.mutagen === '科') {
        if (dimKey) {
          pushDimPolar({ [dimKey]: 2.5, decision: 2.0 }, 0.8);
          addDimReason(dimKey, 4, `${sceneName}利于梳理规范与赢得口碑`, '适合书面沟通或公开表达');
        }
        factors.push({
          label: `紫微${scopeName}${m.star}化科入「${m.targetPalace}宫」`,
          category: 'ziwei',
          impact: Math.round(m.impact * 10) / 10,
          sentiment: m.impact > 0 ? 'positive' : m.impact < 0 ? 'caution' : 'neutral',
          detail: `利于名声口碑、文书梳理与贵人点拨（本命${m.targetPalace}宫）。`,
        });
      } else if (m.mutagen === '忌') {
        const targetDim = dimKey ?? 'decision';
        pushDimPolar({ [targetDim]: m.isResonanceJi ? -6.5 : -4.5 }, 1.0);
        addDimReason(
          targetDim,
          m.isResonanceJi ? 8 : 6,
          `${sceneName}容易反复卡顿或过度纠结`,
          `给${sceneName}多留缓冲与备选方案`,
        );
        keywords.add(`留意${m.targetPalace}宫`);
        factors.push({
          label: `紫微${scopeName}${m.star}化忌入「${m.targetPalace}宫」${m.isResonanceJi ? '·叠忌' : ''}`,
          category: 'ziwei',
          impact: Math.round(m.impact * 10) / 10,
          sentiment: m.impact < 0 ? 'caution' : 'neutral',
          detail: `本命${m.targetPalace}宫（${sceneName}）易有牵绊、反复或过度执着，宜提前留白化解。`,
        });
      }
    }
  }

  // 6. 西洋星盘行运相位（按紧密度强度加权）
  if (astrolabe && astrolabe.topAspects.length > 0) {
    let astroDelta = 0;
    for (const asp of astrolabe.topAspects) {
      const s = clampRange((asp.strength ?? 50) / 100, 0.1, 1);
      if (asp.aspectLabel === '拱相') astroDelta += 2.8 * s;
      else if (asp.aspectLabel === '六合') astroDelta += 2.0 * s;
      else if (asp.aspectLabel === '合相') {
        const isBenefic = /木星|金星|太阳|月亮/.test(asp.movingName);
        const isMalefic = /土星|火星|天王|海王|冥王/.test(asp.movingName);
        astroDelta += (isBenefic ? 1.8 : isMalefic ? -1.4 : 0.5) * s;
      } else if (asp.aspectLabel === '刑相') astroDelta -= 3.2 * s;
      else if (asp.aspectLabel === '冲相') astroDelta -= 3.6 * s;
    }
    totalDelta += astroDelta;
    activeSigmas.push(scope === 'daily' ? 3.0 : scope === 'monthly' ? 2.8 : 2.5);

    const harmonious = astrolabe.topAspects.filter((a) => ['拱相', '六合', '合相'].includes(a.aspectLabel));
    const challenging = astrolabe.topAspects.filter((a) => ['刑相', '冲相'].includes(a.aspectLabel));
    if (harmonious.length > 0) {
      const top = harmonious[0]!;
      const mapped = mapAstroPlanetToDim(top.movingName);
      pushDimPolar({ [mapped.dim]: 3.0 }, 0.85);
      addDimReason(mapped.dim, 4, `${mapped.topic}节奏对齐、推进更省力`);
      factors.push({
        label: `行运${top.movingName}${top.aspectLabel}本命${top.natalName}`,
        category: 'astrolabe',
        impact: Math.round(2.4 * ((top.strength ?? 60) / 100) * 10) / 10,
        sentiment: 'positive',
        detail: `星盘在「${mapped.topic}」形成和谐共振（紧密度 ${Math.round(top.strength)}%），心境与节奏更易对齐。`,
      });
    }
    if (challenging.length > 0) {
      const top = challenging[0]!;
      const mapped = mapAstroPlanetToDim(top.movingName);
      pushDimPolar({ [mapped.dim]: -3.0 }, 0.85);
      addDimReason(mapped.dim, 4, `${mapped.topic}存在拉扯张力，宜放平心态`, '保持弹性少钻牛角尖');
      factors.push({
        label: `行运${top.movingName}${top.aspectLabel}本命${top.natalName}`,
        category: 'astrolabe',
        impact: -Math.round(3.0 * ((top.strength ?? 60) / 100) * 10) / 10,
        sentiment: 'caution',
        detail: `星盘在「${mapped.topic}」存在张力相位（紧密度 ${Math.round(top.strength)}%），提示该议题需多一分耐心。`,
      });
    }
  }

  const solarTermCare = SOLAR_TERM_CARE[calendar.solarTerm];
  if (scope === 'daily' && solarTermCare) {
    addDimReason('health', 1, `${calendar.solarTerm}节令：${solarTermCare}`, solarTermCare);
  }

  if (keywords.size < 2) {
    if (scope === 'yearly') {
      keywords.add(`${calendar.ganzhi.year}年`);
      if (wuyunRelation) keywords.add(`运气${wuyunRelation}`);
      keywords.add(calendar.nayin.year);
    } else if (scope === 'monthly') {
      keywords.add(`${calendar.ganzhi.month}月`);
      keywords.add(calendar.solarTerm);
    } else {
      if (dutyProfile) keywords.add(`${calendar.dayOfficer}日·${dutyProfile.keyword}`);
      keywords.add(calendar.twelveStar);
      keywords.add(`${calendar.ganzhi.day}日`);
    }
  }

  // 7. 跨模式标准差归一化 + 非对称映射产出总分（总分先行，不再被 avgDim 稀释）
  const effectiveScale = computeEffectiveScale(activeSigmas, SCOPE_RHO[scope]);
  const zScore = totalDelta / effectiveScale;
  const overallScore = mapZScoreToScore(zScore, scope);
  const overallTier = toTier(overallScore);

  // 8. 五维正交分化 + 一致性护栏（保证单日极差 >= 14 且与总分逻辑协调）
  let polarMean = 0;
  for (const k of DIM_IDS) polarMean += dimPolar[k];
  polarMean /= 5;
  const deltas: Record<DimId, number> = {
    career: dimPolar.career - polarMean,
    wealth: dimPolar.wealth - polarMean,
    relationship: dimPolar.relationship - polarMean,
    health: dimPolar.health - polarMean,
    decision: dimPolar.decision - polarMean,
  };
  let sqSum = 0;
  for (const k of DIM_IDS) sqSum += deltas[k] * deltas[k];
  const sDelta = Math.sqrt(sqSum / 5);
  const effectiveDimScale = Math.max(sDelta * 1.15, bazi ? 4.2 : 3.0);

  const capUp = Math.min(96, overallScore < 62 ? Math.min(73, overallScore + 13) : overallScore + 14);
  const capDown = Math.max(36, overallScore >= 84 ? Math.max(68, overallScore - 14) : overallScore - 15);
  const calcDimScore = (id: DimId) => {
    const offset = 13.5 * Math.tanh(deltas[id] / effectiveDimScale);
    return Math.round(clampRange(overallScore + offset, capDown, capUp));
  };

  const rawDims: Array<{ id: DimId; label: string; score: number; fallbackSummary: (s: number) => string; fallbackTip: string }> = [
    {
      id: 'career',
      label: '事业学业',
      score: calcDimScore('career'),
      fallbackSummary: (s) =>
        s >= 78
          ? '推进条理清晰，适合攻克核心任务与对接重点项目'
          : s >= 63
            ? '按部就班交付既有工作，重要节点提前对齐进度'
            : '杂事或变量偏多，先抓一件最紧要的任务收口',
      fallbackTip: '先完成最核心的一件交付',
    },
    {
      id: 'wealth',
      label: '财富资源',
      score: calcDimScore('wealth'),
      fallbackSummary: (s) =>
        s >= 78
          ? '资源流动顺畅，利于谈合作回报、对账回款与规划收支'
          : s >= 63
            ? '正财平稳，日常花销按预算把控、大额决策先比较'
            : '易有计划外支出或竞争分流，守住现金流与合约细节',
      fallbackTip: '控制冲动开支，重要账目留凭据',
    },
    {
      id: 'relationship',
      label: '感情人际',
      score: calcDimScore('relationship'),
      fallbackSummary: (s) =>
        s >= 78
          ? '亲和度与默契较好，适合约见沟通、推进合作与破冰'
          : s >= 63
            ? '以真诚倾听为主，少在琐碎细节上较真'
            : '易因情绪急躁擦出摩擦，沟通前先稳住语气',
      fallbackTip: '先听清对方诉求再表达态度',
    },
    {
      id: 'health',
      label: '身心节律',
      score: calcDimScore('health'),
      fallbackSummary: (s) =>
        s >= 78
          ? '精气神在线，适合规律运动、专注工作与温和社交'
          : s >= 63
            ? '能量平稳，注意劳逸结合、别久坐熬夜'
            : '消耗感偏明显，优先保睡眠、减少高负荷连轴转',
      fallbackTip: solarTermCare || '保住睡眠时长与午间短休',
    },
    {
      id: 'decision',
      label: '决策行动',
      score: calcDimScore('decision'),
      fallbackSummary: (s) =>
        s >= 78
          ? '判断力与外部助力配合较好，适合拍板推进重要安排'
          : s >= 63
            ? '可按常规推进，重要承诺做好二次核对更稳妥'
            : '变数信号偏多，重大签约或跨步转向宜暂缓观望',
      fallbackTip: '大事多核对一遍条件再落锤',
    },
  ];

  const sortedForHighlight = [...rawDims].sort((a, b) => b.score - a.score);
  const topDimItem = sortedForHighlight[0];
  const lowDimItem = sortedForHighlight[sortedForHighlight.length - 1];
  const bestId = topDimItem && topDimItem.score >= 70 ? topDimItem.id : undefined;
  const watchId =
    lowDimItem &&
    lowDimItem.id !== bestId &&
    (lowDimItem.score < 66 || (topDimItem && topDimItem.score - lowDimItem.score >= 10 && lowDimItem.score < 72))
      ? lowDimItem.id
      : undefined;

  const dimensions: FortuneDimension[] = rawDims.map((item) => {
    const reasons = [...dimReasons[item.id]].sort((a, b) => b.weight - a.weight);
    const primaryReason = reasons[0];
    const summary = primaryReason
      ? `${primaryReason.text}${primaryReason.tip && !primaryReason.text.includes(primaryReason.tip) ? `；建议${primaryReason.tip}` : ''}。`
      : `${item.fallbackSummary(item.score)}。`;
    return {
      id: item.id,
      label: item.label,
      score: item.score,
      trend: toTrend(item.score),
      ...(item.id === bestId ? { highlight: 'best' as const } : item.id === watchId ? { highlight: 'watch' as const } : {}),
      actionTip: primaryReason?.tip || item.fallbackTip,
      summary,
    };
  });

  // 9. 现代宜忌与开运锚点
  const activeGz = scope === 'daily' ? calendar.ganzhi.day : scope === 'monthly' ? calendar.ganzhi.month : calendar.ganzhi.year;
  const activeTenGod = bazi
    ? scope === 'daily'
      ? bazi.flowTenGods.day
      : scope === 'monthly'
        ? bazi.flowTenGods.month
        : bazi.flowTenGods.year
    : null;
  const luckyWuxing = resolveDynamicLuckyWuxing(activeGz, bazi);
  const luckyCycleIdx = isValidTwoCharGanZhi(activeGz) ? getSixtyCycleIndex(activeGz) : 0;
  const luckyColors = buildDynamicLuckyColors(luckyWuxing, luckyCycleIdx, calendar.month, calendar.day);
  const luckyDirs = buildDynamicLuckyDirections({
    scope,
    luckyWuxing,
    cycleIdx: luckyCycleIdx,
    topDimId: topDimItem?.id,
    calendar,
    qimen,
  });
  const luckyNums = buildDynamicLuckyNums(luckyWuxing, activeGz);
  const luckyHours = hours
    ? [...hours]
        .filter((h) => h.rating === '吉')
        .sort((a, b) => {
          const aAwake = !a.range.startsWith('00:') && !a.range.startsWith('01:') && !a.range.startsWith('03:') && !a.range.startsWith('05:') && !a.range.startsWith('23:');
          const bAwake = !b.range.startsWith('00:') && !b.range.startsWith('01:') && !b.range.startsWith('03:') && !b.range.startsWith('05:') && !b.range.startsWith('23:');
          if (aAwake !== bAwake) return aAwake ? -1 : 1;
          return (b.score ?? 78) - (a.score ?? 78);
        })
        .slice(0, 3)
        .map((h) => h.range.replace('-', '–'))
    : undefined;

  const seedKey = [
    scope,
    calendar.targetDate,
    activeGz,
    qimen?.zhiShi ?? '',
    qimen?.topGoodPattern ?? qimen?.topBadPattern ?? '',
    bazi?.dayMaster ?? '',
    activeTenGod ?? '',
  ].join(':');

  const { suitable, caution } = buildModernActionGuide({
    scope,
    overallScore,
    calendar,
    qimen,
    bazi,
    ziwei,
    astrolabe,
    activeTenGod,
    tenGodTone: activeTenGodTone,
    wuyunRelation,
    wuyunMonthStepKind,
    monthlyDays,
    yearlyMonths,
    seedKey,
  });

  // 10. 首屏 100% 去黑话（Jargon-Free）生成 archetype 与 headline

  const archetype =
    qimenArchetype ??
    (overallScore >= 80
      ? '顺势推进'
      : overallScore < 62
        ? '守稳避耗'
        : dutyProfile?.keyword ?? '稳步向前');

  let headline: string;
  if (bazi) {
    const clashBrief = bazi.pillarHits?.find((h) => h.kind === 'clash');
    const harmonyBrief = bazi.pillarHits?.find((h) => h.kind === 'harmony' || h.kind === 'stem-he');
    const bestName = topDimItem?.label ?? '主线事项';
    const watchName = watchId ? dimensions.find((d) => d.id === watchId)?.label : undefined;

    if (personalHeadline) {
      const prefix = harmonyBrief
        ? '人际与协作有意外接应，'
        : clashBrief
          ? '今天容易有临时变数，'
          : '';
      const suffix =
        overallScore >= 78
          ? `重点发力「${bestName}」`
          : watchName
            ? `留意保护「${watchName}」`
            : '';
      headline = suffix && !personalHeadline.includes(bestName) && !personalHeadline.includes(watchName ?? 'NONE')
        ? `${prefix}${personalHeadline}；${suffix}`
        : `${prefix}${personalHeadline}`;
    } else {
      headline = qimenHeadlines
        ? pickSeeded(qimenHeadlines, seedKey)
        : `今天「${bestName}」较顺，按节奏稳步推进即可`;
    }
  } else if (scope === 'daily') {
    const baseLine = qimenHeadlines
      ? pickSeeded(qimenHeadlines, seedKey)
      : pickSeeded(
          [
            `${dutyProfile?.plainNote ?? '节奏平顺'}，把精力集中在最确定的一件事`,
            '适合按节奏处理手头交付，重要约定多确认一道',
          ],
          seedKey,
        );
    const pickNonOverlappingDailyTail = (
      base: string,
      candidateTail: string,
      fallbackTail = '',
    ): string => {
      const semanticGroups: ReadonlyArray<readonly string[]> = [
        ['口头', '承诺', '字据', '书面', '落纸', '约定'],
        ['合作', '约人', '谈条件', '约谈', '商量'],
        ['火气', '急躁', '摩擦', '冲突', '硬碰'],
        ['钱', '账', '款', '条款', '预算'],
      ];
      const hasOverlap = (tailStr: string) =>
        !tailStr ||
        semanticGroups.some(
          (group) => group.some((kw) => base.includes(kw)) && group.some((kw) => tailStr.includes(kw)),
        );
      if (candidateTail && !base.includes(candidateTail.slice(1, 5)) && !hasOverlap(candidateTail)) {
        return candidateTail;
      }
      if (fallbackTail && !base.includes(fallbackTail.slice(1, 5)) && !hasOverlap(fallbackTail)) {
        return fallbackTail;
      }
      return '';
    };
    const [candidateTail, fallbackTail] =
      officerClean === '破' || officerClean === '闭'
        ? [dutyProfile?.plainNote ? `；${dutyProfile.plainNote}` : '', '']
        : qimen?.zhiShiVoid
          ? ['；落纸留痕更稳', '；关键约定留后手']
          : qimen?.zhiShiGod === '六合'
            ? ['；宜约谈合作', '']
            : qimen?.zhiShiGod === '白虎'
              ? ['；少急躁留余量', '']
              : qimen?.zhiShiGod === '玄武'
                ? ['；钱款条款多复核', '']
                : qimen?.topGoodPattern
                  ? [`；优先抓「${topDimItem?.label ?? '主线'}」`, '']
                  : ['', ''];
    const resolvedTail = pickNonOverlappingDailyTail(baseLine, candidateTail, fallbackTail);
    headline = `${baseLine}${resolvedTail}`;
  } else if (scope === 'monthly') {
    const goodCount = monthlyDays?.filter((d) => d.rating === '优选').length ?? 0;
    headline = `本月共有 ${goodCount} 个优选日，关键签约或重要安排挑好日子集中落定`;
  } else {
    const strongCount = yearlyMonths?.filter((m) => m.trend === '旺').length ?? 0;
    const wuyunHint =
      wuyunRelation === '顺化' || wuyunRelation === '同气'
        ? '（大势顺畅）'
        : wuyunRelation === '天刑' || wuyunRelation === '不和'
          ? '（外部波动偏多）'
          : wuyunRelation === '小逆'
            ? '（节奏略反复）'
            : '';
    headline = `全年有 ${strongCount} 个发力旺月${wuyunHint}，旺月推进、淡月沉淀最省力`;
  }

  return {
    overallScore,
    overallTier,
    archetype,
    headline,
    keywords: [...keywords].slice(0, 4),
    scoreFactors: factors,
    dimensions,
    actionGuide: {
      suitable: suitable.length ? suitable : ['按部就班推进日常事项'],
      caution: caution.length ? caution : ['忌急躁冒进、忌熬夜透支'],
      luckyElements: {
        wuxing: luckyWuxing,
        colors: luckyColors,
        directions: luckyDirs,
        numbers: luckyNums,
        ...(luckyHours?.length ? { hours: luckyHours } : {}),
        focusTip: bazi
          ? `穿戴或桌面可点缀${luckyColors.join('/')}，工位或重要约谈可优先选${luckyDirs.join('/')}方。`
          : `今日利方在${luckyDirs.join('/')}，穿搭点缀${luckyColors.join('/')}有助于提升专注度。`,
      },
    },
  };
}
