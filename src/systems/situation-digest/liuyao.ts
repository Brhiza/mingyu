import { isKe, isLiuchong as isChong, isLiuhe as isHe, isSanxing as isXing, isSheng } from '../ganzhi-foundation';
import type { ParsedQuestionContext } from '../question-context';
import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';
import { liuyaoChangeLabels } from '../liuyao/change-labels';

type Yao = {
  position?: number; sixRelative?: string; najiaDizhi?: string; wuxing?: string;
  isWorld?: boolean; isResponse?: boolean; isChanging?: boolean; changeDirection?: string; changeRelations?: string[];
  isHuaMu?: boolean; isHuaJue?: boolean;
};
function worldResponse(yaos: Yao[], ctx?: ParsedQuestionContext): string | undefined {
  const world = yaos.find((yao) => yao.isWorld), response = yaos.find((yao) => yao.isResponse);
  if (!world?.wuxing || !response?.wuxing) return undefined;
  const a = world.wuxing, b = response.wuxing;
  const relation = a === b ? '世应比和' : isSheng(a, b) ? '世生应' : isSheng(b, a) ? '应生世' : isKe(a, b) ? '世克应' : '应克世';
  const wb = world.najiaDizhi, rb = response.najiaDizhi;
  const allBranches = new Set(yaos.map((y) => y.najiaDizhi).filter(Boolean));
  const isXingPairValid = (a: string, b: string) => {
    if (!isXing(a, b)) return false;
    if (['寅', '巳', '申'].includes(a) && ['寅', '巳', '申'].includes(b)) {
      return ['寅', '巳', '申'].every((x) => allBranches.has(x));
    }
    if (['丑', '戌', '未'].includes(a) && ['丑', '戌', '未'].includes(b)) {
      return ['丑', '戌', '未'].every((x) => allBranches.has(x));
    }
    return true;
  };
  const relationships = [['六合', isHe], ['六冲', isChong], ['相刑', isXingPairValid]] as const;
  const extra = wb && rb && relationships.flatMap(([label, test]) => test(wb, rb) ? [label] : []).join('、');
  const brotherRobNote = ctx?.inferredTopic === 'caifu' && world.sixRelative === '兄弟' && response.sixRelative === '兄弟'
    ? '（世应皆临兄弟劫财）'
    : '';
  return relation + (extra ? '兼' + extra : '') + brotherRobNote;
}

function changeLabel(yao: Yao): string | undefined {
  if (!yao.isChanging) return undefined;
  const labels = liuyaoChangeLabels(yao);
  return labels.filter(label => ['回头克', '回头生', '化进神', '化退神', '化墓', '化绝', '化空'].includes(label))
    .map(label => label.startsWith('回头') ? '化' + label : label).join('·') || undefined;
}

export function stripLiuyaoFanfuTextbookGloss(text: string): string {
  return text.replace(/：(按乾巽[^；、]+|对应纳甲地支逐位相冲|动变后纳甲地支不变)/gu, '');
}

