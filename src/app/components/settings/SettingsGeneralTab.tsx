import * as React from 'react';
import { ThemeModePicker } from '../ThemeModePicker';
import { Select } from '../../../components/ui/index';
import { cn } from '../../../lib/utils';
import {
  getSkinLogoUrl,
  packageIdForSkinTheme,
  warmAssetPackageInBackground,
  type RemoteSkinDefinition,
} from '../../../web/remote-assets';
import {
  PERSONAL_CHART_TABS,
  type DivinationFormMethod,
} from '../../../web/workspace/chart-tabs';
import {
  CUSTOM_ORACLE_ID,
  DIVINATION_FLAT_ITEMS,
  isBaziColumnsMode,
  isShenshaLabelMode,
  isShenshaSortMode,
  isTenGodDisplayMode,
  isWuxingColorMode,
  WORKSPACE_THEME_DEFINITIONS,
  type DisplayThemePreference,
  type WorkspacePreferences,
} from '../../workspace-catalog';
import { readBoardDensity, subscribeBoardDensity, writeBoardDensity, type BoardDensity } from '../boards/shared/board-density';
import {
  BAZI_COLUMNS_OPTIONS,
  SHENSHA_LABEL_OPTIONS,
  SHENSHA_SORT_OPTIONS,
  TEN_GOD_DISPLAY_OPTIONS,
  WUXING_COLOR_OPTIONS,
} from '../boards/shared/shensha-sort';

const DIVINATION_CENTER_DEFAULT_CHOICES = DIVINATION_FLAT_ITEMS.filter(
  (o): o is { id: DivinationFormMethod; label: string } => o.id !== 'number-energy' && o.id !== CUSTOM_ORACLE_ID,
);

export interface SettingsGeneralTabProps {
  draft: WorkspacePreferences;
  setDraft: React.Dispatch<React.SetStateAction<WorkspacePreferences>>;
  colorScheme: DisplayThemePreference;
  onChangeScheme: (next: DisplayThemePreference) => void;
  remoteSkins: readonly RemoteSkinDefinition[];
}

type PaletteChoice = { id: string; label: string; swatches: readonly [string, string, string] };
const sectionClass = 'grid gap-3 rounded-xl border border-border bg-muted p-3.5';
const titleClass = 'm-0 text-[13px] font-extrabold text-foreground';

function ThemeSwatches({ colors }: { colors: PaletteChoice['swatches'] }) {
  const [primary, secondary, paper] = colors;
  return <span className="inline-flex h-7 items-center gap-1 rounded-full border border-black/10 px-2 py-1"
    style={{ backgroundColor: paper }} aria-hidden="true">
    <i className="block size-3 rounded-full" style={{ backgroundColor: primary }} />
    <i className="block size-2 rounded-full opacity-90" style={{ backgroundColor: secondary }} />
  </span>;
}

