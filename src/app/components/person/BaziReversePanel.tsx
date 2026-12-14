import { useGlobalRules } from '../shared/PageSchoolSettingsButton';
import * as React from 'react';
import { Button, Checkbox } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import { decodeBaziReverseSource } from '../../../web/workspace/case-codec';
import { applyGlobalRulesToPayload, loadGlobalRules } from '../../../web/web-settings';
import { runCalculateInBackground } from '../../../workers/calc-runner';
import {
  BRANCH_WUXING, EARTHLY_BRANCHES, HEAVENLY_STEMS, SIXTY_CYCLE, STEM_WUXING, getHourSixtyCycle,
  type EarthlyBranch, type HeavenlyStem,
} from '../../../systems/ganzhi-foundation';
import { type BaziReversePillars, type BaziReverseSource } from '../../../web/workspace/cases-store';
import { getBaziHourPillarOptions, getBaziMonthPillarOptions } from './person-form-helpers';
import { CandidateRow, type Candidate } from './BaziReverseCandidate';

type Pillar = keyof BaziReversePillars;
type Stems = Partial<Record<Pillar, HeavenlyStem>>;
type Step = 'stem' | 'branch';
type Search = { status: 'idle' | 'loading' } | { status: 'error'; message: string }
  | { status: 'done'; candidates: Candidate[]; count: number; pillars: BaziReversePillars };

const dynasties = [
  ['modern', '现代', 1912, 2099], ['qing', '清朝', 1644, 1911], ['ming', '明朝', 1368, 1643],
  ['yuan', '元朝', 1271, 1367], ['song-wudai', '宋朝~五代十国', 908, 1279], ['tang', '唐朝', 618, 907],
  ['jin-nanbei-sui', '晋~南北朝~隋朝', 265, 617], ['han-sanguo', '汉朝~三国', 1, 280],
] as const;
const dynastyOptions = dynasties.map(([id, label, startYear, endYear]) => ({ id, label, startYear, endYear }));

const elements: Record<string, string> = {
  木: 'var(--wuxing-mu)', 火: 'var(--wuxing-huo)', 土: 'var(--wuxing-tu)', 金: 'var(--wuxing-jin)', 水: 'var(--wuxing-shui)',
};
const fields = ['year', 'month', 'day', 'hour'] as const;
const labels = { year: '年柱', month: '月柱', day: '日柱', hour: '时柱' };
const prerequisites = {
  month: { pillar: 'year', stem: '年干', rule: '五虎遁' },
  hour: { pillar: 'day', stem: '日干', rule: '五鼠遁' },
} as const;
const emptyPillars: BaziReversePillars = { year: '', month: '', day: '', hour: '' };
const unstyledButton = { variant: null, size: null, type: 'button' } as const;
const pickerLink = 'bazi-reverse-picker-link cursor-pointer text-[11px] font-bold text-primary hover:underline';

function prerequisite(key: Pillar) {
  return key === 'month' || key === 'hour' ? prerequisites[key] : undefined;
}

function isLocked(key: Pillar, pillars: BaziReversePillars) {
  const required = prerequisite(key);
  return required !== undefined && pillars[required.pillar].length !== 2;
}

export interface BaziReversePanelProps {
  source?: BaziReverseSource | null;
  onSelect: (selection: {
    year: string; month: string; day: string; timeIndex: number;
    birthHour: string; birthMinute: string; birthSecond: string; source: BaziReverseSource;
  }) => void;
  onInvalidate?: () => void;
}

