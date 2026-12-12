import { type BoardComponentProps } from '../shared/types';
import { TraditionalBoardShell, typedTraditionalChart } from './TraditionalBoardShell';
import { LiuyaoChart } from './LiuyaoChart';
import { MeihuaChart } from './MeihuaChart';

const charts = {
  liuyao: typedTraditionalChart<'liuyao'>('六爻卦象', LiuyaoChart),
  meihua: typedTraditionalChart<'meihua'>('梅花易数卦象', MeihuaChart),
};
export function HexagramBoard({ method, data }: BoardComponentProps) {
  return <TraditionalBoardShell method={method} data={data} charts={charts} />;
}
