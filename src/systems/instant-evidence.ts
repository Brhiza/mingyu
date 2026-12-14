import type { InstantData } from './instant';
import { CLASSICAL_PLANETS, astroDignityLabels } from './astrology/constants';
import { qizhengStarName } from './qizheng/tradition';
import type { InstantSchool } from './shared/instant-schools';
import { formatClimateDecision } from './bazi/climate-decision';
import { formatBodyPalaceReference, formatMajorStarReference } from './ziwei/palace-utils';
import guides from '../prompt/schools/a.json';

export function instantEvidence(data: InstantData, schools?: readonly InstantSchool[]) {
  if (!schools?.length) return '';
  const { bazi, ziwei, astrolabe, qizheng } = data;
  const evidence = (id: InstantSchool): string => {
    switch (id) {
      case 'ziping':
        return bazi ? `月柱${bazi.pillars.month.ganZhi}，司令${bazi.monthCommander.stem}，日主${bazi.pillars.day.gan}，${bazi.strength.status}，取格路线${bazi.patternOverview.pattern}。` : '';
      case 'tiaohou':
        return bazi ? `${bazi.climate.currentJieqi ?? '节令待核'}，${bazi.climate.applicability}。\n${formatClimateDecision(bazi.climateDecision, bazi.climate.candidates)}` : '';
      case 'sanhe': {
        if (!ziwei) return '';
        const frame = ziwei.palaces.filter(p => ['命宫', '财帛', '官禄', '迁移'].includes(p.name))
          .map(p => `${p.name}在${p.earthlyBranch}，${formatMajorStarReference(ziwei.palaces, p)}`);
        return [...frame, formatBodyPalaceReference(ziwei.palaces)].filter(Boolean).join('；');
      }
      case 'feixing': {
        const soul = ziwei?.palaces.find(p => p.name === '命宫');
        return soul ? `命宫${soul.heavenlyStem}干，${soul.flyingTransformations.map(f => `${f.star}化${f.mutagen}入${f.targetName}${f.relation === 'self' ? '（自化）' : f.relation === 'opposite' ? '（对宫）' : ''}`).join('、')}` : '';
      }
      case 'western-classical':
      case 'western-modern':
        return astrolabe ? instantWesternEvidence(astrolabe, id) : '';
      case 'guolao':
        if (!qizheng) return '';
        const { sect, mingZhu, enStars, nanStars, chouStars, yongStars } = qizheng.enNan;
        return `${sect.replace('生', '时')}，主星${mingZhu}，恩星${enStars.join('、') || '未列'}，难星${nanStars.join('、') || '未列'}，仇星${chouStars.join('、') || '未列'}，用星${yongStars.join('、') || '未列'}。`
          + instantAspects(qizheng, mingZhu);
      case 'qintang':
        if (!qizheng) return '';
        return qizheng.stars.map(s => `${s.name}躔${s.xiu}宿${s.xiuDegree.toFixed(4)}°，七政属${s.sevenStar}，落${s.palace}`).join('、')
          + `。命度${qizheng.mingDu.xiu}宿，度主${qizheng.mingDu.duZhu}。` + instantAspects(qizheng);
    }
  };
  return ['【即时分法取证】', ...schools.map(id => `${guides.instant[id].label}：${evidence(id) || '本盘未列对应资料'}`)].join('\n');
}

function instantWesternEvidence(chart: NonNullable<InstantData['astrolabe']>, id: 'western-classical' | 'western-modern') {
  const names = Object.fromEntries(chart.points.map(p => [p.id, p.name]));
  const sorted = chart.aspects.filter(a => names[a.first] && names[a.second]).sort((a, b) => a.deviation - b.deviation);
  const fmt = (a: typeof sorted[number]) =>
    `${names[a.first]}与${names[a.second]}${a.name}偏${a.deviation.toFixed(2)}°（容许${a.allowedOrb}°）`;
  if (id === 'western-classical') {
    const classical = (key: string) => CLASSICAL_PLANETS.some(p => p === key);
    const points = chart.points.filter(p => classical(p.id)).map(p => {
      const state = p.dignities.map(key => astroDignityLabels[key as keyof typeof astroDignityLabels]).filter(Boolean);
      return `${p.name}在${p.sign}第${p.house}宫${p.retrograde ? '逆行' : ''}${state.length ? '[' + state.join('、') + ']' : ''}`;
    });
    const hits = sorted.filter(a => classical(a.first) && classical(a.second) && [0, 60, 90, 120, 180].includes(a.angle));
    return points.join('、') + '。七曜主要相位' + hits.length + '项' + (hits.length ? '，按偏差列' + Math.min(3, hits.length) + '项：' + hits.slice(0, 3).map(fmt).join('、') : '') + '。';
  }
  const light = (key: string) => key === 'sun' || key === 'moon';
  const outer = (key: string) => ['uranus', 'neptune', 'pluto'].includes(key);
  const focus = sorted.filter(a => (light(a.first) && outer(a.second)) || (light(a.second) && outer(a.first)));
  const rest = sorted.filter(a => !focus.includes(a));
  return '日月与天王、海王、冥王相位：' + (focus.map(fmt).join('、') || '未见容许度内命中')
    + '。全盘格局：' + (chart.patterns.map(p => p.label).join('、') || '未见所列格局')
    + (rest.length ? '。辅助相位共' + rest.length + '项，按偏差列' + Math.min(3, rest.length) + '项：' + rest.slice(0, 3).map(fmt).join('、') : '') + '。';
}

function instantAspects(chart: NonNullable<InstantData['qizheng']>, ruler?: string) {
  const hits = chart.aspects.filter(a => !ruler || [a.star1, a.star2].some(s => qizhengStarName(s) === qizhengStarName(ruler)))
    .sort((a, b) => a.orbRatio - b.orbRatio || a.orb - b.orb);
  return (ruler ? '命主' : '全盘') + '吊照' + hits.length + '项' + (hits.length
    ? '，按容许度比例列' + Math.min(3, hits.length) + '项：' + hits.slice(0, 3).map(a =>
      `${a.star1}与${a.star2}${a.type}偏${a.orb.toFixed(2)}°`).join('、') : '') + '。';
}
