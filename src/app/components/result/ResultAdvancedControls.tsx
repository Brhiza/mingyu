import * as React from 'react';
import { Button } from '../../../components/ui/button';
import { Select } from '../../../components/ui/select';
import { DateField } from '../../../components/ui/date-field';
import type { QimenLifetimeTopicId, QimenStageAgeSystem, QimenStageAnchorRule, QimenStageModel } from '../../../web/workspace/case-payload-helpers';
import { openPlacePickerModal } from '../../contexts/WorkspaceModalContext';
import type { DailyRangeMode, ResultAdvancedOptions } from './result-advanced-options';
import type { ResultSession } from './useResultCalculation';

export { buildPersonalAdvancedPayloadOptions, createDefaultResultAdvancedOptions } from './result-advanced-options';

const QIMEN_TOPICS: ReadonlyArray<readonly [QimenLifetimeTopicId, string]> = [
  ['career', '事业'], ['wealth', '财运'], ['marriage', '婚姻'],
  ['health', '健康'], ['academic', '学业'], ['relocation', '迁移'],
  ['family', '家庭'], ['children', '子女'], ['partnership', '合伙'],
];

const QIMEN_STAGE_MODELS: Array<{ value: '' | QimenStageModel; label: string }> = [
  { value: '', label: '跟随全局设置' },
  { value: 'decadalGanzhi', label: '十年干支大运' },
  { value: 'pillarFourLimits', label: '四柱四限' },
  { value: 'palaceWalk', label: '九宫巡行' },
  { value: 'fushiAlternating', label: '符使交替' },
];

const QIMEN_ANCHORS: Array<{ value: '' | QimenStageAnchorRule; label: string }> = [
  { value: '', label: '默认起点' },
  { value: 'birthInstant', label: '出生瞬时起算' },
  { value: 'solarTermBoundary', label: '节气分界起算' },
  { value: 'lunarNewYear', label: '农历正朔起算' },
];

const QIMEN_AGE_SYSTEMS: Array<{ value: '' | QimenStageAgeSystem; label: string }> = [
  { value: '', label: '默认（周岁）' },
  { value: 'fullYears', label: '周岁口径' },
  { value: 'nominalAge', label: '虚岁口径' },
];

