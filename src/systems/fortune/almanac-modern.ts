import { pickSeeded } from './seed';
import type {
  FortuneCalendarContext,
  FortuneQimenSummary,
  FortuneScope,
  MonthlyDaySlice,
  PersonalAstrolabeSummary,
  PersonalBaziSummary,
  PersonalZiweiSummary,
  YearlyMonthSlice,
} from './types';

export type ActionGroup =
  | 'sign'
  | 'wealth_in'
  | 'wealth_spend'
  | 'new_start'
  | 'career'
  | 'learn'
  | 'social'
  | 'romance'
  | 'cleanup'
  | 'digital'
  | 'grooming'
  | 'diet_rest'
  | 'exercise'
  | 'travel'
  | 'conflict'
  | 'overwork'
  | 'mindset'
  | 'safety';

interface ActionCandidate {
  text: string;
  group: ActionGroup;
  weight: number;
}

/** 140 项传统黄历宜忌现代白名单映射（每条 4~8 字，严禁透传古奥/祭祀/丧葬/农耕词） */
const ALMANAC_SUITABLE_MAP: Record<string, { text: string; group: ActionGroup; weight: number }> = {
  嫁娶: { text: '谈婚论嫁定关系', group: 'romance', weight: 6.5 },
  订婚: { text: '确认亲密关系承诺', group: 'romance', weight: 6.5 },
  订盟: { text: '敲定合作意向', group: 'sign', weight: 6.5 },
  纳采: { text: '走亲送礼维系情谊', group: 'social', weight: 5.5 },
  归宁: { text: '抽空探望父母长辈', group: 'romance', weight: 6 },
  开市: { text: '启动新业务项目', group: 'new_start', weight: 7 },
  挂匾: { text: '公开亮相发新成果', group: 'career', weight: 6 },
  交易: { text: '推进签单成交', group: 'sign', weight: 7 },
  立券: { text: '签正式合同协议', group: 'sign', weight: 7.5 },
  纳财: { text: '催回款理清账目', group: 'wealth_in', weight: 7 },
  求财: { text: '谈报价拓营收', group: 'wealth_in', weight: 7 },
  开仓: { text: '清点资产与库存', group: 'digital', weight: 5.5 },
  出货财: { text: '结清款项完成交付', group: 'wealth_in', weight: 6.5 },
  买车: { text: '看车试驾或提车', group: 'wealth_spend', weight: 6 },
  置产: { text: '购置大件硬资产', group: 'wealth_spend', weight: 6 },
  雇佣: { text: '招人定团队分工', group: 'career', weight: 6 },
  会友: { text: '约老友吃饭叙旧', group: 'social', weight: 6.5 },
  会亲友: { text: '约见亲友小聚', group: 'social', weight: 6.5 },
  见贵: { text: '拜访前辈或贵人', group: 'career', weight: 7 },
  探病: { text: '慰问探望亲友', group: 'social', weight: 5.5 },
  赴任: { text: '接手新职责岗位', group: 'career', weight: 6.5 },
  经络: { text: '梳理流程与排期', group: 'digital', weight: 5.5 },
  入学: { text: '读书备考学新课', group: 'learn', weight: 6.5 },
  习艺: { text: '专研精进新技能', group: 'learn', weight: 6.5 },
  祈福: { text: '静心梳理年度心愿', group: 'mindset', weight: 4.5 },
  出行: { text: '出差外出办正事', group: 'travel', weight: 6.5 },
  乘船: { text: '跨城出游换心情', group: 'travel', weight: 5.5 },
  渡水: { text: '跨城出游换心情', group: 'travel', weight: 5.5 },
  扫舍: { text: '居家办公大扫除', group: 'cleanup', weight: 6.5 },
  解除: { text: '断舍离扔掉闲置', group: 'cleanup', weight: 7 },
  拆卸: { text: '清理冗余老旧项', group: 'cleanup', weight: 5.5 },
  破屋: { text: '清理淘汰老旧物', group: 'cleanup', weight: 5.5 },
  坏垣: { text: '清理淘汰老旧物', group: 'cleanup', weight: 5.5 },
  破屋坏垣: { text: '清理淘汰老旧物', group: 'cleanup', weight: 5.5 },
  修造: { text: '维修整理居住环境', group: 'cleanup', weight: 5.5 },
  补垣: { text: '排查修补小隐患', group: 'cleanup', weight: 5.5 },
  修门: { text: '维修整理居家环境', group: 'cleanup', weight: 5.5 },
  移徙: { text: '换工位调整布局', group: 'cleanup', weight: 5.5 },
  入宅: { text: '安顿整理新居', group: 'cleanup', weight: 5.5 },
  作灶: { text: '下厨做顿营养餐', group: 'diet_rest', weight: 5 },
  安机械: { text: '保养检修常用设备', group: 'digital', weight: 5.5 },
  造车器: { text: '保养爱车与装备', group: 'safety', weight: 5.5 },
  安床: { text: '换洗床品调睡眠', group: 'diet_rest', weight: 5.5 },
  沐浴: { text: '泡澡解乏早休息', group: 'diet_rest', weight: 5.5 },
  理发: { text: '理发修面换造型', group: 'grooming', weight: 6.5 },
  剃头: { text: '理发修面换造型', group: 'grooming', weight: 6.5 },
  裁衣: { text: '添置整理新衣物', group: 'grooming', weight: 5.5 },
  整手足甲: { text: '修剪指甲做手护', group: 'grooming', weight: 5.5 },
  挽面: { text: '清洁护肤做护理', group: 'grooming', weight: 5 },
  开容: { text: '打理仪容换形象', group: 'grooming', weight: 5 },
  求医: { text: '预约体检看医生', group: 'exercise', weight: 6.5 },
  治病: { text: '复诊调理老毛病', group: 'exercise', weight: 6.5 },
  求医疗病: { text: '预约体检调身体', group: 'exercise', weight: 6.5 },
  针灸: { text: '推拿艾灸做理疗', group: 'exercise', weight: 5.5 },
};

