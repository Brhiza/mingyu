import type { DigestRecord } from './types';

export function digestAstrolabe(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const basis = rec.basis as { dayChart?: boolean; houseSystem?: string } | undefined;
  const angles = Array.isArray(rec.angles)
    ? (rec.angles as Array<{ id?: string; name?: string; sign?: string; degreeInSign?: number }>)
    : [];
  const points = Array.isArray(rec.points)
    ? (rec.points as Array<{ id?: string; name?: string; sign?: string; house?: number; retrograde?: boolean }>)
    : [];
  const aspects = Array.isArray(rec.aspects)
    ? (rec.aspects as Array<{ first?: string; second?: string; name?: string; deviation?: number }>)
    : [];
  const asc = angles.find((a) => a?.id === 'asc' || (typeof a?.name === 'string' && a.name.includes('上升')));
  const sun = points.find((p) => p?.id === 'sun');
  const moon = points.find((p) => p?.id === 'moon');
  const nameMap = Object.fromEntries(points.filter((p) => typeof p?.id === 'string' && typeof p.name === 'string').map((p) => [p.id!, p.name!]));
  if (asc || sun || moon) lines.push(
    `本命骨架：${basis?.dayChart ? '昼盘' : '夜盘'}，${asc ? `上升${asc.sign}` : ''}${sun ? `、太阳${sun.sign}${sun.house}宫` : ''}${moon ? `、月亮${moon.sign}${moon.house}宫` : ''}。`,
  );
  const CORE_ASTRO_BODIES = new Set([
    'sun', 'moon', 'mercury', 'venus', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'asc', 'mc',
  ]);
  const MAJOR_ASTRO_ASPECTS = new Set(['合相', '冲相', '刑相', '拱相', '六合']);
  const validAspects = [...aspects]
    .filter((a) => Number.isFinite(a?.deviation))
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99));
  const preferredAspects = validAspects.filter(
    (a) =>
      MAJOR_ASTRO_ASPECTS.has(a.name ?? '') &&
      CORE_ASTRO_BODIES.has(a.first ?? '') &&
      CORE_ASTRO_BODIES.has(a.second ?? ''),
  );
  const fallbackMajor = validAspects.filter((a) => MAJOR_ASTRO_ASPECTS.has(a.name ?? ''));
  const tightAspects = (
    preferredAspects.length >= 2
      ? [...preferredAspects, ...fallbackMajor.filter((x) => !preferredAspects.includes(x))]
      : fallbackMajor.length > 0
        ? fallbackMajor
        : validAspects
  ).slice(0, 4);
  if (tightAspects.length) {
    lines.push(
      `最紧核心相位：${tightAspects.map((a) => `${nameMap[a.first ?? ''] ?? a.first}${a.name ?? ''}${nameMap[a.second ?? ''] ?? a.second}(${(a.deviation ?? 0).toFixed(1)}°)`).join('；')}。`,
    );
  }
  const flow = rec.flow as { transit?: { aspects?: Array<{ movingName?: string; natalName?: string; label?: string; deviation?: number }> } } | undefined;
  const transitAspects = flow?.transit?.aspects;
  const tightTransit = (Array.isArray(transitAspects) ? transitAspects.filter((aspect) => Number.isFinite(aspect?.deviation)) : [])
    .sort((a, b) => (a.deviation ?? 99) - (b.deviation ?? 99))
    .slice(0, 2);
  if (tightTransit.length) {
    lines.push(
      `当前行运触发：${tightTransit.map((t) => `行运${t.movingName}${t.label}本命${t.natalName}(${(t.deviation ?? 0).toFixed(1)}°)`).join('；')}。`,
    );
  }
  return lines;
}

export function digestQizheng(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const mingDu = rec.mingDu as { xiu?: string; duZhu?: string } | undefined;
  const enNan = rec.enNan as {
    mingZhu?: string;
    enStars?: string[];
    nanStars?: string[];
    interactions?: Array<{ role?: string; star?: string; aspect?: string }>;
  } | undefined;
  const aspects = Array.isArray(rec.aspects)
    ? (rec.aspects as Array<{ star1?: string; star2?: string; type?: string; orb?: number }>)
    : [];
  lines.push(
    `命度骨架：命主${String(rec.mingZhu ?? enNan?.mingZhu ?? '')}、命度${mingDu?.xiu ?? ''}宿（度主${mingDu?.duZhu ?? ''}）${enNan ? `；恩星[${(enNan.enStars ?? []).join('、')}]、难星[${(enNan.nanStars ?? []).join('、')}]` : ''}。`,
  );
  if (enNan?.interactions?.length) {
    lines.push(
      `恩难交会：${enNan.interactions.slice(0, 3).map((i) => `${i.role}${i.star}${i.aspect}命主`).join('；')}。`,
    );
  }
  const isLuoJiPair = (s1?: string, s2?: string) => {
    if (!s1 || !s2) return false;
    return (
      (s1.startsWith('罗睺') && s2.startsWith('计都')) ||
      (s1.startsWith('计都') && s2.startsWith('罗睺'))
    );
  };
  const tight = [...aspects]
    .filter((a) => typeof a.orb === 'number' && !isLuoJiPair(a.star1, a.star2))
    .sort((a, b) => (a.orb ?? 99) - (b.orb ?? 99))
    .slice(0, 3);
  if (tight.length) {
    lines.push(
      `最紧本命吊照：${tight.map((a) => `${a.star1}${a.type}${a.star2}(${(a.orb ?? 0).toFixed(1)}°)`).join('；')}。`,
    );
  }
  return lines;
}