export function BaziReversePanel({ source: rawSource, onSelect, onInvalidate }: BaziReversePanelProps) {
  const [source] = React.useState(() => decodeBaziReverseSource(rawSource));
  const [pillars, setPillars] = React.useState(() => source?.pillars ?? emptyPillars);
  const [stems, setStems] = React.useState<Stems>(() => Object.fromEntries(
    fields.filter((key) => pillars[key].length === 2).map((key) => [key, pillars[key][0]]),
  ));
  const [dynasty, setDynasty] = React.useState(() => {
    const year = Number(/^(\d{1,4})-/.exec(source?.intervalStart.trim() ?? '')?.[1]);
    return dynastyOptions.find(({ startYear, endYear }) => year >= startYear && year <= endYear) ?? dynastyOptions[0];
  });
  const [applyChinaDst, setApplyChinaDst] = React.useState(false);
  const [active, setActive] = React.useState<Pillar>(() => fields.find((key) => pillars[key].length !== 2) ?? 'year');
  const [step, setStep] = React.useState<Step>('stem');
  const [search, setSearch] = React.useState<Search>({ status: 'idle' });
  const generation = React.useRef(0);
  const rules = useGlobalRules().bazi;
  React.useEffect(() => {
    generation.current++;
    setSearch({ status: 'idle' });
  }, [rules.yearBoundary, rules.solarTermMode, rules.ziHourMode, rules.nightZiStemMode]);
  const loading = search.status === 'loading';
  const locked = isLocked(active, pillars);
  const stem = stems[active];
  const choosingBranch = step === 'branch' && stem !== undefined;
  const ready = fields.every((key) => pillars[key].length === 2);
  const dynastyYears = `${dynasty.startYear}~${dynasty.endYear}`;

  function cycles(key: Pillar, values = pillars): readonly string[] {
    if (key === 'month') {
      const normal = getBaziMonthPillarOptions(values.year);
      if (!normal.length || rules.yearBoundary === 'lichun') return normal;
      const index = SIXTY_CYCLE.indexOf(values.year);
      const previous = getBaziMonthPillarOptions(SIXTY_CYCLE[(index + 59) % 60]!);
      if (rules.yearBoundary === 'dongzhi') return [...normal, ...previous.slice(-2)];
      const next = getBaziMonthPillarOptions(SIXTY_CYCLE[(index + 1) % 60]!);
      return [...normal, previous[11]!, next[0]!];
    }
    if (key !== 'hour') return SIXTY_CYCLE;
    const hours = getBaziHourPillarOptions(values.day);
    if (!hours.length || rules.ziHourMode !== 'split-zi' || rules.nightZiStemMode !== 'next-day') return hours;
    const followingDay = SIXTY_CYCLE[(SIXTY_CYCLE.indexOf(values.day) + 1) % SIXTY_CYCLE.length];
    return [...hours, getHourSixtyCycle(followingDay, 23)];
  }

  function invalidate() {
    generation.current++;
    setSearch({ status: 'idle' });
    onInvalidate?.();
  }

  async function runSearch() {
    const token = ++generation.current;
    const submitted = { ...pillars };
    onInvalidate?.();
    if (!ready) {
      setSearch({ status: 'error', message: '请先选齐完整四柱。' });
      return;
    }
    setSearch({ status: 'loading' });
    try {
      const settings = loadGlobalRules();
      const { startYear, endYear } = dynasty;
      const useChinaDst = applyChinaDst && startYear <= 1991 && endYear >= 1986;
      const payload = applyGlobalRulesToPayload(
        'bazi-reverse',
        { pillars: submitted, startYear, endYear, ...(useChinaDst ? { applyChinaDst: true } : {}) },
        false,
        settings,
      );
      const { data } = await runCalculateInBackground<{ data?: { candidates?: Candidate[]; candidateCount?: number } }>(
        'bazi-reverse', payload, { promptGuidance: settings.prompt },
      );
      const candidates = data?.candidates ?? [];
      if (token === generation.current) setSearch({ status: 'done', candidates, count: data?.candidateCount ?? candidates.length, pillars: submitted });
    } catch (error) {
      if (token === generation.current) setSearch({
        status: 'error', message: error instanceof Error ? error.message : '暂时无法完成四柱反推，请检查四柱选择。',
      });
    }
  }

  function choose(value: string) {
    const next = { ...pillars };
    const pending = { ...stems };
    if (choosingBranch) next[active] = stem + value;
    else {
      pending[active] = value as HeavenlyStem;
      if (next[active] && next[active][0] !== value) next[active] = '';
    }
    for (const dependent of ['month', 'hour'] as const) {
      if (prerequisites[dependent].pillar === active && next[active] !== pillars[active]
          && next[dependent] && !cycles(dependent, next).includes(next[dependent])) {
        next[dependent] = '';
        delete pending[dependent];
      }
    }
    setPillars(next);
    setStems(pending);
    invalidate();
    if (!choosingBranch) {
      setStep('branch');
      return;
    }
    const index = fields.indexOf(active);
    const following = [...fields.slice(index + 1), ...fields.slice(0, index + 1)];
    const incomplete = following.find((key) => next[key].length !== 2 && !isLocked(key, next));
    if (incomplete) {
      setActive(incomplete);
      setStep(pending[incomplete] ? 'branch' : 'stem');
    }
  }

  function openCell(key: Pillar, nextStep: Step) {
    setActive(key);
    if (nextStep === 'stem' || isLocked(key, pillars) || (!stems[key] && pillars[key].length !== 2)) {
      setStep('stem');
      return;
    }
    if (!stems[key]) setStems((previous) => ({ ...previous, [key]: pillars[key][0] as HeavenlyStem }));
    setStep('branch');
  }

  function clear() {
    setPillars(emptyPillars);
    setStems({});
    setActive('year');
    setStep('stem');
    invalidate();
  }

  const required = prerequisite(active);
  const requiredLabel = required ? labels[required.pillar] : '';
  const valid = cycles(active);
  const options = choosingBranch
    ? EARTHLY_BRANCHES.filter((branch) => valid.includes(stem + branch))
    : HEAVENLY_STEMS.filter((option) => valid.some((cycle) => cycle[0] === option));

  return <div className="bazi-reverse-input @container grid gap-2.5 rounded-[11px] border border-border bg-[var(--surface-elevated)] p-3" data-testid="bazi-reverse-input">
    <div className="bazi-reverse-board grid grid-cols-4 gap-1.5" data-testid="bazi-reverse-board">
      {fields.map((key) => <div key={key} className={cn('bazi-reverse-pillar grid gap-1 rounded-lg border border-border bg-card px-1.5 py-1.5 transition-colors',
        key === active && 'is-active-col border-border-contrast bg-[color-mix(in_srgb,var(--accent-soft)_55%,var(--surface-base))]', isLocked(key, pillars) && 'is-locked opacity-70')}>
        <span className="bazi-reverse-pillar-label text-center text-[10px] font-bold text-muted-foreground">{labels[key]}</span>
        {(['stem', 'branch'] as const).map((cell, index) => {
          const char = pillars[key][index] || (cell === 'stem' ? stems[key] : '');
          const selected = active === key && step === cell;
          const element = cell === 'stem' ? STEM_WUXING[char as HeavenlyStem] : BRANCH_WUXING[char as EarthlyBranch];
          return <Button key={cell} {...unstyledButton} data-testid={`bazi-reverse-${key}-${cell}`}
            aria-label={`${labels[key]}${cell === 'stem' ? '天干' : '地支'}${char ? `：${char}` : '（未选）'}`}
            className={cn('bazi-reverse-cell flex h-9 cursor-pointer items-center justify-center rounded-md border border-border transition hover:border-border-strong hover:bg-hover',
              cell === 'stem' ? 'is-stem' : 'is-branch', char ? 'is-filled bg-popover font-serif font-bold' : 'is-empty bg-muted text-xs font-semibold text-subtle-foreground',
              selected && 'is-active border-primary bg-accent ring-2 ring-ring-soft')}
            style={char ? { color: elements[element] } : undefined} onClick={() => openCell(key, cell)}>
            {char || (cell === 'stem' ? '干' : '支')}
          </Button>;
        })}
      </div>)}
    </div>

    <div className="bazi-reverse-picker grid gap-2 rounded-lg border border-border bg-card px-2.5 py-2">
      <div className="bazi-reverse-picker-head flex min-h-5 items-center justify-between gap-2 text-[11px]">
        <span className="bazi-reverse-picker-title font-bold text-content-secondary">
          {locked ? `${labels[active]} · 请先选定${requiredLabel}`
            : choosingBranch ? `${labels[active]} · 已选天干「${stem}」，请选择地支`
              : `${labels[active]}${required ? `（${required.rule}）` : ''} · 请选择天干`}
        </span>
        <div className="bazi-reverse-picker-actions inline-flex shrink-0 gap-2.5">
          {!locked && step === 'branch' && <Button {...unstyledButton} className={pickerLink} onClick={() => setStep('stem')}>← 重选天干</Button>}
          {fields.some((key) => pillars[key] || stems[key]) && <Button {...unstyledButton} className={pickerLink} onClick={clear}>清空</Button>}
        </div>
      </div>
      {locked && required ? <div className="bazi-reverse-picker-locked flex items-center justify-between gap-2 rounded-md bg-muted px-2 py-1.5 text-[11px] text-muted-foreground @max-[360px]:flex-col @max-[360px]:items-start">
        <span>{labels[active]}需根据{required.stem}{required.rule}确定，请先选定{requiredLabel}。</span>
        <Button {...unstyledButton} className="workspace-ui-button is-secondary is-small" onClick={() => {
          setActive(required.pillar);
          setStep(stems[required.pillar] && pillars[required.pillar].length !== 2 ? 'branch' : 'stem');
        }}>去选{requiredLabel}</Button>
      </div> : <div className={cn('bazi-reverse-picker-grid grid gap-1', choosingBranch ? 'is-branch-grid grid-cols-3 @[360px]:grid-cols-6' : 'is-stem-grid grid-cols-5')}>
        {options.map((option) => {
          const element = choosingBranch ? BRANCH_WUXING[option as EarthlyBranch] : STEM_WUXING[option as HeavenlyStem];
          const selected = option === (choosingBranch ? pillars[active][1] : stem);
          return <Button key={option} {...unstyledButton} data-testid={`bazi-reverse-${choosingBranch ? 'branch' : 'stem'}-${option}`}
            className={cn('bazi-reverse-option-btn grid min-h-9 cursor-pointer place-content-center rounded-md border border-border bg-muted py-1 transition-colors hover:border-border-strong hover:bg-hover',
              selected && 'is-selected border-primary bg-accent')} onClick={() => choose(option)}>
            <strong className="font-serif text-sm leading-none" style={{ color: elements[element] }}>{option}</strong>
            {choosingBranch && <small className="text-[10px] text-muted-foreground">{stem}{option}</small>}
          </Button>;
        })}
      </div>}
    </div>

    <div className="bazi-reverse-dynasty-section grid gap-1.5">
      <div className="bazi-reverse-dynasty-head flex items-baseline justify-between gap-2">
        <span className="text-[11px] font-bold text-content-secondary">查找朝代</span>
        <small className="text-[10px] text-muted-foreground tabular-nums">{dynasty.label} {dynastyYears}</small>
      </div>
      <div className="bazi-reverse-dynasties flex flex-wrap gap-1.5" role="radiogroup" aria-label="查找朝代时间范围">
        {dynastyOptions.map((item) => <Button key={item.id} {...unstyledButton} role="radio"
          data-testid={`bazi-reverse-dynasty-${item.id}`} aria-checked={item === dynasty}
          className={cn('bazi-reverse-dynasty-chip inline-flex cursor-pointer items-baseline gap-1 rounded-md border border-border bg-card px-2 py-1 text-[11px] text-content-secondary hover:bg-hover',
            item === dynasty && 'is-active border-border-contrast bg-accent text-accent-foreground')}
          onClick={() => { if (item !== dynasty) { setDynasty(item); invalidate(); } }}>
          <span className="bazi-reverse-dynasty-name font-bold">{item.label}</span>
          <span className={cn('bazi-reverse-dynasty-years text-[10px] tabular-nums', item === dynasty ? 'opacity-85' : 'text-muted-foreground')}>{item.startYear}~{item.endYear}</span>
        </Button>)}
      </div>
    </div>
    {dynasty.startYear <= 1991 && dynasty.endYear >= 1986 ? (
      <div className="flex items-center">
        <Checkbox id="bazi-reverse-china-dst" checked={applyChinaDst} label="标注 1986–1991 中国历史夏令时钟表范围"
          onChange={(event) => { setApplyChinaDst(event.target.checked); invalidate(); }} />
      </div>
    ) : null}
    <Button {...unstyledButton} className="workspace-ui-button is-secondary is-medium" disabled={!ready || loading} onClick={() => void runSearch()}>
      {loading ? '查找中…' : '查找时段'}
    </Button>
    {search.status === 'error' && <div className="workspace-ui-form-error" role="alert">{search.message}</div>}
    {search.status === 'done' && (search.count || search.candidates.length ? <div className="bazi-reverse-input-results grid gap-2 border-t border-border pt-2.5">
      <div className="bazi-reverse-input-result-summary grid gap-0.5">
        <strong className="text-sm text-foreground">在「{dynasty.label}」找到 {search.count} 个候选区间</strong>
        <span className="text-[11px] text-muted-foreground">北京时间 UTC+8 · {rules.yearBoundary === 'dongzhi' ? '冬至' : rules.yearBoundary === 'lunar-new-year' ? '正月初一' : '立春'}换年 · {rules.solarTermMode === 'civil-day' ? '交节日零时' : '节气交接'}切换月柱 · {rules.ziHourMode === 'split-zi' ? '零点换日' : '23:00 换日'}</span>
      </div>
      <div className="bazi-reverse-input-candidates grid max-h-90 gap-1.5 overflow-y-auto pr-0.5">
        {search.candidates.map((item, index) => <CandidateRow key={`${item.start}-${index}`} item={item} index={index} pillars={search.pillars} onSelect={onSelect} />)}
      </div>
    </div> : <p className="bazi-reverse-input-empty text-[11px] text-muted-foreground">「{dynasty.label}（{dynastyYears}）」内未找到符合四柱的时段，可切换其他朝代再查。</p>)}
  </div>;
}
