import { getBranchWuxing, getStemWuxing } from '../../ganzhi-foundation';
import {
  CHANGSHENG_ZERO_SCORE,
  clampRange,
  isValidTwoCharGanZhi,
  scoreBaziWuxingDebiased,
  scoreTenGodWithTone,
  type DimId,
} from '../calibration';
import type { MatchTone, ScoreState, ScoringInput } from './state';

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

export function scoreBazi({ scope, bazi }: ScoringInput, state: ScoreState) {
  const { factors, keywords, activeSigmas, addDimReason, pushDimPolar } = state;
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
    const monthWx = scope === 'daily'
      ? scoreBaziWuxingDebiased(bazi.flowMonthGanZhi, bazi.favorableWuxing, bazi.unfavorableWuxing).delta
      : 0;
    const yearWx = scope !== 'yearly'
      ? scoreBaziWuxingDebiased(bazi.flowYearGanZhi, bazi.favorableWuxing, bazi.unfavorableWuxing).delta
      : 0;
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
    state.totalDelta += baziDelta;
  }
  return { personalHeadline, activeTenGodTone };
}
