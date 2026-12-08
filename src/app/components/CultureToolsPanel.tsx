import type { ReactNode } from 'react';
import type { Method } from '../../core';
import { Select, Input, Button, Textarea } from '../../components/ui/index';
import { SegmentedControl } from '../../components/ui/segmented-control';
import { cn } from '../../lib/utils';
import type { CultureToolTabId } from './culture/culture-types';
import { useCultureTool } from '../views/useCultureTool';
import { CultureToolResult } from '../views/CultureToolResult';

const tabs = {
  'character-query': { label: '汉字字典', title: '查字与选字', action: '解析汉字' },
  'chinese-name': { label: '姓名五格', title: '姓名资料', action: '解析姓名' },
  'chinese-naming': { label: '起名方案', title: '基础偏好', action: '生成候选名' },
  'number-energy': { label: '数字能量', title: '输入内容', action: '解析数字' },
};
const fieldGrid = 'culture-tools-fields grid grid-cols-2 gap-3 max-[700px]:grid-cols-1';
const wuxing = ['金', '木', '水', '火', '土'] as const;

export interface CultureToolsPanelProps {
  initialMethod?: CultureToolTabId;
  hideHeader?: boolean;
  onChange?: (method: Method, payload: Record<string, unknown>) => void;
  onResult?: (method: Method, payload: Record<string, unknown>, result: unknown) => void;
}

function Field({ label, wide, children }: { label: string; wide?: boolean; children: ReactNode }) {
  return <label className={cn('culture-tools-field grid min-w-0 gap-1.5 text-xs font-semibold text-content-secondary', wide && 'col-span-full')}>
    <span>{label}</span>{children}
  </label>;
}

function TextField({ label, value, onChange, placeholder, wide, multiline }: {
  label: string; value: string; onChange: (value: string) => void; placeholder: string; wide?: boolean; multiline?: boolean;
}) {
  const input = { className: 'workspace-ui-control', value, placeholder };
  return <Field label={label} wide={wide}>{multiline
    ? <Textarea {...input} rows={3} onChange={(event) => onChange(event.target.value)} />
    : <Input {...input} type="text" onChange={(event) => onChange(event.target.value)} />}
  </Field>;
}

