import { nowWholeSecondIso } from '../core/whole-second-iso';
import tables from './data/runes-prompt.json';
import type { z } from 'zod';
import { sameJsonValue } from '../core/json-value';
import { DomainError, inputError } from '../core/domain-error-base';
import { parseIsoTimestamp } from './shared/fixed-offset-time';
import { formatSchoolGuidance } from '../prompt/prompt-selection';
import { evaluateRunesSchoolAlgorithms } from './school-algorithms/cards-runes';
import { formatSchoolAlgorithmSection } from './school-algorithms/format';
import type { runesInput } from '../schemas/index';
import { randomContext } from './random';
import { shuffleDeck } from './shared/deck-shuffle';
import { digestRunes } from './situation-digest/cards-runes';
import type { DigestRecord } from './situation-digest/types';
import { buildRunesTopicFocus } from './runes/topic-focus';
import {
  ELDER_FUTHARK_RUNES,
  RUNE_MAP,
  RUNE_SPREADS,
  RUNES_SCHOOL_LABELS,
  analyzeRunesAettsAndTension,
  analyzeRunesTopology,
  type DrawnRune,
  type RuneDefinition,
  type RuneSpreadType,
  type ThreeSpreadMode,
} from './runes-meta';

export * from './runes-meta';

export type RuneOrientationMode = 'modern-reversal' | 'historical-upright';

export interface RunesData {
  spread: RuneSpreadType;
  spreadNameZh: string;
  threeMode?: ThreeSpreadMode;
  allowReversed: boolean;
  orientationMode?: RuneOrientationMode;
  timestamp: number;
  drawMethod: string;
  drawn: DrawnRune[];
  limitations: string[];
}

function buildDrawnRune(
  rune: RuneDefinition,
  reversedInput: boolean,
  allowReversed: boolean,
  positionIndex: number,
  positionName: string,
  positionRole: string,
): DrawnRune {
  if (!rune.reversible) {
    return {
      positionIndex,
      positionName,
      positionRole,
      rune,
      reversed: false,
      orientationLabel: '正向（对称无逆位）',
      orientationNote: allowReversed
        ? `对称不可逆符文（无物理逆位；默克位参考：${rune.merkstaveAdvisory.replace(/^默克位警示[：:]\s*/u, '')}）`
        : null,
      activeMeaning: rune.uprightMeaning,
    };
  }
  const reversed = allowReversed && reversedInput;
  return {
    positionIndex,
    positionName,
    positionRole,
    rune,
    reversed,
    orientationLabel: reversed ? '逆位' : '正位',
    orientationNote: null,
    activeMeaning: reversed ? rune.reversedMeaning : rune.uprightMeaning,
  };
}

type Input = z.infer<typeof runesInput>;

const runeLimitations = tables.runeLimitations;
function activeRuneLimitations(allowReversed: boolean) {
  return allowReversed ? [...runeLimitations] : [
    '古弗萨克 24 符，本次仅取正向符义及其局限，不附逆位警戒。',
    ...runeLimitations.slice(1),
  ];
}
const suppliedRuneMethods = tables.suppliedRuneMethods;
function runeRandomMethod(allowReversed: boolean) {
  return allowReversed
    ? '随机不放回抽符（含正逆位，对称符仅正向）'
    : '随机不放回抽符（仅正位）';
}

