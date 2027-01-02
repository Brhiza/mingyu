import { vedicDegree } from '../vedic/degree-precision';
import type { VedicData } from '../vedic';
import { evaluateD9DignityState } from '../vedic/dasha-adjudication';
import { evaluateLagnaFunctionalRoles } from '../vedic/analysis';
import { rashiDrishtiSigns } from '../vedic/jaimini';
import { GRAHA_NAMES, RASHIS, type GrahaKey } from '../vedic/constants';
import { MANGALIK_SEVERITY_LABELS, SADE_SATI_LABELS, TRANSIT_OUTLOOK_LABELS, vedicDoubleTransitEvidence } from '../vedic/dosha';
import { clampScore, evaluateSchoolRules, formatCappedList, signals } from './shared';

const DASHA_SYNERGY_LABELS: Record<string, string> = {
  strong_auspicious: '强吉共振',
  activated: '引动激活',
  obstructed: '受阻待通',
  none: '无显性联动',
};

type AnyRec = Record<string, unknown>;
const asRec = (value: unknown): AnyRec | undefined =>
  value && typeof value === 'object' ? (value as AnyRec) : undefined;
const asStr = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const asNum = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
const grahaZh = (key: unknown): string =>
  typeof key === 'string' && key in GRAHA_NAMES ? GRAHA_NAMES[key as GrahaKey].zh : String(key ?? '');

export type VedicSchoolInput = Pick<
  VedicData,
  'basis' | 'lagna' | 'grahas' | 'yogas' | 'shadbala' | 'vargottama' | 'doshas' | 'atmakaraka' | 'charakarakas' | 'karakamshaLagna' | 'dashas' | 'gochara'
> & {
  ashtakavarga?: Partial<VedicData['ashtakavarga']>;
  panchanga?: VedicData['panchanga'];
  grahaYuddha?: ReadonlyArray<{ winnerZh: string; loserZh: string; separationDeg: number }>;
  pushkaraNavamsha?: { matches?: ReadonlyArray<{ key: string; zhName: string; signZh: string; d9SignZh: string }> };
};

function formatPanchangaLine(p: VedicSchoolInput['panchanga']): string {
  if (!p) return '';
  return `五要历(Panchanga)：${p.vara.zh}｜${p.tithi.pakshaZh}第${p.tithi.pakshaDay}日(${p.tithi.sanskrit})`
    + `｜月宿${p.nakshatra.zhCN}${p.nakshatra.pada}足｜常瑜伽${p.nityaYoga.sanskrit}(${p.nityaYoga.nature})｜半月相${p.karana.sanskrit}`;
}

function formatOptionalKpSubLords(data: VedicSchoolInput): string[] {
  const raw = data as unknown as AnyRec;
  const kp = asRec(raw.kp);
  const lagnaRec = asRec(data.lagna);
  const lagnaSub = asRec(kp?.lagna) ?? asRec(lagnaRec?.kp) ?? asRec(lagnaRec?.subLord);
  const lagnaSubLord = asStr(lagnaSub?.subLordZh) ?? asStr(lagnaSub?.subLord) ?? asStr(lagnaRec?.subLordZh);
  const moonRec = asRec(data.grahas.moon);
  const moonSub = asRec(asRec(kp?.grahas)?.moon) ?? asRec(moonRec?.kp) ?? asRec(moonRec?.subLord);
  const moonSubLord = asStr(moonSub?.subLordZh) ?? asStr(moonSub?.subLord) ?? asStr(moonRec?.subLordZh);
  const cusps = Array.isArray(kp?.houses) ? kp.houses : Array.isArray(kp?.cusps) ? kp.cusps : [];
  const seventhCusp = asRec(cusps[6]);
  const tenthCusp = asRec(cusps[9]);
  const seventhSub = asStr(seventhCusp?.subLordZh) ?? asStr(seventhCusp?.subLord);
  const tenthSub = asStr(tenthCusp?.subLordZh) ?? asStr(tenthCusp?.subLord);
  const pieces = signals(
    lagnaSubLord && `上升Sub-lord=${grahaZh(lagnaSubLord)}`,
    moonSubLord && `月亮Sub-lord=${grahaZh(moonSubLord)}`,
    seventhSub && `7宫头Sub-lord=${grahaZh(seventhSub)}`,
    tenthSub && `10宫头Sub-lord=${grahaZh(tenthSub)}`,
  );
  return pieces.length ? [`KP 1/249 宿分主：${pieces.join('、')}`] : [];
}

