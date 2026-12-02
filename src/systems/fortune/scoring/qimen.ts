import { clampRange, type DimId } from '../calibration';
import type { ScoreState, ScoringInput } from './state';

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

export function scoreQimen({ scope, qimen }: ScoringInput, state: ScoreState) {
  const { factors, keywords, activeSigmas, addDimReason, pushDimPolar } = state;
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

    state.totalDelta += qimenDelta;
    activeSigmas.push(scope === 'daily' ? 5.5 : scope === 'monthly' ? 4.5 : 4.0);
  }
  return { qimenArchetype, qimenHeadlines };
}
