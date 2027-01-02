import * as React from 'react';
import { buildBirthPlaceSelectionFromGeo } from '../../web/browser-geolocation';
import { defaultLongitudeForOffset, formatUtcOffsetTag } from '../../web/global-time';
import { buildSelectionFromDistrict, getBirthPlaceCascadeIndex, getOverseasContinentTree, type CascadeDistrictOption } from '../../web/workspace/birth-place-index';
import { useWorkspaceModals, type PlaceModalSession } from '../contexts/WorkspaceModalContext';
import { runLocateWithFeedback } from './shared/locate-with-toast';
import { type WheelPickerColumn } from './shared/WheelColumnsView';
import { findInitialBirthPlace, searchBirthPlaceDistricts, districtOffsetTag, customBirthPlaceSelection, type PlaceTabMode, } from './birth-place-resolve';

export function useBirthPlaceController(session: PlaceModalSession) {
  const modals = useWorkspaceModals();
  const index = React.useMemo(() => getBirthPlaceCascadeIndex(), []);
  const domesticProvinces = React.useMemo(() => index.provinces.filter((p) => !p.isOverseas), [index]);
  const overseasContinents = React.useMemo(() => getOverseasContinentTree(), []);
  const todayStr = React.useMemo(() => {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  }, []);

  const [tab, setTab] = React.useState<PlaceTabMode>('domestic');
  const [searchQuery, setSearchQuery] = React.useState('');
  const [locating, setLocating] = React.useState(false);
  const [draftProvinceId, setDraftProvinceId] = React.useState('');
  const [draftContinentId, setDraftContinentId] = React.useState('');
  const [draftCityId, setDraftCityId] = React.useState('');
  const [draftDistrictId, setDraftDistrictId] = React.useState('');
  const [customOffset, setCustomOffset] = React.useState<number>(8);
  const [customName, setCustomName] = React.useState('');
  const [customLongitude, setCustomLongitude] = React.useState('120');
  const [customLatitude, setCustomLatitude] = React.useState('35');

  const mountedRef = React.useRef(true);
  React.useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  React.useEffect(() => {
    setSearchQuery('');
    setLocating(false);
    const matched = findInitialBirthPlace(index, session.options);
    if (matched) {
      if (matched.isOverseas) {
        setTab('overseas');
        setDraftProvinceId('overseas');
        setDraftContinentId(matched.continentId ?? overseasContinents[0]?.id ?? '');
        setDraftCityId(matched.cityId);
        setDraftDistrictId(matched.id);
      } else {
        setTab('domestic');
        setDraftProvinceId(matched.provinceId);
        setDraftCityId(matched.cityId);
        setDraftDistrictId(matched.id);
      }
    } else if (session.options.initialRegion === 'overseas') {
      setTab('overseas');
      const firstCont = overseasContinents[0];
      const firstCountry = firstCont?.countries[0];
      setDraftProvinceId('overseas');
      setDraftContinentId(firstCont?.id ?? '');
      setDraftCityId(firstCountry?.id ?? '');
      setDraftDistrictId(firstCountry?.districts[0]?.id ?? '');
    } else {
      setTab('domestic');
      const firstProv = domesticProvinces[0];
      const firstCity = firstProv?.cities[0];
      setDraftProvinceId(firstProv?.id ?? '');
      setDraftCityId(firstCity?.id ?? '');
      setDraftDistrictId(firstCity?.districts[0]?.id ?? '');
    }
  }, [session, index, domesticProvinces, overseasContinents]);

  const switchTab = (next: PlaceTabMode) => {
    setTab(next);
    setSearchQuery('');
    if (next === 'domestic') {
      const current = draftDistrictId ? index.districtById.get(draftDistrictId) : undefined;
      if (!current || current.isOverseas) {
        const firstProv = domesticProvinces[0];
        const firstCity = firstProv?.cities[0];
        setDraftProvinceId(firstProv?.id ?? '');
        setDraftCityId(firstCity?.id ?? '');
        setDraftDistrictId(firstCity?.districts[0]?.id ?? '');
      }
    } else if (next === 'overseas') {
      const current = draftDistrictId ? index.districtById.get(draftDistrictId) : undefined;
      if (!current || !current.isOverseas) {
        const firstCont = overseasContinents[0];
        const firstCountry = firstCont?.countries[0];
        setDraftProvinceId('overseas');
        setDraftContinentId(firstCont?.id ?? '');
        setDraftCityId(firstCountry?.id ?? '');
        setDraftDistrictId(firstCountry?.districts[0]?.id ?? '');
      }
    }
  };

  const activeProvince = React.useMemo(
    () => domesticProvinces.find((p) => p.id === draftProvinceId) ?? domesticProvinces[0],
    [domesticProvinces, draftProvinceId],
  );
  const domesticCityOptions = activeProvince?.cities ?? [];
  const activeDomesticCity = React.useMemo(
    () => domesticCityOptions.find((c) => c.id === draftCityId) ?? domesticCityOptions[0],
    [domesticCityOptions, draftCityId],
  );

  const activeContinent = React.useMemo(
    () => overseasContinents.find((c) => c.id === draftContinentId) ?? overseasContinents[0],
    [overseasContinents, draftContinentId],
  );
  const continentCountries = activeContinent?.countries ?? [];
  const activeOverseasCountry = React.useMemo(
    () => continentCountries.find((c) => c.id === draftCityId) ?? continentCountries[0],
    [continentCountries, draftCityId],
  );

  const activeCity = tab === 'overseas' ? activeOverseasCountry : activeDomesticCity;
  const districtOptions = React.useMemo(() => activeCity?.districts ?? [], [activeCity]);
  const activeDistrict = React.useMemo(
    () => districtOptions.find((d) => d.id === draftDistrictId) ?? districtOptions[0],
    [districtOptions, draftDistrictId],
  );

  const overseasDistrictBadges = React.useMemo(
    () => (tab === 'overseas' ? districtOptions : []).map((d) => ({
      ...d,
      badge: districtOffsetTag(d, todayStr),
    })),
    [districtOptions, tab, todayStr],
  );

  const wheelColumns = React.useMemo((): WheelPickerColumn[] => {
    if (tab === 'overseas') {
      return [
        { key: 'continent', label: '大洲', flex: 0.9, options: overseasContinents.map((c) => ({ value: c.id, label: c.label })) },
        { key: 'country', label: '国家 / 地区', flex: 1.05, options: continentCountries.map((c) => ({ value: c.id, label: c.label })) },
        { key: 'city', label: '城市与时区', flex: 1.35, options: overseasDistrictBadges.map((d) => ({ value: d.id, label: d.label, badge: d.badge })) },
      ];
    }
    return [
      { key: 'province', label: '省份 / 区域', flex: 1, options: domesticProvinces.map((p) => ({ value: p.id, label: p.label })) },
      { key: 'city', label: '城市', flex: 1, options: domesticCityOptions.map((c) => ({ value: c.id, label: c.label })) },
      { key: 'district', label: '区县', flex: 1.15, options: districtOptions.map((d) => ({ value: d.id, label: d.label })) },
    ];
  }, [tab, overseasContinents, continentCountries, overseasDistrictBadges, domesticProvinces, domesticCityOptions, districtOptions]);

  const wheelValue = React.useMemo(
    () => tab === 'overseas'
      ? [activeContinent?.id ?? '', activeOverseasCountry?.id ?? '', activeDistrict?.id ?? '']
      : [activeProvince?.id ?? '', activeDomesticCity?.id ?? '', activeDistrict?.id ?? ''],
    [tab, activeContinent?.id, activeOverseasCountry?.id, activeProvince?.id, activeDomesticCity?.id, activeDistrict?.id],
  );

  const handleWheelChange = ([first, second, third]: string[]) => {
    if (tab === 'overseas') {
      if (first && first !== activeContinent?.id) {
        const cont = overseasContinents.find((c) => c.id === first);
        const firstCountry = cont?.countries[0];
        setDraftContinentId(cont?.id ?? '');
        setDraftCityId(firstCountry?.id ?? '');
        setDraftDistrictId(firstCountry?.districts[0]?.id ?? '');
        return;
      }
      if (second && second !== activeOverseasCountry?.id) {
        const country = continentCountries.find((c) => c.id === second);
        setDraftCityId(country?.id ?? '');
        setDraftDistrictId(country?.districts[0]?.id ?? '');
        return;
      }
      if (third) setDraftDistrictId(third);
      return;
    }

    if (first && first !== activeProvince?.id) {
      const prov = domesticProvinces.find((p) => p.id === first);
      const firstCity = prov?.cities[0];
      setDraftProvinceId(prov?.id ?? '');
      setDraftCityId(firstCity?.id ?? '');
      setDraftDistrictId(firstCity?.districts[0]?.id ?? '');
      return;
    }
    if (second && second !== activeDomesticCity?.id) {
      const city = domesticCityOptions.find((c) => c.id === second);
      setDraftCityId(city?.id ?? '');
      setDraftDistrictId(city?.districts[0]?.id ?? '');
      return;
    }
    if (third) setDraftDistrictId(third);
  };

  const searchBuckets = React.useMemo(
    () => searchBirthPlaceDistricts(index.allDistricts, searchQuery), [index, searchQuery],
  );

  const activeSearchList = tab === 'overseas' ? searchBuckets.overseas : searchBuckets.domestic;
  const alternateSearchCount = tab === 'overseas' ? searchBuckets.domestic.length : searchBuckets.overseas.length;

  const activeOffsetTag = activeDistrict ? districtOffsetTag(activeDistrict, todayStr) : formatUtcOffsetTag(customOffset);

  const summaryText = tab === 'timezone'
    ? `${customName.trim() || `${formatUtcOffsetTag(customOffset)} 时区`} · ${formatUtcOffsetTag(customOffset)}`
    : tab === 'overseas'
      ? `${activeContinent?.label || '未选大洲'} / ${activeCity?.label || '未选国家'} / ${activeDistrict?.label || '未选城市'} · ${activeDistrict?.timeZoneId ? `${activeDistrict.timeZoneId} (${activeOffsetTag})` : activeOffsetTag}`
      : `${activeProvince?.label || '未选省份'} / ${activeCity?.label || '未选城市'} / ${activeDistrict?.label || '未选区县'} · UTC+08:00`;

  const parseCoord = (raw: string, min: number, max: number) => {
    const trimmed = raw.trim();
    if (!trimmed) return { valid: true };
    if (!/^-?\d+(?:\.\d+)?$/.test(trimmed)) return { valid: false };
    const n = Number(trimmed);
    return { valid: Number.isFinite(n) && n >= min && n <= max };
  };
  const customLonValid = parseCoord(customLongitude, -180, 180).valid;
  const customLatValid = parseCoord(customLatitude, -90, 90).valid;
  const customCoordError = tab === 'timezone' && (!customLonValid || !customLatValid)
    ? (!customLonValid ? '请输入 -180 到 180 之间的有效经度' : '请输入 -90 到 90 之间的有效纬度')
    : '';

  const handleConfirm = () => {
    if (modals.getSnapshot().place?.key !== session.key) return;
    if (tab === 'timezone') {
      if (!customLonValid || !customLatValid) return;
      session.options.onConfirm?.(customBirthPlaceSelection(customOffset, customName, customLongitude, customLatitude));
      modals.close('place', session.key);
      return;
    }
    const matched = (draftDistrictId ? index.districtById.get(draftDistrictId) : undefined) ?? activeDistrict;
    if (!matched) return;
    session.options.onConfirm?.(buildSelectionFromDistrict(matched));
    modals.close('place', session.key);
  };

  const handleLocate = () => {
    void runLocateWithFeedback({
      locating,
      setLocating,
      isActive: () => mountedRef.current && modals.getSnapshot().place?.key === session.key,
      onSuccess: (resolved) => {
        session.options.onConfirm?.(buildBirthPlaceSelectionFromGeo(resolved));
        modals.close('place', session.key);
      },
    });
  };

  function pickSearchResult(item: CascadeDistrictOption) {
    if (item.isOverseas) {
      setDraftProvinceId('overseas');
      setDraftContinentId(item.continentId ?? overseasContinents[0]?.id ?? '');
    } else {
      setDraftProvinceId(item.provinceId);
    }
    setDraftCityId(item.cityId);
    setDraftDistrictId(item.id);
    setSearchQuery('');
  }

  function changeCustomOffset(value: string) {
    const nextOffset = Number(value);
    if (!Number.isFinite(nextOffset)) return;
    setCustomOffset(nextOffset);
    setCustomLongitude(String(defaultLongitudeForOffset(nextOffset)));
  }

  return {
    tab, switchTab, locating, summaryText, searchQuery, setSearchQuery,
    activeSearchList, alternateSearchCount, pickSearchResult,
    switchSearchRegion: () => setTab(tab === 'overseas' ? 'domestic' : 'overseas'),
    wheelColumns, wheelValue, handleWheelChange,
    customOffset, changeCustomOffset, customName, setCustomName,
    customLongitude, setCustomLongitude, customLatitude, setCustomLatitude, customCoordError,
    canConfirm: tab === 'timezone' ? (customLonValid && customLatValid) : Boolean(activeDistrict?.id),
    close: () => modals.close('place', session.key),
    handleConfirm, handleLocate,
  };
}
