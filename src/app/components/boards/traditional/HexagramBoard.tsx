import { Fragment } from 'react';
import { getHexagramNajiaStems, getMonthBreakBranch } from '../../../../systems/liuyao/hexagram';
import { calculateLiuyaoShensha, formatLiuyaoShenshaSummary } from '../../../../systems/liuyao/shensha';
import { cn } from '../../../../lib/utils';
import type { MethodData } from '../shared/method-types';
import { BadgeList, DataTable, DetailList, TagList } from '../shared/BoardLayout';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardMetaGrid } from '../shared/BoardShell';
import { BoardModalTrigger, MobileDetailSheet, useDetailSelection, TermTrigger } from '../shared/BoardPrimitives';
import { formatGanzhi, asArray, asNumber, asRecord, asString, strings, records, type BoardComponentProps } from '../shared/types';
import { trigramName, TRIGRAM_LINES, YaoBars } from './HexagramSvg';
import { TraditionalBoardShell, typedTraditionalChart, type SingleMethodData } from './TraditionalBoardShell';

type LiuyaoSingle = SingleMethodData<'liuyao'>;
type LiuyaoYao = LiuyaoSingle['yaosDetail'][number];
type LiuyaoEvidence = NonNullable<LiuyaoSingle['evidenceAnalysis']>;
type MeihuaSingle = SingleMethodData<'meihua'>;

interface HexagramSummary {
  name?: string;
  upper?: string;
  lower?: string;
}

interface HexagramTrigramSummary {
  name?: string;
  element?: string;
}

const positions = ['初爻', '二爻', '三爻', '四爻', '五爻', '上爻'];
const positionName = (pos: number) => positions[pos - 1] ?? `第${pos}爻`;
const getTrigrams = (lines: boolean[]) => ({ lower: trigramName(lines, 0), upper: trigramName(lines, 3) });
const getStems = (lines: boolean[]) => {
  const { lower, upper } = getTrigrams(lines);
  return getHexagramNajiaStems(lower, upper);
};
const evidenceText = (item: unknown) => asString(asRecord(item)?.promptText) ?? asString(item);

function YaoLine({ yang, moving, className }: { yang: boolean; moving?: boolean; className?: string }) {
  return <svg className={cn('hx-yao-svg block w-[104px] max-w-full shrink-0', moving && 'hx-moving-yao', className)}
    viewBox="0 0 120 14" width={120} height={14} role="img" aria-label={yang ? '阳爻' : '阴爻'}>
    <YaoBars yang={yang} y={2} variant="hexagram" className={moving ? 'fill-primary' : 'fill-current'} />
  </svg>;
}

