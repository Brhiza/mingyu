import type { CSSProperties, ReactNode } from 'react';
import { cn } from '../../../../lib/utils';
import { useWorkspaceModals } from '../../../contexts/WorkspaceModalContext';
import { TagList } from '../shared/BoardLayout';
import { BoardModalTrigger } from '../shared/BoardPrimitives';
import { type BoardBadgeItem } from '../shared/BoardShell';
import { DeckArtwork } from './card-art';

export function formatCardDrawMethodLabel(raw?: string, context: 'cards' | 'ssgw' = 'cards') {
  const label = raw?.trim();
  if (!label) return undefined;
  if (/interactive|逐张|亲抽|亲手/iu.test(label)) return context === 'ssgw' ? '摇筒亲抽' : '逐张亲手抽牌';
  if (/manual|手工|录入|直录/iu.test(label)) return context === 'ssgw' ? '直录签号' : '手工录牌';
  if (/random|随机|fisher-yates/iu.test(label)) return context === 'ssgw' ? '随机摇签' : '随机抽牌';
  return label;
}

export type CardSpreadStripTone = 'major' | '木' | '火' | '土' | '金' | '水' | '风' | 'red' | 'black' | 'neutral';
export interface CardSpreadStripPill { text: string; tone?: CardSpreadStripTone }
export function CardSpreadToolbar({ pills, children }: { pills: readonly CardSpreadStripPill[]; children?: ReactNode }) {
  return pills.length || children ? (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="wb-chip-wrap">{pills.map(({ text, tone }, index) => (
        <span key={index} className="wb-badge" data-wuxing={tone}>{text}</span>
      ))}</div>
      {children}
    </div>
  ) : null;
}

export function CardSpreadGrid({ className, count, children }: { className?: string; count: number; children: ReactNode }) {
  const columns = count === 1 ? 'grid-cols-1 max-w-sm' : count === 2 ? 'grid-cols-2 max-w-2xl' : count === 3 ? 'grid-cols-3' : 'grid-cols-2 @[560px]:grid-cols-3';
  return (
    <div className="@container w-full min-w-0">
      <div className={cn('cb-tarot-spread-table cb-card-grid mx-auto grid w-full min-w-0 gap-2', columns, className)} data-card-count={count}>{children}</div>
    </div>
  );
}

export interface CardDetail {
  label: string;
  category: string;
  query?: string;
  title?: string;
  subtitle?: string;
  meaning?: string;
  keywords?: readonly string[];
  detailLines?: readonly string[];
}

export function CardDetailButton({ detail, children, className = 'board-term-trigger', ariaLabel, style }: {
  detail: CardDetail; children?: ReactNode; className?: string; ariaLabel?: string; style?: CSSProperties;
}) {
  const { openTerm } = useWorkspaceModals();
  const { label, query, category, title = label, subtitle, meaning, keywords, detailLines } = detail;
  return (
    <button type="button" className={className} aria-label={ariaLabel ?? `查看${title}详析`} style={style}
      onClick={(event) => {
        event.stopPropagation();
        openTerm(query ?? label, { category, title, subtitle, summary: meaning,
          detail: detailLines?.filter(Boolean).join('；') || undefined, keywords: keywords && [...keywords] });
      }}>{children ?? label}</button>
  );
}

export function CardBadge({ text, tone = 'neutral' }: BoardBadgeItem) {
  return <span className={`wb-badge wb-badge-${tone}`}>{text}</span>;
}

export function CardSpreadSlot({ indexLabel, position, rightTags = [], face, faceInteractive, detail, badge,
  subtitle, meaning, keywords, note, className, gridArea, chakraColor }: {
  indexLabel: number | string; position: string; rightTags?: readonly { text: string; className?: string }[];
  face: ReactNode; faceInteractive?: boolean; detail: CardDetail; badge?: BoardBadgeItem; subtitle?: string;
  meaning?: string; keywords?: readonly string[]; note?: string; className?: string; gridArea?: string; chakraColor?: string;
}) {
  return (
    <article className={cn('cb-tarot-slot-card flex h-full min-w-0 flex-col gap-2 rounded-xl border border-border bg-muted p-2 text-center @[560px]:p-3',
      '@[560px]:[grid-area:var(--card-slot-area,auto)]', className)}
      style={{ '--card-slot-area': gridArea, borderTopColor: chakraColor } as CSSProperties}>
      <div className="flex min-w-0 items-center justify-between gap-1 border-b border-border pb-1 text-[11.5px] text-muted-foreground @[520px]:text-xs">
        <strong className="truncate">{indexLabel} · {position}</strong><TagList className="hidden shrink-0 gap-1 @[400px]:flex" tags={rightTags} />
      </div>
      {faceInteractive ? face : <CardDetailButton className="w-full cursor-pointer rounded-md hover:brightness-105" detail={detail}>{face}</CardDetailButton>}
      <div className="flex min-w-0 flex-wrap items-center justify-center gap-x-1 gap-y-0.5 text-[12px] leading-tight font-semibold @[460px]:text-[13px] @[520px]:text-sm">
        <CardDetailButton detail={detail} className="board-term-trigger max-w-full wrap-anywhere" />
        {badge && <CardBadge {...badge} />}
      </div>
      {(subtitle || meaning || note) && <div className="hidden space-y-1 text-[11.5px] leading-snug text-content-secondary in-[[data-card-count='1']]:block @[380px]:block @[520px]:text-xs [&_p]:line-clamp-2 @[520px]:[&_p]:line-clamp-none">
        {subtitle && <p>{subtitle}</p>}{meaning && <p>{meaning}</p>}{note && <p>{note}</p>}
      </div>}
      {!!keywords?.length && <TagList className="hidden flex-wrap justify-center gap-1 in-[[data-card-count='1']]:flex in-[[data-card-count='2']]:flex @[520px]:flex"
        tagClassName="wb-badge" tags={keywords} />}
    </article>
  );
}

export interface CardComboEntry {
  badge: BoardBadgeItem; title: string; description: string; extraText?: string; highlight?: boolean;
  artwork?: { src?: string | null; localSrc?: string | null; version: number; alt: string };
}
export function CardComboList({ entries }: { entries: readonly CardComboEntry[] }) {
  return <div className="grid gap-2">{entries.map(({ badge, title, description, extraText, highlight, artwork }, index) => (
    <div key={index} className={cn('flex items-start gap-2 rounded-lg border border-border p-2 text-sm', highlight && 'bg-ring-soft')}>
      {artwork && <DeckArtwork className="w-12 shrink-0 rounded" {...artwork} />}
      <div><CardBadge {...badge} /> <strong>{title}：</strong>{description}{extraText && <small>（{extraText}）</small>}</div>
    </div>
  ))}</div>;
}
export function CardMetaDetails({ label, title, items }: {
  label: string; title: string; items: Array<[string, string | undefined]>;
}) {
  return items.some(([, value]) => value?.trim())
    ? <BoardModalTrigger label={label} title={title} facts={items} />
    : null;
}
