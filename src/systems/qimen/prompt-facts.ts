import { isKe } from '../calendar';
import { STEM_WUXING, type HeavenlyStem } from '../ganzhi-foundation';
import { formatSections } from '../shared/declarative';
import { buildQimenStarDoorStateSummary, type QimenEvidenceAnalysis } from './evidence';
import { SCOPE_LABELS } from './evidence-palaces';
import { describeDayHourJu, describeQimenLayout, resolveCenterPalaceTarget } from './layout';
import { getNamedStemPairPattern } from './stem-pairs';
import { findQimenDoor, findQimenStar } from './palace';
import type { QimenData } from './types';

function compactStemPairText(text: string, isFocal: boolean, compact = false, palace?: QimenData['jiuGongGe'][number]): string {
  let cleaned = text
    .replace(/；焦点：[^；\n]+/gu, '')
    .replace(/^中五宫（中央，五行土）：天盘干无干，九星无星，地盘([^，]+)，人盘无门，神盘无神$/u, '中五：寄干$1');
  const tianStems = palace ? [palace.tianPan.stem, palace.tianPan.companionStem].filter((s): s is string => Boolean(s)) : [];
  const invalidDiLuo = Boolean(palace && palace.diPan.stem !== '壬');
  const hasCompanionClashQi = Boolean(
    palace
    && ['乙', '丙', '丁'].includes(palace.diPan.stem)
    && tianStems.some((ts) =>
      !['乙', '丙', '丁'].includes(ts)
      && STEM_WUXING[ts as HeavenlyStem]
      && STEM_WUXING[palace.diPan.stem as HeavenlyStem]
      && isKe(STEM_WUXING[ts as HeavenlyStem], STEM_WUXING[palace.diPan.stem as HeavenlyStem])),
  );
  const invalidYouLiuYi = hasCompanionClashQi || cleaned.includes('勃格');
  const stemPatternNames: string[] = [];
  cleaned = cleaned.replace(/(干克应：)([\s\S]*?)(?=；(?:格局|空亡|马星|焦点)：|$)/, (_m, prefix: string, body: string) => {
    const strippedBody = compact
      ? body.replace(/[^\s、，；：]+（(?:入墓|击刑)）/gu, '')
      : body;
    const compactBody = strippedBody.replace(/（([^：）]+)：((?:[^（）]|（[^（）]*）)*)）/gu, (_g, name: string, summary: string) => {
      if (name.endsWith('入墓') || name.endsWith('击刑') || summary === '入墓' || summary === '击刑') return '';
      if (name === '地罗遮蔽' && invalidDiLuo) return '';
      stemPatternNames.push(name);
      if (!isFocal) return compact ? name : `（${name}）`;
      const trimmed = summary
        .replace(/^[^，；。]*?(?:加地盘[^，；。]+为[^，；。]+|甲子戊代甲[^）]*)/u, '')
        .replace(/；排盘时以甲子戊代甲[^）]*/u, '')
        .replace(/^(?:[^，；。]{1,12}为[^，；。]+，){1,3}(?:[^，；。]{1,8}相遇，)?/u, '')
        .replace(/^六[甲乙丙丁戊己庚辛壬癸]加[甲乙丙丁戊己庚辛壬癸]为[^，；。]+，/u, '')
        .replace(/^[，；：\s]+/u, '');
      return trimmed ? `（${name}：${trimmed}）` : `（${name}）`;
    }).replace(/、[、\s]*|^[、\s]+|[、\s]+$/gu, (m) => (m.includes('、') && !m.startsWith('、') && !m.endsWith('、') ? '、' : ''));
    for (const m of compactBody.matchAll(/（([^：）]+)）/gu)) {
      if (m[1]) stemPatternNames.push(m[1]);
    }
    if (!compactBody.trim()) return '';
    return isFocal ? prefix + compactBody : compactBody;
  });
  cleaned = cleaned
    .replace(/丁\+辛（朱雀入狱：[^）]*）/gu, compact
      ? '丁+辛（朱雀入狱：条款受掣/权责易变，解约调停反转）'
      : '丁+辛（朱雀入狱：主罪人释囚、官人失位或规章改制；谋望受条款掣肘，涉解约/调停反有机转）')
    .replace(/乙\+丙（奇仪(?:顺遂|得顺)[^）]*）/gu, (m) => compact
      ? '乙+丙（奇仪得顺：遇吉星利进迁，防内耗离心）'
      : m)
    .replace(/壬\+丁（干合蛇刑[^）]*）/gu, (m) => compact
      ? '壬+丁（干合蛇刑：防暗文书牵缠，慎辨假合表象）'
      : m)
    .replace(/戊\+己（(?:青龙合灵|贵人入狱)[^）]*）/gu, (m) => compact
      ? '戊+己（贵人入狱：主公私滞涩/套牢，别称青龙合灵）'
      : m)
    .replace(/丙\+丁（奇入朱雀：[^）]*）/gu, (_m) => {
      const hasHarsh = invalidYouLiuYi
        || palace?.renPan.door === '伤门'
        || palace?.renPan.door === '死门'
        || palace?.renPan.door === '惊门'
        || cleaned.includes('空亡：');
      if (!compact) return '丙+丁（奇入朱雀：主文书亨通，贵占权握，常人衣禄退剥；利条文沟通）';
      return hasHarsh
        ? '丙+丁（奇入朱雀：利文书沟通，同宫遇阻/空吉利减半）'
        : '丙+丁（奇入朱雀：主贵人文书吉利、条文沟通顺遂）';
    });
  const dedupeBoGeList = (items: string[]) => {
    const boGeSources: string[] = [];
    const out: string[] = [];
    for (const s of items) {
      const bm = s.match(/^(岁干|月干|日干|时干)?勃格$/u);
      if (bm) {
        if (bm[1] && !boGeSources.includes(bm[1])) boGeSources.push(bm[1]);
        continue;
      }
      out.push(s);
    }
    if (boGeSources.length || items.some((x) => x === '勃格')) {
      out.push(boGeSources.length ? `勃格(${boGeSources.join('/')}同引)` : '勃格');
    }
    return out;
  };
  if (compact) {
    cleaned = cleaned
      .replace(/；格局：([^；\n]+)/u, (_m, rawPatterns: string) => {
        const kept = dedupeBoGeList(rawPatterns
          .split('、')
          .map((s) => s.trim())
          .filter((s) => s
            && !stemPatternNames.includes(s)
            && !/^马星（驿马落/.test(s)
            && !(invalidDiLuo && s.includes('地罗遮蔽'))
            && !(invalidYouLiuYi && s.includes('三奇游六仪'))));
        return kept.length ? `；格：${kept.join('、')}` : '';
      })
      .replace(/（([^，]+)，五行([^）]+)）：天盘干([^，]+)，九星([^，]+)，地盘([^，]+)，人盘([^，]+)，神盘([^；]+)/u,
        '($1·$2)：天$3/地$5·$4·$6·$7');
  } else {
    cleaned = cleaned.replace(/；格局：([^；\n]+)/u, (_m, rawPatterns: string) => {
      const kept = dedupeBoGeList(rawPatterns
        .split('、')
        .map((s) => s.trim())
        .filter((s) => s
          && !(invalidDiLuo && s.includes('地罗遮蔽'))
          && !(invalidYouLiuYi && s.includes('三奇游六仪'))));
      return kept.length ? `；格局：${kept.join('、')}` : '';
    });
  }
  return cleaned;
}

