import '../shared/boards-common.css';
import './cards.css';
import { readTypedBoardData } from '../shared/method-types';
import type { BoardComponentProps } from '../shared/types';
import { LenormandBoard } from './LenormandBoard';
import { OracleLotBoard } from './OracleLotBoard';
import { TarotBoard } from './TarotBoard';

export function CardsBoard({ method, data, result }: BoardComponentProps) {
  switch (method) {
    case 'tarot': {
      const board = readTypedBoardData<'tarot'>({ data, result });
      return board ? <TarotBoard data={board} /> : null;
    }
    case 'lenormand': {
      const board = readTypedBoardData<'lenormand'>({ data, result });
      return board ? <LenormandBoard data={board} /> : null;
    }
    case 'ssgw': {
      const board = readTypedBoardData<'ssgw'>({ data, result });
      return board ? <OracleLotBoard method="ssgw" data={board} /> : null;
    }
    case 'sanshan-shengbei': {
      const board = readTypedBoardData<'sanshan-shengbei'>({ data, result });
      return board ? <OracleLotBoard method="sanshan-shengbei" data={board} /> : null;
    }
    case 'zhuge': {
      const board = readTypedBoardData<'zhuge'>({ data, result });
      return board ? <OracleLotBoard method="zhuge" data={board} /> : null;
    }
    default:
      return null;
  }
}
