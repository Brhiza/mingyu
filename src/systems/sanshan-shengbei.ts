import { isSnapshotTimestamp, makeSnapshotTimeBasis, verifySnapshotTime } from '../reprompt/snapshot-verifier';
import type { z } from 'zod';
import { resolvePromptSelection } from '../prompt-selection';
import type { sanshanShengbeiInput } from '../schema';
import { trueSolarTime } from './astronomy/true-solar';
import {
  EARTHLY_BRANCHES,
  getProlepticGregorianDaySixtyCycle,
  getSolarTermPillarsAt,
  getSolarTermTime,
  getSolarYmdHmsPillars,
  getSplitSolarPillars,
  getUtcSolarTermTimestamp,
  isPreGregorianReformUtc,
  resolveActiveJie,
  resolveActiveJieAt,
  solarTimeFromCivilParts,
} from './calendar';
import { getCivilDateTimeAtFixedOffset } from './shared/civil-time';
import { getHourSixtyCycle, JIE_TERM_MONTH_INDEX } from './ganzhi-foundation';
import { randomContext } from './random';
import { buildMethodSituationDigest } from './situation-digest';

type Input = z.infer<typeof sanshanShengbeiInput>;

export type BeiKind = 'sacred' | 'laugh' | 'yin';
export type BeiFace = 'yang' | 'yin';
export type Trit = 1 | 0 | -1;
export type SlotIndex = 0 | 1 | 2 | 3;
export type DrawMethod = 'random' | 'manual' | 'interactive';
export type RecastStatus = 'resolved' | 'suspended' | 'pending';
export type PatrolStrategyId = 'wenying' | 'wuying' | 'xunjing' | 'anmiao' | 'guanhou';
export type ClimateId = 'ji' | 'lin' | 'feng' | 'wu' | 'huo' | 'lian';

export interface BeiCastDetail {
  slot: SlotIndex;
  seat: string;
  deity: string;
  title: string;
  domain: string;
  kind: BeiKind;
  label: string;
  trit: Trit;
  pair: readonly [BeiFace, BeiFace];
  meaning: string;
}

export interface RecastTrace {
  slot: SlotIndex;
  seat: string;
  domain: string;
  throws: BeiKind[];
  labels: string[];
  finalKind: BeiKind;
  finalLabel: string;
  finalTrit: Trit;
  status: RecastStatus;
  note: string;
}

export interface TripodDiagnosis {
  tripodNumber: number;
  name: string;
  pattern: string;
  summary: string;
  keyAdvice: string;
}

export interface PatrolStrategy {
  id: PatrolStrategyId;
  name: string;
  stance: string;
  summary: string;
  actionGuide: string;
}

export interface FormationItem {
  id: string;
  name: string;
  summary: string;
}

export interface ClimateInfo {
  id: ClimateId;
  name: string;
  nature: string;
  imagery: string;
  synergy: string;
}

export interface SanshanShengbeiData {
  timestamp: number;
  timeStandard: 'beijing' | 'true-solar';
  longitude?: number;
  ganzhi: { year: string; month: string; day: string; hour: string };
  solarTerm: {
    currentJie: string;
    jieMonthIndex: number;
    nextJieName: string;
    nextJieDate: string;
  };
  draw: {
    method: DrawMethod;
    casts: [BeiKind, BeiKind, BeiKind, BeiKind];
    recasts: Array<{ slot: SlotIndex; throws: BeiKind[] }>;
  };
  slots: [BeiCastDetail, BeiCastDetail, BeiCastDetail, BeiCastDetail];
  base: {
    juNumber: number;
    tripodNumber: number;
    trits: [Trit, Trit, Trit, Trit];
    balance: number;
    sacredCount: number;
    laughCount: number;
    yinCount: number;
    tripod: TripodDiagnosis;
  };
  evolution: {
    laughSlots: SlotIndex[];
    recastTraces: RecastTrace[];
    hasPendingRecast: boolean;
    mode: '界石铁局' | '单眼破局' | '双眼转圜' | '云雾笑山';
    modeSummary: string;
    trend: '铁局守恒' | '活眼未落' | '云开见霁' | '山雨欲来' | '移山易势';
    trendDelta: number;
    trendSummary: string;
  };
  target: {
    juNumber: number;
    tripodNumber: number;
    trits: [Trit, Trit, Trit, Trit];
    kinds: [BeiKind, BeiKind, BeiKind, BeiKind];
    balance: number;
    tripod: TripodDiagnosis;
  };
  patrol: {
    base: PatrolStrategy;
    final: PatrolStrategy;
    changed: boolean;
  };
  formations: FormationItem[];
  climate: ClimateInfo;
  timingClues: {
    pace: string;
    window: string;
    milestones: string[];
  };
  evidenceAnalysis: {
    source: string;
    limitations: string[];
    interpretationOrder: string[];
  };
}

interface SeatSpec {
  slot: SlotIndex;
  seat: string;
  deity: string;
  title: string;
  domain: string;
  sacredMeaning: string;
  laughMeaning: string;
  yinMeaning: string;
}

const SEAT_SPECS: readonly [SeatSpec, SeatSpec, SeatSpec, SeatSpec] = [
  {
    slot: 0,
    seat: '巾山位',
    deity: '大王·巾山国王',
    title: '清化威德报国王',
    domain: '内因·根基·自身',
    sacredMeaning: '内因稳实，自身底气与根基条件具足。',
    laughMeaning: '内因未定，自身态度、根基或前提尚有变量。',
    yinMeaning: '根基偏弱或有所隐伏，宜先安顿自身与内里。',
  },
  {
    slot: 1,
    seat: '明山位',
    deity: '二王·明山国王',
    title: '助政明肃宁国王',
    domain: '过程·往来·枢纽',
    sacredMeaning: '过程顺达，往来衔接与中间运转通畅。',
    laughMeaning: '过程未决，转圜与否系于中间沟通与调度。',
    yinMeaning: '中段受阻，往来衔接易生迟滞或反复。',
  },
  {
    slot: 2,
    seat: '独山位',
    deity: '三王·独山国王',
    title: '惠威弘应丰国王',
    domain: '收口·决断·边界',
    sacredMeaning: '收口有力，决断与执行边界分明。',
    laughMeaning: '临门未落，取舍与行止尚在摇摆。',
    yinMeaning: '关口偏紧，此时强推易生阻滞或受限。',
  },
  {
    slot: 3,
    seat: '巡境位',
    deity: '巡境·过番外应',
    title: '山海行台外境',
    domain: '外缘·时势·环境',
    sacredMeaning: '外缘相应，外部时势与环境配合得力。',
    laughMeaning: '外势未明，外界风向与他方态度尚在观望。',
    yinMeaning: '外境偏紧，大环境或外部条件暂难借力。',
  },
] as const;