export function qimenFactsSection(
  data: QimenData,
  evidence: QimenEvidenceAnalysis,
  kind: 'setup' | 'board',
  timePrefix?: string,
  options?: { focalGongs?: ReadonlySet<number>; compact?: boolean; extraSetupLine?: string },
) {
  if (kind === 'setup') {
    const scope = data.scope ?? 'hour';
    const scopeLabel = SCOPE_LABELS[scope];
    const layoutLabel = describeQimenLayout(data);
    const juMethodLabel = scope === 'year' || scope === 'month' ? '三元阴遁' : describeDayHourJu(data);
    const juTerm = data.timeInfo.juTerm || data.timeInfo.solarTerm;
    const juDesc = scope === 'year' || scope === 'month'
      ? `${data.ganzhi.year}年${data.timeInfo.epoch}阴遁${data.juShu}局`
      : `${juTerm}${data.timeInfo.epoch}·${data.isYangDun ? '阳遁' : '阴遁'}${data.juShu}局${juTerm !== data.timeInfo.solarTerm ? `（实节气${data.timeInfo.solarTerm}）` : ''}`;
    const fuPalace = findQimenStar(data, data.zhiFu)?.name ?? '';
    const shiPalace = findQimenDoor(data, data.zhiShi)?.name ?? '';
    const { year, month, day, hour } = data.ganzhi;
    const fuPalaceText = options?.compact ? fuPalace.replace(/宫$/u, '') : fuPalace;
    const shiPalaceText = options?.compact ? shiPalace.replace(/宫$/u, '') : shiPalace;
    return formatSections([{ title: '起局与规则', lines: [
      timePrefix,
      `${scopeLabel}${options?.compact ? `(${layoutLabel}·${juMethodLabel})` : `（${layoutLabel}·${juMethodLabel}）`}；${juDesc}；值符${data.zhiFu}${fuPalaceText ? `(${fuPalaceText})` : ''}、值使${data.zhiShi}${shiPalaceText ? `(${shiPalaceText})` : ''}；${options?.compact ? '柱:' : '四柱：'}${year} ${month} ${day} ${hour}`,
      options?.extraSetupLine,
    ] }]);
  }
  const focal = options?.focalGongs;
  const earthHost = data.method !== 'feipan' ? resolveCenterPalaceTarget(data.isYangDun, data.centerPalace) : undefined;
  const centerHost = earthHost
    ? data.jiuGongGe.find((p) => p.gong !== 5 && p.tianPan.companionStar === '天禽')?.name
      ?? data.jiuGongGe.find(p => p.gong === earthHost)?.name
    : undefined;
  return formatSections([{ title: '九宫', lines: [
    ...evidence.palaceFacts.map((fact) => {
      const palace = data.jiuGongGe.find((p) => p.gong === fact.gong);
      const anGanStem = (palace as { anGan?: { stem?: string } } | undefined)?.anGan?.stem;
      const compacted = compactStemPairText(fact.promptText, !options?.compact || !focal?.size || focal.has(fact.gong), Boolean(options?.compact), palace);
      let rendered = compacted;
      if (fact.gong === 5 && centerHost) {
        rendered = rendered.replace(/^(中五：寄干[^（\n]+)$/u, `$1（天寄${centerHost.replace(/宫$/u, '')}·地${earthHost === 8 ? '艮八' : '坤二'}）`);
      } else if (fact.gong === earthHost) {
        const centerEarth = data.jiuGongGe.find((p) => p.gong === 5)?.diPan.stem;
        if (centerEarth && !/地[甲乙丙丁戊己庚辛壬癸]\(寄/u.test(rendered) && !rendered.includes(`地寄${centerEarth}`)) {
          const heaven = palace?.tianPan.stem;
          const centerPair = heaven && centerEarth !== palace?.diPan.stem ? getNamedStemPairPattern(heaven, centerEarth) : undefined;
          const pairLabel = centerPair && (!options?.compact || !focal?.size || focal.has(earthHost)) && !rendered.includes(centerPair.name) ? `:${centerPair.name}` : '';
          rendered = rendered.replace(/地([甲乙丙丁戊己庚辛壬癸])(?=[·；\s，]|$)/u, `地$1(寄${centerEarth}${pairLabel})`);
        }
      }
      if (anGanStem && !rendered.includes(`暗${anGanStem}`) && !rendered.includes(`暗干${anGanStem}`)) {
        const tag = options?.compact ? `·暗${anGanStem}` : `，暗干${anGanStem}`;
        if (fact.gong === 5) rendered = `${rendered}${tag}`;
        else rendered = rendered.includes('；') ? rendered.replace('；', `${tag}；`) : `${rendered}${tag}`;
      }
      return rendered;
    }),
    buildQimenStarDoorStateSummary(data, options?.compact ? focal : undefined),
  ] }]);
}
