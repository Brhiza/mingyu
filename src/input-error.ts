import type { ZodIssue } from 'zod';

const errorFieldLabels: Record<string, string> = {
  question: '想问的问题',
  methods: '候选占法',
  birth: '出生资料',
  person: '个人资料',
  person1: '第一人',
  person2: '第二人',
  house: '住宅资料',
  year: '年',
  month: '月',
  day: '日',
  hour: '时',
  minute: '分',
  second: '秒',
  clock: '出生时间',
  kind: '类型',
  index: '时辰序号',
  gender: '性别',
  name: '称呼',
  calendar: '历法',
  leapMonth: '闰月',
  timezone: '时区偏移（小时）',
  timeZoneId: '地区时区名称',
  longitude: '经度（东正西负）',
  latitude: '纬度（北正南负）',
  referenceTime: '参考时刻（含时区）',
  timelineYear: '流月时间线年份（立春年）',
  start: '起点（含时区）',
  end: '终点（含时区）',
  startDate: '开始日期',
  endDate: '结束日期',
  startYear: '起始年',
  endYear: '结束年',
  range: '时间范围',
  birthRange: '出生范围',
  pillars: '四柱',
  type: '类型',
  liuyao: '六爻设置',
  liuren: '大六壬设置',
  jinkoujue: '金口诀设置',
  meihua: '梅花设置',
  tarot: '塔罗设置',
  lenormand: '雷诺曼设置',
  qimen: '奇门设置',
  xiaoliuren: '小六壬设置',
  taiyi: '太乙设置',
  huangji: '皇极设置',
  wuyun: '五运六气设置',
  ssgw: '灵签设置',
  sanshanShengbei: '三山圣筶设置',
  casts: '四筶结果',
  recasts: '活眼复掷记录',
  zhuge: '诸葛神数设置',
  prompt: '提示词选项',
  method: '方式',
  result: '原盘结果',
  data: '盘面资料',
  repromptToken: '追问令牌',
  promptOptions: '原盘提示词选项',
  mode: '模式',
  scope: '范围',
  spread: '牌阵',
  rule: '口径',
  topic: '主题',
  relationship: '关系',
  value: '号码',
  purpose: '用途',
  query: '查询',
  text: '文字',
  fullName: '姓名',
  surname: '姓氏',
  surnameLength: '姓氏字数',
  givenNameLength: '名字字数',
  page: '分页',
  limit: '每页数量或候选数量',
  id: '卦序',
  line: '爻位（初爻为 1）',
  offset: '结果起始位置',
  construction: '建造或起运',
  orientation: '坐向资料',
  reading: '测量方向',
  degree: '度数',
  northReference: '北向基准',
  uncertaintyDegrees: '测量误差（度）',
  sitMountain: '坐山',
  flow: '流年流月',
  solarReturnLocation: '太阳返照地点',
  stagePolicy: '阶段规则',
  model: '模型',
  timezoneOffsetMinutes: '时区偏移（分钟）',
  number: '数字或签号',
  soundCount: '声音次数',
  characterText: '文字',
  characterCount: '字数',
  characterLeftStrokes: '左侧笔画',
  characterRightStrokes: '右侧笔画',
  characterStrokeCounts: '逐字笔画',
  characterTones: '传统声数',
  direction: '方位',
  objectType: '物象',
  branch: '地分',
  yaos: '六爻爻值（初爻至上爻）',
  schools: '流派',
  topicId: '主题',
  subtopicId: '子主题',
  dates: '提示词日期',
  detailMode: '提示词详略',
  includeClassics: '包含经典资料',
  includeStarMeanings: '包含十一曜取象参考',
  includeMoonPhase: '包含正午月相背景',
  timeStandard: '时间口径',
  preferredElements: '五行偏好',
  preferredCharacters: '偏好用字',
  forbiddenCharacters: '忌用字',
  generationCharacter: '辈分字',
  generationPosition: '辈分字位置',
  currentTime: '计算时刻（含时区）',
  divinationTime: '起卦时刻（含时区）',
  time: '当地时间',
  at: '时刻（含时区）',
  rules: '排盘与流派规则',
  ziweiRules: '紫微排盘规则',
  options: '高级选项',
  yearBoundary: '年柱换年口径',
  ziHourMode: '早晚子时换日口径',
  nightZiStemMode: '晚子时五鼠遁起时干',
  solarTermMode: '节气历法口径',
  patternMode: '格局取法口径',
  includeExtraPalaces: '计算命宫身宫胎元胎息',
  mingGongMethod: '命宫推算口径',
  kongWangMode: '旬空查法',
  fortuneRule: '大运起运折算口径',
  yangRenMode: '羊刃查法口径',
  shenshaBaseMode: '神煞起例基准柱',
  xueTangMode: '学堂词馆查法',
  tianYiMode: '天乙贵人口诀',
  tianGuanMode: '天官贵人口诀',
  hongYanMode: '红艳煞查法',
  tongZiMode: '童子煞查法',
  commanderMode: '月令司令分野表',
  algorithm: '紫微安星流派',
  mutagenSchool: '紫微四化口诀流派',
  fixLeap: '闰月按次月处理',
  plateType: '天地人三盘口径',
  tianmaMode: '紫微天马起法',
  yearDivide: '紫微年界口径',
  horoscopeDivide: '运限分界口径',
  ageDivide: '虚岁/小限年龄分界',
  dayDivide: '紫微日界口径',
  juMethod: '定局方法',
  centerPalace: '中五宫寄宫口径',
  feipanMode: '飞盘排布模式',
  guiRenTable: '贵人起例口诀',
  leapMonthMode: '闰月折算口径',
  numbers: '三数起课数字',
  nodeModel: '交点模型',
  houseSystem: '宫位制',
  includeAsteroids: '包含小行星（谷神/智神/婚神/灶神）',
  includeHouseOverlays: '包含落宫叠宫',
  maxAspects: '最大相位数',
  points: '计算星体与虚点',
  aspectOrbs: '相位容许度',
  observer: '观测位置与时间',
  locationName: '地点名称',
  ziweiAlgorithm: '紫微安星流派',
  wing: '十翼篇名',
  chapter: '章节',
  trigram: '八卦',
  includeReferences: '包含参考释义',
  strokes: '总笔画',
  strokesMin: '最少笔画',
  strokesMax: '最多笔画',
  wuxing: '五行',
  radical: '部首',
  pinyin: '拼音',
  commonOnly: '仅看常用字',
  manualCards: '手工选牌',
  reversed: '逆位',
  selectionMode: '抽牌方式',
  manualCardIds: '手工选牌编号',
  pattern: '五枚铜钱阴阳结果',
  date: '日期',
  epochYear: '历元年份',
  elapsedYears: '积年数',
  dateTime: '日期时刻',
  calendarModel: '历法推步模型',
  epochDateTime: '历元时刻',
  table: '资料表',
  shiIndex: '经辰序号',
  liurenTemplate: '大六壬解读模板',
  yarrowSplits: '蓍草分策过程',
  coinThrows: '摇钱记录',
  coins: '三枚铜钱正反',
  total: '单爻点数',
  liuyaoTemplate: '六爻解读模板',
  ganZhi: '指定干支',
  topics: '关注主题（多选）',
  periodRange: '运势时间范围',
  anchorRule: '起运锚点规则',
  ageSystem: '年龄计算方式',
  yearsPerStage: '每阶段年数',
  stageIndex: '阶段序号',
  candidateIndex: '候选时辰序号',
  compareCandidates: '同时对比全部候选',
  comparisonPage: '对比结果分页',
  mingGua: '命卦',
  magneticDeclinationDegrees: '磁偏角（度）',
  confirmJianXiang: '确认兼向（替卦）',
  customKeyword: '自定义事项关键词',
  participants: '参与人关系',
  weekendPreference: '周末偏好',
  timePreferences: '时段偏好',
  periodEvents: '包含周期天象事件',
  eventDetail: '事件详略程度',
  cursor: '分页游标',
  pageSize: '每页条数',
  includeTimeline: '包含大运流年时间线',
  detailLevel: '解读详略',
  baziSchools: '八字流派',
  ziweiSchools: '紫微流派',
  useTrueSolarTime: '启用真太阳时',
  coordinateAccuracy: '坐标精度来源',
  reference: '推运参考时刻',
  techniques: '推运技法',
  period: '周期扫描范围',
  pageDays: '每页扫描天数',
  kinds: '天象事件类型',
  bodies: '参与天体',
  conjunction: '合相（0°）容许度',
  sextile: '六合（60°）容许度',
  square: '刑相（90°）容许度',
  trine: '三合（120°）容许度',
  opposition: '冲相（180°）容许度',
  location: '所在地点',
  include: '包含命理模块',
  ziwei: '紫微斗数设置',
  astrolabe: '西洋星盘设置',
  bazhai: '八宅风水设置',
};

