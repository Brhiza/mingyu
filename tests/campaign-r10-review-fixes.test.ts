import assert from 'node:assert/strict';
import test from 'node:test';
import { calculate, reprompt } from '../src/core';
import { packRepromptToken } from '../src/compact';
import {
  buildDivinationPayload,
  type DivinationFormStateSnapshot,
} from '../src/app/components/divination/divination-form-helpers';
import { embeddedEphemeris } from '../src/systems/astrology/ephemeris';
import { ASHTAKAVARGA_PLANETS } from '../src/systems/vedic/ashtakavarga';
import { evaluateGochara, legacyGocharaProjection, evaluateKalaSarpa, relativeHouse } from '../src/systems/vedic/dosha';
import { evaluateLegacyYogas } from '../src/systems/vedic/legacy-yogas';
import { GRAHA_NAMES, type GrahaKey } from '../src/systems/vedic/constants';
import { stripQimenHiddenStems } from '../src/systems/qimen/layout';
import { ashtottariAt as legacyAshtottariAt, vimshottariActive as legacyVimshottariActive, vimshottariDashas as legacyVimshottariDashas, yoginiAt as legacyYoginiAt } from 'caelus';

const exactBirth = {
  year: 1990,
  month: 5,
  day: 15,
  clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
  timezone: 8,
};

const unknownBirth = {
  year: 1990,
  month: 5,
  day: 15,
  clock: { kind: 'unknown' as const },
  timezone: 8,
};

const beijingLocation = {
  latitude: 39.9,
  longitude: 116.4,
  locationName: '北京',
};

function rebuildMarkdown(
  sections: Array<{ id: string; title: string; markdown: string }>,
  omitted: Array<{ system: string; reason: string }>,
) {
  const main = ['# 命录综合资料', ...sections.map((section) => `## ${section.title}\n\n${section.markdown}`)].join('\n\n');
  if (!omitted.length) return main;
  const omittedText = omitted.map(({ system, reason }) => `- **${system}**：${reason}`).join('\n');
  return `${main}\n\n## 未计算项目与原因\n\n${omittedText}`;
}

