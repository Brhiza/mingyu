import { parseQuestionContext, stripNegatedClauses, stripQuestionBackground, type QuestionTopic } from '../question-context';
import { civilYmdFromIso, resolveIsMinor, sanitizeMinorRomanceWording } from '../minor-guard';
import type { SynastryRelationship } from '../focus-presets';
import { evaluateSanKuWithRyohan } from './ryohan';
import type { SuyaoData, SuyaoMansionInfo, SuyaoRelationType } from '../suyao';

type FocusTopic = Exclude<QuestionTopic, 'general'>;
type RelContext = 'parentChild' | 'workCollab' | 'romance' | 'general';

function detectSuyaoMinor(data: SuyaoData, question: string): boolean {
  const refCivil = data.input.targetDate ?? data.timing?.referenceDate ?? civilYmdFromIso(undefined, true);
  return resolveIsMinor({ births: [data.input.person1, data.input.person2], ref: refCivil, question });
}

const TOPIC_TITLES: Record<FocusTopic, string> = {
  shiye: '事业',
  caifu: '财富',
  ganqing: '感情',
  guaishen: '健康',
  academic: '学业',
  house: '家宅',
  travel: '出行',
  lost: '失物',
  litigation: '官非',
  family: '家庭',
  social: '人际',
  decision: '抉择',
};

const CATEGORY7_CUE: Record<SuyaoMansionInfo['category7'], { focus: string; caution: string }> = {
  和善: { focus: '温润凝聚、善以礼和促成共识', caution: '勿因顾全大局而退让过甚' },
  安重: { focus: '沉稳守成、抗压承托力厚实', caution: '忌因循惯性而错失调头窗口' },
  急速: { focus: '敏锐决断、起势推进迅捷', caution: '慎防求快跳步或忽略细节校核' },
  轻躁: { focus: '灵动变通、直觉嗅觉敏锐', caution: '防思虑起伏多变、定力受扰' },
  刚柔: { focus: '外柔内刚、有原则亦能周旋', caution: '防反复权衡消耗精力' },
  毒害: { focus: '破局锐利、遇阻自保与排险力强', caution: '言辞与手段宜留缓冲、忌硬碰' },
  猛恶: { focus: '果决开疆、主导执行气魄足', caution: '谨防好胜掌控过强伤及协作' },
};

const QUADRANT_CUE: Record<SuyaoMansionInfo['quadrant'], string> = {
  东方苍龙: '东方苍龙象主生发开创与破局拓展',
  北方玄武: '北方玄武象主蓄势沉淀与风控隐守',
  西方白虎: '西方白虎象主果断肃整与规则立界',
  南方朱雀: '南方朱雀象主外显表达与礼文传播',
};

