import '../shared/boards-common.css';
import './cards.css';
import { asRecord, unwrapBoardData, type BoardComponentProps } from '../shared/types';
import { LenormandBoard } from './LenormandBoard';
import { OracleLotBoard } from './OracleLotBoard';
import { TarotBoard } from './TarotBoard';

export function CardsBoard({ method, data, result }: BoardComponentProps) {
  const board = asRecord(unwrapBoardData(data ?? result));
  if (!board) return null;

  switch (method) {
    case 'tarot':
      return <TarotBoard data={board} />;
    case 'lenormand':
      return <LenormandBoard data={board} />;
    case 'ssgw':
    case 'sanshan-shengbei':
    case 'zhuge':
      return <OracleLotBoard method={method} data={board} />;
    default:
      return null;
  }
}