const BEI_META: Record<BeiKind, { label: string; trit: Trit; pair: readonly [BeiFace, BeiFace] }> = {
  sacred: { label: '圣杯', trit: 1, pair: ['yang', 'yin'] },
  laugh: { label: '笑杯', trit: 0, pair: ['yang', 'yang'] },
  yin: { label: '阴杯', trit: -1, pair: ['yin', 'yin'] },
};

const TRIT_SYMBOL: Record<Trit, string> = { 1: '+1', 0: '0', [-1]: '-1' };

const PURE_TRIPOD_TABLE: Record<string, Omit<TripodDiagnosis, 'tripodNumber'>> = {
  '1,1,1': {
    name: '三山同明',
    pattern: '三元皆通',
    summary: '内因、过程与收口三者齐畅，内局通达有序。',
    keyAdvice: '忌得意忘形或过快贪多，守住原本节律即可顺成。',
  },
  '-1,-1,-1': {
    name: '三山封境',
    pattern: '三元齐闭',
    summary: '根基、过程与收口皆显沉伏，诸缘尚未开朗。',
    keyAdvice: '宜彻底退守静养、梳理旧结与补足根本，不宜强求推进。',
  },
  '-1,1,1': {
    name: '空基行舟',
    pattern: '巾山闭 · 明独通',
    summary: '过程路数与行动力皆通，唯独自身根基或底气尚欠稳固。',
    keyAdvice: '忌凭虚冒进或透支根基，宜先补足内里再向前行。',
  },
  '1,-1,1': {
    name: '中道梗阻',
    pattern: '明山闭 · 巾独通',
    summary: '自身本心稳固且有决断之力，偏偏卡在中间衔接、沟通或周转。',
    keyAdvice: '勿硬冲硬撞，重心应放在疏通中间环节与调整互动方式。',
  },
  '1,1,-1': {
    name: '临门欠断',
    pattern: '独山闭 · 巾明通',
    summary: '前段条件与过程皆已理顺，唯独临门收口处受阻或犹豫未决。',
    keyAdvice: '辨明关口卡在客观界限还是自身顾虑，找准症结后明确取舍。',
  },
  '1,-1,-1': {
    name: '深山守拙',
    pattern: '巾山通 · 明独闭',
    summary: '唯自身初衷与既有根基可守，外延路径与推进之力尚未展开。',
    keyAdvice: '宜守本修心、按兵不动，静待外在通道与时机转明。',
  },
  '-1,1,-1': {
    name: '孤舟借势',
    pattern: '明山通 · 巾独闭',
    summary: '眼下虽有一线通道或往来契机，但根基薄弱且收口乏力。',
    keyAdvice: '只宜顺势微调或借轻便外缘过渡，不可独自承担过重负荷。',
  },
  '-1,-1,1': {
    name: '孤军突围',
    pattern: '独山通 · 巾明闭',
    summary: '底盘与过程支撑偏弱，全凭一股果断意志直行突破，消耗偏大。',
    keyAdvice: '仅适合作短促果断的收束或止损，事后须及时回防休整。',
  },
};

function tritToWord(t: Trit): string {
  return t === 1 ? '通' : t === 0 ? '悬' : '闭';
}

