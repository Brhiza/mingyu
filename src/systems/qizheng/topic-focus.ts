import { formatCappedList } from '../shared/list-format';
import { solarContactLabel } from './solar-state';
import {
  isGenericOverviewOnly,
  parseQuestionContext,
  stripNegatedClauses,
  stripQuestionBackground,
  type QuestionTopic,
} from '../question-context';
import { civilYmdFromIso, resolveIsMinor, sanitizeMinorRomanceWording } from '../minor-guard';
import type { QizhengData } from '../qizheng';
import { isNodeOppositionPair } from './prompt-compact-fortune';
import {
  QIZHENG_PALACE_RULERS,
  qizhengBranchOffset,
  qizhengStarName,
  transformRelation,
} from './tradition';

export type QizhengTopicKey = Exclude<QuestionTopic, 'general'>;
type Star = QizhengData['stars'][number];
type Palace = QizhengData['twelvePalaces'][number];

const TOPIC_SPECS: Record<QizhengTopicKey, { label: string; palaces: readonly string[]; note?: string }> = {
  shiye: { label: '事业职场', palaces: ['官禄', '命宫'] },
  caifu: { label: '财富田宅', palaces: ['财帛', '田宅', '福德'] },
  ganqing: { label: '感情伴侣', palaces: ['妻妾', '男女'] },
  academic: { label: '学业功名', palaces: ['官禄', '迁移', '相貌'] },
  house: { label: '田宅置业', palaces: ['田宅', '福德'] },
  guaishen: { label: '疾厄调摄', palaces: ['疾厄', '命宫'], note: '（传统体质参考，非医疗诊断）' },
  travel: { label: '迁移远行', palaces: ['迁移', '相貌'] },
  lost: { label: '失物寻觅', palaces: ['财帛', '田宅', '奴仆'] },
  litigation: { label: '官非词讼', palaces: ['官禄', '疾厄', '奴仆'] },
  family: { label: '六亲家室', palaces: ['男女', '兄弟', '田宅'] },
  social: { label: '人际交游', palaces: ['兄弟', '奴仆', '迁移'] },
  decision: { label: '谋断抉择', palaces: ['命宫', '官禄', '福德'] },
};

const TC_PAIRS =
  '財财運运資资產产買买賣卖裝装風风遺遗還还來来選选決决擇择體体學学考考證证試试醫医診诊復复戀恋愛爱侶侣親亲長长輩辈孫孙兒儿'
  + '際际貴贵糾纠紛纷訟讼勝胜敗败問问勢势怎怎樣样麼么嗎吗這这裡里裏里進进遷迁國国飛飞車车馬马錢钱賺赚虧亏損损債债帳账賬账談谈'
  + '職职調调動动換换離离創创簽签約约營营關关係系處处結结緣缘曖暧單单脫脱異异爛烂領领讀读碩硕錄录畢毕論论習习備备獎奖養养壓压'
  + '緒绪護护衛卫喬乔廳厅臥卧門门遊游駕驾丟丢尋寻鑰钥貓猫師师賠赔償偿報报傳传騙骗媽妈閨闺脈脉謠谣謗谤擠挤兌兑該该應应繼继續续'
  + '棄弃堅坚幫帮盤盘綜综況况題题說说釋释請请評评範范圍围測测統统細细節节專专軸轴實实狀状態态歲岁歷历數数據据術术餘余祿禄陰阴'
  + '陽阳羅罗計计過过與与為为會会夠够沒没無无甚甚個个兩两幾几壞坏穩稳順顺難难險险機机轉转變变發发现现經经濟济銀银幣币鄰邻區区'
  + '鄉乡鎮镇內内課课績绩級级藥药傷伤悶闷煩烦覺觉夢梦衝冲災灾禍祸盜盗竊窃賊贼搶抢毀毁斷断絕绝氣气質质週周';
const TC_MAP = new Map<string, string>();
for (let i = 0; i < TC_PAIRS.length; i += 2) TC_MAP.set(TC_PAIRS[i]!, TC_PAIRS[i + 1]!);

