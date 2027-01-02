import { formatOrb, normalizeLongitude as normDeg, signedLongitudeOffset, zodiacSignIndex, formatZodiacDegree, houseCuspDirection } from '../astronomy/circle-math';
import { formatSignDeg, HORARY_OOB_LIMIT_DEG, horaryDignityScore, horaryHouseLabel, horaryRulersAt, signFromLon, SIGN_ZH } from './radicality-dignity';
import { formatCappedList } from '../shared/list-format';
import copy from '../astrology/data/horary-interpretation.json';
import horaryDataTables from '../astrology/horary-tables.json';
import horaryData from '../classics/data/horary.json';
import {
  CLASSICAL_PLANETS,
  TRADITIONAL_RULER_BY_SIGN,
  WESTERN_PLANET_NAMES_ZH as PLANET_ZH,
  WESTERN_SIGNS_ZH,
  type ClassicalPlanet,
} from '../astrology/constants';
import type { z } from 'zod';
import { formatSchoolGuidance } from '../../prompt/prompt-selection';
import type { horaryInput } from '../../schemas/index';
import { horaryAspectRows, horaryRoles } from './significator-roles';
import { formatClassicExcerpts, type ClassicExcerpt } from '../classics/types';
import { evaluateHorarySchoolAlgorithms } from '../school-algorithms/astrology-horary';
import { formatSchoolAlgorithmSection } from '../school-algorithms/format';
import { bulletList, formatSections, kvLines } from '../shared/declarative';
import { stripNegatedClauses, stripQuestionBackground } from '../question-context';
import { formatHoraryTime, formatPlanetaryHour } from './time-format';
import { forecastClockNote } from '../astrology/western-clock';
import { digestHorary } from '../situation-digest/horary';
import type { DigestRecord } from '../situation-digest/types';
import {
  ASPECT_NAME_ZH,
  HORARY_SCHOOL_LABELS,
  evaluateReceptionBetween,
  type HoraryAspectRecord,
  type PlanetHoraryStatus,
  type RulersByPlanet,
} from './ephemeris-events';
import {
  buildSignificatorReceptionLines,
  horaryAspectLookup,
  type RenderableHoraryData,
  type RenderableHoraryMoonItem,
} from './reception-render';
import {
  adjudicateHoraryPerfectionPath,
  buildMoonBridgeNote,
  buildUpcomingMoonSeqLine,
} from './perfection-render';
import { buildHoraryTopicFocusBlock } from './topic-focus';

export { adjudicateHoraryPerfectionPath, type RenderableHoraryData };

type Input = z.infer<typeof horaryInput>;
const HORARY_CLASSICS = horaryData as readonly ClassicExcerpt[];
const ANGULARITY_ZH: Record<string, string> = horaryDataTables.ANGULARITY_ZH;
const PHASE_ZH: Record<string, string> = horaryDataTables.PHASE_ZH;

