import * as React from 'react';
import { MapPin, Search } from 'lucide-react';
import {
  buildSelectionFromDistrict,
  findCascadeDistrictByPlace,
  getBirthPlaceCascadeIndex,
  type CascadeDistrictOption,
} from '../../v2-ui/birth-place-index';
import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
} from '../../components/ui';
import { cn } from '../../lib/utils';
import { closePlaceModalSession, type PlaceModalSession } from '../modal-bus';

export function BirthPlaceModal({ session }: { session: PlaceModalSession }) {
  const index = React.useMemo(() => getBirthPlaceCascadeIndex(), []);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [draftProvinceId, setDraftProvinceId] = React.useState('');
  const [draftCityId, setDraftCityId] = React.useState('');
  const [draftDistrictId, setDraftDistrictId] = React.useState('');

  const cascadeRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setSearchQuery('');
    const matched =
      findCascadeDistrictByPlace(session.options.initialDistrictId) ??
      findCascadeDistrictByPlace(session.options.initialPlace);
    if (matched) {
      setDraftProvinceId(matched.provinceId);
      setDraftCityId(matched.cityId);
      setDraftDistrictId(matched.id);
    } else {
      const firstProv = index.provinces[0];
      const firstCity = firstProv?.cities[0];
      const firstDist = firstCity?.districts[0];
      setDraftProvinceId(firstProv?.id ?? '');
      setDraftCityId(firstCity?.id ?? '');
      setDraftDistrictId(firstDist?.id ?? '');
    }
    const timer = window.setTimeout(() => {
      cascadeRef.current
        ?.querySelectorAll<HTMLElement>('[data-selected="true"]')
        .forEach((node) => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
    }, 30);
    return () => window.clearTimeout(timer);
  }, [session, index]);

  const activeProvince = React.useMemo(
    () => index.provinces.find((p) => p.id === draftProvinceId),
    [index, draftProvinceId],
  );
  const cityOptions = activeProvince?.cities ?? [];
  const activeCity = React.useMemo(
    () => cityOptions.find((c) => c.id === draftCityId),
    [cityOptions, draftCityId],
  );
  const districtOptions = activeCity?.districts ?? [];
  const activeDistrict = React.useMemo(
    () => districtOptions.find((d) => d.id === draftDistrictId),
    [districtOptions, draftDistrictId],
  );

  const filteredResults = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: CascadeDistrictOption[] = [];
    for (const item of index.allDistricts) {
      if (!item.searchTerms.includes(q)) continue;
      results.push(item);
      if (results.length >= 60) break;
    }
    return results;
  }, [index, searchQuery]);

  const summaryText = `${activeProvince?.label || '未选择省份'} / ${activeCity?.label || '未选择城市'} / ${activeDistrict?.label || '未选择区县'}`;

  const handleConfirm = () => {
    const matched = draftDistrictId ? index.districtById.get(draftDistrictId) : undefined;
    if (!matched) return;
    session.options.onConfirm?.(buildSelectionFromDistrict(matched));
    closePlaceModalSession(session.key);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) closePlaceModalSession(session.key);
      }}
    >
      <DialogContent
        layer="nested"
        className="birth-place-modal-card max-w-[780px]"
        aria-labelledby="birth-place-modal-title"
      >
        <DialogHeader>
          <DialogTitle id="birth-place-modal-title" className="flex items-center gap-2">
            <MapPin className="h-4 w-4 text-[var(--accent-strong)]" />
            <span>{session.options.purpose === 'observer' ? '选择观测地点' : '选择出生地'}</span>
          </DialogTitle>
          <DialogDescription>当前暂选：{summaryText}</DialogDescription>
        </DialogHeader>

        <DialogBody className="grid gap-3">
          <div className="relative flex items-center">
            <Search className="pointer-events-none absolute left-3 h-4 w-4 text-[var(--text-muted)]" />
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="搜索全国省市区县及海外主要城市..."
              className="pl-9"
              autoFocus
            />
          </div>

          {searchQuery.trim() ? (
            <div className="max-h-[320px] overflow-y-auto rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-2">
              {filteredResults.length === 0 ? (
                <div className="py-10 text-center text-xs text-[var(--text-muted)]">
                  未找到匹配地区
                </div>
              ) : (
                <div className="grid gap-1">
                  {filteredResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setDraftProvinceId(item.provinceId);
                        setDraftCityId(item.cityId);
                        setDraftDistrictId(item.id);
                        setSearchQuery('');
                      }}
                      className="flex items-center justify-between rounded-lg border-0 bg-transparent px-3 py-2 text-left text-xs hover:bg-[var(--surface-base)] cursor-pointer"
                    >
                      <strong className="font-bold text-[var(--text-strong)]">{item.label}</strong>
                      <span className="text-[var(--text-muted)]">
                        {item.provinceLabel} / {item.cityLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div ref={cascadeRef} className="grid grid-cols-3 gap-2.5">
              {/* 第一列：省份 */}
              <div className="flex h-[300px] flex-col overflow-hidden rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)]">
                <div className="shrink-0 border-b border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2 text-xs font-extrabold text-[var(--text-muted)]">
                  省份 / 区域
                </div>
                <div className="flex-1 overflow-y-auto p-1">
                  {index.provinces.map((prov) => {
                    const active = prov.id === draftProvinceId;
                    return (
                      <button
                        key={prov.id}
                        type="button"
                        data-selected={active ? 'true' : undefined}
                        onClick={() => {
                          setDraftProvinceId(prov.id);
                          const firstCity = prov.cities[0];
                          setDraftCityId(firstCity?.id ?? '');
                          setDraftDistrictId(firstCity?.districts[0]?.id ?? '');
                        }}
                        className={cn(
                          'block w-full rounded-lg border-0 px-2.5 py-1.5 text-left text-xs cursor-pointer transition-colors',
                          active
                            ? 'bg-[var(--state-selected-surface-strong)] font-bold text-[var(--state-selected-text)]'
                            : 'bg-transparent text-[var(--text-primary)] hover:bg-[var(--state-hover-surface)]',
                        )}
                      >
                        {prov.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 第二列：城市 */}
              <div className="flex h-[300px] flex-col overflow-hidden rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)]">
                <div className="shrink-0 border-b border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2 text-xs font-extrabold text-[var(--text-muted)]">
                  城市 / 国家
                </div>
                <div className="flex-1 overflow-y-auto p-1">
                  {cityOptions.map((city) => {
                    const active = city.id === draftCityId;
                    return (
                      <button
                        key={city.id}
                        type="button"
                        data-selected={active ? 'true' : undefined}
                        onClick={() => {
                          setDraftCityId(city.id);
                          setDraftDistrictId(city.districts[0]?.id ?? '');
                        }}
                        className={cn(
                          'block w-full rounded-lg border-0 px-2.5 py-1.5 text-left text-xs cursor-pointer transition-colors',
                          active
                            ? 'bg-[var(--state-selected-surface-strong)] font-bold text-[var(--state-selected-text)]'
                            : 'bg-transparent text-[var(--text-primary)] hover:bg-[var(--state-hover-surface)]',
                        )}
                      >
                        {city.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 第三列：区县 */}
              <div className="flex h-[300px] flex-col overflow-hidden rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)]">
                <div className="shrink-0 border-b border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2 text-xs font-extrabold text-[var(--text-muted)]">
                  区县 / 城市点
                </div>
                <div className="flex-1 overflow-y-auto p-1">
                  {districtOptions.map((dist) => {
                    const active = dist.id === draftDistrictId;
                    return (
                      <button
                        key={dist.id}
                        type="button"
                        data-selected={active ? 'true' : undefined}
                        onClick={() => setDraftDistrictId(dist.id)}
                        className={cn(
                          'block w-full rounded-lg border-0 px-2.5 py-1.5 text-left text-xs cursor-pointer transition-colors',
                          active
                            ? 'bg-[var(--state-selected-surface-strong)] font-bold text-[var(--state-selected-text)]'
                            : 'bg-transparent text-[var(--text-primary)] hover:bg-[var(--state-hover-surface)]',
                        )}
                      >
                        {dist.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </DialogBody>

        <DialogFooter className="birth-place-modal-actions">
          <Button
            variant="secondary"
            size="md"
            onClick={() => closePlaceModalSession(session.key)}
          >
            取消
          </Button>
          <Button
            variant="primary"
            size="md"
            disabled={!draftDistrictId}
            onClick={handleConfirm}
          >
            确定
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