const SYNASTRY_BY_REL: Record<SuyaoRelationType, Record<RelContext, string>> = {
  安坏: {
    parentChild: '安坏主代际管束与承接张力：坏方主导规矩但需防言语过重压抑，安方顺从承接之余应保留独立表达空间',
    workCollab: '安坏主权责落差：坏方宜担拍板与推进主责并克制强势指令，安方须书面明确权责边界防被动兜底',
    romance: '安坏主吸引与掌控拉扯：坏方收敛锐气与主导欲、安方建立清晰底线，忌以隐忍换表面和谐',
    general: '安坏张力显明：坏方节制主导、安方立稳边界，互动重在彼此尊重',
  },
  荣亲: {
    parentChild: '荣亲主家族亲厚互助：荣方侧重资源托举与格局引导，亲方给予日常体贴回馈，长幼各安其位',
    workCollab: '荣亲利长期共创搭档：荣方主外拓资源、亲方稳内控盘，宜趁顺流期定下分润与分工细则',
    romance: '荣亲主温情契合与彼此滋养：荣方助力对方成长、亲方提供情绪归属，慎防因太顺而懒于深度沟通',
    general: '荣亲温和互助：彼此易生归属感与扶助意愿，适合长期共建',
  },
  危成: {
    parentChild: '危成主期望落差与磨砺成长：成方赋能长进、危方触发规矩与自律考验，长幼沟通重在少施压、多给试错缓冲',
    workCollab: '危成典型事业共利格局：成方助资源兑现、危方承担风控与试炼变量，须先签清风控与对价条款',
    romance: '危成主机遇与心性磨合共存：成方带来现实助力、危方考验耐心与信任，忌在高压期轻言决断',
    general: '危成兼具成事契机与波动试炼：借成方兑现资源、以规则稳住危方变量',
  },
  友衰: {
    parentChild: '友衰主亲子轻松互动与陪伴共鸣：友方带来活力启发、衰方多承担耐心倾听，惟立规矩与日常琐事须守长幼分寸防双双松散',
    workCollab: '友衰长于创意脑暴与轻协作：友方破题生趣、衰方细化收口，落地执行节点仍需明定时间表与交付标准',
    romance: '友衰主精神投契与相处松弛：重在保持对话新鲜感之余补齐现实责任分工，勿只谈感受不落地',
    general: '友衰相处轻松投契：宜借灵感共振推动事务，同时补齐现实落地节奏',
  },
  业胎: {
    parentChild: '业胎主深层代际羁绊：一方如业牵引承责、一方如胎承接延续，重在以温和边界替代无意识捆绑',
    workCollab: '业胎默契跨周期协同：无需多言即懂彼此意图，但权责归属与退出机制仍须白纸黑字落定',
    romance: '业胎宿缘深厚且相互牵引：易有强烈熟悉感与长期绑定期望，关键在各自保持独立节奏',
    general: '业胎连结深重：步调易相互牵动，需兼顾独立空间与明确约定',
  },
  命之星: {
    parentChild: '命之星主脾性高度相近：既能一眼看懂彼此习惯，也最易因固执己见在同一件事上互不相让',
    workCollab: '命之星主思维同频：极利快速对齐共识，但决策易同向盲区扎堆，宜引入外部复核视角',
    romance: '命之星同频共振：理解彼此近乎本能，相处关键在避免双双较劲、主动错开强势时段',
    general: '命之星同宿同频：共鸣极快，惟须留意性格盲区重叠与彼此较劲',
  },
};

function resolveRelContext(topic: QuestionTopic, semantic: string, rel?: SynastryRelationship, isMinor = false): RelContext {
  if (rel === 'children' || rel === 'parents') return 'parentChild';
  if (topic === 'family' && rel !== 'marriage' && rel !== 'inlaws' && /(?:亲子|育儿|孩子|子女|儿子|女儿|父母|长辈|带娃)/.test(semantic)) {
    return 'parentChild';
  }
  if (rel === 'workplace' || rel === 'career' || rel === 'mentor' || topic === 'shiye' || topic === 'caifu' || topic === 'social') {
    return 'workCollab';
  }
  if (!isMinor && (rel === 'marriage' || topic === 'ganqing')) return 'romance';
  return 'general';
}

function formatDayTiming(data: SuyaoData, showDuty28: boolean): string {
  const { year, month, day } = data.timing;
  const relLabel = (r: { relation: string; distanceTier: string | null }) => `${r.distanceTier ?? ''}${r.relation}`;
  const ryohanCue = day.isRyohan
    ? `当日入历表凌犯期${day.relation.rokugai ? `（触六害·${day.relation.rokugai}，大凶严避冒进）` : day.relation.isReversed ? '（常规吉凶逆转，谨防反常波动）' : ''}`
    : month.ryohan
      ? `非凌犯日（本月农历${month.ryohan.startLunarDay}–${month.ryohan.endLunarDay}日为凌犯期）`
      : '本月无历表凌犯期';
  const tags = [...(data.targetDay?.specialDayTags ?? []), ...data.person1.specialDayTags.map((t) => t.replace(/（.*$/u, ''))];
  const specialHit = [...new Set(tags.filter((t) => /甘露|金刚峰|罗刹/.test(t)))];
  const specialCue = specialHit.length ? `；特殊日值「${specialHit.join('、')}」` : '';
  const duty = data.mansions28.targetDuty;
  const dutyText = showDuty28 ? `；28宿值日「${duty.fullName}·${duty.luck}」` : '';
  return `流年${year.mansion.name}(${relLabel(year.relation)})→流月${month.mansion.name}(${relLabel(month.relation)})→流日${day.mansion.name}(${relLabel(day.relation)})，${ryohanCue}${dutyText}${specialCue}`;
}