function toA791VedicSnapshot(vedic: Record<string, any>) {
  const {
    shadbala: _shadbala,
    vargottama: _vargottama,
    dashamsha: _dashamsha,
    charakarakas: _charakarakas,
    karakamshaLagna: _karakamshaLagna,
    yogas,
    dashas,
    gochara: currentGochara,
    doshas,
    grahas,
    lagna,
    yogakarakas,
    drishtiNetwork,
    basis,
    ...rest
  } = vedic;

  // 1. 复现 a791a181 古典格局列表
  const verifiedList = evaluateLegacyYogas(lagna, grahas, yogakarakas.planets, drishtiNetwork);

  // 2. 复现 a791a181 达莎大运口径
  const { yoginiTimeline: _yoginiTimeline, ...baseDashas } = dashas;
  const julianDay = basis.julianDay as number;
  const zodiacId = basis.zodiacId;
  const moonLon = embeddedEphemeris.longitude('moon', julianDay, { zodiac: zodiacId });
  const DAY_PER_DASHA_YEAR = 365.25;
  const MS_PER_DAY = 86_400_000;
  const UNIX_EPOCH_JD = 2_440_587.5;
  const targetMs = Date.parse(currentGochara.referenceTime);
  const targetJdUt = targetMs / MS_PER_DAY + UNIX_EPOCH_JD;
  const vim = legacyVimshottariActive(moonLon, julianDay, targetJdUt, DAY_PER_DASHA_YEAR);
  const yog = legacyYoginiAt(embeddedEphemeris, julianDay, targetJdUt, zodiacId);
  const asht = legacyAshtottariAt(embeddedEphemeris, julianDay, targetJdUt, zodiacId);
  const normalizeKey = (raw: string): GrahaKey => {
    const lower = raw.toLowerCase();
    return (Object.keys(GRAHA_NAMES) as GrahaKey[]).find((k) => k === lower || GRAHA_NAMES[k].sanskrit.toLowerCase() === lower) ?? 'sun';
  };
  const mahaKey = normalizeKey(vim?.maha ?? 'sun');
  const antarKey = vim?.antar ? normalizeKey(vim.antar) : null;
  const pratyantarKey = vim?.pratyantar ? normalizeKey(vim.pratyantar) : null;
  const active = antarKey
    ? {
        targetUtcDateTime: new Date(targetMs).toISOString(),
        targetJdUt,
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
          maha: asht.maha ? GRAHA_NAMES[normalizeKey(asht.maha)].zh : null,
          antar: asht.antar ? GRAHA_NAMES[normalizeKey(asht.antar)].zh : null,
        },
      }
    : null;
  const { dashas: legacyDashasList } = legacyVimshottariDashas(moonLon, julianDay, 1, DAY_PER_DASHA_YEAR, 9);
  const jdToIsoUtc = (jd: number) => new Date((jd - UNIX_EPOCH_JD) * MS_PER_DAY).toISOString();
  const vimshottariTimeline = legacyDashasList.map((item: { start: number; end: number }, idx: number) => {
    const clipped = idx === 0 ? julianDay : item.start;
    const startIso = jdToIsoUtc(clipped);
    const endIso = jdToIsoUtc(item.end);
    return {
      ...baseDashas.vimshottariTimeline[idx],
      startIso,
      endIso,
      startYearMonth: startIso.slice(0, 7),
      endYearMonth: endIso.slice(0, 7),
      startJd: Number(clipped.toFixed(6)),
      endJd: Number(item.end.toFixed(6)),
      years: Number(((item.end - clipped) / DAY_PER_DASHA_YEAR).toFixed(2)),
      isActive: Boolean(active && active.targetJdUt >= clipped && active.targetJdUt < item.end),
    };
  });

  // 3. 复现 a791a181 doshas 与 gochara 口径
  const exemptions = (doshas.manglik.exemptions as Array<{ id: string; label: string }>).map(({ id, label }) => ({ id, label }));
  const beneficsId = 'strong_benefics_in_kendra_or_moon';
  const beneficsIndex = exemptions.findIndex(({ id }) => id === beneficsId);
  const oldSaturnRule = doshas.manglik.rawManglik && [1, 4, 7, 8, 12].includes(relativeHouse(grahas.saturn.signIndex, lagna.signIndex));
  if (oldSaturnRule && beneficsIndex < 0) {
    const saturnIndex = exemptions.findIndex(({ id }) => id === 'saturn_aspect_on_mars');
    exemptions.splice(saturnIndex < 0 ? exemptions.length : saturnIndex, 0, { id: beneficsId, label: '' });
  }
  const benefics = exemptions.find(({ id }) => id === beneficsId);
  if (benefics) benefics.label = '月木成四正关系，或土星落入制衡宫位';
  const effectiveSeverity = exemptions.length ? 'cancelled' : doshas.manglik.rawSeverity;
  const longitude = (body: (typeof ASHTAKAVARGA_PLANETS)[number] | 'true_node' | 'mean_node') =>
    embeddedEphemeris.longitude(body, julianDay, { zodiac: zodiacId });
  const kalaSarpa = evaluateKalaSarpa({
    sun: longitude('sun'), moon: longitude('moon'), mars: longitude('mars'), mercury: longitude('mercury'),
    jupiter: longitude('jupiter'), venus: longitude('venus'), saturn: longitude('saturn'),
    rahu: longitude(basis.nodeModel === 'mean' ? 'mean_node' : 'true_node'),
  }, lagna.signIndex, 1, 0);

  const gochara = legacyGocharaProjection(evaluateGochara(grahas, lagna.signIndex, rest.ashtakavarga, {
    referenceTime: currentGochara.referenceTime, zodiac: basis.zodiacId, nodeModel: basis.nodeModel,
    dashaLord: active?.vimshottari.mahaKey, legacyDoubleTransit: true,
  }));
  const { effectiveOutlook: _effectiveOutlook, ...jupiter } = gochara.jupiter;
  const dashaTransitSynergy = gochara.dasha.natalActivation && jupiter.outlook === 'benefic' && jupiter.bavBindus >= 4
    ? 'strong_auspicious' : gochara.dasha.natalActivation || gochara.dasha.doubleTransit ? 'activated' : 'none';

  return {
    ...rest,
    basis,
    lagna,
    grahas,
    yogakarakas,
    drishtiNetwork,
    yogas: { ...yogas, verifiedList },
    dashas: {
      ...baseDashas,
      firstMahaStartJd: legacyDashasList[0].start,
      active,
      vimshottariTimeline,
    },
    doshas: {
      manglik: { ...doshas.manglik, exemptions, effectiveSeverity },
      kalaSarpa,
    },
    gochara: {
      ...gochara,
      jupiter,
      dasha: { ...gochara.dasha, dashaTransitSynergy },
    },
  };
}