export function AdvancedFields({ session, hasBaziDaily, hasAstro, hasQizheng, hasQimenLifetime }: {
  session: ResultSession;
  hasBaziDaily: boolean;
  hasAstro: boolean;
  hasQizheng: boolean;
  hasQimenLifetime: boolean;
}) {
  const [draft, setDraft] = React.useState(session.state.advancedOptions);
  const pendingRef = React.useRef<Partial<ResultAdvancedOptions> | null>(null);
  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(() => {
    if (!pendingRef.current) setDraft(session.state.advancedOptions);
  }, [session.state.advancedOptions]);
  React.useEffect(() => () => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
  }, []);
  const opts = draft;
  const patch = (next: Partial<ResultAdvancedOptions>, debounce = false) => {
    setDraft((prev) => ({ ...prev, ...next }));
    if (!debounce) {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const merged = { ...pendingRef.current, ...next };
      pendingRef.current = null;
      session.setAdvancedOptions((prev) => ({ ...prev, ...merged }));
      return;
    }
    pendingRef.current = { ...pendingRef.current, ...next };
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const merged = pendingRef.current;
      pendingRef.current = null;
      if (merged) session.setAdvancedOptions((prev) => ({ ...prev, ...merged }));
    }, 260);
  };

  return (
    <div className="mt-2 grid gap-2 rounded-lg border border-border/70 bg-muted/40 p-2.5">
      {hasBaziDaily && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold text-foreground">手动流日区间</span>
          <Select
            size="sm"
            aria-label="选择手动流日区间"
            className="w-auto min-w-32"
            value={opts.dailyRangeMode}
            options={[
              { value: 'none', label: '不启用' },
              { value: 'week', label: '整周（7天）' },
              { value: 'month', label: '整月流日' },
              { value: 'custom', label: '自定义（≤31天）' },
            ]}
            onValueChange={(value) => patch({ dailyRangeMode: value as DailyRangeMode })}
          />
          {opts.dailyRangeMode !== 'none' && (
            <>
              <DateField
                compact
                showTodayAction
                title="流日起始日期"
                ariaLabel="流日起始日期"
                className="w-auto min-w-36"
                maxDate={opts.dailyRangeMode === 'custom' ? opts.dailyEndDate : undefined}
                value={opts.dailyStartDate}
                onChange={(next) => next && patch({ dailyStartDate: next })}
              />
              {opts.dailyRangeMode === 'custom' && (
                <>
                  <span>至</span>
                  <DateField
                    compact
                    showTodayAction
                    title="流日结束日期"
                    ariaLabel="流日结束日期"
                    className="w-auto min-w-36"
                    minDate={opts.dailyStartDate}
                    value={opts.dailyEndDate}
                    onChange={(next) => next && patch({ dailyEndDate: next })}
                  />
                </>
              )}
            </>
          )}
        </div>
      )}

      {hasAstro && (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
              <input type="checkbox" className="size-3.5 accent-[var(--accent)]" checked={opts.astroIncludeAcg}
                onChange={(e) => patch({ astroIncludeAcg: e.target.checked }, true)} />
              <span>星图地理线（ACG）</span>
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
              <input type="checkbox" className="size-3.5 accent-[var(--accent)]" checked={opts.astroUseSolarReturnLocation}
                onChange={(e) => patch({ astroUseSolarReturnLocation: e.target.checked }, true)} />
              <span>太阳返照重定地</span>
            </label>
            {opts.astroUseSolarReturnLocation && (
              <Button type="button" size="xs" variant="secondary" onClick={() => openPlacePickerModal({
                currentDisplayName: opts.astroSrPlaceName,
                onSelect: (entry) => patch({
                  astroSrPlaceName: entry.displayName,
                  astroSrLat: entry.latitude,
                  astroSrLon: entry.longitude,
                }),
              })}>
                {opts.astroSrPlaceName}（{opts.astroSrLon.toFixed(1)}°, {opts.astroSrLat.toFixed(1)}°）更换
              </Button>
            )}
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
              <input type="checkbox" className="size-3.5 accent-[var(--accent)]" checked={opts.astroUsePeriodScan}
                onChange={(e) => patch({ astroUsePeriodScan: e.target.checked }, true)} />
              <span>周期天象扫描（每页7日）</span>
            </label>
          </div>
          {opts.astroUsePeriodScan && (
            <div className="flex flex-wrap items-center gap-2">
              <span>扫描窗</span>
              <DateField
                compact
                title="周期扫描起始日"
                ariaLabel="周期扫描起始日"
                className="w-auto min-w-36"
                maxDate={opts.astroPeriodEndDate}
                value={opts.astroPeriodStartDate}
                onChange={(next) => next && patch({ astroPeriodStartDate: next })}
              />
              <span>至</span>
              <DateField
                compact
                title="周期扫描结束日"
                ariaLabel="周期扫描结束日"
                className="w-auto min-w-36"
                minDate={opts.astroPeriodStartDate}
                value={opts.astroPeriodEndDate}
                onChange={(next) => next && patch({ astroPeriodEndDate: next })}
              />
            </div>
          )}
        </div>
      )}

      {hasQizheng && (
        <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
          <input type="checkbox" className="size-3.5 accent-[var(--accent)]" checked={opts.qizhengPeriodEvents}
            onChange={(e) => patch({ qizhengPeriodEvents: e.target.checked })} />
          <span>启用周期事件扫描（停逆 / 换宫 / 精确吊照）</span>
        </label>
      )}

      {hasQimenLifetime && (
        <div className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">行限模型</span>
            <Select size="sm" aria-label="选择行限模型" className="w-auto min-w-32" value={opts.qimenStageModel}
              options={QIMEN_STAGE_MODELS}
              onValueChange={(v) => patch({ qimenStageModel: v as '' | QimenStageModel,
                ...(!v || v === 'decadalGanzhi' ? { qimenAnchorRule: '' as const } : {}) })} />
            <span className="font-semibold">起运口径</span>
            <Select size="sm" aria-label="选择起运年龄口径" className="w-auto min-w-28" value={opts.qimenAgeSystem}
              options={QIMEN_AGE_SYSTEMS}
              onValueChange={(v) => patch({ qimenAgeSystem: v as '' | QimenStageAgeSystem })} />
            {opts.qimenStageModel && opts.qimenStageModel !== 'decadalGanzhi' && (
              <>
                <span className="font-semibold">换限起点</span>
                <Select size="sm" aria-label="选择换限起点" className="w-auto min-w-28" value={opts.qimenAnchorRule}
                  options={QIMEN_ANCHORS}
                  onValueChange={(v) => patch({ qimenAnchorRule: v as '' | QimenStageAnchorRule })} />
              </>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold">重点事项</span>
            {QIMEN_TOPICS.map(([id, label]) => {
              const active = opts.qimenTopics.includes(id);
              return (
                <Button key={id} type="button" size="xs" variant={active ? 'pillActive' : 'pill'}
                  aria-pressed={active}
                  onClick={() => patch({
                    qimenTopics: active ? opts.qimenTopics.filter((x) => x !== id) : [...opts.qimenTopics, id],
                  }, true)}>
                  {label}
                </Button>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-medium text-foreground">
              <input type="checkbox" className="size-3.5 accent-[var(--accent)]" checked={opts.qimenUsePeriodRange}
                onChange={(e) => patch({ qimenUsePeriodRange: e.target.checked })} />
              <span>动态周期日期感应</span>
            </label>
            {opts.qimenUsePeriodRange && (
              <>
                <DateField
                  compact
                  title="终身局动态扫描起始日"
                  ariaLabel="终身局动态扫描起始日"
                  className="w-auto min-w-36"
                  maxDate={opts.qimenPeriodEndDate}
                  value={opts.qimenPeriodStartDate}
                  onChange={(next) => next && patch({ qimenPeriodStartDate: next })}
                />
                <span>至</span>
                <DateField
                  compact
                  title="终身局动态扫描结束日"
                  ariaLabel="终身局动态扫描结束日"
                  className="w-auto min-w-36"
                  minDate={opts.qimenPeriodStartDate}
                  value={opts.qimenPeriodEndDate}
                  onChange={(next) => next && patch({ qimenPeriodEndDate: next })}
                />
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
