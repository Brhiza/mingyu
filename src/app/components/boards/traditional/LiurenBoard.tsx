import { lazy, Suspense } from 'react';
import { isNoblemanReversed } from '../../../../systems/nobleman-direction';
import { noblemanBasisText } from '../../../../systems/nobleman-prompt';
import { cn } from '../../../../lib/utils';
import { getSixRelative } from '../../../../systems/ganzhi-foundation';
import { useShenshaSortMode } from '../../../hooks/useWorkspacePreferences';
import type { MethodData } from '../shared/method-types';
import { BadgeList, DataTable, DetailList, DetailSections } from '../shared/BoardLayout';
import { BoardHeader, BoardMetaGrid, BoardSection } from '../shared/BoardShell';
import { BoardModalTrigger, TermChipsBar, TermTrigger } from '../shared/BoardPrimitives';
import { sortShenshaItems } from '../shared/shensha-sort';
import { asRecord, asString, strings, type BoardComponentProps } from '../shared/types';
import { getWuxing } from '../shared/wuxing';
import { TraditionalBoardShell, typedTraditionalChart, type SingleMethodData } from './TraditionalBoardShell';

const BifaDetails = lazy(() => import('./LiurenBifaDetails'));

type DaLiurenData = SingleMethodData<'liuren'>;
type JinkoujueData = SingleMethodData<'jinkoujue'>;

interface FocusItem {
  level?: string;
  target?: string;
  role?: string;
  evidence?: readonly string[];
}

const ring = [
  ['巳', 1, 1], ['午', 2, 1], ['未', 3, 1], ['申', 4, 1], ['酉', 4, 2], ['戌', 4, 3],
  ['亥', 4, 4], ['子', 3, 4], ['丑', 2, 4], ['寅', 1, 4], ['卯', 1, 3], ['辰', 1, 2],
] as const;

const formatGanzhi = (gz?: { year?: string; month?: string; day?: string; hour?: string }) => ([
  ['年', gz?.year], ['月', gz?.month], ['日', gz?.day], ['时', gz?.hour],
] as const).flatMap(([unit, value]) => asString(value) ? [`${asString(value)}${unit}`] : []).join(' ');

function focusItems(items: readonly FocusItem[]) {
  return items.map((item) => ({
    title: [asString(item?.level), asString(item?.target), asString(item?.role)].filter(Boolean).join(' · '),
    tone: item?.level === '主证' ? 'good' as const : undefined, description: strings(item?.evidence).join('；'),
  }));
}