function HexagramCard({ label, hex, ti, yong, moving, movingPositions, worldPos, responsePos, lowerRole, upperRole, relation }: {
  label: string; hex?: HexagramSummary | null; ti?: HexagramTrigramSummary | null; yong?: HexagramTrigramSummary | null;
  moving?: number; movingPositions?: readonly number[]; worldPos?: number; responsePos?: number;
  lowerRole?: string; upperRole?: string; relation?: string;
}) {
  const name = asString(hex?.name);
  if (!name) return null;
  const upper = asString(hex?.upper);
  const lower = asString(hex?.lower);
  const fallback = TRIGRAM_LINES.get('乾')!;
  const lines = [...(TRIGRAM_LINES.get(lower ?? '') ?? fallback), ...(TRIGRAM_LINES.get(upper ?? '') ?? fallback)].reverse();
  const tiName = asString(ti?.name);
  const yongName = asString(yong?.name);
  return <article className="hx-mh-card flex h-full flex-col gap-1.5 rounded-lg border border-border bg-muted p-2 text-xs max-[679px]:gap-1 max-[679px]:p-1.5 max-[679px]:text-[11px]">
    <div className="grid content-start gap-1 max-[679px]:gap-0.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-1 gap-y-0 leading-tight"><strong className="max-[679px]:text-[10px] max-[679px]:font-medium max-[679px]:text-muted-foreground">{label}</strong>
        <TermTrigger label={name} query={name} className="max-[679px]:px-0.5 max-[679px]:py-0 max-[679px]:text-[11.5px] max-[679px]:font-semibold" fallback={{ preferHexagram: true }} /></div>
      <small className="leading-tight text-muted-foreground max-[679px]:text-[10px]">{(upper || lower) && `上${upper ?? ''}下${lower ?? ''}`}{relation && ` · ${relation}`}</small>
    </div>
    <div className="mt-auto grid gap-1.5 max-[679px]:gap-1">
      {tiName && yongName && <BadgeList className="max-[679px]:gap-0.5" tagClassName="max-[679px]:px-1 max-[679px]:py-0 max-[679px]:text-[10px]/[1.35]" tags={[
        { text: `体:${tiName}${asString(ti?.element) ?? ''}`, className: 'wb-badge-good' },
        { text: `用:${yongName}${asString(yong?.element) ?? ''}`, className: 'wb-badge-accent' },
      ]} />}
      <div className="mx-auto grid w-full max-w-40 gap-1 max-[679px]:max-w-none max-[679px]:gap-0.5">{lines.map((yang, index) => {
        const pos = 6 - index;
        const isMoving = pos === moving || Boolean(movingPositions?.includes(pos));
        const role = pos === 2 && lowerRole ? lowerRole
          : pos === 5 && upperRole ? upperRole
          : pos === worldPos ? '世'
          : pos === responsePos ? '应'
          : undefined;
        return <Fragment key={pos}>
          {pos === 3 && <div className="my-0.5 border-t border-border max-[679px]:my-px" aria-hidden="true" />}
          <div className="grid h-4 grid-cols-[1em_minmax(0,1fr)_2.15em] items-center gap-1 max-[679px]:h-3.5 max-[679px]:grid-cols-[0.95em_minmax(0,1fr)_1.9em] max-[679px]:gap-0.5">
            <small className="text-center leading-none max-[679px]:text-[10px]">{positionName(pos)[0]}</small>
            <YaoLine yang={yang} moving={isMoving} className="w-full max-[679px]:h-[9px]" />
            <small className="inline-flex items-center whitespace-nowrap leading-none text-primary-strong max-[679px]:text-[10px]">{role}{isMoving && <span aria-label="动爻">{yang ? '○' : '×'}</span>}</small>
          </div>
        </Fragment>;
      })}</div>
    </div>
  </article>;
}

const yaoFlags = [
  ['isWorld', '世', 'accent'], ['isResponse', '应', 'neutral'], ['isVoid', '旬空', 'warn'],
  ['isMonthBreak', '月破', 'warn'], ['isDayBreak', '日破', 'warn'], ['isHiddenMove', '暗动', 'accent'], ['isLiuhe', '合', 'good'],
] as const;

function yaoTags(yao: LiuyaoYao) {
  return yaoFlags.flatMap(([key, text, tone]) => yao[key] === true ? [{ key, text, className: `wb-badge-${tone}` }] : []);
}