interface InputIssue {
  path?: PropertyKey[];
  message?: string;
  code?: string;
  expected?: string;
  minimum?: number | bigint;
  maximum?: number | bigint;
  inclusive?: boolean;
  keys?: string[];
}

const typeNames: Record<string, string> = {
  string: '文字',
  number: '数字',
  int: '整数',
  boolean: '选项',
  array: '列表',
  object: '完整资料',
};

const MAX_INPUT_ISSUES = 25;
const MAX_ISSUE_MESSAGE = 160;
const MAX_ISSUE_PATH = 256;
const MAX_INPUT_MESSAGE = 1_024;
const MAX_ISSUE_METADATA_SIZE = 2_048;
const MAX_ISSUE_METADATA_DEPTH = 16;
const MAX_ISSUE_KEYS = 10;

function shorten(value: string, limit: number): string {
  return value.length <= limit ? value : value.slice(0, limit - 1).replace(/[\uD800-\uDBFF]$/, '') + '…';
}

function fieldLabel(key: string): string {
  return Object.hasOwn(errorFieldLabels, key) ? errorFieldLabels[key] : key;
}

export function formatInputIssueMessage(issue: InputIssue, unknownKey?: string): string {
  if (issue.code === 'unrecognized_keys') {
    const field = unknownKey === undefined ? '' : `（${shorten(fieldLabel(unknownKey), 80)}）`;
    return `包含未识别的字段${field}，请检查输入。`;
  }
  if (issue.code === 'custom' && issue.message) return issue.message;
  if (issue.message && /^[\u4e00-\u9fff]/.test(issue.message)) return issue.message;
  switch (issue.code) {
    case 'invalid_type':
      return `请填写有效的${typeNames[issue.expected ?? ''] ?? '资料'}。`;
    case 'too_small':
      return `数值或长度${issue.inclusive === false ? '必须大于' : '不能小于'} ${issue.minimum}。`;
    case 'too_big':
      return `数值或长度${issue.inclusive === false ? '必须小于' : '不能大于'} ${issue.maximum}。`;
    case 'invalid_format':
      return '格式不正确，请检查输入。';
    case 'invalid_value':
      return '所选取值不在支持范围内，请重新选择。';
    case 'invalid_union':
      return '填写的数据结构不完整或格式不匹配，请检查输入。';
    default:
      if (!issue.message) return '输入无效，请检查填写内容。';
      return /[\u4e00-\u9fff]/.test(issue.message) ? issue.message : '输入内容格式或取值不符合要求，请检查后重试。';
  }
}

