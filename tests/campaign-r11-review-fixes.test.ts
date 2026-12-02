import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import { calculateAstrolabeIndependentData } from '../src/systems/astrolabe';
import { calculateAstrolabeRangeData } from '../src/systems/astrolabe-range';
import { calculateDavisonChart, calculateMarksCharts } from '../src/systems/astrology/advanced';
import { stripQimenHiddenStems } from '../src/systems/qimen/layout';
import { legacyQimenDayOfficer } from '../src/systems/qimen/seasonality';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { ASHTAKAVARGA_PLANETS } from '../src/systems/vedic/ashtakavarga';
import { evaluateGochara, legacyGocharaProjection, evaluateKalaSarpa, relativeHouse } from '../src/systems/vedic/dosha';
import { evaluateLegacyYogas } from '../src/systems/vedic/legacy-yogas';
import { GRAHA_NAMES, type GrahaKey } from '../src/systems/vedic/constants';
import {
  ashtottariAt as legacyAshtottariAt,
  vimshottariActive as legacyVimshottariActive,
  vimshottariDashas as legacyVimshottariDashas,
  yoginiAt as legacyYoginiAt,
} from 'caelus';

function rebuildMingluMarkdown(
  sections: Array<{ id: string; title: string; markdown: string }>,
  omitted: Array<{ system: string; reason: string }>,
) {
  const main = ['# 命录综合资料', ...sections.map((section) => `## ${section.title}\n\n${section.markdown}`)].join('\n\n');
  if (!omitted.length) return main;
  const omittedText = omitted.map(({ system, reason }) => `- **${system}**：${reason}`).join('\n');
  return `${main}\n\n## 未计算项目与原因\n\n${omittedText}`;
}