function LiuyaoDetail({ yao, pos, fact, symbol, stem, changedStem }: {
  yao: LiuyaoYao; pos: number;
  fact?: NonNullable<LiuyaoEvidence['lineFacts']>[number];
  symbol?: NonNullable<LiuyaoEvidence['traditionalSymbols']>[number];
  stem: string; changedStem: string;
}) {
  const changed = yao.changedYao;
  return <div className="hx-detail-card">
    <strong>{positionName(pos)} · {asString(yao.sixRelative)} {stem}{asString(yao.najiaDizhi)}{asString(yao.wuxing)}（{asString(yao.sixGod)}）</strong>
    <BadgeList tags={[
      ...yaoTags(yao), ...(yao.isChanging === true ? [{ text: asString(yao.changeType) ?? '动爻', className: 'wb-badge-warn' }] : []),
      ...strings(fact?.support).map((text) => ({ text: `助：${text}`, className: 'wb-badge-good' })),
      ...strings(fact?.constraints).map((text) => ({ text: `制：${text}`, className: 'wb-badge-warn' })),
    ]} />
    <BoardMetaGrid items={[
      ['月令旺衰', asString(yao.seasonState)],
      ['十二长生', ([['本卦', yao.shiErGong], ['日辰', yao.dayLifeStage], ['变爻', yao.changedLifeStage]] as const)
        .flatMap(([label, value]) => asString(value) ? [label + asString(value)] : []).join(' · ')],
      ['化出之爻', changed ? [asString(changed.liuqin), changedStem + [changed.dizhi, changed.wuxing].map(asString).join(''),
        asString(yao.changeDirection), ...strings(yao.changeRelations)].filter(Boolean).join(' · ') : undefined],
      ['动爻墓绝', (Array.isArray(yao.movingLifeStages) ? yao.movingLifeStages : []).map((item) =>
        `第${asNumber(item?.position) ?? '?'}爻${asString(item?.branch) ?? ''}${asString(item?.stage) ?? ''}`).join(' · ')],
      ['合冲刑害', [yao.isLiuhe === true && `六合(${asString(yao.liuhePartner) ?? ''})`, yao.isDayClash === true && '日冲',
        yao.isLiuhai === true && '六害', yao.isSanxing === true && `三刑(${asString(yao.sanxingType) ?? ''})`, yao.isRuMu === true && '入墓'].filter(Boolean).join(' · ')],
      ['六亲传统取象', asString(symbol?.originalText)],
    ]} />
  </div>;
}

function sanhe(raw: unknown) {
  const item = asRecord(raw);
  if (!item) return undefined;
  const group = asString(item.group) ?? asString(item.element);
  const members = strings(item.members).join('');
  return asString(item.description) ?? asString(item.summary) ?? (members && group ? `${members}（${group}）` : members || group);
}

