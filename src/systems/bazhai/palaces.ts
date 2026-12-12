import { trigrams } from '../compass';
import { deriveDaYouNianChain, type BazhaiTrigram } from './dayounian';

export function bazhaiPalaces(gua: string) {
  if (!trigrams.includes(gua)) throw new Error('基准卦须为八卦之一。');
  const chain = deriveDaYouNianChain(gua);
  return trigrams.map((directionGua, index) => {
    const step = chain.palaceMap[directionGua as BazhaiTrigram];
    return {
      gua: directionGua,
      direction: step.direction,
      degree: index * 45,
      label: step.label,
      luck: step.luck,
    };
  });
}
