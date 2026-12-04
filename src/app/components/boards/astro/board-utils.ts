import '../shared/boards-common.css';
import './astro.css';
import { asRecord, type BoardComponentProps, unwrapBoardData } from '../shared/types';

export function readBoardData({ data, result }: BoardComponentProps) {
  return asRecord(unwrapBoardData(data)) ?? asRecord(unwrapBoardData(result));
}
