import rules from './field-rules.json';
import { solarContactLabel, type QizhengSolarState } from '../qizheng/solar-state';
import { comparisonText } from '../shared/comparison-text';
import { arrayField, extractDigest } from './fields';
import type { DigestRecord } from './types';

const angularDistance = (value?: number) => `(${(value ?? 0).toFixed(1)}°)`;

export function digestQizheng(rec: DigestRecord): string[] {
  const roles = rec.enNan as { mingZhu?: string; enStars?: string[]; nanStars?: string[];
    interactions?: Array<{ role?: string; star?: string; aspect?: string }> } | undefined;
  const aspects = arrayField<{ star1?: string; star2?: string; type?: string; orb?: number }>(rec.aspects)
    .filter(({ star1, star2, type, orb }) => typeof orb === 'number'
      && type !== '六合'
      && !((star1?.startsWith('罗睺') && star2?.startsWith('计都')) || (star1?.startsWith('计都') && star2?.startsWith('罗睺'))))
    .sort((a, b) => (a.orb ?? 99) - (b.orb ?? 99)).slice(0, 3);
  const dingDuFlanking = rec.dingDuFlanking as {
    dingDuHits?: Array<{ star?: string; targetLabel?: string; orbDeg?: number }>;
    flanking?: { prevPalace?: string[]; nextPalace?: string[]; isFlanked?: boolean };
    chaoGong?: { trineStars?: string[]; opposingStars?: string[] };
  } | undefined;
  const stars = arrayField<QizhengSolarState & { name?: string; retrograde?: boolean; motionState?: string }>(rec.stars);
  const motionNotes = stars.flatMap((s) => {
    if (!s.name || !s.solarState) return [];
    const tags: string[] = [];
    if (s.motionState === '留') tags.push(s.retrograde ? '逆留' : '顺留');
    else if (s.retrograde || s.motionState === '逆') tags.push('逆');
    else if (s.motionState === '疾' || s.motionState === '迟') tags.push(s.motionState);
    const solar = solarContactLabel(s);
    if (solar) tags.push(solar);
    return tags.length ? [`${s.name}(${tags.join('·')})`] : [];
  });
  const dingParts = [
    dingDuFlanking?.dingDuHits?.length
      ? `顶度 ${dingDuFlanking.dingDuHits.slice(0, 2).map((h) => `${h.star}顶${h.targetLabel}${typeof h.orbDeg === 'number' ? `(${comparisonText(h.orbDeg, 1, 0, 1, 3)}°)` : ''}`).join('、')}`
      : '',
    dingDuFlanking?.flanking?.isFlanked
      ? `两邻夹命(${(dingDuFlanking.flanking.prevPalace ?? []).join('、')}×${(dingDuFlanking.flanking.nextPalace ?? []).join('、')})`
      : (dingDuFlanking?.flanking?.prevPalace?.length || dingDuFlanking?.flanking?.nextPalace?.length)
        ? `单邻守望(${[...(dingDuFlanking.flanking.prevPalace ?? []), ...(dingDuFlanking.flanking.nextPalace ?? [])].join('、')})`
        : '',
    dingDuFlanking?.chaoGong?.trineStars?.length ? `三方朝拱 ${dingDuFlanking.chaoGong.trineStars.join('、')}` : '',
    dingDuFlanking?.chaoGong?.opposingStars?.length ? `对宫 ${dingDuFlanking.chaoGong.opposingStars.join('、')}` : '',
    motionNotes.length ? `五星动静：${motionNotes.slice(0, 4).join('、')}` : '',
  ].filter(Boolean);
  const lines = extractDigest({
    mingDu: rec.mingDu, ruler: rec.mingZhu ?? roles?.mingZhu ?? '',
    roles: roles ? `；恩星[${(roles.enStars ?? []).join('、')}]、难星[${(roles.nanStars ?? []).join('、')}]` : '',
    interactions: roles?.interactions?.filter((i) => i.aspect !== '六合').slice(0, 3).map((i) => `${i.role}${i.star}${i.aspect === '合相' ? '同宫' : i.aspect}命主`).join('；'),
    aspects: aspects.map((a) => `${a.star1}${a.type === '合相' ? '同宫' : a.type}${a.star2}${angularDistance(a.orb)}`).join('；'),
  }, rules.qizheng);
  if (!dingParts.length) return lines;
  const dingLine = `顶度与伏留：${dingParts.join('；')}。`;
  const aspectIdx = lines.findIndex((l) => l.startsWith('最紧本命吊照：'));
  return aspectIdx >= 0
    ? [...lines.slice(0, aspectIdx), dingLine, ...lines.slice(aspectIdx)]
    : [...lines, dingLine];
}