function ChoiceField<T extends string>({ label, value, onChange, options }: {
  label: string; value: T; onChange: (value: T) => void; options: ReadonlyArray<readonly [T, string]>;
}) {
  return <Field label={label}><Select value={value} onValueChange={(next) => onChange(next as T)}>
    {options.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
  </Select></Field>;
}

export default function CultureToolsPanel({
  initialMethod: activeTab = 'character-query', hideHeader = false, onChange, onResult,
}: CultureToolsPanelProps) {
  const { draft, change, report, executeAndRenderCard, selectedCandidateIdx, setSelectedCandidateIdx } = useCultureTool(activeTab, { onChange, onResult });
  const { hanziMode, numberPurpose } = draft;
  const setField = <K extends keyof typeof draft,>(field: K) => (value: (typeof draft)[K]) => change(field, value);
  const setHanziMode = setField('hanziMode');
  const setHanziText = setField('hanziText');
  const tab = tabs[activeTab];

  const fields = {
    'character-query': <>
      <SegmentedControl value={hanziMode} onChange={setHanziMode}
        options={[{ value: 'text', label: '按汉字查笔画/五行' }, { value: 'search', label: '按条件筛选字库' }]} />
      {hanziMode === 'text'
        ? <TextField label="汉字（1–20字）" placeholder="输入待查询的汉字" value={draft.hanziText} onChange={setHanziText} />
        : <div className={cn(fieldGrid, 'is-three')}>
          <TextField wide label="康熙笔画" placeholder="输入笔画数（不限留空）" value={draft.hanziSearchStrokes}
            onChange={(next) => setField('hanziSearchStrokes')(next.replace(/[^\d]/g, ''))} />
          <ChoiceField label="五行" value={draft.hanziSearchWuxing} onChange={setField('hanziSearchWuxing')}
            options={([['', '不限'], ...wuxing.map((element) => [element, element] as const)] as const)} />
          <TextField label="拼音" placeholder="输入拼音（不限留空）" value={draft.hanziSearchPinyin} onChange={setField('hanziSearchPinyin')} />
        </div>}
    </>,
    'chinese-name': <>
      <div className={cn(fieldGrid, 'is-two')}>
        <TextField label="完整姓名" placeholder="输入完整姓名" value={draft.fullName} onChange={setField('fullName')} />
        <ChoiceField label="姓氏长度" value={String(draft.surnameLength)} options={[[ '1', '单姓'], ['2', '复姓']]}
          onChange={(next) => setField('surnameLength')(next === '1' ? 1 : 2)} />
      </div>
      <TextField multiline label="想重点了解什么" placeholder="输入你想重点分析的使用场景或关注方向（可选）"
        value={draft.nameQuestion} onChange={setField('nameQuestion')} />
    </>,
    'chinese-naming': <>
      <div className={cn(fieldGrid, 'is-three')}>
        <TextField wide label="姓氏" placeholder="输入姓氏" value={draft.namingSurname} onChange={setField('namingSurname')} />
        <ChoiceField label="名字气质" value={draft.namingGender} onChange={setField('namingGender')}
          options={[[ 'general', '自然通用'], ['male', '偏阳刚'], ['female', '偏柔和']]} />
        <ChoiceField label="名字字数" value={String(draft.namingLength)} options={[[ '2', '双字名'], ['1', '单字名']]}
          onChange={(next) => setField('namingLength')(next === '2' ? 2 : 1)} />
      </div>
      <div className={cn(fieldGrid, 'is-two')}>
        {[
          { label: '偏好字', placeholder: '如：明 朗（可选）', value: draft.namingPreferredChars, onChange: setField('namingPreferredChars') },
          { label: '忌用字', placeholder: '如：尘 寒（可选）', value: draft.namingForbiddenChars, onChange: setField('namingForbiddenChars') },
          { label: '辈分字', placeholder: '单个汉字（可选）', value: draft.namingGenerationChar, onChange: setField('namingGenerationChar') },
        ].map((field) => <TextField key={field.label} {...field} />)}
        <ChoiceField label="辈分字位置" value={draft.namingGenerationPos} onChange={setField('namingGenerationPos')}
          options={[[ 'first', '名字首字'], ['second', '名字末字']]} />
      </div>
    </>,
    'number-energy': <>
      <SegmentedControl value={numberPurpose} onChange={setField('numberPurpose')}
        options={[{ value: 'phone', label: '手机号' }, { value: 'plate', label: '车牌号' }, { value: 'general', label: '其他编号' }]} />
      <TextField label="数字或字母" value={draft.numberValue} onChange={setField('numberValue')}
        placeholder={{ plate: '输入车牌号码', phone: '输入手机号码', general: '输入数字或编号序列' }[numberPurpose]} />
      <TextField multiline label="想重点了解什么" placeholder="输入你想重点关注的使用场景或方面（可选）"
        value={draft.numberQuestion} onChange={setField('numberQuestion')} />
    </>,
  };

  return <div className="workspace-culture-page w-full min-w-0">
    <div className="workspace-focused-page workspace-culture-page">
      <div className="workspace-ui-page workspace-ui-screen culture-tools-page grid w-full min-w-0 gap-3">
        {!hideHeader && <header className="workspace-ui-page-header"><div><h1>择吉字理 · {tab.label}</h1></div></header>}
        <div className="culture-tools-workspace grid items-start gap-4 min-[680px]:grid-cols-[minmax(236px,1fr)_2fr] lg:grid-cols-[minmax(270px,340px)_1fr]">
          <section className="workspace-ui-form-surface culture-tools-input-panel grid min-w-0 gap-4 max-[679px]:border-0 max-[679px]:bg-transparent max-[679px]:px-0">
            <header className="culture-tools-section-heading mb-1 text-[15px] font-bold text-foreground"><h2 className="m-0 text-[15px] font-bold">{tab.title}</h2></header>
            {fields[activeTab]}
            <Button variant="primary" size="md" type="button" onClick={() => void executeAndRenderCard()}>
              {activeTab === 'character-query' && hanziMode === 'search' ? '筛选汉字' : tab.action}
            </Button>
          </section>
          <section className="workspace-ui-form-surface culture-tools-result-panel min-h-130 min-w-0 rounded-xl border border-border bg-card p-4.5 shadow-none max-[700px]:p-4 max-[679px]:min-h-auto max-[679px]:rounded-none max-[679px]:border-0 max-[679px]:bg-transparent max-[679px]:px-0 max-[679px]:py-2">
            <CultureToolResult {...report} {...{ activeTab, setHanziMode, setHanziText, executeAndRenderCard,
              selectedCandidateIdx, setSelectedCandidateIdx, numberValue: draft.numberValue }} />
          </section>
        </div>
      </div>
    </div>
  </div>;
}