export function calculateRunesData(
  input: Input['runes'] | undefined,
  now = nowWholeSecondIso(),
  randomSource?: () => number,
): RunesData {
  const spread: RuneSpreadType = input?.spread ?? 'three';
  const cfg = RUNE_SPREADS[spread];
  const orientationMode = input?.orientationMode;
  const allowReversed = orientationMode === 'historical-upright' ? false : (input?.allowReversed ?? true);
  const threeMode: ThreeSpreadMode | undefined = spread === 'three' ? (input?.threeMode ?? 'time') : undefined;
  const slots = cfg.slots(threeMode);
  const manual = input?.manualRunes;

  const drawn: DrawnRune[] = [];
  let drawMethod: string;

  if (manual) {
    if (manual.length !== cfg.count) {
      throw inputError(`${cfg.nameZh}需要按牌位录入 ${cfg.count} 枚卢恩符文。`, 'runes.manualRunes');
    }
    const seen = new Set<string>();
    drawMethod = suppliedRuneMethods[input?.selectionMode ?? 'manual'];
    for (const [idx, item] of manual.entries()) {
      const def = RUNE_MAP.get(item.id.toLowerCase());
      if (!def) throw inputError(`第 ${idx + 1} 枚卢恩符文无效：${item.id}`, 'runes.manualRunes');
      if (seen.has(def.id)) throw inputError(`同一牌阵不能重复录入符文：${def.nameOldNorse}`, 'runes.manualRunes');
      seen.add(def.id);
      if (!def.reversible && item.reversed === true) {
        throw inputError(`对称不可逆符文 ${def.nameOldNorse}(${def.symbol}) 物理上无逆位，禁止设为 reversed: true`, 'runes.manualRunes');
      }
      if (item.reversed && !allowReversed) throw inputError(`第 ${idx + 1} 枚卢恩符文录入为逆位，但本次设置禁止逆位。`, 'runes.manualRunes');
      const slot = slots[idx]!;
      drawn.push(buildDrawnRune(def, Boolean(item.reversed), allowReversed, idx + 1, slot.name, slot.role));
    }
  } else {
    drawMethod = runeRandomMethod(allowReversed);
    const random = randomContext(randomSource);
    const bag = ELDER_FUTHARK_RUNES.map((rune) => ({
      rune,
      reversed: allowReversed && rune.reversible ? random.sample() < 0.5 : false,
    }));
    shuffleDeck(bag, random.integer);
    for (let index = 0; index < cfg.count; index++) {
      const { rune, reversed } = bag[index];
      const slot = slots[index];
      drawn.push(buildDrawnRune(rune, reversed, allowReversed, index + 1, slot.name, slot.role));
    }
  }

  const timestamp = parseIsoTimestamp(now);
  if (!Number.isFinite(timestamp)) throw inputError('起占时间无效。', 'currentTime');
  return {
    spread,
    spreadNameZh: cfg.nameZh,
    ...(threeMode ? { threeMode } : {}),
    allowReversed,
    ...(orientationMode ? { orientationMode } : {}),
    timestamp,
    drawMethod,
    drawn,
    limitations: activeRuneLimitations(allowReversed),
  };
}

