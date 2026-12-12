import rules from './field-rules.json';
import { CLASSICAL_PLANETS, TRADITIONAL_RULER_BY_SIGN, WESTERN_PLANET_NAMES_ZH } from '../astrology/constants';
import { angularSeparation } from '../astrology/aspects';
import { ASPECT_NAME_ZH } from '../horary/ephemeris-events';
import { GRAHA_NAMES, type GrahaKey } from '../vedic/constants';
import { civilYmdFromIso, resolveIsMinor, sanitizeMinorRomanceWording } from '../minor-guard';
import type { ParsedQuestionContext } from '../question-context';
import { arrayField, digestFields, extractDigest, textField } from './fields';
import type { DigestRecord } from './types';

type Point = { id?: string; name?: string; sign?: string; house?: number };
type Aspect = { first?: string; second?: string; name?: string; deviation?: number };
const major = new Set(['合相', '冲相', '刑相', '拱相', '六合']);
const core = new Set(['sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'asc', 'mc']);
const angularDistance = (value?: number) => `(${(value ?? 0).toFixed(1)}°)`;
const QIZHENG_FIVE_PLANETS = new Set(['岁星(木)', '荧惑(火)', '镇星(土)', '太白(金)', '辰星(水)', '木星', '火星', '土星', '金星', '水星']);

export function digestAstrolabe(rec: DigestRecord): string[] {
  const basis = rec.basis as { dayChart?: boolean } | undefined;
  const points = arrayField<Point>(rec.points);
  const asc = arrayField<Point>(rec.angles).find((p) => p?.id === 'asc' || (typeof p?.name === 'string' && p.name.includes('上升')));
  const sun = points.find((p) => p?.id === 'sun'), moon = points.find((p) => p?.id === 'moon');
  const names = Object.fromEntries(points.flatMap((p) => typeof p?.id === 'string' && typeof p.name === 'string' ? [[p.id, p.name]] : []));
  const ordered = arrayField<Aspect>(rec.aspects).filter((a) => Number.isFinite(a?.deviation))
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const majorAspects = ordered.filter((a) => major.has(a.name ?? ''));
  const preferred = majorAspects.filter((a) => core.has(a.first ?? '') && core.has(a.second ?? ''));
  const selected = preferred.length >= 2 ? preferred.concat(majorAspects.filter((a) => !preferred.includes(a)))
    : majorAspects.length ? majorAspects : ordered;
  const transit = (rec.flow as { transit?: { aspects?: unknown } } | undefined)?.transit;
  const events = arrayField<{ movingName?: string; natalName?: string; label?: string; deviation?: number }>(transit?.aspects)
    .filter((a) => Number.isFinite(a?.deviation)).sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const elements = arrayField<{ label?: string; members?: unknown[] }>((rec.distributions as { elements?: unknown } | undefined)?.elements);
  const domElem = elements.filter((e) => (e.members?.length ?? 0) >= 4).map((e) => `${e.label}${e.members!.length}星`).join('、');
  const weakElem = elements.filter((e) => (e.members?.length ?? 0) <= 1).map((e) => `${e.label}${e.members?.length ?? 0}`).join('、');
  const mutualCount = arrayField<{ mutual?: boolean }>((rec.classicalDignities as { receptions?: unknown } | undefined)?.receptions)
    .filter((r) => r.mutual).length;
  const baseLines = extractDigest({
    sect: basis?.dayChart ? '昼盘' : '夜盘', asc: asc ? `上升${asc.sign}` : '',
    sun: sun ? `、太阳${sun.sign}${sun.house}宫` : '', moon: moon ? `、月亮${moon.sign}${moon.house}宫` : '',
    natal: selected.slice(0, 4).map((a) =>
      `${names[a.first ?? ''] ?? a.first}${a.name ?? ''}${names[a.second ?? ''] ?? a.second}${angularDistance(a.deviation)}`).join('；'),
    transit: events.slice(0, 2).map((a) => `行运${a.movingName}${a.label}本命${a.natalName}${angularDistance(a.deviation)}`).join('；'),
  }, rules.astrolabe);
  const structParts = [
    domElem ? `主导${domElem}` : '',
    weakElem ? `偏弱${weakElem}` : '',
    mutualCount ? `守护互容 ${mutualCount} 组` : '',
  ].filter(Boolean);
  if (!structParts.length) return baseLines;
  const extraLine = `元素与互容：${structParts.join('；')}。`;
  return baseLines.length > 1 ? [baseLines[0]!, extraLine, ...baseLines.slice(1)] : [...baseLines, extraLine];
}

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
    chaoGong?: Array<{ star?: string; targetLabel?: string }>;
  } | undefined;
  const stars = arrayField<{ name?: string; retrograde?: boolean; motionState?: string; longitude?: number }>(rec.stars);
  const sunLon = stars.find((s) => s.name === '太阳')?.longitude;
  const motionNotes = stars.flatMap((s) => {
    if (!s.name || !QIZHENG_FIVE_PLANETS.has(s.name)) return [];
    const tags: string[] = [];
    if (s.motionState === '留') tags.push(s.retrograde ? '逆留' : '顺留');
    else if (s.retrograde || s.motionState === '逆') tags.push('逆');
    else if (s.motionState === '疾' || s.motionState === '迟') tags.push(s.motionState);
    if (typeof sunLon === 'number' && typeof s.longitude === 'number') {
      const sunSep = angularSeparation(s.longitude, sunLon);
      if (sunSep <= 5) tags.push(sunSep <= 3 ? '伏日焦伤' : '近伏日');
    }
    return tags.length ? [`${s.name}(${tags.join('·')})`] : [];
  });
  const dingParts = [
    dingDuFlanking?.dingDuHits?.length
      ? `顶度 ${dingDuFlanking.dingDuHits.slice(0, 2).map((h) => `${h.star}顶${h.targetLabel}(${(h.orbDeg ?? 0).toFixed(1)}°)`).join('、')}`
      : '',
    dingDuFlanking?.flanking?.isFlanked
      ? `两邻夹命(${(dingDuFlanking.flanking.prevPalace ?? []).join('、')}×${(dingDuFlanking.flanking.nextPalace ?? []).join('、')})`
      : (dingDuFlanking?.flanking?.prevPalace?.length || dingDuFlanking?.flanking?.nextPalace?.length)
        ? `单邻守望(${[...(dingDuFlanking.flanking.prevPalace ?? []), ...(dingDuFlanking.flanking.nextPalace ?? [])].join('、')})`
        : '',
    dingDuFlanking?.chaoGong?.length
      ? `朝拱 ${dingDuFlanking.chaoGong.slice(0, 2).map((c) => `${c.star}${c.targetLabel ?? ''}`).join('、')}`
      : '',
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

export function digestAstrologyRange(rec: DigestRecord): string[] {
  const range = rec.range as { totalSeconds?: number; startIndex?: number; endIndex?: number; complete?: boolean } | undefined;
  const count = arrayField(rec.branches).length;
  const start = range?.startIndex ?? 0, end = range?.endIndex ?? start;
  const covered = Math.max(0, end - start);
  const endSecond = Math.max(start, end - 1);
  const total = range?.totalSeconds ?? end;
  const status = range?.complete && count === 1
    ? '全区间盘面骨架稳定无跳宫切换'
    : `${range?.complete ? '全区间' : '当前区间'}包含 ${count} 个分支`;
  return digestFields([
    ['出生范围概览', `${range?.complete ? `全区间覆盖 ${covered} 秒` : `本页覆盖 ${covered} 秒，全区间共 ${total} 秒（当前展示第 ${start}–${endSecond} 秒）；未覆盖其余秒数不作推演`}；${status}。`],
    ['核对要点', count >= 2 && '严禁私自选盘，须对照各分支命宫/宫位切换与共同稳定特征。'],
  ]);
}

export function digestVedic(rec: DigestRecord, ctx?: ParsedQuestionContext): string[] {
  const yogas = (rec.yogas as { verifiedList?: Array<{ zhName?: string; present?: boolean; counterevidence?: Array<{ text?: string; code?: string }> }> } | undefined)?.verifiedList ?? [];
  const active = yogas
    .filter((y) => y.present)
    .map((y) => {
      const aff = y.counterevidence?.some((c) =>
        c.code === 'combustion'
        || c.code === 'deep_combustion'
        || c.code === 'debilitation'
        || c.code === 'node_conjunction'
        || /深度日灼|受日灼|轻度日光|落陷|罗睺|计都/u.test(c.text ?? ''));
      return y.zhName ? `${y.zhName}${aff ? '(受克)' : ''}` : '';
    })
    .filter(Boolean)
    .slice(0, 3)
    .join('、');
  const dasha = (rec.dashas as { active?: { vimshottari?: { maha?: string; antar?: string } } | null } | undefined)?.active?.vimshottari;
  const lines = extractDigest({ lagna: rec.lagna, yogas: active || '无重点大格', dasha: dasha ? `；当前大运 ${dasha.maha}/${dasha.antar}` : '' }, rules.vedic);
  const panchanga = rec.panchanga as {
    vara?: { zh?: string };
    tithi?: { pakshaZh?: string; pakshaDay?: number; sanskrit?: string };
    nityaYoga?: { zh?: string; nature?: string };
    karana?: { zh?: string };
  } | undefined;
  const bhava = (rec.shadbala as { bhavaBala?: { strongestHouse?: number; weakestHouse?: number; houses?: Array<{ house?: number; totalVirupas?: number }> } } | undefined)?.bhavaBala;
  const yogakarakas = (rec.yogakarakas as { planetsZh?: string[] } | undefined)?.planetsZh ?? [];
  const funcRoles = rec.lagnaFunctionalRoles as {
    functionalBenefics?: string[]; functionalMalefics?: string[];
    beneficsZh?: string[]; maleficsZh?: string[];
  } | undefined;
  const toGrahaZh = (list: unknown) =>
    arrayField<string>(list).map((k) => GRAHA_NAMES[k as GrahaKey]?.zh ?? k);
  const funcBenefics = funcRoles?.beneficsZh?.length ? funcRoles.beneficsZh : toGrahaZh(funcRoles?.functionalBenefics);
  const funcMalefics = funcRoles?.maleficsZh?.length ? funcRoles.maleficsZh : toGrahaZh(funcRoles?.functionalMalefics);
  const synastry = rec.synastry as { totalScore?: number; maxScore?: number; grade?: string; manglikSummary?: string } | undefined;
  const input = rec.input as { birth?: { year?: number; month?: number; day?: number }; birth2?: { year?: number; month?: number; day?: number }; referenceTime?: string } | undefined;
  const b1 = typeof input?.birth?.year === 'number' ? { year: input.birth.year, month: input.birth.month, day: input.birth.day } : undefined;
  const b2 = typeof input?.birth2?.year === 'number' ? { year: input.birth2.year, month: input.birth2.month, day: input.birth2.day } : undefined;
  const isMinor = resolveIsMinor({
    births: [b1, b2],
    ref: civilYmdFromIso(input?.referenceTime, true),
    question: ctx?.rawQuestion,
  });

  const panParts = [
    panchanga?.vara?.zh,
    panchanga?.tithi?.pakshaZh && panchanga.tithi.pakshaDay ? `${panchanga.tithi.pakshaZh}第${panchanga.tithi.pakshaDay}日` : '',
    panchanga?.nityaYoga?.zh ? `曜${panchanga.nityaYoga.zh}${panchanga.nityaYoga.nature ? `(${panchanga.nityaYoga.nature})` : ''}` : '',
    panchanga?.karana?.zh ? `半月${panchanga.karana.zh}` : '',
  ].filter(Boolean);
  const strongV = bhava?.houses?.find((h) => h.house === bhava.strongestHouse)?.totalVirupas;
  const weakV = bhava?.houses?.find((h) => h.house === bhava.weakestHouse)?.totalVirupas;
  const bhavaText = bhava?.strongestHouse && bhava.weakestHouse
    ? `最强第${bhava.strongestHouse}宫${typeof strongV === 'number' ? `(${Math.round(strongV)}v)` : ''}/最弱第${bhava.weakestHouse}宫${typeof weakV === 'number' ? `(${Math.round(weakV)}v)` : ''}`
    : '';
  const roleParts = [
    yogakarakas.length ? `全吉主星 ${yogakarakas.join('、')}` : '',
    funcBenefics.length ? `功能吉星 ${funcBenefics.join('、')}` : '',
    funcMalefics.length ? `功能凶星 ${funcMalefics.join('、')}` : '',
  ].filter(Boolean);
  const extra = digestFields([
    ['五要历与宫力', (panParts.length || bhavaText) && `${[panParts.join(' · '), bhavaText].filter(Boolean).join('；')}。`],
    ['功能吉凶', roleParts.length > 0 && `${roleParts.join('；')}。`],
    [isMinor ? '双盘对照' : '合婚要点', synastry?.totalScore !== undefined && `${isMinor ? '双人盘度对照' : '八部合婚'} ${synastry.totalScore}/${synastry.maxScore ?? 36} 分（${synastry.grade ?? ''}）${synastry.manglikSummary ? `；${synastry.manglikSummary.replace(/[。.]+\s*$/u, '')}` : ''}。`],
  ]);
  const out = [...lines, ...extra];
  return isMinor ? out.map(sanitizeMinorRomanceWording) : out;
}

export function digestSuyao(rec: DigestRecord): string[] {
  const lines = extractDigest(rec, rules.suyao);
  const syn = rec.synastry as {
    relationTypeMatch?: boolean;
    siderealRelation?: { directionSummary?: string };
  } | undefined;
  const p1 = rec.person1 as {
    name?: string; clockProvided?: boolean; dualCaliberMatch?: boolean;
    weekday?: { index?: number; yaoName?: string }; specialDayTags?: string[];
  } | undefined;
  const p2 = rec.person2 as { name?: string; clockProvided?: boolean } | undefined;
  const targetDay = rec.targetDay as {
    date?: string; weekday?: { index?: number; yaoName?: string }; specialDayTags?: string[];
  } | undefined;
  const timing = rec.timing as {
    year?: { relation?: { relation?: string } };
    month?: { relation?: { relation?: string }; ryohan?: { startLunarDay?: number; endLunarDay?: number } | null };
    day?: { relation?: { relation?: string; rokugai?: string | null }; isRyohan?: boolean };
  } | undefined;

  const caliberNote = syn
    ? (syn.relationTypeMatch === false && syn.siderealRelation?.directionSummary
        ? `恒星口径：${syn.siderealRelation.directionSummary}（双口径分歧）`
        : '双口径（农历查表 vs 恒星真宿）三九一致')
    : p1
      ? (p1.dualCaliberMatch ? '双口径（农历与恒星真宿）重合一致' : '双口径分歧（流年流月从农历查表，恒星作内在对照）')
      : '';
  const specialTags = [
    ...(p1?.weekday?.index === 0 ? ['本命密日'] : []),
    ...arrayField<string>(p1?.specialDayTags),
    ...(targetDay?.weekday?.index === 0 ? [`目标日(${targetDay.date ?? ''})密日`] : []),
    ...arrayField<string>(targetDay?.specialDayTags),
  ];
  const timingParts = timing ? [
    timing.year?.relation?.relation ? `流年「${timing.year.relation.relation}」` : '',
    timing.month?.relation?.relation ? `流月「${timing.month.relation.relation}」` : '',
    timing.day?.relation?.relation ? `流日「${timing.day.relation.relation}」` : '',
    timing.day?.isRyohan
      ? `正值凌犯期逆转${timing.day.relation?.rokugai ? `（命中六害·${timing.day.relation.rokugai}）` : ''}`
      : timing.month?.ryohan
        ? `本月凌犯（农历${timing.month.ryohan.startLunarDay}–${timing.month.ryohan.endLunarDay}日）`
        : '本月无凌犯期',
  ].filter(Boolean) : [];
  const clockGap = (p1?.clockProvided === false || p2?.clockProvided === false) ? '未提供精确出生时辰按正午估算真宿' : '';
  return [
    ...lines,
    ...digestFields([
      ['双口径与特日', (caliberNote || specialTags.length || clockGap) && `${[caliberNote, specialTags.length ? `特日：${[...new Set(specialTags)].join('、')}` : '', clockGap].filter(Boolean).join('；')}。`],
      ['岁运与凌犯', timingParts.length > 0 && `${timingParts.join(' · ')}。`],
    ]),
  ];
}

export function digestHorary(rec: DigestRecord): string[] {
  const planet = (value: unknown) => {
    const name = textField(value);
    const key = name.toLowerCase();
    return (CLASSICAL_PLANETS as readonly string[]).includes(key) ? WESTERN_PLANET_NAMES_ZH[key] : name;
  };
  const isVoid = Boolean((rec.voidOfCourse as { isVoid?: boolean } | undefined)?.isVoid);
  const nextMoon = (rec.moonFlow as { nextAspectBeforeSignExit?: { aspect?: string; other?: string; orbDeg?: number } | null } | undefined)?.nextAspectBeforeSignExit;
  const moon = isVoid
    ? '空亡'
    : nextMoon?.other
      ? `下一入相${ASPECT_NAME_ZH[nextMoon.aspect ?? ''] ?? nextMoon.aspect ?? ''}${planet(nextMoon.other)}${typeof nextMoon.orbDeg === 'number' ? `(${nextMoon.orbDeg}°)` : ''}`
      : '仍有入相';
  const count = arrayField(rec.strictures).length;
  const planetsMap = rec.planets as Record<string, {
    nameZh?: string; retrograde?: boolean; viaCombusta?: boolean; house?: number;
    dignityBreakdown?: { total?: number; detriment?: boolean; fall?: boolean; peregrine?: boolean };
  }> | undefined;
  const checkKeys = new Set([
    textField(rec.querentLord).toLowerCase(),
    textField(rec.quesitedLord).toLowerCase(),
    'moon',
  ].filter(Boolean));
  if (Array.isArray(rec.cusps) && rec.cusps.length === 12) {
    for (const h of [4, 9, 10]) {
      const deg = Number(rec.cusps[h - 1]);
      if (Number.isFinite(deg)) {
        const sIdx = Math.floor((((deg % 360) + 360) % 360) / 30);
        if (TRADITIONAL_RULER_BY_SIGN[sIdx]) checkKeys.add(TRADITIONAL_RULER_BY_SIGN[sIdx]!);
      }
    }
  }
  const majorMutualPlanets = new Set(
    (rec.mutualReceptions as Array<{ type?: string; planetA?: string; planetB?: string }> | undefined)
      ?.filter((m) => m.type === 'major_mutual')
      .flatMap((m) => [m.planetA, m.planetB]) ?? [],
  );
  const weakSigs: string[] = [];
  if (planetsMap) {
    for (const k of checkKeys) {
      const st = planetsMap[k];
      if (!st) continue;
      const tot = st.dignityBreakdown?.total ?? 0;
      const tags = [
        st.dignityBreakdown?.detriment ? '失势' : '',
        st.dignityBreakdown?.fall ? '落陷' : '',
        st.dignityBreakdown?.peregrine ? '游走' : '',
        st.viaCombusta ? '燃烧之路' : '',
        st.retrograde ? '逆行' : '',
      ].filter(Boolean);
      if (tot <= -5 || (tags.length >= 2 && (st.dignityBreakdown?.detriment || st.dignityBreakdown?.fall || st.viaCombusta))) {
        const mutualTag = majorMutualPlanets.has(k) ? '·强互容缓和' : '';
        weakSigs.push(`${st.nameZh ?? planet(k)}(${tot}分·${tags.join('/')}${mutualTag})`);
      }
    }
  }
  const strictSuffix = `${count ? `，审盘警示 ${count} 项` : '，盘面有效'}${weakSigs.length ? `；承压征象：${weakSigs.join('、')}` : ''}`;
  return extractDigest({ asc: rec.asc, querent: planet(rec.querentLord), quesited: planet(rec.quesitedLord),
    moon, strictures: strictSuffix }, rules.horary);
}

export function digestHumanDesign(rec: DigestRecord): string[] {
  const channels = arrayField<{ id?: string }>(rec.definedChannels).map((channel) => channel.id).filter(Boolean).join('、');
  const base = extractDigest({ ...rec, channels: channels || '无（全开放反映者）' }, rules.humanDesign);
  const composite = rec.composite as {
    newlyDefinedCenters?: string[];
    channels?: { dominance?: unknown[] };
  } | undefined;
  if (composite) {
    const domCount = composite.channels?.dominance?.length ?? 0;
    const newCenters = composite.newlyDefinedCenters?.length ?? 0;
    return [
      ...base,
      ...digestFields([
        ['合图张力', `主导通道 ${domCount} 条，合图新点亮中心 ${newCenters} 个。`],
      ]),
    ];
  }
  const def = rec.definition as { nameZh?: string; componentCount?: number } | undefined;
  const definedCount = arrayField(rec.definedCenters).length;
  const openCount = arrayField(rec.undefinedCenters).length;
  return [
    ...base,
    ...digestFields([
      ['中心结构', (definedCount || openCount) && `${def?.nameZh ?? '能量中心'}（${definedCount} 定义 / ${openCount} 开放）。`],
    ]),
  ];
}