function formatOptionalJaiminiExtras(data: VedicSchoolInput): string[] {
  const raw = data as unknown as AnyRec;
  const jaimini = asRec(raw.jaimini);
  const al = asRec(jaimini?.arudhaLagna ?? jaimini?.al ?? raw.arudhaLagna);
  const ul = asRec(jaimini?.upapadaLagna ?? jaimini?.ul ?? raw.upapadaLagna);
  const km = asRec(jaimini?.karakamsha ?? raw.karakamshaLagna);
  const eight = Array.isArray(jaimini?.eightKarakas ?? jaimini?.charakarakas8)
    ? (jaimini?.eightKarakas ?? jaimini?.charakarakas8) as unknown[]
    : [];
  const alText = al ? `AL(Arudha Lagna)落${asStr(al.signZh) ?? asStr(al.sign) ?? ''}${asNum(al.houseD1) ? `第${al.houseD1}宫` : ''}${al.exceptionApplied ? '[BPHS例外修正]' : ''}` : '';
  const ulText = ul ? `UL(Upapada)落${asStr(ul.signZh) ?? asStr(ul.sign) ?? ''}${asNum(ul.houseD1) ? `第${ul.houseD1}宫` : ''}${ul.exceptionApplied ? '[BPHS例外修正]' : ''}` : '';
  const kmHouseNum = asNum(km?.houseFromD1Lagna) ?? asNum(km?.houseD1);
  const kmHouse = kmHouseNum ? `；Karakamsha 对应D1第${kmHouseNum}宫` : '';
  const seven = Array.isArray(jaimini?.charakarakas7) ? jaimini.charakarakas7.map(asRec) : [];
  const changes = seven.flatMap(a => {
    const b = eight.map(asRec).find(c => c && c.role === a?.role);
    return a && b && a.key !== b.key ? [a.role + ' ' + a.zhName + '→' + b.zhName] : [];
  });
  const contrast = changes.length ? '（七→八星法换职：' + changes.join('、') + '）'
    : seven.length === 7 && eight.length === 8 ? '（仅增PiK，七个共有职分不变）' : '';
  const rahuRole = eight.map(asRec).find((item) => item && (item.key === 'rahu' || item.planet === 'rahu'));
  const kmSignIdx = asNum(km?.signIndex) ?? asNum(asRec(raw.karakamshaLagna)?.signIndex);
  const drishtiTargets = ([
    ['AK', asNum(data.grahas[data.atmakaraka.key as GrahaKey]?.signIndex)],
    ['AL', asNum(al?.signIndex)],
    ['UL', asNum(ul?.signIndex)],
    ['Karakamsha', kmSignIdx],
  ] as const).flatMap(([label, sIdx]) => {
    if (sIdx === undefined) return [];
    const seen = rashiDrishtiSigns(sIdx).map((t) => RASHIS[t]?.zhCN.replace('座', '') ?? String(t));
    return [`${label}(${RASHIS[sIdx]?.zhCN.replace('座', '')})↔${seen.join('/')}`];
  });
  return signals(
    (alText || ulText) && `Jaimini 映宫：${signals(alText, ulText).join('；')}${kmHouse}`,
    rahuRole && `8-Karaka 对照：罗睺任${asStr(rahuRole.roleZh) ?? asStr(rahuRole.role) ?? '备选征象星'}${contrast}`,
    drishtiTargets.length && `实算 Rashi Drishti：${drishtiTargets.join('；')}`,
  );
}

function collectExtraGocharaVedha(gochara: VedicSchoolInput['gochara']): { summary: string[]; blocked: string[] } {
  const gRec = gochara as unknown as AnyRec;
  const summary: string[] = [];
  const blocked: string[] = [];
  if (gochara.saturn.vedhaActive) {
    const label = gochara.saturn.vedhaKind === 'reverse' ? '反向阻滞' : '过境阻滞';
    const planets = gochara.saturn.vedhaPlanets.map(grahaZh).join('、');
    blocked.push(`土星受第${gochara.saturn.vedhaHouse}宫(${planets})${label}`);
  }
  const planetsMap = asRec(gRec.planets);
  for (const key of ['sun', 'moon', 'mars', 'mercury', 'venus', 'rahu', 'ketu'] as const) {
    const entry = asRec(gRec[key]) ?? asRec(planetsMap?.[key]);
    if (!entry) continue;
    const hMoon = asNum(entry.houseFromMoon);
    const vedhaActive = Boolean(entry.vedhaActive);
    const vedhaHouse = asNum(entry.vedhaHouse);
    const vedhaPlanets = Array.isArray(entry.vedhaPlanets) ? entry.vedhaPlanets.map(grahaZh).join('、') : '';
    const outlook = asStr(entry.effectiveOutlook) ?? asStr(entry.outlook);
    if (hMoon !== undefined && (vedhaActive || outlook === 'benefic')) {
      summary.push(`${grahaZh(key)}(月起${hMoon}宫${vedhaActive ? `·第${vedhaHouse ?? '?'}宫${vedhaPlanets}Vedha阻滞` : '·吉过境无Vedha'})`);
    }
    if (vedhaActive && vedhaPlanets) {
      blocked.push(`${grahaZh(key)}过境受${vedhaPlanets}Vedha阻滞`);
    }
  }
  return { summary, blocked };
}