export function diagnoseTripod(t0: Trit, t1: Trit, t2: Trit): TripodDiagnosis {
  const tripodNumber = 9 * (t0 + 1) + 3 * (t1 + 1) + (t2 + 1) + 1;
  const key = `${t0},${t1},${t2}`;
  const pure = PURE_TRIPOD_TABLE[key];
  if (pure) return { tripodNumber, ...pure };

  const trits: [Trit, Trit, Trit] = [t0, t1, t2];
  const zeroCount = trits.filter((t) => t === 0).length;
  const sacredCount = trits.filter((t) => t === 1).length;
  const yinCount = trits.filter((t) => t === -1).length;
  const pattern = `巾${tritToWord(t0)} · 明${tritToWord(t1)} · 独${tritToWord(t2)}`;

  if (zeroCount === 3) {
    return {
      tripodNumber,
      name: '三山起雾',
      pattern,
      summary: '巾、明、独三山皆呈笑杯未定之象，内因、过程与收口尚在酝酿未明。',
      keyAdvice: '宜先厘清真实诉求与关键事实，待条理明朗后再定行止。',
    };
  }

  if (zeroCount === 2) {
    if (t0 !== 0) {
      return {
        tripodNumber,
        name: t0 === 1 ? '本立待行' : '基寒路悬',
        pattern,
        summary: t0 === 1
          ? '巾山根基稳实已定，而明山过程与独山收口仍在待机未落。'
          : '巾山根基先呈隐滞，明山过程与独山收口又处于未明之数。',
        keyAdvice: t0 === 1
          ? '守住既有根本，再逐步疏通往来并明确边界。'
          : '先安顿根本与底线，勿在未明之局中轻率押注。',
      };
    }
    if (t1 !== 0) {
      return {
        tripodNumber,
        name: t1 === 1 ? '路开待本' : '途阻悬断',
        pattern,
        summary: t1 === 1
          ? '明山过程已见通途，唯内因根基与临门决断仍悬而未定。'
          : '明山中段显见迟滞，根基与收口尚在拉扯试探。',
        keyAdvice: t1 === 1
          ? '趁眼前通道尚在，先明确自身立场并定下推进边界。'
          : '先化解或绕开中段卡点，否则前后皆难落定。',
      };
    }
    return {
      tripodNumber,
      name: t2 === 1 ? '锋出待时' : '寨闭雾浓',
      pattern,
      summary: t2 === 1
        ? '独山决断之气已显，但内里根基与过程条件尚待配齐。'
        : '独山收口偏紧，而前段根基与过程仍在迷雾之中。',
      keyAdvice: t2 === 1
        ? '先补齐前提与过程支撑，再让决断发挥效用。'
        : '此时不宜勉强求成，宜缓步观察、先摸清实情。',
    };
  }

  // 恰好 1 个笑杯
  const liveIdx = trits.indexOf(0) as 0 | 1 | 2;
  if (liveIdx === 0) {
    const name = sacredCount === 2 ? '巾山活眼 · 固本即成' : yinCount === 2 ? '巾山活眼 · 存亡系本' : '巾山活眼 · 待固其本';
    const summary = sacredCount === 2
      ? '过程与收口皆畅，全盘成败全系于巾山自身根基与立场是否稳固。'
      : yinCount === 2
        ? '过程与收口双双受阻，唯有重新调整自身状态与根基方能转圜。'
        : '前路冷暖各半，破局关键落回自身定位与内里准备。';
    const keyAdvice = '反求诸己，先稳住自身重心与核心条件，余脉自随而动。';
    return { tripodNumber, name, pattern, summary, keyAdvice };
  }
  if (liveIdx === 1) {
    const name = sacredCount === 2 ? '明山活眼 · 通途即成' : yinCount === 2 ? '明山活眼 · 唯谋可破' : '明山活眼 · 待通其道';
    const summary = sacredCount === 2
      ? '根基稳、魄力足，唯独明山往来协调与中段运转尚差临门疏通。'
      : yinCount === 2
        ? '根基与收口皆显吃紧，唯靠明山灵活变通、另辟路径可解困。'
        : '两端一通一滞，成败枢纽全在中间如何沟通衔接与转圜。';
    const keyAdvice = '把主要精力放在理顺互动与疏通中段节点，此处一通则全局活。';
    return { tripodNumber, name, pattern, summary, keyAdvice };
  }
  const name = sacredCount === 2 ? '独山活眼 · 立断即成' : yinCount === 2 ? '独山活眼 · 退守候机' : '独山活眼 · 待立其断';
  const summary = sacredCount === 2
    ? '巾山根基与明山路数皆已备齐，只待独山临门拍板与果断落地。'
    : yinCount === 2
      ? '根基与过程尚弱，独山这道关口决定是及早收手还是险中求稳。'
      : '基础与通道冷暖各半，关键在于能否做出清晰取舍、不再悬置。';
  const keyAdvice = '明立取舍边界，该进则落子、该停则收手，忌久拖生变。';
  return { tripodNumber, name, pattern, summary, keyAdvice };
}

export function resolvePatrolStrategy(trits: readonly [Trit, Trit, Trit, Trit]): PatrolStrategy {
  const [t0, t1, t2, t3] = trits;
  if (t3 === 0) {
    return {
      id: 'guanhou',
      name: '观候',
      stance: '外势未定 · 察势而动',
      summary: '巡境位呈笑杯未落，外部风向与他方态度尚在变动之中。',
      actionGuide: '宜小步试探、留意现实反馈，先理顺自身内局再定进退。',
    };
  }
  if (t3 === 1 && t0 >= 0 && t1 >= 0 && t2 >= 0) {
    return {
      id: 'wenying',
      name: '文营',
      stance: '内顺外和 · 循序而行',
      summary: '内三山无一闭塞且巡境风顺，主内外相和、顺势推进。',
      actionGuide: '按既定章法循序推进，重和合与常道，忌节外生枝。',
    };
  }
  if (t3 === 1) {
    return {
      id: 'xunjing',
      name: '巡境',
      stance: '内滞外开 · 借外求转',
      summary: '内山尚有隐滞，然巡境外势得通，提示转机在外部互动、变通或主动走动。',
      actionGuide: '不宜困守原地，宜向外寻机、换位沟通或借外部助力带活内局。',
    };
  }
  if (t2 === 1) {
    return {
      id: 'wuying',
      name: '武营',
      stance: '外阻内断 · 果断破障',
      summary: '外缘虽有风浪阻滞，然独山决断刚健，主以果敢魄力破开卡点。',
      actionGuide: '集中精力直面关键障碍、当机立断，同时留意分寸，勿因急躁伤和气。',
    };
  }
  return {
    id: 'anmiao',
    name: '安庙',
    stance: '外涩内收 · 静守蓄势',
    summary: '外境阻涩且收口未开，此时强进反易耗散元气。',
    actionGuide: '宜暂时收敛休整、减少消耗，静待时势转清后再作打算。',
  };
}

export function rollPhysicalBei(rng: ReturnType<typeof randomContext>): { kind: BeiKind; pair: readonly [BeiFace, BeiFace] } {
  const faceA: BeiFace = rng.integer(2) === 0 ? 'yang' : 'yin';
  const faceB: BeiFace = rng.integer(2) === 0 ? 'yang' : 'yin';
  if (faceA !== faceB) return { kind: 'sacred', pair: [faceA, faceB] };
  return faceA === 'yang'
    ? { kind: 'laugh', pair: ['yang', 'yang'] }
    : { kind: 'yin', pair: ['yin', 'yin'] };
}

