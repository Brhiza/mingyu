

const TOPIC_ADULT_CUES: Readonly<Record<string, Readonly<Record<string, { weak: string; strong: string; neutral?: string }>>>> = {
  caifu: {
    官杀: { weak: '官杀泄财压力大，核回款受阻与开销收紧年', strong: '官杀护财有度，核正业进账与合规增收节点' },
    食伤: { weak: '食伤生财偏劳累，核劳力变现与回款节律', strong: '食伤生财吐秀，核技能变现与副业拓财节点' },
    财星: { weak: '财重身弱防破耗，核大额支出或周转吃紧年', neutral: '财星平和务实，核稳健储蓄与现金流节点', strong: '身旺任财气足，核主副业进账与落袋节点' },
    印绶: { weak: '印星护身助担财，核长辈资助与止损节点', strong: '印重偏守不喜耗，核实操变现突破瓶颈年' },
    比劫: { weak: '比劫帮身共扛财，核合伙分担与资源互助年', strong: '比劫争财防分利，核合伙退让与防垫资节点' },
  },
  shiye: {
    官杀: { weak: '规则考核压身，核职级承压或调岗磨合年份', strong: '官杀掌权担当，核考评晋升或带队突破节点' },
    食伤: { weak: '才华输出易耗神，核项目赶工与沟通摩擦年', strong: '食伤吐秀展才，核业务创新或自立门户节点' },
    财星: { weak: '财多耗身偏忙碌，核业绩指标承压与实务节', strong: '身旺以财生官，核业绩创收转晋升节点' },
    印绶: { weak: '喜印护持职途，核资质认证或上司提携节点', strong: '印重偏稳守待机，核专业深耕转台前节点' },
    比劫: { weak: '同侪协作分担压力，核团队配合得力年份', strong: '独立主导竞争并存，核竞聘分工与站位节点' },
  },
  academic: {
    官杀: { weak: '课业考核承压偏紧，核临考焦虑与作息调节', strong: '自律守规易出成绩，核竞赛考级达标节点' },
    食伤: { weak: '思维活络但易分心，核输出过耗后专注力', strong: '悟性吐秀利表达，核面试答辩出彩节点' },
    财星: { weak: '杂念分神耗印星，核贪玩分心或备考懈怠', strong: '务实稳进重结果，核目标明确的冲刺节点' },
    印绶: { weak: '印星生身利吸收，核师长点拨与静心提分', strong: '印厚稳扎根基，核防钻牛角与实战刷题' },
    比劫: { weak: '喜同窗互助共学，核结伴督学补短板节点', strong: '好胜心强防浮躁，核竞争排位与稳态发挥' },
  },
  guaishen: {
    官杀: { weak: '五行克身承压偏重，核劳累透支与作息规律', strong: '克制有度精力尚稳，核高强度节奏下调养' },
    食伤: { weak: '泄气偏多易耗神，核睡眠不足与思虑过耗', strong: '宜适度宣泄疏导，核运动规律与情绪释放' },
    财星: { weak: '耗气操心防透支，核脾胃作息与体力平衡', strong: '精力充沛重实干，核起居节律防过度操劳' },
    印绶: { weak: '喜印生扶助恢复，核休养补气与环境安稳', strong: '偏静重内守，核多动疏通防久坐气滞节点' },
    比劫: { weak: '气弱宜借静养扶助，核季节交替防护节点', strong: '气足偏亢防急躁，核情绪舒缓与防磕碰' },
  },
  house: {
    官杀: { weak: '按揭或邻里规则承压，核签约审慎节点', strong: '定居安顿有序推进，核产权落定与乔迁节点' },
    食伤: { weak: '装修改造费心耗力，核预算超支与工期拖延', strong: '重居住舒适与采光，核挑房与焕新节点' },
    财星: { weak: '购置资金紧绷防透支，核量力稳步攒备', strong: '财力充沛利置产，核选筹议价与落袋安居' },
    印绶: { weak: '印主房契长辈助力，核家人资助与签约过户', strong: '看重安稳居所，核择邻而居与置换升级节点' },
    比劫: { weak: '合购借力家人置业，核产权归属明晰节点', strong: '比劫竞耗防出资纠纷，核独立置业避合买' },
  },
  travel: {
    官杀: { weak: '外勤奔波承压多阻，核行程延误与水土适应', strong: '外派履职或长途顺畅，核赴任成行节点' },
    食伤: { weak: '旅途精力易分散，核证件备齐与行程精简', strong: '利游学考察采风，核跨城拓展与见闻收获' },
    财星: { weak: '远行开销偏多防耗财，核差旅预算与防遗失', strong: '利出差拓市场，核异地成单与迁居落地' },
    印绶: { weak: '远行宜求稳重安全，核长辈照应与规划备选', strong: '偏守本地求安，核从稳守转主动外拓契机' },
    比劫: { weak: '结伴同行互相照应，核同行协调与分工节点', strong: '独自远行主见强，核行程防争执与改期' },
  },
  litigation: {
    官杀: { weak: '规则律法承压重，核合约纠纷或合规排查年', strong: '占理守规底气足，核维权胜诉或化解是非年' },
    食伤: { weak: '言多易招口舌是非，核沟通失言或违约隐患', strong: '伤官克官防冲撞，核书面留痕与克制节点' },
    财星: { weak: '因财致讼承压，核账款拖欠与担保连带风险', strong: '利务实和解了结，核赔付止损或讨回账款' },
    印绶: { weak: '印星护身得法务贵人，核调解与凭证保全', strong: '占证据文书优势，核冷静举证以理服人节点' },
    比劫: { weak: '防同侪牵连担责，核借贷担保与合伙边界', strong: '防争强斗气扩大事态，核退让止争与和解' },
  },
};

