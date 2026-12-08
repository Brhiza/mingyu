import type { ReactNode } from 'react';
import { BadgeList, type BoardTag } from '../shared/BoardLayout';
import { BoardDetailBar, BoardModalTrigger } from '../shared/BoardPrimitives';
import { BoardMiniCardGrid, type MiniCardDescriptor } from '../shared/BoardShell';
import { asNumber, asRecord as rec, asString, strings, type UnknownRecord } from '../shared/types';

export const PEOPLE = ['person1', 'person2'] as const;
export const STACK = 'synastry-board-stack grid min-w-0 gap-4 max-[679px]:gap-2';
export const str = (value: unknown, fallback = '') => asString(value) ?? fallback;
export const names = (raw: { input?: unknown }) => PEOPLE.map((key, i) => str(rec(rec(raw.input)?.[key])?.name, i ? '命主二' : '命主一'));
export const subtitle = (result: unknown) => strings(rec(rec(result)?.summary)?.lines).join(' · ') || undefined;
export const range = (r?: { startYear?: unknown; endYear?: unknown }) => `${asNumber(r?.startYear) ?? ''}–${asNumber(r?.endYear) ?? ''}`;
export const chips = (tags: BoardTag[]) => tags.length > 0 && <BadgeList tags={tags} />;
export const badge = (text: ReactNode, tone = 'neutral') => <span className={`wb-badge wb-badge-${tone}`}>{text}</span>;

export function cardSection<T>(title: string, items: readonly T[], describe: (item: T) => MiniCardDescriptor) {
  return <BoardMiniCardGrid title={title} items={items} describe={describe} />;
}

export function details(label: string, title: string, count: string | undefined, content: ReactNode) {
  return <BoardDetailBar><BoardModalTrigger label={label} title={title} badge={count} renderContent={() => content} /></BoardDetailBar>;
}
