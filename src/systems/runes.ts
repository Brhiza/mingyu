import type { z } from 'zod';
import { sameJsonValue } from '../json-value';
import { formatSchoolGuidance } from '../prompt-selection';
import type { runesInput } from '../schema';
import { randomContext } from './random';
import { buildMethodSituationDigest } from './situation-digest';
import {
  ELDER_FUTHARK_RUNES,
  RUNE_MAP,
  RUNE_SPREADS,
  RUNES_SCHOOL_LABELS,
  type DrawnRune,
  type RuneAett,
  type RuneDefinition,
  type RuneSpreadType,
  type ThreeSpreadMode,
} from './runes-meta';

export * from './runes-meta';

export interface RunesData {
  spread: RuneSpreadType;
  spreadNameZh: string;
  threeMode?: ThreeSpreadMode;
  allowReversed: boolean;
  timestamp: number;
  drawMethod: string;
  drawn: DrawnRune[];
  limitations: string[];
}

function buildDrawnRune(
  rune: RuneDefinition,
  reversedInput: boolean,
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
      orientationNote: `对称不可逆符文（无物理逆位；默克位警示仅供参详：${rune.merkstaveAdvisory}）`,
      activeMeaning: rune.uprightMeaning,
    };
  }
  const reversed = Boolean(reversedInput);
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

const runeLimitations = [
  '古弗萨克 24 符中 9 枚几何中心对称符文（Gebo/Hagalaz/Nauthiz/Isa/Jera/Eihwaz/Sowilo/Ingwaz/Dagaz）无物理逆位，仅在警示层参考默克位。',
  '追问一律沿用本次已抽符阵快照，禁止重抽。',
];
const suppliedRuneMethods = {
  manual: '用户按牌位手工录入',
  interactive: '界面逐张亲手抽符',
  random: '随机抽取（沿用已抽符文）',
};
function runeRandomMethod(allowReversed: boolean) {
  return allowReversed
    ? 'Fisher-Yates 洗袋抽取并按 50% 概率定正逆位（9枚对称符强制正向）'
    : 'Fisher-Yates 洗袋抽取（仅正位）';
}

export function calculateRunesData(
  input: Input['runes'] | undefined,
  now = new Date().toISOString(),
  randomSource?: () => number,
): RunesData {
  const spread: RuneSpreadType = input?.spread ?? 'three';
  const cfg = RUNE_SPREADS[spread];
  const allowReversed = input?.allowReversed ?? true;
  const threeMode: ThreeSpreadMode | undefined = spread === 'three' ? (input?.threeMode ?? 'time') : undefined;
  const slots = cfg.slots(threeMode);
  const manual = input?.manualRunes;

  const drawn: DrawnRune[] = [];
  let drawMethod: string;

  if (manual) {
    if (manual.length !== cfg.count) {
      throw new Error(`${cfg.nameZh}需要按牌位录入 ${cfg.count} 枚卢恩符文。`);
    }
    const seen = new Set<string>();
    drawMethod = suppliedRuneMethods[input?.selectionMode ?? 'manual'];
    for (const [idx, item] of manual.entries()) {
      const def = RUNE_MAP.get(item.id.toLowerCase());
      if (!def) throw new Error(`第 ${idx + 1} 枚卢恩符文无效：${item.id}`);
      if (seen.has(def.id)) throw new Error(`同一牌阵不能重复录入符文：${def.nameOldNorse}`);
      seen.add(def.id);
      if (!def.reversible && item.reversed === true) {
        throw new Error(`对称不可逆符文 ${def.nameOldNorse}(${def.symbol}) 物理上无逆位，禁止设为 reversed: true`);
      }
      if (item.reversed && !allowReversed) throw new Error(`第 ${idx + 1} 枚卢恩符文录入为逆位，但本次设置禁止逆位。`);
      const slot = slots[idx]!;
      drawn.push(buildDrawnRune(def, Boolean(item.reversed), idx + 1, slot.name, slot.role));
    }
  } else {
    drawMethod = runeRandomMethod(allowReversed);
    const random = randomContext(randomSource);
    const bag = ELDER_FUTHARK_RUNES.map((rune) => ({
      rune,
      reversed: allowReversed && rune.reversible ? random.sample() < 0.5 : false,
    }));
    for (let i = bag.length - 1; i > 0; i--) {
      const target = random.integer(i + 1);
      [bag[i], bag[target]] = [bag[target], bag[i]];
    }
    for (let i = 0; i < cfg.count; i++) {
      const { rune, reversed } = bag[i]!;
      const slot = slots[i]!;
      drawn.push(buildDrawnRune(rune, reversed, i + 1, slot.name, slot.role));
    }
  }

  return {
    spread,
    spreadNameZh: cfg.nameZh,
    ...(threeMode ? { threeMode } : {}),
    allowReversed,
    timestamp: new Date(now).getTime(),
    drawMethod,
    drawn,
    limitations: [...runeLimitations],
  };
}

