import type { SynastryRelationship } from './focus-presets';

export type QuestionTopic =
  | 'general'
  | 'ganqing'
  | 'shiye'
  | 'caifu'
  | 'house'
  | 'guaishen'
  | 'academic'
  | 'travel'
  | 'lost'
  | 'litigation'
  | 'family'
  | 'social'
  | 'decision';

export type LiuyaoSixRelative = '妻财' | '官鬼' | '父母' | '子孙' | '兄弟';

export interface ParsedQuestionContext {
  rawQuestion: string;
  cleanQuestion: string;
  gender?: '男' | '女';
  birthYear?: number;
  subjectRole?: string;
  lifeStageContext?: string;
  timeHorizon?: string;
  inferredTopic: QuestionTopic;
  secondaryTopic?: QuestionTopic;
  liuyaoCategory?: 'wealth' | 'career' | 'marriage' | 'health' | 'travel' | 'lost' | 'litigation' | 'house';
  liuyaoRelative?: LiuyaoSixRelative;
  liuyaoRelativeReason?: string;
  qimenMatterIntent?: 'wealth' | 'career' | 'relationship' | 'health' | 'academic' | 'travel';
  synastryRelationship?: SynastryRelationship;
}

interface TopicScoringRule {
  topic: Exclude<QuestionTopic, 'general'>;
  strong: RegExp;
  normal: RegExp;
  weak?: RegExp;
}

const TOPIC_SCORING_RULES: ReadonlyArray<TopicScoringRule> = [
  {
    topic: 'lost',
    strong: /(?:失物|遗失|寻人|走失|弄丢)/g,
    normal: /(?:丢了|找回|找不到)/g,
  },
  {
    topic: 'litigation',
    strong: /(?:官司|词讼|诉讼|官非|起诉|打官司|劳资纠纷|仲裁)/g,
    normal: /(?:纠纷|维权|法院|赔偿|判决)/g,
  },
  {
    topic: 'travel',
    strong: /(?:签证|出国|远行|航班|自驾|平安回来)/g,
    normal: /(?:出行|旅游|旅行|开车)/g,
    weak: /(?:出差)/g,
  },
  {
    topic: 'house',
    strong: /(?:家宅|搬家|乔迁|阳宅|置业)/g,
    normal: /(?:买房|卖房|租房|装修|居住|房子|户型)/g,
  },
  {
    topic: 'guaishen',
    strong: /(?:生病|疾病|看病|手术|体检|就医|医院|康复|看诊)/g,
    normal: /(?:健康|身体|失眠|亚健康|调理|病症|养病)/g,
  },
  {
    topic: 'academic',
    strong: /(?:考研|考公|考编|高考|中考|留学|申研|法考|教资|答辩|录取|上岸)/g,
    normal: /(?:考试|升学|学历|成绩|进修|证书|论文|备考|学业)/g,
  },
  {
    topic: 'family',
    strong: /(?:备孕|怀孕|生娃|生孩子|育儿|亲子|婆媳|孝养)/g,
    normal: /(?:家庭|家人|父母|长辈|子女|孩子|亲戚|老人)/g,
  },
  {
    topic: 'social',
    strong: /(?:贵人|小人|勾心斗角|流言|是非|团队关系)/g,
    normal: /(?:人际|社交|口碑|朋友|闺蜜|人脉)/g,
  },
  {
    topic: 'decision',
    strong: /(?:二选一|换赛道|去还是留|怎么选|选哪个)/g,
    normal: /(?:做决定|取舍|抉择|留城|定居|要不要)/g,
  },
  {
    topic: 'ganqing',
    strong: /(?:复合|正缘|分手|暧昧|单身|离婚|暗恋|相亲|脱单|催婚|冷战|异地恋|烂桃花|领证|前任|婚恋)/g,
    normal: /(?:感情|婚姻|恋爱|伴侣|对象|已婚|桃花|结婚|表白|求婚|情感)/g,
  },
  {
    topic: 'caifu',
    strong: /(?:投资|股票|基金|炒股|负债|亏损|回本|分红|正财|偏财|现金流|副业变现)/g,
    normal: /(?:赚钱|生意|借款|欠款|买卖|收入|收益|发财|还款|涨薪|奖金|存款|理财|财运|贷款)/g,
    weak: /(?:财|钱)/g,
  },
  {
    topic: 'shiye',
    strong: /(?:跳槽|升职|求职|面试|创业|签单|晋升|裁员|转行|体制内|离职|升迁)/g,
    normal: /(?:工作|事业|职场|合作|合伙|老板|同事|调岗|换工|在职|副业|业绩|客户|项目|合伙人)/g,
  },
];