test('R10-1: 命录包含奇门终身局且 baseChart 缺少 anGan（a791a181 旧存盘）可通过追问并拒绝篡改', async () => {
  const current = await calculate('minglu', {
    question: '请看奇门终身局与八字',
    birth: exactBirth,
    gender: 'female',
    referenceTime: '2026-06-15T04:00:00Z',
    include: {
      ziwei: false,
      astrolabe: false,
      bazhai: false,
      qizheng: false,
      qimenLifetime: true,
    },
  });

  const archived = JSON.parse(JSON.stringify(current)) as Record<string, any>;
  archived.data.qimenLifetime.baseChart = stripQimenHiddenStems(archived.data.qimenLifetime.baseChart);

  const followed = await reprompt({
    method: 'minglu',
    result: archived,
    question: '细看奇门终身局事业',
  });
  assert.match(followed.prompt.text, /细看奇门终身局事业/);

  const tampered = JSON.parse(JSON.stringify(archived)) as Record<string, any>;
  tampered.data.qimenLifetime.baseChart.jiuGongGe[0].diPanStem =
    tampered.data.qimenLifetime.baseChart.jiuGongGe[0].diPanStem === '甲' ? '癸' : '甲';
  await assert.rejects(
    () => reprompt({ method: 'minglu', result: tampered, question: '追问' }),
    /不一致/,
  );
});