function resolveTimeContext(timestamp: number, timeStandard: 'beijing' | 'true-solar', longitude?: number, legacyCalendar = false) {
  if (!Number.isSafeInteger(timestamp) || !Number.isFinite(new Date(timestamp).getTime())) {
    throw new Error('起局时间无效。');
  }
  let effectiveTs = timestamp;
  if (timeStandard === 'true-solar') {
    if (longitude === undefined) throw new Error('真太阳时必须提供经度。');
    effectiveTs = trueSolarTime(new Date(timestamp), longitude).effectiveTimestamp;
  }
  const dayClock = getCivilDateTimeAtFixedOffset(new Date(effectiveTs));
  if (legacyCalendar) {
    const termClock = getCivilDateTimeAtFixedOffset(new Date(timestamp));
    const ganzhi = getSplitSolarPillars(termClock, dayClock);
    const termPillars = getSolarYmdHmsPillars(
      termClock.year, termClock.month, termClock.day, termClock.hour, termClock.minute, termClock.second,
    );
    const { jie, beforeYear1XiaoHan } = resolveActiveJie(solarTimeFromCivilParts(termClock));
    const nextJieTerm = beforeYear1XiaoHan ? jie : jie.next(2);
    const nextJieSt = getSolarTermTime(nextJieTerm);
    const nextJieDate = `${String(nextJieSt.getYear()).padStart(4, '0')}-${String(nextJieSt.getMonth()).padStart(2, '0')}-${String(nextJieSt.getDay()).padStart(2, '0')}`;
    const jieMonthIndex = beforeYear1XiaoHan ? 10 : (JIE_TERM_MONTH_INDEX[termPillars.jieName] ?? 0);
    return {
      ganzhi,
      solarTerm: {
        currentJie: termPillars.jieName,
        jieMonthIndex,
        nextJieName: nextJieTerm.getName(),
        nextJieDate,
      },
    };
  }
  const { year, month, jieName } = getSolarTermPillarsAt(timestamp);
  const day = getProlepticGregorianDaySixtyCycle(dayClock);
  const ganzhi = { year, month, day, hour: getHourSixtyCycle(day, dayClock.hour) };
  const { jie, beforeYear1XiaoHan } = resolveActiveJieAt(timestamp);
  const nextJieTerm = beforeYear1XiaoHan ? jie : jie.next(2);
  const nextJieWall = getCivilDateTimeAtFixedOffset(new Date(getUtcSolarTermTimestamp(nextJieTerm)));
  const nextJieDate = `${String(nextJieWall.year).padStart(4, '0')}-${String(nextJieWall.month).padStart(2, '0')}-${String(nextJieWall.day).padStart(2, '0')}`;
  const jieMonthIndex = beforeYear1XiaoHan ? 10 : (JIE_TERM_MONTH_INDEX[jieName] ?? 0);

  return {
    ganzhi,
    solarTerm: {
      currentJie: jieName,
      jieMonthIndex,
      nextJieName: nextJieTerm.getName(),
      nextJieDate,
    },
  };
}

const BASE_CLIMATES: readonly Omit<ClimateInfo, 'synergy'>[] = [
  { id: 'ji', name: '霁候', nature: '晴明显达', imagery: '界石雨霁云开，视野清明，事物宜公开推进、爽快落实。' },
  { id: 'lin', name: '霖候', nature: '连雨浸润', imagery: '秋霖绵密积润，易生拖延顾虑，宜疏导积水、切忌贪快。' },
  { id: 'feng', name: '风候', nature: '山风疾传', imagery: '三山风动传令，消息与变动来得快，宜敏锐捕捉风向并防仓促失误。' },
  { id: 'wu', name: '雾候', nature: '云雾蔽山', imagery: '山岚轻雾未散，信息尚有盲区，切忌凭猜测拍板，须多方核验。' },
  { id: 'huo', name: '火候', nature: '营火燥烈', imagery: '炉火急促炽热，推进有劲但情绪易燥，须防言语擦枪走火。' },
] as const;

function resolveClimate(
  jieMonthIndex: number,
  hourBranch: string,
  baseBalance: number,
  hasGuFengShengLian: boolean,
  patrol: PatrolStrategy,
): ClimateInfo {
  if (hasGuFengShengLian) {
    return {
      id: 'lian',
      name: '莲候',
      nature: '古枫生莲 · 枯荣奇转',
      imagery: '老枫遇清泉而吐青红莲花，主僵局中忽现清净奇转与贵人新机。',
      synergy: `莲候与「${patrol.name}」相合，宜保持定力、不贪侥幸，循新现之机稳步转进。`,
    };
  }
  const branchIdx = Math.max(0, EARTHLY_BRANCHES.indexOf(hourBranch));
  const idx = (jieMonthIndex + branchIdx + Math.abs(baseBalance)) % BASE_CLIMATES.length;
  const base = BASE_CLIMATES[idx]!;
  let synergy = `当前「${base.name}」照临「${patrol.name}」之局，`;
  if (base.id === 'ji') synergy += patrol.id === 'anmiao' ? '虽内宜休整，仍可借晴明之候把旧事理顺说清。' : '气候清朗，有助于把策略顺畅落地。';
  else if (base.id === 'lin') synergy += patrol.id === 'wuying' ? '雨势易拖慢节奏，武营破障尤须稳扎稳打、防止泥泞受阻。' : '节奏偏润偏慢，切忌急躁催熟。';
  else if (base.id === 'feng') synergy += '消息流动较快，宜把握时机并留出复核余地。';
  else if (base.id === 'wu') synergy += '外层仍有迷雾，动作宜先核实再落子。';
  else synergy += patrol.id === 'wuying' ? '火势助威却也易过燥，破局同时须防过刚易折。' : '外象虽热闹急切，更宜守住节奏分寸。';
  return { ...base, synergy };
}