function verifyAndNormalizeSavedRunes(value: unknown, savedCurrentTime: string): RunesData {
  const tamper = (message: string, path = 'result.data') =>
    new DomainError('REPROMPT_SNAPSHOT_TAMPERED', `结构与资料一致性校验失败：${message}`, { path });
  const data = (value && typeof value === 'object' ? value : undefined) as RunesData | undefined;
  if (!data || typeof data.spread !== 'string' || !Object.hasOwn(RUNE_SPREADS, data.spread) || !Array.isArray(data.drawn)) {
    throw tamper('卢恩牌阵或符文资料无效。');
  }
  const cfg = RUNE_SPREADS[data.spread];
  if (data.spreadNameZh !== cfg.nameZh || data.drawn.length !== cfg.count) {
    throw tamper('卢恩牌阵名称或符文数量不一致。');
  }
  if (!Number.isInteger(data.timestamp) || !Number.isFinite(new Date(data.timestamp).getTime())
    || parseIsoTimestamp(savedCurrentTime) !== data.timestamp) {
    throw tamper('卢恩抽符时间戳无效或与保存时刻不一致。', 'result.data.timestamp');
  }
  const validThreeMode = data.spread === 'three'
    ? data.threeMode === 'time' || data.threeMode === 'situation'
    : data.threeMode === undefined;
  const validOrientationMode = data.orientationMode === undefined
    || data.orientationMode === 'modern-reversal'
    || data.orientationMode === 'historical-upright';
  if (!validThreeMode || !validOrientationMode || typeof data.allowReversed !== 'boolean'
    || (data.orientationMode === 'historical-upright' && data.allowReversed)
    || (!Object.values(suppliedRuneMethods).includes(data.drawMethod) && data.drawMethod !== runeRandomMethod(data.allowReversed))) {
    throw tamper('卢恩三符阵视角、正逆位设置或抽符方式无效。');
  }
  const slots = cfg.slots(data.threeMode);
  const seen = new Set<string>();
  const normalized: DrawnRune[] = Array.from(data.drawn, (item, idx) => {
    const def = RUNE_MAP.get(item?.rune?.id);
    if (!def) {
      throw tamper(`非法卢恩符文 ID "${item?.rune?.id}"`);
    }
    if (seen.has(def.id)) {
      throw tamper(`出现重复卢恩符文 "${def.id}"`);
    }
    seen.add(def.id);
    if (typeof item.reversed !== 'boolean') {
      throw tamper(`第 ${idx + 1} 枚符文正逆位状态缺失`);
    }
    if (!def.reversible && item.reversed === true) {
      throw tamper(`对称不可逆符文 ${def.nameOldNorse} (${def.symbol}) 禁止伪造 reversed: true`);
    }
    if (item.reversed && !data.allowReversed) {
      throw tamper('本次设置禁止逆位。');
    }
    const expectedSlot = slots[idx]!;
    if (item.positionName !== expectedSlot.name || item.positionRole !== expectedSlot.role) {
      throw tamper(`第 ${idx + 1} 枚符文牌位信息不一致`);
    }
    return buildDrawnRune(def, item.reversed, data.allowReversed, idx + 1, expectedSlot.name, expectedSlot.role);
  });
  const expected: RunesData = {
    spread: data.spread, spreadNameZh: cfg.nameZh, ...(data.threeMode ? { threeMode: data.threeMode } : {}),
    allowReversed: data.allowReversed, ...(data.orientationMode ? { orientationMode: data.orientationMode } : {}),
    timestamp: data.timestamp, drawMethod: data.drawMethod, drawn: normalized,
    limitations: activeRuneLimitations(data.allowReversed),
  };
  if (!sameJsonValue(data, expected)) throw tamper('卢恩快照与标准符面或限制说明不一致。');
  return expected;
}

export function analyzeRunesBalance(drawn: readonly DrawnRune[], allowReversed = true, spread?: RuneSpreadType): string {
  const { aettSummary, reversed, symmetric, hasFire, hasIceOrWater, interactions } = analyzeRunesAettsAndTension(drawn);
  const { adjacentInteractions, aettPolarityCounts, terminalOrientation } = analyzeRunesTopology(drawn, spread);
  const polarityNote = !allowReversed ? '本次未启用逆位，按正位读符义及其局限' : drawn.length > 1
    ? (reversed === 0
        ? (symmetric === drawn.length
            ? `无逆位（${symmetric} 枚均对称不可逆）`
            : symmetric > 0
              ? `全正向（含对称不可逆 ${symmetric} 枚，不可仅凭无逆位断阻滞轻）`
              : `全正向（不可仅凭无逆位判断阻力）`)
        : `逆位 ${reversed}/${drawn.length}${symmetric ? `（含不可逆 ${symmetric} 枚）` : ''}`)
    : (symmetric ? '对称不可逆符（已按正向定调并附默克位警戒）' : '');
  const aettPolSummary = drawn.length > 1
    ? (['freyr', 'heimdall', 'tyr'] as const)
        .filter((k) => aettPolarityCounts[k].upright + aettPolarityCounts[k].reversed + aettPolarityCounts[k].symmetric > 0)
        .map((k) => {
          const b = aettPolarityCounts[k];
          const lbl = k === 'freyr' ? '弗雷' : k === 'heimdall' ? '海姆达尔' : '提尔';
          return `${lbl}(正${b.upright}/逆${b.reversed}/对称${b.symmetric})`;
        }).join('、')
    : '';
  const adjSummary = adjacentInteractions.length
    ? `紧邻交互：${adjacentInteractions.map((x) => x.label).join('、')}`
    : drawn.length > 1 ? '紧邻交互：拓扑邻位无预设强交互' : '';
  const tension = [reversed * 2 >= drawn.length && '逆位至少占半数', hasIceOrWater && hasFire && '火与冰水并见'].filter(Boolean);
  const merkstaveCaution = allowReversed && symmetric > 0 && tension.length
    ? `；全阵${tension.join('、')}，对称符文可参默克位警讯`
    : '';
  return [
    aettSummary,
    aettPolSummary ? `分埃特方向：${aettPolSummary}` : '',
    adjSummary,
    interactions.length ? `元素张力：${interactions.join('；')}` : '',
    terminalOrientation && drawn.length > 1 ? `末位收束：${terminalOrientation}` : '',
    `${polarityNote}${merkstaveCaution}`,
  ].filter(Boolean).join('；');
}