test('R10-2: 命录嵌套旧版（a791a181）vedic/suyao/humanDesign/maya 的存盘（含分节、合参与术语）可通过追问并拒绝篡改', async () => {
  // 1. 逐体系独立验证（含 compact 模式 & full 模式）
  const systems = ['vedic', 'suyao', 'humanDesign', 'maya'] as const;
  for (const sys of systems) {
    const current = await calculate('minglu', {
      question: `综合查看 ${sys}`,
      birth: exactBirth,
      gender: 'female',
      location: beijingLocation,
      referenceTime: '2026-06-15T04:00:00Z',
      include: {
        ziwei: false,
        astrolabe: false,
        bazhai: false,
        qizheng: false,
        qimenLifetime: false,
        [sys]: true,
      },
      prompt: { detailMode: 'compact', topic: 'overview' },
    });

    const archived = JSON.parse(JSON.stringify(current)) as Record<string, any>;

    if (sys === 'vedic') {
      archived.data.vedic = toA791VedicSnapshot(archived.data.vedic);
      const sec = archived.data.sections.find((s: { id: string }) => s.id === 'vedic');
      assert.ok(sec);
      const { renderHistoricalVedicData } = await import('../src/systems/vedic');
      sec.markdown = renderHistoricalVedicData(archived.data.vedic, current.data.vedic, current.data.input.question)
        .text.split('\n\n').filter((block) => !/^【(?:局势要点|任务|限制与任务|限制|问题)】/u.test(block))
        .slice(0, 4).join('\n\n');
      // 同步更新 a791a181 下 crossSynthesis 中 vedicFocus（火星煞已豁免、木星过境取 outlook 吉位）
      for (const dim of archived.data.crossSynthesis.dimensions) {
        if (typeof dim.vedicFocus !== 'string') continue;
        if (dim.id === 'relationships') {
          dim.vedicFocus = dim.vedicFocus.replace('火星煞部分缓和', '火星煞已豁免');
        }
        if (dim.id === 'timing') {
          dim.vedicFocus = dim.vedicFocus.replace('（调整位、受阻）', '（吉位、受阻）');
        }
      }
    }

    if (sys === 'suyao') {
      for (const key of ['year', 'month', 'day'] as const) {
        const rel = archived.data.suyao.timing[key].relation;
        rel.distanceTier = ['近距离', '中距离', '远距离'][rel.sanjiuCircle - 1];
        delete rel.minDistance;
        delete rel.sanjiuCircle;
      }
      const sec = archived.data.sections.find((s: { id: string }) => s.id === 'suyao');
      assert.ok(sec);
      sec.markdown = sec.markdown
        .replace(
          `${archived.data.suyao.timing.year.relation.relation} · 远距离 ·`,
          `${archived.data.suyao.timing.year.relation.relation} · ${archived.data.suyao.timing.year.relation.distanceTier} ·`,
        )
        .replace(
          `${archived.data.suyao.timing.month.relation.relation} · — ·`,
          `${archived.data.suyao.timing.month.relation.relation} · ${archived.data.suyao.timing.month.relation.distanceTier} ·`,
        )
        .replace(
          `${archived.data.suyao.timing.day.relation.relation} · — ·`,
          `${archived.data.suyao.timing.day.relation.relation} · ${archived.data.suyao.timing.day.relation.distanceTier} ·`,
        );
    }

    if (sys === 'humanDesign') {
      delete archived.data.humanDesign.circuitryBalance;
      const overlay = archived.data.humanDesign.transitOverlay;
      if (overlay?.status === 'ok') {
        overlay.electromagneticChannels = overlay.natalNewChannels
          .filter((ch: { natalGatesPresent: number[] }) => ch.natalGatesPresent.length === 1)
          .map((ch: Record<string, unknown>) => ({ ...ch, kind: 'electromagnetic' }));
        delete overlay.companionshipChannels;
        delete overlay.dominanceChannels;
        delete overlay.compromiseChannels;
        delete overlay.natalNewChannels;
      }
      const sec = archived.data.sections.find((s: { id: string }) => s.id === 'human-design');
      assert.ok(sec);
      sec.markdown = sec.markdown
        .replace(/^- 变量四箭头 [^：]+：/m, '- 变量四箭头：')
        .replace(/（Color \d+，Tone \d+）/g, '')
        .replace(/\n- 回路平衡[^\n]*(?:\n- 子回路：[^\n]*)?/g, '')
        .replace(/｜妥协：[^｜\n]+｜纯过境通道：([^｜\n]+)｜本命新增通道：[^\n]+/g, '｜纯过境通道：$1');
    }

    if (sys === 'maya') {
      delete archived.data.maya.personalYear.status;
    }

    archived.data.markdown = rebuildMarkdown(archived.data.sections, archived.data.omitted);

    const followed = await reprompt({
      method: 'minglu',
      result: archived,
      question: `追问 ${sys}`,
      prompt: { detailMode: 'compact', topic: 'timing' },
    });
    assert.match(followed.prompt.text, new RegExp(`追问 ${sys}`));

    // 篡改对应子盘应被拒绝
    const tamperedChart = JSON.parse(JSON.stringify(archived)) as Record<string, any>;
    if (sys === 'vedic') tamperedChart.data.vedic.lagna.signDeg += 1;
    if (sys === 'suyao') tamperedChart.data.suyao.timing.day.isRyohan = !tamperedChart.data.suyao.timing.day.isRyohan;
    if (sys === 'humanDesign') tamperedChart.data.humanDesign.profile.code = '9/9';
    if (sys === 'maya') tamperedChart.data.maya.kin = (tamperedChart.data.maya.kin % 260) + 1;
    await assert.rejects(
      () => reprompt({ method: 'minglu', result: tamperedChart, question: '追问' }),
      /不一致/,
    );

    // 篡改对应 section markdown 应被拒绝
    const tamperedSection = JSON.parse(JSON.stringify(archived)) as Record<string, any>;
    const targetSecId = sys === 'humanDesign' ? 'human-design' : sys;
    const badSec = tamperedSection.data.sections.find((s: { id: string }) => s.id === targetSecId);
    badSec.markdown += '\n- 篡改条目';
    tamperedSection.data.markdown = rebuildMarkdown(tamperedSection.data.sections, tamperedSection.data.omitted);
    await assert.rejects(
      () => reprompt({ method: 'minglu', result: tamperedSection, question: '追问' }),
      /不一致/,
    );
  }

  // 2. detailMode: 'full' + include: { all: true }（覆盖 qimenLifetime + 四新体系完整旧版结构与合参/七政防篡改）
  const fullCurrent = await calculate('minglu', {
    question: '全盘详批',
    birth: exactBirth,
    gender: 'female',
    location: beijingLocation,
    referenceTime: '2026-06-15T04:00:00Z',
    include: { all: true },
    prompt: { detailMode: 'full', topic: 'overview' },
  });
  const fullArchived = JSON.parse(JSON.stringify(fullCurrent)) as Record<string, any>;
  fullArchived.data.qimenLifetime.baseChart = stripQimenHiddenStems(fullArchived.data.qimenLifetime.baseChart);
  fullArchived.data.vedic = toA791VedicSnapshot(fullArchived.data.vedic);
  const { renderHistoricalVedicData } = await import('../src/systems/vedic');
  const fullVedicSec = fullArchived.data.sections.find((s: { id: string }) => s.id === 'vedic');
  fullVedicSec.markdown = renderHistoricalVedicData(
    fullArchived.data.vedic,
    fullCurrent.data.vedic,
    fullCurrent.data.input.question,
  ).text.split('\n\n').filter((block) => !/^【(?:局势要点|任务|限制与任务|限制|问题)】/u.test(block)).join('\n\n');
  for (const dim of fullArchived.data.crossSynthesis.dimensions) {
    if (typeof dim.vedicFocus !== 'string') continue;
    if (dim.id === 'relationships') dim.vedicFocus = dim.vedicFocus.replace('火星煞部分缓和', '火星煞已豁免');
    if (dim.id === 'timing') dim.vedicFocus = dim.vedicFocus.replace('（调整位、受阻）', '（吉位、受阻）');
  }
  for (const pair of fullArchived.data.crossSynthesis.pairedCorroborations) {
    for (const item of pair.items) {
      item.signals = item.signals.map((sig: string) => sig.replace('（调整位、受阻）', '（吉位、受阻）'));
    }
  }
  for (const key of ['year', 'month', 'day'] as const) {
    const rel = fullArchived.data.suyao.timing[key].relation;
    rel.distanceTier = ['近距离', '中距离', '远距离'][rel.sanjiuCircle - 1];
    delete rel.minDistance;
    delete rel.sanjiuCircle;
  }
  const fullSuyaoSec = fullArchived.data.sections.find((s: { id: string }) => s.id === 'suyao');
  fullSuyaoSec.markdown = fullSuyaoSec.markdown
    .replace(
      `${fullArchived.data.suyao.timing.year.relation.relation} · 远距离 ·`,
      `${fullArchived.data.suyao.timing.year.relation.relation} · ${fullArchived.data.suyao.timing.year.relation.distanceTier} ·`,
    )
    .replace(
      `${fullArchived.data.suyao.timing.month.relation.relation} · — ·`,
      `${fullArchived.data.suyao.timing.month.relation.relation} · ${fullArchived.data.suyao.timing.month.relation.distanceTier} ·`,
    )
    .replace(
      `${fullArchived.data.suyao.timing.day.relation.relation} · — ·`,
      `${fullArchived.data.suyao.timing.day.relation.relation} · ${fullArchived.data.suyao.timing.day.relation.distanceTier} ·`,
    );
  delete fullArchived.data.humanDesign.circuitryBalance;
  const fullHdOverlay = fullArchived.data.humanDesign.transitOverlay;
  if (fullHdOverlay?.status === 'ok') {
    fullHdOverlay.electromagneticChannels = fullHdOverlay.natalNewChannels
      .filter((ch: { natalGatesPresent: number[] }) => ch.natalGatesPresent.length === 1)
      .map((ch: Record<string, unknown>) => ({ ...ch, kind: 'electromagnetic' }));
    delete fullHdOverlay.companionshipChannels;
    delete fullHdOverlay.dominanceChannels;
    delete fullHdOverlay.compromiseChannels;
    delete fullHdOverlay.natalNewChannels;
  }
  const fullHdSec = fullArchived.data.sections.find((s: { id: string }) => s.id === 'human-design');
  fullHdSec.markdown = fullHdSec.markdown
    .replace(/^- 变量四箭头 [^：]+：/m, '- 变量四箭头：')
    .replace(/（Color \d+，Tone \d+）/g, '')
    .replace(/\n- 回路平衡[^\n]*(?:\n- 子回路：[^\n]*)?/g, '')
    .replace(/｜妥协：[^｜\n]+｜纯过境通道：([^｜\n]+)｜本命新增通道：[^\n]+/g, '｜纯过境通道：$1');
  delete fullArchived.data.maya.personalYear.status;
  fullArchived.data.markdown = rebuildMarkdown(fullArchived.data.sections, fullArchived.data.omitted);

  const followedFull = await reprompt({
    method: 'minglu',
    result: fullArchived,
    question: '全盘旧存盘追问',
    prompt: { detailMode: 'full', topic: 'career' },
  });
  assert.match(followedFull.prompt.text, /全盘旧存盘追问/);

  const tamperedSynthesis = JSON.parse(JSON.stringify(fullArchived)) as Record<string, any>;
  tamperedSynthesis.data.crossSynthesis.note = '伪造合参注记';
  await assert.rejects(
    () => reprompt({ method: 'minglu', result: tamperedSynthesis, question: '追问' }),
    /不一致/,
  );

  const tamperedQizheng = JSON.parse(JSON.stringify(fullArchived)) as Record<string, any>;
  tamperedQizheng.data.qizheng.mingZhu = tamperedQizheng.data.qizheng.mingZhu === '水' ? '火' : '水';
  await assert.rejects(
    () => reprompt({ method: 'minglu', result: tamperedQizheng, question: '追问' }),
    /不一致/,
  );
});

