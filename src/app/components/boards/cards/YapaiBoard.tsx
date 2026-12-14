import '../shared/boards-common.css';
import './cards.css';
import { cn } from '../../../../lib/utils';
import { YAPAI_ROUND_LABEL } from '../../../../systems/yapai-settings';
import { YAPAI_SPREADS, YAPAI_TILES, yapaiOpeningLabel, yapaiRedPipsOnHalf, type YapaiPip, type YapaiSpread, type YapaiTile } from '../../../../systems/yapai-meta';
import { BoardHeader, BoardShell } from '../shared/BoardShell';
import { readTypedBoardData } from '../shared/method-types';
import { type BoardComponentProps } from '../shared/types';
import type { CardFaceSize } from './card-art';
import { CardDetailButton, CardSpreadGrid, CardSpreadSlot, CardSpreadToolbar, formatCardDrawMethodLabel } from './card-spread';

const tileWidths = { sm: 'w-12', md: 'w-[58px]', lg: 'w-[72px]' };
const tilesById = new Map(YAPAI_TILES.map((tile) => [tile.id, tile]));
const pipPositions = {
  1: [[28, 0]],
  2: [[17, -11], [39, 11]],
  3: [[17, -11], [28, 0], [39, 11]],
  4: [[17, -11], [39, -11], [17, 11], [39, 11]],
  5: [[17, -11], [39, -11], [28, 0], [17, 11], [39, 11]],
  6: [[17, -13], [17, 0], [17, 13], [39, -13], [39, 0], [39, 13]],
} as const;

function TilePips({ pip, opposite, y }: { pip: YapaiPip; opposite: YapaiPip; y: number }) {
  const redCount = yapaiRedPipsOnHalf(pip, opposite);
  return pipPositions[pip].map(([cx, offset], index) => (
    <circle key={index} cx={cx} cy={y + offset} r={pip === 1 ? 8 : 4.6}
      fill={index < redCount ? '#a72d25' : '#24201f'}
      stroke={index < redCount ? '#7d221d' : '#141211'} strokeWidth="0.6" />
  ));
}

function tileLabel(tile: YapaiTile) {
  return `${tile.nameZh}，上 ${tile.topPip} 点，下 ${tile.bottomPip} 点，红 ${tile.redPips} 黑 ${tile.blackPips}`;
}

export function YapaiTileFace({ tile, size = 'md', className }: {
  tile: YapaiTile;
  size?: CardFaceSize;
  className?: string;
}) {
  return (
    <span className={cn('yapai-tile-face inline-flex max-w-full flex-col items-center gap-1', tileWidths[size], className)} role="img" aria-label={tileLabel(tile)} data-tile-id={tile.id}>
      <svg viewBox="0 0 56 120" width="100%" aria-hidden="true" focusable="false">
        <rect x="2" y="4" width="52" height="114" rx="7" fill="#c0a984" />
        <rect x="2" y="1" width="52" height="112" rx="7" fill="#f8ecd5" stroke="#a3825b" />
        <rect x="5" y="4" width="46" height="106" rx="5" fill="none" stroke="#dfc9a5" />
        <path d="M8 57h40" stroke="#b3956e" />
        <TilePips pip={tile.topPip} opposite={tile.bottomPip} y={30} />
        <TilePips pip={tile.bottomPip} opposite={tile.topPip} y={84} />
      </svg>
      <span className="yapai-tile-caption text-center text-xs" aria-hidden="true">{tile.nameZh.split('/')[0]}</span>
    </span>
  );
}

function YapaiTileRow({ tiles, size }: { tiles: readonly YapaiTile[]; size: CardFaceSize }) {
  return <div className="flex flex-wrap justify-center gap-1">{tiles.map((tile) =>
    <CardDetailButton key={tile.id} className="cursor-pointer rounded hover:bg-hover" ariaLabel={tileLabel(tile)}
      detail={{ label: tile.nameZh, category: '牙牌', meaning: tile.meaningZh,
        subtitle: `${tile.category === 'wen' ? '文牌' : '武牌'} · 上 ${tile.topPip} 点 / 下 ${tile.bottomPip} 点 · 共 ${tile.totalPips} 点（朱 ${tile.redPips} · 墨 ${tile.blackPips}）` }}>
      <YapaiTileFace tile={tile} size={size} />
    </CardDetailButton>)}</div>;
}

