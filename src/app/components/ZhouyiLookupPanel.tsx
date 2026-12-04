import * as React from 'react';
import { BookOpen, Search, Sparkles } from 'lucide-react';
import { createAsyncGeneration } from '../../lib/async-generation';
import { runCalculateInBackground } from '../../workers/calc-runner';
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
  const [mode, setMode] = React.useState<ZhouyiMode>('hexagram');
  const [hexQuery, setHexQuery] = React.useState('乾');
  const [lineNum, setLineNum] = React.useState('');
  const [searchText, setSearchText] = React.useState('天行健');
  const [wingName, setWingName] = React.useState('');
  const [wingText, setWingText] = React.useState('');
  const [question, setQuestion] = React.useState('请结合这段《周易》经文解读其核心意涵与处事启发。');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [queryGeneration] = React.useState(createAsyncGeneration);
  const [lookup, setLookup] = React.useState<{
    payload: { question: string; query: Record<string, unknown> };
    response: ZhouyiLookupResponse;
  } | null>(null);

  const runQuery = React.useCallback(async () => {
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
        };
      } else if (mode === 'search') {
        if (!searchText.trim()) throw new Error('请输入要检索的经文关键词。');
        query = { kind: 'search', text: searchText.trim(), limit: 20 };
      } else {
        query = {
          kind: 'wings',
          ...(wingName ? { wing: wingName } : {}),
          ...(wingText.trim() ? { text: wingText.trim() } : {}),
          limit: 20,
        };
      }
      const payload = {
        question: question.trim() || '请解读这段《周易》原文。',
        query,
      };
      const response = (await runCalculateInBackground('zhouyi', payload)) as ZhouyiLookupResponse;
      if (queryGeneration.isCurrent(token)) setLookup({ payload, response });
    } catch (err) {
      if (queryGeneration.isCurrent(token)) {
        setError(err instanceof Error ? err.message : '检索失败，请检查输入内容。');
      }
    } finally {
      if (queryGeneration.isCurrent(token)) setLoading(false);
    }
  }, [mode, hexQuery, lineNum, searchText, wingName, wingText, question, queryGeneration]);

  React.useLayoutEffect(() => () => queryGeneration.invalidate(), [queryGeneration]);

  React.useEffect(() => {
    void runQuery();
    // 仅初次挂载自动查询第一卦作为示例
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const promptText = lookup?.response.prompt?.text ?? '';
  const fields = {
    hexagram: <>
      {renderTextField({ label: '卦名或卦序（1–64）', placeholder: '例如：乾、坤、既济，或数字 1–64', value: hexQuery, onChange: setHexQuery })}
      {renderChoiceField({ label: '指定爻位（可选 1–6）', value: lineNum, onChange: setLineNum, options: lineOptions })}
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
          options={[{ id: 'hexagram', label: '按卦名 / 卦序查全卦' }, { id: 'search', label: '经文关键词检索' }, { id: 'wings', label: '十翼传文浏览' }]} />
      </div>
      {mode === 'search' ? fields.search : <div className="grid gap-3 sm:grid-cols-2">{fields[mode]}</div>}
      {renderTextField({ label: '附带解读问题（可选）', placeholder: '例如：这句卦辞对当下做决定有什么启发？', value: question, onChange: setQuestion })}
      {error && <div className="workspace-ui-form-error">{error}</div>}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" size="md" onClick={() => void runQuery()} disabled={loading}>
          <Search className="size-4" />{loading ? '查询中…' : '查询经文'}
        </Button>
        {promptText && <CopyButton variant="secondary" size="md" text={promptText} label="复制提示词" copiedLabel="已复制" />}
        {lookup && onOpenInResult && <Button variant="secondary" size="md" onClick={() => onOpenInResult(lookup.payload, lookup.response)}>
          <Sparkles className="size-4" /><span>深度解读</span>
        </Button>}
      </div>
    </Card>
    <LookupResults result={lookup?.response.data?.result} onSelect={(id) => {
      setMode('hexagram');
      setHexQuery(String(id));
      setLineNum('');
    }} />
  </div>;
}

const lineOptions = [
  { value: '', label: '查看全卦六爻' },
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

function LookupResults({ result, onSelect }: { result?: Record<string, unknown>; onSelect: (id: number) => void }) {
  if (result?.kind === 'hexagram' && result.hexagram) {
    const hex = result.hexagram as Record<string, unknown>;
    const summary = [['卦辞', hex.guaCi], ['彖辞', hex.tuanCi], ['大象', hex.daXiang], ...(hex.wenYan ? [['文言', hex.wenYan]] : [])];
    return <Card className="grid gap-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2.5">
        <h3 className="m-0 flex items-center gap-2 text-base font-bold text-foreground">
          <BookOpen className="size-4 text-primary" />
          <span>{`第 ${String(hex.id)} 卦 · ${String(hex.name)}（上${String(hex.upper)}下${String(hex.lower)}）`}</span>
        </h3>
        <span className="text-xs text-muted-foreground">{String(hex.palace)}</span>
      </div>
      {summary.map(([label, value], index) => <p key={index} className={index === 0 ? 'text-sm leading-relaxed text-foreground' : 'text-sm leading-relaxed text-content-secondary'}>
        <strong>{String(label)}：</strong>{String(value ?? '')}
      </p>)}
      {Array.isArray(hex.yaos) && <div className="grid gap-2 pt-1">
        {(hex.yaos as Array<{ positionName: string; yaoCi: string; xiaoXiang: string }>).map((line) => <div key={line.positionName} className={resultTile}>
          <div className="font-semibold text-foreground">{line.positionName}：{line.yaoCi}</div>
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
