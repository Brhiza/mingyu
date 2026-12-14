import type { ReactNode } from 'react';
import { BookA, Inbox, Sparkles } from 'lucide-react';
import { Button } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import { WorkspaceSkeleton } from '../components/WorkspaceSkeleton';
import type { CultureToolTabId } from '../components/culture/culture-types';
import type { birthForNaming, namingPreferences } from '../../systems/naming-foundation';

type Character = { char: string; kangxiStrokes?: number; wuxing?: string; definition?: string };
type Detail = Omit<Character, 'char'> & {
  pinyin?: string; simplifiedStrokes?: number; radical?: string; structure?: string; kangxiText?: string;
};
type NameAnalysis = {
  surname: string; given: string; chars: Array<Character & { pinyin?: string }>;
  grids: Record<string, { num: number; wuxing: string; role: string; level: string; keywords: string }>;
  sancai: { combo: string; level: string; text: string };
};
const titles = { 'character-query': '字典结果', 'chinese-name': '综合结果', 'chinese-naming': '候选比较' };
const gridLabels: Record<string, string> = { tian: '天格', ren: '人格', di: '地格', wai: '外格', zong: '总格' };
const characterGrid = 'culture-character-list mt-4 grid items-start gap-2 max-[700px]:grid-cols-1';
const resultButton = 'grid cursor-pointer gap-1 rounded-xl border border-border bg-muted p-2.5';

function EmptyResult({ icon: Icon, title, guide }: { icon: typeof Inbox; title: string; guide?: string | null }) {
  return <div className="culture-tools-empty grid min-h-97.5 place-items-center content-center text-center max-lg:min-h-37.5 max-lg:px-3 max-lg:py-4">
    <span className="mb-3.5 grid size-16 place-items-center rounded-2xl bg-muted text-primary-strong max-lg:mb-2 max-lg:size-11" aria-hidden="true">
      <Icon className="size-7 max-lg:size-5" />
    </span>
    <h3 className="m-0 mb-2 text-base">{title}</h3>
    {guide && <p className="m-0 max-w-90 text-sm text-muted-foreground">{guide}</p>}
  </div>;
}

function CharacterCard({ char, pinyin, facts, definition, classic, clamp }: {
  char: string; pinyin?: string; facts: string[]; definition?: string; classic?: string; clamp?: boolean;
}) {
  return <div className="grid grid-cols-[38px_1fr] gap-x-2.5 gap-y-0.5 rounded-xl border border-border bg-muted p-3">
    <strong className="row-span-3 font-sans text-3xl text-primary-strong">{char}</strong>
    {pinyin !== undefined && <span className="font-semibold">{pinyin}</span>}
    {facts.map((fact) => <small key={fact} className="text-[10px] text-muted-foreground">{fact}</small>)}
    {definition && <p className={cn('col-span-full mt-2 text-xs leading-relaxed text-muted-foreground', clamp && 'line-clamp-3')}>{definition}</p>}
    {classic && <details className="culture-character-classic col-span-full mt-2 min-w-0 text-xs leading-loose text-muted-foreground">
      <summary className="cursor-pointer text-primary-strong">康熙字典原文</summary>
      <p className="whitespace-pre-wrap wrap-anywhere">{classic}</p>
    </details>}
  </div>;
}

function NameAnalysisCard({ analysis }: { analysis: NameAnalysis }) {
  return <article className="culture-name-report">
    <header className="border-b border-border pb-4">
      <h3 className="mb-1 text-2xl">{analysis.surname}{analysis.given}</h3>
      <p className="text-muted-foreground">{analysis.chars.map((item) => item.pinyin ?? '读音待补').join(' · ')}</p>
    </header>
    <div className={cn(characterGrid, 'grid-cols-3')}>
      {analysis.chars.map((item, index) => <CharacterCard key={index} {...item} pinyin={item.pinyin ?? ''}
        facts={[`康熙 ${item.kangxiStrokes} 画 · ${item.wuxing ?? '待定'}`]} />)}
    </div>
    <strong className="culture-tradition-heading mt-4 block text-sm">五格与三才</strong>
    <div className="culture-grid-list">
      {Object.entries(analysis.grids).map(([id, grid]) => <div key={id}>
        <span>{gridLabels[id] ?? id}（{grid.role}）</span><strong>{grid.num}</strong>
        <small>{grid.wuxing} · {grid.level}</small><p>{grid.keywords}</p>
      </div>)}
    </div>
    <div className="culture-sancai grid gap-1 rounded-xl bg-muted p-3.5">
      <strong>三才配置 · {analysis.sancai.combo}（{analysis.sancai.level}）</strong>
      <span className="text-xs leading-relaxed text-muted-foreground">{analysis.sancai.text}</span>
    </div>
  </article>;
}

