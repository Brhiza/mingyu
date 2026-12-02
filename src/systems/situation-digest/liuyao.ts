import { isChong, isHe, isKe, isSheng, isXing } from '../calendar';
import type { ParsedQuestionContext } from '../question-context';
import type { DigestRecord } from './types';

export function digestLiuyao(rec: DigestRecord, ctx: ParsedQuestionContext): string[] {
  const lines: string[] = [];
  const ev = rec.evidenceAnalysis as {
    selectionFact?: { promptText?: string; selectedCandidateKey?: string | null };
    structureFacts?: Array<{ kind?: string; promptText?: string }>;
    counterEvidenceFacts?: Array<{ candidateLabel?: string; detail?: string }>;
    lineFacts?: Array<{ activity?: string; position?: number; sixRelative?: string }>;
  } | undefined;
  const orig = typeof rec.originalName === 'string' ? rec.originalName : '';
  if (!orig || !Array.isArray(rec.changingYaos)) return [];
  const chg = typeof rec.changedName === 'string' ? rec.changedName : '';
  const movingCount = rec.changingYaos.filter((x) => (x as { isChanging?: boolean })?.isChanging).length;
  const structTags = (ev?.structureFacts ?? [])
    .map((s) => s.promptText)
    .filter((t): t is string => Boolean(t));
  lines.push(
    `卦势主线：${orig}${chg && chg !== orig ? ` 变 ${chg}` : ''}（${movingCount > 0 ? `共 ${movingCount} 爻发动` : '六爻皆静'}）${structTags.length ? `；${structTags.join('、')}` : ''}。`,
  );
  if (ctx.liuyaoRelative) {
    lines.push(
      `用神定位：${ctx.liuyaoRelativeReason ?? `本次关注${ctx.liuyaoRelative}爻`}${ctx.timeHorizon ? `，参考周期「${ctx.timeHorizon}」` : ''}。`,
    );
  } else if (ev?.selectionFact?.promptText) {
    lines.push(ev.selectionFact.promptText);
  }
  const yaosDetail = Array.isArray(rec.yaosDetail)
    ? (rec.yaosDetail as Array<{
        position?: number;
        sixRelative?: string;
        najiaDizhi?: string;
        wuxing?: string;
        isWorld?: boolean;
        isResponse?: boolean;
        isChanging?: boolean;
        changeDirection?: string;
        changeRelations?: string[];
      }>)
    : [];
  const balanceTokens: string[] = [];
  const shi = yaosDetail.find((y) => y.isWorld);
  const ying = yaosDetail.find((y) => y.isResponse);
  if (shi?.wuxing && ying?.wuxing) {
    const rel =
      shi.wuxing === ying.wuxing
        ? '世应比和'
        : isSheng(shi.wuxing, ying.wuxing)
          ? '世生应'
          : isSheng(ying.wuxing, shi.wuxing)
            ? '应生世'
            : isKe(shi.wuxing, ying.wuxing)
              ? '世克应'
              : '应克世';
    const extra = [
      shi.najiaDizhi && ying.najiaDizhi && isHe(shi.najiaDizhi, ying.najiaDizhi) ? '六合' : '',
      shi.najiaDizhi && ying.najiaDizhi && isChong(shi.najiaDizhi, ying.najiaDizhi) ? '六冲' : '',
      shi.najiaDizhi && ying.najiaDizhi && isXing(shi.najiaDizhi, ying.najiaDizhi) ? '相刑' : '',
    ].filter(Boolean);
    balanceTokens.push(`${rel}${extra.length ? `兼${extra.join('、')}` : ''}`);
  }
  const hexRel = rec.hexagramRelations as { transition?: string } | undefined;
  if (hexRel?.transition) balanceTokens.push(hexRel.transition);
  const fanfu = rec.fanfuRelations as { labels?: string[] } | undefined;
  if (fanfu?.labels?.length) balanceTokens.push(fanfu.labels.join('、'));
  const changeHighlights = yaosDetail
    .filter((y) => y.isChanging && (y.changeDirection === '化进神' || y.changeDirection === '化退神' || y.changeRelations?.includes('回头克') || y.changeRelations?.includes('回头生')))
    .slice(0, 2)
    .map((y) => {
      const tag = y.changeRelations?.includes('回头克')
        ? '化回头克'
        : y.changeRelations?.includes('回头生')
          ? '化回头生'
          : y.changeDirection ?? '';
      return `第${y.position}爻${y.sixRelative ?? ''}${tag}`;
    });
  balanceTokens.push(...changeHighlights);
  if (balanceTokens.length) {
    lines.push(`制衡要点：${balanceTokens.join('；')}。`);
  }
  if (ev?.counterEvidenceFacts?.length) {
    lines.push(
      `关键留意：${ev.counterEvidenceFacts.slice(0, 2).map((c) => `${c.candidateLabel ?? ''}${c.detail ? `（${c.detail}）` : ''}`).join('；')}。`,
    );
  }
  return lines;
}