const ALMANAC_CAUTION_MAP: Record<string, { text: string; group: ActionGroup; weight: number }> = {
  开市: { text: '盲目开新坑试水', group: 'new_start', weight: 7 },
  交易: { text: '仓促成交急打款', group: 'sign', weight: 7 },
  立券: { text: '仓促签重要长约', group: 'sign', weight: 8 },
  订盟: { text: '口头轻许长期约', group: 'sign', weight: 6.5 },
  嫁娶: { text: '上头定终身大事', group: 'romance', weight: 6.5 },
  纳财: { text: '冲动借贷加杠杆', group: 'wealth_spend', weight: 7 },
  求财: { text: '盲目追高求快钱', group: 'wealth_spend', weight: 7 },
  置产: { text: '大额冲动买大件', group: 'wealth_spend', weight: 7.5 },
  买车: { text: '仓促下单大件货', group: 'wealth_spend', weight: 7 },
  出货财: { text: '大额垫付借钱出去', group: 'wealth_spend', weight: 6.5 },
  会友: { text: '硬凑无效应酬局', group: 'social', weight: 6.5 },
  会亲友: { text: '硬撑情绪去聚会', group: 'social', weight: 5.5 },
  赴任: { text: '仓促接盘高危活', group: 'career', weight: 6.5 },
  出行: { text: '临时长途赶路奔波', group: 'travel', weight: 7 },
  乘船: { text: '冒险赶路涉险远行', group: 'travel', weight: 6.5 },
  渡水: { text: '冒险赶路涉险远行', group: 'travel', weight: 6.5 },
  移徙: { text: '盲目折腾大搬家', group: 'cleanup', weight: 5.5 },
  入宅: { text: '仓促大改居住格局', group: 'cleanup', weight: 5.5 },
  修造: { text: '大动干戈拆改装修', group: 'cleanup', weight: 5.5 },
  安床: { text: '熬夜打乱睡眠点', group: 'overwork', weight: 5.5 },
  求医: { text: '生病硬扛不就医', group: 'diet_rest', weight: 5.5 },
  针灸: { text: '高强度剧烈折腾', group: 'exercise', weight: 5.5 },
  词讼: { text: '当面争执起口角', group: 'conflict', weight: 8 },
  诉讼: { text: '当面争执起口角', group: 'conflict', weight: 8 },
  理发: { text: '跟风大改陌生发型', group: 'grooming', weight: 4.5 },
};

const DUTY_ACTION_MAP: Record<
  string,
  { suitable: ActionCandidate[]; caution: ActionCandidate[] }
> = {
  建: {
    suitable: [
      { text: '写下阶段新计划', group: 'learn', weight: 7 },
      { text: '明确项目分工表', group: 'career', weight: 7 },
    ],
    caution: [{ text: '没细看就签死长约', group: 'sign', weight: 7 }],
  },
  除: {
    suitable: [
      { text: '断舍离清理积压', group: 'cleanup', weight: 8 },
      { text: '体检洗牙护健康', group: 'exercise', weight: 7 },
    ],
    caution: [{ text: '旧账没清开新坑', group: 'new_start', weight: 7 }],
  },
  满: {
    suitable: [
      { text: '约人聚餐拉近交情', group: 'social', weight: 8 },
      { text: '盘点收益催收账款', group: 'wealth_in', weight: 7 },
    ],
    caution: [{ text: '得意忘形超额买单', group: 'wealth_spend', weight: 7.5 }],
  },
  平: {
    suitable: [
      { text: '稳步交付日常工作', group: 'career', weight: 7 },
      { text: '整理桌面与文件', group: 'digital', weight: 6.5 },
    ],
    caution: [{ text: '强求意外大突破', group: 'new_start', weight: 6 }],
  },
  定: {
    suitable: [
      { text: '敲定方案签下合同', group: 'sign', weight: 8 },
      { text: '明确责权写进书面', group: 'career', weight: 7 },
    ],
    caution: [{ text: '定完主意反复反悔', group: 'mindset', weight: 7 }],
  },
  执: {
    suitable: [
      { text: '按表推进攻坚难点', group: 'career', weight: 8 },
      { text: '跟进流程走完审批', group: 'sign', weight: 6.5 },
    ],
    caution: [{ text: '中途频繁临时改道', group: 'new_start', weight: 7 }],
  },
  破: {
    suitable: [
      { text: '复盘纠偏及时止损', group: 'cleanup', weight: 8 },
      { text: '退订无用会员扣费', group: 'digital', weight: 7.5 },
    ],
    caution: [
      { text: '今天签重要大合同', group: 'sign', weight: 9 },
      { text: '大额消费或搬家', group: 'wealth_spend', weight: 8 },
    ],
  },
  危: {
    suitable: [
      { text: '重要文件先做备份', group: 'digital', weight: 7.5 },
      { text: '轻负荷稳妥收尾', group: 'diet_rest', weight: 7 },
    ],
    caution: [
      { text: '高风险冒险硬冲', group: 'new_start', weight: 8 },
      { text: '赶夜路或熬夜加班', group: 'overwork', weight: 8 },
    ],
  },
  成: {
    suitable: [
      { text: '关键汇报或签成交', group: 'sign', weight: 8 },
      { text: '压箱底事一口气收尾', group: 'career', weight: 8 },
    ],
    caution: [{ text: '犹豫拖延错过窗口', group: 'mindset', weight: 6 }],
  },
  收: {
    suitable: [
      { text: '核对账目催收尾款', group: 'wealth_in', weight: 8 },
      { text: '归档照片发票资料', group: 'digital', weight: 7.5 },
    ],
    caution: [{ text: '大举外扩高额花销', group: 'wealth_spend', weight: 7 }],
  },
  开: {
    suitable: [
      { text: '启动新计划主动联系', group: 'new_start', weight: 8 },
      { text: '约见客户或老朋友', group: 'social', weight: 7 },
    ],
    caution: [{ text: '闷头犹豫不肯开口', group: 'mindset', weight: 6 }],
  },
  闭: {
    suitable: [
      { text: '独自看书研究规划', group: 'learn', weight: 8 },
      { text: '早睡半小时补足精力', group: 'diet_rest', weight: 8 },
    ],
    caution: [
      { text: '硬凑热闹外拓社交', group: 'social', weight: 8 },
      { text: '仓促表态做重大决策', group: 'sign', weight: 8 },
    ],
  },
};

