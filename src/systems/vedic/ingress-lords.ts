import { formatSkyInstant } from '../shared/sky-clock';
import { jdToUtcIso } from '../shared/julian-day';
import type { CivilTimeZoneInput } from '../shared/civil-time';
import { GRAHA_NAMES } from './constants';
import type { AshtakavargaPlanet } from './ashtakavarga';

type Lords = { masa: AshtakavargaPlanet; varsha: AshtakavargaPlanet };
export type IngressLords = Lords & {
  masaIngressJd: number;
  varshaIngressJd: number;
  fallback?: Array<keyof Lords>;
};

export function ingressLordComparison(lords: Lords, ingress: IngressLords, zone?: CivilTimeZoneInput) {
  const line = (name: keyof Lords, jd: number) => {
    const note = ingress.fallback?.includes(name) ? '，缺日出弧，按当地钟表06:00近似' : '';
    return (name === 'masa' ? '月主' : '年主') + GRAHA_NAMES[ingress[name]].zh +
      `（${formatSkyInstant(jdToUtcIso(jd), zone)}${note}）`;
  };
  return `六力采用恒星太阳入座（Sankranti）：月主${GRAHA_NAMES[lords.masa].zh}、年主${GRAHA_NAMES[lords.varsha].zh}（` +
    line('masa', ingress.masaIngressJd) + '、' + line('varsha', ingress.varshaIngressJd) + '）。';
}
