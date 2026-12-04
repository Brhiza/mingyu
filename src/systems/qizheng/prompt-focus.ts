import promptFocusData from './prompt-focus-tables.json';
type Focus = { palaces: readonly string[]; task: string; subtopics?: Record<string, string> };

// 这是提示词的分析路线，不是新增的断事规则；所有判断仍须引用盘面事实。
export const qizhengFocus: Record<string, Focus> = promptFocusData.qizhengFocus as Record<string, Focus>;