export function YapaiBoard({ data, result }: BoardComponentProps) {
  const board = readTypedBoardData<'yapai'>({ data, result });
  const spread = typeof board?.spread === 'string' ? board.spread : undefined;
  if (!board || !spread || !Object.hasOwn(YAPAI_SPREADS, spread)) return null;
  const config = YAPAI_SPREADS[spread as YapaiSpread];
  const tileValues = Array.isArray(board.tiles) ? board.tiles : [];
  const tiles = tileValues.map((value) => tilesById.get(typeof value?.id === 'number' ? value.id : 0)).filter((tile): tile is YapaiTile => tile !== undefined);
  const rawGroups = Array.isArray(board.groups) ? board.groups : [];
  if (tiles.length !== config.count || tiles.length !== tileValues.length || rawGroups.length !== config.groups.length) return null;
  const groups = config.groups.flatMap(({ nameZh: name, roleZh: role, indices }, index) => {
    const item = rawGroups[index]?.result;
    return item && typeof item === 'object' ? [{ name, role, tiles: indices.map((position) => tiles[position]), item }] : [];
  });
  if (groups.length !== config.groups.length) return null;
  const classical = board.classical;
  const full = spread === 'classical-full';
  if (full ? !classical || groups.some((group) => group.item.kind !== 'round' || new Set(group.tiles).size !== group.tiles.length)
    : new Set(tiles).size !== tiles.length || groups.some(({ item }) => !item.nameZh || !item.meaningZh)) return null;
  const points = [['总点', board.totalPips, 'neutral'], ['朱红', board.redPips, 'red'], ['墨黑', board.blackPips, 'black']] as const;
  return <BoardShell ariaLabel="牙牌神数看板">
    <BoardHeader title={`牙牌神数 · ${config.nameZh}`}
      subtitle={[full ? `${YAPAI_ROUND_LABEL}，逐轮独立` : `${tiles.length}张牌`,
        full && board.drawMode === 'random' ? '每轮洗牌后不放回抽取' : formatCardDrawMethodLabel(board.drawMethod)].filter(Boolean).join(' · ')} />
    <CardSpreadToolbar pills={points.flatMap(([label, raw, tone]) => (
      typeof raw === 'number' && Number.isFinite(raw) ? [{ text: `${label} ${raw} 点`, tone }] : []
    ))} />
    {full ? <>
      <p>三轮合计 {classical?.totalOpenings} 开（只作统计，逐轮分级）</p>
      {groups.map(({ name, tiles: hand, item }) => {
        if (item.kind !== 'round') return null;
        return <details key={name} className="rounded border border-border p-2">
          <summary className="cursor-pointer">{name} · {item.openings} 开 · {yapaiOpeningLabel(item)}</summary>
          <YapaiTileRow tiles={hand} size="sm" />
          <ul>{item.sets.map((set, index) => <li key={index}>
            第 {set.positions.join('、')} 位 · {set.nameZh} · {set.openings} 开
          </li>)}</ul>
        </details>;
      })}
    </> : <CardSpreadGrid className="cb-yapai-spread @max-[480px]:grid-cols-1" count={groups.length}>
      {groups.map(({ name, role, tiles: hand, item }, index) => {
        if (item.kind === 'round') return null;
        const label = item.nameZh ?? '';
        const meaning = item.meaningZh;
        const grade = 'grade' in item ? item.grade : undefined;
        const remainder = item.kind === 'pair' ? item.remainderPips : undefined;
        const note = item.kind === 'pair' ? `总点${item.parity === 'even' ? '偶数' : '奇数'}${remainder === undefined ? '' : ` · 去十余 ${remainder} 点`}` : undefined;
        return <CardSpreadSlot key={name} indexLabel={index + 1} position={name} rightTags={[{ text: role }]} meaning={meaning} note={note}
          face={<YapaiTileRow tiles={hand} size={spread === 'pair' ? 'lg' : 'sm'} />} faceInteractive
          detail={{ label, category: '牙牌', title: `${label}（${name}）`, meaning, subtitle: [role, grade, note].filter(Boolean).join(' · ') }}
          badge={grade ? { text: grade, tone: grade === '待机慎行' ? 'warn' : grade === '中平' ? 'neutral' : 'good' } : undefined} />;
      })}
    </CardSpreadGrid>}
  </BoardShell>;
}
