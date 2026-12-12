import { parsePromptDocument, type PromptSection } from './prompt-document';
import { renderPromptBlocks } from './prompt-blocks';
import { joinPromptQuestion } from './prompt-question';
import type { PromptSectionId } from './prompt-section-ids';

export const PROFILE_PARSE_OPTIONS = {
  maxInlineHeaderLength: 18,
  inlineRootHeaderPattern: /^【[\u4e00-\u9fa5]】$|^【(?:七政四余本命|西洋星盘本命|八字命盘|紫微斗数)/,
} as const;

const SYSTEM_ROLE_IDS: ReadonlySet<PromptSectionId> = new Set([
  'contract', 'custom-framework', 'report-format', 'output-language', 'named-framework',
]);

export function isSystemPromptSection(section: PromptSection): boolean {
  return SYSTEM_ROLE_IDS.has(section.id);
}

export function isPromptChapter(section: PromptSection): boolean {
  return section.id === 'chapter' || section.id.startsWith('minglu-chapter:');
}

export function isRangeOrCandidateSection(section: PromptSection): boolean {
  return section.id === 'qizheng-range' || section.id === 'qizheng-range-branch'
    || /^【(?:区间分支|本页分支|分支\s*1|起卦时间范围|时间范围|出生候选)/.test(section.header);
}

const TASK_ANCHOR_HEADERS = new Set([
  '【问事锚点】', '【命主资料】', '【八字命盘】', '【八字出生时段】', '【紫微斗数】',
  '【紫微出生时段候选】', '【西洋星盘本命】', '【七政四余本命】', '【七政四余出生时间范围】',
  '【命录综合资料】', '【命录综合资料（V2 聚合）】', '【命主基准与合参范围】', '【时间】',
  '【起局与规则】', '【起名条件】', '【住宅测量】', '【出生时间交集】', '【历法差异】',
  '【星历提醒】', '【出生时间校正】', '【南半球节令对照说明】', '【解读选择】',
]);

export function classifyUserSection({ id, header }: PromptSection): 'anchor' | 'adjudication' | 'dynamic' | 'raw' {
  if (id === 'task-anchor' || id === 'selection' || TASK_ANCHOR_HEADERS.has(header)) return 'anchor';
  if (
    id === 'situation' || header === '【分支差异速览】' || header === '【稳定与候选】'
    || header === '【候选取值】' || header === '【八字取用条件候选】' || header === '【用神裁定与落位】'
    || header === '【用神与作用链】' || header === '【事项用神落宫】'
    || /^【(?:跨体系|八字×紫微|同源互证|问事专轴聚焦|固定三柱专轴聚焦|未知时辰同题焦点速览|候选校核与大事线索|跨盘互证条件|双盘喜忌互补与干支制衡关系|各候选盘·问事焦点宫|占事专轴核验|.+占事专轴|奇门专轴用神生克|星盘关系专轴|关系专轴计算|关系专轴合参|双盘同题互证|考时预聚类|反证|.*(?:格局与|格局组合|格局叠合|格局叠加|相位格局|方位格局|恩用仇难|音形义与三才))/.test(header)
  ) {
    return 'adjudication';
  }
  if (
    header === '【大运】' || header === '【指定时刻岁运】' || header === '【推运参考】'
    || header === '【行运快照】' || header === '【应期条件】'
    || /^【(?:岁运|运限|三代四化|行限|小限|阶段运限|近期动态窗口)/.test(header)
  ) {
    return 'dynamic';
  }
  return 'raw';
}

export function stripInternalLabelsForLlm(text: string): string {
  return text
    .replace(/（(?:V2 聚合|压平精要|普通月令取格候选)）/g, '')
    .replace(/\(普通月令取格候选\)/g, '')
    .replace(/条件层(?:有利|不利)/g, (m) => m.slice(3))
    .replace(/（([^（）]*)[；;]\s*压平精要）/g, '（$1）');
}

/**
 * 将完整单盘提示词拆分为 system（解读契约与框架规范）与 user（XML 分域盘面事实与用户提问），
 * 用于站内直连 AI 对话，提升模型对规则契约的遵循度、前置注意力锚定并减少多体系串台。
 */
export function splitPromptIntoSystemAndUser(promptText: string): {
  system?: string;
  user: string;
} {
  if (!promptText.trim()) return { user: '' };
  const { sections, question } = parsePromptDocument(promptText, PROFILE_PARSE_OPTIONS);
  const systemParts: PromptSection[] = [];
  const buckets: Record<'anchor' | 'adjudication' | 'dynamic' | 'raw', PromptSection[]> = {
    anchor: [],
    adjudication: [],
    dynamic: [],
    raw: [],
  };

  const hasMultiSystemSections = sections.some(isPromptChapter);
  const isRangeOrCandidate = sections.some(isRangeOrCandidateSection);
  const preserveOrder = hasMultiSystemSections || isRangeOrCandidate;
  const sequentialNonSystem: PromptSection[] = [];

  for (const section of sections) {
    if (!section.header && !section.body) continue;
    if (isSystemPromptSection(section)) {
      systemParts.push(section);
      continue;
    }
    const cleaned: PromptSection = {
      ...section,
      header: stripInternalLabelsForLlm(section.header),
      body: stripInternalLabelsForLlm(section.body),
    };
    if (preserveOrder) {
      if (cleaned.id === 'task-anchor' && buckets.anchor.length === 0 && sequentialNonSystem.length === 0) {
        buckets.anchor.push(cleaned);
      } else {
        sequentialNonSystem.push(cleaned);
      }
      continue;
    }
    if (cleaned.id === 'situation') {
      const m = /^(所问[：:][^\n]+)\n([\s\S]+)$/u.exec(cleaned.body);
      if (m) {
        if (!buckets.anchor.some((s) => s.id === 'task-anchor' || /^所问[：:]/.test(s.body))) {
          buckets.anchor.push({ id: 'task-anchor', header: '【问事锚点】', body: m[1] });
        }
        buckets.adjudication.push({ ...cleaned, body: m[2] });
        continue;
      }
    }
    buckets[classifyUserSection(cleaned)].push(cleaned);
  }
  if (!systemParts.length) return { user: promptText };
  if (preserveOrder) {
    buckets.raw.push(...sequentialNonSystem);
  }

  const xmlBlocks = ([
    ['task_anchor', buckets.anchor],
    ['adjudication', buckets.adjudication],
    ['dynamic_window', buckets.dynamic],
    ['raw_plate', buckets.raw],
  ] as const)
    .filter(([, list]) => list.length > 0)
    .map(([tag, list]) => `<${tag}>\n${renderPromptBlocks(list)}\n</${tag}>`);

  const user = joinPromptQuestion(xmlBlocks.join('\n\n'), question?.text ?? '');
  const systemLead = '你是专业且善于把术数讲成大白话的解读助手，仅依据以下规则与盘面事实作答。';
  const system = `${systemLead}\n\n${renderPromptBlocks(systemParts)}`.trim();

  return { system, user };
}

