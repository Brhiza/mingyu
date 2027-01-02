import { divinationSubject, stripNegatedClauses, type LiuyaoSixRelative, type ParsedQuestionContext } from '../question-context';
import type { LiuyaoEvidenceTopic } from './evidence-types';

const elder = /父母|爸爸|妈妈|父亲|母亲|爷爷|奶奶|外公|外婆|老人|长辈|公婆|婆婆|[我老][爸妈]/u;
const child = /孩子|子女|儿子|女儿|闺女|宝宝|小孩|娃|备孕|怀孕|育儿|亲子/u;
const sibling = /兄弟|姐妹|哥哥|姐姐|弟弟|妹妹|手足|大舅哥/u;
const husband = /男友|男朋友|老公|丈夫|未婚夫|前夫/u;
const wife = /女友|女朋友|老婆|妻子|未婚妻|前妻/u;
const document = /证件|身份证|护照|合同|文件|证书|发票|作业|试卷|钥匙|病历|户口|书籍|书本|本子|银行卡|门禁卡|公交卡|医保卡|身份证|驾驶证|车票|机票|门票|单据/u;

export function seekingMissingSubject(text: string) {
  return /走失|寻人/u.test(text);
}

export function lostRelative(text: string) {
  return document.test(text) ? '父母' : '妻财';
}

export function kinshipTargets(text: string, role?: string) {
  if (role === '家人长辈') return ['父母'] as const;
  if (role === '子女晚辈') return ['子孙'] as const;
  const targets: LiuyaoSixRelative[] = [];
  if (elder.test(text)) targets.push('父母');
  if (child.test(text)) targets.push('子孙');
  if (sibling.test(text)) targets.push('兄弟');
  if (husband.test(text)) targets.push('官鬼');
  if (wife.test(text)) targets.push('妻财');
  return targets;
}

export function relationshipFocus(ctx: ParsedQuestionContext) {
  const { text, proxy, gender } = divinationSubject(ctx);
  if (proxy) return undefined;
  const partnerMale = husband.test(text);
  const partnerFemale = wife.test(text);
  // “那个女生”不等于“我是女生”。传统取象只说明所问对象，不反推求测人的性别。
  if (gender) return { relative: gender === '女' ? '官鬼' : '妻财', inferred: false } as const;
  if (partnerMale !== partnerFemale) return { relative: partnerMale ? '官鬼' : '妻财', inferred: true } as const;
  return undefined;
}

/** 仅调整本次主题内的候选主次，不把题义推断标为“用户指定”。 */
export function inferLiuyaoFocus(ctx: ParsedQuestionContext, topic: LiuyaoEvidenceTopic, subtopicId?: string) {
  const text = stripNegatedClauses(ctx.cleanQuestion);
  if (topic === 'family' && (subtopicId === 'parents' || subtopicId === 'children')) {
    return { relative: subtopicId === 'parents' ? '父母' as const : '子孙' as const, label: '亲属用神', reason: '依所选家庭细项取六亲' };
  }
  if (topic === 'ganqing') {
    const focus = relationshipFocus(ctx);
    if (focus) return { relative: focus.relative, label: '婚恋用神', reason: focus.inferred
      ? '按所问伴侣称谓取象，不推断求测人性别' : '按所述性别及传统婚恋取象' };
  }
  if (topic === 'lost' && seekingMissingSubject(text)) {
    const targets = kinshipTargets(text, ctx.subjectRole);
    return targets.length === 1 ? { relative: targets[0], label: '寻人用神', skipDefaultCandidates: true, reason: '按明确的亲属关系取用，不套财物类象' } : null;
  }
  if (topic === 'lost' && lostRelative(text) === '父母') {
    return { relative: '父母', label: '失物用神', reason: '按本项目证件、文书等失物类象取父母' };
  }
  if (topic === 'family' || topic === 'guaishen') {
    const targets = kinshipTargets(text, ctx.subjectRole);
    if (topic === 'family' && targets.length !== 1) return null;
    if (targets.length === 1) return { relative: targets[0], label: '亲属用神', reason: '按题中明确的所问亲属取六亲' };
  }
  if (topic === ctx.inferredTopic && topic === 'shiye' && ctx.subjectRole === '职场合作方' && ctx.liuyaoRelative === '兄弟') {
    return { relative:'兄弟', label:'同辈用神', reason: ctx.liuyaoRelativeReason ?? '按平级合作取兄弟' };
  }
  return undefined;
}