export function adultCueForProfile(
  stemFam: string,
  branchFam: string,
  statuses: string,
  topic?: string,
  usefulRoles?: string,
  flags?: { hasMixedOfficerKiller?: boolean; hasSpouseFriction?: boolean; hasZhengHeSpouseStar?: boolean; hasRootClash?: boolean; monthBranch?: string },
): string {
  const isWeak = /偏弱|身弱|极弱/.test(statuses) && !/偏强|身强|极强/.test(statuses);
  const isNeutral = !isWeak && !/偏强|身强|极强/.test(statuses);
  const topicCue = topic ? TOPIC_ADULT_CUES[topic]?.[stemFam] : undefined;
  if (topicCue) {
    if (isNeutral && topicCue.neutral) return topicCue.neutral;
    return isWeak ? topicCue.weak : topicCue.strong;
  }
  const isMarriage = topic === 'ganqing';
  if (stemFam === '印绶' && branchFam === '财星') {
    return isWeak
      ? '印护而支财暗耗，核安稳求学与收支平衡节点'
      : '重积累兼御务实气，核专业转实际回报节点';
  }
  if (stemFam === '财星' && (branchFam === '比劫' || branchFam === '印绶')) {
    const branchLabel = branchFam === '印绶' ? '见财坐印' : '见财坐比';
    const weakDesc = branchFam === '印绶' ? '外求财内赖印护，核资金周转紧绷节点' : '外求财内藏比劫分润，核资源周转紧绷节点';
    const strongDesc = branchFam === '印绶' ? '身旺任财兼印星护守，核积累稳固与落袋节点' : '身旺任财兼比劫助守，核积累稳固与落袋节点';
    return isNeutral
      ? `中和${branchLabel}，核稳步积累与务实收支节点`
      : isWeak
        ? weakDesc
        : strongDesc;
  }
  if (stemFam === '官杀') {
    if (isMarriage && (flags?.hasZhengHeSpouseStar || flags?.hasRootClash)) {
      return '官星争合或支冲提纲，核感情竞争拉扯与关系波折节点';
    }
    if (isMarriage && !isWeak && (flags?.hasMixedOfficerKiller || flags?.hasSpouseFriction)) {
      return flags.hasMixedOfficerKiller
        ? '官杀混杂兼动夫妻宫，核感情抉择拉扯与界限磨合节点'
        : '夫星透干兼动夫妻宫，核感情相处摩擦与界限磨合节点';
    }
    return isMarriage
      ? isWeak
        ? '官杀加压配偶星宫，核感情相处压力与边界摩擦年份'
        : '夫星到位有担当，核明确婚期责任与正缘互动节点'
      : isWeak
        ? '规则考核负荷重，核职级承压或奔波受制年份'
        : '掌权担当强，核管理考评晋升或带队突破节点';
  }
  if (stemFam === '食伤') {
    if (isWeak) {
      return branchFam === '比劫'
        ? '才华表达借比劫分劳，核合作输出与精力消耗'
        : branchFam === '财星'
          ? '食伤生财而身疲耗气，核变现操劳承压节点'
          : '表达欲强而根气易透支，核高频输出后波折';
    }
    if (isNeutral) {
      if (usefulRoles?.includes('官杀')) {
        return isMarriage
          ? '食伤吐秀而用官杀，须核感情沟通分寸及官星防制平衡'
          : '虽具食伤表达之气仍须以官杀约身立规，核表达与考核制衡节点';
      }
      if (usefulRoles?.includes('印星')) {
        return '中和喜印护身（防合忌/刑害泄耗），核学业、资质与长辈/平台背书节点';
      }
      return '中和食伤吐秀，核才华输出与务实变现衔接节点';
    }
    return branchFam === '比劫'
      ? '身强食伤借比助旺，核表达与协作联动节点'
      : '身强喜吐秀生财，核才华输出与务实回报跃升期';
  }
  if (stemFam === '财星') {
    return isNeutral
      ? '中和聚焦务实交付，核稳健经营与收支节点'
      : isWeak
        ? '财重增操心开销，核收支波动与防透支节点'
        : '重心在成果整合，核资源统筹与稳健配置节点';
  }
  if (stemFam === '印绶') {
    if (isWeak) return isMarriage ? '喜印星生身护持，核家人支持与稳定落定节点' : '喜印星长辈贴身扶，核考证进修或贵人托举节点';
    if (/偏强|身强|极强/.test(statuses)) {
      if (flags?.monthBranch === '丑') {
        return isMarriage
          ? '丑月湿印重偏滞守，核借水木灵动破局、主动破冰沟通节点'
          : '丑月湿印重偏守，核防滞留舒适区、以行动吐秀实操节点';
      }
      return isMarriage
        ? '印重偏稳守观望，核感情由被动转主动沟通节点'
        : '印重偏内省求稳，核舒适区转台前实操节点';
    }
    return '中和见印星护持，核稳步积累与沉淀发力节点';
  }
  return isWeak
    ? '需借同侪助力扛担，核借助同侪分担承压节点'
    : '独立主导与竞争并见，核独立推进与协作平衡节点';
}

export function minorCueForProfile(stemFam: string): string {
  if (stemFam === '食伤') return '偏灵动好表现、好奇输出欲强';
  if (stemFam === '官杀') return '重规则边界、易受环境要求约束，注意舒缓情绪';
  if (stemFam === '印绶') return '偏安静敏锐、依赖抚养人陪伴与安全感';
  if (stemFam === '财星') return '务实专注、对具体事物与动手实操敏感';
  return '主见较强、精力充沛偏独立好动';
}