function toSimplified(text: string): string {
  let out = '';
  for (const ch of text) out += TC_MAP.get(ch) ?? ch;
  return out;
}

const GENERIC_QUESTION_RE = /^(?:问题|原问题|追问|请解释这张盘|请帮我整体看一下命盘|整体运势(?:如何|怎么样)?|最近整体运势(?:如何|怎么样)?|整体形势(?:如何|怎么样)?|综合(?:看|分析)(?:一下)?(?:命盘|此盘|这张盘|七政四余盘)?|请综合(?:整理|分析)(?:我的)?命盘(?:结构|特点)?)$/u;

const FALLBACK_TOPIC_RULES: ReadonlyArray<readonly [QizhengTopicKey, RegExp]> = [
  ['lost', /(?:失物|遗失|寻人|走失|弄丢|丢了|找不到|不见了|落在哪|找回)/u],
  ['litigation', /(?:官非|官司|诉讼|词讼|起诉|仲裁|维权|纠纷|被告|原告|法院|律师|扯皮)/u],
  ['guaishen', /(?:生病|疾病|健康|身体|看病|就医|手术|体检|康复|痊愈|失眠|亚健康|调理|调养|睡不好|没精神)/u],
  ['academic', /(?:考试|考研|考公|考编|高考|中考|留学|录取|上岸|学业|升学|论文|答辩|成绩|备考|读研|读书)/u],
  ['house', /(?:家宅|搬家|乔迁|买房|卖房|租房|装修|住宅|房子|宅运|阳宅|置业|看房)/u],
  ['travel', /(?:出行|出差|旅游|旅行|远行|出国|自驾|航班|出发|动身|外出)/u],
  ['family', /(?:父母|爸妈|父亲|母亲|长辈|子女|孩子|儿子|女儿|备孕|怀孕|婆媳|家人|家庭|亲戚|手足|兄弟姐妹)/u],
  ['social', /(?:人际|社交|小人|是非|贵人|朋友|闺蜜|室友|人脉|穿小鞋|口碑)/u],
  ['ganqing', /(?:感情|婚姻|恋爱|复合|分手|离婚|结婚|对象|伴侣|桃花|正缘|相亲|暗恋|暧昧|脱单|另一半)/u],
  ['caifu', /(?:求财|财运|财富|赚钱|投资|理财|股票|基金|盈利|亏损|回款|尾款|讨债|借钱|欠款|生意|发财|攒钱|手头紧|收入|开销)/u],
  ['shiye', /(?:事业|工作|职场|跳槽|升职|晋升|求职|面试|录用|创业|签单|转行|离职|offer|薪资|上班|干嘛|干啥)/iu],
  ['decision', /(?:该不该|要不要|去还是留|选哪|二选一|抉择|做决定|取舍|留在这|怎么选|纠结)/u],
];

const LITIGATION_RE = /(?:官司|诉讼|词讼|仲裁|打官司|维权|法院|律师|起诉|官非)/u;
const SOCIAL_OVERRIDE_RE = /(?:人际|贵人|朋友|人脉|小鞋|小人|相处|口碑|是非)/u;
const CAREER_ANCHOR_RE = /(?:升职|跳槽|求职|面试|创业|签单|晋升|裁员|转行|业绩|项目|签约|合同|工作|事业|业务|老板|offer|薪资)/iu;
const REMAINDER_SET = new Set(['紫炁', '月孛', '罗睺', '计都']);

function normalizeQizhengSemantic(question: string): string {
  const simplified = toSimplified(stripQuestionBackground(question));
  if (!simplified) return '';
  const preClean = parseQuestionContext(simplified).cleanQuestion.replace(/[？?！!。，,\s]+$/u, '').trim();
  if (!preClean || GENERIC_QUESTION_RE.test(preClean) || isGenericOverviewOnly(preClean)) return '';
  const semantic = stripNegatedClauses(preClean).replace(/\s+/g, ' ').replace(/[？?！!。，,\s]+$/u, '').trim();
  return !semantic || GENERIC_QUESTION_RE.test(semantic) || isGenericOverviewOnly(semantic) ? '' : semantic;
}