function renderRunesPrompt(data: RunesData, question: string, options: Input['prompt']) {
  const { aettCounts, elementCounts } = analyzeRunesAettsAndTension(data.drawn);

  const slotLines = data.drawn
    .map((d) =>
      [
        `- [${d.positionIndex}] ${d.positionName}（${d.positionRole}）`,
        `  符文：${d.rune.symbol} ${d.rune.nameOldNorse} · ${d.rune.nameZh} ｜ ${d.orientationLabel}`,
        `  属性：${d.rune.aettZh.replace(/（[^）]*）/g, '')} ｜ 元素：${d.rune.elementZh} ｜ 关键词：${d.rune.keywords.join('、')}`,
        `  释义：${d.activeMeaning}${d.orientationNote && data.allowReversed ? `\n  附注：${d.orientationNote}` : ''}`,
      ].join('\n'),
    )
    .join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, RUNES_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '传统依据',
  });
  const digestLines = digestRunes(data as unknown as DigestRecord);
  const spreadNote = `牌阵：${data.spreadNameZh}（共 ${data.drawn.length} 枚${data.allowReversed ? '，启用正逆位' : '，仅正位'}${data.orientationMode === 'historical-upright' ? '·历史无逆位口径' : ''}）`;
  const balanceLine = analyzeRunesBalance(data.drawn, data.allowReversed, data.spread);

  const text = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【符阵结构与抽符明细】\n${spreadNote}\n- 埃特分布：弗雷 ${aettCounts.freyr} / 海姆达尔 ${aettCounts.heimdall} / 提尔 ${aettCounts.tyr}｜元素：${Object.entries(elementCounts).map(([k, v]) => `${k}×${v}`).join('，')}\n${balanceLine ? `- 符阵定性：${balanceLine}\n` : ''}${slotLines}`,
    buildRunesTopicFocus(data, question),
    formatSchoolAlgorithmSection(evaluateRunesSchoolAlgorithms(data, options?.schools)),
    schoolSection,
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { text };
}

export async function runes(input: Input, now = nowWholeSecondIso(), randomSource?: () => number) {
  const data = calculateRunesData(input.runes, now, randomSource);
  return {
    data,
    summary: {
      title: `卢恩 · ${data.spreadNameZh}`,
      tags: [`牌阵：${data.spreadNameZh}`, `数量：${data.drawn.length}枚`],
      lines: data.drawn.map((d) => `${d.positionName}：${d.rune.symbol} ${d.rune.nameOldNorse}（${d.orientationLabel}）`),
    },
    prompt: renderRunesPrompt(data, input.question, input.prompt),
  };
}

export async function promptForSavedRunes(
  value: unknown,
  question: string,
  options: Input['prompt'],
  _now: string,
  savedCurrentTime: string,
) {
  const data = verifyAndNormalizeSavedRunes(value, savedCurrentTime);
  return renderRunesPrompt(data, question, options);
}
