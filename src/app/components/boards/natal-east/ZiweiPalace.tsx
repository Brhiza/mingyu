import { BadgeList, KvGrid } from '../shared/BoardLayout';
import { TermTrigger } from '../shared/BoardPrimitives';
import { collectSelfMutagens, getBrightnessClass, type ZiweiPalace, type ZiweiScopeLayer, type ZiweiStar } from './ziwei-data';

export type ScopeMutagens = ReadonlyMap<string, string>;
type StarKind = 'major' | 'minor' | 'adj';

function ZiweiStarTag({ star, kind, self, prefix, scope, clickable }: {
  star: ZiweiStar; kind: StarKind; self?: string; prefix: string; scope?: string; clickable?: boolean;
}) {
  return <span className={`ziwei-star is-${kind}${clickable ? ' is-clickable' : ''} inline-flex min-w-0 flex-wrap items-baseline gap-0.5`}>
    {clickable
      ? <TermTrigger label={star.name} query={star.name} className="ziwei-star-name p-0" fallback={{ category: '紫微' }} />
      : <span className="ziwei-star-name p-0">{star.name}</span>}
    {star.brightness && <span className={`ziwei-star-bright ${getBrightnessClass(star.brightness)} text-[0.8em] text-muted-foreground`}>{star.brightness}</span>}
    {([
      [star.mutagen, '', '生年'], [self, '自', '宫干自'], [scope, prefix, prefix],
    ] as const).map(([value, marker, label]) => value && <span key={label}
      className={`ziwei-mutagen-badge${marker === '自' ? ' is-self' : marker ? ' is-scope' : ''} rounded border border-current/20 bg-muted px-0.5 text-[0.85em] font-bold data-[mutagen=禄]:text-(--wuxing-mu) data-[mutagen=权]:text-(--wuxing-huo) data-[mutagen=科]:text-(--wuxing-shui) data-[mutagen=忌]:text-(--wuxing-tu)`}
      data-mutagen={value} title={`${label}化${value}`}>{marker}{value}</span>)}
  </span>;
}

function StarList({ stars, kind, self, scope, prefix, clickable }: {
  stars: readonly ZiweiStar[]; kind: StarKind; self?: ScopeMutagens; scope?: ScopeMutagens; prefix: string; clickable?: boolean;
}) {
  return stars.map((star, index) => <ZiweiStarTag key={`${star.name}-${index}`} star={star} kind={kind}
    self={self?.get(star.name)} scope={scope?.get(star.name)} prefix={prefix} clickable={clickable} />);
}

export function ZiweiPalaceCell({ palace, status, isMing, layer, prefix, scope, simple = false, onSelect }: {
  palace: ZiweiPalace; status?: 'selected' | 'opposite' | 'sanfang'; isMing: boolean; layer?: ZiweiScopeLayer;
  prefix: string; scope: ScopeMutagens; simple?: boolean; onSelect: () => void;
}) {
  const { index, name, heavenlyStem, earthlyBranch, majorStars, minorStars, adjectiveStars, decadal,
    isBodyPalace, isOriginalPalace, changsheng12, boshi12 } = palace;
  const self = collectSelfMutagens(palace);
  const scopeName = layer?.palaceNames?.[index];
  const scopeStars = layer?.stars?.[index] ?? [];
  const range = decadal?.range;
  const classes = [
    'ziwei-palace grid min-w-0 cursor-pointer content-start gap-1 rounded-md border border-border bg-card p-1.5 text-left text-xs',
    'hover:border-border-strong focus-visible:outline-primary aria-pressed:border-primary aria-pressed:bg-ring-soft @max-[520px]:gap-0.5 @max-[520px]:p-0.5 @max-[520px]:text-[9px]',
    isMing && 'is-ming-palace', isBodyPalace && 'is-body-palace',
    scopeName === '命宫' && 'is-scope-ming', status && `is-${status}`,
  ].filter(Boolean).join(' ');
  return <button type="button" data-pos={index} className={classes} aria-label={`${name} ${heavenlyStem}${earthlyBranch}`}
    aria-pressed={status === 'selected'} onClick={onSelect}>
    <span className="ziwei-palace-top grid min-w-0 gap-0.5">
      {majorStars?.length ? <span className="ziwei-star-row is-major-row flex min-w-0 flex-wrap items-baseline gap-x-1 gap-y-0.5">
        <StarList stars={majorStars} kind="major" self={self} scope={scope} prefix={prefix} />
      </span> : <span className="ziwei-empty-major text-muted-foreground">无主星</span>}
    </span>
    <span className="ziwei-palace-mid grid min-w-0 gap-0.5">
      {([
        ['is-minor', 'minor', minorStars, self, scope], ['is-scope-stars', 'minor', scopeStars],
        ...(!simple ? [['is-adj', 'adj', adjectiveStars?.slice(0, 5)]] as const : []),
      ] as const).map(([className, kind, stars, self, scope]) => !!stars?.length &&
        <span key={className} className={`ziwei-star-row ${className} flex min-w-0 flex-wrap items-baseline gap-x-1 gap-y-0.5`}>
          <StarList stars={stars} kind={kind} self={self} scope={scope} prefix={prefix} />
        </span>)}
    </span>
    <span className="ziwei-palace-foot mt-auto flex flex-wrap items-end justify-between gap-0.5 border-t border-border pt-0.5">
      <span className="ziwei-palace-foot-left grid min-w-0 gap-0.5">
        <span className="ziwei-palace-foot-gzrow flex min-w-0 flex-wrap items-baseline gap-x-1 gap-y-0.5">
          <span className="ziwei-palace-gz font-bold text-foreground">{heavenlyStem}{earthlyBranch}</span>
          {!simple && changsheng12 && <span className="ziwei-palace-changsheng text-muted-foreground @max-[520px]:hidden">{changsheng12}</span>}
          {!simple && boshi12 && <span className="ziwei-palace-boshi text-muted-foreground @max-[520px]:hidden">{boshi12}</span>}
        </span>
        {range?.length === 2 && <span className="ziwei-palace-decadal text-muted-foreground">{range.join('-')}</span>}
      </span>
      <span className="ziwei-palace-foot-right flex min-w-0 flex-wrap items-baseline gap-x-1 gap-y-0.5">
        {scopeName && <span className={`ziwei-scope-palace-badge${scopeName === '命宫' ? ' is-scope-ming' : ''} rounded bg-ring-soft px-0.5 font-semibold text-primary-strong`}>{prefix}·{scopeName}</span>}
        <strong className={isMing || isBodyPalace ? 'rounded bg-ring-soft px-0.5 text-primary-strong' : 'font-bold text-foreground'}>{name}</strong>
        {isBodyPalace && <span className="rounded bg-ring-soft px-0.5 font-semibold text-primary-strong">身</span>}
        {!isMing && !isBodyPalace && isOriginalPalace && <span className="rounded bg-ring-soft px-0.5 font-semibold text-primary-strong">因</span>}
      </span>
    </span>
  </button>;
}

