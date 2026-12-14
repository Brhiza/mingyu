import { evaluateLiurenBifa } from '../../../../systems/liuren/bifa-rules';
import { DetailList } from '../shared/BoardLayout';
import type { SingleMethodData } from './TraditionalBoardShell';

export default function LiurenBifaDetails({ data }: { data: SingleMethodData<'liuren'> }) {
  const { matches, principles } = evaluateLiurenBifa(data);
  return <>
    <p className="wb-note-box">只核本盘，不带问事人年命。解读流派中选择《毕法赋》后，提示词按本题明示的生年、性别补核年命与解救。仅列已查条件，勿据此旁断健康或隐私。</p>
    <DetailList items={matches.map(({ number, name, summary }) => ({
      title: `第${number}条 · ${name}`, description: summary,
    }))} />
    <p className="wb-note-box">{principles.join('。')}</p>
  </>;
}