function* boundedInputIssues<T extends InputIssue>(issues: readonly T[], prefix: readonly PropertyKey[] = []) {
  let remainingIssues = MAX_INPUT_ISSUES;
  for (const issue of issues) {
    if (remainingIssues === 0) break;
    const path: (string | number)[] = [];
    let remainingPath = MAX_ISSUE_PATH;
    for (const part of [...prefix.slice(0, MAX_ISSUE_PATH), ...(issue.path ?? []).slice(0, MAX_ISSUE_PATH)]) {
      if (remainingPath <= 0) break;
      const bounded = typeof part === 'number' ? part : shorten(String(part), remainingPath);
      path.push(bounded);
      remainingPath -= String(bounded).length + 1;
    }
    const code = issue.code ?? 'custom';
    if (code === 'unrecognized_keys' && issue.keys?.length) {
      for (const unknownKey of issue.keys.slice(0, remainingIssues)) {
        remainingIssues--;
        yield {
          issue,
          path: remainingPath > 0 ? [...path, shorten(unknownKey, remainingPath)] : path,
          code,
          unknownKey,
        };
      }
    } else {
      remainingIssues--;
      yield { issue, path, code, unknownKey: undefined };
    }
  }
}

export function collectInputIssues(issues: readonly InputIssue[], prefix: readonly PropertyKey[] = []) {
  return Array.from(boundedInputIssues(issues, prefix), ({ issue, path, code, unknownKey }) => ({
    path,
    message: shorten(formatInputIssueMessage(issue, unknownKey), MAX_ISSUE_MESSAGE),
    code,
  }));
}