function resolvePrimaryFromParsed(
  parsed: ReturnType<typeof parseQuestionContext>,
  semantic: string,
): QizhengTopicKey | null {
  if (LITIGATION_RE.test(semantic)) return 'litigation';
  if (parsed.inferredTopic !== 'general') {
    if (parsed.inferredTopic === 'shiye' && SOCIAL_OVERRIDE_RE.test(semantic) && !CAREER_ANCHOR_RE.test(semantic)) {
      return 'social';
    }
    return parsed.inferredTopic;
  }
  if (/(?:整体|综合|全面)(?:运势|形势|情况|看盘|命盘|状态)/u.test(semantic)) return null;
  const hit = FALLBACK_TOPIC_RULES.find(([, re]) => re.test(semantic));
  return hit ? hit[0] : null;
}

export function resolveQizhengTopicFocus(question: string): QizhengTopicKey | null {
  const semantic = normalizeQizhengSemantic(question);
  if (!semantic) return null;
  return resolvePrimaryFromParsed(parseQuestionContext(semantic), semantic);
}

export function resolveQizhengTopicFocuses(question: string): QizhengTopicKey[] {
  const semantic = normalizeQizhengSemantic(question);
  if (!semantic) return [];
  const parsed = parseQuestionContext(semantic);
  const primary = resolvePrimaryFromParsed(parsed, semantic);
  if (!primary) return [];
  const topics: QizhengTopicKey[] = [primary];
  for (const cand of parsed.allTopics ?? []) {
    if (cand === 'general') continue;
    let mapped: QizhengTopicKey = cand;
    if (mapped === 'shiye' && SOCIAL_OVERRIDE_RE.test(semantic) && !CAREER_ANCHOR_RE.test(semantic)) {
      mapped = 'social';
    }
    if (!topics.includes(mapped)) {
      topics.push(mapped);
      if (topics.length >= 2) break;
    }
  }
  return topics;
}

export function detectQizhengMinor(data: QizhengData, question: string): boolean {
  const flowInput = data.input.flow;
  const flowAt = flowInput && 'at' in flowInput ? flowInput.at : undefined;
  const flowYear = (data.flowing?.time as { flowYear?: number } | undefined)?.flowYear
    ?? (flowInput && 'year' in flowInput ? flowInput.year : undefined);
  const refCivil = civilYmdFromIso(flowAt, false)
    ?? (typeof flowYear === 'number' && Number.isFinite(flowYear) ? { year: flowYear, month: 6, day: 15 } : civilYmdFromIso(undefined, true));
  return resolveIsMinor({ birth: data.input.birth, ref: refCivil, question });
}

const sanitizeQizhengMinor = (line: string) =>
  sanitizeMinorRomanceWording(line).replace(/感情伴侣/gu, '同伴互动');

function safeTransformRel(from: string, to: string): string {
  const f = qizhengStarName(from), t = qizhengStarName(to);
  return f && t ? transformRelation(f, t).replace('比和', '比') : '';
}

function enNanRoleToMing(canonical: string, data: QizhengData): string {
  const mingCanonical = qizhengStarName(data.mingZhu) ?? data.mingZhu;
  if (canonical === mingCanonical) return '命主';
  if (data.enNan.enStars.includes(canonical)) return '恩';
  if (data.enNan.yongStars.includes(canonical)) return '用';
  if (data.enNan.chouStars.includes(canonical)) return '仇';
  if (data.enNan.nanStars.includes(canonical)) return '难';
  return '比';
}

function rulerRelationLabel(canonical: string, data: QizhengData): string {
  const mingCanonical = qizhengStarName(data.mingZhu) ?? data.mingZhu;
  const duCanonical = qizhengStarName(data.mingDu.duZhu) ?? data.mingDu.duZhu;
  const mRole = enNanRoleToMing(canonical, data);
  const dRole = canonical === duCanonical ? '度主' : (safeTransformRel(duCanonical, canonical) || '比');
  if (canonical === mingCanonical && canonical === duCanonical) return '命度同主';
  return `对命${mRole}/命度${dRole}`;
}