export function digestAstrologyRange(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const range = rec.range as { totalSeconds?: number; startIndex?: number; endIndex?: number; complete?: boolean } | undefined;
  const branches = Array.isArray(rec.branches) ? rec.branches : [];
  const start = range?.startIndex ?? 0;
  const end = range?.endIndex ?? start;
  const statusLabel = range?.complete && branches.length === 1
    ? '全区间盘面骨架稳定无跳宫切换'
    : `本页包含 ${branches.length} 个分支`;
  const page = end > start ? `（第 ${start}–${end - 1} 秒）` : '';
  lines.push(`出生范围概览：本页覆盖 ${end - start} 秒${page}，全区间共 ${range?.totalSeconds ?? end} 秒；${statusLabel}。`);
  if (branches.length >= 2) {
    lines.push('核对要点：严禁私自选盘，须对照各分支命宫/宫位切换与共同稳定特征。');
  }
  return lines;
}

export function digestVedic(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const lagna = rec.lagna as { signZh?: string; nakshatra?: { sanskrit?: string; suyaoZh?: string } } | undefined;
  const yogas = (rec.yogas as { verifiedList?: Array<{ zhName?: string; present?: boolean }> } | undefined)?.verifiedList ?? [];
  const activeYogas = yogas.filter((y) => y.present).map((y) => y.zhName).filter(Boolean);
  const dashas = rec.dashas as { active?: { vimshottari?: { maha?: string; antar?: string } } | null } | undefined;
  if (lagna?.signZh) {
    lines.push(`印占骨架：上升${lagna.signZh}（${lagna.nakshatra?.suyaoZh ?? ''}），命中格局 ${activeYogas.slice(0, 3).join('、') || '无重点大格'}${dashas?.active?.vimshottari ? `；当前大运 ${dashas.active.vimshottari.maha}/${dashas.active.vimshottari.antar}` : ''}。`);
  }
  return lines;
}

export function digestSuyao(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const p1 = rec.person1 as { lunarMansion?: { fullName?: string }; siderealMansion?: { fullName?: string } } | undefined;
  const syn = rec.synastry as { lunarRelation?: { directionSummary?: string } } | undefined;
  if (syn?.lunarRelation?.directionSummary) {
    lines.push(`宿曜主线：${syn.lunarRelation.directionSummary}。`);
  } else if (p1?.lunarMansion?.fullName) {
    lines.push(`宿曜主线：农历本命${p1.lunarMansion.fullName}，天文真宿${p1.siderealMansion?.fullName ?? ''}。`);
  }
  return lines;
}

export function digestHorary(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const PLANET_ZH_MAP: Record<string, string> = {
    sun: '太阳',
    moon: '月亮',
    mercury: '水星',
    venus: '金星',
    mars: '火星',
    jupiter: '木星',
    saturn: '土星',
  };
  const asc = rec.asc as { formattedDeg?: string } | undefined;
  const rawQuerent = typeof rec.querentLord === 'string' ? rec.querentLord : '';
  const rawQuesited = typeof rec.quesitedLord === 'string' ? rec.quesitedLord : '';
  const querentLord = PLANET_ZH_MAP[rawQuerent.toLowerCase()] ?? rawQuerent;
  const quesitedLord = PLANET_ZH_MAP[rawQuesited.toLowerCase()] ?? rawQuesited;
  const voc = rec.voidOfCourse as { isVoid?: boolean } | undefined;
  const strictures = Array.isArray(rec.strictures) ? rec.strictures : [];
  if (asc?.formattedDeg) {
    lines.push(`卜卦骨架：上升 ${asc.formattedDeg}（1宫主 ${querentLord} ↔ 事体主 ${quesitedLord}），月亮${voc?.isVoid ? '空亡' : '有传相'}${strictures.length ? `，审盘警示 ${strictures.length} 项` : '，盘面有效'}。`);
  }
  return lines;
}

export function digestHumanDesign(rec: DigestRecord): string[] {
  const lines: string[] = [];
  const t = rec.type as { nameZh?: string } | undefined;
  const auth = rec.authority as { nameZh?: string } | undefined;
  const prof = rec.profile as { code?: string } | undefined;
  const channels = Array.isArray(rec.definedChannels)
    ? (rec.definedChannels as Array<{ id?: string; nameZh?: string }>).map((c) => c.id).filter(Boolean)
    : [];
  const comp = rec.composite as {
    centerRatioLabelZh?: string;
    channels?: { electromagnetic?: unknown[]; companionship?: unknown[]; dominance?: unknown[]; compromise?: unknown[] };
    person2?: { type?: { nameZh?: string }; profile?: { code?: string } };
  } | undefined;
  if (comp && t?.nameZh) {
    lines.push(
      `人类图合图骨架：${t.nameZh}(${prof?.code ?? ''}) × ${comp.person2?.type?.nameZh ?? ''}(${comp.person2?.profile?.code ?? ''})；合图 ${comp.centerRatioLabelZh ?? ''}，电磁通道 ${comp.channels?.electromagnetic?.length ?? 0} 条 / 伴侣 ${comp.channels?.companionship?.length ?? 0} 条 / 妥协 ${comp.channels?.compromise?.length ?? 0} 条。`,
    );
    return lines;
  }
  if (t?.nameZh) {
    lines.push(`人类图骨架：${t.nameZh}｜${prof?.code ?? ''}｜${auth?.nameZh ?? ''}；已定义通道 ${channels.join('、') || '无（全开放反映者）'}。`);
  }
  return lines;
}
