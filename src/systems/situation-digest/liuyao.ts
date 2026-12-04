import { isChong, isHe, isKe, isSheng, isXing } from '../calendar';
import type { ParsedQuestionContext } from '../question-context';
import { arrayField, digestFields, textField } from './fields';
import type { DigestRecord } from './types';

type Yao = {
  position?: number; sixRelative?: string; najiaDizhi?: string; wuxing?: string;
  isWorld?: boolean; isResponse?: boolean; isChanging?: boolean; changeDirection?: string; changeRelations?: string[];
};
function worldResponse(yaos: Yao[]): string | undefined {
  const world = yaos.find((yao) => yao.isWorld), response = yaos.find((yao) => yao.isResponse);
  if (!world?.wuxing || !response?.wuxing) return undefined;
  const a = world.wuxing, b = response.wuxing;
  const relation = a === b ? '世应比和' : isSheng(a, b) ? '世生应' : isSheng(b, a) ? '应生世' : isKe(a, b) ? '世克应' : '应克世';
  const wb = world.najiaDizhi, rb = response.najiaDizhi;
  const relationships = [['六合', isHe], ['六冲', isChong], ['相刑', isXing]] as const;
  const extra = wb && rb && relationships.flatMap(([label, test]) => test(wb, rb) ? [label] : []).join('、');
  return relation + (extra ? '兼' + extra : '');
}

function changeLabel(yao: Yao): string | undefined {
  if (!yao.isChanging) return undefined;
  if (yao.changeRelations?.includes('回头克')) return '化回头克';
  if (yao.changeRelations?.includes('回头生')) return '化回头生';
  return yao.changeDirection === '化进神' || yao.changeDirection === '化退神' ? yao.changeDirection : undefined;
}

export function digestLiuyao(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const original = textField(rec.originalName), changed = textField(rec.changedName);
  if (!original || !Array.isArray(rec.changingYaos)) return [];
  const moving = rec.changingYaos.filter((yao) => yao?.isChanging).length;
  const evidence = rec.evidenceAnalysis as { selectionFact?: { promptText?: string }; structureFacts?: Array<{ promptText?: string }>;
    counterEvidenceFacts?: Array<{ candidateLabel?: string; detail?: string }> } | undefined;
  const structures = (evidence?.structureFacts ?? []).map((item) => item.promptText).filter(Boolean).join('、');
  const yaos = arrayField<Yao>(rec.yaosDetail);
  const transition = (rec.hexagramRelations as { transition?: string } | undefined)?.transition;
  const repetition = (rec.fanfuRelations as { labels?: string[] } | undefined)?.labels?.join('、');
  const changes = yaos.flatMap((yao) => {
    const label = changeLabel(yao);
    return label ? [`第${yao.position}爻${yao.sixRelative ?? ''}${label}`] : [];
  }).slice(0, 2);
  const balance = [worldResponse(yaos), transition, repetition, ...changes].filter(Boolean).join('；');
  const focus = ctx.liuyaoRelativeReason ?? `本次关注${ctx.liuyaoRelative}爻`;
  const warnings = evidence?.counterEvidenceFacts?.slice(0, 2).map((item) =>
    `${item.candidateLabel ?? ''}${item.detail ? `（${item.detail}）` : ''}`).join('；');
  return digestFields([
    ['卦势主线', `${original}${changed && changed !== original ? ' 变 ' + changed : ''}（${moving ? `共 ${moving} 爻发动` : '六爻皆静'}）${structures ? '；' + structures : ''}。`],
    ctx.liuyaoRelative ? ['用神定位', focus + (ctx.timeHorizon ? `，参考周期「${ctx.timeHorizon}」` : '') + '。'] : ['', evidence?.selectionFact?.promptText || undefined],
    ['制衡要点', balance && balance + '。'],
    ['关键留意', evidence?.counterEvidenceFacts?.length ? (warnings ?? '') + '。' : undefined],
  ]);
}