export function formatHoraryClassics(
  include?: boolean,
  data?: Pick<RenderableHoraryData, 'strictures' | 'voidOfCourse' | 'significatorAspects' | 'lightTransfers' | 'mutualReceptions' | 'planets'>,
): string {
  if (!include) return '';
  if (!data) {
    return formatClassicExcerpts(HORARY_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
  }
  const hasEarlyLateAsc = data.strictures.some((s) => s.code === 'asc_early' || s.code === 'asc_late');
  const hasSaturnOrVia = data.strictures.some((s) => ['saturn_h1', 'saturn_h7', 'via_combusta_moon', 'via_combusta_asc'].includes(s.code));
  const hasSolar = Object.values(data.planets).some((p) => p.solarCondition !== null);
  const aspects = [data.significatorAspects.querentToQuesited, data.significatorAspects.moonToQuesited, data.significatorAspects.moonToQuerent];
  const hasObstruction = aspects.some((a) => a?.perfection && ['prohibited', 'frustrated', 'refranation', 'sign_exit_before_perfection'].includes(a.perfection.status));
  const picked = HORARY_CLASSICS.filter((entry) => {
    const title = entry.title ?? '';
    if (title.includes('入相、光线传递')) return true;
    if (title.includes('上升早晚、土星七宫')) return data.strictures.length > 0;
    if (title.includes('上升早晚度数')) return hasEarlyLateAsc;
    if (title.includes('土星守一七')) return hasSaturnOrVia;
    if (title.includes('月亮空亡')) return data.voidOfCourse.isVoid;
    if (title.includes('Cazimi')) return hasSolar;
    if (title.includes('禁止（Prohibition）')) return hasObstruction;
    if (title.includes('第三方关系转宫')) return false;
    return false;
  }).slice(0, 5);
  return formatClassicExcerpts(picked.length ? picked : HORARY_CLASSICS.slice(0, 4), '典籍片段', copy.classics);
}

export function renderHoraryPrompt(data: RenderableHoraryData, question: string, options?: Input['prompt']) {
  const fmtMoonItem = (m: RenderableHoraryMoonItem | null) =>
    !m
      ? '无'
      : typeof m.julianDay === 'number' && Number.isFinite(m.julianDay)
        ? `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（起盘距正相 ${formatOrb(m.orbDeg)}°，成相 ${formatHoraryTime(data, m.julianDay)}［物理成相时刻，非现实事件日期］）`
        : `${ASPECT_NAME_ZH[m.aspect] ?? m.aspect} ${PLANET_ZH[m.other]}（容许度 ${formatOrb(m.orbDeg)}°）`;
  const perfectionLabels = copy.perfectionLabels;
  const fmtPerfection = (perf: NonNullable<HoraryAspectRecord['perfection']>) => {
    const instant = formatHoraryTime(data, perf.julianDay);
    if (perf.status === 'perfects') return `${perfectionLabels.perfects} ${instant}［物理成相，非事件日期］`;
    if (perf.status === 'prohibited' || perf.status === 'frustrated') {
      const aspName = ASPECT_NAME_ZH[perf.aspect] ?? perf.aspect;
      return `${perfectionLabels[perf.status]} ${instant}（${PLANET_ZH[perf.intervened]}先与${PLANET_ZH[perf.blocker]}成${aspName}）`;
    }
    if (perf.status === 'refranation') {
      const stNote = perf.stationJulianDay !== null
        ? `另检出停驻 ${formatHoraryTime(data, perf.stationJulianDay)}` : '未核实单星停逆';
      return `${perfectionLabels.refranation} ${instant}（相对速度反转，${PLANET_ZH[perf.blocker]}变速主导，${stNote}）`;
    }
    return `${perfectionLabels.sign_exit_before_perfection} ${instant}（${PLANET_ZH[perf.blocker]}先行出座）`;
  };
  const roles = horaryRoles(data.querentLord, data.quesitedLord);
  const fmtAsp = (a: HoraryAspectRecord | null, label: string) =>
    a
      ? `- ${label}：${PLANET_ZH[a.from]} ${ASPECT_NAME_ZH[a.aspect] ?? a.aspect} ${PLANET_ZH[a.to]} ｜ 状态=${PHASE_ZH[a.phase] ?? a.phase} ｜ 容许度=${formatOrb(a.orb)}°${a.perfection ? ` ｜ ${fmtPerfection(a.perfection)}` : ''}`
      : `- ${label}：无容许度内托勒密相位`;

  const sunLon = data.planets.sun.lon;
  const sunSpeed = data.planets.sun.speed;
  const solarDirTag = (st: PlanetHoraryStatus) => {
    const diff = signedLongitudeOffset(st.lon, sunLon);
    const dSep = diff * (st.speed - sunSpeed);
    return Math.abs(dSep) < 1e-5 ? '' : dSep < 0 ? '入灼逼近' : '出灼远离';
  };
  const housesByRuler = new Map<ClassicalPlanet, number[]>();
  if (data.cusps?.length === 12) {
    for (let h = 1; h <= 12; h++) {
      const ruler = TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(data.cusps[h - 1]!)];
      const arr = housesByRuler.get(ruler) ?? [];
      arr.push(h);
      housesByRuler.set(ruler, arr);
    }
  }
  const planetLines = CLASSICAL_PLANETS.map((p) => {
    const st = data.planets[p];
    const flags: string[] = [];
    if (st.retrograde) flags.push('逆行℞');
    if (st.solarCondition === 'cazimi') flags.push('日核/日心(≤17′)');
    else if (st.solarCondition === 'combust' || st.solarCondition === 'under_beams') {
      const dir = solarDirTag(st);
      const base = st.solarCondition === 'combust' ? '焦伤' : '日光掩蔽';
      flags.push(dir ? `${base}(${dir})` : base);
    }
    if (st.viaCombusta) flags.push('燃烧之路');
    if (st.outOfBounds) {
      const rounded = Number(st.declinationDeg.toFixed(4));
      const value = Math.abs(rounded) > HORARY_OOB_LIMIT_DEG ? rounded : st.declinationDeg;
      flags.push(`赤纬出界(OOB) ${value}°（绝对值超过固定阈值${HORARY_OOB_LIMIT_DEG}°）`);
    }
    if (st.besieged) flags.push('火土夹击');
    flags.push(st.inSect ? '得时' : '失时');
    const bd = st.dignityBreakdown;
    if ((st.house === 6 || st.house === 12) && !st.inSect && (bd.detriment < 0 || bd.fall < 0)) {
      const debLabel = [bd.detriment < 0 ? '失势' : '', bd.fall < 0 ? '落陷' : ''].filter(Boolean).join('/');
      flags.push(`后天受困(凶果宫+失时/${debLabel})`);
    }
    const ruledHouses = housesByRuler.get(p);
    const ruledTag = ruledHouses?.length ? `(${ruledHouses.join('/')}宫主)` : '';
    const mutualPartners = data.mutualReceptions
      .filter((m) => m.type === 'major_mutual' && (m.planetA === p || m.planetB === p))
      .map((m) => PLANET_ZH[m.planetA === p ? m.planetB : m.planetA]);
    const mutualDebLabel = [bd.fall < 0 ? '落陷' : '', bd.detriment < 0 ? '失势' : '', bd.peregrine ? '游走' : ''].filter(Boolean).join('/') || '弱势';
    const cadentLimitNote = (st.house === 6 || st.house === 12) ? '，但落6/12果宫仍受后天无力施为局限' : '';
    const mutualNote = mutualPartners.length ? `［含与${mutualPartners.join('、')}庙旺强互容缓和${mutualDebLabel}折损${cadentLimitNote}］` : '';
    const dignityParts = [
      bd.rulership ? `庙+${bd.rulership}` : '', bd.exaltation ? `旺+${bd.exaltation}` : '',
      bd.triplicity ? `三+${bd.triplicity}` : '', bd.term ? `界+${bd.term}` : '', bd.face ? `面+${bd.face}` : '',
      bd.detriment ? `失势${bd.detriment}` : '', bd.fall ? `落陷${bd.fall}` : '', bd.peregrine ? '游走-5' : '',
    ].filter(Boolean);
    return `- ${st.nameZh}：${st.formattedDeg}${ruledTag} ｜ ${st.house && st.angularity ? `第${st.house}宫(${ANGULARITY_ZH[st.angularity] ?? st.angularity})` : '宫位退化'} ｜ 尊贵分=${bd.total}${dignityParts.length ? `(${dignityParts.join('/')})` : ''}${mutualNote} ｜ ${flags.join('，')}`;
  }).join('\n');

  const receptionLines = buildSignificatorReceptionLines(data, question);
  const schoolSection = formatSchoolGuidance(options?.schools, HORARY_SCHOOL_LABELS, copy.school);
  const digestLines = digestHorary(data as unknown as DigestRecord);

  const formatDegInSign = (lon: number) => {
    const { sign, signDeg } = signFromLon(lon);
    return formatSignDeg(SIGN_ZH[sign], signDeg).replace(' ', '').replace("'", '′');
  };
  const fortunePt = (data as { partOfFortune?: { sign: string; signIndex?: number; longitude?: number; degreeInSign: number; house?: number; ruler?: string } }).partOfFortune;
  const fortuneLine = fortunePt
    ? `- 卜卦福点（Part of Fortune）：${fortunePt.sign}${formatZodiacDegree(fortunePt.degreeInSign, 2)}°${fortunePt.house ? `（第${fortunePt.house}宫` : '（'}${fortunePt.ruler ? `·定位星${PLANET_ZH[fortunePt.ruler as keyof typeof PLANET_ZH] ?? fortunePt.ruler}` : ''}）。`
    : '';
  const fortuneLon = (() => {
    if (!fortunePt) return null;
    if (typeof fortunePt.longitude === 'number' && Number.isFinite(fortunePt.longitude)) return fortunePt.longitude;
    const idx = typeof fortunePt.signIndex === 'number' ? fortunePt.signIndex : WESTERN_SIGNS_ZH.indexOf(fortunePt.sign);
    return idx >= 0 ? normDeg(idx * 30 + fortunePt.degreeInSign) : null;
  })();
  const axisMirrorLines: string[] = [];
  const mirrors = data.significatorAntiscia;
  const mirrorLines = mirrors ? Object.entries(copy.mirrors).flatMap(([key, label]) => {
    const axis = key === 'antiscia' ? 180 : 360;
    return mirrors[key as keyof typeof copy.mirrors].map(({ source, target, deviation }) => {
      const src = data.planets[source];
      const tgt = data.planets[target];
      const mLon = normDeg(axis - src.lon);
      const mDiff = signedLongitudeOffset(mLon, tgt.lon);
      const dSep = mDiff * (-src.speed - tgt.speed);
      const phaseTag = Math.abs(dSep) < 1e-5 ? '' : dSep < 0 ? '，入相' : '，出相';
      return `- ${label}：${PLANET_ZH[source]} → ${PLANET_ZH[target]}，偏差 ${deviation.toFixed(2)}°${phaseTag}（映位 ${formatDegInSign(mLon)}）。`;
    });
  }) : [];
  // 整宫宫首是星座起点，不能用一、十宫首替代缺失的 ASC 或 MC。
  const axisAngles = [
    { name: '上升(ASC)', lon: data.asc?.lon },
    { name: '天顶(MC)', lon: data.mc?.lon },
  ];
  const sigPlanets = [...new Set([data.querentLord, 'moon' as const, data.quesitedLord].filter((p): p is keyof typeof data.planets => Boolean(p)))];
  const extraMirrorPlanets = data.cusps?.length === 12
    ? [...new Set([4, 7, 9, 10].map((h) => TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(data.cusps![h - 1]!)]).filter((p) => !sigPlanets.includes(p)))]
    : [];
  const mirrorSources = [...sigPlanets, ...extraMirrorPlanets];
  for (const sig of mirrorSources) {
    const src = data.planets[sig];
    const isCore = sigPlanets.includes(sig);
    for (const ax of axisAngles) {
      if (typeof ax.lon !== 'number' || !Number.isFinite(ax.lon)) continue;
      for (const [axis, label] of [[180, '映点'], [360, '反映点']] as const) {
        const mLon = normDeg(axis - src.lon);
        const diff = Math.abs(signedLongitudeOffset(mLon, ax.lon));
        if (diff <= 1) {
          axisMirrorLines.push(`- ${isCore ? '四轴' : '辅宫主对四轴'}${label}：${PLANET_ZH[sig]} → ${ax.name}，偏差 ${diff.toFixed(2)}°（映位 ${formatDegInSign(mLon)}）。`);
        }
      }
    }
    if (isCore && fortuneLon !== null) {
      for (const [axis, label] of [[180, '映点'], [360, '反映点']] as const) {
        const mLon = normDeg(axis - src.lon);
        const diff = Math.abs(signedLongitudeOffset(mLon, fortuneLon));
        if (diff <= 1) {
          axisMirrorLines.push(`- 福点${label}：${PLANET_ZH[sig]} → 福点，偏差 ${diff.toFixed(2)}°（映位 ${formatDegInSign(mLon)}）。`);
        }
      }
    }
    if (isCore && data.cusps?.length === 12) {
      for (let h = 2; h <= 12; h++) {
        if (h === 10 || h === 4 || h === 7) continue;
        const cLon = data.cusps[h - 1]!;
        for (const [axis, label] of [[180, '映点'], [360, '反映点']] as const) {
          const mLon = normDeg(axis - src.lon);
          const diff = Math.abs(signedLongitudeOffset(mLon, cLon));
          if (diff <= 1) {
            axisMirrorLines.push(`- 宫首${label}：${PLANET_ZH[sig]} → 第${h}宫首，偏差 ${diff.toFixed(2)}°（映位 ${formatDegInSign(mLon)}）。`);
          }
        }
      }
    }
  }
  mirrorLines.push(...axisMirrorLines);

  const cuspsLine = (() => {
    if (data.cusps?.length !== 12) return '';
    const cusps = data.cusps;
    const base = `\n- 十二宫首与宫主：${cusps.map((lon, idx) => {
      const si = zodiacSignIndex(lon);
      const deg = formatZodiacDegree(lon - si * 30, 1);
      return `${idx + 1}宫${WESTERN_SIGNS_ZH[si]}${deg}°(主${PLANET_ZH[TRADITIONAL_RULER_BY_SIGN[si]]})`;
    }).join('｜')}`;
    const semanticQuestion = stripNegatedClauses(stripQuestionBackground(question));
    const isComplianceQuery = /合规|资质|审批|复议|申诉|裁决|监管|牌照|执照|备案/u.test(semanticQuestion);
    const derived = data.quesitedHouse === 7 && !isComplianceQuery
      ? '\n- 转宫参考：第8宫为对方第2宫（对方财务/筹码），第10宫为合作前景，第1宫为问卜方自身。'
      : '';
    const hasSubEntity = /子公司|派生|分支|附属/u.test(semanticQuestion);
    const appeal = /复议|申诉|审批|裁决|仲裁|官方|官司|诉讼|判决|合规|监管/u.test(semanticQuestion)
      ? `\n- 审批/复议辅象：10宫主（${PLANET_ZH[TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(cusps[9])]]}·主审/官方裁决）、9宫主（${PLANET_ZH[TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(cusps[8])]]}·法规/法务合规）、4宫主（${PLANET_ZH[TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(cusps[3])]]}·终局结果）${hasSubEntity ? `、5宫主（${PLANET_ZH[TRADITIONAL_RULER_BY_SIGN[zodiacSignIndex(cusps[4])]]}·子公司/派生实体）` : ''}；本宫直断锁：全程一律依所设本宫主星直断，严禁自行转宫重定主星。`
      : '';
    const direction = houseCuspDirection(cusps);
    const cusp5DegHints = CLASSICAL_PLANETS.flatMap((p) => {
      const st = data.planets?.[p];
      if (!direction || !st?.house) return [];
      const nextIdx = st.house % 12;
      const dist = normDeg(direction * (cusps[nextIdx] - st.lon));
      return dist > 0 && dist <= 5
        ? [`${st.nameZh}距第${nextIdx + 1}宫首仅${dist.toFixed(2)}°（依Lilly 5°规则兼参第${nextIdx + 1}宫）`]
        : [];
    });
    const cusp5Line = cusp5DegHints.length ? `\n- 宫首5°规则提示：${cusp5DegHints.join('；')}` : '';
    return `${base}${derived}${appeal}${cusp5Line}`;
  })();

  const termDiffNote = (() => {
    if (!data.planets) return '';
    const dayFlag = data.sect === 'day';
    const curMode = data.input?.horary?.termsMode === 'ptolemaic' ? 'ptolemaic' : 'egyptian';
    const altMode = curMode === 'ptolemaic' ? 'egyptian' : 'ptolemaic';
    const ptolemaic = curMode === 'ptolemaic';
    const curRulers = Object.fromEntries(CLASSICAL_PLANETS.map((pl) => [pl, horaryRulersAt(data.planets[pl].lon, dayFlag, curMode)])) as RulersByPlanet;
    const altRulers = Object.fromEntries(CLASSICAL_PLANETS.map((pl) => [pl, horaryRulersAt(data.planets[pl].lon, dayFlag, altMode)])) as RulersByPlanet;
    const checkTargets = [...new Set<ClassicalPlanet>([data.querentLord, data.quesitedLord, 'moon'].filter((p): p is ClassicalPlanet => Boolean(p)))];
    const diffs = checkTargets.flatMap((p) => {
      const st = data.planets[p];
      if (!st) return [];
      const curTerm = curRulers[p].term;
      const altTerm = altRulers[p].term;
      if (curTerm === altTerm) return [];
      const delta = horaryDignityScore(p, altRulers[p]).total - horaryDignityScore(p, curRulers[p]).total;
      const deltaNote = delta === 0 ? '分值不变' : `尊贵分${delta > 0 ? '+' : ''}${delta}`;
      const roles = [p === data.querentLord && '1宫主', p === data.quesitedLord && '事体主'].filter(Boolean);
      return [`${roles.join('兼')}${st.nameZh}(${ptolemaic ? '托勒密' : '埃及'}${PLANET_ZH[curTerm]}→${ptolemaic ? '埃及' : '托勒密'}${PLANET_ZH[altTerm]})[${deltaNote}]`];
    });
    if (!diffs.length) return '';
    const recChanges: string[] = [];
    for (const p of checkTargets) {
      if (curRulers[p].term === altRulers[p].term) continue;
      for (const other of CLASSICAL_PLANETS) {
        if (other === p) continue;
        const curRec = evaluateReceptionBetween(p, other, curRulers);
        const altRec = evaluateReceptionBetween(p, other, altRulers);
        const curHasTerm = Boolean(curRec?.dignitiesHeld.includes('term'));
        const altHasTerm = Boolean(altRec?.dignitiesHeld.includes('term'));
        if (curHasTerm === altHasTerm) continue;
        const verb = altHasTerm ? '新增' : '取消';
        recChanges.push(`${verb}${PLANET_ZH[other]}界接纳${PLANET_ZH[p]}`);
      }
    }
    const recNote = recChanges.length ? formatCappedList(recChanges, 6, { sep: '、', unit: '项' }) : '无新增或取消界接纳';
    return `；派别对照：若用${ptolemaic ? '埃及' : '托勒密'}界，${diffs.join('、')}，${recNote}`;
  })();
  const termsLabel = `本盘锁定口径：${data.input?.horary?.termsMode === 'ptolemaic' ? '托勒密界' : '埃及界（默认界表）'}；三分主（水象依 Lilly 取火星，余依传统昼夜表；无正向尊贵且失势/落陷叠游走-5）${termDiffNote}；原始尊贵分未扣强互容缓和`;

  const hasDigestStress = digestLines.some((l) => l.includes('承压征象'));
  const strictureLines = data.strictures.length
    ? bulletList(data.strictures.map(({ severity, messageZh }) =>
        `[${severity === 'warning' ? '高警' : '提示'}] ${messageZh}`))
    : hasDigestStress
      ? []
      : ['- [审盘] 未触常规盘面禁忌（仍须结合征象星庙陷逆行与落宫受克综合核定）。'];

  const allPlanetAspectsLine = (() => {
    if (!data.planets) return '';
    const aspectFor = horaryAspectLookup(data);
    const mainPairKeys = new Set(
      [data.significatorAspects.querentToQuesited, data.significatorAspects.moonToQuesited, data.significatorAspects.moonToQuerent]
        .filter((a): a is HoraryAspectRecord => Boolean(a)).map((a) => [a.from, a.to].sort().join(':')),
    );
    const extraAspects: Array<{ text: string; phaseRank: number; orb: number }> = [];
    for (let i = 0; i < CLASSICAL_PLANETS.length; i++) {
      for (let j = i + 1; j < CLASSICAL_PLANETS.length; j++) {
        const a = CLASSICAL_PLANETS[i]!, b = CLASSICAL_PLANETS[j]!;
        if (mainPairKeys.has([a, b].sort().join(':'))) continue;
        const asp = aspectFor(a, b);
        if (!asp) continue;
        const [first, second] = asp.phase === 'applying' && Math.abs(data.planets[b].speed) > Math.abs(data.planets[a].speed) ? [b, a] : [a, b];
        const phaseRank = asp.phase === 'exact' ? 0 : asp.phase === 'applying' ? 1 : asp.phase === 'separating' ? 2 : 3;
        extraAspects.push({
          text: `${PLANET_ZH[first]}${ASPECT_NAME_ZH[asp.aspect] ?? asp.aspect}${PLANET_ZH[second]}(${PHASE_ZH[asp.phase] ?? asp.phase}·${formatOrb(asp.orb)}°)`,
          phaseRank,
          orb: Math.abs(asp.orb),
        });
      }
    }
    extraAspects.sort((a, b) => a.phaseRank - b.phaseRank || a.orb - b.orb);
    return extraAspects.length
      ? `- 全盘主要出离/入相补充：${formatCappedList(extraAspects, 18, { sep: '、', unit: '组', render: (item) => item.text })}`
      : '';
  })();

  const moonBridgeNote = roles.gap ? '' : buildMoonBridgeNote(data, question);
  const upcomingMoonSeqLine = buildUpcomingMoonSeqLine(data);

  const text = formatSections([
    { lines: [`【古典卜卦占星（William Lilly 断法框架）】\n起卦 ${formatHoraryTime(data, data.utcIso)}；坐标 (${data.location.lat}, ${data.location.lon})；${data.houseSystem ? horaryHouseLabel(data.houseSystem) : data.axisDegeneracyReason}；${data.sect === 'day' ? '日生盘' : '夜生盘'}。\n- ${termsLabel}\n- 上升点：${data.asc?.formattedDeg ?? '退化'}（1宫主：${data.querentLord ? PLANET_ZH[data.querentLord] : '无'}）｜ 中天：${data.mc?.formattedDeg ?? '退化'}\n- 事体宫位：${data.quesitedHouseLabelZh}（事体主：${data.quesitedLord ? PLANET_ZH[data.quesitedLord] : '无'}${roles.note ? '；' + roles.note : ''}）\n- 合根性：${data.radicality.reasonZh}${data.planetaryHour === undefined ? '' : '\n- ' + formatPlanetaryHour(data)}${cuspsLine}`] },
    { lines: [data.houseSystemFallbackReason, forecastClockNote, ...(data.solarProjection?.length
      ? [...data.solarProjection, '焦心、灼伤仍按本法黄经差判定。'] : [])] },
    { title: '局势要点', lines: digestLines },
    { title: '审盘警示与月亮动向', lines: [
      ...strictureLines,
      `- 月亮：${data.planets.moon.formattedDeg}${data.planets.moon.house ? `（第${data.planets.moon.house}宫）` : ''}｜ 空亡：${data.voidOfCourse.isVoid ? '是' : '否'}`,
      ...kvLines([[data.moonFlow.lastAspect?.phase === 'exact' ? '- 月亮当前正相位' : '- 月亮上一出离相位', fmtMoonItem(data.moonFlow.lastAspect)],
        ['- 月亮下一入相位', fmtMoonItem(data.moonFlow.nextAspectBeforeSignExit)]]),
      ...(upcomingMoonSeqLine ? [upcomingMoonSeqLine] : []),
    ] },
    { title: '征象星成事与互容接纳', lines: [
      `- 成事路径总断：${adjudicateHoraryPerfectionPath(data, question)}`,
      ...receptionLines,
      ...horaryAspectRows(data.querentLord, data.quesitedLord).map(({ key, label, reason }) =>
        reason ? `- ${label}：${reason}` : fmtAsp(data.significatorAspects[key], label)),
      ...(allPlanetAspectsLine ? [allPlanetAspectsLine] : []),
      ...kvLines([
        ['- 光线传递/收集', roles.gap ? '主客征象不足，不作传收判断' : data.lightTransfers.length ? data.lightTransfers.map(({ descriptionZh }) => descriptionZh).join('；') : '无'],
        ['- 互容', data.mutualReceptions.map(({ descriptionZh }) => descriptionZh).join('；')],
      ]),
      ...(moonBridgeNote ? [moonBridgeNote] : []),
    ] },
    { title: 'Lilly 映点与反映点', lines: [...(fortuneLine ? [fortuneLine] : []), ...mirrorLines] },
    { title: '古典七星明细', lines: [planetLines] },
    { lines: [buildHoraryTopicFocusBlock(data, question)] },
    { lines: [schoolSection] },
    { lines: [formatSchoolAlgorithmSection(evaluateHorarySchoolAlgorithms(data, options?.schools))] },
    { lines: [formatHoraryClassics(options?.includeClassics, data)] },
    { lines: [`【问题】\n${question}`] },
  ]);
  return { text };
}
