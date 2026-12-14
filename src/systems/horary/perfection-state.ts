import type { ClassicalPlanet } from '../astrology/constants';
import type { PlanetHoraryStatus } from './radicality-dignity';
import type { RenderableHoraryData } from './reception-render';

type PathData = Pick<RenderableHoraryData,
  'significatorAspects' | 'lightTransfers' | 'mutualReceptions' | 'planets'
> & Partial<Pick<RenderableHoraryData, 'querentLord' | 'quesitedLord' | 'receptions'>>;

const isSeverelyDebilitated = (st?: PlanetHoraryStatus) => Boolean(
  st && (st.dignityBreakdown.fall < 0 || st.dignityBreakdown.detriment < 0 || st.house === 6 || st.house === 8 || st.house === 12),
);

// 主客接触必须含事体主。月亮对一宫主只作旁证，若月亮本身代表事体则已列在第一条。
export function horaryPerfectionState(data: PathData) {
  const { querentToQuesited: main, moonToQuesited: moon } = data.significatorAspects;
  const legs = [
    { key: '1宫主↔事体主', asp: main },
    { key: '月亮↔事体主', asp: moon },
  ];
  const directPerfect = legs.find(({ asp }) => asp?.phase === 'exact'
    || (asp?.phase === 'applying' && asp.perfection?.status === 'perfects'));
  const blocked = legs.find(({ asp }) => asp?.phase === 'applying' && asp.perfection && asp.perfection.status !== 'perfects');
  const unresolved = legs.find(({ asp }) => asp?.phase === 'applying' && !asp.perfection);
  const relays = data.lightTransfers.filter(t => t.kind === 'collection'
    ? Boolean(t.collectionEvidence)
    : t.status === 'ongoing' && !t.exactSequence?.completed);
  const completed = data.lightTransfers.filter(t => t.kind === 'translation' && (t.status === 'completed' || t.exactSequence?.completed)).length;
  const querent = data.querentLord ?? main?.from;
  const quesited = data.quesitedLord ?? main?.to ?? moon?.to;
  const coreSigs = new Set<ClassicalPlanet | undefined>([querent, quesited, 'moon', ...relays.map(t => t.carrier)]);
  const relevantMutuals = data.mutualReceptions.filter(m => coreSigs.has(m.planetA) && coreSigs.has(m.planetB));
  const quesitedHasPositive = relevantMutuals.some(m => m.planetA === quesited || m.planetB === quesited)
    || (data.receptions ?? []).some(r =>
      (r.from === quesited && (r.to === querent || r.to === 'moon'))
      || (r.to === quesited && (r.from === querent || r.from === 'moon') && r.isMajorReception));
  const ql = directPerfect?.asp?.from ?? querent;
  const qs = quesited && data.planets?.[quesited];
  const lillyRejection = Boolean(directPerfect?.asp && !quesitedHasPositive
    && isSeverelyDebilitated(ql && data.planets?.[ql]) && isSeverelyDebilitated(qs)
    && ['opposition', 'square', 'conjunction'].includes(directPerfect.asp.aspect));
  return { directPerfect, blocked, unresolved, relays, completed, relevantMutuals, quesitedHasPositive, lillyRejection };
}
