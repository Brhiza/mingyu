import * as React from 'react';
import {
  isPublishableClassicExcerpt,
  resolveClassicProvenanceTier,
  type ClassicExcerpt,
} from '../../../../systems/classics/types';
import { cn } from '../../../../lib/utils';
import { BoardModalTrigger } from './BoardPrimitives';
import { resolveBoardClassicsData, type ClassicsMatchData } from './board-classics';

export { resolveBoardClassicsData, type ClassicsMatchData } from './board-classics';

function cleanConditionText(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.replace(/\bmovingCount\s*=\s*(\d+)/g, '共 $1 爻发动').trim();
  if (!trimmed || /^[a-z_]{3,}\s*=/.test(trimmed)) return undefined;
  return trimmed;
}

function formatQuote(item: ClassicExcerpt): string | undefined {
  if (!item.quote) return undefined;
  if (resolveClassicProvenanceTier(item) === 'verbatim') return `原典节录：「${item.quote}」`;
  const label = item.textType === 'summary' ? '编者释义（非原文·资料提要）' : '编者释义（非原文）';
  return `${label}：${item.quote}`;
}

export function ClassicsExcerptContent({
  excerpts,
  zhouyiLines = [],
}: {
  excerpts: readonly ClassicExcerpt[];
  zhouyiLines?: readonly string[];
}) {
  return (
    <>
      {zhouyiLines.length > 0 && (
        <div className="wb-classics-zhouyi m-0 flex flex-col gap-1.5 rounded-[10px] border border-border-contrast bg-ring-soft px-3.5 py-2.5">
          {zhouyiLines.map((line, i) => (
            <p key={i} className="wb-classics-zhouyi-line m-0 text-[0.82rem]/[1.6] text-popover-foreground">
              {line}
            </p>
          ))}
        </div>
      )}
      {excerpts.length > 0 && (
        <div className="wb-classics-grid flex flex-col gap-2.5">
          {excerpts.slice(0, 8).map((item, idx) => {
            const source = item.chapter ? `《${item.book}·${item.chapter}》` : `《${item.book}》`;
            const condition = cleanConditionText(item.condition);
            const quote = formatQuote(item);
            const edition = item.edition?.trim();
            const explanation = [edition && `出处/版本：${edition}`, item.explanation?.trim()]
              .filter(Boolean).join('；');
            return (
              <article key={`${item.book}-${item.title}-${idx}`} className={cn(
                'wb-classics-item m-0 flex flex-col gap-[5px] rounded-[10px] border border-border bg-muted px-3.5 py-[11px]',
                'max-[680px]:px-2.5 max-[680px]:py-2',
              )}>
                <div className="wb-classics-item-top flex flex-wrap items-center justify-between gap-1.5">
                  <span className="wb-classics-book text-[0.74rem] font-bold text-primary-strong">{source}</span>
                  {condition && <span className="wb-classics-cond text-[0.72rem] text-muted-foreground">{condition}</span>}
                </div>
                <strong className="wb-classics-title text-[0.86rem] font-bold text-foreground">{item.title}</strong>
                {quote && (
                  <blockquote className="wb-classics-quote mx-0 my-0.5 border-l-2 border-primary pl-2.5 font-serif text-[0.82rem]/[1.6] text-popover-foreground">
                    {quote}
                  </blockquote>
                )}
                {explanation && <p className="wb-classics-exp m-0 text-[0.8rem]/[1.55] text-content-secondary">{explanation}</p>}
              </article>
            );
          })}
        </div>
      )}
    </>
  );
}

export function BoardClassicsTrigger({ method, data }: { method: string; data: unknown }) {
  const [matched, setMatched] = React.useState<ClassicsMatchData | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    setMatched(null);
    void resolveBoardClassicsData(method, data).then((res) => {
      if (cancelled || !res) return;
      const publishable = res.excerpts.filter(isPublishableClassicExcerpt);
      if (publishable.length + res.zhouyiLines.length === 0) return;
      setMatched({ ...res, excerpts: publishable });
    });
    return () => { cancelled = true; };
  }, [method, data]);

  if (!matched) return null;
  const totalCount = matched.excerpts.length + matched.zhouyiLines.length;
  return (
    <BoardModalTrigger
      label="经典古籍参断"
      title={matched.title}
      badge={`${totalCount}条`}
      renderContent={() => (
        <ClassicsExcerptContent excerpts={matched.excerpts} zhouyiLines={matched.zhouyiLines} />
      )}
    />
  );
}
