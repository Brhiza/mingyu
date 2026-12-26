import * as React from 'react';
import { BookOpen, Search, Sparkles } from 'lucide-react';
import { createAsyncGeneration } from '../../lib/async-generation';
import { runCalculateInBackground } from '../../workers/calc-runner';
import { PageSchoolSettingsButton, useGlobalRules } from './shared/PageSchoolSettingsButton';
import { applyGlobalRulesToPayload } from '../../web/web-settings';
import type { zhouyiEightPalace } from '../../systems/school-algorithms/zhouyi';
import { describeChange, zhouyiLineName, type ZhouyiChange } from '../../systems/zhouyi-changes';
import type { Hexagram } from '../../systems/zhouyi-text';
import { Button, Card, CopyButton, Input, SegmentedTabs, Select } from '../../components/ui/index';

type ZhouyiMode = 'hexagram' | 'search' | 'wings';

interface ZhouyiLookupResponse {
  summary?: { title?: string; lines?: string[] };
  prompt?: { text?: string };
  data?: { result?: Record<string, unknown> };
}

const WING_OPTIONS = [
  { value: '', label: '全部十翼' },
  { value: '文言传', label: '文言传' },
  { value: '系辞上传', label: '系辞上传' },
  { value: '系辞下传', label: '系辞下传' },
  { value: '说卦传', label: '说卦传' },
  { value: '序卦传', label: '序卦传' },
  { value: '杂卦传', label: '杂卦传' },
] as const;

export interface ZhouyiLookupPanelProps {
  onOpenInResult?: (payload: Record<string, unknown>, result: unknown) => void;
}