function buildTimingClues(
  slots: readonly BeiCastDetail[],
  recastTraces: readonly RecastTrace[],
  baseBalance: number,
  targetBalance: number,
  nextJieName: string,
  nextJieDate: string,
) {
  const hasPending = recastTraces.some((t) => t.status === 'pending');
  const suspendedCount = recastTraces.filter((t) => t.status === 'suspended').length;
  const avgBal = (baseBalance + targetBalance) / 2;

  let pace = '循序推进';
  if (hasPending || suspendedCount > 0) pace = '未定待明 · 忌急定日期';
  else if (targetBalance >= 3 && slots[3]!.trit === 1) pace = '势如顺风 · 近候可见动静';
  else if (targetBalance <= -2) pace = '阴藏缓行 · 须待换候再动';
  else if (targetBalance > baseBalance) pace = '先抑后扬 · 过坎即快';
  else if (targetBalance < baseBalance) pace = '初畅后敛 · 须提前收口';

  const milestones: string[] = [];
  if (recastTraces.length === 0) {
    milestones.push(`下一节气观测窗：「${nextJieName}」（${nextJieDate}）前后。`);
  } else {
    for (const trace of recastTraces) {
      const slotPace = trace.slot === 0
        ? '关涉根本内因，变化多较深缓'
        : trace.slot === 1
          ? '关涉往来交互，多在近期互动中显现'
          : trace.slot === 2
            ? '关涉临界决断，动静多在表态定夺之际'
            : `关涉外部时势，宜留意「${nextJieName}」（${nextJieDate}）前后风向`;
      milestones.push(`${trace.seat}活眼：${slotPace}。`);
    }
  }
  const stepNum = Math.max(1, 5 - Math.abs(Math.round(avgBal)));
  milestones.push(`衡平参考数：${stepNum}。`);

  return {
    pace,
    window: `下一节气：${nextJieName}（${nextJieDate}）`,
    milestones,
  };
}

