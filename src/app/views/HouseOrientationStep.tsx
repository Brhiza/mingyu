import { IconLabelButton } from '../components/shared/IconLabelButton';
import * as React from 'react';
import { ArrowRight, ChevronDown, ChevronUp, Hammer, Home, SlidersHorizontal } from 'lucide-react';
import { Badge, Button, Card, Input, Select, Slider } from '../../components/ui/index';
import { cn } from '../../lib/utils';
import { mountains } from '../../systems/compass';
import { type AlmanacParticipantDraft } from '../components/divination/divination-shared';
import { SegmentedControl } from '../../components/ui/segmented-control';
import { HouseOrientationDiagram } from '../components/fengshui/HouseOrientationDiagram';
import { SIMPLE_HOUSE_DIRECTIONS, type HouseProfile } from '../components/fengshui/fengshui-store';
import type { AnnualFengShuiSha, WorkbenchSnapshot } from '../components/fengshui/fengshui-engine';

export function HouseOrientationStep({
  facingDegree, diagramFacingDegree = facingDegree, activeProfile, directionLabel, snapshot, updateActiveProfile, setShowProCalib, showProCalib, annualSha, fiveShaDir, onOpenAlmanacPreset, participants, goToWizardStep,
}: {
  facingDegree: number;
  diagramFacingDegree?: number;
  activeProfile: HouseProfile;
  directionLabel: string;
  snapshot: WorkbenchSnapshot;
  updateActiveProfile: (updater: (prev: HouseProfile) => HouseProfile, profileId?: string) => Promise<boolean>;
  setShowProCalib: React.Dispatch<React.SetStateAction<boolean>>;
  showProCalib: boolean;
  annualSha: AnnualFengShuiSha;
  fiveShaDir: string;
  onOpenAlmanacPreset: (topic: "move" | "renovation", participants: AlmanacParticipantDraft[]) => void;
  participants: AlmanacParticipantDraft[];
  goToWizardStep: (step: 1 | 2 | 3) => Promise<void>;
}) {
  return (
    <Card className="grid gap-4 p-4 text-xs">
      <div className="fs-wizard-step1-grid">
        <div className="flex flex-col items-center justify-center rounded-xl border border-[var(--border-soft)] bg-[var(--surface-soft)] p-3">
          <HouseOrientationDiagram
            facingDegree={diagramFacingDegree}
            measurementTarget={activeProfile.measurementTarget}
            directionLabel={directionLabel}
            isSensitive={snapshot.measurementWarnings.length > 0}
          />
        </div>

        <div className="grid content-start gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <strong className="text-sm font-extrabold text-[var(--text-strong)]">
              选择测量方式
            </strong>
            <SegmentedControl<'degree' | 'mountain'>
              value={activeProfile.orientationKind}
              options={[
                { value: 'degree', label: '手机指南针度数' },
                { value: 'mountain', label: '大致方向速选' },
              ]}
              onChange={(kind) =>
                updateActiveProfile((prev) => ({
                  ...prev,
                  orientationKind: kind,
                  ...(kind === 'degree' ? { degreeReading: 'facing' as const } : {}),
                }))
              }
            />
          </div>

          {activeProfile.orientationKind === 'degree' ? (
            <div className="grid gap-3">
              <div className="grid gap-1.5">
                <span className="font-bold text-[var(--text-secondary)]">
                  站在屋内面向哪里量？
                </span>
                <SegmentedControl<'balcony' | 'door'>
                  value={activeProfile.measurementTarget}
                  options={[
                    { value: 'balcony', label: '面向客厅大阳台/采光窗外' },
                    { value: 'door', label: '面向入户大门外' },
                  ]}
                  onChange={(target) =>
                    updateActiveProfile((prev) => ({
                      ...prev,
                      measurementTarget: target,
                      degreeReading: 'facing',
                    }))
                  }
                />
              </div>

              <div className="grid gap-1.5">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-[var(--text-secondary)]">
                    输入手机指南针显示的角度（0–360°）
                  </span>
                  <Badge variant="outline">{`${Math.round(facingDegree)}°`}</Badge>
                </div>
                <div className="flex items-center gap-2.5">
                  <Input
                    type="number"
                    min={0}
                    max={360}
                    step={1}
                    aria-label="指南针角度"
                    className="h-9 w-28 font-bold"
                    value={String(Math.round(facingDegree))}
                    onChange={(e) => {
                      const deg = Math.min(360, Math.max(0, Number(e.target.value) || 0));
                      const sitDeg = (deg + 180) % 360;
                      const idx = Math.floor(((((sitDeg + 7.5) % 360) + 360) % 360) / 15);
                      updateActiveProfile((prev) => ({
                        ...prev,
                        orientationKind: 'degree',
                        degreeReading: 'facing',
                        degree: deg,
                        sitMountain: mountains[idx]!,
                      }));
                    }}
                  />
                  <Slider
                    min={0}
                    max={359}
                    step={1}
                    aria-label="旋转朝向角度"
                    className="flex-1"
                    value={Math.round(facingDegree) % 360}
                    onChange={(e) => {
                      const deg = Number(e.target.value);
                      const sitDeg = (deg + 180) % 360;
                      const idx = Math.floor(((((sitDeg + 7.5) % 360) + 360) % 360) / 15);
                      updateActiveProfile((prev) => ({
                        ...prev,
                        orientationKind: 'degree',
                        degreeReading: 'facing',
                        degree: deg,
                        sitMountain: mountains[idx]!,
                      }));
                    }}
                  />
                </div>
              </div>

              <div>
                <Button variant={null} size={null}
                  type="button"
                  onClick={() => setShowProCalib((s) => !s)}
                  className="inline-flex items-center gap-1 border-0 bg-transparent p-0 text-[11.5px] font-semibold text-[var(--text-muted)] cursor-pointer hover:text-[var(--accent-strong)]"
                >
                  <SlidersHorizontal className="h-3 w-3" />
                  <span>{showProCalib ? '收起校准' : '精确校准'}</span>
                  {showProCalib ? (
                    <ChevronUp className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                </Button>

                {showProCalib ? (
                  <div className="mt-2 grid gap-2 rounded-lg bg-[var(--surface-soft)] p-2.5">
                    <div className="grid grid-cols-2 gap-2">
                      <Select
                        value={activeProfile.northReference}
                        onChange={(event) => {
                          const northReference = event.currentTarget.value as HouseProfile['northReference'];
                          void updateActiveProfile((prev) => ({ ...prev, northReference }));
                        }}
                      >
                        <option value="true">真北（手机指南针默认）</option>
                        <option value="magnetic">磁北（需填磁偏角）</option>
                        <option value="unspecified">未声明基准</option>
                      </Select>
                      <Select
                        value={activeProfile.xuankongMode}
                        onChange={(event) => {
                          const xuankongMode = event.currentTarget.value as HouseProfile['xuankongMode'];
                          void updateActiveProfile((prev) => ({ ...prev, xuankongMode }));
                        }}
                      >
                        <option value="下卦">常规下卦</option>
                        <option value="替卦">兼向替卦</option>
                      </Select>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      {activeProfile.northReference === 'magnetic' ? (
                        <label className="grid gap-1 text-[11px] font-semibold text-content-secondary">
                          <span>磁偏角（东正西负 °）</span>
                          <Input
                            type="number"
                            min={-30}
                            max={30}
                            step={0.5}
                            aria-label="磁偏角"
                            value={String(activeProfile.magneticDeclination)}
                            onChange={(event) => {
                              const num = Number(event.target.value);
                              if (!Number.isFinite(num)) return;
                              const magneticDeclination = Math.min(30, Math.max(-30, num));
                              void updateActiveProfile((prev) => ({ ...prev, magneticDeclination }));
                            }}
                          />
                        </label>
                      ) : null}
                      <label className="grid gap-1 text-[11px] font-semibold text-content-secondary">
                        <span>测量误差范围（±°）</span>
                        <Input
                          type="number"
                          min={0}
                          max={45}
                          step={1}
                          aria-label="测量误差范围"
                          value={String(activeProfile.uncertaintyDegrees)}
                          onChange={(event) => {
                            const num = Number(event.target.value);
                            if (!Number.isFinite(num)) return;
                            const uncertaintyDegrees = Math.min(45, Math.max(0, Math.round(num)));
                            void updateActiveProfile((prev) => ({ ...prev, uncertaintyDegrees }));
                          }}
                        />
                      </label>
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="fs-simple-dir-grid" role="group" aria-label="选择大致朝向">
              {SIMPLE_HOUSE_DIRECTIONS.map((item) => {
                const active = directionLabel === item.label;
                return (
                  <Button variant={null} size={null}
                    key={item.label}
                    type="button"
                    onClick={() =>
                      updateActiveProfile((prev) => ({
                        ...prev,
                        orientationKind: 'mountain',
                        sitMountain: item.sitMountain,
                        degree: item.facingDegree,
                        degreeReading: 'facing',
                      }))
                    }
                    className={cn('fs-simple-dir-btn justify-start px-3 text-left', active && 'is-active')}
                  >
                    {item.facingLabel}
                  </Button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col items-stretch gap-3 border-t border-[var(--border-soft)] pt-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="grid gap-1.5 text-[11.5px] text-[var(--text-secondary)]">
          <div className="flex flex-wrap items-center gap-1.5">
            <Badge variant="warn">{`${annualSha.year}忌动土`}</Badge>
            <span>{`五黄/太岁在「${fiveShaDir}」，三煞在「${annualSha.sanSha.direction}」`}</span>
          </div>
          <div className="flex items-center gap-3">
            <IconLabelButton icon={Hammer} iconClassName="h-3 w-3" variant={null} size={null}
              onClick={() => onOpenAlmanacPreset('renovation', participants)}
              className="inline-flex items-center gap-1 border-0 bg-transparent p-0 font-bold text-[var(--accent-strong)] cursor-pointer hover:underline">
              装修择吉
            </IconLabelButton>
            <IconLabelButton icon={Home} iconClassName="h-3 w-3" variant={null} size={null}
              onClick={() => onOpenAlmanacPreset('move', participants)}
              className="inline-flex items-center gap-1 border-0 bg-transparent p-0 font-bold text-[var(--accent-strong)] cursor-pointer hover:underline">
              搬家择吉
            </IconLabelButton>
          </div>
        </div>

        <Button
          type="button"
          variant="primary"
          size="md"
          className="w-full justify-center sm:w-auto"
          onClick={() => goToWizardStep(2)}
        >
          <span>下一步</span>
          <ArrowRight className="h-4 w-4" />
        </Button>
      </div>
    </Card>
  );
}