test('R11-1: 整宫制旧存盘保留未吸附宫头（239.99999999999997°）可在单盘/合盘/出生范围/命录通过追问并拒绝篡改', async () => {
  const driftBirth = {
    year: 1990,
    month: 5,
    day: 15,
    hour: 20,
    minute: 0,
    second: 0,
    timezone: 8,
    latitude: 39.9,
    longitude: 116.4,
    locationName: '北京',
  };
  const driftClock = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 20, minute: 0, second: 0 }, timezone: 8 };
  const driftLoc = { latitude: 39.9, longitude: 116.4, locationName: '北京' };

  // 1. 独立西洋星盘（单盘）
  const astroCurrent = await calculate('astrolabe', {
    question: '整宫制星盘如何？',
    birth: driftBirth,
    options: { houseSystem: 'whole_sign' },
  });
  const astroCurHouses = (astroCurrent.data as { houses: Array<{ sign: string; longitude: number }> }).houses;
  assert.equal(astroCurHouses[0]?.longitude, 240);
  assert.equal(astroCurHouses[0]?.sign, '射手');

  const unsnappedNatal = await calculateAstrolabeIndependentData(
    { birth: driftBirth, options: { houseSystem: 'whole_sign' } },
    undefined,
    undefined,
    false,
    true,
  );
  assert.equal(unsnappedNatal.houses[5]?.sign, '白羊');
  assert.ok((unsnappedNatal.houses[5]?.degreeInSign ?? 0) > 29.99);
  const { classicalDignities: _cd, ..._rest } = astroCurrent.data as Record<string, any>;
  const astroArchived = {
    ...JSON.parse(JSON.stringify(astroCurrent.data)),
    houses: unsnappedNatal.houses,
  };
  const astroToken = await packRepromptToken({ ...astroCurrent, data: astroArchived });
  const astroFollowed = await reprompt({ method: 'astrolabe', repromptToken: astroToken, question: '复核星盘' });
  assert.match(astroFollowed.prompt.text, /复核星盘/);

  const astroTampered = JSON.parse(JSON.stringify(astroArchived)) as { houses: Array<{ longitude: number }> };
  astroTampered.houses[0]!.longitude += 1;
  const astroTamperedToken = await packRepromptToken({ ...astroCurrent, data: astroTampered });
  await assert.rejects(() => reprompt({
    method: 'astrolabe',
    repromptToken: astroTamperedToken,
    question: '复核星盘',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  // 2. 西洋双盘合盘（person1 + Davison + Marks）
  const synInput = {
    question: '整宫制合盘',
    person1: driftBirth,
    person2: { ...driftBirth, year: 1992, month: 8, day: 12, hour: 9, minute: 0 },
    options: { houseSystem: 'whole_sign' as const },
  };
  const synCurrent = await calculate('astrolabe-synastry', synInput);
  const synData = JSON.parse(JSON.stringify(synCurrent.data)) as Record<string, any>;
  const unsnappedP2 = await calculateAstrolabeIndependentData(
    { birth: synInput.person2, options: { houseSystem: 'whole_sign' } },
    undefined,
    undefined,
    false,
    true,
  );
  synData.charts.person1.houses = unsnappedNatal.houses;
  synData.charts.person2.houses = unsnappedP2.houses;
  const unsnappedDavison = calculateDavisonChart(
    { julianDay: unsnappedNatal.basis.julianDay, latitude: driftBirth.latitude, longitude: driftBirth.longitude },
    { julianDay: unsnappedP2.basis.julianDay, latitude: synInput.person2.latitude, longitude: synInput.person2.longitude },
    'whole_sign',
    'tropical',
    undefined,
    false,
    true,
  );
  const unsnappedMarks = calculateMarksCharts(
    { label: '甲方', julianDay: unsnappedNatal.basis.julianDay, latitude: driftBirth.latitude, longitude: driftBirth.longitude },
    { label: '乙方', julianDay: unsnappedP2.basis.julianDay, latitude: synInput.person2.latitude, longitude: synInput.person2.longitude },
    'whole_sign',
    'tropical',
    undefined,
    false,
    true,
  );
  synData.davison.houses = unsnappedDavison.houses;
  synData.marks.person1ToPerson2.houses = unsnappedMarks.person1ToPerson2.houses;
  synData.marks.person2ToPerson1.houses = unsnappedMarks.person2ToPerson1.houses;
  const synToken = await packRepromptToken({ ...synCurrent, data: synData });
  assert.match((await reprompt({ method: 'astrolabe-synastry', repromptToken: synToken, question: '追问合盘' })).prompt.text, /追问合盘/);

  // 3. 西洋星盘出生范围
  const rangeInput = {
    question: '出生范围整宫制',
    birth: driftBirth,
    range: { start: '1990-05-15T12:00:00Z', end: '1990-05-15T12:00:02Z' },
    options: { houseSystem: 'whole_sign' as const },
  };
  const rangeCurrent = await calculate('astrolabe-range', rangeInput);
  const unsnappedRange = await calculateAstrolabeRangeData(rangeInput, undefined, false, true);
  assert.match(
    (await reprompt({ method: 'astrolabe-range', result: { ...rangeCurrent, data: unsnappedRange }, question: '追问范围' })).prompt.text,
    /追问范围/,
  );

  // 4. 命录内嵌整宫制星盘
  const mingluCurrent = await calculate('minglu', {
    question: '命录整宫',
    birth: driftClock,
    gender: 'female',
    location: driftLoc,
    astroOptions: { houseSystem: 'whole_sign' },
    include: { ziwei: false, bazhai: false, qizheng: false },
  });
  const mingluArchived = JSON.parse(JSON.stringify(mingluCurrent)) as Record<string, any>;
  mingluArchived.data.astrolabe.houses = unsnappedNatal.houses;
  const astroSec = mingluArchived.data.sections.find((s: { id: string }) => s.id === 'astrolabe');
  astroSec.markdown = astroSec.markdown
    .replace('6宫金牛0.00°', '6宫白羊30.00°')
    .replace('9宫狮子0.00°', '9宫巨蟹30.00°');
  mingluArchived.data.markdown = rebuildMingluMarkdown(mingluArchived.data.sections, mingluArchived.data.omitted);
  assert.match(
    (await reprompt({ method: 'minglu', result: mingluArchived, question: '追问命录整宫' })).prompt.text,
    /追问命录整宫/,
  );
  const mingluTampered = JSON.parse(JSON.stringify(mingluArchived)) as Record<string, any>;
  mingluTampered.data.astrolabe.houses[0].sign = '双子';
  await assert.rejects(() => reprompt({ method: 'minglu', result: mingluTampered, question: '追问命录整宫' }), /不一致/);
});

test('R11-2: 兼容旧版八字与命录中省略 kind 字段的岁运并临关系，并拒绝篡改', async () => {
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
  const ref = '2002-06-15T04:00:00Z';

  const stripSuiyunKind = (obj: Record<string, any>) => {
    const comparisons = obj?.located?.evidence?.comparisons;
    assert.ok(Array.isArray(comparisons));
    let hitCount = 0;
    for (const pair of comparisons) {
      for (const rel of pair.relations ?? []) {
        if (rel.name === '岁运并临') {
          hitCount++;
          delete rel.kind;
        }
      }
    }
    assert.ok(hitCount > 0, '测试样本应触发岁运并临');
  };

  // 1. 独立八字
  const baziCurrent = await calculate('bazi', { question: '流年运势如何？', birth, gender: 'male', referenceTime: ref });
  const baziArchived = JSON.parse(JSON.stringify(baziCurrent.data)) as Record<string, any>;
  stripSuiyunKind(baziArchived);
  const baziToken = await packRepromptToken({ ...baziCurrent, data: baziArchived });
  assert.match((await reprompt({ method: 'bazi', repromptToken: baziToken, question: '细看岁运并临' })).prompt.text, /细看岁运并临/);

  const baziTampered = JSON.parse(JSON.stringify(baziArchived)) as Record<string, any>;
  const targetRel = baziTampered.located.evidence.comparisons
    .flatMap((c: { relations: Array<Record<string, any>> }) => c.relations)
    .find((r: { name: string }) => r.name === '岁运并临');
  targetRel.values[0] = '甲子';
  const baziTamperedToken = await packRepromptToken({ ...baziCurrent, data: baziTampered });
  await assert.rejects(() => reprompt({
    method: 'bazi',
    repromptToken: baziTamperedToken,
    question: '细看岁运并临',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  // 2. 命录内嵌八字
  const mingluCurrent = await calculate('minglu', {
    question: '命录岁运并临',
    birth,
    gender: 'male',
    referenceTime: ref,
    include: { ziwei: false, astrolabe: false, bazhai: false, qizheng: false },
  });
  const mingluArchived = JSON.parse(JSON.stringify(mingluCurrent)) as Record<string, any>;
  stripSuiyunKind(mingluArchived.data.bazi);
  assert.match((await reprompt({ method: 'minglu', result: mingluArchived, question: '追问命录岁运' })).prompt.text, /追问命录岁运/);
});

test('R11-3: 奇门终身局与命录兼容旧版历书建除（如 2004-02-04 闭日 vs 建日）追问并拒绝篡改', async () => {
  const flatBirth = { year: 2004, month: 2, day: 4, hour: 13, minute: 55, second: 0, timezone: 8 };
  const mingluBirth = { year: 2004, month: 2, day: 4, clock: { kind: 'exact' as const, hour: 13, minute: 55, second: 0 }, timezone: 8 };

  const qimenCurrent = await calculate('qimen-lifetime', { question: '终身局格局？', birth: flatBirth, gender: 'male' });
  const curBase = (qimenCurrent.data as { baseChart: { timestamp: number; timezoneOffsetMinutes: number; seasonality: { dayOfficer: string } } }).baseChart;
  assert.equal(curBase.seasonality.dayOfficer, '建');
  const legacyOfficer = legacyQimenDayOfficer(new Date(curBase.timestamp), curBase.timezoneOffsetMinutes);
  assert.equal(legacyOfficer.dayOfficer, '闭');

  // 1. 独立奇门终身局（旧建除 + 缺 anGan）
  const qimenArchived = JSON.parse(JSON.stringify(qimenCurrent.data)) as Record<string, any>;
  Object.assign(qimenArchived.baseChart.seasonality, legacyOfficer);
  qimenArchived.baseChart = stripQimenHiddenStems(qimenArchived.baseChart);
  const qimenToken = await packRepromptToken({ ...qimenCurrent, data: qimenArchived });
  assert.match((await reprompt({ method: 'qimen-lifetime', repromptToken: qimenToken, question: '再看限期' })).prompt.text, /再看限期/);

  const qimenTampered = JSON.parse(JSON.stringify(qimenArchived)) as Record<string, any>;
  qimenTampered.baseChart.seasonality.dayOfficer = '破';
  const qimenTamperedToken = await packRepromptToken({ ...qimenCurrent, data: qimenTampered });
  await assert.rejects(() => reprompt({
    method: 'qimen-lifetime',
    repromptToken: qimenTamperedToken,
    question: '再看限期',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  // 2. 命录内嵌奇门终身局
  const mingluCurrent = await calculate('minglu', {
    question: '命录终身局',
    birth: mingluBirth,
    gender: 'male',
    include: { ziwei: false, astrolabe: false, bazhai: false, qizheng: false, qimenLifetime: true },
  });
  const mingluArchived = JSON.parse(JSON.stringify(mingluCurrent)) as Record<string, any>;
  Object.assign(mingluArchived.data.qimenLifetime.baseChart.seasonality, legacyOfficer);
  mingluArchived.data.qimenLifetime.baseChart = stripQimenHiddenStems(mingluArchived.data.qimenLifetime.baseChart);
  assert.match((await reprompt({ method: 'minglu', result: mingluArchived, question: '追问命录终身局' })).prompt.text, /追问命录终身局/);

  const mingluTampered = JSON.parse(JSON.stringify(mingluArchived)) as Record<string, any>;
  mingluTampered.data.qimenLifetime.baseChart.seasonality.dayOfficer = '破';
  await assert.rejects(() => reprompt({ method: 'minglu', result: mingluTampered, question: '追问命录终身局' }), /不一致/);
});

test('R11-4: 命录含 a791a181 印占严格豁免（cancelled）盘面时同时兼容旧分节与合参文案「火星煞已豁免」', async () => {
  const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
  const location = { latitude: 39.9, longitude: 116.4, locationName: '北京' };
  const current = await calculate('minglu', {
    question: '详批印占合参',
    birth,
    gender: 'female',
    location,
    referenceTime: '2026-06-15T04:00:00Z',
    include: { ziwei: false, astrolabe: false, bazhai: false, qizheng: false, qimenLifetime: false, vedic: true },
    prompt: { detailMode: 'full', topic: 'overview' },
  });

  const v = JSON.parse(JSON.stringify(current.data.vedic)) as Record<string, any>;
  const { shadbala: _s, vargottama: _v, dashamsha: _d, charakarakas: _c, karakamshaLagna: _k, yogas, dashas, gochara: currentGochara, doshas, basis, lagna, grahas, yogakarakas, drishtiNetwork, ...rest } = v;
  const verifiedList = evaluateLegacyYogas(lagna, grahas, yogakarakas.planets, drishtiNetwork);
  const { yoginiTimeline: _yt, ...baseDashas } = dashas;
  const moonLon = embeddedEphemeris.longitude('moon', basis.julianDay, { zodiac: basis.zodiacId });
  const targetJd = Date.parse(currentGochara.referenceTime) / 86_400_000 + 2_440_587.5;
  const vim = legacyVimshottariActive(moonLon, basis.julianDay, targetJd, 365.25);
  const yog = legacyYoginiAt(embeddedEphemeris, basis.julianDay, targetJd, basis.zodiacId);
  const asht = legacyAshtottariAt(embeddedEphemeris, basis.julianDay, targetJd, basis.zodiacId);
  const normKey = (raw: string): GrahaKey =>
    (Object.keys(GRAHA_NAMES) as GrahaKey[]).find((k) => k === raw.toLowerCase() || GRAHA_NAMES[k].sanskrit.toLowerCase() === raw.toLowerCase()) ?? 'sun';
  const mahaKey = normKey(vim!.maha);
  const antarKey = normKey(vim!.antar!);
  const pratyantarKey = vim?.pratyantar ? normKey(vim.pratyantar) : null;
  const active = {
    targetUtcDateTime: new Date(Date.parse(currentGochara.referenceTime)).toISOString(),
    targetJdUt: targetJd,
    vimshottari: {
      mahaKey,
      maha: GRAHA_NAMES[mahaKey].zh,
      antarKey,
      antar: GRAHA_NAMES[antarKey].zh,
      pratyantarKey,
      pratyantar: pratyantarKey ? GRAHA_NAMES[pratyantarKey].zh : '未知',
    },
    yogini: { startYogini: yog.start_yogini, maha: yog.maha ?? null, antar: yog.antar ?? null },
    ashtottari: {
      startLord: asht.start_lord,
      maha: asht.maha ? GRAHA_NAMES[normKey(asht.maha)].zh : null,
      antar: asht.antar ? GRAHA_NAMES[normKey(asht.antar)].zh : null,
    },
  };
  const { dashas: legacyDashasList } = legacyVimshottariDashas(moonLon, basis.julianDay, 1, 365.25, 9);
  const jdIso = (jd: number) => new Date((jd - 2_440_587.5) * 86_400_000).toISOString();
  const vimshottariTimeline = legacyDashasList.map((item: { start: number; end: number }, idx: number) => {
    const clipped = idx === 0 ? basis.julianDay : item.start;
    const sIso = jdIso(clipped);
    const eIso = jdIso(item.end);
    return {
      ...baseDashas.vimshottariTimeline[idx],
      startIso: sIso,
      endIso: eIso,
      startYearMonth: sIso.slice(0, 7),
      endYearMonth: eIso.slice(0, 7),
      startJd: Number(clipped.toFixed(6)),
      endJd: Number(item.end.toFixed(6)),
      years: Number(((item.end - clipped) / 365.25).toFixed(2)),
      isActive: active.targetJdUt >= clipped && active.targetJdUt < item.end,
    };
  });
  const exemptions = (doshas.manglik.exemptions as Array<{ id: string; label: string }>).map(({ id, label }) => ({ id, label }));
  const beneficsId = 'strong_benefics_in_kendra_or_moon';
  if (doshas.manglik.rawManglik && [1, 4, 7, 8, 12].includes(relativeHouse(grahas.saturn.signIndex, lagna.signIndex))
    && !exemptions.some(({ id }) => id === beneficsId)) {
    const satIdx = exemptions.findIndex(({ id }) => id === 'saturn_aspect_on_mars');
    exemptions.splice(satIdx < 0 ? exemptions.length : satIdx, 0, { id: beneficsId, label: '月木成四正关系，或土星落入制衡宫位' });
  }
  const lonAt = (body: (typeof ASHTAKAVARGA_PLANETS)[number] | 'true_node' | 'mean_node') =>
    embeddedEphemeris.longitude(body, basis.julianDay, { zodiac: basis.zodiacId });
  const kalaSarpa = evaluateKalaSarpa({
    sun: lonAt('sun'), moon: lonAt('moon'), mars: lonAt('mars'), mercury: lonAt('mercury'),
    jupiter: lonAt('jupiter'), venus: lonAt('venus'), saturn: lonAt('saturn'), rahu: lonAt('true_node'),
  }, lagna.signIndex, 1, 0);
  const gochara = legacyGocharaProjection(evaluateGochara(grahas, lagna.signIndex, rest.ashtakavarga, {
    referenceTime: currentGochara.referenceTime, zodiac: basis.zodiacId, nodeModel: basis.nodeModel,
    dashaLord: active?.vimshottari.mahaKey, legacyDoubleTransit: true,
  }));
  const { effectiveOutlook: _eo, ...jupiter } = gochara.jupiter;
  const dashaTransitSynergy = gochara.dasha.natalActivation && jupiter.outlook === 'benefic' && jupiter.bavBindus >= 4
    ? 'strong_auspicious' : gochara.dasha.natalActivation || gochara.dasha.doubleTransit ? 'activated' : 'none';

  const a791Vedic = {
    ...rest,
    basis,
    lagna,
    grahas,
    yogakarakas,
    drishtiNetwork,
    yogas: { ...yogas, verifiedList },
    dashas: { ...baseDashas, firstMahaStartJd: legacyDashasList[0].start, active, vimshottariTimeline },
    doshas: { manglik: { ...doshas.manglik, exemptions, effectiveSeverity: 'cancelled' }, kalaSarpa },
    gochara: { ...gochara, jupiter, dasha: { ...gochara.dasha, dashaTransitSynergy } },
  };

  const { renderHistoricalVedicData } = await import('../src/systems/vedic');
  const archived = JSON.parse(JSON.stringify(current)) as Record<string, any>;
  archived.data.vedic = a791Vedic;
  const sec = archived.data.sections.find((s: { id: string }) => s.id === 'vedic');
  sec.markdown = renderHistoricalVedicData(a791Vedic, current.data.vedic, current.data.input.question)
    .text
    .split('\n\n')
    .filter((b) => !/^【(?:局势要点|任务|限制与任务|限制|问题)】/u.test(b))
    .join('\n\n');
  assert.match(sec.markdown, /火星煞：已豁免/);
  archived.data.markdown = rebuildMingluMarkdown(archived.data.sections, archived.data.omitted);

  for (const dim of archived.data.crossSynthesis.dimensions) {
    if (typeof dim.vedicFocus !== 'string') continue;
    if (dim.id === 'relationships') dim.vedicFocus = dim.vedicFocus.replace('火星煞部分缓和', '火星煞已豁免');
    if (dim.id === 'timing') dim.vedicFocus = dim.vedicFocus.replace('（调整位、受阻）', '（吉位、受阻）');
  }

  const followed = await reprompt({
    method: 'minglu',
    result: archived,
    question: '再核对火星煞豁免',
    prompt: { detailMode: 'full', topic: 'relationships' },
  });
  assert.match(followed.prompt.text, /再核对火星煞豁免/);

  const tampered = JSON.parse(JSON.stringify(archived)) as Record<string, any>;
  for (const dim of tampered.data.crossSynthesis.dimensions) {
    if (dim.id === 'relationships') dim.vedicFocus = dim.vedicFocus.replace('火星煞已豁免', '火星煞重度');
  }
  await assert.rejects(() => reprompt({ method: 'minglu', result: tampered, question: '追问' }), /不一致/);
});
