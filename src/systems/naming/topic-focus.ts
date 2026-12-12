import { namingReading } from '../chinese-naming-pool';
import type { NamingDataPayload } from '../chinese-naming-relations';
import { evaluatePhoneticsAndForm, nameReading, type birthForNaming, type nameStructure } from '../naming-foundation';
import {
  isGenericOverviewOnly,
  parseQuestionContext,
  stripNegatedClauses,
  stripQuestionBackground,
} from '../question-context';
import { isSmoothNamingSancai } from '../situation-digest/naming';
import { civilYmdFromIso, hasMinorTextCue, resolveIsMinor } from '../minor-guard';

type NameAnalysis = ReturnType<typeof nameStructure>;
type NameBirthContext = Awaited<ReturnType<typeof birthForNaming>>;

export interface ChineseNameFocusData {
  input: { fullName: string; preferredElements?: string[] };
  birthContext: NameBirthContext;
  preference: { stable: string[]; conditional: string[]; source: string };
  analysis: NameAnalysis;
}

export interface ChineseNameRelationsSummary {
  sancaiFlow: string;
  homophones: string[];
  crossHomophones: string[];
  tabooWarnings: string[];
  toneSummary: string;
  charFavorableHits: string[];
  charAvoidHits: string[];
  charConditionalAvoidHits: string[];
  gridCoordination: string[];
}

export interface ChineseNamingRelationsSummary {
  smoothSancaiCount: number;
  crossHomophoneCandidates: string[];
  tabooAlerts: string[];
}

const ADULT_CUE_RE = /(?:成年|工作|婚恋|结婚|上班|职场|跳槽|公职)/u;

function detectIsMinor(question: string, semantic: string, birthYear?: number, subjectRole?: string): boolean {
  const refCivil = civilYmdFromIso(undefined, true);
  if (resolveIsMinor({ birth: typeof birthYear === 'number' ? { year: birthYear } : undefined, ref: refCivil, question })) {
    return true;
  }
  return subjectRole === '子女晚辈' && !ADULT_CUE_RE.test(semantic);
}

function resolveBirthAvoidElements(
  birthContext: NameBirthContext,
  preference: { stable: string[]; source: string },
): { favorableAll: string[]; avoidElements: string[] } {
  const segments = birthContext?.segments ?? [];
  const common = <T,>(pick: (seg: (typeof segments)[number]) => readonly T[]) =>
    segments.length ? pick(segments[0]).filter((el) => segments.every((seg) => pick(seg).includes(el))) : [];
  const stableUnfav = common((s) => s.unfavorable);
  const usefulUnfav = common((s) => s.usefulGod.unfavorable);
  const manual = preference.source === '用户指定' || preference.source.includes('手动');
  const override = new Set(manual ? preference.stable : []);
  const favorableAll = manual
    ? [...new Set(preference.stable)]
    : [...new Set([...preference.stable, ...(birthContext?.stableUsefulGod ?? [])])].filter((el) => !usefulUnfav.includes(el));
  const rawAvoid = usefulUnfav.length ? usefulUnfav : stableUnfav;
  const avoidElements = [...new Set(rawAvoid)].filter((el) => !override.has(el) && !favorableAll.includes(el));
  return { favorableAll, avoidElements };
}

function gridTag(label: string, g: NameAnalysis['grids'][string]): string {
  return `${label}${g.num}(${g.wuxing}·${g.level ?? '平'})`;
}

