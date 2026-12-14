import { resolveLiuyaoZiHourMode } from '../../../../systems/defaults';
import { liuyaoChangeLabels } from '../../../../systems/liuyao/change-labels';
import { mutualLines } from '../../../../systems/shared/hexagram-lines';
import { hexagramsByName } from '../../../../systems/shared/hexagrams';
import { getHexagramNajiaStems, getMonthBreakBranch } from '../../../../systems/liuyao/hexagram';
import { calculateLiuyaoShensha, formatLiuyaoShenshaSummary } from '../../../../systems/liuyao/shensha';
import { cn } from '../../../../lib/utils';
import { BadgeList, DataTable, DetailList, TagList } from '../shared/BoardLayout';
import { BoardDensityToggle, useBoardDensity } from '../shared/board-density';
import { BoardHeader, BoardMetaGrid } from '../shared/BoardShell';
import { BoardModalTrigger, MobileDetailSheet, useDetailSelection, TermTrigger } from '../shared/BoardPrimitives';
import { formatGanzhi, asArray, asNumber, asRecord, asString, strings } from '../shared/types';
import { type SingleMethodData } from './TraditionalBoardShell';
import { positionName, getTrigrams, YaoLine, HexagramCard } from './HexagramCard';

type LiuyaoSingle = SingleMethodData<'liuyao'>;
type LiuyaoYao = LiuyaoSingle['yaosDetail'][number];
type LiuyaoEvidence = NonNullable<LiuyaoSingle['evidenceAnalysis']>;
const getStems = (lines: boolean[]) => {
  const { lower, upper } = getTrigrams(lines);
  return getHexagramNajiaStems(lower, upper);
};
const evidenceText = (item: unknown) => asString(asRecord(item)?.promptText) ?? asString(item);

const yaoFlags = [
  ['isWorld', '世', 'accent'], ['isResponse', '应', 'neutral'], ['isVoid', '旬空', 'warn'],
  ['isMonthBreak', '月破', 'warn'], ['isDayBreak', '日破', 'warn'], ['isHiddenMove', '暗动', 'accent'], ['isLiuhe', '合', 'good'],
] as const;

function yaoTags(yao: LiuyaoYao) {
  return yaoFlags.flatMap(([key, text, tone]) => yao[key] === true ? [{ key, text, className: `wb-badge-${tone}` }] : []);
}