function starStatusTags(star: Star, data: QizhengData, palaceRuler?: string): string[] {
  const canonical = qizhengStarName(star.name) ?? star.name;
  const tags: string[] = [star.dignity && star.dignity !== '—' ? star.dignity : '余奴'];
  const motion = (star as Star & { motionState?: string }).motionState;
  if (star.retrograde) tags.push(canonical === '罗睺' || canonical === '计都' ? '常逆' : motion === '留' ? '逆留' : '逆');
  else if (motion === '留') tags.push('顺留');

  const solar = solarContactLabel(star);
  if (solar) tags.push(solar);
  if (canonical === '紫炁') {
    const tItem = data.tenStemTransforms.transforms.find((t) => t.star === canonical);
    tags.push(tItem?.remainderOffends || data.enNan.yuNuStars.includes(canonical) ? '紫炁祥瑞(不作凶犯)' : '紫炁祥瑞');
  } else if (REMAINDER_SET.has(canonical)) {
    const tItem = data.tenStemTransforms.transforms.find((t) => t.star === canonical);
    const sameElementAsRuler = Boolean(palaceRuler && safeTransformRel(palaceRuler, canonical) === '比');
    if (tItem?.remainderOffends) tags.push('余奴犯主');
    else if (data.enNan.yuNuStars.includes(canonical) || sameElementAsRuler) {
      tags.push(data.enNan.enStars.includes(canonical) ? '余奴居恩' : tItem?.controlledBy.length ? '余奴受制' : '防余奴犯主');
    }
  }
  return tags;
}

function branchRelLabel(fromBranch: string, toBranch: string): '正守' | '对冲' | '拱照' | '刑照' | '' {
  const off = qizhengBranchOffset(fromBranch, toBranch);
  return off === 0 ? '正守' : off === 6 ? '对冲' : (off === 4 || off === 8) ? '拱照' : (off === 3 || off === 9) ? '刑照' : '';
}

function describePalaceTransforms(data: QizhengData, targetPalaces: readonly Palace[]): string {
  const targetNames = new Set(targetPalaces.map((p) => p.palace));
  const primary = targetPalaces[0]!;
  const occupants: string[] = [];
  const careList: string[] = [];

  for (const item of data.tenStemTransforms.transforms) {
    if (!item.signBranch || !item.palace) continue;
    const hitPalace = targetPalaces.find((p) => p.signBranch === item.signBranch);
    const tags = [item.inGovernedPalace ? '入库' : '', item.inSensitivePalace ? '临忌宫' : '', item.turnsDifficult ? '转难' : ''].filter(Boolean).join('·');
    if (hitPalace) {
      occupants.push(`${item.role}${item.star}落${hitPalace.palace}${tags ? `(${tags})` : ''}`);
      continue;
    }
    const rel = branchRelLabel(item.signBranch, primary.signBranch);
    if (rel === '对冲' || rel === '拱照' || item.governedPalaces.some((p) => targetNames.has(p)) || item.favorsPalaces.some((p) => targetNames.has(p))) {
      const verb = rel === '对冲' ? `照${primary.palace}` : rel === '拱照' ? `拱${primary.palace}` : `主${item.governedPalaces.join('/')}`;
      careList.push(`${item.role}${item.star}(${item.palace}·${verb})`);
    }
  }
  return [
    occupants.length ? `化曜直落：${occupants.join('、')}` : '',
    careList.length ? `化曜关照：${formatCappedList(careList, 6, { sep: '、', unit: '项' })}` : '',
  ].filter(Boolean).join('；') || '十干化曜未直落或照拱主轴宫';
}