function LiuyaoChart({ data }: { data: LiuyaoSingle }) {
  const [density] = useBoardDensity();
  const simple = density === 'simple';
  const { selected: selection, select, open, close } = useDetailSelection<number>();
  const raw = Array.isArray(data?.yaosDetail) ? data.yaosDetail : [];
  if (!raw.length) return null;
  const yaos = [...raw].sort((a, b) => (asNumber(a?.position) ?? 0) - (asNumber(b?.position) ?? 0));
  const original = asString(data?.originalName) ?? '本卦';
  const changedName = asString(data?.changedName);
  const changed = Boolean(changedName && changedName !== original);
  const mutual = asString(data?.interName);
  const lines = yaos.map((yao) => yao.yaoType === '阳');
  const transformed = yaos.map((yao, index) => yao.isChanging === true ? !lines[index] : lines[index]);
  const mainStems = getStems(lines);
  const changedStems = getStems(transformed);
  const mainTrigrams = getTrigrams(lines);
  const changedTrigrams = getTrigrams(transformed);
  const current = raw.find((yao) => asNumber(yao.position) === selection) ?? raw.find((yao) => yao.isWorld === true) ?? yaos[0];
  const active = asNumber(current.position) ?? 0;
  const palace = data?.palace;
  const gz = data?.ganzhi;
  const monthGanzhi = asString(gz?.month);
  const dayGanzhi = asString(gz?.day);
  const month = monthGanzhi?.[1];
  const monthBreak = getMonthBreakBranch(monthGanzhi);
  const shenshaSummary = !simple && dayGanzhi
    ? formatLiuyaoShenshaSummary(calculateLiuyaoShensha({
      ganzhi: { month: monthGanzhi ?? '', day: dayGanzhi },
      yaosDetail: yaos.map((yao) => ({
        position: asNumber(yao.position) ?? 0,
        sixRelative: asString(yao.sixRelative) ?? '',
        najiaDizhi: asString(yao.najiaDizhi) ?? '',
      })),
    }))
    : '';
  const voids = strings(data?.voidBranches);
  const spirit = data?.guaShen;
  const spiritPos = asNumber(spirit?.position);
  const evidence = data?.evidenceAnalysis;
  const candidates = Array.isArray(evidence?.candidates) ? evidence.candidates : [];
  const hidden = Array.isArray(data?.hiddenSpirits) ? data.hiddenSpirits : [];
  const rawData = data as Record<string, unknown>;
  const source = asString(evidence?.generationFact?.methodLabel) ?? asString(asRecord(rawData.generation)?.method);
  const originalText = asString(asRecord(rawData.originalHexagram)?.guaCi) ?? asString(rawData.guaCi);
  const changedText = asString(asRecord(rawData.changedHexagram)?.guaCi);
  const relations = data?.hexagramRelations;
  const evidencePairs: [string, string | undefined][] = [
    ['用神取法线索', evidenceText(evidence?.selectionFact)], ['月日衰旺线索', evidenceText(evidence?.timingSummaryFact)],
    ['旺相休囚详察', asArray(evidence?.timingFacts).map(evidenceText).filter(Boolean).join('；')],
    ['反证与牵制因素', asArray(evidence?.counterEvidenceFacts).map(evidenceText).filter(Boolean).join('；')],
  ];
  const stem = (pos: number, other = false) => lines.length < 6 ? '' : (other ? changedStems : mainStems)[pos <= 3 ? 'inner' : 'outer'];
  const term = (value?: string, hex = false) => value
    ? <TermTrigger label={value} query={value} className={hex ? undefined : 'relative z-10'} fallback={hex ? { preferHexagram: true } : { category: '六爻' }} /> : '—';
  const movingPositions = yaos
    .filter((yao) => yao.isChanging === true)
    .map((yao) => asNumber(yao.position))
    .filter((pos): pos is number => pos !== undefined);
  const worldPos = asNumber(yaos.find((yao) => yao.isWorld === true)?.position);
  const responsePos = asNumber(yaos.find((yao) => yao.isResponse === true)?.position);
  const lyCards = [
    <HexagramCard key="main" label="本卦 · 主" hex={{ name: original, ...mainTrigrams }}
      movingPositions={movingPositions} worldPos={worldPos} responsePos={responsePos} />,
    ...(!simple && mutual && lines.length === 6
      ? [<HexagramCard key="inter" label="互卦 · 中" hex={{ name: mutual, ...getTrigrams([...lines.slice(1, 4), ...lines.slice(2, 5)]) }} />]
      : []),
    ...(changed
      ? [<HexagramCard key="changed" label="变卦 · 变" hex={{ name: changedName, ...changedTrigrams }} movingPositions={movingPositions} />]
      : []),
  ];
  const changedColumns = changed ? [{
    id: 'changed',
    heading: `变卦 · ${changedName}`,
    headerClassName: 'w-[136px] max-[679px]:w-[104px] text-center',
    className: 'w-[136px] max-[679px]:w-[104px] align-top text-center',
    cell: (yao: LiuyaoYao) => {
      const alt = yao.changedYao;
      const moving = yao.isChanging === true;
      const yang = yao.yaoType === '阳';
      const labels = strings(yao.changeRelations);
      return <div className="grid w-full justify-items-center gap-0.5 p-0.5 text-center">
        <span className="flex h-5 w-full items-center justify-center max-[679px]:h-3.5">
          <YaoLine yang={moving ? !yang : yang} moving={moving} className="max-[679px]:w-[70px] max-[679px]:h-[10px]" />
        </span>
        {alt ? (
          <div className="grid min-h-4 justify-items-center gap-0.5 leading-tight">
            <b className="block" data-wuxing={asString(alt.wuxing)}>
              {asString(alt.liuqin) ?? asString(yao.sixRelative)} {stem(asNumber(yao.position) ?? 0, true)}{asString(alt.dizhi)}{asString(alt.wuxing)}
            </b>
            {!simple && (
              <small className="block text-muted-foreground">
                {[asString(yao.changeDirection), ...labels.slice(0, 2),
                  alt.isVoid === true && !labels.includes('化空') && '空', yao.isHuaMu === true && !labels.includes('化墓') && '化墓'].filter(Boolean).join(' · ')}
              </small>
            )}
          </div>
        ) : <span className="min-h-4 text-[11px] leading-tight text-muted-foreground" aria-hidden="true">—</span>}
      </div>;
    },
  }] : [];
  return <>
    <BoardHeader title={changed ? `${original} → ${changedName}` : original} action={<BoardDensityToggle />}
      subtitle={[source, month && `${month}月${monthBreak ? `(破${monthBreak})` : ''}`, formatGanzhi(gz)].filter(Boolean).join(' · ')}
      badges={[
        { text: palace ? `${asString(palace.name) ?? ''}宫${asString(palace.wuxing) ?? ''} ${asString(data?.palaceStage) ?? ''}` : '', tone: 'accent' },
        { text: mutual ? `互卦 ${mutual}` : '' }, { text: voids.length ? `旬空 ${voids.join('')}` : '', tone: 'warn' },
        { text: spirit?.branch ? `卦身 ${asString(spirit.branch)} ${asString(spirit.sixRelative) ?? ''}${spiritPos ? `·${spiritPos}爻` : ''}` : '', tone: 'good' },
      ]} />
    <div className={cn('hx-ly-overview-grid grid gap-1.5 max-[679px]:gap-1',
      lyCards.length >= 3 ? 'grid-cols-3' : lyCards.length === 2 ? 'grid-cols-2' : 'grid-cols-1 max-w-xs')}>
      {lyCards}
    </div>
    <div className="hx-dual-box ws-scroll-fade-x ws-scroll-fade-sm overflow-x-auto overscroll-x-contain">
      <DataTable aria-label="六爻逐爻排盘" className="hx-yao-table min-w-[300px] table-fixed text-xs"
        rows={[...yaos].reverse()} rowClassName={(yao) => cn('hx-liuyao-row relative border-b border-border',
          asNumber(yao.position) === 3 && 'border-t-2', yao === current && 'bg-ring-soft')}
        columns={[
          { id: 'god', heading: simple ? '六神' : '六神 · 伏神', headerClassName: cn('w-[4.75rem] text-center', simple ? 'max-[679px]:w-[3.1rem]' : 'max-[679px]:w-[3.75rem]'), className: 'align-top text-center', cell: (yao) => {
            const cover = simple ? undefined : hidden.find((item) => asNumber(item.position) === asNumber(yao.position));
            return <>{term(asString(yao.sixGod))}{cover && <small className="block text-muted-foreground">
              伏{asString(cover.sixRelative)} {asString(cover.najiaDizhi)}{asString(cover.wuxing)}</small>}</>;
          } },
          { id: 'relative', heading: '六亲 · 干支', headerClassName: 'w-[5.25rem] max-[679px]:w-[4rem] text-center', className: 'align-top text-center', cell: (yao) => <>{term(asString(yao.sixRelative))}
            <b className="block" data-wuxing={asString(yao.wuxing)}>{stem(asNumber(yao.position) ?? 0)}{asString(yao.najiaDizhi)}{asString(yao.wuxing)}</b></> },
          { id: 'main', heading: changed ? `本卦 · ${original}` : `本卦爻象 · ${original}`, headerClassName: 'w-[136px] max-[679px]:w-[96px] text-center', className: 'w-[136px] max-[679px]:w-[96px] align-top text-center', cell: (yao) => {
            const pos = asNumber(yao.position) ?? 0;
            const yang = yao.yaoType === '阳';
            const compactMarks = simple
              ? [yao.isWorld === true && '世', yao.isResponse === true && '应', yao.isVoid === true && '空'].filter(Boolean).join('·')
              : '';
            return <button type="button" className="hx-row-select grid w-full cursor-pointer justify-items-center gap-0.5 rounded p-0.5 before:absolute before:inset-0 before:rounded focus-visible:before:ring-2 focus-visible:before:ring-primary hover:before:bg-primary/5"
              aria-label={`查看${positionName(pos)}详情`} aria-pressed={yao === current} onClick={() => select(pos)}>
              <span className="flex h-5 w-full items-center justify-center max-[679px]:h-3.5">
                <YaoLine yang={yang} moving={yao.isChanging === true} className="max-[679px]:w-[70px] max-[679px]:h-[10px]" />
              </span>
              <small className="min-h-4 leading-tight text-primary-strong max-[679px]:min-h-3 max-[679px]:text-[10.5px]">
                {positionName(pos)}{yao.isChanging === true && (yang || asString(yao.changeType)?.includes('阳') ? ' ○' : ' ×')}
                {compactMarks && ` · ${compactMarks}`}
              </small>
            </button>;
          } },
          ...(!simple ? [{ id: 'state', heading: '旺衰 / 神态', headerClassName: 'text-left max-[679px]:w-[4.5rem]', className: 'align-top', cell: (yao: LiuyaoYao) => {
            const stateSummary = [asString(yao.seasonState), asString(yao.shiErGong) ?? asString(yao.dayLifeStage)]
              .filter(Boolean)
              .join('·');
            const statusTags = [
              ...yaoTags(yao),
              ...[
                yao.isDayClash === true && yao.isDayBreak !== true && yao.isHiddenMove !== true && '日冲',
                yao.isRiMu === true ? '日墓' : yao.isDongMu === true && '动墓',
                spirit?.branch && spiritPos === asNumber(yao.position) && '身',
              ].filter(Boolean).map((text) => ({ text: String(text) })),
            ];
            return <div className="grid gap-0.5 justify-items-start">
              {stateSummary ? (
                <span className="text-[0.66rem] leading-tight text-content-secondary whitespace-nowrap">
                  {stateSummary}
                </span>
              ) : null}
              {statusTags.length ? (
                <TagList className="flex flex-wrap gap-0.5" tagClassName="rounded px-0.5 text-[0.66rem]" tags={statusTags} />
              ) : null}
            </div>;
          } }] : []),
          ...changedColumns,
        ]} />
    </div>
    <MobileDetailSheet open={open} onClose={close} label="逐爻详参">
      <LiuyaoDetail yao={current} pos={active} stem={stem(active)} changedStem={changed ? stem(active, true) : ''}
        fact={(Array.isArray(evidence?.lineFacts) ? evidence.lineFacts : []).find((item) => asNumber(item.position) === active)}
        symbol={(Array.isArray(evidence?.traditionalSymbols) ? evidence.traditionalSymbols : []).find((item) => item.relative === current.sixRelative)} />
    </MobileDetailSheet>
    <BoardMetaGrid items={[
      ['本卦卦辞', originalText], ['变卦卦辞', changedText === originalText ? undefined : changedText],
      ['乱动提示', data?.isChaotic === true ? asString(data.chaoticReason) : undefined],
      ...(!simple ? [
        ['常用神煞', shenshaSummary || undefined] as const,
        ['卦象特征', [asString(data?.specialPattern), asString(data?.specialAdvice)].filter(Boolean).join(' · ')] as const,
        ['与日辰三合', sanhe(data?.sanheWithDay)] as const, ['与月建三合', sanhe(data?.sanheWithMonth)] as const,
        ['爻位三刑', (Array.isArray(data?.sanxingInYaos) ? data.sanxingInYaos : []).map((item) => `${strings(item?.branches).join('')}（${asString(item?.type) ?? '刑'}）`).join('、')] as const,
        ['整卦与反伏结构', [asString(relations?.transition) ?? asString(relations?.original), ...strings(data?.fanfuRelations?.labels)].filter(Boolean).join(' · ')] as const,
      ] : []),
    ]} />
    {!!(candidates.length || evidencePairs.some(([, value]) => value)) && <BoardModalTrigger label="用神取法与断法线索" title="用神取法与旺衰详察"
      badge={candidates.length ? `${candidates.length}项` : undefined} renderContent={() => <>
        <DetailList items={candidates.map((item) => ({ title: `${asString(item.label) ?? '候选'}${asNumber(item.position) ? `（第${asNumber(item.position)}爻）` : ''}`,
          description: asString(item.promptText) ?? asString(item.reason) }))} />
        <BoardMetaGrid items={evidencePairs} />
      </>} />}
  </>;
}

