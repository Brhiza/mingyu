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
} from '../../components/ui/index';
import { useWorkspaceModals, type TermModalSession } from '../contexts/WorkspaceModalContext';

export function TermDetailModal({ session }: { session: TermModalSession }) {
  const modals = useWorkspaceModals();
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

  const { cleaned, term, fallback, shouldLookupHex } = baseResolved;
  const match = shouldLookupHex && hexLookup?.query === cleaned ? hexLookup : null;
  const hexagram = match?.hexagram;
  const title = fallback?.title ?? term?.term ?? (hexagram ? `第${hexagram.id}卦 · ${hexagram.name}` : cleaned);
  const category = term?.category ?? (hexagram ? `周易六十四卦 · ${hexagram.palace}宫` : fallback?.category ?? '词义参考');
  const subtitle = fallback?.subtitle ?? term?.summary ?? (hexagram && `上${hexagram.upper}下${hexagram.lower} · ${hexagram.palace}宫卦`);
  const showContext = Boolean(term && (fallback?.summary || fallback?.detail || fallback?.keywords?.length));
  const loadingHex = Boolean(shouldLookupHex && !term && !match);
  const showFallback = !term && !hexagram && !loadingHex;
  const panel = 'rounded-md border border-border bg-muted px-4 py-3';
  const keywords = fallback?.keywords?.length ? (
    <div className="flex flex-wrap gap-1.5">{fallback.keywords.map(keyword => <Badge key={keyword}>{keyword}</Badge>)}</div>
  ) : null;

  return (
    <Dialog open onOpenChange={open => { if (!open) modals.close('term', session.key); }}>
      <DialogContent layer="nested" className="max-w-2xl" aria-label={title} {...(!subtitle ? { 'aria-describedby': undefined } : {})}>
        <DialogHeader>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="accent">{category}</Badge>
            {!!term?.aliases?.length && <span className="text-xs text-muted-foreground">别名：{term.aliases.join('、')}</span>}
          </div>
          <DialogTitle className="mt-1 flex items-center gap-2"><BookOpen className="size-4 shrink-0 text-primary-strong" />{title}</DialogTitle>
          {subtitle && <DialogDescription>{subtitle}</DialogDescription>}
        </DialogHeader>
        <DialogBody className="flex flex-col gap-3 text-sm leading-relaxed text-card-foreground">
          {showContext && <section className={panel}>
            <h3 className="mb-1 text-xs font-semibold text-primary-strong">当前盘面对应</h3>
            {fallback?.summary && <p className="font-medium">{fallback.summary}</p>}
            {fallback?.detail && <p className="text-xs text-content-secondary">{fallback.detail}</p>}
            {keywords}
          </section>}
          {term && <>
            <section className={panel}>
              <h3 className="mb-1 text-xs font-semibold text-primary-strong">术语精解</h3><p>{term.detail}</p>
            </section>
            {(term.positive || term.negative) && <div className="grid gap-2.5 sm:grid-cols-2">
              {[
                ['吉象 / 得用', term.positive, 'text-[var(--success-text)]'],
                ['忌象 / 留意', term.negative, 'text-primary-deep'],
              ].map(([label, detail, tone]) => detail && <section key={label} className={panel}>
                <h3 className={`text-xs font-semibold ${tone}`}>{label}</h3><p className="text-xs text-content-secondary">{detail}</p>
              </section>)}
            </div>}
            {term.advice && <section className={panel}>
              <h3 className="text-xs font-semibold">推演取用参考</h3><p className="text-xs text-content-secondary">{term.advice}</p>
            </section>}
            {term.classicRef && <p className="text-xs text-muted-foreground">典籍出处：{term.classicRef}</p>}
          </>}
          {hexagram && <>
            <section className={panel}>
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                <h3 className="font-semibold text-primary-strong">《周易》第{hexagram.id}卦 · {hexagram.name}</h3>
                <span className="text-muted-foreground">上{hexagram.upper}下{hexagram.lower} · {hexagram.palace}宫</span>
              </div>
              <p className="font-semibold">卦辞：{hexagram.guaCi}</p>
              <p className="mt-1 text-content-secondary">彖传：{hexagram.tuanCi}</p>
              <p className="mt-1 text-content-secondary">大象：{hexagram.daXiang}</p>
              {hexagram.yongCi && <p className="mt-1 text-content-secondary">用辞：{hexagram.yongCi}</p>}
            </section>
            <div className="grid gap-2 sm:grid-cols-2">
              {hexagram.yaos.map(yao => <section key={yao.position} className="rounded-md border border-border bg-card px-3 py-2 text-xs">
                <strong className="text-primary-strong">{yao.positionName}：{yao.yaoCi}</strong>
                <p className="mt-0.5 text-muted-foreground">象曰：{yao.xiaoXiang}</p>
              </section>)}
            </div>
            <div className="flex flex-wrap justify-between gap-2 text-xs text-muted-foreground">
              <span>维基文库校订版《周易》经文（仅作当前卦象参考）</span>
            </div>
          </>}
          {loadingHex && (
            <div role="status" aria-label="正在加载卦辞经文" className="grid gap-2">
              <div className="ws-skeleton-block h-16 w-full rounded-md" />
              <div className="ws-skeleton-block h-12 w-full rounded-md" />
            </div>
          )}
          {showFallback && <>
            {keywords}
            <section className={panel}>
              {fallback?.detail || fallback?.summary ? <>
                {fallback.summary && <p className="font-medium">{fallback.summary}</p>}
                {fallback.detail && <p className="mt-1.5 text-content-secondary">{fallback.detail}</p>}
                {fallback.advice && <p className="mt-1.5 text-xs text-muted-foreground">解读线索：{fallback.advice}</p>}
                {fallback.classicRef && <p className="mt-1.5 text-xs text-muted-foreground">依据：{fallback.classicRef}</p>}
              </> : <p className="text-content-secondary">暂未收录「{cleaned}」的独立百科词条，请结合当前盘面主宫关系、十神生克或所占问事综合判断。</p>}
            </section>
          </>}
        </DialogBody>
        <DialogFooter><Button variant="primary" onClick={() => modals.close('term', session.key)}>关闭</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