test('R10-3: 独立紫微未知出生时刻（unknown candidates）旧版 reference 缺少 decadalPeriod/monthLabel 可通过追问并拒绝篡改', async () => {
  const input = {
    question: '未知时辰下 2025 年运势如何？',
    birth: unknownBirth,
    gender: 'female' as const,
    referenceTime: '2025-01-01T00:00:00Z',
    includeTimeline: true,
  };
  const current = await calculate('ziwei', input);
  assert.ok('unknown' in (current.data as Record<string, unknown>));

  // 1. a791a181 形式：仅省略 decadalPeriod 与 monthLabel（保留 yearlyTimeline / monthlyTimeline）
  const archivedA791 = JSON.parse(JSON.stringify(current.data)) as {
    unknown: { candidates: Array<{ chart: { reference?: Record<string, any> } }> };
  };
  for (const candidate of archivedA791.unknown.candidates) {
    assert.ok(candidate.chart.reference);
    delete candidate.chart.reference.decadalPeriod;
    delete candidate.chart.reference.monthLabel;
  }

  const tokenA791 = await packRepromptToken({ ...current, data: archivedA791 });
  const followedA791 = await reprompt({
    method: 'ziwei',
    repromptToken: tokenA791,
    question: '再细看候选时段流年',
  });
  assert.match(followedA791.prompt.text, /再细看候选时段流年/);

  // 2. 更早无时间线形式：一并省略 yearlyTimeline / monthlyTimeline（同时覆盖默认无 includeTimeline 的候选盘）
  const archivedPreTimeline = JSON.parse(JSON.stringify(archivedA791)) as typeof archivedA791;
  for (const candidate of archivedPreTimeline.unknown.candidates) {
    delete candidate.chart.reference!.yearlyTimeline;
    delete candidate.chart.reference!.monthlyTimeline;
  }
  const followedPre = await reprompt({
    method: 'ziwei',
    result: { ...current, data: archivedPreTimeline },
    question: '追问早年快照',
  });
  assert.match(followedPre.prompt.text, /追问早年快照/);

  const noTimeline = await calculate('ziwei', {
    question: '未知时辰下 2025 年运势如何？',
    birth: unknownBirth,
    gender: 'female' as const,
    referenceTime: '2025-01-01T00:00:00Z',
  });
  const archivedNoTimeline = JSON.parse(JSON.stringify(noTimeline.data)) as typeof archivedA791;
  for (const candidate of archivedNoTimeline.unknown.candidates) {
    delete candidate.chart.reference!.decadalPeriod;
    delete candidate.chart.reference!.monthLabel;
  }
  const followedNoTimeline = await reprompt({
    method: 'ziwei',
    result: { ...noTimeline, data: archivedNoTimeline },
    question: '无时间线候选追问',
  });
  assert.match(followedNoTimeline.prompt.text, /无时间线候选追问/);

  // 3. 篡改候选 chart 的 yearlyTimeline（存在时不可绕过校验）或 annual.stem 应拒绝
  const tamperedTimeline = JSON.parse(JSON.stringify(archivedA791)) as typeof archivedA791;
  tamperedTimeline.unknown.candidates[0]!.chart.reference!.yearlyTimeline[0].age += 1;
  const tamperedTimelineToken = await packRepromptToken({ ...current, data: tamperedTimeline });
  await assert.rejects(() => reprompt({
    method: 'ziwei',
    repromptToken: tamperedTimelineToken,
    question: '追问',
  }), { code: 'REPROMPT_SNAPSHOT_TAMPERED' });

  const tamperedAnnual = JSON.parse(JSON.stringify(archivedPreTimeline)) as typeof archivedPreTimeline;
  tamperedAnnual.unknown.candidates[0]!.chart.reference!.layers.yearly.heavenlyStem =
    tamperedAnnual.unknown.candidates[0]!.chart.reference!.layers.yearly.heavenlyStem === '甲' ? '乙' : '甲';
  await assert.rejects(() => reprompt({
    method: 'ziwei',
    result: { ...current, data: tamperedAnnual },
    question: '追问',
  }), /不一致/);
});