const TWELVE_STAR_ACTIONS: Record<string, { suitable: ActionCandidate[]; caution: ActionCandidate[] }> = {
  青龙: {
    suitable: [
      { text: '公开晒出阶段成果', group: 'career', weight: 6.2 },
      { text: '主动谈合作定条件', group: 'sign', weight: 6.0 },
    ],
    caution: [],
  },
  明堂: {
    suitable: [
      { text: '约见关键人当面聊', group: 'social', weight: 6.2 },
      { text: '做汇报演讲或提案', group: 'career', weight: 6.0 },
    ],
    caution: [],
  },
  金匮: {
    suitable: [
      { text: '攒钱转存理清预算', group: 'wealth_in', weight: 6.5 },
      { text: '核对报销与流水账', group: 'digital', weight: 6.0 },
    ],
    caution: [],
  },
  天德: {
    suitable: [
      { text: '送份小礼致谢贵人', group: 'social', weight: 6.0 },
      { text: '请教前辈拿好建议', group: 'learn', weight: 6.0 },
    ],
    caution: [],
  },
  玉堂: {
    suitable: [
      { text: '添置心仪提升幸福物', group: 'grooming', weight: 5.8 },
      { text: '收拾桌面布置房间', group: 'cleanup', weight: 5.8 },
    ],
    caution: [],
  },
  司命: {
    suitable: [
      { text: '梳理日程定清优先级', group: 'digital', weight: 6.0 },
      { text: '运动拉伸调理体态', group: 'exercise', weight: 5.8 },
    ],
    caution: [],
  },
  朱雀: {
    suitable: [],
    caution: [
      { text: '群里争辩发脾气抬杠', group: 'conflict', weight: 7.2 },
      { text: '发易引起误解的动态', group: 'social', weight: 6.2 },
    ],
  },
  白虎: {
    suitable: [],
    caution: [
      { text: '开快车抢道急躁赶路', group: 'safety', weight: 7.5 },
      { text: '高对抗剧烈运动磕碰', group: 'exercise', weight: 6.5 },
    ],
  },
  玄武: {
    suitable: [],
    caution: [
      { text: '轻信陌生推销转账', group: 'safety', weight: 7.5 },
      { text: '大额消费不留发票', group: 'wealth_spend', weight: 6.8 },
    ],
  },
  天刑: {
    suitable: [],
    caution: [
      { text: '钻空子踩规则红线', group: 'safety', weight: 7.0 },
      { text: '情绪化指责翻旧账', group: 'conflict', weight: 6.8 },
    ],
  },
  天牢: {
    suitable: [],
    caution: [
      { text: '拖延扯皮陷进僵局', group: 'mindset', weight: 6.5 },
      { text: '把今天事拖到明天', group: 'career', weight: 6.0 },
    ],
  },
  勾陈: {
    suitable: [],
    caution: [
      { text: '口头轻许模糊承诺', group: 'sign', weight: 6.5 },
      { text: '一件事反复纠结打转', group: 'mindset', weight: 6.2 },
    ],
  },
};

const STAR28_LITERARY = new Set(['室', '壁', '翼', '轸', '奎', '文']);
const STAR28_WEALTH = new Set(['斗', '牛', '房', '张', '尾', '心']);
const STAR28_TRAVEL = new Set(['角', '箕', '井', '柳', '星']);
const STAR28_CLEANUP = new Set(['危', '毕', '虚', '鬼', '娄', '胃', '昴', '亢', '氐', '女', '觜', '参']);

const QIMEN_DOOR_ACTIONS: Record<
  string,
  { suitable: ActionCandidate[]; caution: ActionCandidate[] }
> = {
  开门: {
    suitable: [{ text: '主动汇报提新需求', group: 'career', weight: 7 }],
    caution: [],
  },
  生门: {
    suitable: [{ text: '谈报价催回款理账', group: 'wealth_in', weight: 8 }],
    caution: [],
  },
  休门: {
    suitable: [
      { text: '约茶聊心缓和关系', group: 'romance', weight: 7 },
      { text: '午休泡脚调好作息', group: 'diet_rest', weight: 6.5 },
    ],
    caution: [{ text: '急着拍板硬推进', group: 'sign', weight: 6 }],
  },
  景门: {
    suitable: [{ text: '展示作品发成果动态', group: 'career', weight: 7 }],
    caution: [{ text: '只口头说不留字据', group: 'sign', weight: 6 }],
  },
  杜门: {
    suitable: [{ text: '关门打磨核心方案', group: 'learn', weight: 8 }],
    caution: [{ text: '硬凑无效应酬饭局', group: 'social', weight: 7 }],
  },
  伤门: {
    suitable: [{ text: '独自啃完积压难题', group: 'career', weight: 6 }],
    caution: [{ text: '气头上与人硬碰硬', group: 'conflict', weight: 8 }],
  },
  死门: {
    suitable: [{ text: '断舍离停掉低效项', group: 'cleanup', weight: 8 }],
    caution: [{ text: '盲目开新坑下重注', group: 'new_start', weight: 9 }],
  },
  惊门: {
    suitable: [{ text: '交叉核实消息来源', group: 'digital', weight: 7 }],
    caution: [{ text: '轻信传言口头拍胸脯', group: 'safety', weight: 8 }],
  },
};

const QIMEN_GOD_ACTIONS: Record<string, { suitable?: ActionCandidate; caution?: ActionCandidate }> = {
  值符: { suitable: { text: '找拍板人走正规流程', group: 'career', weight: 6 } },
  六合: { suitable: { text: '撮合合作促成共赢', group: 'social', weight: 7 } },
  太阴: { suitable: { text: '仔细核对条款细则', group: 'digital', weight: 6.5 } },
  九天: { suitable: { text: '外拓跑动争取大舞台', group: 'travel', weight: 6 } },
  九地: { suitable: { text: '按长线节奏慢工细活', group: 'wealth_in', weight: 5.5 } },
  白虎: { caution: { text: '开快车与急性子争吵', group: 'safety', weight: 8 } },
  玄武: { caution: { text: '大额转款不核对底细', group: 'wealth_spend', weight: 8 } },
  螣蛇: { caution: { text: '反复纠结临时改主意', group: 'mindset', weight: 7 } },
};