function readYaoState(yao: LiuyaoYao, spiritBranch: string | undefined) {
  const stateSummary = [asString(yao.seasonState), asString(yao.shiErGong) ?? asString(yao.dayLifeStage)]
    .filter(Boolean)
    .join('·');
  const statusTags = [
    ...yaoTags(yao),
    ...[
      yao.isDayClash === true && yao.isDayBreak !== true && yao.isHiddenMove !== true && '日冲',
      yao.isRiMu === true && '日墓', yao.isDongMu === true && '动墓',
      yao.isRiJue === true && '日绝', yao.isHuaJue === true && '化绝',
      spiritBranch && spiritBranch === yao.najiaDizhi && '身',
    ].filter(Boolean).map((text) => ({ text: String(text) })),
  ];
  return { stateSummary, statusTags };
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
      ['十二长生原位', ([['本卦', yao.shiErGong], ['日辰', yao.dayLifeStage], ['变爻', yao.changedLifeStage]] as const)
        .flatMap(([label, value]) => asString(value) ? [label + asString(value)] : []).join(' · ')],
      ['化出之爻', changed ? [asString(changed.liuqin), changedStem + [changed.dizhi, changed.wuxing].map(asString).join(''),
        ...liuyaoChangeLabels(yao)].filter(Boolean).join(' · ') : undefined],
      ['各动爻长生原位', (Array.isArray(yao.movingLifeStages) ? yao.movingLifeStages : []).map((item) =>
        `第${asNumber(item?.position) ?? '?'}爻${asString(item?.branch) ?? ''}${asString(item?.stage) ?? ''}`).join(' · ')],
      ['入墓与临绝判定', [
        yao.dayLifeStage === '墓' && (yao.isRiMu ? '入日墓' : '日临墓位不作入墓'),
        yao.dongMuPositions?.length ? `入动墓（第${yao.dongMuPositions.join('、')}爻）` : '',
        yao.changedLifeStage === '墓' && (yao.isHuaMu ? '动而化墓' : '变临墓位不作化墓'),
        yao.dayLifeStage === '绝' && (yao.isRiJue ? '日绝' : '土有气，巳日论生'),
        yao.changedLifeStage === '绝' && (yao.isHuaJue ? '动而化绝' : '土有气，化巳论生'),
      ].filter(Boolean).join(' · ')],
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

export function LiuyaoChart({ data }: { data: LiuyaoSingle }) {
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
  const evidence = data?.evidenceAnalysis;
  const candidates = Array.isArray(evidence?.candidates) ? evidence.candidates : [];
  const counters = asArray(evidence?.counterEvidenceFacts);
  const hidden = Array.isArray(data?.hiddenSpirits) ? data.hiddenSpirits : [];
  const source = asString(evidence?.generationFact?.methodLabel) ?? asString(data.generation?.method);
  const originalText = hexagramsByName.get(original)?.description;
  const changedText = changedName ? hexagramsByName.get(changedName)?.description : undefined;
  const relations = data?.hexagramRelations;
  const evidencePairs: [string, string | undefined][] = [
    ['起卦记录', evidenceText(evidence?.generationFact)],
    ['用神取法线索', evidenceText(evidence?.selectionFact)], ['月日衰旺线索', evidenceText(evidence?.timingSummaryFact)],
    ['旺相休囚详察', asArray(evidence?.timingFacts).map(evidenceText).filter(Boolean).join('；')],
    ['反证与牵制因素', counters.map(evidenceText).filter(Boolean).join('；')],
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
  const spiritBranch = asString(data.guaShenBranch);
  const spiritMatches = Array.isArray(data.guaShenAll) ? data.guaShenAll : [];
  const spiritPositions = spiritMatches.map(match => match.position);
  const lyCards = [
    <HexagramCard key="main" label="本卦 · 主" hex={{ name: original, ...mainTrigrams }}
      movingPositions={movingPositions} worldPos={worldPos} responsePos={responsePos} />,
    ...(!simple && mutual && lines.length === 6
      ? [<HexagramCard key="inter" label="互卦 · 中" hex={{ name: mutual, ...getTrigrams(mutualLines(lines)) }} />]
      : []),
    ...(changed
      ? [<HexagramCard key="changed" label="变卦 · 变" hex={{ name: changedName, ...changedTrigrams }} movingPositions={movingPositions} />]
      : []),
  ];
  const changedColumns = changed ? [{
    id: 'changed',
    heading: `变卦 · ${changedName}`,
    headerClassName: 'w-auto @[540px]:w-[120px] text-center',
    className: 'w-auto @[540px]:w-[120px] align-top text-center',
    cell: (yao: LiuyaoYao) => {
      const alt = yao.changedYao;
      const moving = yao.isChanging === true;
      const yang = yao.yaoType === '阳';
      const labels = liuyaoChangeLabels(yao);
      return <div className="grid w-full justify-items-center gap-0.5 p-0.5 text-center">
        <span className="flex h-3.5 w-full items-center justify-center @[540px]:h-5">
          <YaoLine yang={moving ? !yang : yang} moving={moving} className="h-[10px] w-[54px] @[380px]:w-[70px] @[540px]:h-[14px] @[540px]:w-[104px]" />
        </span>
        {alt ? (
          <div className="grid min-h-4 justify-items-center gap-0.5 leading-tight">
            <b className="block" data-wuxing={asString(alt.wuxing)}>
              {asString(alt.liuqin) ?? asString(yao.sixRelative)} {stem(asNumber(yao.position) ?? 0, true)}{asString(alt.dizhi)}{asString(alt.wuxing)}
            </b>
            {!simple && (
              <small className="block text-muted-foreground">
                {labels.join(' · ')}
              </small>
            )}
          </div>
        ) : <span className="min-h-4 text-[11px] leading-tight text-muted-foreground" aria-hidden="true">—</span>}
      </div>;
    },
  }] : [];
  return <>
    <BoardHeader title={changed ? `${original} → ${changedName}` : original} action={<BoardDensityToggle />}
      subtitle={[source, `${resolveLiuyaoZiHourMode(data.ziHourMode)} 换日`, month && `${month}月${monthBreak ? `(破${monthBreak})` : ''}`, formatGanzhi(gz)].filter(Boolean).join(' · ')}
      badges={[
        { text: palace ? `${asString(palace.name) ?? ''}宫${asString(palace.wuxing) ?? ''} ${asString(data?.palaceStage) ?? ''}` : '', tone: 'accent' },
        { text: mutual ? `互卦 ${mutual}` : '' }, { text: voids.length ? `旬空 ${voids.join('')}` : '', tone: 'warn' },
        { text: spiritBranch ? `卦身 ${spiritBranch} ${spiritPositions.length ? `${spiritMatches[0]?.sixRelative ?? ''}·${spiritPositions.join('、')}爻` : '未上主卦'}` : '', tone: spiritPositions.length ? 'good' : 'neutral' },
      ]} />
    <div className={cn('hx-ly-overview-grid grid gap-1.5 @max-[500px]:gap-1',
      lyCards.length >= 3 ? 'grid-cols-3' : lyCards.length === 2 ? 'grid-cols-2' : 'grid-cols-1 max-w-xs')}>
      {lyCards}
    </div>
    <div className="hx-dual-box ws-scroll-fade-x ws-scroll-fade-sm overflow-x-auto overscroll-x-contain">
      <DataTable aria-label="六爻逐爻排盘" className={cn('hx-yao-table w-full table-fixed text-xs', !simple && changed && '@[540px]:min-w-[520px]')}
        rows={[...yaos].reverse()} rowClassName={(yao) => cn('hx-liuyao-row relative border-b border-border',
          asNumber(yao.position) === 3 && 'border-t-2', yao === current && 'bg-ring-soft')}
        columns={[
          { id: 'god', heading: simple ? '六神' : '六神 · 伏神', headerClassName: cn('text-center', simple ? 'w-[2.5rem] @[400px]:w-[3.2rem] @[540px]:w-[4.75rem]' : 'w-[3.4rem] @[400px]:w-[4rem] @[540px]:w-[4.75rem]'), className: 'align-top text-center', cell: (yao) => {
            const cover = simple ? undefined : hidden.find((item) => asNumber(item.position) === asNumber(yao.position));
            return <>{term(asString(yao.sixGod))}{cover && <small className="block leading-tight text-muted-foreground">
              伏{asString(cover.sixRelative)}<br /><span className="whitespace-nowrap">{asString(cover.najiaDizhi)}{asString(cover.wuxing)}</span></small>}</>;
          } },
          { id: 'relative', heading: '六亲 · 干支', headerClassName: 'w-[3.5rem] @[400px]:w-[4.25rem] @[540px]:w-[5.25rem] text-center', className: 'align-top text-center', cell: (yao) => <>{term(asString(yao.sixRelative))}
            <b className="block" data-wuxing={asString(yao.wuxing)}>{stem(asNumber(yao.position) ?? 0)}{asString(yao.najiaDizhi)}{asString(yao.wuxing)}</b></> },
          { id: 'main', heading: changed ? `本卦 · ${original}` : `本卦爻象 · ${original}`, headerClassName: 'w-auto @[540px]:w-[120px] text-center', className: 'w-auto @[540px]:w-[120px] align-top text-center', cell: (yao) => {
            const pos = asNumber(yao.position) ?? 0;
            const yang = yao.yaoType === '阳';
            const compactMarks = simple
              ? [yao.isWorld === true && '世', yao.isResponse === true && '应', yao.isVoid === true && '空'].filter(Boolean).join('·')
              : '';
            const { stateSummary, statusTags } = !simple ? readYaoState(yao, spiritBranch) : { stateSummary: '', statusTags: [] };
            return <button type="button" className="hx-row-select grid w-full cursor-pointer justify-items-center gap-0.5 rounded p-0.5 before:absolute before:inset-0 before:rounded focus-visible:before:ring-2 focus-visible:before:ring-primary hover:before:bg-primary/5"
              aria-label={`查看${positionName(pos)}详情`} aria-pressed={yao === current} onClick={() => select(pos)}>
              <span className="flex h-3.5 w-full items-center justify-center @[540px]:h-5">
                <YaoLine yang={yang} moving={yao.isChanging === true} className="h-[10px] w-[54px] @[380px]:w-[70px] @[540px]:h-[14px] @[540px]:w-[104px]" />
              </span>
              <small className="min-h-3 leading-tight text-primary-strong @[540px]:min-h-4 max-[539px]:text-[10.5px]">
                {positionName(pos)}{yao.isChanging === true && (yang || asString(yao.changeType)?.includes('阳') ? ' ○' : ' ×')}
                {compactMarks && ` · ${compactMarks}`}
              </small>
              {!simple && (stateSummary || statusTags.length > 0) && (
                <div className="mt-0.5 flex flex-wrap items-center justify-center gap-0.5 @[540px]:hidden">
                  {stateSummary ? <span className="text-[0.62rem] leading-tight text-content-secondary">{stateSummary}</span> : null}
                  {statusTags.length ? <TagList className="flex flex-wrap justify-center gap-0.5" tagClassName="rounded px-0.5 text-[0.62rem]" tags={statusTags} /> : null}
                </div>
              )}
            </button>;
          } },
          ...(!simple ? [{ id: 'state', heading: '旺衰 / 神态', headerClassName: 'hidden @[540px]:table-cell text-left', className: 'hidden @[540px]:table-cell align-top', cell: (yao: LiuyaoYao) => {
            const { stateSummary, statusTags } = readYaoState(yao, spiritBranch);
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
      ...(hidden.length ? [['伏神与飞神', hidden.map(h => `第${h.position}爻${h.sixRelative}${h.najiaDizhi}${h.wuxing}${h.isVoid ? '（旬空）' : ''}伏于${h.underYao?.sixRelative ?? ''}${h.underYao?.najiaDizhi ?? ''}${h.underYao?.wuxing ?? ''}下`).join('；')] as const] : []),
      ['本卦卦辞', originalText], ['变卦卦辞', changedText === originalText ? undefined : changedText],
      ['乱动提示', data?.isChaotic === true ? asString(data.chaoticReason) : undefined],
      ...(!simple ? [
        ['常用神煞', shenshaSummary || undefined] as const,
        ['卦象特征', [asString(data?.specialPattern), asString(data?.specialAdvice)].filter(Boolean).join(' · ')] as const,
        ['与日辰三合', sanhe(data?.sanheWithDay)] as const, ['与月建三合', sanhe(data?.sanheWithMonth)] as const,
        ['卦内三合', Array.isArray(data?.sanheInHexagramAll) && data.sanheInHexagramAll.length
          ? data.sanheInHexagramAll.map(sanhe).join('；') : undefined] as const,
        ['三合虚一待用', Array.isArray(data.pendingSanhe) ? data.pendingSanhe.map(sanhe).join('；') : undefined] as const,
        ['爻位三刑', (Array.isArray(data?.sanxingInYaos) ? data.sanxingInYaos : []).map((item) => `${strings(item?.branches).join('')}（${asString(item?.type) ?? '刑'}）`).join('、')] as const,
        ['整卦与反伏结构', [asString(relations?.transition) ?? asString(relations?.original), ...strings(data?.fanfuRelations?.labels)].filter(Boolean).join(' · ')] as const,
      ] : []),
    ]} />
    {!!(candidates.length || evidencePairs.some(([, value]) => value)) && <BoardModalTrigger label="用神取法与断法线索" title="起卦原题的用神取法与旺衰详察"
      badge={candidates.length ? `${candidates.length}项` : undefined} renderContent={() => <>
        <DetailList items={candidates.map((item) => ({ title: `${asString(item.label) ?? '候选'}${asNumber(item.position) ? `（第${asNumber(item.position)}爻）` : ''}`,
          description: asString(item.promptText) ?? asString(item.reason) }))} />
        <BoardMetaGrid items={evidencePairs} />
      </>} />}
  </>;
}
