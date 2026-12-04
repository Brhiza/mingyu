import { createAsyncGeneration } from '../../lib/async-generation';
import * as React from 'react';
import { loadGlobalRules } from '../../web/web-settings';
import { runCalculateInBackground } from '../../workers/calc-runner';
import type { CultureToolTabId } from '../components/culture/culture-types';
import type { CultureToolsPanelProps } from '../components/CultureToolsPanel';

function formatFriendlyCultureError(err: unknown): string {
  const raw = err instanceof Error ? err.message.trim() : '';
  if (raw.startsWith('[') && raw.endsWith(']')) {
    try {
      const parsed = JSON.parse(raw) as Array<{
        code?: string;
        minimum?: number;
        maximum?: number;
        path?: unknown[];
      }>;
      if (Array.isArray(parsed) && parsed.length > 0) {
        const issue = parsed[0];
        const field = String(issue.path?.[0] ?? '');
        const fieldLabels: Record<string, string> = {
          fullName: '完整姓名',
          surname: '姓氏',
          characters: '汉字输入',
          number: '数字',
          year: '公历年份',
          hexagram: '卦象',
        };
        const fieldLabel = fieldLabels[field] ?? '输入内容';
        if (issue.code === 'too_small' && typeof issue.minimum === 'number') {
          return `${fieldLabel}至少需要输入 ${issue.minimum} 个字符，请补充完整后再试。`;
        }
        if (issue.code === 'too_big' && typeof issue.maximum === 'number') {
          return `${fieldLabel}超出允许范围，请调整后再试。`;
        }
        return `${fieldLabel}填写有误，请检查后再试。`;
      }
    } catch {}
  }
  return raw && !/invalid input/i.test(raw) ? raw : '输入内容格式有误，请检查后重试。';
}

type HanziMode = 'text' | 'search';
type Length = 1 | 2;
type CultureDraft = {
  hanziMode: HanziMode; hanziText: string; hanziSearchStrokes: string; hanziSearchWuxing: '' | '金' | '木' | '水' | '火' | '土';
  hanziSearchPinyin: string; fullName: string; surnameLength: Length; nameQuestion: string; namingSurname: string;
  namingGender: 'general' | 'male' | 'female'; namingLength: Length; namingPreferredChars: string; namingForbiddenChars: string;
  namingGenerationChar: string; namingGenerationPos: 'first' | 'second'; numberValue: string;
  numberPurpose: 'phone' | 'plate' | 'general'; numberQuestion: string;
};
const initialDraft: CultureDraft = {
  hanziMode: 'text', hanziText: '', hanziSearchStrokes: '', hanziSearchWuxing: '', hanziSearchPinyin: '',
  fullName: '', surnameLength: 1, nameQuestion: '', namingSurname: '', namingGender: 'general', namingLength: 2,
  namingPreferredChars: '', namingForbiddenChars: '', namingGenerationChar: '', namingGenerationPos: 'first',
  numberValue: '', numberPurpose: 'phone', numberQuestion: '',
};

function buildPayload(method: CultureToolTabId, draft: CultureDraft, mode = draft.hanziMode, text = draft.hanziText) {
  switch (method) {
    case 'character-query': {
      const cleanHan = [...text.trim()].filter((char) => /\p{Script=Han}/u.test(char)).join('');
      const { hanziSearchStrokes: strokes, hanziSearchWuxing: wuxing, hanziSearchPinyin: pinyin } = draft;
      return mode === 'search' ? {
        question: '请根据筛选条件列出匹配的汉字与五行笔画。',
        query: { kind: 'search', ...(strokes && { strokes: Number(strokes) }), ...(wuxing && { wuxing }),
          ...(pinyin.trim() && { pinyin: pinyin.trim() }), commonOnly: true, limit: 40 },
      } : {
        question: `请解析汉字「${cleanHan || '待输入'}」的康熙笔画、五行与字义。`,
        query: { kind: 'text', text: cleanHan, includeReferences: true },
      };
    }
    case 'chinese-name':
      return { fullName: draft.fullName.trim(), surnameLength: draft.surnameLength,
        question: draft.nameQuestion.trim() || '请解析这个名字的五格三才与字义。' };
    case 'chinese-naming': {
      const surname = draft.namingSurname.trim();
      const preferredCharacters = draft.namingPreferredChars.trim();
      const forbiddenCharacters = draft.namingForbiddenChars.trim();
      const [generationCharacter] = draft.namingGenerationChar.trim();
      return {
        surname, gender: draft.namingGender, givenNameLength: draft.namingLength,
        ...(preferredCharacters && { preferredCharacters }), ...(forbiddenCharacters && { forbiddenCharacters }),
        ...(generationCharacter && { generationCharacter, generationPosition: draft.namingGenerationPos }),
        limit: 12, question: `请为「${surname}」姓比较并推荐合适的名字方案。`,
      };
    }
    case 'number-energy':
      return { value: draft.numberValue.trim(), purpose: draft.numberPurpose,
        question: draft.numberQuestion.trim() || '这个号码有哪些传统八星磁场取象？' };
  }
}