/** 根据问句场景生成【姓名占事专轴】；空问句或纯通用泛问返回空串。 */
export function buildChineseNameTopicFocus(
  data: ChineseNameFocusData,
  relations: ChineseNameRelationsSummary,
  question: string,
): string {
  const q = question.trim();
  if (!q) return '';
  const baseQ = stripQuestionBackground(q);
  const semantic = stripNegatedClauses(baseQ);
  if (!semantic.trim() || isGenericOverviewOnly(semantic)) return '';
  const ctx = parseQuestionContext(q);
  const isMinor = detectIsMinor(q, semantic, data.birthContext?.input?.year ?? ctx.birthYear, ctx.subjectRole);

  let scene = '';
  if (/艺名|笔名|网名|花名|商业名|品牌|工作室|主播|艺号|对外称呼|公司|企业|店铺|商号|商标/u.test(semantic)) scene = '艺名商业名';
  else if (isMinor && (ctx.inferredTopic === 'guaishen' || /健康|平安|体弱|安康|调养/u.test(semantic))) scene = '健康平安';
  else if (isMinor && (ctx.inferredTopic === 'academic' || /学业|学习|升学|考试|读书|文昌|成长/u.test(semantic))) scene = '学业成长';
  else if (isMinor || hasMinorTextCue(q)) scene = '新生儿核名';
  else if (!isMinor && /改名|更名|换名|曾用名|现用名|常用名|大名|核名/u.test(semantic)) scene = '成人改名';
  else if (!isMinor && (ctx.inferredTopic === 'shiye' || ctx.inferredTopic === 'caifu' || /事业|职场|工作|升职|晋升|公职|考公|体制|创业|求职|管理|财运|生意/u.test(semantic))) scene = '事业职场';
  else if (ctx.inferredTopic === 'academic' || /学业|学习|升学|考试|考学|高考|中考|考研|读书|文昌|专注/u.test(semantic)) scene = '学业成长';
  else if (!isMinor && (ctx.inferredTopic === 'ganqing' || /婚恋|感情|姻缘|婚姻|恋爱|桃花|脱单|伴侣|夫妻/u.test(semantic))) scene = '婚恋感情';
  else if (ctx.inferredTopic === 'guaishen' || /健康|平安|身体|体弱|调养|安康|顺遂平安/u.test(semantic)) scene = '健康平安';
  if (!scene) return '';

  const { grids, sancaiEvidence, sancai, chars } = data.analysis;
  const pf = evaluatePhoneticsAndForm(chars);
  const birthLine = data.birthContext || data.preference.source !== '未指定'
    ? `喜用命中：${relations.charFavorableHits.join('、') || '无'}；避忌冲突：${[...relations.charAvoidHits, ...relations.charConditionalAvoidHits].join('、') || '无'}${relations.gridCoordination.length ? `（${relations.gridCoordination.join('、')}）` : ''}`
    : '未附出生喜用资料，仅依三才五格与音形义评判';
  const soundCheck = `${relations.toneSummary}，${relations.homophones.length ? `同近音：${relations.homophones.join('、')}` : '无同近音冲突'}${relations.tabooWarnings.length ? `，忌讳提醒：${relations.tabooWarnings.join('、')}` : ''}${pf.soundWarnings.length ? `，声韵：${pf.soundWarnings.join('、')}` : ''}`;
  const writeCheck = `简体共${pf.simplifiedTotal}画${pf.hardChars.length ? `（高笔画字：${pf.hardChars.join('、')}）` : '（笔画适中易写）'}`;

  let focusLine = '';
  let actionLine = '';
  if (scene === '新生儿核名') {
    focusLine = `五格主次聚焦前运与主运：${gridTag('地格前运', grids.di)}、${gridTag('人格主运', grids.ren)}，辅助参看${gridTag('外格人际', grids.wai)}；三才${sancaiEvidence.combo}（${sancai.level}·${relations.sancaiFlow}）。`;
    actionLine = `核名核验：${birthLine}；读音${soundCheck}；书写${writeCheck}（儿童核名仅侧重成长学业与起居平安，不涉成人话题）。`;
  } else if (scene === '成人改名') {
    focusLine = `五格主次聚焦主运与后运：${gridTag('人格主运', grids.ren)}、${gridTag('总格后运', grids.zong)}，兼察${gridTag('外格人际', grids.wai)}；三才${sancaiEvidence.combo}（${sancai.level}·${relations.sancaiFlow}）。`;
    actionLine = `改名适配：${birthLine}；日常呼唤${soundCheck}；建议核对签名与证件常用字识别度（${writeCheck}）。`;
  } else if (scene === '事业职场') {
    focusLine = `事业仕途看主后运与人际：${gridTag('人格主运', grids.ren)}、${gridTag('总格后运', grids.zong)}、${gridTag('外格人际', grids.wai)}；三才${sancaiEvidence.combo}（${relations.sancaiFlow}）。`;
    actionLine = `职场用名核验：${birthLine}；职场称呼${soundCheck}（重庄重易记、避口语负向谐音）。`;
  } else if (scene === '艺名商业名') {
    focusLine = `对外传播重外格人际与主运辨识：${gridTag('外格人际', grids.wai)}、${gridTag('人格主运', grids.ren)}，后运参${gridTag('总格', grids.zong)}；三才${sancaiEvidence.combo}（${relations.sancaiFlow}）。`;
    actionLine = `传播与记忆核验：读音${soundCheck}；字形${writeCheck}；${birthLine}。`;
  } else if (scene === '学业成长') {
    focusLine = `学业成长主看前运与主运：${gridTag('地格前运', grids.di)}、${gridTag('人格主运', grids.ren)}；三才${sancaiEvidence.combo}（${sancai.level}·${relations.sancaiFlow}）。`;
    actionLine = `成长核验：${birthLine}；日常点名与书写：${soundCheck}；${writeCheck}。`;
  } else if (scene === '婚恋感情') {
    focusLine = `人际感情看主运、前运与外格互动：${gridTag('人格主运', grids.ren)}、${gridTag('地格前运', grids.di)}、${gridTag('外格人际', grids.wai)}；三才${sancaiEvidence.combo}（${relations.sancaiFlow}）。`;
    actionLine = `制衡参考：${birthLine}；呼唤气韵${soundCheck}（重三才顺生平和与称呼舒顺）。`;
  } else {
    focusLine = `平安调摄重三才顺通与主后运稳健：${gridTag('人格主运', grids.ren)}、${gridTag('总格后运', grids.zong)}、${gridTag('地格前运', grids.di)}；三才${sancaiEvidence.combo}（${relations.sancaiFlow}）。`;
    actionLine = `五行平衡：${birthLine}；读音${soundCheck}（注：姓名五格与五行仅作民俗起名参考，不构成医疗诊断或健康评估依据）。`;
  }

  const hasHealthSec = scene !== '健康平安'
    && (ctx.inferredTopic === 'guaishen' || Boolean(ctx.allTopics?.includes('guaishen')) || /健康|平安|身体|体弱|调养|安康|就医|疾病/u.test(semantic));
  const extraHealthNote = hasHealthSec ? '（注：姓名五格与五行仅作民俗起名参考，非医疗诊断，身体不适请及时就医）' : '';
  return [`【姓名占事专轴·${scene}】`, focusLine, `${actionLine}${extraHealthNote}`].join('\n');
}