function DaLiurenChart({ data }: { data: DaLiurenData }) {
  const shenshaSortMode = useShenshaSortMode();
  const gz = data?.ganzhi;
  const day = asString(gz?.day);
  const plate = Array.isArray(data?.heavenlyPlate) ? data.heavenlyPlate : [];
  const lessons = Array.isArray(data?.fourLessons) ? data.fourLessons : [];
  const transmissions = Array.isArray(data?.threeTransmissions) ? data.threeTransmissions : [];
  if (!plate.length && !lessons.length && !transmissions.length) return null;
  const plateXunByBranch = new Map(plate.flatMap((entry) => {
    const b = asString(entry?.branch);
    const s = asString(asRecord(entry)?.xunStem);
    return b && s ? [[b, s] as const] : [];
  }));
  const month = asString(data?.monthLeader);
  const hour = asString(data?.divinationBranch);
  const noble = asString(data?.noblemanBranch);
  const ground = asString(data?.noblemanGroundBranch);
  const voids = strings(data?.xunKong);
  const formation = strings(data?.guaTi);
  const shenSha = sortShenshaItems(strings(data?.shenShaSummary), {
    getLabel: (label) => label,
    mode: shenshaSortMode,
  });
  const rawLessons = data?.evidenceAnalysis?.lessons;
  const sources = (Array.isArray(rawLessons) ? rawLessons : []).filter((item) => item?.isInitialSource === true);
  const focus = Array.isArray(data?.focusEvidence) ? data.focusEvidence : [];
  const facts = Array.isArray(data?.guaTiFacts) ? data.guaTiFacts : [];
  const gods = Object.entries(asRecord(data?.tianJiangProps) ?? {});
  const summary = asString(data?.transmissionSummary);
  const adjudication = data?.ordinaryTransmissionAdjudication;
  const rawAdjudication = asRecord(adjudication);
  const classicalRules = Array.isArray(data?.classicalRules) ? data.classicalRules : [];
  const extra: Array<[string, string | undefined]> = [
    ['起贵与涉害', noblemanBasisText(data, data.dayNightRule, data.shehaiMode ?? 'depth')],
    ['应期与旺衰线索', strings(data?.timingEvidence).join(' · ')],
    ['宗门取传裁决', asString(adjudication?.summary) ?? [asString(rawAdjudication?.verdict), asString(rawAdjudication?.reason)].filter(Boolean).join(' · ')],
    ['传统法则提示', classicalRules.map((item) => {
      const rec = asRecord(item);
      return asString(rec?.summary) ?? asString(rec?.title) ?? asString(rec?.name);
    }).filter(Boolean).join('；')],
  ];
  const column = 'grid min-w-0 content-start justify-items-center gap-0.5 rounded border border-border bg-muted p-1 text-center text-xs wrap-anywhere @max-[480px]:gap-0 @max-[480px]:p-1 @max-[480px]:text-[11px]';
  return <>
    <BoardHeader title="大六壬课式" subtitle={formatGanzhi(gz)} badges={[
      { text: asString(data.dayNight) ?? '' }, { text: asString(data.transmissionRule) ?? '', tone: 'accent' },
      { text: asString(data.transmissionPattern) ?? '', tone: 'good' }, { text: month && hour ? `月将${month}加${hour}` : '' },
    ]} />
    <BoardMetaGrid items={[
      ['日干寄宫', asString(data.dayStemResidence)], ['贵人', noble && ground ? `${noble}（临地盘${ground}）·天将${isNoblemanReversed(ground) ? '逆行' : '顺行'}` : noble],
      ['旬空', voids.join('、') || '无'], ['课体', (formation.length ? formation : strings(data.patternTags).slice(0, 4)).join('、')],
    ]} />
    <div className="lr-script-panel grid gap-3 @[540px]:grid-cols-2 @max-[480px]:gap-2">
      {!!plate.length && <div className="lr-script-plate grid grid-cols-4 grid-rows-4 gap-1" aria-label="大六壬天地盘十二宫">
        {ring.map(([branch, col, row]) => {
          const item = plate.find((entry) => entry.under === branch);
          const heaven = asString(item?.branch) ?? '—';
          const god = asString(item?.god);
          const stage = asString(transmissions.find((entry) => entry.branch === heaven)?.stage);
          return <div key={branch} style={{ gridColumn: col, gridRow: row }} className={cn(column, 'relative',
            (branch === hour || heaven === month || heaven === noble) && 'border-primary/50 bg-ring-soft',
            asRecord(item)?.isVoid === true && 'border-dashed', stage && 'ring-1 ring-primary/40')}>
            {god ? <TermTrigger label={god} query={god} fallback={{ category: '六壬' }} /> : <span>·</span>}
            <strong className="font-serif text-base @max-[480px]:text-sm" data-wuxing={getWuxing(heaven)}>{asString(asRecord(item)?.xunStem) ?? ''}{heaven}</strong>
            <small className="text-muted-foreground">{branch}</small>{stage && <em className="text-primary-strong">{stage.replace('传', '')}</em>}
          </div>;
        })}
        <div className="col-start-2 col-end-4 row-start-2 row-end-4 grid content-center gap-1 rounded border border-border bg-muted p-2 text-center text-xs @max-[480px]:p-1.5 @max-[480px]:text-[11px]">
          <span>天地盘</span><strong>{day}日 {asString(gz?.hour)}时</strong>
          {month && hour && <span>月将{month}加{hour} · {asString(data.dayNight) ?? '时段未知'}</span>}
          <small>{noble ? `贵人${noble}` : '贵人未标'}{ground && `临${ground}`} · {voids.length ? `空${voids.join('')}` : '无空'}</small>
        </div>
      </div>}
      <div className="grid content-start gap-2 @max-[480px]:gap-1.5">
        {!!lessons.length && <BoardSection title="四课"><div className="lr-lessons-cols grid grid-cols-4 gap-1">
          {lessons.map((lesson, index) => {
            const name = asString(lesson.name) ?? '课';
            const source = sources.some((item) => item.name === name);
            return <div key={index} className={cn(column, source && 'border-primary bg-ring-soft')}>
              <span>{asString(lesson.god) ?? '—'}</span><strong className="font-serif text-lg @max-[480px]:text-base">{asString(lesson.upper) ?? '—'}</strong>
              <b>{asString(lesson.lower) ?? '—'}</b><small>{name}{source && '·源'}</small>
              <small>{[asString(lesson.relation), asString(lesson.note)].filter(Boolean).join(' · ')}</small>
            </div>;
          })}
        </div></BoardSection>}
        {!!transmissions.length && <BoardSection title="三传"><div className="lr-trans-cols grid grid-cols-3 gap-1">
          {transmissions.map((item, index) => {
            const branch = asString(item.branch) ?? '—';
            const element = getWuxing(asString(item.wuxing));
            const relative = getSixRelative(getWuxing(day?.[0]), element ?? getWuxing(branch));
            const stem = asString(asRecord(item)?.xunStem) ?? plateXunByBranch.get(branch) ?? '';
            return <div key={index} className={cn(column, item.isVoid === true && 'border-dashed')}>
              <span>{asString(item.god) ?? '—'}</span><strong className="font-serif text-lg @max-[480px]:text-base" data-wuxing={element}>{stem}{branch}</strong>
              <small>{[asString(item.stage) ?? '传', relative, item.isVoid === true && '空'].filter(Boolean).join('·')}</small>
              <small>{[asString(item.relation), element, asString(item.seasonState), asString(item.dayRelation)].filter(Boolean).join(' · ')}</small>
            </div>;
          })}
        </div></BoardSection>}
      </div>
    </div>
    {!!shenSha.length && <BoardSection title={`神煞摘要（${shenSha.length}项）`}>
      <TermChipsBar items={shenSha.map((label) => ({ label, query: label.split(/[：:（(]/u)[0]?.trim() || label }))} category="神煞" />
    </BoardSection>}
    {plate.length === 12 && lessons.length === 4 && transmissions.length === 3 && (
      <BoardModalTrigger label="查《毕法赋》盘内条件" title="《六壬大全》卷九、十 · 毕法选条"
        renderContent={() => <Suspense fallback={<p>正在核对课传…</p>}><BifaDetails data={data} /></Suspense>} />
    )}
    {(summary || focus.length || facts.length || gods.length || extra.some(([, value]) => value)) ? <BoardModalTrigger
      label="取传依据与课体详析" title="大六壬取传依据与课体详析" badge={focus.length + facts.length ? `${focus.length + facts.length}项` : undefined}
      renderContent={() => <>
        {summary && <p className="wb-note-box">{summary}</p>}
        <DetailSections groups={[
          ['主辅传课线索', focusItems(focus)],
          ['课体与典籍依据', facts.map((item) => {
            const source = asString(item.sourceTitle)?.replace(/[《》]/g, '');
            const quote = asString(item.sourceQuote);
            return { title: [asString(item.name) ?? '课体', asString(item.category)].filter(Boolean).join(' · '),
              description: strings(item.matchedConditions).join('；'),
              quote: item.sourceQuoteType !== 'pending' && [source && `《${source}》`, quote && (item.sourceQuoteType === 'paraphrase'
                ? `规则口径释义（非原典直引）：${quote}` : `原典：「${quote}」`)].filter(Boolean).join(' · ') };
          })],
          ['三传乘将神性', gods.flatMap(([name, raw]) => {
            const god = asRecord(raw);
            return god ? [{ title: `${name}（${asString(god.wuxing) ?? ''}${asString(god.yinYang) ?? ''} · ${asString(god.category) ?? ''}）`,
              description: asString(god.description) }] : [];
          })],
        ]} />
        <BoardMetaGrid items={extra} />
      </>} /> : null}
  </>;
}

const positions = [['人元', 'renYuan'], ['贵神', 'guiShen'], ['将神', 'jiangShen'], ['地分', 'diFen']] as const;
const relationNames = [['贵→将', 'guiToJiang'], ['贵→人', 'guiToRen'], ['人→将', 'renToJiang'],
  ['将→地', 'jiangToDi'], ['人→地', 'renToDi'], ['贵→地', 'guiToDi']] as const;

function JinkoujueChart({ data }: { data: JinkoujueData }) {
  const set = data?.positions;
  if (!set) return null;
  const use = data?.yinYangUse;
  const calculation = data?.calculation;
  const fourVoid = data?.evidenceAnalysis?.fourGreatVoid;
  const month = asString(data?.monthLeader);
  const hour = asString(data?.divinationBranch);
  const relations = data?.relations;
  const movements = Array.isArray(data?.movements) ? data.movements : [];
  const focus = Array.isArray(data?.focusEvidence) ? data.focusEvidence : [];
  const main = asString(data?.mainLine);
  const rules: Array<[string, string | undefined]> = [
    ['起贵规则', noblemanBasisText(data, calculation?.dayNightRule)],
    ['遁干 / 贵神规则', [asString(calculation?.yuanDunRule), asString(calculation?.noblemanDirection)].filter(Boolean).join(' · ')],
    ['排课口径', asString(use?.rule)], ['比和合断诗诀', asString(data?.bihePoem)],
  ];
  const rows = positions.flatMap(([label, key]) => {
    const pos = set[key];
    if (!pos) return [];
    const name = asString(pos.name) ?? label;
    return [{ pos, name, used: name === use?.usePosition, void: pos.isVoid === true }];
  });
  return <>
    <BoardHeader title="金口诀四位盘" subtitle={formatGanzhi(data?.ganzhi)} badges={[
      { text: asString(data?.methodLabel) ?? '' }, { text: asString(data?.dayNight) ?? '' }, { text: asString(use?.pattern) ?? '', tone: 'accent' },
      { text: use?.usePosition ? `用${asString(use.usePosition)}${use.isVoid === true ? '（空）' : ''}` : '', tone: use?.isVoid === true ? 'warn' : 'good' },
    ]} />
    <BoardMetaGrid items={[
      ['月将', month && hour ? `${month}加${hour}` : month], ['贵人', [asString(data?.noblemanBranch), asString(calculation?.noblemanDirection)].filter(Boolean).join('·')],
      ['地分', asString(data?.diFenBranch)], ['旬空', strings(data?.xunKong).join('、') || '无'],
      ['四大空亡', fourVoid?.voidElement
        ? `${fourVoid.voidElement}空 · ${fourVoid.positions.filter(p => p.isVoid).map(p => p.name).join('、') || '四位未涉'}`
        : fourVoid ? '本旬无四大空亡' : undefined],
    ]} />
    <div className="ws-scroll-fade-x ws-scroll-fade-sm overflow-x-auto overscroll-x-contain">
      <DataTable aria-label="金口诀四位盘" className="jk-matrix w-full text-left text-xs @max-[480px]:text-[11px]" rows={rows}
        rowClassName={(row) => cn('border-b border-border', row.used && 'bg-ring-soft')} columns={[
          { id: 'role', heading: '四位', rowHeader: true, cell: ({ name, used, void: empty }) => `${name}${used ? ' · 用' : ''}${empty ? ' · 空' : ''}` },
          { id: 'ganzhi', heading: '干支', cell: ({ pos }) => <>
            <strong className="font-serif text-base @max-[480px]:text-sm" data-wuxing={asString(pos.element)}>
              {pos.elementBasis === '人元干' ? asString(pos.stem) : [asString(pos.stem), asString(pos.branch)].join('') || '—'}</strong>
            <small className="block text-[10px] font-normal text-muted-foreground @[421px]:hidden">
              {[asString(pos.element), asString(pos.yinYang)].filter(Boolean).join('')}
            </small>
          </> },
          { id: 'god', heading: '神将', cell: ({ pos }) => asString(pos.god) ? <>
            乘{asString(pos.god)}
            <small className="block text-[10px] text-muted-foreground">本属{pos.branch}{pos.element}
              {pos.stem && pos.stemElement && ` · 遁干${pos.stem}${pos.stemElement}`}</small>
          </> : asString(asRecord(pos)?.role) ?? '—' },
          { id: 'element', heading: '五行', headerClassName: '@max-[420px]:hidden', className: '@max-[420px]:hidden', cell: ({ pos }) => [asString(pos.element), asString(pos.yinYang)].filter(Boolean).join(' · ') },
          { id: 'state', heading: '旺衰', cell: ({ pos, void: empty }) => [asString(pos.seasonState), empty && '旬空',
            strings(pos.support).length && `助：${strings(pos.support).join('/')}`,
            strings(pos.constraints).length && `制：${strings(pos.constraints).join('/')}`].filter(Boolean).join(' · ') },
        ]} />
    </div>
    {!!movements.length && <BoardSection title="五动三动"><BadgeList tagClassName="wb-badge-accent"
      tags={movements.map((item) => ({ text: `${[asString(item.category), asString(item.name)].filter(Boolean).join('·')}（${[item.from, item.relation, item.to].map(asString).join('')}）` }))} />
    </BoardSection>}
    <BoardMetaGrid items={relationNames.map(([label, key]) => [label, asString(relations?.[key])])} />
    {(main || focus.length || rules.some(([, value]) => value)) ? <BoardModalTrigger label="排课口径与断法线索" title="金口诀排课口径与断法线索"
      badge={focus.length ? `${focus.length}项` : undefined} renderContent={() => <>
        {main && <p className="wb-note-box">{main}</p>}<DetailList items={focusItems(focus)} /><BoardMetaGrid items={rules} />
      </>} /> : null}
  </>;
}

const charts = {
  liuren: typedTraditionalChart<'liuren'>('大六壬课式', DaLiurenChart),
  jinkoujue: typedTraditionalChart<'jinkoujue'>('金口诀四位盘', JinkoujueChart),
};
export function LiurenBoard({ method, data }: BoardComponentProps) {
  return <TraditionalBoardShell method={method} data={data} charts={charts} />;
}