export function evaluateVedicSchoolAlgorithms(
  data: VedicSchoolInput,
  schools: readonly ('parashari' | 'kp' | 'jaimini' | 'timing')[] | undefined,
) {
  if (!schools?.length) return [];
  const activeYogas = data.yogas.verifiedList.filter((y) => y.present);
  const cancelledYogas = data.yogas.verifiedList.filter((y) => y.cancelled);
  const metShadbala = data.shadbala.ranking.filter((s) => s.meetsMinimum).length;
  const vargottamaCount = data.vargottama.matches.length;
  const sameSignDebilitated = data.vargottama.matches.some((m) => m.dignityState === 'debilitated');
  const manglik = data.doshas.manglik;
  const dk = data.charakarakas.find((c) => c.role.startsWith('DK')) ?? data.charakarakas[data.charakarakas.length - 1];
  const active = data.dashas.active;
  const gochara = data.gochara;

  const bhavaBala = (data.shadbala as { bhavaBala?: { strongestHouse?: number; weakestHouse?: number; houses?: ReadonlyArray<{ house: number; totalVirupas: number }> } }).bhavaBala;
  const shodhyaPinda = data.ashtakavarga?.shodhyaPinda;
  const savByHouse = data.ashtakavarga?.savByHouse;
  const panchangaLine = formatPanchangaLine(data.panchanga);
  const rawRec = data as unknown as AnyRec;
  const lagnaRolesRaw = asRec(rawRec.lagnaFunctionalRoles ?? rawRec.functionalRoles);
  const lagnaRoles = lagnaRolesRaw
    ? {
        yogakarakas: Array.isArray(lagnaRolesRaw.yogakarakas) ? (lagnaRolesRaw.yogakarakas as string[]).map(grahaZh) : [],
        badhakaHouse: asNum(lagnaRolesRaw.badhakaHouse),
        badhakaLord: asStr(lagnaRolesRaw.badhakaLord) ? grahaZh(lagnaRolesRaw.badhakaLord) : '',
        marakaLords: Array.isArray(lagnaRolesRaw.marakaLords) ? (lagnaRolesRaw.marakaLords as string[]).map(grahaZh) : [],
      }
    : typeof (data.lagna as { signIndex?: number }).signIndex === 'number'
      ? (() => {
          const r = evaluateLagnaFunctionalRoles((data.lagna as { signIndex: number }).signIndex);
          return {
            yogakarakas: r.yogakarakas.map(grahaZh),
            badhakaHouse: r.badhakaHouse,
            badhakaLord: grahaZh(r.badhakaLord),
            marakaLords: r.marakaLords.map(grahaZh),
          };
        })()
      : undefined;

  return evaluateSchoolRules('vedic', schools, 'parashari', {
    parashari: () => {
      const d9Fallen = Object.values(data.grahas)
        .filter(g => g.key !== 'rahu' && g.key !== 'ketu' && evaluateD9DignityState(g) === '落陷')
        .map(g => g.zhName + g.d9SignZh);
      const strongBhava = bhavaBala?.houses?.find((h) => h.house === bhavaBala.strongestHouse);
      const weakBhava = bhavaBala?.houses?.find((h) => h.house === bhavaBala.weakestHouse);
      const bhavaNote = bhavaBala?.strongestHouse
        ? `十二宫力(Bhava Bala)：最强第${bhavaBala.strongestHouse}宫(${strongBhava ? Math.round(strongBhava.totalVirupas) : '-'}v)、最弱第${bhavaBala.weakestHouse}宫(${weakBhava ? Math.round(weakBhava.totalVirupas) : '-'}v)`
        : '';
      const pindaRanked = shodhyaPinda?.byPlanet
        ? Object.entries(shodhyaPinda.byPlanet).sort((a, b) => b[1].shodhyaPinda - a[1].shodhyaPinda)
        : [];
      const pindaNote = shodhyaPinda
        ? `八分约简净积(Shodhya Pinda)：总积 ${shodhyaPinda.totalShodhyaPinda}${pindaRanked.length ? `（最高${grahaZh(pindaRanked[0]![0])}${pindaRanked[0]![1].shodhyaPinda}／最低${grahaZh(pindaRanked[pindaRanked.length - 1]![0])}${pindaRanked[pindaRanked.length - 1]![1].shodhyaPinda}）` : ''}`
        : '';
      const savStrong = savByHouse ? savByHouse.map((v, i) => ({ h: i + 1, v })).filter((x) => x.v >= 30).map((x) => `${x.h}宫(${x.v})`) : [];
      const savWeak = savByHouse ? savByHouse.map((v, i) => ({ h: i + 1, v })).filter((x) => x.v <= 25).map((x) => `${x.h}宫(${x.v})`) : [];
      const pushkaraCount = data.pushkaraNavamsha?.matches?.length ?? 0;
      const yuddhaNote = data.grahaYuddha?.length
        ? `行星战争：${data.grahaYuddha.map((w) => `${w.winnerZh}胜${w.loserZh}(${w.separationDeg.toFixed(2)}°)`).join('、')}`
        : '';
      const roleNote = lagnaRoles
        ? `上升功能主星：${lagnaRoles.yogakarakas.length ? `Yogakaraka=${lagnaRoles.yogakarakas.join('、')}；` : ''}障碍主(第${lagnaRoles.badhakaHouse ?? '-'}宫)=${lagnaRoles.badhakaLord}；死穴(Maraka)=${lagnaRoles.marakaLords.join('、')}`
        : '';
      const score = clampScore(52 + activeYogas.length * 8 + metShadbala * 4 + vargottamaCount * 5
        + (pushkaraCount > 0 ? 3 : 0) - cancelledYogas.length * 6 - (manglik.effectiveSeverity === 'high' ? 8 : 0));
      const favSignals = signals(
        activeYogas.length && `D1成立格局${activeYogas.length}项`,
        metShadbala >= 4 && `Shadbala六力达标${metShadbala}/7星`,
        vargottamaCount && `D1/D9同座(Vargottama)${vargottamaCount}处`,
        pushkaraCount && `Pushkara Navamsha吉祥九分${pushkaraCount}处`,
        savStrong.length && `SAV强宫(≥30)：${formatCappedList(savStrong, 4, { unit: '宫' })}`,
        manglik.exemptions.length && `火星煞获${manglik.exemptions.length}项豁免`,
      );
      const riskSignals = signals(
        cancelledYogas.length && `已破格格局${cancelledYogas.length}项`,
        sameSignDebilitated && 'Vargottama见同座落陷，须核Neecha Bhanga',
        d9Fallen.length && `七曜D9落陷：${d9Fallen.join('、')}`,
        manglik.effectiveSeverity !== 'none' && `火星煞净级=${MANGALIK_SEVERITY_LABELS[manglik.effectiveSeverity]}`,
        savWeak.length && `SAV弱宫(≤25)：${formatCappedList(savWeak, 3, { unit: '宫' })}`,
        data.grahaYuddha?.length && yuddhaNote,
      );
      return {
        d1Summary: `D1 成立格局 ${activeYogas.length} 项${activeYogas.length ? `（${activeYogas.slice(0, 3).map((y) => y.zhName).join('、')}${activeYogas.length > 3 ? '等' : ''}）` : ''}，破格 ${cancelledYogas.length} 项`,
        shadbalaSummary: `七曜六力达标 ${metShadbala}/7 颗`,
        d9Summary: `D1/D9 同座 ${vargottamaCount} 处；七曜D9落陷：${d9Fallen.join('、') || '无'}`,
        manglikSummary: `火星煞净级 ${MANGALIK_SEVERITY_LABELS[manglik.effectiveSeverity]}（命中 ${manglik.hitCount} 参考点${manglik.exemptions.length ? `，豁免 ${manglik.exemptions.length} 项` : ''}）`,
        extra: signals(panchangaLine, bhavaNote, pindaNote, roleNote, yuddhaNote),
        favSignals: favSignals.length ? favSignals : ['原局结构平稳'],
        riskSignals: riskSignals.length ? riskSignals : ['未见显性破格或强火星煞'],
        score,
        stance: score >= 70 ? d9Fallen.length ? 'D1格局较强，D9仍见落陷' : 'D1格局与D9根基协同' : score >= 52 ? '舞台与根基并存张力' : '原局承压宜重修守',
        keyConclusion: `D1成立${activeYogas.length}格、六力达标${metShadbala}/7、同座${vargottamaCount}处，综合 ${score}/100。`,
      };
    },
    kp: () => {
      const kpExtras = formatOptionalKpSubLords(data);
      const isKpAyanamsa = data.basis.ayanamsa === 'krishnamurti';
      const lagnaLordDig = data.grahas[data.lagna.nakshatra.lord]?.dignityState ?? '';
      const moonLordDig = data.grahas[data.grahas.moon.nakshatra.lord]?.dignityState ?? '';
      const kpLordBonus = (['own', 'moolatrikona', 'exalted'].includes(lagnaLordDig) ? 5 : lagnaLordDig === 'debilitated' ? -5 : 0)
        + (['own', 'moolatrikona', 'exalted'].includes(moonLordDig) ? 5 : moonLordDig === 'debilitated' ? -5 : 0);
      const score = clampScore(60 + (isKpAyanamsa ? 6 : 0) + (active ? 4 : 0) + (kpExtras.length ? 4 : 0) + kpLordBonus);
      return {
        ayanamsaLabel: `岁差口径：${data.basis.ayanamsaLabel}（交点=${data.basis.nodeModel === 'true' ? '真交点' : '平交点'}）`,
        lagnaNakshatra: `上升落${data.lagna.nakshatra.zhCN}第${data.lagna.nakshatra.pada}足（宿主=${data.lagna.nakshatra.lordZh}）`,
        moonNakshatra: `月亮落${data.grahas.moon.nakshatra.zhCN}第${data.grahas.moon.nakshatra.pada}足（宿主=${data.grahas.moon.nakshatra.lordZh}）`,
        dashaLordSummary: active
          ? `当前大运主星 ${active.vimshottari.maha} / 中运 ${active.vimshottari.antar}（提示：KP 细分 Sub-lord 对岁差和出生时刻极其敏感）`
          : '暂无活跃大运快照',
        extra: signals(...kpExtras, panchangaLine),
        favSignals: [`上升宿主${data.lagna.nakshatra.lordZh}`, `月亮宿主${data.grahas.moon.nakshatra.lordZh}`, ...kpExtras],
        riskSignals: isKpAyanamsa ? ['KP Sub-lord 边界对出生分钟极敏感'] : [`当前岁差非克里希纳穆提（现用 ${data.basis.ayanamsaLabel}），如需严格 KP 可切换至克里希纳穆提岁差`],
        score,
        stance: kpExtras.length ? '星宿与Sub-lord分层已接通' : '星宿宿主分层清晰',
        keyConclusion: `上升宿主${data.lagna.nakshatra.lordZh}、月亮宿主${data.grahas.moon.nakshatra.lordZh}，须结合宫主连结与时刻精确度裁断。`,
      };
    },
    jaimini: () => {
      const jaiminiExtras = formatOptionalJaiminiExtras(data);
      const akStrong = ['own', 'moolatrikona', 'exalted'].includes(data.grahas[data.atmakaraka.key as GrahaKey]?.dignityState ?? '');
      const dkDig = dk ? data.grahas[dk.key as GrahaKey]?.dignityState ?? '' : '';
      const dkBonus = ['own', 'moolatrikona', 'exalted'].includes(dkDig) ? 5 : dkDig === 'debilitated' ? -5 : 0;
      const score = clampScore(60 + (akStrong ? 10 : 0) + dkBonus + (vargottamaCount > 0 ? 5 : 0) + (jaiminiExtras.length ? 5 : 0));
      return {
        akSummary: `灵魂星(AK)：${data.atmakaraka.zhName}（${data.atmakaraka.signZh} ${vedicDegree(data.grahas[data.atmakaraka.key as GrahaKey], 2)}°，D1第${data.atmakaraka.houseD1}宫→D9${data.atmakaraka.d9SignZh}）`,
        dkSummary: dk ? `配偶星(${dk.role})：${dk.zhName}` : '配偶星待列',
        karakamshaSummary: `Karakamsha 上升落 ${data.karakamshaLagna.signZh}`,
        rashiDrishtiHint: 'Rashi Drishti 按基本↔固定(除邻宫)与变动互视参断，注意7星法与含罗睺8星法差异',
        extra: jaiminiExtras,
        favSignals: signals(`AK ${data.atmakaraka.zhName}落D9 ${data.atmakaraka.d9SignZh}`, `Karakamsha ${data.karakamshaLagna.signZh}`, ...jaiminiExtras),
        riskSignals: ['7星法不含罗睺，解读伴侣与事业联动须防与8星法口径混淆'],
        score,
        stance: `AK ${data.atmakaraka.zhName} 领衔灵魂主轴`,
        keyConclusion: `灵魂星${data.atmakaraka.zhName}与Karakamsha ${data.karakamshaLagna.signZh}构成Jaimini核心参照。`,
      };
    },
    timing: () => {
      const saturnHeavy = Boolean(gochara.saturn.sadeSatiPhase || gochara.saturn.dhaiyaType);
      const jupFav = gochara.jupiter.effectiveOutlook === 'benefic' && !gochara.jupiter.vedhaActive;
      const doubleHits = vedicDoubleTransitEvidence(gochara.dasha);
      const vedhaExtra = collectExtraGocharaVedha(gochara);
      const pindaLine = shodhyaPinda ? `Shodhya Pinda 总净积 ${shodhyaPinda.totalShodhyaPinda}` : '';
      const score = clampScore(56 + (jupFav ? 14 : 0) + (gochara.dasha.natalActivation ? 10 : 0) + (doubleHits.length ? 8 : 0)
        - (saturnHeavy ? 10 : 0) - (gochara.jupiter.vedhaActive ? 6 : 0) - (gochara.saturn.vedhaActive ? 4 : 0));
      return {
        dashaSummary: active ? `Vimshottari：${active.vimshottari.maha}大运 / ${active.vimshottari.antar}中运 / ${active.vimshottari.pratyantar}小运` : '参考时刻未处于大运内',
        yoginiSummary: active ? `辅助运限：Yogini ${active.yogini.maha ?? '无'} / Ashtottari ${active.ashtottari.applicable ? `${active.ashtottari.maha}·${active.ashtottari.antar}` : '未适用'}` : '无辅助运限',
        gocharaSummary: `土星(月起第${gochara.saturn.houseFromMoon}宫${gochara.saturn.sadeSatiPhase ? `·${SADE_SATI_LABELS[gochara.saturn.sadeSatiPhase]}` : ''}${gochara.saturn.vedhaActive ? '·受Vedha' : ''})；木星(月起第${gochara.jupiter.houseFromMoon}宫·${TRANSIT_OUTLOOK_LABELS[gochara.jupiter.effectiveOutlook]}${gochara.jupiter.vedhaActive ? '·遇Vedha阻滞' : ''})`,
        doubleTransitSummary: doubleHits.length ? `木土双重过境照临：${doubleHits.join('、')}` : '本期未见木土同时照临大运主、分运主或本命1/7/10宫',
        extra: signals(
          vedhaExtra.summary.length ? `其余曜过境与Vedha：${vedhaExtra.summary.join('；')}` : '',
          gochara.dasha.dashaTransitSynergy !== 'none' ? `大运过境协同=${DASHA_SYNERGY_LABELS[gochara.dasha.dashaTransitSynergy] ?? gochara.dasha.dashaTransitSynergy}` : '',
          pindaLine,
          panchangaLine,
        ),
        favSignals: signals(
          jupFav && '木星过境顺畅无阻滞',
          gochara.dasha.natalActivation && '过境木星照临大运主星本命',
          doubleHits.length && `双重过境激活(${doubleHits.join('、')})`,
        ),
        riskSignals: signals(
          saturnHeavy && '处于土星七年半期或小土星磨砺期',
          gochara.jupiter.vedhaActive && '木星过境受Vedha阻滞降力',
          ...vedhaExtra.blocked,
        ),
        score,
        stance: score >= 68 ? gochara.dasha.dashaTransitSynergy === 'none' ? '过境有利，未见运限协同' : '运限与过境协同激活' : score >= 50 ? '推进中有调整阻力' : '阶段承压宜稳守蓄势',
        keyConclusion: `${active ? `${active.vimshottari.maha}/${active.vimshottari.antar}` : '未入运'}窗口配合过境评定 ${score}/100。`,
      };
    },
  });
}
