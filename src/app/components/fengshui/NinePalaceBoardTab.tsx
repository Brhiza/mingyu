import { fsPalaceCellClass, fsMiniTagClass } from './fengshui-styles';
import * as React from 'react';
import { Badge, Card, SegmentedTabs } from '../../../components/ui/index';
import { FengShuiFactRows } from './FengShuiFactRows';
import { cn } from '../../../lib/utils';
import type { PalaceViewModel, WorkbenchSnapshot } from './fengshui-engine';

type ViewLayerMode = 'hecan' | 'bazhai' | 'xuankong';

export function NinePalaceBoardTab({ snapshot }: { snapshot: WorkbenchSnapshot }) {
  const [layerMode, setLayerMode] = React.useState<ViewLayerMode>('hecan');
  const [selectedEarth, setSelectedEarth] = React.useState<number>(5);

  const selectedPalace: PalaceViewModel =
    snapshot.palaces.find((p) => p.earth === selectedEarth) ?? snapshot.palaces[4]!;

  const primaryResident = snapshot.residentAnalyses[0];
  const { bazhai, xuankong } = selectedPalace;
  const flowStars = xuankong?.yearStar === undefined ? undefined : [
    ['年', xuankong.yearStar],
    ['月', xuankong.monthStar],
    ['日', xuankong.dayStar],
    ['时', xuankong.hourStar],
  ].filter(([, star]) => star !== undefined).map(([period, star]) => `${period}${star}`).join(' · ');

  return <div className="grid gap-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <SegmentedTabs<ViewLayerMode>
        value={layerMode} onValueChange={setLayerMode} ariaLabel="盘面图层模式"
        options={[
          { id: 'hecan', label: '八宅玄空合参' },
          { id: 'bazhai', label: '纯八宅' },
          { id: 'xuankong', label: '纯玄空飞星' },
        ]} />
      <div className="flex flex-wrap items-center gap-1.5">
        {primaryResident ? <Badge variant="accent">{`命卦 ${primaryResident.mingGua} · ${primaryResident.mingGroup}`}</Badge> : null}
        <Badge variant="outline">{`${snapshot.houseGua}宅 · ${snapshot.houseGroup}`}</Badge>
        {primaryResident ? <Badge variant={primaryResident.matchWithHouse === '同组' ? 'good' : 'warn'}>{primaryResident.matchWithHouse}</Badge> : null}
        <Badge variant="accent">{snapshot.formation}</Badge>
      </div>
    </div>
    <div className="fs-board-split grid grid-cols-[minmax(0,_1.35fr)_minmax(260px,_0.95fr)] gap-3 items-start max-[719px]:grid-cols-[minmax(0,_1fr)]">
      <div className="fs-nine-grid grid grid-cols-3 gap-2" role="grid" aria-label="阳宅九宫总盘">
        {snapshot.palaces.map((p) => {
          const isSelected = p.earth === selectedEarth;
          const tone = layerMode === 'bazhai' ? (p.bazhai?.mingLuck === '吉' ? 'good' : 'warn') : p.statusTone;
          const toneClass = p.earth === 5 ? 'is-center' : tone === 'neutral' ? undefined : `is-${tone}`;
          return <button key={p.earth} type="button" onClick={() => setSelectedEarth(p.earth)} aria-pressed={isSelected}
            className={cn(fsPalaceCellClass, toneClass, isSelected && 'is-selected')}>
            <div className="fs-palace-head flex items-center justify-between gap-1 text-[11.5px] font-bold text-muted-foreground">
              <span>{p.earth === 5 ? `中宫 · 5` : `${p.direction} · ${p.trigramSymbol}${p.palaceName.replace('宫', '')}${p.earth}`}</span>
              {p.xuankong && (p.xuankong.hasFiveSha || p.xuankong.hasTwoSha) ? <span className={`${fsMiniTagClass} is-warn`}>{p.xuankong.hasFiveSha ? '五黄' : '二黑'}</span> : null}
            </div>
            {layerMode !== 'bazhai' && p.xuankong ? <div className="fs-palace-stars flex items-baseline justify-between gap-1.5">
              <span className="fs-star-pair text-[16px] font-extrabold text-foreground tabular-nums max-[680px]:text-[14px]">{`山${p.xuankong.mountainStar} 向${p.xuankong.waterStar}`}</span>
              <span className="fs-star-sub text-[11px] font-semibold tabular-nums text-muted-foreground">
                {[
                  `运${p.xuankong.periodStar}`,
                  p.xuankong.yearStar !== undefined ? `年${p.xuankong.yearStar}` : '',
                  p.xuankong.monthStar !== undefined ? `月${p.xuankong.monthStar}` : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              </span>
            </div> : null}

            {p.earth === 5 ? <div className="text-[11.5px] font-bold text-content-secondary">
              {`坐${snapshot.sitMountain}向${snapshot.facingMountain} · ${snapshot.yuan}${snapshot.yun}运`}
            </div> : layerMode !== 'xuankong' && p.bazhai ? <div className="fs-bazhai-tags flex flex-wrap gap-1">
              <span
                className={cn(
                  fsMiniTagClass,
                  p.bazhai.mingLuck === '吉' ? 'is-good' : 'is-warn',
                )}>
                {`命·${p.bazhai.mingLabel}`}
              </span>
              <span
                className={cn(
                  fsMiniTagClass,
                  p.bazhai.houseLuck === '吉' ? 'is-good' : 'is-warn',
                )}>
                {`宅·${p.bazhai.houseLabel}`}
              </span>
            </div> : null}
            {layerMode === 'xuankong' && p.xuankong?.doubleStarNote ? <span
              className={cn(
                fsMiniTagClass,
                p.xuankong.doubleStarKind === 'good' ? 'is-good' : 'is-warn',
              )}>
              {p.xuankong.doubleStarNote.split('（')[0]}
            </span> : null}
          </button>;
        })}
      </div>
      <Card className="grid gap-3 p-3.5 text-xs">
        <div className="flex items-center justify-between gap-2 border-b border-border pb-2">
          <strong className="text-sm font-extrabold text-foreground">
            {selectedPalace.earth === 5
              ? `中宫（洛书5）`
              : `${selectedPalace.direction}方 · ${selectedPalace.trigramSymbol}${selectedPalace.palaceName}（${selectedPalace.earth}）`}
          </strong>
          <Badge variant={selectedPalace.statusTone === 'neutral' ? 'default' : selectedPalace.statusTone}>
            {{ good: '吉方可用', warn: '留意煞忌', neutral: '平顺常规' }[selectedPalace.statusTone]}
          </Badge>
        </div>
        <div className="grid gap-1.5">
          <FengShuiFactRows layout="palace" rows={[
            ['宫位六亲', selectedPalace.familyRole],
            ['对应部位', selectedPalace.bodyParts],
          ]} />
          {bazhai && <FengShuiFactRows layout="palace" rows={[
            ['宅主命卦游年', `${bazhai.mingLabel}（${bazhai.mingLuck} · ${bazhai.rank}）`, 'strong'],
            ['住宅宅卦游年', `${bazhai.houseLabel}（${bazhai.houseLuck}）`, 'strong'],
            ['星宫生克', `${bazhai.starName}${bazhai.starElement} / ${bazhai.palaceElement}宫（${bazhai.relation}）`],
          ]} />}
          {xuankong && <FengShuiFactRows layout="palace" rows={[
            ['玄空山向运', `山${xuankong.mountainStar}(${xuankong.mountainTimeliness}) · 向${xuankong.waterStar}(${xuankong.waterTimeliness}) · 运${xuankong.periodStar}`, 'strong'],
            ...(flowStars === undefined ? [] : [['流转飞星', flowStars] as const]),
            ...(xuankong.doubleStarNote ? [[
              '双星组合', xuankong.doubleStarNote, xuankong.doubleStarKind === 'good' ? 'good' : 'warn',
            ] as const] : []),
          ]} />}
        </div>
        <div className="rounded-lg bg-muted p-2.5 text-[12px] leading-relaxed text-foreground">
          <strong className="mb-1 block text-[11px] text-muted-foreground">空间适配建议</strong>
          {selectedPalace.roomSuitability}
        </div>
        {selectedPalace.xuankong?.remedies.length ? <div className="rounded-lg border border-[color-mix(in_srgb,var(--danger-text)_24%,var(--border-soft))] bg-[color-mix(in_srgb,var(--danger-text)_6%,var(--surface-base))] p-2.5 text-[12px] leading-relaxed text-foreground">
          <strong className="mb-1 block text-[11px] text-destructive">五行通关化解</strong>
          {selectedPalace.xuankong.remedies.join('；')}
        </div> : null}
      </Card>
    </div>
    <Card className="grid gap-2.5 p-3.5 text-xs">
      <div className="grid gap-2 sm:grid-cols-3">
        {[
          ['到山到向', `山星${snapshot.shanToMountain ? '到山' : '未到山'} · 向星${snapshot.xiangToFacing ? '到向' : '未到向'}`],
          ['元运正零照神', `正神${snapshot.zhengLing.zheng} · 零神${snapshot.zhengLing.ling}`],
          ['城门诀推演', snapshot.castleGateSummary],
        ].map(([label, text]) => <div key={label} className="grid gap-0.5 rounded-lg bg-muted p-2.5">
          <span className="text-xs text-muted-foreground">{label}</span><strong>{text}</strong>
        </div>)}
      </div>
      {snapshot.advice.length > 0 ? <div className="grid gap-1 border-t border-border pt-2">
        {snapshot.advice.map((line, i) => <p key={i} className="m-0 leading-relaxed text-content-secondary">{`${i + 1}. ${line}`}</p>)}
      </div> : null}
    </Card>
  </div>;
}
