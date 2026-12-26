import * as React from 'react';
import { Button } from '../../../components/ui/button';
import { Select } from '../../../components/ui/select';
import { hasExactBirthTime, resolveSyncYearsRange, type SyncYearsPreset } from '../../../web/workspace/chart-payloads';
import { HECAN_SYSTEMS } from '../../../web/workspace/multi-hecan-meta';
import { ResultAdvancedControls } from './ResultAdvancedControlsGate';
import type { ResultSession } from './useResultCalculation';

const DateField = React.lazy(() =>
  import('../../../components/ui/date-field').then((m) => ({ default: m.DateField })),
);

function getControls(session: ResultSession) {
  const { currentCtx, activeMethod: method, selectedCompatSystems, selectedHecanSystems } = session.state;
  const person = currentCtx?.person;
  const partner = currentCtx?.partner;
  if (!person) return null;
  const exact = hasExactBirthTime(person);
  const withoutClock = method === 'human-design' || method === 'maya' || method === 'suyao';

  if (currentCtx.mode === 'compatibility' && partner) {
    const bothExact = exact && hasExactBirthTime(partner);
    const baziReady = bothExact && Boolean(person.gender) && Boolean(partner.gender);
    if (session.state.compatViewMode === 'overview') {
      const sync = selectedCompatSystems.some((id) => id === 'bazi-synastry'
        ? baziReady : bothExact && (id === 'ziwei-synastry' || id === 'astrolabe-synastry'));
      const year = sync || selectedCompatSystems.some((id) =>
        id === 'maya' || id === 'suyao' || id === 'human-design' || (id === 'vedic' && bothExact));
      return year ? { sync } : null;
    }
    if (method === 'bazi-synastry') return baziReady ? { sync: true } : { hint: '需双方精确时辰与性别' };
    if (method === 'astrolabe-synastry') return bothExact ? { sync: true, slice: 'synastry' } : null;
    if (method === 'ziwei-synastry') return bothExact ? { sync: true } : null;
    return withoutClock || (method === 'vedic' && bothExact) ? { datePicker: true } : null;
  }

  if (currentCtx.mode !== 'personal') return null;
  if (method === 'bazi-ziwei') {
    return HECAN_SYSTEMS.some(({ id, supportsFlowYear }) =>
      supportsFlowYear && selectedHecanSystems.includes(id) && (id === 'suyao' || exact)) ? {} : null;
  }
  if (withoutClock || (exact && (method === 'bazi' || method === 'ziwei' || method === 'vedic' || method === 'minglu'))) return { datePicker: withoutClock || method === 'vedic' || method === 'minglu', exact };
  if (exact && (method === 'astrolabe' || method === 'qizheng')) return { slice: 'natal', datePicker: true, exact };
  if (method === 'qimen-lifetime') return { qimenLifetime: true, exact };
  return null;
}

const syncPresets: { value: SyncYearsPreset; label: string }[] = [
  { value: 'none', label: '不开启' }, { value: 'next3', label: '未来 3 年' },
  { value: 'next5', label: '未来 5 年' }, { value: 'around5', label: '前后 5 年' }, { value: 'next10', label: '未来 10 年' },
];

const controlBar = 'workspace-ui-inline-controls v2-chart-interactive-bar flex flex-wrap items-center gap-2 rounded-xl border border-border bg-popover px-3.5 py-2.5 max-[679px]:border-0 max-[679px]:bg-transparent max-[679px]:px-0 max-[679px]:py-0.5';
const fieldClass = 'workspace-ui-inline-field flex flex-wrap items-center gap-2 text-xs font-bold text-foreground';

export function ResultYearControls({ session }: { session: ResultSession }) {
  const controls = getControls(session);
  if (!controls) return null;
  if ('qimenLifetime' in controls && controls.qimenLifetime) {
    return (
      <div className={controlBar}>
        <ResultAdvancedControls session={session} method="qimen-lifetime" exact={Boolean(controls.exact)} />
      </div>
    );
  }
  const { selectedFlowYear, flowCurrentYear, selectedSyncYearsPreset, referenceTime } = session.state;
  const selectedDate = referenceTime && /^\d{4}-\d{2}-\d{2}/.test(referenceTime) ? referenceTime.slice(0, 10) : '';
  if (controls.hint) return <div className={controlBar}><span className="workspace-ui-inline-hint text-xs text-muted-foreground">{controls.hint}</span></div>;

  const baseYear = selectedFlowYear ?? flowCurrentYear;
  const min = Math.max(1900, Math.min(flowCurrentYear - 10, baseYear));
  const max = Math.min(2100, Math.max(flowCurrentYear + 15, baseYear));
  const defaultLabel = controls.slice ? '仅看本命' : `默认（${flowCurrentYear} 年）`;
  const yearOptions = [
    { value: '', label: defaultLabel },
    ...Array.from({ length: max - min + 1 }, (_, index) => ({ value: String(min + index), label: `${min + index} 年` })),
  ];
  const previous = baseYear - 1;
  const next = baseYear + 1;
  return (
    <div className={controlBar}>
      <div className={`${fieldClass} is-flow-year-field max-[679px]:grid max-[679px]:w-full max-[679px]:grid-cols-[auto_minmax(0,1fr)_auto]`}>
        <span className="max-[679px]:hidden">流年</span>
        <Button size="sm" className="v2-flow-step-btn" aria-label="上一年" disabled={previous < 1900} onClick={() => session.setFlowYear(previous)}>
          <span aria-hidden="true">‹</span>
        </Button>
        <Select aria-label="选择推运年份" size="sm" className="w-auto min-w-32 shrink-0 max-[679px]:w-full" value={selectedFlowYear ?? ''} options={yearOptions}
          onValueChange={value => session.setFlowYear(value ? Number(value) : null)} />
        <Button size="sm" className="v2-flow-step-btn" aria-label="下一年" disabled={next > 2100} onClick={() => session.setFlowYear(next)}>
          <span aria-hidden="true">›</span>
        </Button>
      </div>
      {controls.datePicker && <div className={fieldClass}>
        <span>目标日期</span>
        <React.Suspense fallback={<span className="inline-block h-8 min-w-36 rounded-lg border border-border bg-muted/40" />}>
          <DateField
            compact
            clearable
            showTodayAction
            title="选择目标日期"
            ariaLabel="选择目标日期"
            className="w-auto min-w-36"
            value={selectedDate}
            onChange={(next) => session.setFlowDate(next || null)}
          />
        </React.Suspense>
      </div>}
      {controls.sync && <div className={fieldClass}>
        <span>多年同步</span>
        <Select aria-label="选择多年流年同步范围" size="sm" className="w-auto min-w-36 shrink-0 max-[679px]:w-full" value={selectedSyncYearsPreset}
          options={syncPresets.map(({ value, label }) => {
            const range = resolveSyncYearsRange(value, baseYear);
            return { value, label: range ? `${label}（${range.startYear}–${range.endYear}）` : label };
          })}
          onValueChange={value => session.setSyncYears(value as SyncYearsPreset)} />
      </div>}
      <ResultAdvancedControls session={session} method={session.state.activeMethod} exact={Boolean('exact' in controls && controls.exact)} />
    </div>
  );
}