/** 生成宿曜 12 类占事专轴与双人关系转译区块；单盘通用或空问题返回空串（合盘含泛问兜底）。 */
export function buildSuyaoTopicFocusBlock(
  data: SuyaoData, question: string,
  { preferSidereal, compareNatal, showTraditionalBlock }: {
    preferSidereal?: boolean; compareNatal?: boolean; showTraditionalBlock?: boolean;
  } = {},
): string {
  const trimmed = question.trim();
  if (!trimmed) return '';
  const ctx = parseQuestionContext(trimmed);
  const isSynastry = data.mode === 'synastry' && Boolean(data.synastry && data.person2);
  if (ctx.inferredTopic === 'general' && !isSynastry) return '';
  const semantic = stripNegatedClauses(stripQuestionBackground(trimmed));
  const isMinor = detectSuyaoMinor(data, trimmed);
  const showDuty28 = showTraditionalBlock || Boolean(data.input.targetDate) || /(?:演禽|二十八宿|值日|黄历|择日|吉日)/u.test(semantic);

  const p1 = data.person1;
  const natal = preferSidereal ? p1.siderealMansion : p1.lunarMansion;
  const sidereal = p1.siderealMansion;
  const catCue = CATEGORY7_CUE[natal.category7] ?? { focus: '秉持本命宿性特质', caution: '稳妥行事并多方查证' };
  const quadCue = QUADRANT_CUE[natal.quadrant];
  const caliberNote = preferSidereal ? `恒星真宿${natal.fullName}(${natal.category7})${p1.clockProvided ? '' : '为正午估算'}，流年流月另依农历`
    : compareNatal ? `农历宿${natal.fullName}(${natal.category7})与恒星真宿${sidereal.fullName}(${sidereal.category7})并列，以下宿性按农历宿`
    : p1.dualCaliberMatch
    ? `双口径同落${natal.fullName}(${natal.quadrant}·${natal.category7})，表里宿性一致`
    : `农历宿${natal.fullName}(${natal.category7})承接流年/流月，恒星真宿${sidereal.fullName}(${sidereal.category7})映照内在实感（不跨系相减）`;
  const timingLine = (preferSidereal || compareNatal ? '农历历表：' : '') + formatDayTiming(data, showDuty28);
  const titleLabel = ctx.inferredTopic === 'general'
    ? '双人合盘'
    : (isMinor && ctx.inferredTopic === 'ganqing' ? '同伴人际' : TOPIC_TITLES[ctx.inferredTopic as FocusTopic]);

  if (isSynastry && data.synastry && data.person2) {
    const relCtx = resolveRelContext(ctx.inferredTopic, semantic, ctx.synastryRelationship, isMinor);
    const lRel = data.synastry.lunarRelation;
    const sRel = data.synastry.siderealRelation;
    const relationship = (rel: typeof lRel, label: string) =>
      `${label}（${p1.name}${rel.aRoleLabel} × ${data.person2!.name}${rel.bRoleLabel}）：${SYNASTRY_BY_REL[rel.relationType][relCtx]}。`;
    const diffCue = data.synastry.relationTypeMatch
      ? `双口径皆呈${lRel.distance ?? ''}${lRel.relationType}`
      : `农历口径呈${lRel.distance ?? ''}${lRel.relationType}，恒星口径呈${sRel.distance ?? ''}${sRel.relationType}`;
    const p2Day = evaluateSanKuWithRyohan(data.timing.day.mansion.index27 - data.person2.lunarMansion.index27, data.timing.day.isRyohan);
    const p2DayLabel = `${p2Day.distanceTier ?? ''}${p2Day.relation}${p2Day.rokugai ? `·六害${p2Day.rokugai}` : ''}`;
    const estimate = !p1.clockProvided || !data.person2.clockProvided ? '恒星口径以缺时方正午为例，须复核日内候选。' : '';
    const line2 = preferSidereal
      ? diffCue + '。' + relationship(sRel, '恒星')
      : compareNatal && !data.synastry.relationTypeMatch
        ? diffCue + '。' + relationship(lRel, '农历') + relationship(sRel, '恒星')
        : relationship(lRel, diffCue);
    const other = preferSidereal ? data.person2.siderealMansion : data.person2.lunarMansion;
    const line3 = `${preferSidereal ? '恒星' : compareNatal ? '农历' : ''}甲方宿性「${natal.category7}」对乙方「${other.category7}」；${timingLine}（乙方流日呈${p2DayLabel}）。`;
    const hasHealthSec = ctx.inferredTopic === 'guaishen' || Boolean(ctx.allTopics?.includes('guaishen'));
    const secHealthNote = hasHealthSec ? '；非医疗诊断，身体不适请及时就医' : '';
    const block = [`【宿曜占事专轴·${titleLabel}】`, estimate + line2, `${line3}${secHealthNote}`].join('\n');
    return isMinor ? sanitizeMinorRomanceWording(block).replace(/情缘/gu, '同伴') : block;
  }

  const topic = ctx.inferredTopic as FocusTopic;

  const dayRel = data.timing.day.relation;
  const isCautionDay = dayRel.polarity === 'inauspicious' || dayRel.polarity === 'extreme_inauspicious';
  let line2 = '';
  let line3 = '';

  switch (topic) {
    case 'shiye':
      line2 = `${caliberNote}；${quadCue}，宜借「${catCue.focus}」立身，同时${catCue.caution}。`;
      line3 = `${timingLine}；${isCautionDay ? '流日或凌犯承压期宜守成核对流程，勿强推新约' : '顺流日旺势推进核心事务与权责落定'}。`;
      break;
    case 'caifu':
      line2 = `求财本命底盘：${natal.fullName}（${natal.category7}·${catCue.focus}），${natal.category7 === '急速' || natal.category7 === '轻躁' ? '防冲动决策与短线散财' : '宜稳扎稳打、严控现金流底线'}。`;
      line3 = `${timingLine}；${dayRel.rokugai ? '六害日严避大额垫资与担保' : isCautionDay ? '流日耗压偏重，宜收紧支出待荣/成吉宿日回款' : '可借值日吉象梳理账款与稳健进账'}。`;
      break;
    case 'ganqing':
      line2 = isMinor
        ? `同伴人际宿性底色：${caliberNote}；本命「${catCue.focus}」，日常与同伴沟通须留意「${catCue.caution}」。`
        : `情缘宿性底色：${caliberNote}；本命「${catCue.focus}」，亲密互动须留意「${catCue.caution}」。`;
      line3 = `${timingLine}；${data.timing.day.isRyohan ? '凌犯波动期情绪易放大误读，宜缓说慢定' : '宜择友/荣/成温和日坦诚沟通需求'}。`;
      break;
    case 'guaishen':
      line2 = `宿曜身心节律参考（非医疗诊断）：${caliberNote}；${natal.category7 === '轻躁' || natal.category7 === '急速' ? '性属灵动偏急，劳心过度易耗神失眠' : natal.category7 === '猛恶' || natal.category7 === '毒害' ? '内火与紧绷度偏高，宜定期泄压放松' : '气机偏稳重，忌久积闷气不宣'}。`;
      line3 = `${timingLine}；${dayRel.rokugai ? '凌犯六害日务必避开熬夜透支与高危奔波' : '顺本命七曜与值日作息节奏调养，慎作情绪化过度操劳'}。`;
      break;
    case 'academic':
      line2 = `治学考运轴：${caliberNote}；${quadCue}，发挥「${catCue.focus}」治学长处，并防「${catCue.caution}」。`;
      line3 = `${timingLine}；${isCautionDay ? '遇衰/坏或凌犯日易分神卡顿，重在复盘错题与稳住心态' : '宜乘荣/成/友日集中攻克重难点与梳理提纲'}。`;
      break;
    case 'house':
      line2 = `人宅安居轴：${natal.fullName}(${natal.quadrant}·${natal.category7})，${natal.category7 === '安重' || natal.category7 === '和善' ? '重宅气安稳与长久秩序' : '对环境变动敏感，宜保持起居动线清简有序'}。`;
      line3 = `${timingLine}；置业搬迁或动工修缮宜避开罗刹日、凌犯六害日及28宿值日凶象，择甘露或成/荣日办理。`;
      break;
    case 'travel':
      line2 = `出行趋避轴：${caliberNote}；本命「${catCue.focus}」，行程规划须${catCue.caution}。`;
      line3 = `${timingLine}；${dayRel.rokugai || dayRel.polarity === 'extreme_inauspicious' ? '当日犯凌犯六害，远行或临行改签风险高，务必提前备选方案' : '结合28宿值日宜忌与流日三九吉凶安排启程节点'}。`;
      break;
    case 'lost':
      line2 = `寻物线索轴：${natal.fullName}(象${natal.imageMetaphor}·${natal.quadrant})，${catCue.focus}但须${catCue.caution}；${p1.dualCaliberMatch ? '心念线索集中' : '留意疏忽时记忆方位与实际置放处之落差'}。`;
      line3 = `${timingLine}；${showDuty28 ? `参28宿值日「${data.mansions28.targetDuty.fullName}（${data.mansions28.targetDuty.quadrant}）」与近期常行路径回溯查找` : `结合流日${data.timing.day.mansion.name}(${data.timing.day.mansion.quadrant})与近期常行路径回溯查找`}。`;
      break;
    case 'litigation':
      line2 = `讼争应对轴：${caliberNote}；遇交涉争端「${catCue.focus}」，同时务必「${catCue.caution}」。`;
      line3 = `${timingLine}；${dayRel.rokugai ? '六害日忌意气硬顶或草率签署和解，先固证留痕' : isCautionDay ? '流日受掣期宜守证据链与法务口径，暂避正面冲突' : '可乘吉宿或金刚峰日稳步推进举证与调解'}。`;
      break;
    case 'family':
      line2 = `家庭伦理轴（严守长幼界限）：${caliberNote}；家务互动发挥「${catCue.focus}」，并留意「${catCue.caution}」。`;
      line3 = `${timingLine}；${data.timing.day.isRyohan ? '凌犯期间家人间易言词反常起摩擦，宜多倾听少下定论' : '顺流月与值日节奏协调家务分工与长幼照护'}。`;
      break;
    case 'social':
      line2 = `人际协作轴：${caliberNote}；外在交往依「${catCue.focus}」聚人缘，防范「${catCue.caution}」。`;
      line3 = `${timingLine}；${isCautionDay ? '衰/坏或凌犯日慎防口舌是非与轻信口头承诺' : '利于在荣/亲/友日约谈合作与拓宽人脉'}。`;
      break;
    case 'decision':
      line2 = `进退抉择轴：${caliberNote}；${quadCue}，决断时借「${catCue.focus}」定方向、戒「${catCue.caution}」。`;
      line3 = `${timingLine}；${data.timing.day.isRyohan || isCautionDay ? '流日未稳或逢凌犯逆转，重大拍板宜延至非凌犯吉宿日再定' : '流年流月与当日吉象相呼应，可按既定方案稳步拍板'}。`;
      break;
  }

  const hasHealthSec = topic !== 'guaishen' && Boolean(ctx.allTopics?.includes('guaishen'));
  const block = [`【宿曜占事专轴·${titleLabel}】`, line2, `${line3}${hasHealthSec ? '；非医疗诊断，身体不适请及时就医' : ''}`].join('\n');
  return isMinor ? sanitizeMinorRomanceWording(block).replace(/情缘/gu, '同伴') : block;
}
