import * as React from 'react';
import { MapPin, Search } from 'lucide-react';
import {
  buildSelectionFromDistrict,
  findCascadeDistrictByPlace,
  getBirthPlaceCascadeIndex,
  type CascadeDistrictOption,
} from '../../web/workspace/birth-place-index';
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
} from '../../components/ui/index';
import { cn } from '../../lib/utils';
import { useWorkspaceModals, type PlaceModalSession } from '../contexts/WorkspaceModalContext';

function PlaceColumn<Item extends { id: string; label: string }>({ label, options, selected, onSelect }: {
  label: string; options: readonly Item[]; selected: string; onSelect: (item: Item) => void;
}) {
  return (
    <div className="flex h-[min(300px,42dvh)] min-w-0 flex-col overflow-hidden rounded-xl border border-border bg-muted">
      <strong className="shrink-0 border-b border-border bg-card px-3 py-2 text-xs text-muted-foreground">{label}</strong>
      <div className="ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle flex-1 overflow-y-auto p-1">
        {options.map(item => (
          <button key={item.id} type="button" data-selected={item.id === selected ? 'true' : undefined}
            className="block w-full cursor-pointer rounded-lg px-2.5 py-1.5 text-left text-xs text-card-foreground hover:bg-hover data-[selected=true]:bg-accent data-[selected=true]:font-bold data-[selected=true]:text-accent-foreground"
            onClick={() => onSelect(item)}>{item.label}</button>
        ))}
      </div>
    </div>
  );
}

export function BirthPlaceModal({ session }: { session: PlaceModalSession }) {
  const modals = useWorkspaceModals();
  const index = React.useMemo(() => getBirthPlaceCascadeIndex(), []);
  const [searchQuery, setSearchQuery] = React.useState('');
  const [draftProvinceId, setDraftProvinceId] = React.useState('');
  const [draftCityId, setDraftCityId] = React.useState('');
  const [draftDistrictId, setDraftDistrictId] = React.useState('');

  const cascadeRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    setSearchQuery('');
    const matched =
      (session.options.initialDistrictId ? index.districtById.get(session.options.initialDistrictId) : undefined) ??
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
    const tokens = searchQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const results: CascadeDistrictOption[] = [];
    for (const item of index.allDistricts) {
      if (!tokens.every((token) => item.searchTerms.includes(token))) continue;
      results.push(item);
      if (results.length >= 60) break;
    }
    return results;
  }, [index, searchQuery]);

  const summaryText = `${activeProvince?.label || '未选择省份'} / ${activeCity?.label || '未选择城市'} / ${activeDistrict?.label || '未选择区县'}`;

  const handleConfirm = () => {
    const matched = draftDistrictId ? index.districtById.get(draftDistrictId) : undefined;
    if (!matched) return;
    if (modals.getSnapshot().place?.key !== session.key) return;
    session.options.onConfirm?.(buildSelectionFromDistrict(matched));
    modals.close('place', session.key);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) modals.close('place', session.key);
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
            <div className="ws-scroll-fade-y ws-scroll-fade-sm ws-scrollbar-subtle max-h-[320px] overflow-y-auto rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-2">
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
                        window.setTimeout(() => {
                          cascadeRef.current
                            ?.querySelectorAll<HTMLElement>('[data-selected="true"]')
                            .forEach((node) => node.scrollIntoView({ block: 'center', inline: 'nearest' }));
                        }, 30);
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
              <PlaceColumn label="省份 / 区域" options={index.provinces} selected={draftProvinceId} onSelect={province => {
                setDraftProvinceId(province.id);
                const firstCity = province.cities[0];
                setDraftCityId(firstCity?.id ?? '');
                setDraftDistrictId(firstCity?.districts[0]?.id ?? '');
              }} />
              <PlaceColumn label="城市 / 国家" options={cityOptions} selected={draftCityId} onSelect={city => {
                setDraftCityId(city.id);
                setDraftDistrictId(city.districts[0]?.id ?? '');
              }} />
              <PlaceColumn label="区县 / 城市点" options={districtOptions} selected={draftDistrictId}
                onSelect={district => setDraftDistrictId(district.id)} />
            </div>
          )}
        </DialogBody>

        <DialogFooter className="birth-place-modal-actions shrink-0 pt-1 [border-top:1px_solid_var(--border-soft)]">
          <Button
            variant="secondary"
            size="md"
            onClick={() => modals.close('place', session.key)}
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