export function ZhouyiLookupPanel({ onOpenInResult }: ZhouyiLookupPanelProps) {
  const rules = useGlobalRules();
  const schoolsKey = JSON.stringify(rules.prompt.schoolSelections?.zhouyi ?? {});
  const [mode, setMode] = React.useState<ZhouyiMode>('hexagram');
  const [hexQuery, setHexQuery] = React.useState('乾');
  const [lineNum, setLineNum] = React.useState('');
  const [movingLines, setMovingLines] = React.useState<number[]>([]);
  const [searchText, setSearchText] = React.useState('天行健');
  const [wingName, setWingName] = React.useState('');
  const [wingText, setWingText] = React.useState('');
  const [question, setQuestion] = React.useState('请结合这段《周易》经文解读其核心意涵与处事启发。');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [queryGeneration] = React.useState(createAsyncGeneration);
  const draftKey = JSON.stringify([mode, hexQuery, lineNum, movingLines, searchText, wingName, wingText, question, schoolsKey]);
  const loadSelected = React.useRef(false);
  const [lookup, setLookup] = React.useState<{
    draftKey: string;
    payload: { question: string; query: Record<string, unknown> };
    response: ZhouyiLookupResponse;
  } | null>(null);

  const runQuery = React.useCallback(async (offset = 0) => {
    const token = queryGeneration.begin();
    setLoading(true);
    setError(null);
    try {
      let query: Record<string, unknown>;
      if (mode === 'hexagram') {
        const trimmed = hexQuery.trim() || '1';
        const asId = /^\d+$/.test(trimmed) ? Number(trimmed) : undefined;
        const line = /^\d+$/.test(lineNum.trim()) ? Number(lineNum.trim()) : undefined;
        query = {
          kind: 'hexagram',
          ...(asId !== undefined ? { id: asId } : { name: trimmed }),
          ...(line !== undefined && line >= 1 && line <= 6 ? { line } : {}),
          ...(lineNum === 'change' ? { movingLines } : {}),
        };
      } else if (mode === 'search') {
        if (!searchText.trim()) throw new Error('请输入要检索的经文关键词。');
        query = { kind: 'search', text: searchText.trim(), limit: 20, offset };
      } else {
        query = {
          kind: 'wings',
          ...(wingName ? { wing: wingName } : {}),
          ...(wingText.trim() ? { text: wingText.trim() } : {}),
          limit: 20, offset,
        };
      }
      const payload = applyGlobalRulesToPayload('zhouyi', {
        question: question.trim() || '请解读这段《周易》原文。',
        query,
      }, false, rules) as { question: string; query: Record<string, unknown> };
      const response = (await runCalculateInBackground('zhouyi', payload, { promptGuidance: rules.prompt })) as ZhouyiLookupResponse;
      if (queryGeneration.isCurrent(token)) setLookup({ draftKey, payload, response });
    } catch (err) {
      if (queryGeneration.isCurrent(token)) {
        setError(err instanceof Error ? err.message : '检索失败，请检查输入内容。');
      }
    } finally {
      if (queryGeneration.isCurrent(token)) setLoading(false);
    }
  }, [mode, hexQuery, lineNum, movingLines, searchText, wingName, wingText, question, queryGeneration, rules, draftKey]);

  React.useLayoutEffect(() => () => queryGeneration.invalidate(), [queryGeneration]);

  React.useEffect(() => {
    void runQuery();
    // 初次和切换解读法时刷新，输入框逐字编辑不触发请求。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [schoolsKey]);

  React.useEffect(() => {
    if (!loadSelected.current) return;
    loadSelected.current = false;
    void runQuery();
  }, [runQuery]);

  const promptText = !loading && !error && lookup?.draftKey === draftKey ? lookup.response.prompt?.text ?? '' : '';
  const page = promptText ? lookup?.response.data?.result : undefined;
  const offset = typeof page?.offset === 'number' ? page.offset : 0;
  const next = typeof page?.nextOffset === 'number' ? page.nextOffset : undefined;
  const fields = {
    hexagram: <>
      {renderTextField({ label: '卦名或卦序（1–64）', placeholder: '例如：乾、坤、既济，或数字 1–64', value: hexQuery, onChange: setHexQuery })}
      {renderChoiceField({ label: '查阅范围', value: lineNum, onChange: setLineNum, options: lineOptions })}
      {lineNum === 'change' && <fieldset className="grid gap-2 sm:col-span-2">
        <legend className="mb-2 text-xs font-bold">选择动爻（从下往上，不选为静卦）</legend>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
          {['初', '二', '三', '四', '五', '上'].map((name, index) => {
            const pos = index + 1;
            return <label key={name} className="flex cursor-pointer items-center gap-2 rounded-lg border border-border p-2 text-sm">
              <input type="checkbox" checked={movingLines.includes(pos)} onChange={() =>
                setMovingLines((prev) => prev.includes(pos) ? prev.filter((n) => n !== pos) : [...prev, pos].sort())} />
              {name}爻
            </label>;
          })}
        </div>
      </fieldset>}
    </>,
    search: renderTextField({ label: '经文关键词', placeholder: '例如：天行健、潜龙勿用、元亨利贞', value: searchText, onChange: setSearchText }),
    wings: <>
      {renderChoiceField({ label: '选择传文', value: wingName, options: WING_OPTIONS, onChange: setWingName })}
      {renderTextField({ label: '传文关键词（可选）', placeholder: '输入关键词筛选传文片段', value: wingText, onChange: setWingText })}
    </>,
  };
  return <div className="grid gap-4">
    <Card className="grid gap-3.5 p-4 sm:p-5">
      <div className="grid gap-1.5">
        <span className="text-xs font-bold text-foreground">检索模式</span>
        <SegmentedTabs value={mode} onValueChange={(next) => { setMode(next); setError(null); }}
          ariaLabel="检索模式"
          options={[{ id: 'hexagram', label: '按卦名 / 卦序查全卦' }, { id: 'search', label: '经文关键词检索' }, { id: 'wings', label: '十翼传文浏览' }]} />
      </div>
      {mode === 'search' ? fields.search : <div className="grid gap-3 sm:grid-cols-2">{fields[mode]}</div>}
      {renderTextField({ label: '附带解读问题（可选）', placeholder: '例如：这句卦辞对当下做决定有什么启发？', value: question, onChange: setQuestion })}
      {error && <div role="alert" className="workspace-ui-form-error">{error}</div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="md" onClick={() => void runQuery()} disabled={loading}>
          <Search className="size-4" />{loading ? '查询中…' : '查询经文'}
        </Button>
        <PageSchoolSettingsButton method="zhouyi" />
        {promptText && <CopyButton variant="secondary" size="md" text={promptText} label="复制提示词" copiedLabel="已复制" />}
        {lookup && promptText && onOpenInResult && <Button variant="secondary" size="md" onClick={() => onOpenInResult(lookup.payload, lookup.response)}>
          <Sparkles className="size-4" /><span>深度解读</span>
        </Button>}
      </div>
    </Card>
    {(offset > 0 || next !== undefined) && <div className="flex flex-wrap gap-2">
      {offset > 0 && <Button variant="secondary" size="md" onClick={() => void runQuery(Math.max(0, offset - 20))}>上一页</Button>}
      {next !== undefined && <Button variant="secondary" size="md" onClick={() => void runQuery(next)}>下一页</Button>}
    </div>}
    <LookupResults result={page}
      showPalace={rules.prompt.schoolSelections?.zhouyi?.schools?.includes('jingfang')} onSelect={(id) => {
      loadSelected.current = true;
      setMode('hexagram');
      setHexQuery(String(id));
      setLineNum('');
      setMovingLines([]);
    }} />
  </div>;
}

const lineOptions = [
  { value: '', label: '查看全卦六爻' },
  { value: 'change', label: '按动爻取辞（朱熹变占）' },
  ...['初', '二', '三', '四', '五', '上'].map((name, index) => ({
    value: String(index + 1), label: `${name}爻（第 ${index + 1} 爻）`,
  })),
];
const fieldClass = 'grid gap-1.5 text-xs font-bold text-foreground';
const resultTile = 'rounded-xl border border-border bg-muted px-3 py-2.5 text-sm';
type FieldProps = { label: string; value: string; onChange: (value: string) => void };

function renderTextField({ label, value, onChange, placeholder }: FieldProps & { placeholder: string }) {
  return <label className={fieldClass}>{label}
    <Input value={value} placeholder={placeholder} onChange={(event) => onChange(event.target.value)} />
  </label>;
}

function renderChoiceField({ label, value, onChange, options }: FieldProps & { options: readonly { value: string; label: string }[] }) {
  return <label className={fieldClass}>{label}
    <Select value={value} onChange={(event) => onChange(event.target.value)}>
      {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </Select>
  </label>;
}

function LookupResults({ result, onSelect, showPalace }: { result?: Record<string, unknown>; onSelect: (id: number) => void; showPalace?: boolean }) {
  if (result?.kind === 'hexagram' && result.hexagram) {
    const hex = result.hexagram as Omit<Hexagram, 'sourceRevision'>;
    const palace = showPalace && result.eightPalace as ReturnType<typeof zhouyiEightPalace> | undefined;
    const summary = [['卦辞', hex.guaCi], ['彖辞', hex.tuanCi], ['大象', hex.daXiang], ...(hex.wenYan ? [['文言', hex.wenYan]] : [])];
    return <Card className="grid gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <h3 className="m-0 flex items-center gap-2 text-base font-bold text-foreground">
          <BookOpen className="size-4 text-primary" />
          <span>{`第 ${String(hex.id)} 卦 · ${String(hex.name)}（上${String(hex.upper)}下${String(hex.lower)}）`}</span>
        </h3>
        <span className="text-xs text-muted-foreground">{String(hex.palace)}</span>
      </div>
      {result.change ? <p className={resultTile}>{describeChange(result.change as ZhouyiChange)}</p> : null}
      {palace && <p className={resultTile}>京氏八宫 · {palace.palace.name}宫属{palace.palace.wuxing} · {palace.palaceStage}
        （世在{palace.shiYing.shi}爻、应在{palace.shiYing.ying}爻）。本卦纳甲按宫五行定六亲。</p>}
      {summary.map(([label, value], index) => <p key={index} className={index === 0 ? 'text-sm leading-relaxed text-foreground' : 'text-sm leading-relaxed text-content-secondary'}>
        <strong>{String(label)}：</strong>{String(value ?? '')}
      </p>)}
      {Array.isArray(hex.yaos) && <div className="grid gap-2 pt-1">
        {hex.yaos.map((line) => <div key={line.position} className={resultTile}>
          <div className="font-semibold text-foreground">{zhouyiLineName(hex, line.position)}（{line.positionName}）：{line.yaoCi}</div>
          {palace && palace.lines.filter(row => row.position === line.position).map(row =>
            <div key={row.position} className="text-xs">{row.stem}{row.dizhi}{row.wuxing} · {row.liuqin}</div>)}
          <div className="mt-0.5 text-xs text-muted-foreground">小象：{line.xiaoXiang}</div>
        </div>)}
      </div>}
    </Card>;
  }
  if (!Array.isArray(result?.items)) return null;
  const count = String(result.total ?? result.items.length);
  if (result.kind === 'search') {
    const items = result.items as Array<{ id: number; name: string; matches: Array<{ field: string; excerpt: string }> }>;
    return <Card className="grid gap-2.5 p-4 sm:p-5">
      <h3 className="text-sm font-bold text-foreground">检索结果（共 {count} 卦命中）</h3>
      {!items.length && <p className="text-sm text-muted-foreground">未找到包含该关键词的经文。</p>}
      {items.map((item) => <div key={item.id} className={resultTile}>
        <div className="flex items-center justify-between gap-2">
          <strong className="text-foreground">第 {item.id} 卦 · {item.name}</strong>
          <button type="button" className="cursor-pointer text-xs font-semibold text-primary hover:underline"
            onClick={() => onSelect(item.id)}>查看全卦 →</button>
        </div>
        <div className="mt-1 grid gap-1 text-xs text-content-secondary">
          {item.matches.map(({ field, excerpt }, index) => <div key={index}><span className="font-medium text-foreground">{field}：</span>{excerpt}</div>)}
        </div>
      </div>)}
    </Card>;
  }
  if (result.kind !== 'wings') return null;
  const items = result.items as Array<{ wing: string; chapter: string; title: string; text: string }>;
  return <Card className="grid gap-2.5 p-4 sm:p-5">
    <h3 className="text-sm font-bold text-foreground">十翼原文（共 {count} 节）</h3>
    {items.map((item, index) => <div key={index} className={resultTile}>
      <div className="text-xs font-bold text-primary-strong">{item.wing} · {item.chapter} · {item.title}</div>
      <p className="mt-1 leading-relaxed text-foreground">{item.text}</p>
    </div>)}
  </Card>;
}