export function SettingsGeneralTab({ draft, setDraft, colorScheme, onChangeScheme, remoteSkins }: SettingsGeneralTabProps) {
  const [failedThemeLogos, setFailedThemeLogos] = React.useState<Record<string, boolean>>({});
  const radioOptionRefs = React.useRef<Record<string, Array<HTMLButtonElement | null>>>({});
  const groups = [
    { title: '主题颜色', options: WORKSPACE_THEME_DEFINITIONS, remote: false },
    { title: '主题皮肤', options: remoteSkins, remote: true },
  ] satisfies Array<{ title: string; options: readonly PaletteChoice[]; remote: boolean }>;
  const defaults = [
    { label: '常用排盘', key: 'defaultChartFeature', options: PERSONAL_CHART_TABS },
    { label: '常用起卦', key: 'defaultDivinationFeature', options: DIVINATION_CENTER_DEFAULT_CHOICES },
  ] as const;

  const [density, setDensityState] = React.useState<BoardDensity>(() => readBoardDensity());
  React.useEffect(() => subscribeBoardDensity(() => setDensityState(readBoardDensity())), []);
  const setDensity = (next: BoardDensity) => {
    writeBoardDensity(next);
    setDensityState(next);
  };
  const boardDisplayFields = [
    {
      key: 'shenshaSortMode',
      label: '神煞排列',
      options: SHENSHA_SORT_OPTIONS,
      guard: isShenshaSortMode,
    },
    {
      key: 'shenshaLabelMode',
      label: '神煞名称',
      options: SHENSHA_LABEL_OPTIONS,
      guard: isShenshaLabelMode,
    },
    {
      key: 'wuxingColorMode',
      label: '五行配色',
      options: WUXING_COLOR_OPTIONS,
      guard: isWuxingColorMode,
    },
    {
      key: 'tenGodDisplayMode',
      label: '十神写法',
      options: TEN_GOD_DISPLAY_OPTIONS,
      guard: isTenGodDisplayMode,
    },
    {
      key: 'baziDefaultColumns',
      label: '八字默认列',
      options: BAZI_COLUMNS_OPTIONS,
      guard: isBaziColumnsMode,
    },
  ] as const;

  function selectTheme(id: string, remote: boolean) {
    setDraft((previous) => ({ ...previous, theme: id }));
    if (remote) {
      const packageId = packageIdForSkinTheme(id);
      if (packageId) void warmAssetPackageInBackground(packageId);
    }
  }

  function renderThemeRadioGroup(title: string, options: readonly PaletteChoice[], remote: boolean) {
    const activeIdx = options.findIndex(({ id }) => draft.theme === id);
    const tabStopIdx = activeIdx >= 0 ? activeIdx : 0;
    const handleKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      if (options.length <= 1) return;
      let nextIndex = -1;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') nextIndex = (index + 1) % options.length;
      else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') nextIndex = (index - 1 + options.length) % options.length;
      else if (event.key === 'Home') nextIndex = 0;
      else if (event.key === 'End') nextIndex = options.length - 1;
      else return;
      event.preventDefault();
      const target = options[nextIndex];
      if (!target) return;
      selectTheme(target.id, remote);
      radioOptionRefs.current[title]?.[nextIndex]?.focus();
    };
    return (
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5" role="radiogroup" aria-label={title}>
        {options.map(({ id, label, swatches }, index) => {
          const active = draft.theme === id;
          const logo = remote && !failedThemeLogos[id] ? getSkinLogoUrl(id) : undefined;
          return (
            <button
              key={id}
              ref={(el) => {
                (radioOptionRefs.current[title] ??= [])[index] = el;
              }}
              type="button"
              role="radio"
              tabIndex={index === tabStopIdx ? 0 : -1}
              aria-checked={active}
              onClick={() => selectTheme(id, remote)}
              onKeyDown={(event) => handleKeyDown(event, index)}
              className={cn(
                'flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border px-2 py-2.5 text-xs transition-colors focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                active
                  ? 'border-primary-strong bg-accent font-bold text-accent-foreground shadow-xs'
                  : 'border-border bg-card text-content-secondary hover:border-border-strong',
              )}
            >
              {logo ? (
                <img
                  src={logo}
                  alt=""
                  loading="lazy"
                  className="size-10 rounded-xl border border-black/10 object-cover"
                  onError={() => setFailedThemeLogos((previous) => ({ ...previous, [id]: true }))}
                />
              ) : (
                <ThemeSwatches colors={swatches} />
              )}
              <span className={cn('text-[11.5px]', remote ? 'max-w-full truncate' : 'whitespace-nowrap')}>{label}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return <div className="grid gap-4">
    {groups.filter(({ options }) => options.length).map(({ title, options, remote }) => <section key={title} className={sectionClass}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className={titleClass}>{title}</h3>
        {!remote && <ThemeModePicker value={colorScheme} onChange={onChangeScheme} />}
      </div>
      {renderThemeRadioGroup(title, options, remote)}
    </section>)}
    <section className={sectionClass}>
      <h3 className={titleClass}>默认术数</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {defaults.map(({ label, key, options }) => <label key={key} className="grid gap-1 text-xs font-semibold text-content-secondary">
          <span>{label}</span>
          <Select value={draft[key]} onChange={(event) => {
            const chosen = options.find(({ id }) => id === event.target.value);
            if (chosen) setDraft((previous) => ({ ...previous, [key]: chosen.id }));
          }}>
            {options.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </Select>
        </label>)}
      </div>
    </section>
    <section className={sectionClass}>
      <h3 className={titleClass}>盘面显示</h3>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-xs font-semibold text-content-secondary">
          <span>排盘详略</span>
          <Select value={density} onChange={(event) => {
            const next = event.target.value;
            if (next === 'simple' || next === 'detailed') setDensity(next as BoardDensity);
          }}>
            <option value="simple">简排（默认）</option>
            <option value="detailed">详排</option>
          </Select>
        </label>
        {boardDisplayFields.map(({ key, label, options, guard }) => <label key={key} className="grid gap-1 text-xs font-semibold text-content-secondary">
          <span>{label}</span>
          <Select value={draft[key]} onChange={(event) => {
            const next = event.target.value;
            if (guard(next)) setDraft((previous) => ({ ...previous, [key]: next }));
          }}>
            {options.map(({ value, label: optionLabel }) => <option key={value} value={value}>{optionLabel}</option>)}
          </Select>
        </label>)}
      </div>
    </section>
  </div>;
}