test('R10-4: 浏览器端古典卜卦对海外地点输出 UTC 时刻，按当地经度太阳日计行星日主而非北京时间', async () => {
  // 2026-01-16 05:00 (+08:00) = 2026-01-15T21:00:00.000Z：北京已是周五（金星），火奴鲁鲁仍是周四（木星）
  const form = {
    method: 'horary',
    question: '海外签约时机如何？',
    timeMode: 'custom',
    customDate: '2026-01-16',
    customTime: '05:00',
    liveNowDate: new Date('2026-01-15T21:00:00.000Z'),
    placeLatitude: 21.3069,
    placeLongitude: -157.8583,
    horaryQuesitedHouse: 7,
    horaryHouseSystem: 'regiomontanus',
  } as DivinationFormStateSnapshot;

  const payload = buildDivinationPayload(form);
  assert.equal(payload.divinationTime, '2026-01-15T21:00:00.000Z');

  const fromUi = await calculate('horary', payload as Parameters<typeof calculate>[1]);
  const directUtc = await calculate('horary', {
    question: '海外签约时机如何？',
    divinationTime: '2026-01-15T21:00:00Z',
    horary: {
      latitude: 21.3069,
      longitude: -157.8583,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus',
    },
  });
  const sameInstantBeijingOffset = await calculate('horary', {
    question: '海外签约时机如何？',
    divinationTime: '2026-01-16T05:00:00+08:00',
    horary: {
      latitude: 21.3069,
      longitude: -157.8583,
      quesitedHouse: 7,
      houseSystem: 'regiomontanus',
    },
  });

  const uiData = fromUi.data as { planetaryHour: { dayRuler: string; hourRuler: string }; radicality: { isRadical: boolean } };
  const utcData = directUtc.data as typeof uiData;
  const offsetData = sameInstantBeijingOffset.data as typeof uiData;

  assert.equal(uiData.planetaryHour.dayRuler, 'jupiter');
  assert.equal(utcData.planetaryHour.dayRuler, 'jupiter');
  assert.equal(offsetData.planetaryHour.dayRuler, 'jupiter');
  assert.equal(uiData.planetaryHour.hourRuler, utcData.planetaryHour.hourRuler);
  assert.equal(offsetData.planetaryHour.hourRuler, utcData.planetaryHour.hourRuler);
  assert.equal(uiData.radicality.isRadical, utcData.radicality.isRadical);
  assert.equal(offsetData.radicality.isRadical, utcData.radicality.isRadical);
});