function verifyAndNormalizeSavedRunes(value: unknown, savedCurrentTime?: string): RunesData {
  const data = (value && typeof value === 'object' ? value : undefined) as RunesData | undefined;
  if (!data || typeof data.spread !== 'string' || !Object.hasOwn(RUNE_SPREADS, data.spread) || !Array.isArray(data.drawn)) {
    throw new Error('防篡改校验失败：卢恩牌阵或符文资料无效。');
  }
  const cfg = RUNE_SPREADS[data.spread];
  if (data.spreadNameZh !== cfg.nameZh || data.drawn.length !== cfg.count) {
    throw new Error('防篡改校验失败：卢恩牌阵名称或符文数量不一致。');
  }
  const validThreeMode = data.spread === 'three'
    ? data.threeMode === 'time' || data.threeMode === 'situation'
    : data.threeMode === undefined;
  if (!validThreeMode || typeof data.allowReversed !== 'boolean' || !Number.isInteger(data.timestamp)
    || !Number.isFinite(new Date(data.timestamp).getTime())
    || (savedCurrentTime !== undefined && Date.parse(savedCurrentTime) !== data.timestamp)
    || (!Object.values(suppliedRuneMethods).includes(data.drawMethod) && data.drawMethod !== runeRandomMethod(data.allowReversed))) {
    throw new Error('防篡改校验失败：卢恩三符阵视角、正逆位设置、抽符方式或时间戳无效。');
  }
  const slots = cfg.slots(data.threeMode);
  const seen = new Set<string>();
  const normalized: DrawnRune[] = Array.from(data.drawn, (item, idx) => {
    const def = RUNE_MAP.get(item?.rune?.id);
    if (!def) {
      throw new Error(`防篡改校验失败：非法卢恩符文 ID "${item?.rune?.id}"`);
    }
    if (seen.has(def.id)) {
      throw new Error(`防篡改校验失败：出现重复卢恩符文 "${def.id}"`);
    }
    seen.add(def.id);
    if (typeof item.reversed !== 'boolean') {
      throw new Error(`防篡改校验失败：第 ${idx + 1} 枚符文正逆位状态缺失`);
    }
    if (!def.reversible && item.reversed === true) {
      throw new Error(`防篡改校验失败：对称不可逆符文 ${def.nameOldNorse} (${def.symbol}) 禁止伪造 reversed: true`);
    }
    if (item.reversed && !data.allowReversed) {
      throw new Error('防篡改校验失败：本次设置禁止逆位。');
    }
    const expectedSlot = slots[idx]!;
    if (item.positionName !== expectedSlot.name || item.positionRole !== expectedSlot.role) {
      throw new Error(`防篡改校验失败：第 ${idx + 1} 枚符文牌位信息不一致`);
    }
    return buildDrawnRune(def, item.reversed, idx + 1, expectedSlot.name, expectedSlot.role);
  });
  const expected: RunesData = {
    spread: data.spread, spreadNameZh: cfg.nameZh, ...(data.threeMode ? { threeMode: data.threeMode } : {}),
    allowReversed: data.allowReversed, timestamp: data.timestamp, drawMethod: data.drawMethod, drawn: normalized,
    limitations: [...runeLimitations],
  };
  if (!sameJsonValue(data, expected)) throw new Error('防篡改校验失败：卢恩快照与标准符面或限制说明不一致。');
  return expected;
}

