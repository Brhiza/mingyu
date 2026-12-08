import { methodLabels, type Method } from '../../method-meta';
import { cosineSimilarity, getSemanticEmbedder } from '../../router-model/runtime-hook';
import type { CompatibilityRecord, DivinationRecord } from '../../web/workspace/cases-store';
import type { AgentChatSession } from '../../web/web-agent';
import { CUSTOM_ORACLE_LABEL } from '../workspace-catalog';

type HistoryItem = { id: string; updatedAt: string; badgeText: string; title: string; subtitle?: string };
export type UnifiedHistoryItem = HistoryItem & (
  | { kind: 'divination' | 'instant'; rawDiv: DivinationRecord }
  | { kind: 'compatibility'; rawCompat: CompatibilityRecord }
  | { kind: 'chat'; rawChat: AgentChatSession }
);
export type HistoryFilter = 'all' | UnifiedHistoryItem['kind'];

export function filterHistoryItems(
  divinations: DivinationRecord[], compatibility: CompatibilityRecord[], sessions: readonly AgentChatSession[],
  filter: HistoryFilter, keyword: string,
): UnifiedHistoryItem[] {
  const query = keyword.trim().toLowerCase();
  const items: UnifiedHistoryItem[] = [];
  const semanticCandidates: Array<{ item: UnifiedHistoryItem; text: string }> = [];
  function add(item: UnifiedHistoryItem, searchableLabel: string) {
    const fullText = `${searchableLabel} ${item.title} ${item.subtitle ?? ''}`;
    if (!query || fullText.toLowerCase().includes(query)) {
      items.push(item);
    } else if (query.length >= 2) {
      semanticCandidates.push({ item, text: `${item.title} ${item.subtitle ?? ''}`.trim() });
    }
  }
  for (const rawDiv of divinations) {
    const { id, updatedAt, method, methodLabel, result } = rawDiv;
    const kind = rawDiv.type === 'instant' ? 'instant' : 'divination';
    if (filter !== 'all' && filter !== kind) continue;
    const label = methodLabel
      || (method === 'custom-oracle' || method === 'shiyue-oracle' ? CUSTOM_ORACLE_LABEL : methodLabels[method as Method])
      || method;
    const badgeText = label;
    const title = rawDiv.question?.trim() || label;
    const rawSummary = rawDiv.summaryTitle?.trim() || (result && typeof result === 'object'
      ? (result as { summary?: { title?: unknown } }).summary?.title : undefined);
    const summary = typeof rawSummary === 'string' ? rawSummary.trim() : '';
    const subtitle = kind === 'instant' ? (rawDiv.timeStandard === 'true-solar' ? '真太阳时起盘' : '北京时间起盘')
      : summary && summary !== title ? summary : undefined;
    add({ id, kind, updatedAt, badgeText, title, subtitle, rawDiv }, `${kind === 'instant' ? '即时盘' : '占卜'} · ${label}`);
  }
  if (filter === 'all' || filter === 'compatibility') {
    for (const rawCompat of compatibility) {
      if (!rawCompat?.person1 || !rawCompat.person2) continue;
      const { id, updatedAt, method, person1, person2, primaryName, partnerName, question } = rawCompat;
      const fallback = method === 'ziwei-synastry' ? '紫微合盘' : method === 'astrolabe-synastry' ? '星盘合盘' : '八字合盘';
      const badgeText = methodLabels[method as Method] ?? fallback;
      const title = `${person1.name || primaryName || '命主一'} & ${person2.name || partnerName || '命主二'}`;
      const subtitle = question?.trim() ||
        [person1, person2].map(({ year, month, day }) => `${year}-${month}-${day}`).join(' × ');
      add({ id, updatedAt, kind: 'compatibility', badgeText, title, subtitle, rawCompat }, `合盘 ${badgeText}`);
    }
  }
  if (filter === 'all' || filter === 'chat') {
    for (const rawChat of sessions) {
      const { id, updatedAt, messages } = rawChat;
      if (!messages.length) continue;
      const last = [...messages].reverse().find((message) => message.content.trim());
      const subtitle = last?.content.replace(/\s+/g, ' ').trim().slice(0, 42);
      add({ id, updatedAt, kind: 'chat', badgeText: '对话', title: rawChat.title?.trim() || 'AI 对话', subtitle, rawChat }, '对话');
    }
  }
  const sorted = items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (query.length >= 2 && semanticCandidates.length > 0) {
    const embed = getSemanticEmbedder();
    if (embed) {
      const qVec = embed(keyword.trim());
      const scored = semanticCandidates
        .map((cand) => ({ item: cand.item, score: cosineSimilarity(qVec, embed(cand.text)) }))
        .filter((entry) => entry.score >= 0.5)
        .sort((a, b) => b.score - a.score)
        .slice(0, 25);
      for (const entry of scored) sorted.push(entry.item);
    }
  }
  return sorted;
}