function buildCoreData(params: {
  method: DrawMethod;
  casts: [BeiKind, BeiKind, BeiKind, BeiKind];
  recasts: Array<{ slot: SlotIndex; throws: BeiKind[] }>;
  timestamp: number;
  timeStandard: 'beijing' | 'true-solar';
  longitude?: number;
  legacyCalendar?: boolean;
}): SanshanShengbeiData {
  const { method, casts, recasts, timestamp, timeStandard, longitude, legacyCalendar } = params;
  const timeCtx = resolveTimeContext(timestamp, timeStandard, longitude, legacyCalendar);

  const slots = SEAT_SPECS.map((spec, idx) => {
    const kind = casts[idx]!;
    const meta = BEI_META[kind];
    const meaning = kind === 'sacred' ? spec.sacredMeaning : kind === 'laugh' ? spec.laughMeaning : spec.yinMeaning;
    return {
      slot: spec.slot,
      seat: spec.seat,
      deity: spec.deity,
      title: spec.title,
      domain: spec.domain,
      kind,
      label: meta.label,
      trit: meta.trit,
      pair: meta.pair,
      meaning,
    };
  }) as [BeiCastDetail, BeiCastDetail, BeiCastDetail, BeiCastDetail];

  const baseTrits = slots.map((s) => s.trit) as [Trit, Trit, Trit, Trit];
  const baseJuNumber = 27 * (baseTrits[0] + 1) + 9 * (baseTrits[1] + 1) + 3 * (baseTrits[2] + 1) + (baseTrits[3] + 1) + 1;
  const baseBalance = baseTrits[0] + baseTrits[1] + baseTrits[2] + baseTrits[3];
  const baseTripod = diagnoseTripod(baseTrits[0], baseTrits[1], baseTrits[2]);

  const laughSlots = slots.filter((s) => s.kind === 'laugh').map((s) => s.slot);
  const recastMap = new Map<SlotIndex, BeiKind[]>(recasts.map((r) => [r.slot, r.throws]));
  const targetKinds = [...casts] as [BeiKind, BeiKind, BeiKind, BeiKind];
  const targetTrits = [...baseTrits] as [Trit, Trit, Trit, Trit];

  const recastTraces: RecastTrace[] = laughSlots.map((slot) => {
    const spec = SEAT_SPECS[slot]!;
    const throws = recastMap.get(slot) ?? [];
    if (throws.length === 0) {
      return {
        slot,
        seat: spec.seat,
        domain: spec.domain,
        throws: [],
        labels: [],
        finalKind: 'laugh',
        finalLabel: '笑杯（未复掷）',
        finalTrit: 0,
        status: 'pending',
        note: `${spec.seat}活眼尚未复掷落地，该维度仍处于人为可调的悬待状态。`,
      };
    }
    const last = throws[throws.length - 1]!;
    const labels = throws.map((k) => BEI_META[k].label);
    if (last === 'laugh') {
      return {
        slot,
        seat: spec.seat,
        domain: spec.domain,
        throws: [...throws],
        labels,
        finalKind: 'laugh',
        finalLabel: '重笑悬眼',
        finalTrit: 0,
        status: throws.length >= 3 ? 'suspended' : 'pending',
        note: throws.length >= 3
          ? `${spec.seat}连掷三笑（${labels.join(' → ')}），成「重笑悬眼」，提示问者对此环节顾虑未清或条件未熟。`
          : `${spec.seat}复掷仍为笑杯（${labels.join(' → ')}），尚待继续复掷至圣杯或阴杯落地。`,
      };
    }
    targetKinds[slot] = last;
    targetTrits[slot] = BEI_META[last].trit;
    return {
      slot,
      seat: spec.seat,
      domain: spec.domain,
      throws: [...throws],
      labels,
      finalKind: last,
      finalLabel: BEI_META[last].label,
      finalTrit: BEI_META[last].trit,
      status: 'resolved',
      note: last === 'sacred'
        ? `${spec.seat}经复掷（${labels.join(' → ')}）落定圣杯，此活眼转为通畅抓手。`
        : `${spec.seat}经复掷（${labels.join(' → ')}）落定阴杯，此活眼显出隐伏卡点，宜提前避险守稳。`,
    };
  });

  const hasPendingRecast = recastTraces.some((t) => t.status === 'pending');
  const laughCount = laughSlots.length;
  const mode: SanshanShengbeiData['evolution']['mode'] =
    laughCount === 0 ? '界石铁局' : laughCount === 1 ? '单眼破局' : laughCount === 2 ? '双眼转圜' : '云雾笑山';
  const modeSummary =
    laughCount === 0
      ? '四筶全无笑杯，属「界石铁局」，局势结构已然定型，重在顺势承接或止损。'
      : laughCount === 1
        ? `仅「${SEAT_SPECS[laughSlots[0]!]!.seat}」一处笑杯，属「单眼破局」，全盘唯一可主动撬动的杠杆即在于此。`
        : laughCount === 2
          ? `「${SEAT_SPECS[laughSlots[0]!]!.seat}」与「${SEAT_SPECS[laughSlots[1]!]!.seat}」双见笑杯，属「双眼转圜」，须分清主次先后。`
          : `共见 ${laughCount} 处笑杯，属「云雾笑山」，提示局势变量过多或主事者心意未定，切忌仓促定夺。`;

  const targetJuNumber = 27 * (targetTrits[0] + 1) + 9 * (targetTrits[1] + 1) + 3 * (targetTrits[2] + 1) + (targetTrits[3] + 1) + 1;
  const targetBalance = targetTrits[0] + targetTrits[1] + targetTrits[2] + targetTrits[3];
  const targetTripod = diagnoseTripod(targetTrits[0], targetTrits[1], targetTrits[2]);
  const delta = targetBalance - baseBalance;
  const resolvedTraces = recastTraces.filter((t) => t.status === 'resolved');

  let trend: SanshanShengbeiData['evolution']['trend'] = '铁局守恒';
  let trendSummary = '本之同局，势无增减，按本局格局直接定夺。';
  if (laughCount > 0 && resolvedTraces.length === 0) {
    trend = '活眼未落';
    trendSummary = hasPendingRecast
      ? '活眼尚未复掷落地，先依本局呈象研判，复掷后可见之局定势。'
      : '活眼三笑悬空未落，说明当前条件确未成熟，忌盲目乐观或强行推进。';
  } else if (delta > 0) {
    trend = '云开见霁';
    trendSummary = `活眼落地后局势净升 +${delta}，呈「云开见霁」向通之势，抓住活眼抓手即可推动转好。`;
  } else if (delta < 0) {
    trend = '山雨欲来';
    trendSummary = `活眼落地后局势净降 ${delta}，呈「山雨欲来」收敛之象，后续节点有暗阻，宜早设缓冲防线。`;
  } else if (resolvedTraces.length > 0) {
    trend = '移山易势';
    trendSummary = '一升一降总分相平，重心发生迁移，旧策略已不适用，须顺新落点调换重心。';
  }

  const basePatrol = resolvePatrolStrategy(baseTrits);
  const finalPatrol = resolvePatrolStrategy(targetTrits);

  const formations: FormationItem[] = [];
  const hadBaseYin = baseTrits.includes(-1);
  const targetInnerSacred = [targetTrits[0], targetTrits[1], targetTrits[2]].filter((t) => t === 1).length;
  const noNewYin = targetTrits.every((t, i) => t !== -1 || baseTrits[i] === -1);
  const hasGuFengShengLian =
    hadBaseYin && baseBalance <= 0 && delta >= 1 && targetTrits[3] >= 0 && targetInnerSacred >= 2 && noNewYin;

  if (hasGuFengShengLian) {
    formations.push({
      id: 'gufeng-shenglian',
      name: '古枫生莲',
      summary: '本局先见阴阻而经活眼化出清朗之象，犹如巾山古枫发莲，主僵局中忽现绝处逢生之机。',
    });
  }
  if (baseJuNumber === 81 || targetJuNumber === 81) {
    formations.push({
      id: 'sisheng-manying',
      name: '四圣满盈',
      summary: '四筶全圣极盛之象，顺畅至极亦须防乐极生悲、摊子过满，宜见好收稳、留足余地。',
    });
  }
  if (baseJuNumber === 1 || targetJuNumber === 1) {
    formations.push({
      id: 'siyin-fengshan',
      name: '四阴封山',
      summary: '四筶皆阴，诸路暂行闭境休养，绝非硬闯之时，止损蛰伏反是最高明的保本之道。',
    });
  }
  if (recastTraces.some((t) => t.status === 'suspended' || t.throws.length >= 2)) {
    formations.push({
      id: 'chongxiao-zhiyan',
      name: '重笑滞眼',
      summary: '活眼连续复掷现笑杯，显出当事环节内心犹疑或客观条件反复拉扯，宜先澄明诉求再行动。',
    });
  }
  if (baseBalance > 0 && targetBalance < 0) {
    formations.push({
      id: 'benzhi-nizhuan-down',
      name: '先顺后敛',
      summary: '初看似通，经活眼演进后转为偏阴收紧，切忌因开头顺利而轻率加码。',
    });
  } else if (baseBalance < 0 && targetBalance > 0) {
    formations.push({
      id: 'benzhi-nizhuan-up',
      name: '先抑后扬',
      summary: '初盘吃紧却在变局后翻升为正，只要按活眼提示逐项疏通，后劲足可改观。',
    });
  }

  const climate = resolveClimate(
    timeCtx.solarTerm.jieMonthIndex,
    timeCtx.ganzhi.hour.slice(1, 2),
    baseBalance,
    hasGuFengShengLian,
    finalPatrol,
  );
  const timingClues = buildTimingClues(
    slots,
    recastTraces,
    baseBalance,
    targetBalance,
    timeCtx.solarTerm.nextJieName,
    timeCtx.solarTerm.nextJieDate,
  );

  return {
    timestamp,
    timeStandard,
    ...(longitude !== undefined ? { longitude } : {}),
    ganzhi: timeCtx.ganzhi,
    solarTerm: timeCtx.solarTerm,
    draw: {
      method,
      casts: [...casts] as [BeiKind, BeiKind, BeiKind, BeiKind],
      recasts: recasts.map((r) => ({ slot: r.slot, throws: [...r.throws] })),
    },
    slots,
    base: {
      juNumber: baseJuNumber,
      tripodNumber: baseTripod.tripodNumber,
      trits: baseTrits,
      balance: baseBalance,
      sacredCount: baseTrits.filter((t) => t === 1).length,
      laughCount,
      yinCount: baseTrits.filter((t) => t === -1).length,
      tripod: baseTripod,
    },
    evolution: {
      laughSlots,
      recastTraces,
      hasPendingRecast,
      mode,
      modeSummary,
      trend,
      trendDelta: delta,
      trendSummary,
    },
    target: {
      juNumber: targetJuNumber,
      tripodNumber: targetTripod.tripodNumber,
      trits: targetTrits,
      kinds: targetKinds,
      balance: targetBalance,
      tripod: targetTripod,
    },
    patrol: {
      base: basePatrol,
      final: finalPatrol,
      changed: basePatrol.id !== finalPatrol.id,
    },
    formations,
    climate,
    timingClues,
    evidenceAnalysis: {
      source: '《三山圣筶》当代原创三进制演局算法，文化基准依广东揭西霖田祖庙、元代《明贶三山国王庙记》与唐代韩愈《祭界石神文》。',
      limitations: [
        '本体系为当代基于三山国王民俗共创的新派术数，非伪托古籍秘传；',
        '所有阻滞或收紧信号均指“事体、山路、气候与营盘节律”，三位国王永为坐镇、示警与护持之主；',
        '局象与应期线索用于梳理局势抓手与现实核验，不能替代当事人的独立判断。',
      ],
      interpretationOrder: [
        '先看最终营盘策略（文营/武营/巡境/安庙/观候）定总基调',
        '再拆四位筶象（巾山根基→明山运转→独山决断→巡境外势）查卡点',
        '聚焦笑杯活眼复掷轨迹，抓出唯一可控破局杠杆',
        '结合界石气候与下个节气观测窗给出可核验行动方案',
      ],
    },
  };
}

