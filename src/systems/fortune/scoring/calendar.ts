import { getBranchWuxing, getNayinWuxing, getStemWuxing, isKe, isSheng } from '../../ganzhi-foundation';
import {
  clampRange,
  DAY_OFFICER_ZERO_SCORE,
  isValidTwoCharGanZhi,
  scoreDayMonthBranchRelation,
  scoreMonthVsYearGanZhi,
  scoreNayinRelation,
  scorePillarFlow,
  TABOO_MEAN_OFFSET,
  TABOO_PENALTY,
  TWELVE_STAR_ZERO_SCORE,
  type DimId,
} from '../calibration';
import type { ScoreState, ScoringInput } from './state';

const HUANGDAO_STARS = new Set(['青龙', '明堂', '金匮', '天德', '玉堂', '司命']);
const HEIDAO_STARS = new Set(['天刑', '朱雀', '白虎', '天牢', '玄武', '勾陈']);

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

export const SOLAR_TERM_CARE: Record<string, string> = {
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

function scoreYearlyNayinHarmony(yearGz: string): number {
  if (!isValidTwoCharGanZhi(yearGz)) return 0;
  const nayinEl = getNayinWuxing(yearGz);
  const branchEl = getBranchWuxing(yearGz[1]!);
  if (nayinEl === branchEl || isSheng(branchEl, nayinEl)) return 1.4;
  if (isSheng(nayinEl, branchEl)) return 0.4;
  if (isKe(branchEl, nayinEl) || isKe(nayinEl, branchEl)) return -1.3;
  return 0;
}

export function scoreCalendar({ scope, calendar, monthlyDays, yearlyMonths, legacySanhe }: ScoringInput, state: ScoreState) {
  const officerClean = calendar.dayOfficer.replace(/[日值神]/g, '').slice(0, 1);
  const dutyProfile = DUTY_PROFILES[officerClean];
  const { factors, keywords, activeSigmas, addDimReason, pushDimPolar } = state;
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
    const dmRel = scoreDayMonthBranchRelation(dayBranch, monthBranch, legacySanhe);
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

    state.totalDelta += calDelta;
    activeSigmas.push(6.2);
  } else if (scope === 'monthly') {
    const monthCal = scoreMonthVsYearGanZhi(calendar.ganzhi.month, calendar.ganzhi.year, legacySanhe);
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

    state.totalDelta += calDelta;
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

    state.totalDelta += calDelta;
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
  return { officerClean, dutyProfile };
}