/** 根据起名诉求从候选池筛选最贴合的前 3 个候选姓名及其真实依据；空问句或纯通用泛问返回空串。 */
export function buildChineseNamingTopicFocus(
  data: NamingDataPayload,
  relations: ChineseNamingRelationsSummary,
  question: string,
): string {
  const q = question.trim();
  if (!q) return '';
  const baseQ = stripQuestionBackground(q);
  const semantic = stripNegatedClauses(baseQ);
  if (!semantic.trim() || isGenericOverviewOnly(semantic)) return '';
  const ctx = parseQuestionContext(q);
  const isMinor = detectIsMinor(q, semantic, data.birthContext?.input?.year ?? ctx.birthYear, ctx.subjectRole);

  const hasBiz = /艺名|商业名|公司|企业|品牌|工作室|店铺|商号|商标/u.test(semantic);
  const hasNewborn = !hasBiz && (isMinor || hasMinorTextCue(q));
  const hasRename = !isMinor && !hasBiz && /改名|更名|换名|成人名|常用名|核名/u.test(semantic);
  const hasCareer = !isMinor && (ctx.inferredTopic === 'shiye' || ctx.inferredTopic === 'caifu' || /事业|格局|大气|仕途|公职|创业|管理|财运/u.test(semantic));
  const hasAcademic = ctx.inferredTopic === 'academic' || /学业|文雅|书香|文气|才华|聪慧|儒雅|文昌/u.test(semantic);
  const hasWuxing = /补五行|喜用|缺[金木水火土]|补[金木水火土]|五行平衡|喜用神|忌神/u.test(semantic);
  const hasPhonetics = /音韵|声调|平仄|好听|顺口|谐音|避忌|忌讳|不重名|好写|笔画/u.test(semantic);
  const hasHealth = ctx.inferredTopic === 'guaishen' || Boolean(ctx.allTopics?.includes('guaishen')) || /健康|平安|体弱|安康|就医|疾病/u.test(semantic);
  const hasAdultRel = !isMinor && (ctx.inferredTopic === 'ganqing' || /婚恋|感情|姻缘|人际/u.test(semantic));

  if (!hasBiz && !hasNewborn && !hasRename && !hasCareer && !hasAcademic && !hasWuxing && !hasPhonetics && !hasHealth && !hasAdultRel) {
    return '';
  }

  let scene = '';
  if (hasBiz) {
    scene = '艺名商业名';
  } else if (hasNewborn) {
    const isBoy = data.input.gender === 'male' || /男宝|男孩|儿子|男婴/u.test(semantic);
    const isGirl = data.input.gender === 'female' || /女宝|女孩|女儿|千金|女婴/u.test(semantic);
    const genderLabel = isBoy && !isGirl ? '新生男宝起名' : isGirl && !isBoy ? '新生女宝起名' : '新生儿起名';
    const subTag = hasWuxing ? '·补五行喜用' : hasAcademic ? '·学业文雅' : hasPhonetics ? '·音韵避忌' : hasCareer ? '·格局稳健' : '';
    scene = `${genderLabel}${subTag}`;
  } else if (hasRename) {
    scene = hasCareer ? '成人改名·重事业格局' : hasWuxing ? '成人改名·补五行喜用' : '成人改名';
  } else if (hasCareer) scene = '重事业格局';
  else if (hasAcademic) scene = '重学业文雅';
  else if (hasWuxing) scene = '补五行喜用优先';
  else if (hasPhonetics) scene = '重音韵避谐音忌讳';
  else if (hasHealth) scene = '健康平安参考';
  else scene = '人际柔和适配';

  if (!data.candidates.length) {
    return `【起名占事专轴·${scene}】\n当前限制条件下未生成可用候选，建议适度放宽字数或用字限制后再按「${scene}」筛选。`;
  }

  const { favorableAll, avoidElements } = resolveBirthAvoidElements(data.birthContext, data.preference);
  const isJiLevel = (level?: string) => level === '大吉' || level === '吉';

  const ranked = data.candidates.map((candidate, index) => {
    const { analysis, selectionEvidence } = candidate;
    const isSmooth = Boolean(isSmoothNamingSancai(candidate));
    const givenChars = analysis.chars.filter((c) => !c.isSurname);
    const favHits = givenChars.filter((c) => c.wuxing && favorableAll.includes(c.wuxing)).map((c) => `${c.char}(${c.wuxing})`);
    const condHits = selectionEvidence.conditionalFavorableElementCharacters;
    const avoidHits = givenChars.filter((c) => c.wuxing && avoidElements.includes(c.wuxing)).map((c) => `${c.char}(${c.wuxing})`);
    const pf = evaluatePhoneticsAndForm(analysis.chars);
    const toneBalanced = pf.tones.includes('平') && pf.tones.includes('仄');
    const structCount = new Set(analysis.chars.map((c) => c.structure).filter(Boolean)).size;
    const structVaried = structCount > 1;
    const readings = analysis.chars.map((c) => namingReading(nameReading(c)));
    let hasCrossOrAdjHomophone = false;
    for (let i = 0; i < readings.length; i += 1) {
      for (let j = i + 1; j < readings.length; j += 1) {
        if (readings[i]!.base && readings[i]!.base === readings[j]!.base) hasCrossOrAdjHomophone = true;
      }
    }
    const flaggedInRel =
      relations.crossHomophoneCandidates.some((s) => s.startsWith(`${candidate.fullName}(`))
      || relations.tabooAlerts.some((s) => s.startsWith(candidate.fullName));
    const noHomophoneTaboo = !hasCrossOrAdjHomophone && !flaggedInRel;

    let priority = (isSmooth ? 14 : 0) + favHits.length * 10 + condHits.length * 4 - avoidHits.length * 20
      + (toneBalanced ? 6 : 0) + (structVaried ? 5 : 0) + (noHomophoneTaboo ? 12 : -18) - pf.soundWarnings.length * 4;
    if (hasWuxing) priority += favHits.length * 14 - avoidHits.length * 18;
    if (hasCareer) priority += (isJiLevel(analysis.grids.ren.level) ? 10 : 0) + (isJiLevel(analysis.grids.zong.level) ? 10 : 0);
    if (hasAcademic || hasNewborn) priority += (isJiLevel(analysis.grids.di.level) ? 8 : 0) + (isJiLevel(analysis.grids.ren.level) ? 8 : 0) + (pf.hardChars.length === 0 ? 6 : -4);
    if (hasPhonetics) priority += (toneBalanced ? 10 : 0) + (structVaried ? 6 : 0) + (noHomophoneTaboo ? 14 : -20) - pf.soundWarnings.length * 8;
    if (hasRename) priority += (isJiLevel(analysis.grids.ren.level) ? 8 : 0) + (isJiLevel(analysis.grids.zong.level) ? 8 : 0);

    const favText = favorableAll.length || avoidElements.length
      ? `${favHits.length ? `补喜用${favHits.join('、')}` : condHits.length ? `补条件喜用${condHits.join('、')}` : '未中固定喜用'}｜${avoidHits.length ? `涉忌${avoidHits.join('、')}` : '涉忌归零'}`
      : `字五行${givenChars.map((c) => c.wuxing ?? '待考').join('/')}`;
    const formText = `${toneBalanced ? '平仄错落' : '平仄单一'}/${structVaried ? '字形错落' : '结构同型'}/简${pf.simplifiedTotal}画`;
    const soundText = noHomophoneTaboo && !pf.soundWarnings.length ? '无跨位谐音及忌字' : `${noHomophoneTaboo ? '无跨位谐音' : '含同近音或忌讳提醒'}${pf.soundWarnings.length ? `(${pf.soundWarnings[0]})` : ''}`;
    const gridFocus = hasCareer || hasRename
      ? `${gridTag('人格', analysis.grids.ren)}·${gridTag('总格', analysis.grids.zong)}`
      : `${gridTag('人格', analysis.grids.ren)}·${gridTag('地格', analysis.grids.di)}`;

    return {
      index,
      priority,
      line: `${candidate.fullName}：三才${analysis.sancaiEvidence.combo}${isSmooth ? '顺通' : `含克(${analysis.sancai.level})`}｜${gridFocus}｜${favText}｜${formText}｜${soundText}`,
    };
  }).sort((a, b) => b.priority - a.priority || a.index - b.index);

  const top3 = ranked.slice(0, 3).map((item, idx) => `${idx + 1}. ${item.line}`).join('；');
  const guardParts = [
    isMinor ? '新生儿/未成年人起名仅评估三才五格、喜用平衡、音形易写与成长学业气韵，不涉成人话题' : '',
    hasHealth ? '注：起名用字与数理仅作民俗文化参考，不构成医疗诊断或健康评估' : '',
  ].filter(Boolean);
  const guard = guardParts.length ? `（${guardParts.join('；')}）` : '';
  return [
    `【起名占事专轴·${scene}】`,
    `按「${scene}」从 ${data.candidates.length} 组候选中优先筛选前 3 组：${top3}。`,
    ...(guard ? [guard] : []),
  ].join('\n');
}