function describeLimitsContact(
  data: QizhengData,
  limits: NonNullable<QizhengData['timeLords']>,
  targetPalaces: readonly Palace[],
  primaryRuler: string,
  visibleTransits: QizhengData['aspects'],
): string {
  const primary = targetPalaces[0]!;
  const major = limits.currentMajorLimit ?? limits.dongweiStandard?.activeLimit;
  const parts: string[] = [];

  if (major) {
    const limitDuZhu = limits.currentMajorLimit ? (qizhengStarName(limits.currentMajorLimit.limitDuZhu) ?? limits.currentMajorLimit.limitDuZhu) : undefined;
    const palaceMaster = QIZHENG_PALACE_RULERS[major.signBranch];
    const majorStar = limitDuZhu ?? (palaceMaster ? (qizhengStarName(palaceMaster) ?? palaceMaster) : '');
    const hitTags = targetPalaces.map((tp) => {
      const r = branchRelLabel(major.signBranch, tp.signBranch);
      return r ? `${r}${tp.palace}` : '';
    }).filter(Boolean);
    const starRel = majorStar === primaryRuler ? '同主' : (safeTransformRel(primaryRuler, majorStar) || '比');
    const aspectHit = data.aspects.find((a) =>
      a.type !== '六合' && !isNodeOppositionPair(a.star1, a.star2)
      && (((qizhengStarName(a.star1) ?? a.star1) === majorStar && (qizhengStarName(a.star2) ?? a.star2) === primaryRuler)
        || ((qizhengStarName(a.star2) ?? a.star2) === majorStar && (qizhengStarName(a.star1) ?? a.star1) === primaryRuler)));
    const limitLabel = limits.currentMajorLimit ? `${limits.currentMajorLimit.limitXiu}宿` : '定式';
    parts.push(`洞微大限${major.signBranch}宫${major.palace}(${limitLabel}·限主${majorStar}对${primary.palace}主${starRel}${aspectHit ? `/${aspectHit.type}` : ''})：${hitTags.join('·') || '旁宫缓行'}`);
  }

  const minor = limits.currentMinorLimit;
  if (minor) {
    const minorMasterShort = QIZHENG_PALACE_RULERS[minor.signBranch] ?? '';
    const minorMaster = qizhengStarName(minorMasterShort) ?? minorMasterShort;
    const minorHits = targetPalaces.map((tp) => {
      const r = branchRelLabel(minor.signBranch, tp.signBranch);
      return r ? `${r}${tp.palace}` : '';
    }).filter(Boolean);
    const minorRel = minorMaster === primaryRuler ? '同主' : safeTransformRel(primaryRuler, minorMaster);
    const annualHit = limits.annualPalace ? branchRelLabel(limits.annualPalace.signBranch, primary.signBranch) : '';
    const targetSet = new Set<string>([
      primaryRuler,
      qizhengStarName(data.mingZhu) ?? data.mingZhu,
      qizhengStarName(data.mingDu.duZhu) ?? data.mingDu.duZhu,
      ...data.stars
        .filter((s) => targetPalaces.some((tp) => tp.palace === s.palace || tp.signIndex === s.signIndex))
        .map((s) => qizhengStarName(s.name) ?? s.name),
    ]);
    const flowHits = visibleTransits
      .filter((t) => t.orb <= 3 && targetSet.has(qizhengStarName(t.star2.replace(/^本命/u, '')) ?? ''))
      .map((t) => {
        const s2 = qizhengStarName(t.star2.replace(/^本命/u, '')) ?? t.star2;
        const tag = s2 === primaryRuler ? `${primary.palace}主` : t.star2.replace(/^本命/u, '');
        return `${t.star1}${t.type}${tag}`;
      });
    const dedupFlowHits = [...new Set(flowHits)];
    const flowNote = dedupFlowHits.length ? `｜${formatCappedList(dedupFlowHits, 4, { sep: '、', unit: '条' })}` : '';
    parts.push(`小限飞星${minor.signBranch}宫${minor.palace}(主${minorMaster}${minorRel ? `·${minorRel}` : ''})：${minorHits.join('·') || '旁宫'}${annualHit ? `｜太岁${limits.annualBranch}${annualHit}${primary.palace}` : ''}${flowNote}`);
  }
  return parts.length ? `行限联动：${parts.join('；')}。` : '';
}

function resolveQizhengSpecForTopic(topic: QizhengTopicKey, isMinor: boolean) {
  return isMinor && topic === 'ganqing'
    ? { label: '同伴人际', palaces: ['兄弟', '福德'] as const, note: '（未成年人成长与同伴人际互动提示，不作婚恋推论）' }
    : TOPIC_SPECS[topic];
}