export function digestLiuyao(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const original = textField(rec.originalName), changed = textField(rec.changedName);
  if (!original || !Array.isArray(rec.changingYaos)) return [];
  const moving = rec.changingYaos.filter((yao) => yao?.isChanging).length;
  const evidence = rec.evidenceAnalysis as { topic?: string; selectedCandidate?: { relative?: string } | null; selectionFact?: { promptText?: string }; structureFacts?: Array<{ promptText?: string }>;
    counterEvidenceFacts?: Array<{ candidateLabel?: string; detail?: string }> } | undefined;
  const effectiveTopic = evidence?.topic ?? ctx.inferredTopic;
  const topicOverridden = Boolean(evidence?.topic && (evidence.topic !== ctx.inferredTopic
    || (ctx.liuyaoRelative && evidence.selectedCandidate?.relative !== ctx.liuyaoRelative)));
  const effectiveCtx: ParsedQuestionContext = topicOverridden
    ? { ...ctx, inferredTopic: effectiveTopic as ParsedQuestionContext['inferredTopic'], liuyaoRelative: undefined, liuyaoRelativeReason: undefined }
    : ctx;
  const structures = (evidence?.structureFacts ?? [])
    .map((item) => (item.promptText ? stripLiuyaoFanfuTextbookGloss(item.promptText).replace(/[。；]+$/u, '') : ''))
    .filter(Boolean)
    .join('、');
  const yaos = arrayField<Yao>(rec.yaosDetail);
  const transition = (rec.hexagramRelations as { transition?: string } | undefined)?.transition;
  const repetition = (rec.fanfuRelations as { labels?: string[] } | undefined)?.labels?.join('、');
  const wr = worldResponse(yaos, effectiveCtx);
  const isReceivable = effectiveTopic === 'caifu' && /(?:催|回款|尾款|讨债|欠款|应收)/u.test(effectiveCtx.liuyaoRelativeReason ?? '');
  const hasHeTie = Boolean(wr?.includes('六合') || transition?.includes('六合'));
  const receivableNote = isReceivable && hasHeTie ? '（催款逢合主纠缠拖延）' : '';
  const changes = yaos.flatMap((yao) => {
    const label = changeLabel(yao);
    if (!label) return [];
    const limits = [(yao as { isVoid?: boolean }).isVoid && '旬空待出空',
      ['囚', '死'].includes((yao as { seasonState?: string }).seasonState ?? '') && '失令'].filter(Boolean);
    return [`第${yao.position}爻${yao.sixRelative ?? ''}${label}${limits.length ? '(' + limits.join('·') + ')' : ''}`];
  }).slice(0, 2);
  const balance = [wr, structures?.includes(transition ?? '') ? undefined : transition, receivableNote || undefined, repetition, ...changes].filter(Boolean).join('；');
  const focus = effectiveCtx.liuyaoRelativeReason ?? `本次关注${effectiveCtx.liuyaoRelative}爻`;
  const warnings = evidence?.counterEvidenceFacts?.slice(0, 2).map((item) => {
    const [detail = '', rescue = ''] = (item.detail ?? '').split('；但见救应：');
    const trimDetail = detail.trim()
      .replace(/月令/gu, '月')
      .replace(/日辰逢/gu, '日')
      .replace(/第(\d+)爻([子丑寅卯辰巳午未申酉戌亥])(墓|绝)/gu, '$3于第$1爻$2')
      .replace(/（([^（）]*)）/gu, '[$1]');
    const trimRescue = rescue.trim().replace(/（([^（）]*)）/gu, '[$1]');
    const rescueCue = trimRescue
      ? (trimRescue.includes('贪生忘克') ? '贪生忘克通关' : trimRescue.split('，')[0])
      : '';
    return `${item.candidateLabel ?? ''}${trimDetail ? `（${trimDetail}${rescueCue ? `·见${rescueCue}待验` : ''}）` : ''}`;
  }).join('；');
  const cleanOriginal = original.replace(/[。；]+$/u, '');
  const cleanChanged = changed ? changed.replace(/[。；]+$/u, '') : '';
  return digestFields([
    ['卦势主线', `${cleanOriginal}${cleanChanged && cleanChanged !== cleanOriginal ? ' 变 ' + cleanChanged : ''}（${moving ? `共 ${moving} 爻发动` : '六爻皆静'}）${structures ? '；' + structures : ''}。`],
    effectiveCtx.liuyaoRelative ? ['用神定位', focus + (ctx.timeHorizon ? `，参考周期「${ctx.timeHorizon}」` : '') + '。'] : ['', evidence?.selectionFact?.promptText?.replace(/[。；]+$/u, '') || undefined],
    ['制衡要点', balance && balance + '。'],
    ['关键留意', evidence?.counterEvidenceFacts?.length ? (warnings ?? '') + '。' : undefined],
  ]);
}