function MeihuaChart({ data }: { data: MeihuaSingle }) {
  const main = data?.mainHexagram;
  if (!main) return null;
  const moving = data.movingYao;
  const pos = asNumber(moving?.position);
  const analysis = data.analysis;
  const trend = analysis?.timelineTrend;
  const original = asString(data.originalName) ?? asString(main.name) ?? '梅花易数';
  const changed = asString(data.changedName);
  const relation = asString(analysis?.tiYongRelation);
  const rawAnalysis = analysis as Record<string, unknown> | undefined;
  const change = asString(analysis?.changedTiYongRelation) ?? asString(rawAnalysis?.changedRelation);
  const middle = [asString(analysis?.inter1Relation), asString(analysis?.inter2Relation)].filter(Boolean).join(' · ');
  const details = Array.isArray(data.yaosDetail) ? data.yaosDetail : [];
  const roles = {
    lowerRole: asString(details[0]?.tiYong) ?? (pos === undefined ? undefined : pos <= 3 ? '用' : '体'),
    upperRole: asString(details[5]?.tiYong) ?? (pos === undefined ? undefined : pos <= 3 ? '体' : '用'),
  };
  const ev = data.evidenceAnalysis;
  const calc = ev?.calculationFact;
  const facts = asRecord((data as Record<string, unknown>).traditionalFacts);
  const rawMain = asRecord(main);
  const rawMoving = asRecord(moving);
  const modal: [string, string | undefined][] = [
    ['起卦算式', records(calc?.steps).map(evidenceText).filter(Boolean).join('；') || asString(calc?.promptText)],
    ['体用旺衰详评', asString(analysis?.tiYongSeasonEvaluation)],
    ['梅花三段演进', asArray(ev?.stages).map(evidenceText).filter(Boolean).join(' → ') ||
      [facts?.beginSummary, facts?.middleSummary, facts?.endSummary].map(asString).filter(Boolean).join(' → ')],
    ['应期推衍线索', strings(analysis?.yingQi).join('；')],
  ];
  return <>
    <BoardHeader title={changed ? `${original} → ${changed}` : original}
      subtitle={[asString(moving?.description), analysis && `${asString(analysis.season) ?? ''}令 ${asString(analysis.monthBranch) ?? ''}月(${asString(analysis.monthElement) ?? ''})`,
        formatGanzhi(data.ganzhi)].filter(Boolean).join(' · ')}
      badges={[
        { text: pos ? `第${pos}爻动` : '', tone: 'warn' },
        { text: asString(trend?.trend) ?? '', tone: asString(trend?.trend)?.includes('顺') ? 'good' : 'neutral' },
      ]} />
    <div className="hx-mh-grid grid grid-cols-3 gap-1.5 max-[679px]:gap-1">
      <HexagramCard label="本卦 · 主" hex={main} ti={data.tiGua} yong={data.yongGua} moving={pos}
        {...roles} relation={relation} />
      <HexagramCard label="互卦 · 中" hex={data.interHexagram} ti={data.interTiGua} yong={data.interYongGua} {...roles} relation={middle} />
      <HexagramCard label="变卦 · 变" hex={data.changedHexagram} ti={data.changedTiGua} yong={data.changedYongGua} moving={pos} {...roles} relation={change} />
    </div>
    <BoardMetaGrid items={[
      ['主卦体用', [relation, asString(analysis?.tiSeasonState) && `体${asString(analysis?.tiSeasonState)}`,
        asString(analysis?.yongSeasonState) && `用${asString(analysis?.yongSeasonState)}`].filter(Boolean).join(' · ')],
      ['本卦卦辞', asString(rawMain?.guaCi)],
      ['动爻辞', asString(rawMoving?.yaoCi) ?? asString(rawMain?.movingYaoCi) ?? (pos ? asString(asArray(main.yaoCi)[pos - 1]) : undefined)],
      ['趋势研判', asString(trend?.summary)],
    ]} />
    {modal.some(([, value]) => value) && <BoardModalTrigger label="起卦算式与推演" title="梅花起卦算式与推演详情"
      facts={modal} />}
  </>;
}

const charts = {
  liuyao: typedTraditionalChart<'liuyao'>('六爻卦象', LiuyaoChart),
  meihua: typedTraditionalChart<'meihua'>('梅花易数卦象', MeihuaChart),
};
export function HexagramBoard({ method, data }: BoardComponentProps) {
  return <TraditionalBoardShell method={method} data={data} charts={charts} />;
}