function renderRunesPrompt(data: RunesData, question: string, options: Input['prompt'], now: string) {
  const aettCounts: Record<RuneAett, number> = { freyr: 0, heimdall: 0, tyr: 0 };
  const elementCounts: Record<string, number> = {};
  for (const d of data.drawn) {
    aettCounts[d.rune.aett] += 1;
    elementCounts[d.rune.elementZh] = (elementCounts[d.rune.elementZh] ?? 0) + 1;
  }

  const slotLines = data.drawn
    .map((d) =>
      [
        `- [${d.positionIndex}] ${d.positionName}（${d.positionRole}）`,
        `  符文：${d.rune.symbol} ${d.rune.nameOldNorse} · ${d.rune.nameZh} ｜ ${d.orientationLabel}`,
        `  属性：${d.rune.aettZh} ｜ 元素：${d.rune.elementZh} ｜ 关键词：${d.rune.keywords.join('、')}`,
        `  释义：${d.activeMeaning}${d.orientationNote ? `\n  附注：${d.orientationNote}` : ''}`,
      ].join('\n'),
    )
    .join('\n');

  const schoolSection = formatSchoolGuidance(options?.schools, RUNES_SCHOOL_LABELS, {
    heading: '解读流派',
    basisLabel: '传统依据',
  });
  const digestLines = buildMethodSituationDigest('runes', data, question);

  const text = [
    `【古弗萨克卢恩符文（Elder Futhark 24符）】\n牌阵：${data.spreadNameZh}（共 ${data.drawn.length} 枚${data.allowReversed ? '，启用正逆位' : '，仅正位'}）；方式：${data.drawMethod}。`,
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【提示词参考时间】\n${now}`,
    `【符阵结构与抽符明细】\n- 埃特分布：弗雷 ${aettCounts.freyr} / 海姆达尔 ${aettCounts.heimdall} / 提尔 ${aettCounts.tyr}\n- 元素分布：${Object.entries(elementCounts).map(([k, v]) => `${k}×${v}`).join('，')}\n${slotLines}`,
    schoolSection,
    `【任务】\n严格围绕已抽取的卢恩符号、埃特/元素倾向、正逆位（与对称不可逆符文之默克位警示）解析当前问题；严禁虚构未抽出的符文。`,
    `【限制】\n${data.limitations.join('\n')}`,
    `【问题】\n${question}`,
  ]
    .filter(Boolean)
    .join('\n\n');

  return { text };
}

export async function runes(input: Input, now = new Date().toISOString(), randomSource?: () => number) {
  const data = calculateRunesData(input.runes, now, randomSource);
  return {
    data,
    summary: {
      title: `卢恩 · ${data.spreadNameZh}`,
      tags: [`牌阵：${data.spreadNameZh}`, `数量：${data.drawn.length}枚`],
      lines: data.drawn.map((d) => `${d.positionName}：${d.rune.symbol} ${d.rune.nameOldNorse}（${d.orientationLabel}）`),
    },
    prompt: renderRunesPrompt(data, input.question, input.prompt, now),
  };
}

export async function promptForSavedRunes(
  value: unknown,
  question: string,
  options: Input['prompt'],
  now = new Date().toISOString(),
  savedCurrentTime?: string,
) {
  const data = verifyAndNormalizeSavedRunes(value, savedCurrentTime);
  return renderRunesPrompt(data, question, options, now);
}
