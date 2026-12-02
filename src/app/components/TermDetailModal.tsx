import * as React from 'react';
import { BookOpen } from 'lucide-react';
import { lookupMetaphysicsTerm } from '../../systems/terms';
import type { Hexagram } from '../../systems/zhouyi-text';
import {
  Badge,
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui';
import { closeTermModalSession, type TermModalSession } from '../modal-bus';

export function TermDetailModal({ session }: { session: TermModalSession }) {
  const baseResolved = React.useMemo(() => {
    const cleaned = session.query.trim();
    const term = lookupMetaphysicsTerm(cleaned, { category: session.fallback?.category });
    const stripped = cleaned.replace(/卦$/u, '').trim();
    const shouldLookupHex =
      Boolean(session.fallback?.preferHexagram) ||
      cleaned.endsWith('卦') ||
      ((!term || term.category === '易理' || term.category === '六爻') && stripped.length >= 2);
    return { cleaned, term, shouldLookupHex, fallback: session.fallback };
  }, [session]);

  const [hexLookup, setHexLookup] = React.useState<{
    query: string;
    hexagram?: Hexagram;
    sourceUrl?: string;
  } | null>(null);

  React.useEffect(() => {
    if (!baseResolved.shouldLookupHex) {
      setHexLookup(null);
      return;
    }
    let cancelled = false;
    const targetQuery = baseResolved.cleaned;
    void (async () => {
      try {
        const mod = await import('../../systems/zhouyi-text');
        await mod.ensureZhouyiTextsLoaded();
        if (cancelled) return;
        const matched = mod.findHexagram(targetQuery);
        setHexLookup({
          query: targetQuery,
          hexagram: matched,
          sourceUrl: matched ? mod.sourceUrl(matched) : undefined,
        });
      } catch {
        if (!cancelled) {
          setHexLookup({ query: targetQuery });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [baseResolved]);

  const resolved = React.useMemo(() => {
    const hexagram =
      baseResolved.shouldLookupHex && hexLookup?.query === baseResolved.cleaned
        ? hexLookup.hexagram
        : undefined;
    const sourceUrl =
      baseResolved.shouldLookupHex && hexLookup?.query === baseResolved.cleaned
        ? hexLookup.sourceUrl
        : undefined;
    return {
      cleaned: baseResolved.cleaned,
      term: baseResolved.term,
      hexagram,
      hexagramSourceUrl: sourceUrl,
      fallback: baseResolved.fallback,
    };
  }, [baseResolved, hexLookup]);

  const title =
    resolved.fallback?.title ??
    resolved.term?.term ??
    (resolved.hexagram ? `第${resolved.hexagram.id}卦 · ${resolved.hexagram.name}` : undefined) ??
    resolved.cleaned ??
    '术数术语详释';

  const category =
    resolved.term?.category ??
    (resolved.hexagram ? `周易六十四卦 · ${resolved.hexagram.palace}宫` : undefined) ??
    resolved.fallback?.category ??
    '词义参考';

  const subtitle =
    resolved.fallback?.subtitle ??
    resolved.term?.summary ??
    (resolved.hexagram
      ? `上${resolved.hexagram.upper}下${resolved.hexagram.lower} · ${resolved.hexagram.palace}宫卦`
      : undefined);

  const hasFallbackContext = Boolean(
    resolved.term &&
      (resolved.fallback?.summary ||
        resolved.fallback?.detail ||
        (resolved.fallback?.keywords && resolved.fallback.keywords.length > 0)),
  );

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closeTermModalSession();
      }}
    >
      <DialogContent layer="nested" className="max-w-2xl" aria-label={title}>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2 pr-8">
            <Badge variant="accent">{category}</Badge>
            {resolved.term?.aliases && resolved.term.aliases.length > 0 && (
              <span className="text-[12px] text-[var(--text-muted)]">
                别名：{resolved.term.aliases.join('、')}
              </span>
            )}
          </div>
          <DialogTitle className="mt-1 flex items-center gap-2">
            <BookOpen className="size-4 text-[var(--accent-strong)] shrink-0" />
            <span>{title}</span>
          </DialogTitle>
          {subtitle && <DialogDescription>{subtitle}</DialogDescription>}
        </DialogHeader>

        <DialogBody className="flex max-h-[64vh] flex-col gap-3.5 text-[13.5px] leading-relaxed text-[var(--text-primary)]">
          {hasFallbackContext && resolved.fallback && (
            <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-[var(--border-contrast)] bg-[var(--surface-panel)] px-4 py-3">
              <div className="text-[11.5px] font-semibold text-[var(--accent-strong)]">
                当前盘面对应
              </div>
              {resolved.fallback.summary && (
                <p className="font-medium text-[var(--text-primary)]">{resolved.fallback.summary}</p>
              )}
              {resolved.fallback.detail && (
                <p className="text-[12.5px] text-[var(--text-secondary)]">{resolved.fallback.detail}</p>
              )}
              {resolved.fallback.keywords && resolved.fallback.keywords.length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {resolved.fallback.keywords.map((kw) => (
                    <Badge key={kw} variant="default">
                      {kw}
                    </Badge>
                  ))}
                </div>
              )}
            </div>
          )}

          {resolved.term && (
            <div className="flex flex-col gap-3">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-4 py-3">
                <div className="mb-1 text-[11.5px] font-semibold text-[var(--accent-strong)]">
                  术语精解
                </div>
                <p className="text-[13.5px] leading-relaxed text-[var(--text-primary)]">
                  {resolved.term.detail}
                </p>
              </div>

              {(resolved.term.positive || resolved.term.negative) && (
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {resolved.term.positive && (
                    <div className="rounded-[var(--radius-md)] border border-[rgba(22,101,52,0.18)] bg-[rgba(240,253,244,0.65)] px-3.5 py-2.5">
                      <div className="mb-0.5 text-[11.5px] font-semibold text-[#166534]">
                        吉象 / 得用
                      </div>
                      <p className="text-[12.5px] text-[var(--text-secondary)]">
                        {resolved.term.positive}
                      </p>
                    </div>
                  )}
                  {resolved.term.negative && (
                    <div className="rounded-[var(--radius-md)] border border-[rgba(180,83,9,0.2)] bg-[rgba(255,251,235,0.75)] px-3.5 py-2.5">
                      <div className="mb-0.5 text-[11.5px] font-semibold text-[#9a3412]">
                        忌象 / 留意
                      </div>
                      <p className="text-[12.5px] text-[var(--text-secondary)]">
                        {resolved.term.negative}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {resolved.term.advice && (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-soft)] bg-[var(--surface-panel)] px-3.5 py-2.5">
                  <div className="mb-0.5 text-[11.5px] font-semibold text-[var(--text-secondary)]">
                    推演取用参考
                  </div>
                  <p className="text-[12.5px] text-[var(--text-secondary)]">
                    {resolved.term.advice}
                  </p>
                </div>
              )}

              {resolved.term.classicRef && (
                <div className="text-[12px] text-[var(--text-muted)]">
                  典籍出处：{resolved.term.classicRef}
                </div>
              )}
            </div>
          )}

          {resolved.hexagram && (
            <div className="flex flex-col gap-3">
              <div className="rounded-[var(--radius-md)] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-4 py-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold text-[var(--accent-strong)]">
                    《周易》第{resolved.hexagram.id}卦 · {resolved.hexagram.name}
                  </span>
                  <span className="text-[11.5px] text-[var(--text-muted)]">
                    上{resolved.hexagram.upper}下{resolved.hexagram.lower} · {resolved.hexagram.palace}宫
                  </span>
                </div>
                <p className="font-semibold text-[var(--text-primary)]">
                  卦辞：{resolved.hexagram.guaCi}
                </p>
                <p className="mt-1.5 text-[12.5px] text-[var(--text-secondary)]">
                  彖传：{resolved.hexagram.tuanCi}
                </p>
                <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
                  大象：{resolved.hexagram.daXiang}
                </p>
                {resolved.hexagram.yongCi && (
                  <p className="mt-1 text-[12.5px] text-[var(--text-secondary)]">
                    用辞：{resolved.hexagram.yongCi}
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {resolved.hexagram.yaos.map((yao) => (
                  <div
                    key={yao.position}
                    className="rounded-[var(--radius-sm)] border border-[var(--border-soft)] bg-[var(--surface-panel)] px-3 py-2"
                  >
                    <div className="text-[12px] font-semibold text-[var(--accent-strong)]">
                      {yao.positionName}：{yao.yaoCi}
                    </div>
                    <div className="mt-0.5 text-[11.5px] text-[var(--text-muted)]">
                      象曰：{yao.xiaoXiang}
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
                <span>维基文库校订版《周易》经文（仅作当前卦象参考）</span>
                <a
                  href={resolved.hexagramSourceUrl}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="underline hover:text-[var(--accent-strong)]"
                >
                  查看校勘版本
                </a>
              </div>
            </div>
          )}

          {!resolved.term && !resolved.hexagram && (
            <div className="flex flex-col gap-3">
              {resolved.fallback?.keywords && resolved.fallback.keywords.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {resolved.fallback.keywords.map((kw) => (
                    <Badge key={kw} variant="default">
                      {kw}
                    </Badge>
                  ))}
                </div>
              )}
              {(resolved.fallback?.detail || resolved.fallback?.summary) ? (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-4 py-3">
                  {resolved.fallback.summary && (
                    <p className="font-medium text-[var(--text-primary)]">
                      {resolved.fallback.summary}
                    </p>
                  )}
                  {resolved.fallback.detail && (
                    <p className="mt-1.5 text-[13px] text-[var(--text-secondary)]">
                      {resolved.fallback.detail}
                    </p>
                  )}
                  {resolved.fallback.advice && (
                    <p className="mt-1.5 text-[12.5px] text-[var(--text-muted)]">
                      解读线索：{resolved.fallback.advice}
                    </p>
                  )}
                  {resolved.fallback.classicRef && (
                    <p className="mt-1.5 text-[11.5px] text-[var(--text-muted)]">
                      依据：{resolved.fallback.classicRef}
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-[var(--radius-md)] border border-[var(--border-soft)] bg-[var(--surface-soft)] px-4 py-3 text-[var(--text-secondary)]">
                  暂未收录「{resolved.cleaned}」的独立百科词条，请结合当前盘面主宫关系、十神生克或所占问事综合判断。
                </div>
              )}
            </div>
          )}
        </DialogBody>

        <DialogFooter>
          <Button variant="primary" size="md" onClick={() => closeTermModalSession()}>
            关闭
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