function countMatches(text: string, re: RegExp): number {
  let count = 0;
  re.lastIndex = 0;
  for (const _ of text.matchAll(re)) count += 1;
  return count;
}

function stripNegatedTopicClauses(text: string): string {
  return text.replace(/(?:不问|不是问|别看|不看|并非|无关|不是关于|不用看)[^，。；！？,\n]{0,10}/g, ' ');
}

function matchTagValue(question: string, label: string): string | undefined {
  const re = new RegExp(`${label}[：:]\\s*([^｜|\\n]+)`, 'u');
  const m = re.exec(question);
  return m?.[1]?.trim() || undefined;
}

function toLiuyaoCategory(
  topic: QuestionTopic,
): ParsedQuestionContext['liuyaoCategory'] {
  switch (topic) {
    case 'lost':
    case 'litigation':
    case 'travel':
    case 'house':
      return topic;
    case 'guaishen':
      return 'health';
    case 'academic':
    case 'shiye':
      return 'career';
    case 'ganqing':
      return 'marriage';
    case 'caifu':
      return 'wealth';
    default:
      return undefined;
  }
}

function toQimenIntent(
  topic: QuestionTopic,
): ParsedQuestionContext['qimenMatterIntent'] {
  switch (topic) {
    case 'travel':
    case 'academic':
      return topic;
    case 'guaishen':
      return 'health';
    case 'ganqing':
    case 'social':
      return 'relationship';
    case 'caifu':
      return 'wealth';
    case 'shiye':
      return 'career';
    default:
      return undefined;
  }
}

/**
 * 从用户问题与【求测背景】标签中结构化提取性别、出生年份、所问对象、处境、关注周期，
 * 并基于加权语义与否定排除规则识别主/副场景主题，用于驱动用神锁定、行年推演与经典检索。
 */