function summarizeQizhengTargets(
  data: QizhengData,
  targetPalaces: readonly Palace[],
  starByCanonical: ReadonlyMap<string, Star>,
) {
  const rulerItems: string[] = [];
  const occupantItems: string[] = [];
  let primaryRuler = '';

  for (const palace of targetPalaces) {
    const shortRuler = QIZHENG_PALACE_RULERS[palace.signBranch] ?? '';
    const rulerCanonical = qizhengStarName(shortRuler) ?? shortRuler;
    if (!primaryRuler) primaryRuler = rulerCanonical;
    const rulerStar = starByCanonical.get(rulerCanonical);
    rulerItems.push(rulerStar
      ? `${palace.palace}${palace.signBranch}宫主${rulerCanonical}飞${rulerStar.palace}[${starStatusTags(rulerStar, data).join('·')}·${rulerRelationLabel(rulerCanonical, data)}]`
      : `${palace.palace}${palace.signBranch}宫主${rulerCanonical}`);

    const starText = data.stars
      .filter((s) => s.palace === palace.palace || s.signIndex === palace.signIndex)
      .map((s) => `${s.name}[${starStatusTags(s, data, rulerCanonical).join('·')}]`)
      .join('、') || '无驻星';
    occupantItems.push(`${palace.palace}(${starText})`);
  }
  return { rulerItems, occupantItems, primaryRuler };
}

export function buildQizhengTopicFocusBlock(
  data: QizhengData,
  question: string,
  limits?: QizhengData['timeLords'] | null,
  visibleTransits: QizhengData['aspects'] = [],
): string {
  const topics = resolveQizhengTopicFocuses(question);
  const topic = topics[0];
  if (!topic) return '';

  const isMinor = detectQizhengMinor(data, question);
  const spec = resolveQizhengSpecForTopic(topic, isMinor);
  const palaceByName = new Map(data.twelvePalaces.map((p) => [p.palace, p]));
  const targetPalaces = spec.palaces.map((name) => palaceByName.get(name)).filter((p): p is Palace => Boolean(p));
  if (!targetPalaces.length) return '';

  const starByCanonical = new Map(data.stars.map((s) => [qizhengStarName(s.name) ?? s.name, s]));
  const { rulerItems, occupantItems, primaryRuler } = summarizeQizhengTargets(data, targetPalaces, starByCanonical);

  const lines = [
    `【七政占事专轴·${spec.label}】`,
    `宫主定位：${rulerItems.join('；')}。${spec.note ?? ''}`,
    `宫星化曜：${occupantItems.join('；')}｜${describePalaceTransforms(data, targetPalaces)}。`,
  ];
  const limitLine = limits ? describeLimitsContact(data, limits, targetPalaces, primaryRuler, visibleTransits) : '';
  if (limitLine) lines.push(limitLine);

  const secondaryTopic = topics[1];
  if (secondaryTopic) {
    const secSpec = resolveQizhengSpecForTopic(secondaryTopic, isMinor);
    if (secSpec.label !== spec.label) {
      const primaryPalaceNames = new Set(targetPalaces.map((p) => p.palace));
      const secPalaces = secSpec.palaces
        .filter((name) => !primaryPalaceNames.has(name))
        .map((name) => palaceByName.get(name))
        .filter((p): p is Palace => Boolean(p));
      if (secPalaces.length) {
        const sec = summarizeQizhengTargets(data, secPalaces, starByCanonical);
        lines[1] = `${lines[1]}｜兼看专轴·${secSpec.label}：${sec.rulerItems.join('；')}·${sec.occupantItems.join('；')}。${secSpec.note ?? ''}`;
      } else {
        lines[1] = `${lines[1]}｜兼看专轴·${secSpec.label}（同涉${secSpec.palaces.join('/')}宫，详参上列宫主与化曜）。${secSpec.note ?? ''}`;
      }
    }
  }
  return (isMinor ? lines.map(sanitizeQizhengMinor) : lines).join('\n');
}