function guideMessage(method: CultureToolTabId, payload: ReturnType<typeof buildPayload>) {
  if (method === 'character-query' && payload.query?.kind === 'text' && !('text' in payload.query && payload.query.text)) {
    return '请先在左侧输入 1–20 个要解析的汉字。';
  }
  if (method === 'chinese-name' && !payload.fullName) return '请先在左侧输入需要测算的完整姓名。';
  if (method === 'chinese-naming' && !('surname' in payload && payload.surname)) return '请先在左侧输入姓氏后再生成起名方案。';
  if (method === 'number-energy' && !payload.value) return '请先在左侧输入手机号码、车牌或数字编号。';
  return null;
}

type Report = { isLoading: boolean; errorMsg: string | null; idleGuideMsg: string | null; resultData: unknown };
const emptyReport: Report = { isLoading: false, errorMsg: null, idleGuideMsg: null, resultData: undefined };

export function useCultureTool(activeTab: CultureToolTabId, { onChange, onResult }: CultureToolsPanelProps) {
  const [draft, setDraft] = React.useState(initialDraft);
  const [report, setReport] = React.useState(emptyReport);
  const [selectedCandidateIdx, setSelectedCandidateIdx] = React.useState(0);
  const [requestGeneration] = React.useState(createAsyncGeneration);
  const submittedKey = React.useRef('');
  const keyFor = (payload: ReturnType<typeof buildPayload>) => JSON.stringify([activeTab, payload]);
  const draftPayload = buildPayload(activeTab, draft);
  const draftKey = keyFor(draftPayload);

  function change<K extends keyof CultureDraft>(field: K, value: CultureDraft[K]) {
    setDraft((previous) => ({ ...previous, [field]: value }));
  }

  React.useLayoutEffect(() => {
    if (submittedKey.current !== draftKey) {
      requestGeneration.invalidate();
      setReport((previous) => previous.isLoading ? { ...previous, isLoading: false } : previous);
    }
  }, [draftKey, requestGeneration]);
  React.useLayoutEffect(() => () => requestGeneration.invalidate(), [requestGeneration]);

  async function executeAndRenderCard(mode?: HanziMode, text?: string) {
    const generation = requestGeneration.begin();
    const payload = buildPayload(activeTab, draft, mode, text);
    const guide = guideMessage(activeTab, payload);
    if (guide) {
      setReport({ ...emptyReport, idleGuideMsg: guide });
      return;
    }
    submittedKey.current = keyFor(payload);
    onChange?.(activeTab, payload);
    setReport({ ...emptyReport, isLoading: true });
    try {
      if (activeTab === 'chinese-name' && (payload.fullName?.length ?? 0) < 2) {
        throw new Error('请输入至少 2 个汉字的完整姓名。');
      }
      const result = await runCalculateInBackground<{ data?: unknown }>(activeTab, payload, {
        promptGuidance: loadGlobalRules().prompt,
      });
      if (!requestGeneration.isCurrent(generation)) return;
      onResult?.(activeTab, payload, result);
      setSelectedCandidateIdx(0);
      setReport({ ...emptyReport, resultData: result.data ?? null });
    } catch (error) {
      if (requestGeneration.isCurrent(generation)) setReport({ ...emptyReport, errorMsg: formatFriendlyCultureError(error) });
    }
  }

  React.useLayoutEffect(() => {
    setReport(emptyReport);
    if (!guideMessage(activeTab, draftPayload)) void executeAndRenderCard();
  }, [activeTab]);

  return { draft, change, report, executeAndRenderCard, selectedCandidateIdx, setSelectedCandidateIdx };
}
