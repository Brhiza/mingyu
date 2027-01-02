import { Loader2, LocateFixed, MapPin, Search } from 'lucide-react';
import { formatUtcOffsetTag, UTC_OFFSET_OPTIONS } from '../../web/global-time';
import { Button, Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, Input, Select, } from '../../components/ui/index';
import { SegmentedControl } from '../../components/ui/segmented-control';
import { WheelColumnsView } from './shared/WheelColumnsView';
import type { useBirthPlaceController } from './birth-place-controller';
import type { PlaceTabMode } from './birth-place-resolve';

export function BirthPlaceView({ observer, controller }: {
  observer: boolean;
  controller: ReturnType<typeof useBirthPlaceController>;
}) {
  const {
    tab, switchTab, locating, summaryText, searchQuery, setSearchQuery,
    activeSearchList, alternateSearchCount, pickSearchResult, switchSearchRegion,
    wheelColumns, wheelValue, handleWheelChange,
    customOffset, changeCustomOffset, customName, setCustomName,
    customLongitude, setCustomLongitude, customLatitude, setCustomLatitude, customCoordError,
    canConfirm, close, handleConfirm, handleLocate,
  } = controller;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        layer="nested"
        className="birth-place-modal-card w-[min(860px,_100%)] flex flex-col overflow-hidden max-w-[780px]"
        aria-labelledby="birth-place-modal-title"
      >
        <DialogHeader>
          <DialogTitle id="birth-place-modal-title" className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[var(--accent-strong)]" />
            <span>{observer ? '选择地区与时区' : '选择出生地与时区'}</span>
          </DialogTitle>
          <DialogDescription>当前暂选：{summaryText}</DialogDescription>
        </DialogHeader>

        <DialogBody className="grid gap-3 overflow-hidden [mask-image:none]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl<PlaceTabMode>
              size="sm"
              ariaLabel="地区选择方式"
              value={tab}
              options={[
                { value: 'domestic', label: '国内地区' },
                { value: 'overseas', label: '国外城市' },
                { value: 'timezone', label: '自选时区' },
              ]}
              onChange={switchTab}
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={locating}
              className="shrink-0"
              onClick={() => void handleLocate()}
            >
              {locating
                ? <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--accent-strong)]" aria-hidden="true" />
                : <LocateFixed className="h-3.5 w-3.5 text-[var(--accent-strong)]" aria-hidden="true" />}
              <span>{locating ? '定位中...' : '自动定位'}</span>
            </Button>
          </div>

          {tab === 'timezone' ? (
            <div className="grid gap-3 rounded-xl border border-border bg-muted p-3.5 text-xs">
              <label className="grid gap-1.5 font-semibold text-foreground">
                <span>选择全球标准时区（UTC 偏移）</span>
                <Select
                  aria-label="选择全球标准时区"
                  value={String(customOffset)}
                  options={UTC_OFFSET_OPTIONS.map((item) => ({ value: String(item.value), label: item.label }))}
                  onValueChange={changeCustomOffset}
                />
              </label>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <label className="grid gap-1 font-semibold text-content-secondary">
                  <span>地区备注名（选填）</span>
                  <Input
                    type="text"
                    value={customName}
                    placeholder={`${formatUtcOffsetTag(customOffset)} 地方时`}
                    onChange={(e) => setCustomName(e.target.value)}
                  />
                </label>
                <label className="grid gap-1 font-semibold text-content-secondary">
                  <span>参考经度（东正西负）</span>
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={customLongitude}
                    onChange={(e) => setCustomLongitude(e.target.value.replace(/[^\d.-]/g, '').slice(0, 8))}
                  />
                </label>
                <label className="grid gap-1 font-semibold text-content-secondary">
                  <span>参考纬度（北正南负）</span>
                  <Input
                    type="text"
                    inputMode="decimal"
                    value={customLatitude}
                    onChange={(e) => setCustomLatitude(e.target.value.replace(/[^\d.-]/g, '').slice(0, 8))}
                  />
                </label>
              </div>
              {customCoordError ? (
                <p role="alert" className="m-0 text-[11px] font-medium text-destructive">{customCoordError}</p>
              ) : null}
              <p className="m-0 text-[11px] leading-relaxed text-muted-foreground">
                适用于偏远地区或未收录城市；默认按时区中央经线估算参考经度，需要真太阳时校正时可微调经度。
              </p>
            </div>
          ) : (
            <>
              <div className="relative flex items-center">
                <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-muted)]" aria-hidden="true" />
                <Input
                  type="search"
                  aria-label={tab === 'overseas' ? '搜索海外城市' : '搜索国内地区'}
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={tab === 'overseas' ? '搜索大洲、国家、海外城市或英文名（如 欧洲、Tokyo、纽约）...' : '搜索国内省、市、区县...'}
                  className="pl-9"
                  autoFocus
                />
              </div>

              {searchQuery.trim() ? (
                <div className="ws-scroll-fade-y ws-scroll-fade-sm max-h-[260px] overflow-y-auto rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-2">
                  {activeSearchList.length === 0 ? (
                    <div className="grid justify-items-center gap-2 py-8 text-center text-xs text-[var(--text-muted)]">
                      <span>在当前「{tab === 'overseas' ? '国外城市' : '国内地区'}」中未找到匹配地区</span>
                      {alternateSearchCount > 0 ? (
                        <Button
                          type="button"
                          variant="secondary"
                          size="xs"
                          onClick={switchSearchRegion}
                        >
                          {`在「${tab === 'overseas' ? '国内地区' : '国外城市'}」中找到 ${alternateSearchCount} 项，点击切换`}
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    <div className="grid gap-1">
                      {activeSearchList.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => pickSearchResult(item)}
                          className="flex items-center justify-between rounded-lg border-0 bg-transparent px-3 py-2 text-left text-xs hover:bg-[var(--surface-base)] cursor-pointer"
                        >
                          <strong className="font-bold text-[var(--text-strong)]">{item.label}</strong>
                          <span className="text-[var(--text-muted)]">
                            {item.isOverseas ? `${item.continentLabel} / ${item.cityLabel}` : `${item.provinceLabel} / ${item.cityLabel}`}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              ) : (
                <WheelColumnsView
                  active
                  showColumnHeaders
                  align="start"
                  className="overflow-hidden rounded-xl border border-border bg-muted"
                  columns={wheelColumns}
                  value={wheelValue}
                  onChange={handleWheelChange}
                />
              )}
            </>
          )}
        </DialogBody>

        <DialogFooter className="birth-place-modal-actions shrink-0">
          <Button
            variant="secondary"
            size="md"
            onClick={() => close()}
          >
            取消
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={!canConfirm}
            onClick={handleConfirm}
          >
            确定
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