export function parseQuestionContext(rawQuestion = ''): ParsedQuestionContext {
  const trimmed = rawQuestion.trim();
  const cleanQuestion = trimmed.replace(/\n*【(?:求测背景|求测人|现状与已知前提|期望目标与现实限制|补充背景|当前情况|当前状态|已知事实|期望结果|现实限制)】[\s\S]*$/u, '').trim();

  const rawGender = matchTagValue(trimmed, '性别');
  let gender: '男' | '女' | undefined =
    rawGender === '男' || rawGender === '女' ? rawGender : undefined;
  if (!gender) {
    if (/(?:我是男|男占|男生|男士|丈夫问)/.test(cleanQuestion)) gender = '男';
    else if (/(?:我是女|女占|女生|女士|妻子问)/.test(cleanQuestion)) gender = '女';
  }

  const rawYear = matchTagValue(trimmed, '出生年');
  let birthYear: number | undefined;
  if (rawYear) {
    const m = /(\d{4})/.exec(rawYear);
    if (m) {
      const y = Number.parseInt(m[1]!, 10);
      if (y >= 1900 && y <= 2100) birthYear = y;
    }
  } else {
    const ym = /(?:出生于?|生于)\s*((?:19|20)\d{2})\s*年/.exec(cleanQuestion);
    if (ym) birthYear = Number.parseInt(ym[1]!, 10);
  }

  const subjectRole = matchTagValue(trimmed, '所问对象');
  const lifeStageContext = matchTagValue(trimmed, '当前处境');
  const timeHorizon = matchTagValue(trimmed, '关注周期');

  const semanticRaw = `${cleanQuestion} ${subjectRole ?? ''} ${lifeStageContext ?? ''}`;
  const semantic = stripNegatedTopicClauses(semanticRaw);

  const scores = new Map<Exclude<QuestionTopic, 'general'>, number>();
  for (const rule of TOPIC_SCORING_RULES) {
    const s =
      countMatches(semantic, rule.strong) * 3
      + countMatches(semantic, rule.normal) * 2.2
      + (rule.weak ? countMatches(semantic, rule.weak) * 1.2 : 0);
    if (s > 0) scores.set(rule.topic, s);
  }

  if (subjectRole === '伴侣对象') {
    scores.set('ganqing', (scores.get('ganqing') ?? 0) + 4);
  } else if (subjectRole === '职场合作方') {
    scores.set('shiye', (scores.get('shiye') ?? 0) + 4);
  } else if (subjectRole === '家人长辈' || subjectRole === '子女晚辈') {
    scores.set('family', (scores.get('family') ?? 0) + 4);
  }

  const ranked = [...scores.entries()]
    .filter(([, score]) => score > 0)
    .sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      const ia = TOPIC_SCORING_RULES.findIndex((r) => r.topic === a[0]);
      const ib = TOPIC_SCORING_RULES.findIndex((r) => r.topic === b[0]);
      return ia - ib;
    });

  let inferredTopic: QuestionTopic = ranked[0]?.[0] ?? 'general';
  let secondaryTopic: QuestionTopic | undefined =
    ranked[1] && ranked[1][1] >= 2 && ranked[1][0] !== inferredTopic
      ? ranked[1][0]
      : undefined;

  // 若首选仅靠“决策”口吻命中，但已有明确落点副主题（如“要不要跳槽”），把明确场景作为主焦点，决策作为副主题协同
  if (inferredTopic === 'decision' && secondaryTopic && ranked[1]![1] >= 2.2) {
    const actualDomain = secondaryTopic;
    secondaryTopic = 'decision';
    inferredTopic = actualDomain;
  }

  const liuyaoCategory =
    toLiuyaoCategory(inferredTopic)
    ?? (secondaryTopic ? toLiuyaoCategory(secondaryTopic) : undefined);
  const qimenMatterIntent =
    toQimenIntent(inferredTopic)
    ?? (secondaryTopic ? toQimenIntent(secondaryTopic) : undefined);

  let liuyaoRelative: LiuyaoSixRelative | undefined;
  let liuyaoRelativeReason: string | undefined;

  if (subjectRole === '伴侣对象' || liuyaoCategory === 'marriage') {
    if (gender === '男') {
      liuyaoRelative = '妻财';
      liuyaoRelativeReason = '男占婚恋伴侣，依传统取妻财爻为主用神';
    } else if (gender === '女') {
      liuyaoRelative = '官鬼';
      liuyaoRelativeReason = '女占婚恋伴侣，依传统取官鬼爻为主用神';
    }
  } else if (subjectRole === '家人长辈') {
    liuyaoRelative = '父母';
    liuyaoRelativeReason = '所问对象为家人长辈，取父母爻为主用神';
  } else if (subjectRole === '子女晚辈') {
    liuyaoRelative = '子孙';
    liuyaoRelativeReason = '所问对象为子女晚辈，取子孙爻为主用神';
  } else if (inferredTopic === 'family') {
    if (/(?:子女|孩子|育儿|亲子|备孕|怀孕|生娃|生孩子)/.test(semantic)) {
      liuyaoRelative = '子孙';
      liuyaoRelativeReason = '所问涉及备孕或子女晚辈，取子孙爻为主用神';
    } else if (/(?:父母|长辈|老人|孝养)/.test(semantic)) {
      liuyaoRelative = '父母';
      liuyaoRelativeReason = '所问涉及父母长辈，取父母爻为主用神';
    }
  } else if (subjectRole === '职场合作方') {
    if (/(合作|合伙|同事|朋友|竞争|平辈)/.test(cleanQuestion)) {
      liuyaoRelative = '兄弟';
      liuyaoRelativeReason = '问平级合作或同事竞争，先察兄弟爻与应爻';
    } else {
      liuyaoRelative = '官鬼';
      liuyaoRelativeReason = '问职场管理、上级或官方事务，取官鬼爻为主用神';
    }
  } else if (inferredTopic === 'social') {
    liuyaoRelative = '兄弟';
    liuyaoRelativeReason = '问人际口舌或平辈贵人关系，先察兄弟爻与应爻';
  } else if (inferredTopic === 'academic') {
    liuyaoRelative = '父母';
    liuyaoRelativeReason = '问学业考试文书，取父母爻（印星文书）为主用神，兼看官鬼';
  } else if (liuyaoCategory === 'health') {
    liuyaoRelative = '官鬼';
    liuyaoRelativeReason = '问病症以官鬼为病机、子孙为医药，世爻为本人';
  } else if (liuyaoCategory === 'house') {
    liuyaoRelative = '父母';
    liuyaoRelativeReason = '问家宅以父母爻主屋宅安稳、子孙主兴旺';
  } else if (liuyaoCategory === 'wealth') {
    liuyaoRelative = '妻财';
    liuyaoRelativeReason = '求财投资以妻财为主用神、子孙为财源';
  } else if (liuyaoCategory === 'career') {
    liuyaoRelative = '官鬼';
    liuyaoRelativeReason = '求职升迁与官业以官鬼为主用神、父母为文书印信';
  }

  const rawSynastryTag = matchTagValue(trimmed, '合盘场景') ?? matchTagValue(trimmed, '关系定位');
  const synastryText = rawSynastryTag ?? trimmed;
  let synastryRelationship: SynastryRelationship | undefined;
  if (/(姻亲|婆媳|公婆|岳父|岳母|岳父母|亲家)/.test(synastryText)) {
    synastryRelationship = 'inlaws';
  } else if (/(师生|导师|老师|学生|师徒|导学)/.test(synastryText)) {
    synastryRelationship = 'mentor';
  } else if (/(上下级|同事|领导|下属|职场协作|上司)/.test(synastryText)) {
    synastryRelationship = 'workplace';
  } else if (/(合伙|创业|商业合作|共事|投资|股东)/.test(synastryText)) {
    synastryRelationship = 'career';
  } else if (/(亲子|育儿|子女|孩子|教育|养育)/.test(synastryText)) {
    synastryRelationship = 'children';
  } else if (/(父母|长辈|孝养|照护)/.test(synastryText)) {
    synastryRelationship = 'parents';
  } else if (/(同胞|手足|兄弟姐妹)/.test(synastryText)) {
    synastryRelationship = 'siblings';
  } else if (/(友人|知己|朋友|闺蜜|同学|合住)/.test(synastryText)) {
    synastryRelationship = 'friendship';
  } else if (/(合婚|恋爱|婚恋|夫妻|婚姻|伴侣|前任|复合|对象|磨合)/.test(synastryText)) {
    synastryRelationship = 'marriage';
  } else if (/(通用综合|通用|综合互动|不限)/.test(synastryText)) {
    synastryRelationship = 'general';
  }

  return {
    rawQuestion: trimmed,
    cleanQuestion,
    ...(gender ? { gender } : {}),
    ...(birthYear ? { birthYear } : {}),
    ...(subjectRole ? { subjectRole } : {}),
    ...(lifeStageContext ? { lifeStageContext } : {}),
    ...(timeHorizon ? { timeHorizon } : {}),
    inferredTopic,
    ...(secondaryTopic ? { secondaryTopic } : {}),
    ...(liuyaoCategory ? { liuyaoCategory } : {}),
    ...(liuyaoRelative ? { liuyaoRelative, liuyaoRelativeReason } : {}),
    ...(qimenMatterIntent ? { qimenMatterIntent } : {}),
    ...(synastryRelationship ? { synastryRelationship } : {}),
  };
}