export function ZiweiPalaceDetail({ palace, layer, prefix, layerTitle, opposite, trines, scope, ageRangeLabel, onSelect }: {
  palace: ZiweiPalace; layer?: ZiweiScopeLayer; prefix: string; layerTitle: string;
  opposite?: string; trines: string; scope: ScopeMutagens; ageRangeLabel?: string; onSelect: (index: number) => void;
}) {
  const self = collectSelfMutagens(palace);
  const scopeName = layer?.palaceNames?.[palace.index];
  const layerStars = layer?.stars?.[palace.index] ?? [];
  const groups: Array<{ label: string; kind: StarKind; stars: ZiweiStar[] }> = [
    { label: '主星', kind: 'major', stars: palace.majorStars ?? [] },
    { label: '辅星', kind: 'minor', stars: palace.minorStars ?? [] },
    { label: '杂曜', kind: 'adj', stars: palace.adjectiveStars ?? [] },
  ];
  if (layerStars.length) groups.push({ label: `${prefix}曜`, kind: 'minor', stars: layerStars });

  const meta = [
    palace.changsheng12 && `长生·${palace.changsheng12}`, palace.boshi12 && `博士·${palace.boshi12}`,
    palace.jiangqian12 && `将前·${palace.jiangqian12}`, palace.suiqian12 && `岁前·${palace.suiqian12}`,
  ].filter((text): text is string => Boolean(text));

  return <div className="ziwei-detail-card grid gap-2 rounded-lg border border-border bg-muted p-3 text-sm" aria-label="当前选中宫位详情">
    <div className="ziwei-detail-head flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
      <strong className="ziwei-detail-title">
        {palace.name}{scopeName && `（${layerTitle}·${scopeName}）`} · {palace.heavenlyStem}{palace.earthlyBranch}
        {ageRangeLabel && `（${ageRangeLabel}）`}
      </strong>
      <span className="ziwei-detail-sub text-muted-foreground">对宫 {opposite ?? '—'} · 三方 {trines || '—'}</span>
    </div>
    <KvGrid className="ziwei-detail-groups grid gap-2" rowClassName="grid grid-cols-[auto_1fr] gap-2"
      labelClassName="ziwei-detail-label" valueClassName="ziwei-detail-stars m-0 flex flex-wrap gap-1"
      facts={groups.map(({ label, stars, kind }) => ({ label, value: stars.length
        ? <StarList stars={stars} kind={kind} self={self} scope={scope} prefix={prefix} clickable /> : '无' }))} />
    {(meta.length > 0 || !!palace.ages?.length) && <BadgeList
      tags={[...meta, ...(palace.ages?.length ? [`小限虚岁：${palace.ages.slice(0, 8).join(' · ')}`] : [])]} />}
    {!!palace.flyingTransformations?.length && <div className="ziwei-detail-fly grid gap-1">
      <TermTrigger label="宫干四化飞星" query="四化" className="ziwei-detail-label font-bold text-muted-foreground" fallback={{ category: '紫微' }} />
      <div className="ziwei-fly-list flex flex-wrap gap-1">
        {palace.flyingTransformations.map((entry, index) => {
          const isSelf = entry.targetIndex === palace.index || entry.relation === 'self';
          return <button key={index} type="button" className={`ziwei-fly-item${isSelf ? ' is-self' : ''} cursor-pointer rounded-md border border-border bg-muted px-1.5 py-1 text-xs hover:bg-hover aria-disabled:cursor-default data-[mutagen=禄]:text-(--wuxing-mu) data-[mutagen=权]:text-(--wuxing-huo) data-[mutagen=科]:text-(--wuxing-shui) data-[mutagen=忌]:text-(--wuxing-tu)`}
            data-mutagen={entry.mutagen} title={isSelf ? '本宫自化' : `点击跳至${entry.targetName}查看三方四正`}
            aria-disabled={isSelf} onClick={() => { if (!isSelf) onSelect(entry.targetIndex); }}>
            {entry.star}化{entry.mutagen} → {isSelf ? '自化' : `${entry.targetName}(${entry.targetBranch})`}
          </button>;
        })}
      </div>
    </div>}
  </div>;
}