const TEN_GOD_ACTIONS: Record<
  string,
  {
    fav: { suitable: ActionCandidate[]; caution: ActionCandidate[] };
    unfav: { suitable: ActionCandidate[]; caution: ActionCandidate[] };
    neutral: { suitable: ActionCandidate[]; caution: ActionCandidate[] };
  }
> = {
  比肩: {
    fav: {
      suitable: [{ text: '亲自领跑独立核心活', group: 'career', weight: 8 }],
      caution: [{ text: '大事全指望别人代办', group: 'mindset', weight: 5 }],
    },
    unfav: {
      suitable: [{ text: '白纸黑字写清责权', group: 'sign', weight: 7 }],
      caution: [{ text: '为面子跟同伴硬较劲', group: 'conflict', weight: 8 }],
    },
    neutral: {
      suitable: [{ text: '按节奏收尾独立待办', group: 'career', weight: 6 }],
      caution: [{ text: '分工不明时盲目接活', group: 'sign', weight: 5.5 }],
    },
  },
  劫财: {
    fav: {
      suitable: [{ text: '拉靠谱伙伴拼船破局', group: 'social', weight: 8 }],
      caution: [{ text: '单打独斗死磕到底', group: 'mindset', weight: 5 }],
    },
    unfav: {
      suitable: [{ text: '盘点账目守住预算线', group: 'digital', weight: 7.5 }],
      caution: [{ text: '为人情买单或外借钱', group: 'wealth_spend', weight: 9 }],
    },
    neutral: {
      suitable: [{ text: '小范围对接外部资源', group: 'social', weight: 6 }],
      caution: [{ text: '跟风凑单冲动消费', group: 'wealth_spend', weight: 7 }],
    },
  },
  食神: {
    fav: {
      suitable: [
        { text: '输出创意展示好作品', group: 'learn', weight: 8 },
        { text: '约顿美食放松享生活', group: 'diet_rest', weight: 7 },
      ],
      caution: [{ text: '把正事拖到最后赶工', group: 'mindset', weight: 5.5 }],
    },
    unfav: {
      suitable: [{ text: '先卡点交完最紧要事', group: 'career', weight: 7.5 }],
      caution: [{ text: '图安逸刷屏拖延正事', group: 'mindset', weight: 8 }],
    },
    neutral: {
      suitable: [{ text: '温和沟通梳理新想法', group: 'social', weight: 7 }],
      caution: [{ text: '宵夜吃太撑影响睡眠', group: 'diet_rest', weight: 5.5 }],
    },
  },
  伤官: {
    fav: {
      suitable: [{ text: '集中火力攻克硬骨头', group: 'career', weight: 8 }],
      caution: [{ text: '当面挑刺说话太尖锐', group: 'conflict', weight: 7 }],
    },
    unfav: {
      suitable: [{ text: '独自打磨方案少表态', group: 'learn', weight: 7 }],
      caution: [{ text: '发长消息争辩惹口舌', group: 'conflict', weight: 9 }],
    },
    neutral: {
      suitable: [{ text: '把冲劲用在完善作品', group: 'learn', weight: 6.5 }],
      caution: [{ text: '逞口舌之快得罪搭档', group: 'conflict', weight: 7 }],
    },
  },
  偏财: {
    fav: {
      suitable: [{ text: '拓新客户抓弹性商机', group: 'wealth_in', weight: 9 }],
      caution: [{ text: '盲目加杠杆追高下注', group: 'wealth_spend', weight: 6.5 }],
    },
    unfav: {
      suitable: [{ text: '只落确定性正事回款', group: 'cleanup', weight: 7 }],
      caution: [{ text: '轻信快钱跟风凑热闹', group: 'wealth_spend', weight: 9 }],
    },
    neutral: {
      suitable: [{ text: '多方打听对比新机会', group: 'wealth_in', weight: 6.5 }],
      caution: [{ text: '没核本金就大额投入', group: 'wealth_spend', weight: 7 }],
    },
  },
  正财: {
    fav: {
      suitable: [{ text: '对账收款签实在合约', group: 'wealth_in', weight: 9 }],
      caution: [{ text: '贪多求快忽略细节', group: 'mindset', weight: 5 }],
    },
    unfav: {
      suitable: [{ text: '砍掉低价值琐碎杂务', group: 'cleanup', weight: 7 }],
      caution: [{ text: '被琐事连轴耗干精力', group: 'overwork', weight: 8 }],
    },
    neutral: {
      suitable: [{ text: '按清单稳稳落袋进账', group: 'wealth_in', weight: 7 }],
      caution: [{ text: '超预算情绪化购物', group: 'wealth_spend', weight: 6.5 }],
    },
  },
  七杀: {
    fav: {
      suitable: [{ text: '直面硬活拿回主动权', group: 'career', weight: 9 }],
      caution: [{ text: '态度过硬压迫身边人', group: 'conflict', weight: 6.5 }],
    },
    unfav: {
      suitable: [{ text: '大活拆小步留足睡眠', group: 'diet_rest', weight: 8 }],
      caution: [{ text: '硬扛压力熬夜连轴转', group: 'overwork', weight: 9 }],
    },
    neutral: {
      suitable: [{ text: '抓大放小专攻关键项', group: 'career', weight: 7 }],
      caution: [{ text: '硬撑到底不留喘息隙', group: 'overwork', weight: 7 }],
    },
  },
  正官: {
    fav: {
      suitable: [{ text: '正式汇报走审批签约', group: 'sign', weight: 9 }],
      caution: [{ text: '只讲人情不走正规流程', group: 'mindset', weight: 5 }],
    },
    unfav: {
      suitable: [{ text: '先交及格版再慢慢改', group: 'career', weight: 7 }],
      caution: [{ text: '完美主义内耗卡住手脚', group: 'mindset', weight: 8 }],
    },
    neutral: {
      suitable: [{ text: '办手续留好书面记录', group: 'digital', weight: 7 }],
      caution: [{ text: '重要约定只口头不说清', group: 'sign', weight: 6 }],
    },
  },
  偏印: {
    fav: {
      suitable: [{ text: '独自深度复盘查盲区', group: 'learn', weight: 9 }],
      caution: [{ text: '闷头想太久错过窗口', group: 'mindset', weight: 5.5 }],
    },
    unfav: {
      suitable: [{ text: '出门走走换环境透气', group: 'exercise', weight: 8 }],
      caution: [{ text: '独自反刍钻牛角尖', group: 'mindset', weight: 9 }],
    },
    neutral: {
      suitable: [{ text: '整理数据做幕后准备', group: 'digital', weight: 7 }],
      caution: [{ text: '无端猜疑生闷气冷战', group: 'mindset', weight: 7 }],
    },
  },
  正印: {
    fav: {
      suitable: [{ text: '请教前辈读书学新知', group: 'learn', weight: 9 }],
      caution: [{ text: '光看不练停在准备期', group: 'mindset', weight: 5 }],
    },
    unfav: {
      suitable: [{ text: '挑一件小事立刻动手', group: 'career', weight: 7 }],
      caution: [{ text: '等万事俱备拖延错过', group: 'mindset', weight: 8 }],
    },
    neutral: {
      suitable: [{ text: '静心阅读沉淀养精力', group: 'learn', weight: 7 }],
      caution: [{ text: '过度求稳不敢迈出步', group: 'mindset', weight: 6 }],
    },
  },
};

