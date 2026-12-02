import * as React from 'react';
import { BookOpen, Search } from 'lucide-react';
import {
  METAPHYSICS_TERMS,
  TERM_CATEGORIES,
  type MetaphysicsTerm,
} from '../../../systems/terms';
import { Button, Card, Input } from '../../../components/ui';

const MERGED_TERMS: readonly MetaphysicsTerm[] = (() => {
  const groups = new Map<string, MetaphysicsTerm[]>();
  for (const item of METAPHYSICS_TERMS) {
    const key = `${item.category}::${item.summary.trim()}`;
    const list = groups.get(key);
    if (list) list.push(item);
    else groups.set(key, [item]);
  }
  const result: MetaphysicsTerm[] = [];
  for (const list of groups.values()) {
    if (list.length === 1) {
      result.push(list[0]!);
      continue;
    }
    const primary = [...list].sort((a, b) => {
      const richA = (a.detail ? 1 : 0) + (a.classicRef ? 1 : 0);
      const richB = (b.detail ? 1 : 0) + (b.classicRef ? 1 : 0);
      if (richB !== richA) return richB - richA;
      return b.term.length - a.term.length;
    })[0]!;
    const aliasSet = new Set<string>();
    const tagSet = new Set<string>();
    let pinyin = primary.pinyin;
    let detail = primary.detail;
    let positive = primary.positive;
    let negative = primary.negative;
    let advice = primary.advice;
    let classicRef = primary.classicRef;
    for (const entry of list) {
      if (entry.term && entry.term !== primary.term) aliasSet.add(entry.term);
      for (const a of entry.aliases ?? []) {
        if (a && a !== primary.term) aliasSet.add(a);
      }
      for (const t of entry.tags ?? []) {
        if (t) tagSet.add(t);
      }
      pinyin = pinyin || entry.pinyin;
      detail = detail || entry.detail;
      positive = positive || entry.positive;
      negative = negative || entry.negative;
      advice = advice || entry.advice;
      classicRef = classicRef || entry.classicRef;
    }
    result.push({
      ...primary,
      ...(pinyin ? { pinyin } : {}),
      ...(detail ? { detail } : {}),
      ...(positive ? { positive } : {}),
      ...(negative ? { negative } : {}),
      ...(advice ? { advice } : {}),
      ...(classicRef ? { classicRef } : {}),
      ...(aliasSet.size > 0 ? { aliases: Array.from(aliasSet) } : {}),
      ...(tagSet.size > 0 ? { tags: Array.from(tagSet) } : {}),
    });
  }
  return result;
})();

const CATEGORY_COUNTS = (() => {
  const counts = new Map<string, number>();
  for (const item of MERGED_TERMS) {
    counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
  }
  return counts;
})();

const CATEGORIES = [
  '全部',
  ...TERM_CATEGORIES.filter((cat) => (CATEGORY_COUNTS.get(cat) ?? 0) > 0),
];

const PAGE_SIZE = 60;

export function TermGlossaryPanel() {
  const [query, setQuery] = React.useState('');
  const [category, setCategory] = React.useState('全部');
  const [visibleLimit, setVisibleLimit] = React.useState(PAGE_SIZE);
  const [selected, setSelected] = React.useState<MetaphysicsTerm | null>(null);

  const allMatched = React.useMemo(() => {
    const q = query.trim().toLowerCase();
    return MERGED_TERMS.filter((item) => {
      if (category !== '全部' && item.category !== category) return false;
      if (!q) return true;
      return (
        item.term.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.detail.toLowerCase().includes(q) ||
        (item.aliases ?? []).some((a) => a.toLowerCase().includes(q)) ||
        (item.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [category, query]);

  const filtered = React.useMemo(
    () => allMatched.slice(0, visibleLimit),
    [allMatched, visibleLimit],
  );

  return (
    <div className="grid gap-3">
      <Card className="grid gap-3 p-4">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
          <Input
            type="text"
            value={query}
            placeholder="搜索术数术语，例如：天乙贵人、化忌、开门、贵人、上升点、权杖十"
            className="pl-9"
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleLimit(PAGE_SIZE);
              setSelected(null);
            }}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => {
            const count = cat === '全部' ? MERGED_TERMS.length : (CATEGORY_COUNTS.get(cat) ?? 0);
            return (
              <Button
                key={cat}
                type="button"
                size="xs"
                variant={category === cat ? 'pillActive' : 'pill'}
                onClick={() => {
                  setCategory(cat);
                  setVisibleLimit(PAGE_SIZE);
                  setSelected(null);
                }}
              >
                {`${cat} (${count})`}
              </Button>
            );
          })}
        </div>
      </Card>

      {selected ? (
        <Card className="grid gap-2.5 p-4 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex flex-wrap items-baseline gap-2">
              <strong className="text-base text-[var(--text-strong)]">{selected.term}</strong>
              {selected.aliases?.length ? (
                <span className="text-xs text-[var(--text-muted)]">{`又名 ${selected.aliases.join(' / ')}`}</span>
              ) : null}
              {selected.pinyin ? <span className="text-[var(--text-muted)]">{selected.pinyin}</span> : null}
            </div>
            <Button type="button" variant="ghost" size="xs" onClick={() => setSelected(null)}>
              返回列表
            </Button>
          </div>
          <p className="m-0 leading-relaxed text-[var(--text-primary)]">{selected.summary}</p>
          {selected.detail ? <p className="m-0 leading-relaxed text-[var(--text-secondary)]">{selected.detail}</p> : null}
          {selected.positive ? <p className="m-0 text-[var(--text-secondary)]">{`吉象：${selected.positive}`}</p> : null}
          {selected.negative ? <p className="m-0 text-[var(--text-secondary)]">{`留意：${selected.negative}`}</p> : null}
          {selected.advice ? <p className="m-0 text-[var(--text-secondary)]">{`参考：${selected.advice}`}</p> : null}
          {selected.classicRef ? (
            <p className="m-0 rounded-lg bg-[var(--surface-soft)] p-2.5 text-[var(--text-muted)]">
              {selected.classicRef}
            </p>
          ) : null}
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {filtered.map((item) => (
            <button
              key={`${item.category}-${item.term}`}
              type="button"
              onClick={() => setSelected(item)}
              className="grid gap-1 rounded-xl border border-[var(--border-soft)] bg-[var(--surface-base)] p-3 text-left transition-colors hover:border-[var(--border-contrast)] cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <strong className="flex min-w-0 items-center gap-1.5 text-sm text-[var(--text-strong)]">
                  <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--accent-strong)]" />
                  <span className="truncate">{item.term}</span>
                  {item.aliases?.length ? (
                    <span className="shrink-0 text-xs font-normal text-[var(--text-muted)]">
                      {`· ${item.aliases.slice(0, 2).join(' / ')}`}
                    </span>
                  ) : null}
                </strong>
                <span className="rounded bg-[var(--surface-soft)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-muted)]">
                  {item.category}
                </span>
              </div>
              <span className="line-clamp-2 text-xs text-[var(--text-secondary)]">{item.summary}</span>
            </button>
          ))}
          {filtered.length === 0 ? (
            <Card className="p-6 text-center text-xs text-[var(--text-muted)] sm:col-span-2">
              未找到匹配术语
            </Card>
          ) : allMatched.length > filtered.length ? (
            <div className="flex justify-center pt-1 sm:col-span-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
              >
                {`加载更多（还有 ${allMatched.length - filtered.length} 条）`}
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
