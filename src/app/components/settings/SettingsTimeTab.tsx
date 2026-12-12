import * as React from 'react';
import { MapPin } from 'lucide-react';
import { Button, Switch } from '../../../components/ui/index';
import { formatCoordPair } from '../../../web/browser-geolocation';
import { formatUtcOffsetTag } from '../../../web/global-time';
import type { BirthPlaceModalController } from '../../contexts/WorkspaceModalContext';
import type { GlobalRulesSettings } from '../../../web/web-settings';

import { SettingsSection, SettingsSelect } from './SettingsFields';
import fields from './time-settings-fields.json';

type TimeRules = GlobalRulesSettings['time'];
type CastingRules = GlobalRulesSettings['casting'];
type TimeRule = keyof typeof fields.time;
type CastingRule = keyof typeof fields.casting;
const timeRules = Object.keys(fields.time) as TimeRule[];
const castingRules = Object.keys(fields.casting) as CastingRule[];

export interface SettingsTimeTabProps {
  rulesDraft: GlobalRulesSettings;
  birthPlaceModal: BirthPlaceModalController;
  onUpdateTimeRule: <K extends keyof GlobalRulesSettings['time']>(
    key: K,
    value: GlobalRulesSettings['time'][K],
  ) => void;
  onUpdateCastingRule: <K extends keyof GlobalRulesSettings['casting']>(
    key: K,
    value: GlobalRulesSettings['casting'][K],
  ) => void;
  onApplyCastingPreset: (mode: 'manual' | 'auto') => void;
  onUpdateDefaultPlace: (place: {
    displayName: string;
    longitude: number;
    latitude: number;
    timezone?: number;
    timeZoneId?: string;
    isOverseas?: boolean;
  }) => void;
}

export function SettingsTimeTab({
  rulesDraft,
  birthPlaceModal,
  onUpdateTimeRule,
  onUpdateCastingRule,
  onApplyCastingPreset,
  onUpdateDefaultPlace,
}: SettingsTimeTabProps) {
  return (
    <div className="grid gap-4">
      <SettingsSection title="时间与地理坐标">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {timeRules.map((key) => <SettingsSelect key={key} {...fields.time[key]} value={rulesDraft.time[key]}
            onChange={(value) => onUpdateTimeRule(key, value as TimeRules[TimeRule])} />)}

          <div className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2.5 sm:col-span-2">
            <span className="text-xs font-bold text-[var(--text-strong)]">
              个人命盘默认开启真太阳时
            </span>
            <Switch
              checked={rulesDraft.time.defaultBirthUseTrueSolar}
              onCheckedChange={(val) => onUpdateTimeRule('defaultBirthUseTrueSolar', val)}
              aria-label="个人命盘默认开启真太阳时"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border-soft)] bg-[var(--surface-base)] px-3 py-2.5 sm:col-span-2">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <MapPin className="h-4 w-4 shrink-0 text-[var(--accent-strong)]" />
              <span>
                {rulesDraft.time.defaultPlaceDisplayName}（
                {formatUtcOffsetTag(rulesDraft.time.defaultPlaceTimezone)}
                {rulesDraft.time.defaultPlaceTimeZoneId ? ` · ${rulesDraft.time.defaultPlaceTimeZoneId}` : ''} · {formatCoordPair(rulesDraft.time.defaultPlaceLongitude, rulesDraft.time.defaultPlaceLatitude, 2)}）
              </span>
            </div>
            <Button
              variant="secondary"
              size="xs"
              onClick={() => {
                birthPlaceModal.open({
                  purpose: 'observer',
                  initialRegion: rulesDraft.time.defaultTimeRegion,
                  initialPlace: rulesDraft.time.defaultPlaceDisplayName,
                  onConfirm: onUpdateDefaultPlace,
                });
              }}
            >
              选择地区 / 定位
            </Button>
          </div>
        </div>
      </SettingsSection>

      <SettingsSection title="起卦与抽牌方式" headerClassName="flex flex-wrap items-center justify-between gap-2" action={
          <div className="flex items-center gap-1.5">
            {([
              ['manual', '全部偏手动'],
              ['auto', '全部偏自动'],
            ] as const).map(([mode, label]) => (
              <Button key={mode} size="xs"
                variant={rulesDraft.casting.preferManualMode === mode ? 'primary' : 'secondary'}
                onClick={() => onApplyCastingPreset(mode)}
              >
                {label}
              </Button>
            ))}
          </div>
      }>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {castingRules.map((key) => <SettingsSelect key={key} {...fields.casting[key]} value={rulesDraft.casting[key]}
            onChange={(value) => onUpdateCastingRule(key, value as CastingRules[CastingRule])} />)}
        </div>
      </SettingsSection>
    </div>
  );
}