function getSolarTermSeasonActions(solarTerm: string): {
  suitable: ActionCandidate[];
  caution: ActionCandidate[];
} {
  if (/立春|雨水|惊蛰|春分|清明|谷雨/.test(solarTerm)) {
    return {
      suitable: [
        { text: '出门踏青散步换气', group: 'exercise', weight: 5.2 },
        { text: '清淡饮食护好脾胃', group: 'diet_rest', weight: 5.2 },
      ],
      caution: [{ text: '熬夜吹风春寒着凉', group: 'diet_rest', weight: 5.0 }],
    };
  }
  if (/立夏|小满|芒种|夏至|小暑|大暑/.test(solarTerm)) {
    return {
      suitable: [
        { text: '午休二十分钟养心神', group: 'diet_rest', weight: 5.4 },
        { text: '清晨散步及时补水', group: 'exercise', weight: 5.2 },
      ],
      caution: [{ text: '正午暴晒狂喝冰饮', group: 'diet_rest', weight: 5.6 }],
    };
  }
  if (/立秋|处暑|白露|秋分|寒露|霜降/.test(solarTerm)) {
    return {
      suitable: [
        { text: '整理衣橱换季收纳', group: 'cleanup', weight: 5.2 },
        { text: '温水泡脚早睡润燥', group: 'diet_rest', weight: 5.4 },
      ],
      caution: [{ text: '生冷辛辣晚睡着凉', group: 'diet_rest', weight: 5.2 }],
    };
  }
  return {
    suitable: [
      { text: '吃顿温热清淡滋补饭', group: 'diet_rest', weight: 5.4 },
      { text: '睡前泡脚早睡蓄元气', group: 'exercise', weight: 5.0 },
    ],
    caution: [{ text: '深夜受寒硬扛透支', group: 'overwork', weight: 5.5 }],
  };
}

function selectDiversePool(
  candidates: readonly ActionCandidate[],
  blockedGroups: ReadonlySet<ActionGroup>,
  seedKey: string,
  fallbacks: readonly ActionCandidate[],
  limit = 6,
): string[] {
  const bestByGroup = new Map<ActionGroup, ActionCandidate[]>();
  for (const item of candidates) {
    if (blockedGroups.has(item.group)) continue;
    const arr = bestByGroup.get(item.group) ?? [];
    arr.push(item);
    bestByGroup.set(item.group, arr);
  }

  const groupWinners: ActionCandidate[] = [];
  let gIdx = 0;
  for (const [, list] of bestByGroup) {
    const maxW = Math.max(...list.map((x) => x.weight));
    const top = list.filter((x) => x.weight === maxW);
    const uniqueTexts = [...new Set(top.map((x) => x.text))];
    const chosenText = pickSeeded(uniqueTexts, `${seedKey}:g${gIdx}`, gIdx);
    groupWinners.push({ text: chosenText, group: top[0]!.group, weight: maxW });
    gIdx += 1;
  }

  groupWinners.sort((a, b) => b.weight - a.weight || a.text.localeCompare(b.text));

  const picked: string[] = [];
  const usedGroups = new Set<ActionGroup>();
  for (const w of groupWinners) {
    if (!picked.includes(w.text)) {
      picked.push(w.text);
      usedGroups.add(w.group);
    }
    if (picked.length >= limit) break;
  }

  if (picked.length < 5) {
    for (const fb of fallbacks) {
      if (blockedGroups.has(fb.group) || usedGroups.has(fb.group) || picked.includes(fb.text)) continue;
      picked.push(fb.text);
      usedGroups.add(fb.group);
      if (picked.length >= Math.min(5, limit)) break;
    }
  }
  return picked.slice(0, limit);
}

export interface ModernActionGuideInput {
  scope: FortuneScope;
  overallScore: number;
  calendar: FortuneCalendarContext;
  qimen?: FortuneQimenSummary | null;
  bazi?: PersonalBaziSummary | null;
  ziwei?: PersonalZiweiSummary | null;
  astrolabe?: PersonalAstrolabeSummary | null;
  activeTenGod?: string | null;
  tenGodTone?: 'fav' | 'unfav' | 'neutral';
  wuyunRelation?: string | null;
  wuyunMonthStepKind?: string | null;
  monthlyDays?: readonly MonthlyDaySlice[];
  yearlyMonths?: readonly YearlyMonthSlice[];
  seedKey: string;
}