export function CultureToolResult({ isLoading, errorMsg, idleGuideMsg, resultData, activeTab, setHanziMode, setHanziText, executeAndRenderCard,
  selectedCandidateIdx, setSelectedCandidateIdx }: {
  isLoading: boolean; errorMsg: string | null; idleGuideMsg: string | null; resultData: unknown;
  activeTab: CultureToolTabId;
  setHanziMode: (mode: 'text' | 'search') => void; setHanziText: (text: string) => void;
  executeAndRenderCard: (mode?: 'text' | 'search', text?: string, offsetOverride?: number) => Promise<void>;
  selectedCandidateIdx: number; setSelectedCandidateIdx: (index: number) => void;
}) {
  if (isLoading) return <WorkspaceSkeleton variant="calendar" />;
  if (errorMsg) return <div className="culture-tools-error mb-3.5 rounded-xl border border-destructive/25 bg-destructive/10 px-4 py-3 text-destructive" role="alert">{errorMsg}</div>;
  if (idleGuideMsg !== null || resultData === undefined) return <EmptyResult icon={BookA} title="等待输入" guide={idleGuideMsg} />;
  if (!resultData || typeof resultData !== 'object') return <EmptyResult icon={Inbox} title="暂无结果" />;

  let report: ReactNode;
  switch (activeTab) {
    case 'character-query': {
      const { result } = resultData as {
        result?: {
          characters?: Array<{ char: string; detail?: Detail | null }>;
          items?: Character[]; total?: number; offset?: number; nextOffset?: number | null;
        };
      };
      report = <CharacterResult result={result} onLookup={(char) => {
        setHanziMode('text');
        setHanziText(char);
        void executeAndRenderCard('text', char);
      }} onPage={(nextOffset) => void executeAndRenderCard('search', undefined, nextOffset)} />;
      break;
    }
    case 'chinese-name': {
      const { analysis } = resultData as { analysis?: NameAnalysis };
      if (!analysis) return null;
      report = <NameAnalysisCard analysis={analysis} />;
      break;
    }
    case 'chinese-naming': {
      const { candidates = [] } = resultData as { candidates?: Array<{ fullName: string; analysis: NameAnalysis }> };
      const selected = candidates[selectedCandidateIdx] ?? candidates[0];
      report = selected ? <>
        <div className="culture-name-grid mb-5 grid grid-cols-4 gap-2 max-[700px]:grid-cols-3">
          {candidates.map((item, index) => <Button key={index} type="button" variant={null} size={null}
            className={cn(resultButton, 'text-left', selected === item && 'is-selected border-border-contrast bg-accent')}
            onClick={() => setSelectedCandidateIdx(index)}>
            <strong className="text-lg">{item.fullName}</strong>
            <small className="truncate text-[10px] text-muted-foreground">{item.analysis.sancai.combo} · {item.analysis.chars.slice(item.analysis.surname.length).map((char) => char.wuxing ?? '').join('')}</small>
          </Button>)}
        </div>
        <NameAnalysisCard analysis={selected.analysis} />
      </> : <EmptyResult icon={Sparkles} title="暂无候选名字" />;
      break;
    }
  }
  const { birthContext, preference } = resultData as {
    birthContext?: Awaited<ReturnType<typeof birthForNaming>>;
    preference?: ReturnType<typeof namingPreferences>;
  };
  const range = birthContext?.rangeInput;
  return <>
    <header className="culture-tools-section-heading mb-4"><h2 className="m-0 font-sans text-[15px] font-bold text-foreground">{titles[activeTab]}</h2></header>
    {birthContext?.precision === 'range' && <p className="mb-3 text-xs text-content-secondary">
      {range ? `出生区间 [${range.start}, ${range.end})，` : '出生时刻未定，'}共 {birthContext.segments.length} 个候选时段。
      {preference && `${preference.source}：${preference.stable.join('、') || '无共同取向'}${preference.conditional.length ? `，部分候选另取${preference.conditional.join('、')}` : ''}。`}
    </p>}
    {report}
  </>;
}

function CharacterResult({ result, onLookup, onPage }: {
  result?: { characters?: Array<{ char: string; detail?: Detail | null }>; items?: Character[]; total?: number; offset?: number; nextOffset?: number | null };
  onLookup: (char: string) => void;
  onPage: (offset: number) => void;
}) {
  if (result?.characters) return <div className={cn(characterGrid, 'is-analysis grid-cols-2')}>
    {result.characters.map(({ char, detail }, index) => <CharacterCard key={index} char={char}
      pinyin={detail ? detail.pinyin ?? '读音待补' : undefined} classic={detail?.kangxiText}
      definition={detail ? detail.definition ?? '暂无释义' : '字典暂未收录这个字。'}
      facts={detail ? [
        `简体 ${detail.simplifiedStrokes ?? '—'} 画 · 部首 ${detail.radical ?? '—'} · ${detail.structure ?? '—'}`,
        `姓名学康熙 ${detail.kangxiStrokes ?? '—'} 画 · 五行属${detail.wuxing ?? '待定'}`,
      ] : []} />)}
  </div>;
  if (!result?.items) return null;
  const total = result.total ?? result.items.length;
  const offset = result.offset ?? 0;
  const nextOffset = result.nextOffset ?? null;
  const hasPrev = offset > 0;
  const hasNext = nextOffset !== null;
  return <div className="culture-character-pool mt-6 border-t border-border pt-5">
    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
      <h3 className="m-0 text-sm">
        符合条件的字（{total > 0 ? `第 ${offset + 1}–${offset + result.items.length} / 共 ${total} 字` : '共 0 字'}，点击查看详情）
      </h3>
      {(hasPrev || hasNext) && (
        <div className="flex items-center gap-1.5">
          <Button type="button" size="xs" variant="secondary" disabled={!hasPrev} onClick={() => onPage(Math.max(0, offset - 40))}>上一页</Button>
          <Button type="button" size="xs" variant="secondary" disabled={!hasNext} onClick={() => hasNext && onPage(nextOffset)}>下一页</Button>
        </div>
      )}
    </div>
    <div className="grid grid-cols-6 gap-2 max-[700px]:grid-cols-4">
      {result.items.map((item) => <Button key={item.char} type="button" variant={null} size={null}
        className={cn(resultButton, 'px-1')} title={item.definition ?? ''} onClick={() => onLookup(item.char)}>
        <strong className="text-xl">{item.char}</strong>
        <small className="text-[9px] text-muted-foreground">{item.kangxiStrokes}画 · {item.wuxing ?? '待定'}</small>
      </Button>)}
    </div>
  </div>;
}
