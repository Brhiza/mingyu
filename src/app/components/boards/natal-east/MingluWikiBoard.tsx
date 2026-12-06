import '../shared/boards-common.css';
import './natal-east.css';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { formatPersonalBoardTitle, type BoardComponentProps } from '../shared/types';
import { buildMingluBadges, buildMingluChapters, buildMingluMarkdown, MingluChapterBody, MingluTags, readMingluData } from './MingluChapters';

function MingluReport({ data, personName }: { data: NonNullable<ReturnType<typeof readMingluData>>; personName?: string }) {
  const chapters = useMemo(() => buildMingluChapters(data), [data]);
  const badges = buildMingluBadges(data, chapters.length);
  const id = useId();
  const main = useRef<HTMLDivElement>(null);
  const [active, setActive] = useState<string>();
  const [copyStatus, setCopyStatus] = useState<'idle' | 'success' | 'error'>('idle');
  const copyRequest = useRef(0);

  useEffect(() => {
    const root = main.current;
    if (!root || typeof IntersectionObserver === 'undefined' || chapters.length < 2) return;
    const observer = new IntersectionObserver((entries) => {
      const visible = entries.find(({ isIntersecting }) => isIntersecting);
      if (visible?.target instanceof HTMLElement) setActive(visible.target.dataset.chapter);
    }, { rootMargin: '-12% 0px -70% 0px', threshold: 0.01 });
    for (const section of root.children) observer.observe(section);
    return () => observer.disconnect();
  }, [chapters]);

  useEffect(() => {
    return () => { copyRequest.current += 1; };
  }, [chapters]);

  useEffect(() => {
    if (copyStatus !== 'success') return;
    const timer = setTimeout(() => setCopyStatus('idle'), 2000);
    return () => clearTimeout(timer);
  }, [copyStatus]);

  const copy = async () => {
    const request = ++copyRequest.current;
    setCopyStatus('idle');
    try {
      await navigator.clipboard.writeText(buildMingluMarkdown(chapters));
      if (request === copyRequest.current) setCopyStatus('success');
    } catch {
      if (request === copyRequest.current) setCopyStatus('error');
    }
  };

  if (!chapters.length) return null;
  const current = chapters.some((chapter) => chapter.id === active) ? active : chapters[0].id;
  return <div className="minglu-dossier-root v2-result-board-stack">
    <header className="board-card minglu-dossier-header">
      <div className="minglu-dossier-header-top flex flex-wrap items-start justify-between gap-[12px]">
        <div className="minglu-dossier-title-group">
          <h2 className="minglu-dossier-title board-title">{formatPersonalBoardTitle('命录', personName)}</h2>
          {!!badges.length && <MingluTags tags={badges} className="minglu-header-summary" />}
        </div>
        <button className="wb-tab cursor-pointer rounded-full border border-border-contrast bg-ring-soft text-primary-strong hover:bg-hover" type="button" onClick={() => void copy()} aria-live="polite">
          {copyStatus === 'success' ? '已复制' : copyStatus === 'error' ? '复制失败' : '复制命录'}
        </button>
      </div>
    </header>
    <div className="grid min-w-0 gap-3">
      <nav className="flex gap-2 overflow-x-auto rounded-lg border border-border bg-card p-2" aria-label="命录目录">
        {chapters.map((chapter) => <a key={chapter.id} href={`#${id}-${chapter.id}`}
          className="block whitespace-nowrap rounded-full border border-border px-2.5 py-1 text-xs aria-[current=location]:bg-ring-soft aria-[current=location]:text-primary-strong" aria-current={current === chapter.id ? 'location' : undefined}
          onClick={() => setActive(chapter.id)}><span className="minglu-toc-label">{chapter.title}</span></a>)}
      </nav>
      <div className="minglu-dossier-main v2-result-board-stack" ref={main}>
        {chapters.map((chapter) => <section key={chapter.id} id={`${id}-${chapter.id}`} data-chapter={chapter.id} className="board-card scroll-mt-24">
          <div className="board-head minglu-section-head"><h3 className="board-title">{chapter.title}</h3></div>
          {!!chapter.tags?.length && <MingluTags tags={chapter.tags} />}
          {chapter.notices?.map((notice) => <p className="wb-note-box whitespace-pre-line" key={notice}>{notice}</p>)}
          <MingluChapterBody chapter={chapter} />
        </section>)}
      </div>
    </div>
  </div>;
}

export function MingluWikiBoard({ data, result, personName }: BoardComponentProps) {
  const report = readMingluData(data) ?? readMingluData(result);
  return report ? <MingluReport data={report} personName={personName} /> : null;
}
