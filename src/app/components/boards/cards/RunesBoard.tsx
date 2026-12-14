import { runeCrossAreas, runeCrossGrid } from './spread-geometry';
import '../shared/boards-common.css';
import { BoardHeader, BoardShell } from '../shared/BoardShell';
import { readTypedBoardData } from '../shared/method-types';
import { asNumber, asString, type BoardComponentProps } from '../shared/types';
import { RuneCardFace } from './card-art';
import { CardSpreadGrid, CardSpreadSlot, CardSpreadToolbar, formatCardDrawMethodLabel, type CardSpreadStripTone } from './card-spread';

const tones = new Map<string, CardSpreadStripTone>([['火', '火'], ['水', '水'], ['风', '风'], ['土', '土'], ['冰', '水']]);

export function RunesBoard({ data, result }: BoardComponentProps) {
  const board = readTypedBoardData<'runes'>({ data, result });
  const drawn = Array.isArray(board?.drawn) ? board.drawn : [];
  if (!board || !drawn.length) return null;
  const cross = board.spread === 'five' && drawn.length === 5;
  const reversedCount = drawn.filter((item) => item?.reversed === true).length;
  const totals = new Map<string, number>();
  for (const item of drawn) {
    const rune = item?.rune;
    for (const label of [asString(rune?.elementZh), asString(rune?.aettZh)?.split('（')[0]]) {
      if (label) totals.set(label, (totals.get(label) ?? 0) + 1);
    }
  }
  return <BoardShell ariaLabel="古弗萨克卢恩符文盘">
    <BoardHeader title={`卢恩 · ${asString(board.spreadNameZh) ?? '卢恩符阵'}`}
      subtitle={[`${drawn.length} 枚`, formatCardDrawMethodLabel(asString(board.drawMethod))].filter(Boolean).join(' · ')}
      badges={board.allowReversed === false ? [{ text: board.orientationMode === 'historical-upright' ? '历史无逆位口径 · 仅正位' : '仅正位' }] : [
        { text: `正位 ${drawn.length - reversedCount}`, tone: 'good' },
        { text: `逆位 ${reversedCount}`, tone: reversedCount ? 'warn' : 'neutral' },
      ]} />
    <CardSpreadToolbar pills={Array.from(totals, ([label, count]) => ({ text: `${label} ×${count}`, tone: tones.get(label) }))} />
    <CardSpreadGrid className={cross
      ? 'cb-runes-spread ' + runeCrossGrid
      : drawn.length === 9 ? 'cb-runes-spread grid-cols-3' : 'cb-runes-spread'} count={drawn.length}>
      {drawn.map((item, index) => {
        const rune = item?.rune;
        const reversed = item?.reversed === true && rune?.reversible !== false;
        const indexLabel = asNumber(item?.positionIndex) ?? index + 1;
        const position = asString(item?.positionName) ?? `第 ${indexLabel} 位`;
        const name = asString(rune?.nameZh) ?? '未知符文';
        const nameOldNorse = asString(rune?.nameOldNorse);
        const orientation = asString(item?.orientationLabel) ?? (reversed ? '逆位' : '正位');
        const meaning = asString(item?.activeMeaning);
        const role = asString(item?.positionRole);
        const note = board.allowReversed === false ? undefined : asString(item?.orientationNote);
        return <CardSpreadSlot key={index}
          gridArea={cross ? runeCrossAreas[index] : undefined}
          className={cross ? '[grid-area:var(--card-slot-area)]' : undefined}
          indexLabel={indexLabel} position={position} meaning={meaning} subtitle={role} note={note}
          face={<RuneCardFace size={drawn.length === 1 ? 'lg' : 'md'} card={{ id: asString(rune?.id), number: asNumber(rune?.number),
            name, nameOldNorse, symbol: asString(rune?.symbol), reversible: rune?.reversible !== false, reversed }} />}
          detail={{ label: name.split('（')[0].trim() || name, category: '卢恩',
            title: [name, nameOldNorse, orientation].filter(Boolean).join(' · '), meaning,
            subtitle: [position, asString(rune?.aettZh), asString(rune?.elementZh)].filter(Boolean).join(' · '),
            detailLines: [role ? `牌位指向：${role}` : '', note ?? ''] }}
          badge={{ text: orientation, tone: reversed ? 'warn' : rune?.reversible === false ? 'neutral' : 'good' }} />;
      })}
    </CardSpreadGrid>
  </BoardShell>;
}