export function buildModernActionGuide(input: ModernActionGuideInput): {
  suitable: string[];
  caution: string[];
} {
  const {
    scope,
    overallScore,
    calendar,
    qimen,
    bazi,
    ziwei,
    astrolabe,
    activeTenGod,
    tenGodTone = 'neutral',
    wuyunRelation,
    wuyunMonthStepKind,
    monthlyDays,
    yearlyMonths,
    seedKey,
  } = input;

  const suitablePool: ActionCandidate[] = [];
  const cautionPool: ActionCandidate[] = [];

  const isHighTone = overallScore >= 78;
  const isCautionTone = overallScore < 62;

  if (scope === 'daily') {
    // 1. 传统黄历 140 项宜忌
    for (const raw of calendar.recommends) {
      const mapped = ALMANAC_SUITABLE_MAP[raw];
      if (mapped) suitablePool.push({ ...mapped });
    }
    for (const raw of calendar.avoids) {
      const mapped = ALMANAC_CAUTION_MAP[raw];
      if (mapped) cautionPool.push({ ...mapped });
    }

    // 2. 十二建除值日生活事项
    const officerClean = calendar.dayOfficer.replace(/[日值神]/g, '').slice(0, 1);
    const duty = DUTY_ACTION_MAP[officerClean];
    if (duty) {
      suitablePool.push(...duty.suitable);
      cautionPool.push(...duty.caution);
    }

    // 3. 十二值神
    const twelveAct = TWELVE_STAR_ACTIONS[calendar.twelveStar];
    if (twelveAct) {
      suitablePool.push(...twelveAct.suitable);
      cautionPool.push(...twelveAct.caution);
    }

    // 4. 二十八宿生活倾向
    const star28 = calendar.twentyEightStar;
    if (STAR28_LITERARY.has(star28)) {
      suitablePool.push(
        { text: '写方案读书充电', group: 'learn', weight: 5.5 },
        { text: '梳理笔记文档归档', group: 'digital', weight: 5.5 },
      );
    } else if (STAR28_WEALTH.has(star28)) {
      suitablePool.push(
        { text: '核清账单理顺储蓄', group: 'wealth_in', weight: 5.6 },
        { text: '约谈价格或推进回款', group: 'sign', weight: 5.4 },
      );
    } else if (STAR28_TRAVEL.has(star28)) {
      suitablePool.push(
        { text: '外出拜访或办外勤', group: 'travel', weight: 5.5 },
        { text: '约见朋友叙旧换气', group: 'social', weight: 5.4 },
      );
    } else if (STAR28_CLEANUP.has(star28)) {
      suitablePool.push(
        { text: '清手机相册删冗余', group: 'digital', weight: 5.6 },
        { text: '修补整理居家杂物', group: 'cleanup', weight: 5.4 },
      );
    }
    if (calendar.twentyEightStarLuck === '凶') {
      cautionPool.push(
        { text: '临期临时大改计划', group: 'mindset', weight: 5.8 },
        { text: '远行赶夜路不留余量', group: 'travel', weight: 5.6 },
      );
    }

    // 5. 二十四节气应季养护
    const termAct = getSolarTermSeasonActions(calendar.solarTerm);
    suitablePool.push(...termAct.suitable);
    cautionPool.push(...termAct.caution);
  }

  // 6. 奇门八门 + 八神（日/月/年通用）
  if (qimen) {
    const doorActs = QIMEN_DOOR_ACTIONS[qimen.zhiShi];
    if (doorActs) {
      const scale = scope === 'daily' ? 1 : 0.85;
      for (const a of doorActs.suitable) suitablePool.push({ ...a, weight: a.weight * scale });
      for (const a of doorActs.caution) cautionPool.push({ ...a, weight: a.weight * scale });
    }
    const godAct = QIMEN_GOD_ACTIONS[qimen.zhiShiGod];
    if (godAct?.suitable) suitablePool.push(godAct.suitable);
    if (godAct?.caution) cautionPool.push(godAct.caution);
    if (qimen.zhiShiVoid) {
      cautionPool.push({ text: '轻信口头画饼承诺', group: 'sign', weight: 7.5 });
    }
  }

  // 7. 个人八字（十神 × 喜忌 + 四柱冲合 + 十二长生 + 神煞）
  if (bazi) {
    if (activeTenGod && TEN_GOD_ACTIONS[activeTenGod]) {
      const tg = TEN_GOD_ACTIONS[activeTenGod]![tenGodTone];
      suitablePool.push(...tg.suitable);
      cautionPool.push(...tg.caution);
    }

    for (const hit of bazi.pillarHits ?? []) {
      if (hit.kind === 'clash') {
        if (hit.layer === 'day') {
          cautionPool.push({ text: '和伴侣搭档翻旧账', group: 'romance', weight: 9 });
          suitablePool.push({ text: '留点独处空间冷静', group: 'diet_rest', weight: 7 });
        } else if (hit.layer === 'month') {
          cautionPool.push({ text: '临时推翻工作排期', group: 'career', weight: 8 });
        } else {
          cautionPool.push({ text: '没核对就改行程路线', group: 'travel', weight: 7.2 });
        }
      } else if (hit.kind === 'harmony' || hit.kind === 'stem-he') {
        if (hit.layer === 'day') {
          suitablePool.push({ text: '约会谈心拉近默契', group: 'romance', weight: 8.5 });
        } else if (hit.layer === 'month') {
          suitablePool.push({ text: '跨组对齐敲定协作', group: 'career', weight: 8.5 });
        } else {
          suitablePool.push({ text: '对接资源促成合作', group: 'wealth_in', weight: 7.5 });
        }
      }
    }

    if (bazi.activeChangSheng) {
      if (['长生', '冠带', '临官', '帝旺'].includes(bazi.activeChangSheng)) {
        suitablePool.push(
          { text: '慢跑健身出汗燃脂', group: 'exercise', weight: 6.4 },
          { text: '开启打卡新好习惯', group: 'new_start', weight: 6.2 },
        );
      } else if (bazi.activeChangSheng === '沐浴') {
        suitablePool.push(
          { text: '理发护肤换套穿搭', group: 'grooming', weight: 6.6 },
          { text: '轻松约会逛街散心', group: 'romance', weight: 6.2 },
        );
      } else if (['病', '死', '墓', '绝'].includes(bazi.activeChangSheng)) {
        suitablePool.push(
          { text: '早睡补觉恢复元气', group: 'diet_rest', weight: 6.8 },
          { text: '退订清理闲置会员', group: 'digital', weight: 6.4 },
        );
        cautionPool.push({ text: '高强度连轴熬夜干', group: 'overwork', weight: 7.2 });
      }
    }

    if (bazi.shenshaHits.some((s) => /桃花|红鸾|天喜/.test(s))) {
      suitablePool.push(
        { text: '约见心动人或聚会', group: 'romance', weight: 5.8 },
        { text: '社交破冰拓展好人缘', group: 'social', weight: 5.8 },
      );
    }
    if (bazi.shenshaHits.some((s) => /驿马/.test(s))) {
      suitablePool.push(
        { text: '出差跑动换环境找灵感', group: 'travel', weight: 5.8 },
        { text: '外出拜访或短途出行', group: 'travel', weight: 5.8 },
      );
    }
    if (bazi.shenshaHits.some((s) => /文昌|华盖/.test(s))) {
      suitablePool.push(
        { text: '深度写作考证钻研', group: 'learn', weight: 5.8 },
        { text: '静心梳理方案与笔记', group: 'learn', weight: 5.8 },
      );
    }
    if (bazi.shenshaHits.some((s) => /羊刃|劫煞|血刃/.test(s))) {
      cautionPool.push(
        { text: '开快车与剧烈对抗', group: 'safety', weight: 6.2 },
        { text: '情绪上头硬碰硬', group: 'conflict', weight: 6.0 },
      );
    }
    if (bazi.isKongWang) {
      suitablePool.push({ text: '前期调研构思草稿', group: 'learn', weight: 7 });
      cautionPool.push({ text: '急着下重注定死盘', group: 'sign', weight: 8 });
    }
  }

  // 8. 紫微四化落宫生活事项
  if (ziwei) {
    const activeMutagens =
      scope === 'daily' ? ziwei.dailyMutagens : scope === 'monthly' ? ziwei.monthlyMutagens : ziwei.yearlyMutagens;
    for (const m of activeMutagens) {
      const p = m.targetPalace.replace(/宫$/u, '');
      if (m.mutagen === '禄') {
        if (p === '财帛' || p === '田宅') suitablePool.push({ text: '谈报价催款理顺资产', group: 'wealth_in', weight: 8.5 });
        else if (p === '官禄') suitablePool.push({ text: '主动汇报争取资源', group: 'career', weight: 8.5 });
        else if (p === '夫妻' || p === '交友') suitablePool.push({ text: '约谈聚会拓展好人缘', group: 'social', weight: 8 });
      } else if (m.mutagen === '忌') {
        if (p === '财帛' || p === '田宅') cautionPool.push({ text: '跟风消费或借钱垫付', group: 'wealth_spend', weight: 8.5 });
        else if (p === '疾厄' || p === '福德') cautionPool.push({ text: '熬夜透支忽略不适', group: 'overwork', weight: 8.5 });
        else if (p === '夫妻' || p === '交友') cautionPool.push({ text: '情绪化争执生闷气', group: 'conflict', weight: 8.5 });
        else if (p === '官禄') cautionPool.push({ text: '流程疏漏留下返工坑', group: 'career', weight: 8 });
      }
    }
  }

  // 9. 西洋星盘行运相位生活提示
  if (astrolabe?.topAspects.length) {
    for (const asp of astrolabe.topAspects.slice(0, 3)) {
      const isGood = ['拱相', '六合', '合相'].includes(asp.aspectLabel);
      const isTense = ['刑相', '冲相'].includes(asp.aspectLabel);
      if (/水星/.test(asp.movingName)) {
        if (isGood) suitablePool.push({ text: '写方案发重要邮件', group: 'digital', weight: 6.5 });
        if (isTense) cautionPool.push({ text: '没检查就仓促发消息', group: 'conflict', weight: 6.8 });
      } else if (/金星/.test(asp.movingName)) {
        if (isGood) suitablePool.push({ text: '约会逛街添置新穿搭', group: 'grooming', weight: 6.5 });
        if (isTense) cautionPool.push({ text: '为颜值冲动乱剁手', group: 'wealth_spend', weight: 6.8 });
      } else if (/火星/.test(asp.movingName)) {
        if (isGood) suitablePool.push({ text: '健身出汗攻克硬活', group: 'exercise', weight: 6.5 });
        if (isTense) cautionPool.push({ text: '急躁顶撞擦枪走火', group: 'conflict', weight: 7.2 });
      } else if (/木星/.test(asp.movingName) && isGood) {
        suitablePool.push({ text: '拓新渠道主动社交', group: 'social', weight: 6.6 });
      } else if (/土星/.test(asp.movingName) && isTense) {
        cautionPool.push({ text: '心存侥幸走捷径', group: 'safety', weight: 6.6 });
      } else if (/月亮/.test(asp.movingName) && isTense) {
        cautionPool.push({ text: '睡前多想情绪内耗', group: 'mindset', weight: 6.6 });
      }
    }
  }

  // 10. 月运 & 年运专属可执行事项池
  if (scope === 'monthly') {
    const goodCount = monthlyDays?.filter((d) => d.rating === '优选').length ?? 0;
    const cautionCount = monthlyDays?.filter((d) => d.rating === '慎用').length ?? 0;
    if (goodCount >= 7) suitablePool.push({ text: '优选日集中签重要约', group: 'sign', weight: 8 });
    if (cautionCount >= 6) cautionPool.push({ text: '慎用日签重要长约', group: 'sign', weight: 8 });

    const seasonAct = getSolarTermSeasonActions(calendar.solarTerm);
    suitablePool.push(
      ...seasonAct.suitable,
      { text: '核清月度预算与回款', group: 'wealth_in', weight: 6.8 },
      { text: '退订无用会员理账单', group: 'digital', weight: 6.4 },
      { text: '推进本月核心阶段活', group: 'career', weight: 6.8 },
      { text: '清理积压待办轻装收口', group: 'cleanup', weight: 6.3 },
      { text: '约见关键人脉维系情', group: 'social', weight: 6.2 },
    );
    cautionPool.push(
      ...seasonAct.caution,
      { text: '刷卡透支买非必需品', group: 'wealth_spend', weight: 6.8 },
      { text: '拖延积压到月底赶工', group: 'mindset', weight: 6.8 },
      { text: '换季熬夜连续过劳', group: 'overwork', weight: 6.8 },
      { text: '无效应酬耗干周末', group: 'social', weight: 6.2 },
    );
    if (wuyunMonthStepKind === '客克主' || wuyunMonthStepKind === '主克客') {
      cautionPool.push({ text: '忽略换季饮食作息', group: 'diet_rest', weight: 7.6 });
    }
  } else if (scope === 'yearly') {
    const strongCount = yearlyMonths?.filter((m) => m.trend === '旺').length ?? 0;
    const cautionCount = yearlyMonths?.filter((m) => m.trend === '谨').length ?? 0;
    if (strongCount >= 4) suitablePool.push({ text: '旺月集中发力争跃迁', group: 'new_start', weight: 8 });
    if (cautionCount >= 3) cautionPool.push({ text: '转折月高杠杆硬冲', group: 'wealth_spend', weight: 8 });

    suitablePool.push(
      { text: '考证深造攒专业背书', group: 'learn', weight: 6.9 },
      { text: '建立稳健现金储备池', group: 'wealth_in', weight: 6.9 },
      { text: '安排年度全面体检', group: 'exercise', weight: 6.6 },
      { text: '深耕高价值长期人脉', group: 'social', weight: 6.5 },
      { text: '定期整理资产与保单', group: 'digital', weight: 6.4 },
      { text: '保持规律作息护续航', group: 'diet_rest', weight: 6.5 },
    );
    cautionPool.push(
      { text: '高杠杆赌运气式投入', group: 'wealth_spend', weight: 7.6 },
      { text: '人情担保或大额借贷', group: 'sign', weight: 7.6 },
      { text: '长期透支睡眠和精力', group: 'overwork', weight: 7.4 },
      { text: '轻信高息稳赚渠道', group: 'safety', weight: 7.2 },
      { text: '忽略身体小毛病预警', group: 'diet_rest', weight: 6.8 },
    );
    if (wuyunRelation === '天刑' || wuyunRelation === '不和') {
      cautionPool.push({ text: '硬扛压力忽略身心养', group: 'diet_rest', weight: 8.2 });
    } else if (wuyunRelation === '顺化' || wuyunRelation === '同气') {
      suitablePool.push({ text: '顺势布局中长线新局', group: 'new_start', weight: 7.8 });
    }
  }

  // 11. 整体分值攻守加权（生成新对象，禁止原地修改模块级常量候选的权重）
  const weightedSuitablePool: ActionCandidate[] = suitablePool.map((item) => {
    let delta = 0;
    if (isCautionTone && (item.group === 'sign' || item.group === 'new_start' || item.group === 'wealth_spend')) {
      delta = -3.5;
    } else if (isCautionTone && (item.group === 'cleanup' || item.group === 'diet_rest' || item.group === 'digital' || item.group === 'learn')) {
      delta = 2.0;
    } else if (isHighTone && (item.group === 'sign' || item.group === 'new_start' || item.group === 'career' || item.group === 'wealth_in')) {
      delta = 1.5;
    }
    return delta === 0 ? { ...item } : { ...item, weight: item.weight + delta };
  });

  // 12. 语义互斥消解（同一分组不可同时出现在宜和忌）
  const maxWeightBySuit = new Map<ActionGroup, number>();
  const maxWeightByCaut = new Map<ActionGroup, number>();
  for (const x of weightedSuitablePool) {
    maxWeightBySuit.set(x.group, Math.max(maxWeightBySuit.get(x.group) ?? 0, x.weight));
  }
  for (const x of cautionPool) {
    maxWeightByCaut.set(x.group, Math.max(maxWeightByCaut.get(x.group) ?? 0, x.weight));
  }

  const blockInSuitable = new Set<ActionGroup>();
  const blockInCaution = new Set<ActionGroup>();
  const conflictCheckGroups: ActionGroup[] = [
    'sign',
    'new_start',
    'wealth_spend',
    'social',
    'romance',
    'travel',
    'career',
    'cleanup',
    'grooming',
    'exercise',
  ];
  for (const grp of conflictCheckGroups) {
    const sw = maxWeightBySuit.get(grp);
    const cw = maxWeightByCaut.get(grp);
    if (sw !== undefined && cw !== undefined) {
      const bias = isCautionTone ? -1.5 : isHighTone ? 1.5 : 0;
      if (sw + bias >= cw) {
        blockInCaution.add(grp);
      } else {
        blockInSuitable.add(grp);
      }
    }
  }

  const dailySuitFallbacks: ActionCandidate[] = [
    { text: '专注收尾核心待办', group: 'career', weight: 3 },
    { text: '整理桌面与待办单', group: 'cleanup', weight: 2.8 },
    { text: '清理收件箱与冗余照', group: 'digital', weight: 2.7 },
    { text: '早睡半小时恢复精力', group: 'diet_rest', weight: 2.6 },
    { text: '起身拉伸舒展肩颈', group: 'exercise', weight: 2.5 },
    { text: '温和倾听拉近默契', group: 'social', weight: 2.4 },
  ];
  const dailyCautFallbacks: ActionCandidate[] = [
    { text: '未核细节就仓促拍板', group: 'sign', weight: 3 },
    { text: '情绪化凑单买大件', group: 'wealth_spend', weight: 2.8 },
    { text: '熬夜刷手机透支休息', group: 'overwork', weight: 2.7 },
    { text: '气头上发消息起争执', group: 'conflict', weight: 2.6 },
    { text: '赶时间开快车抢道', group: 'safety', weight: 2.5 },
    { text: '反复纠结内耗拿不定', group: 'mindset', weight: 2.4 },
  ];

  const suitable = selectDiversePool(weightedSuitablePool, blockInSuitable, `${seedKey}:suit`, dailySuitFallbacks, 6);
  const caution = selectDiversePool(cautionPool, blockInCaution, `${seedKey}:caut`, dailyCautFallbacks, 6);

  return { suitable, caution };
}
