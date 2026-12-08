import matterData from '../../data/inspiration/matter.json';
import natalData from '../../data/inspiration/natal.json';
import compatibilityData from '../../data/inspiration/compatibility.json';
import methodsData from '../../data/inspiration/methods.json';
import type { Method } from '../../schemas/index';

export type InspirationContextMode = 'natal' | 'compatibility' | 'divination' | 'tool';
export type InspirationMethod = Method | 'custom-oracle';
type PromptKind = 'matter' | 'natal' | 'compatibility' | 'method';

export interface InspirationEntry {
  label: string;
  question: string;
  prompt: string;
  dimensions: readonly string[];
  keywords?: string;
}

export interface InspirationSubSection {
  id: string;
  heading: string;
  items: readonly InspirationEntry[];
}

export interface InspirationTabGroup {
  id: string;
  label: string;
  sections: readonly InspirationSubSection[];
}

type StoredSection = Omit<InspirationSubSection, 'items'> & { items: readonly (readonly string[])[] };
type StoredGroup = { id?: string; label: string; sections: readonly StoredSection[] };

const MEDICAL_GUARD_SECTIONS = new Set(['matter-wellbeing', 'natal-body-sec', 'sp-wuyun']);
const LEGAL_GUARD_SECTIONS = new Set(['matter-contract', 'natal-risk-sec']);

export function buildDetailedPrompt(
  kind: PromptKind,
  contextLabel: string,
  label: string,
  summary: string,
  dimensions: readonly string[],
  sectionId: string,
): string {
  const list = dimensions.map((dim, idx) => `${idx + 1}. ${dim}`).join('\n');
  let body = '';
  switch (kind) {
    case 'matter':
      body = `我想占断「${label}」（${summary}）。请直接依据当前盘面深入解析，无需等我补充更多背景，先给清晰结论与倾向，再重点拆解：\n${list}\n请同时说明现实表现、关键时间窗口或应期信号、主要避坑边界与可直接落地的第一步建议。`;
      break;
    case 'natal':
      body = `请结合我的本命盘与岁运节奏，围绕「${label}」（${summary}）做系统深入解读。请先给出整体定调与核心结论，再逐项展开：\n${list}\n请结合原局底色与当前大运流年，说明现实表现、关键年份窗口、易踩盲区与当下可调整方向。`;
      break;
    case 'compatibility':
      body = `请结合双人合盘配置与双方当下运势，围绕「${contextLabel} · ${label}」（${summary}）做深度合盘解析。请先给出整体契合结论与关系定性，再重点拆解：\n${list}\n请给出具体相处策略、需要提前立好的边界，以及近期至未来一两年的关键节奏节点。`;
      break;
    case 'method':
      body = `请发挥「${contextLabel}」的体系专长，围绕「${label}」（${summary}）做深度专业解读。请先给清晰定性与核心结论，再按本体系核心抓手逐项拆解：\n${list}\n请将盘面信号转化为直白易懂的现实表现、关键时间或方位提示与可执行建议，避免只堆术语。`;
      break;
  }
  if (MEDICAL_GUARD_SECTIONS.has(sectionId)) {
    body += '\n（仅作传统象意与日常养护参考，不替代专业医疗诊断）';
  } else if (LEGAL_GUARD_SECTIONS.has(sectionId)) {
    body += '\n（仅作思路与风控参考，重要决策请结合专业法律意见）';
  }
  return body;
}

function decodeGroup<Group extends StoredGroup>(group: Group, kind: PromptKind) {
  return {
    ...group,
    sections: group.sections.map(({ id, heading, items }): InspirationSubSection => ({
      id,
      heading,
      items: items.map(([label, question, keywords, rawDimensions = '']): InspirationEntry => {
        const dimensions = rawDimensions
          .split('｜')
          .map((part) => part.trim())
          .filter(Boolean);
        return {
          label,
          question,
          dimensions,
          prompt: buildDetailedPrompt(kind, group.label, label, question, dimensions, id),
          ...(keywords ? { keywords } : {}),
        };
      }),
    })),
  };
}

export const MATTER_INSPIRATION_TABS: readonly InspirationTabGroup[] = (matterData as StoredGroup[]).map((group) =>
  decodeGroup(group, 'matter'),
) as InspirationTabGroup[];

export const NATAL_INSPIRATION_TABS: readonly InspirationTabGroup[] = (natalData as StoredGroup[]).map((group) =>
  decodeGroup(group, 'natal'),
) as InspirationTabGroup[];

export const COMPAT_INSPIRATION_TABS: readonly InspirationTabGroup[] = (compatibilityData as StoredGroup[]).map((group) =>
  decodeGroup(group, 'compatibility'),
) as InspirationTabGroup[];

export const METHOD_SPECIAL_INSPIRATION: Partial<
  Record<InspirationMethod, { label: string; sections: readonly InspirationSubSection[] }>
> = Object.fromEntries(
  Object.entries(methodsData as Record<string, StoredGroup>).map(([method, group]) => [
    method,
    decodeGroup(group, 'method'),
  ]),
);
