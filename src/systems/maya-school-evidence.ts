import { selectedEvidence } from './school-algorithms/selected-evidence';
import type { MayaData } from './maya';

type Oracle = MayaData['oracle'];
type DateCount = MayaData['classicalLongCount'];
type Input = {
  natal: (kin: number) => Oracle;
  longCount: (date: MayaData['input']['person1']) => DateCount;
};

function calendarLine(label: string, value: DateCount) {
  return `${label} ${value.date}：JDN ${value.jdn}－${value.gmtCorrelation}＝${value.daysSinceCreation}日，长纪历 ${value.longCountText}，历轮 ${value.calendarRound.label}`;
}

export function mayaEvidence(
  data: MayaData, schools: readonly ('dreamspell' | 'oracle' | 'classic-calendar')[] | undefined, { natal, longCount }: Input,
) {
  if (!schools?.length) return '';
  const axis = (who: string, kin: number, alternatives: MayaData['natalKinCandidates']) =>
    alternatives?.map(item => ({
      label: who + (item.timeOfDay === 'before-noon' ? '午前' : '正午起'), kin: item.kin,
    })) ?? [{ label: who + '本命', kin }];
  const candidates = [
    ...axis(data.composite ? '甲方' : '', data.kin, data.natalKinCandidates),
    ...(data.composite ? axis('乙方', data.composite.partnerKin, data.composite.partnerNatalKinCandidates) : []),
  ];
  return selectedEvidence('maya', schools, {
    dreamspell: () => [
      ...candidates.map(({ label, kin }) => {
        const { destiny: node } = natal(kin);
        const start = kin - node.tone.id + 1;
        return `${label} Kin ${kin}：${node.seal.nameZh}，调性${node.tone.id}，波符 Kin ${start}–${start + 12} 第${node.tone.id}天`;
      }),
      `${data.composite ? '甲方' : ''}十三月亮定位：${data.thirteenMoon.labelZh}；闰日不单独递增印记`,
    ],
    oracle: () => candidates.map(({ label, kin }) => {
      const { guide, analog, antipode, occult } = natal(kin);
      return `${label} Kin ${kin}：指引 ${guide.kin}、支持 ${analog.kin}、挑战 ${antipode.kin}、隐藏推动 ${occult.kin}（${kin}＋${occult.kin}＝261）`;
    }),
    'classic-calendar': () => {
      const source = data.classicalLongCount;
      const target = data.targetClassicalLongCount;
      const delta = target.jdn - source.jdn;
      return [
        calendarLine('甲方', source),
        ...(data.input.person2 ? [calendarLine('乙方', longCount(data.input.person2))] : []),
        calendarLine('参考日', target),
        `参考日相对甲方${delta >= 0 ? '＋' : ''}${delta}日，${delta % 260 === 0 ? '同' : '不同'}卓尔金日，${delta % 365 === 0 ? '同' : '不同'}哈布日；闰日照计，不套用十三月亮印记`,
      ];
    },
  });
}