// Union branches and refinement parameters can contain nested metadata. Share one budget across each issue.
function boundIssueMetadata(value: unknown, budget: { remaining: number }, depth = 0): unknown {
  budget.remaining--;
  if (depth >= MAX_ISSUE_METADATA_DEPTH) return undefined;
  if (typeof value === 'bigint') value = value.toString();
  if (typeof value === 'string') {
    if (budget.remaining === 0) return '';
    const bounded = shorten(value, Math.min(MAX_ISSUE_MESSAGE, budget.remaining));
    budget.remaining -= bounded.length;
    return bounded;
  }
  if (typeof value === 'function' || typeof value === 'symbol') return undefined;
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) {
    const bounded: unknown[] = [];
    for (let i = 0; i < value.length && budget.remaining > 0; i++) {
      bounded.push(boundIssueMetadata(value[i], budget, depth + 1));
    }
    return bounded;
  }
  const record = value as Record<string, unknown>;
  const entries: [string, unknown][] = [];
  for (const key in record) {
    if (budget.remaining <= 1) break;
    if (!Object.hasOwn(record, key)) continue;
    const boundedKey = shorten(key, Math.min(MAX_ISSUE_MESSAGE, budget.remaining - 1));
    budget.remaining -= boundedKey.length;
    let property = record[key];
    if (record.code === 'unrecognized_keys') {
      if (key === 'message') property = formatInputIssueMessage({ code: 'unrecognized_keys' });
      if (key === 'keys' && Array.isArray(property)) property = property.slice(0, MAX_ISSUE_KEYS);
    }
    entries.push([boundedKey, boundIssueMetadata(property, budget, depth + 1)]);
  }
  return Object.fromEntries(entries);
}

export function serializeZodIssues(issues: readonly ZodIssue[]) {
  return Array.from(boundedInputIssues(issues), ({ issue, path, code, unknownKey }) => {
    if (code === 'unrecognized_keys') {
      // Each expanded issue describes one field. Copying the full list would multiply the payload.
      const keys = unknownKey === undefined ? [] : [shorten(unknownKey, MAX_ISSUE_MESSAGE)];
      return { path, message: formatInputIssueMessage(issue, unknownKey), code, keys };
    }
    const { path: _path, message, code: _code, ...metadata } = issue;
    const boundedMetadata = boundIssueMetadata(metadata, { remaining: MAX_ISSUE_METADATA_SIZE }) as Record<string, unknown>;
    return { ...boundedMetadata, path, message: shorten(message, MAX_ISSUE_MESSAGE), code };
  });
}

export function formatCollectedInputIssues(issues: ReturnType<typeof collectInputIssues>): string {
  const message = issues.map(({ path, message }) => {
    const field = path.length ? path.map((part) => fieldLabel(String(part))).join(' / ') : '资料';
    return `${field}：${message}`;
  }).join('\n');
  return shorten(message, MAX_INPUT_MESSAGE);
}

export function formatInputError(error: unknown): string {
  if (error && typeof error === 'object' && 'issues' in error && Array.isArray(error.issues)) {
    const first: unknown = error.issues[0];
    if (error instanceof Error && typeof first === 'object' && first !== null
        && 'path' in first && typeof first.path === 'string') return error.message;
    return formatCollectedInputIssues(collectInputIssues(error.issues));
  }
  if (error instanceof SyntaxError) return '参数格式有误，请检查输入内容。';
  if (error instanceof Error) {
    const msg = error.message.trim();
    if (msg && /[\u4e00-\u9fff]/.test(msg)) return msg;
    return '排盘参数有误或计算未完成，请检查输入资料。';
  }
  return '计算失败';
}
