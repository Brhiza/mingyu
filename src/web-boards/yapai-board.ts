import { createYapaiTileFace as createYapaiFace, type DeckFaceOptions, type TileFaceData } from './deck-faces';
import { YAPAI_SPREADS, YAPAI_TILES, yapaiRedPipsOnHalf, type YapaiSpread } from '../systems/yapai';
import { asArray, asNumber, asRecord, asString, createBoardHeader } from './dom';
import { el, unwrapBoardData } from './shared';
import {
  createCardDetailTrigger,
  createCardSpreadGrid,
  createCardSpreadSlotCard,
  createCardSpreadToolbar,
  formatCardDrawMethodLabel,
  type CardSpreadStripPill,
} from './card-spread-shared';

const tilesById = new Map(YAPAI_TILES.map((tile) => [tile.id, tile]));

export function createYapaiTileFace(tileData: TileFaceData, options?: DeckFaceOptions): HTMLElement {
  const { id, topPip, bottomPip } = tileData;
  return createYapaiFace({
    ...tileData,
    topRedPips: yapaiRedPipsOnHalf(topPip, bottomPip),
    bottomRedPips: yapaiRedPipsOnHalf(bottomPip, topPip),
    details: options?.interactive ? tilesById.get(id) : undefined,
  }, options);
}

export function renderYapaiBoard(host: HTMLElement, raw: unknown): boolean {
  const data = unwrapBoardData(raw);
  const spread = asString(data?.spread);
  if (!data || !spread || !Object.hasOwn(YAPAI_SPREADS, spread)) return false;
  const config = YAPAI_SPREADS[spread as YapaiSpread];
  const tiles = asArray(data.tiles).map((rawTile) => tilesById.get(asNumber(asRecord(rawTile)?.id) ?? 0));
  const groups = asArray(data.groups);
  if (tiles.length !== config.count || tiles.includes(undefined) || (spread !== 'classical-full' && new Set(tiles).size !== tiles.length) || groups.length !== config.groups.length) {
    return false;
  }

  const total = asNumber(data.totalPips);
  const red = asNumber(data.redPips);
  const black = asNumber(data.blackPips);

  const shell = el('section', { className: 'wb-shell', ariaLabel: '牙牌神数看板' });
  shell.append(
    createBoardHeader(
      `牙牌神数 · ${config.nameZh}`,
      [`${tiles.length}张牌`, formatCardDrawMethodLabel(asString(data.drawMethod))].filter(Boolean).join(' · '),
    ),
  );

  const pills: CardSpreadStripPill[] = [
    ...(total !== undefined ? [{ text: `总点 ${total} 点`, toneKey: 'neutral' as const }] : []),
    ...(red !== undefined ? [{ text: `朱红 ${red} 点`, toneKey: 'red' as const }] : []),
    ...(black !== undefined ? [{ text: `墨黑 ${black} 点`, toneKey: 'black' as const }] : []),
  ];
  const toolbar = createCardSpreadToolbar(pills);
  if (toolbar) shell.append(toolbar);

  if (spread === 'classical-full') {
    const classical = asRecord(data.classical);
    if (!classical) return false;
    shell.append(el('p', { text: `三轮合计 ${asNumber(classical.totalOpenings)} 开 · ${asString(classical.grade)}` }));
    for (const [index, group] of config.groups.entries()) {
      const result = asRecord(asRecord(groups[index])?.result);
      const roundTiles = group.indices.map((position) => tiles[position]!);
      if (result?.kind !== 'round' || new Set(roundTiles).size !== roundTiles.length) return false;
      const row = el('div', { className: 'yapai-tile-row' }, ...roundTiles.map((tile) =>
        createYapaiTileFace(tile, { size: 'sm', interactive: true })));
      const evidence = asArray(result.sets).map((item) => {
        const set = asRecord(item);
        return el('li', { text: `第 ${asArray(set?.positions).join('、')} 位 · ${asString(set?.nameZh)} · ${asNumber(set?.openings)} 开` });
      });
      shell.append(el('details', { className: 'wb-card' },
        el('summary', { text: `${group.nameZh} · ${asNumber(result.openings)} 开 · ${asString(result.grade)}` }),
        row, el('ul', {}, ...evidence)));
    }
    host.append(shell);
    return true;
  }

  const grid = createCardSpreadGrid(`cb-yapai-spread cb-count-${config.groups.length}`, config.groups.length);

  for (const [index, { nameZh, roleZh, indices }] of config.groups.entries()) {
    const result = asRecord(asRecord(groups[index])?.result);
    const name = asString(result?.nameZh);
    const meaning = asString(result?.meaningZh);
    if (!result || !name || !meaning) return false;

    const row = el('div', { className: 'yapai-tile-row' });
    row.append(...indices.map((position) => createYapaiTileFace(tiles[position]!, { size: spread === 'pair' ? 'lg' : 'md', interactive: true })));

    const grade = asString(result.grade);
    const tone = grade === '待机慎行' ? 'warn' : grade === '中平' ? 'neutral' : 'good';
    let note: string | undefined;
    if (result.kind === 'pair') {
      const parity = result.parity === 'even' ? '偶数' : '奇数';
      const remainder = asNumber(result.remainderPips);
      note = remainder === undefined ? `总点${parity}` : `总点${parity} · 去十余 ${remainder} 点`;
    }

    grid.append(
      createCardSpreadSlotCard({
        indexLabel: String(index + 1),
        position: nameZh,
        rightTags: [{ text: roleZh, className: 'cb-slot-el' }],
        face: row,
        titleTrigger: createCardDetailTrigger({
          label: name,
          query: name,
          category: '牙牌',
          modalTitle: `${name}（${nameZh}）`,
          subtitle: [roleZh, grade, note].filter(Boolean).join(' · ') || undefined,
          meaning,
        }),
        badge: grade ? { text: grade, tone } : undefined,
        meaning,
        note,
      }),
    );
  }

  shell.append(grid);
  host.append(shell);
  return true;
}