function buildPrompt(data: SanshanShengbeiData, question: string, options: Input['prompt'], now: string) {
  const selected = resolvePromptSelection('sanshan-shengbei', options);
  const digestLines = buildMethodSituationDigest('sanshan-shengbei', data, question);

  const slotLines = data.slots.map((s) =>
    `- ${s.seat}（${s.domain}）：${s.label}（${TRIT_SYMBOL[s.trit]}）`,
  );

  const recastLines = data.evolution.recastTraces.map((t) =>
    `- ${t.seat}（${t.domain}）：${t.labels.length ? t.labels.join(' → ') : '未复掷'}（${t.finalLabel}）`,
  );

  const formationLines = data.formations.map((f) => `- ${f.name}：${f.summary}`);

  const targetSlotSummary = SEAT_SPECS.map((spec, idx) =>
    `${spec.seat.slice(0, 2)}${BEI_META[data.target.kinds[idx]!]!.label}`,
  ).join(' / ');

  const patrolCompare = data.patrol.changed
    ? `本局${data.patrol.base.name} → 之局${data.patrol.final.name}`
    : data.patrol.final.name;

  const evolutionBlock = data.evolution.recastTraces.length > 0
    ? `【活眼与之局】\n形态：${data.evolution.mode}｜走势：${data.evolution.trend}（${data.evolution.trendDelta >= 0 ? `+${data.evolution.trendDelta}` : data.evolution.trendDelta}）\n复掷：\n${recastLines.join('\n')}\n之局：第 ${data.target.juNumber} / 81 局（${targetSlotSummary}）｜鼎势「${data.target.tripod.name}」（${data.target.tripod.pattern}）｜衡平 ${data.target.balance >= 0 ? `+${data.target.balance}` : data.target.balance}`
    : `【活眼与之局】\n界石铁局：四筶无笑杯，本之同局。`;

  const sections = [
    '【排盘依据】\n三山圣筶：以巾山（内因/根基）、明山（过程/往来）、独山（收口/决断）、巡境（外缘/环境）四筶定本局；笑杯为活眼复掷化之局，兼参营盘取向与节气界石候。',
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【时间与界石候】\n起局：${new Date(data.timestamp).toISOString()}（${data.timeStandard === 'true-solar' ? `真太阳时 · 经度 ${data.longitude}°` : '北京时间 UTC+08:00'}）；提示词时间：${now}；干支：${data.ganzhi.year}年 ${data.ganzhi.month}月 ${data.ganzhi.day}日 ${data.ganzhi.hour}时；节气：${data.solarTerm.currentJie}；界石六候：${data.climate.name}（${data.climate.nature}）—— ${data.climate.imagery}`,
    `【本局】\n第 ${data.base.juNumber} / 81 局｜鼎势「${data.base.tripod.name}」（${data.base.tripod.pattern}）｜衡平 ${data.base.balance >= 0 ? `+${data.base.balance}` : data.base.balance}（圣${data.base.sacredCount} 笑${data.base.laughCount} 阴${data.base.yinCount}）\n${slotLines.join('\n')}\n三山象意：${data.base.tripod.summary}`,
    evolutionBlock,
    formationLines.length ? `【特殊格局】\n${formationLines.join('\n')}` : '',
    `【营盘与观察窗】\n营盘：${patrolCompare}（${data.patrol.final.stance}）—— ${data.patrol.final.summary}\n节奏与节点：${data.timingClues.pace}；${data.timingClues.window}\n${data.timingClues.milestones.map((m) => `- ${m}`).join('\n')}`,
    selected ? `【解读选择】\n${selected.section}` : '',
    options?.includeClassics
      ? '【文化典据】\n文化意象源自广东揭西霖田祖庙、元代刘希孟《明贶三山国王庙记》与唐代韩愈《祭界石神文》。'
      : '',
    `【任务】\n围绕所问事项，依据上方四筶本局、活眼之局、三山鼎势、营盘取向与界石候气作答；随问题语境灵活取象，说明主线趋势、关键变数与现实核验点。${selected ? `\n${selected.task}` : ''}`,
    `【问题】\n${question}`,
  ].filter(Boolean);

  return { text: sections.join('\n\n') };
}

export async function calculateSanshanShengbei(
  input: Input,
  now: string,
  source?: () => number,
) {
  const cfg = input.sanshanShengbei;
  const method: DrawMethod = cfg?.method ?? 'random';
  const timeStandard = cfg?.timeStandard ?? 'beijing';
  const longitude = cfg?.longitude;
  const { timestamp, timeBasis } = makeSnapshotTimeBasis(now, input.divinationTime, '起局时间无效。');

  let casts: [BeiKind, BeiKind, BeiKind, BeiKind];
  let recasts: Array<{ slot: SlotIndex; throws: BeiKind[] }> = [];

  if (method === 'random') {
    const rng = randomContext(source);
    casts = [
      rollPhysicalBei(rng).kind,
      rollPhysicalBei(rng).kind,
      rollPhysicalBei(rng).kind,
      rollPhysicalBei(rng).kind,
    ];
    for (let i = 0; i < 4; i++) {
      if (casts[i] === 'laugh') {
        const throws: BeiKind[] = [];
        for (let attempt = 0; attempt < 3; attempt++) {
          const rolled = rollPhysicalBei(rng).kind;
          throws.push(rolled);
          if (rolled !== 'laugh') break;
        }
        recasts.push({ slot: i as SlotIndex, throws });
      }
    }
  } else {
    casts = [...cfg!.casts!] as [BeiKind, BeiKind, BeiKind, BeiKind];
    recasts = (cfg?.recasts ?? [])
      .map((item) => ({ slot: item.slot as SlotIndex, throws: [...item.throws] }))
      .sort((a, b) => a.slot - b.slot);
  }

  const data = buildCoreData({ method, casts, recasts, timestamp, timeStandard, longitude });
  const summaryTitle = data.base.juNumber === data.target.juNumber
    ? `第${data.base.juNumber}局 · ${data.patrol.final.name}`
    : `第${data.base.juNumber}局→第${data.target.juNumber}局 · ${data.patrol.final.name}`;

  return {
    data: { ...data, timeBasis },
    summary: {
      title: '三山圣筶',
      tags: [summaryTitle, data.target.tripod.name, data.climate.name],
      lines: [
        `四筶：${data.slots.map((s) => `${s.seat.slice(0, 2)}${s.label}`).join(' · ')}`,
        `策略：${data.patrol.final.name}（${data.patrol.final.stance}）｜${data.evolution.mode}：${data.evolution.trend}`,
      ],
    },
    prompt: buildPrompt(data, input.question, input.prompt, now),
  };
}

const VALID_BEI_KINDS = new Set<BeiKind>(['sacred', 'laugh', 'yin']);

export async function promptForSanshanShengbei(
  value: unknown,
  question: string,
  options: Input['prompt'],
  now: string,
  savedCurrentTime?: string,
) {
  const data = (value && typeof value === 'object' ? value : undefined) as (Partial<SanshanShengbeiData> & { timeBasis?: unknown }) | undefined;
  if (
    !data ||
    !isSnapshotTimestamp(data.timestamp) ||
    !data.draw ||
    !['random', 'manual', 'interactive'].includes(data.draw.method) ||
    !Array.isArray(data.draw.casts) ||
    data.draw.casts.length !== 4 ||
    !data.draw.casts.every((k) => VALID_BEI_KINDS.has(k))
  ) {
    throw new Error('三山圣筶结果缺少有效的四筶记录或起局时间。');
  }

  verifySnapshotTime(data.timestamp, data.timeBasis, savedCurrentTime, '三山圣筶起局时间与原计算时间资料不一致。');
  const timeStandard = data.timeStandard === 'true-solar' ? 'true-solar' : 'beijing';
  if (timeStandard === 'true-solar' && (typeof data.longitude !== 'number' || !Number.isFinite(data.longitude))) {
    throw new Error('真太阳时结果缺少经度信息。');
  }
  if (timeStandard === 'beijing' && data.longitude !== undefined) {
    throw new Error('北京时间结果不应包含经度信息。');
  }

  const rawRecasts = Array.isArray(data.draw.recasts) ? data.draw.recasts : [];
  const seenSlots = new Set<number>();
  const recasts: Array<{ slot: SlotIndex; throws: BeiKind[] }> = [];
  for (const item of rawRecasts) {
    if (
      !item ||
      ![0, 1, 2, 3].includes(item.slot) ||
      seenSlots.has(item.slot) ||
      data.draw.casts[item.slot] !== 'laugh' ||
      !Array.isArray(item.throws) ||
      item.throws.length < 1 ||
      item.throws.length > 3 ||
      !item.throws.every((k) => VALID_BEI_KINDS.has(k)) ||
      item.throws.slice(0, -1).some((k) => k !== 'laugh')
    ) {
      throw new Error('三山圣筶复掷记录无效或与笑杯槽位不匹配。');
    }
    seenSlots.add(item.slot);
    recasts.push({ slot: item.slot as SlotIndex, throws: [...item.throws] });
  }
  recasts.sort((a, b) => a.slot - b.slot);

  const canonical = buildCoreData({
    method: data.draw.method,
    casts: [...data.draw.casts] as [BeiKind, BeiKind, BeiKind, BeiKind],
    recasts,
    timestamp: data.timestamp,
    timeStandard,
    longitude: data.longitude,
  });

  const matchesCore = (candidate: SanshanShengbeiData) => (
    Boolean(data.base && data.target && data.patrol?.final && data.ganzhi) &&
    data.base!.juNumber === candidate.base.juNumber &&
    data.base!.tripodNumber === candidate.base.tripodNumber &&
    data.target!.juNumber === candidate.target.juNumber &&
    data.target!.tripodNumber === candidate.target.tripodNumber &&
    data.patrol!.final.id === candidate.patrol.final.id &&
    !Object.entries(candidate.ganzhi).some(([key, val]) => data.ganzhi?.[key as keyof SanshanShengbeiData['ganzhi']] !== val)
  );

  let verified = canonical;
  if (!matchesCore(canonical)) {
    let matchedLegacy = false;
    if (isPreGregorianReformUtc(data.timestamp)) {
      try {
        const legacy = buildCoreData({
          method: data.draw.method,
          casts: [...data.draw.casts] as [BeiKind, BeiKind, BeiKind, BeiKind],
          recasts,
          timestamp: data.timestamp,
          timeStandard,
          longitude: data.longitude,
          legacyCalendar: true,
        });
        if (matchesCore(legacy)) {
          verified = legacy;
          matchedLegacy = true;
        }
      } catch {
        matchedLegacy = false;
      }
    }
    if (!matchedLegacy) throw new Error('局号、鼎势、营盘或时间资料与四筶记录不一致。');
  }

  return buildPrompt(verified, question, options, now);
}
