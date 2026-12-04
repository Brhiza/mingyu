import reference from '../data/score-qimen-reference.json';
import qimenData from '../data/scoring-qimen.json';
import { fillTemplate } from '../../shared/declarative';
import { clampRange, type DimId } from '../calibration';
import { applyEffect, recordFactors, type DimensionEffect, type ScoreState, type ScoringInput } from './state';

/** 奇门八门精准定向（不偏置 career，使每天主打场景真实轮动） */
const QIMEN_DOOR_PROFILES: Record<
  string,
  {
    impact: number;
    dims: Partial<Record<DimId, number>>;
    archetype: string;
    detail: string;
    headlines: string[];
  }
> = qimenData;

const QIMEN_GOD_EFFECTS: Record<
  string,
  { impact: number; dims: Partial<Record<DimId, number>>; reason: string; tip: string }
> = reference.QIMEN_GOD_EFFECTS;

const QIMEN_DOOR_ZERO: Record<string, number> = reference.QIMEN_DOOR_ZERO;

const QIMEN_GOD_ZERO: Record<string, number> = reference.QIMEN_GOD_ZERO;

const QIMEN_DOOR_PALACE_SCORE: Record<string, number> = reference.QIMEN_DOOR_PALACE_SCORE;

const effects = reference.effects as unknown as Record<keyof typeof reference.effects, DimensionEffect>;

export function scoreQimen({ scope, qimen }: ScoringInput, state: ScoreState) {
  const { keywords, activeSigmas, addDimReason, pushDimPolar } = state;
  const addFactor = recordFactors(state, 'qimen');
  if (!qimen) return { qimenArchetype: undefined, qimenHeadlines: undefined };
  const profile = reference.scope[scope];
  let qimenDelta = 0;

  const doorProf = QIMEN_DOOR_PROFILES[qimen.zhiShi];
  if (doorProf) {
    const doorRaw = (QIMEN_DOOR_ZERO[qimen.zhiShi] ?? doorProf.impact) * profile.door;
    qimenDelta += doorRaw;
    pushDimPolar(doorProf.dims, profile.doorDimensions);
    for (const [k, delta] of Object.entries(doorProf.dims) as Array<[DimId, number]>) {
      addDimReason(k, Math.abs(delta) + 3, doorProf.detail);
    }
    addFactor(
      `奇门${qimen.juLabel}·值使「${qimen.zhiShi}」落${qimen.zhiShiPalace}`,
      Math.round(doorRaw * 10) / 10, doorRaw > 0.3 ? 'positive' : doorRaw < -0.3 ? 'caution' : 'neutral',
      doorProf.detail,
    );
  }

  if (qimen.doorPalaceRelation) {
    const relRaw = (QIMEN_DOOR_PALACE_SCORE[qimen.doorPalaceRelation] ?? 0) * profile.relation;
    qimenDelta += relRaw;
    if (Math.abs(relRaw) >= 0.8) {
      addFactor(
        `值使宫门宫「${qimen.doorPalaceRelation}」`,
        Math.round(relRaw * 10) / 10, relRaw > 0 ? 'positive' : 'caution',
        relRaw > 0
          ? '门与宫气场顺承相助，当前核心事务推进较为得地利。'
          : '门与宫存在克制阻力，核心推进需防环境摩擦、预留缓冲。',
      );
    }
  }

  const godEffect = QIMEN_GOD_EFFECTS[qimen.zhiShiGod];
  if (godEffect) {
    const godRaw = (QIMEN_GOD_ZERO[qimen.zhiShiGod] ?? godEffect.impact) * profile.god;
    qimenDelta += godRaw;
    pushDimPolar(godEffect.dims, 0.85);
    for (const [k, delta] of Object.entries(godEffect.dims) as Array<[DimId, number]>) {
      addDimReason(k, Math.abs(delta) + 2, godEffect.reason, godEffect.tip);
    }
    addFactor(
      `值使同宫八神「${qimen.zhiShiGod}」`,
      Math.round(godRaw * 10) / 10, godRaw > 0 ? 'positive' : 'caution',
      godEffect.reason,
    );
  }

  const level = qimen.stemPalaceLevel;
  if (level) {
    const copy = reference.stemPalace[level];
    const value = (qimen.stemPalaceMenPo || qimen.stemPalaceVoid ? copy.blocked : copy.ordinary) * profile.stem;
    qimenDelta += value;
    if (copy.detail) addFactor(`奇门${profile.stemLabel}落宫「${level}」`, Math.round(value * 10) / 10,
      level === '有利' ? 'positive' : 'caution', fillTemplate(copy.detail, { stem: profile.stemLabel }));
  }

  if (qimen.zhiShiVoid) {
    qimenDelta -= 2.5;
    applyEffect(state, effects.void);
    addFactor('奇门值使宫逢空亡', -2.5, 'caution', '值使落宫空亡，表面计划容易打折扣或临时延后，宜留退路。');
  } else {
    qimenDelta += 0.45;
  }

  const palaceDiff = qimen.goodPalaceCount - qimen.riskPalaceCount;
  const palaceBal = clampRange(palaceDiff * 1.25, -5.5, 5.5) * profile.palace;
  qimenDelta += palaceBal;

  const { goodPatternCount, badPatternCount, topGoodPattern: good, topBadPattern: bad } = qimen;
  const addPattern = (name: string, kind: keyof typeof reference.pattern, impact: number) => {
    const detail = reference.pattern[kind];
    addFactor(fillTemplate(detail.label, { name }), impact, impact > 0 ? 'positive' : 'caution', detail.detail);
  };
  if (goodPatternCount !== undefined && badPatternCount !== undefined) {
    const centered = goodPatternCount - badPatternCount - profile.patternMean;
    const balance = clampRange(centered * 0.9, -4, 4) * profile.pattern;
    qimenDelta += balance;
    if (good && centered >= 1.5) {
      keywords.add(good);
      addPattern(good, 'favorable', Math.round(Math.max(0.8, balance) * 10) / 10);
    } else if (bad && centered <= -1.5) addPattern(bad, 'caution', Math.round(Math.min(-0.8, balance) * 10) / 10);
  } else {
    if (good) {
      qimenDelta += 1.5 * profile.pattern;
      keywords.add(good);
      addPattern(good, 'legacyGood', 1.5);
    }
    if (bad) {
      qimenDelta -= 1.5 * profile.pattern;
      addPattern(bad, 'legacyBad', -1.5);
    }
  }

  state.totalDelta += qimenDelta;
  activeSigmas.push(profile.sigma);
  return { qimenArchetype: doorProf?.archetype, qimenHeadlines: doorProf?.headlines };
}
