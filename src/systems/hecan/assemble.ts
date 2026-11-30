import type { BaziZiweiAlignmentOutcome } from '../bazi-ziwei-alignment';
import {
  formatCorroborationSection,
  type BaziZiweiCorroborationResult,
} from '../bazi-ziwei-corroboration';
import { getYearSixtyCycle } from '../ganzhi-foundation';
import { getCivilDateTimeAtFixedOffset } from '../huangji/civil-time';
import { parseQuestionContext } from '../question-context';
import {
  evaluateHecanCorroborations,
  formatPairedCorroborationSection,
} from './corroboration';
import {
  buildCrossTopicMatrix,
  buildEvidenceCard,
  buildMultiHecanTopicFocus,
  extractHecanAnchor,
  extractNamedPromptBlock,
  SYSTEM_TERM_MAP,
} from './evidence';
import {
  HECAN_SYSTEM_MAP,
  normalizeHecanSystems,
  type HecanComputedEntry,
  type HecanOmittedEntry,
  type HecanPersonMeta,
  type HecanPromptPrefs,
  type HecanSystemId,
  type MultiHecanResult,
} from './meta';

const CN_NUMERALS = ['一', '二', '三', '四', '五', '六', '七', '八'] as const;

function asRec(v: unknown): Record<string, unknown> | undefined {
  return v && typeof v === 'object' && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

function asArr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

function asStr(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

function formatSignedOffset(offsetHours: number): string {
  const sign = offsetHours >= 0 ? '+' : '-';
  const abs = Math.abs(offsetHours);
  const whole = Math.floor(abs);
  const mins = Math.round((abs - whole) * 60);
  return `UTC${sign}${String(whole).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function formatLocalStamp(timestamp: number, timezone: number): string {
  const local = getCivilDateTimeAtFixedOffset(new Date(timestamp), timezone);
  const pad2 = (n: number) => String(n).padStart(2, '0');
  return `${local.year}-${pad2(local.month)}-${pad2(local.day)} ${pad2(local.hour)}:${pad2(local.minute)}:${pad2(local.second)}`;
}

function formatBirthSummary(person: HecanPersonMeta): string {
  if (person.birthSummaryLine) return person.birthSummaryLine;
  const b = person.birth;
  if (!b) return '未提供详细出生说明';
  const cal = b.calendar === 'lunar' ? '农历' : '公历';
  const leap = cal === '农历' && b.isLeapMonth ? '闰' : '';
  const datePart = `${cal}${b.year}年${leap}${b.month}月${b.day}日`;
  let timePart = b.timeLabel || '未知时辰';
  if (typeof b.hour === 'number' && typeof b.minute === 'number') {
    timePart = `${String(b.hour).padStart(2, '0')}:${String(b.minute).padStart(2, '0')}${b.useTrueSolarTime ? '（真太阳时校正）' : ''}`;
  }
  const placePart = b.birthPlace?.trim() ? ` · ${b.birthPlace.trim()}` : '';
  return `${datePart} ${timePart}${placePart}`;
}

function formatBaziZiweiAlignmentSection(
  alignment: BaziZiweiAlignmentOutcome,
  baziData: Record<string, unknown> | undefined,
  ziweiData: Record<string, unknown> | undefined,
): string {
  if (alignment.kind === 'exact') return '';

  if (alignment.kind === 'incompatible') {
    return [
      '【时间对齐提醒】',
      `${alignment.reason} 当前八字与紫微盘面不满足同一出生瞬时或同一有效时间范围，严禁跨盘合并推论或套用跨盘共振结论；请核正时间基准后分别独立解读。`,
    ].join('\n');
  }

  const bzSegments = asArr(asRec(baziData?.unknown)?.segments).map(asRec);
  const zwCandidates = asArr(asRec(ziweiData?.unknown)?.candidates).map(asRec);
  const totalSeconds = Math.round(
    alignment.candidates.reduce((sum, item) => sum + item.endTimestamp - item.startTimestamp, 0) / 1000,
  );
  const rows = alignment.candidates.map((item, idx) => {
    const seg = bzSegments[item.baziIndex];
    const pillars = asRec(seg?.pillars);
    const pillarStr = ['year', 'month', 'day', 'hour']
      .map((k) => asStr(asRec(pillars?.[k])?.ganZhi))
      .filter(Boolean)
      .join(' ');
    const pattern = asStr(asRec(seg?.patternOverview)?.pattern);

    const zwChart = asRec(zwCandidates[item.ziweiIndex]?.chart);
    const zwNatal = asRec(zwChart?.natal);
    const zwMing = asArr(zwNatal?.palaces)
      .map(asRec)
      .find((p) => p?.name === '命宫');
    const zwMingStars = asArr(zwMing?.majorStars)
      .map((s) => asStr(asRec(s)?.name))
      .filter(Boolean)
      .join('、') || '空宫借对宫';
    const zwSummary = zwNatal
      ? `命宫${asStr(zwNatal.soulBranch)}(${zwMingStars})·${asStr(zwNatal.fiveElementsClass)}`
      : `紫微候选#${item.ziweiIndex}`;

    const localStart = formatLocalStamp(item.startTimestamp, item.timezone);
    const localEnd = formatLocalStamp(item.endTimestamp, item.timezone);
    const tzLabel = formatSignedOffset(item.timezone);
    return `- 交集段 ${idx}：[${localStart}, ${localEnd}) ${tzLabel}（UTC ${new Date(item.startTimestamp).toISOString()} 至 ${new Date(item.endTimestamp).toISOString()} 不含终点）｜八字段#${item.baziIndex}[${pillarStr || '-'}${pattern ? `·${pattern}` : ''}] ｜ 紫微候选#${item.ziweiIndex}[${zwSummary}]`;
  });

  return [
    '【出生时间交集】',
    `按真实时间半开区间 [起, 止) 对齐八字（${bzSegments.length} 段）与紫微（${zwCandidates.length} 候选），共得 ${alignment.candidates.length} 个有效交集段（覆盖 ${totalSeconds} 秒），只组合实际时间重叠而不作笛卡尔交叉。`,
    '边界约束：当前出生时刻未锁定单一候选，以下仅限按候选区间范围并列比较共同点与分化点，禁止把多个候选合并为单一结论，也未展开精确起运岁运与单盘互证。',
    ...rows,
  ].join('\n');
}

function formatBaziZiweiSupplementaryBalanceLines(
  corroboration: BaziZiweiCorroborationResult | undefined,
): string {
  if (!corroboration) return '';
  const bal = corroboration.crossSystemBalance;
  const lines = [
    ...bal.complements.map(
      (item) =>
        `- [八字×紫微互补·${item.topic}] ${item.baziSignal}｜${item.ziweiSignal}｜互补边界：${item.condition}`,
    ),
    ...bal.incomparable.map(
      (reason) => `- [八字×紫微因输入不足无法比较] ${reason}`,
    ),
  ];
  return lines.join('\n');
}

function buildMultiHecanContract(params: {
  computedSystems: readonly HecanSystemId[];
  question: string;
  flowYear: number | null;
  alignmentStatus: 'exact' | 'candidates' | 'incompatible' | 'none';
  hasUnknownTime: boolean;
  hasExactBaziZiweiBalance: boolean;
  hasAnyCorroboration: boolean;
  hasUnpairedSystems: boolean;
  includeClassics: boolean;
  promptPrefs?: HecanPromptPrefs;
}): string {
  const {
    computedSystems,
    question,
    flowYear,
    alignmentStatus,
    hasUnknownTime,
    hasExactBaziZiweiBalance,
    hasAnyCorroboration,
    hasUnpairedSystems,
    includeClassics,
    promptPrefs,
  } = params;
  const prefs = {
    enableContract: promptPrefs?.enableContract ?? true,
    replyStyle: promptPrefs?.replyStyle ?? 'standard',
    customFramework: promptPrefs?.customFramework?.trim() ?? '',
  };

  if (!prefs.enableContract) {
    return prefs.customFramework
      ? `【用户自定义规则框架】\n${prefs.customFramework}`
      : '';
  }

  const termRules = computedSystems.map((id) => SYSTEM_TERM_MAP[id]).join('、');
  const topic = question ? parseQuestionContext(question).inferredTopic : 'general';
  const topicFocus = buildMultiHecanTopicFocus(
    topic,
    computedSystems,
    hasAnyCorroboration,
    hasUnpairedSystems,
  );

  const isMulti = computedSystems.length >= 2;
  let outputFormat: string;
  if (hasUnknownTime || alignmentStatus === 'candidates') {
    outputFormat =
      '输出格式：① 候选时间交集与边界说明（明确当前出生时刻未定，严禁从候选盘挑一个凑互证或把多候选合并为单一结论）→ ② 各候选段的共同倾向、分化点与缺失输入（逐项注明候选段编号与本体系盘面依据）→ ③ 定盘核验线索（列出可用于核对真实出生时段的现实特征，说明确认出生时刻后再作单盘细断）。';
  } else if (alignmentStatus === 'incompatible') {
    outputFormat =
      '输出格式：① 时间基准差异说明（明确指出八字与紫微的时间或精度不兼容；其他组合按已列结构化证据核对）→ ② 各体系独立盘面事实、规则命中与缺失输入拆解 → ③ 核正出生时间后再合参的核验要点。';
  } else if (isMulti && hasAnyCorroboration) {
    const scopeText = hasExactBaziZiweiBalance
      ? '同确切出生时刻八字×紫微专用结构化互证及其他已提供同源结构化互证条目'
      : '上方已提供的同源结构化互证条目';
    const unpairedClause = hasUnpairedSystems ? '；未配对或无共同量纲体系一律明确“无法比较/依据不足”' : '';
    outputFormat =
      prefs.replyStyle === 'concise'
        ? `输出格式：① 各已选体系独立盘面事实、规则命中与适用阶段 → ② 仅复述上方已提供的${scopeText}与成立条件边界${unpairedClause} → ③ 可执行建议。`
        : `输出格式：① 各已选体系独立盘面事实、本体系规则命中、适用阶段与缺失输入 → ② 同源结构化互证复述（仅复述上方已提供的${scopeText}及其成立条件与反证边界${unpairedClause}，禁止自创跨范式映射或硬凑共识）→ ③ 紧扣问题的展开分析 → ④ 落地行动建议（2–3 条具体动作）。`;
  } else if (isMulti) {
    outputFormat =
      prefs.replyStyle === 'concise'
        ? '输出格式：① 各已选体系独立盘面事实与核心判断（未提供结构化跨体系互证对象，跨体系标明“无法比较/依据不足”，禁止自创映射或强凑共识）→ ② 各自关键依据与缺失边界 → ③ 可执行建议。'
        : '输出格式：① 各已选体系独立盘面事实、本体系规则命中、适用阶段与缺失输入（未提供结构化跨体系互证对象，跨体系维度一律标明“无法比较/依据不足”，禁止自创映射、投票、打分或硬凑一致结论）→ ② 各体系视角边界与现实核验条件 → ③ 紧扣问题的展开分析 → ④ 落地行动建议（2–3 条具体动作）。';
  } else {
    outputFormat =
      '输出格式：① 一句话明确结论 → ② 2–4 条核心盘面依据 → ③ 机会、阻力与关键节点 → ④ 具体可落地的行动建议。';
  }

  const evidenceGateRule = hasUnknownTime || alignmentStatus === 'candidates'
    ? '候选边界约束：出生时刻未锁定单一候选时，只按真实时间交集分段比较，严禁从候选盘挑一个凑互证，也严禁把多个候选合并为单一结论或伪造跨体系共识。'
    : alignmentStatus === 'incompatible'
      ? '时间基准约束：八字与紫微时间基准或精度不一致，须各自独立说明；其余组合仅复述已列的同源互证。'
      : hasAnyCorroboration
        ? `证据门控约束：禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数；仅允许复述上方已真实传入的同源结构化互证${hasExactBaziZiweiBalance ? '（含同确切出生时刻八字×紫微专用结构化互证）' : ''}及其成立条件与反证边界，其他无同源配对体系或未提供结构化证据的维度一律明确“无法比较/依据不足”，不得以同对象、同时间或同口径为由自行发明跨范式映射。`
        : '证据门控约束：禁止将不同体系的术语、宫位、星曜、五行标签自创映射、投票或合成一个分数；本次未提供结构化跨体系互证对象，跨体系维度一律明确“无法比较/依据不足”并逐体系独立陈述，不得以同对象、同时间或同口径为由自行发明跨体系映射或硬凑共识。';

  const rules = [
    '直面推演，拒绝敷衍：直接按已选术数逻辑给出明确判断，不要以“AI 不能算命/无法预测”推脱，不堆砌免责空话。',
    '严禁重算与补造：所有盘面、对齐区间与结构化证据已由引擎算定，禁止重算、篡改或脑补未选/未列出的术数。',
    evidenceGateRule,
    `术语独立不串味：本次仅涉及 ${termRules}；各体系按自身术语独立阐释，不混用或自创等价换算，用大白话直译结论。`,
    ...(includeClassics
      ? []
      : ['古籍边界：本次已关闭古籍参考，严禁凭记忆补写、引用或编造原典引文。']),
    ...(topicFocus ? [topicFocus] : []),
    ...(flowYear ? [`时间基准：本次重点参照 ${flowYear}（${getYearSixtyCycle(flowYear)}）年流运切片。`] : []),
    outputFormat,
  ];

  const sections = [
    `【解读与交付契约】\n${rules.map((line, i) => `${i + 1}. ${line}`).join('\n')}`,
  ];
  if (prefs.customFramework) {
    sections.push(`【用户自定义规则框架】\n${prefs.customFramework}`);
  }
  return sections.join('\n\n');
}

function buildTopTaskAnchorIfNeeded(
  flowYear: number | null,
  promptPrefs?: HecanPromptPrefs,
): string {
  if (!promptPrefs?.topTaskAnchor) return '';
  const baseYear = flowYear ?? new Date().getFullYear();
  return `【顶部任务锚点】\n请紧扣文末用户问题直接合参作答；（时间基准：${baseYear}年为${getYearSixtyCycle(baseYear)}年，${baseYear + 1}年为${getYearSixtyCycle(baseYear + 1)}年）下方已整理好已选术数的独立盘面精要与可核验对照资料，严禁自行重算、脑补未选术数或强凑跨盘一致结论。`;
}

export function assembleFullHecanResult(params: {
  person: HecanPersonMeta;
  selectedSystems: readonly HecanSystemId[];
  computedMap: Partial<Record<HecanSystemId, HecanComputedEntry>>;
  omitted: HecanOmittedEntry[];
  question: string;
  options?: {
    flowYear?: number | null;
    includeClassics?: boolean;
    promptPrefs?: HecanPromptPrefs;
  };
}): MultiHecanResult {
  const { person, computedMap, omitted, options } = params;
  const selectedSystems = normalizeHecanSystems(params.selectedSystems);
  const computedSystems = selectedSystems.filter((id) => Boolean(computedMap[id]));
  const flowYear = options?.flowYear ?? null;
  const cleanQuestion =
    (params.question.trim() ? params.question : '') ||
    '请按本次已选术数分别列出本体系盘面事实、规则命中、适用阶段与缺失输入；仅复述上方已提供的结构化互证与反证条件，无法比较处明确标注“依据不足/无法比较”并给出阶段建议。';

  const anchors: Partial<Record<HecanSystemId, string>> = {};
  for (const id of computedSystems) {
    anchors[id] = extractHecanAnchor(id, computedMap[id]!.result.data);
  }

  const baziRaw = asRec(computedMap.bazi?.result.data);
  const ziweiRaw = asRec(computedMap.ziwei?.result.data);
  const baziChart = asRec(baziRaw?.chart);

  const bundle = evaluateHecanCorroborations({ computedSystems, computedMap });
  const { alignment, baziZiwei: corroboration, baziZiweiError, crossResonance, pairedCorroborations, pairedSystems, unpairedSystems } = bundle;

  const hasUnknownTime =
    alignment?.kind === 'candidates' ||
    Boolean(computedMap.bazi && baziRaw && !baziChart && baziRaw.unknown) ||
    Boolean(computedMap.ziwei && ziweiRaw && 'unknown' in ziweiRaw);
  const hasIncompatibleAlignment = alignment?.kind === 'incompatible';

  const selectedLabels = selectedSystems.map((id) => HECAN_SYSTEM_MAP.get(id)?.label ?? id);
  const computedLabels = computedSystems.map((id) => HECAN_SYSTEM_MAP.get(id)?.label ?? id);
  const genderText =
    person.gender === 'male' ? '乾造（男）' : person.gender === 'female' ? '坤造（女）' : '未指定';

  // Layer 1: 命主基准与合参范围
  const layer1Lines = [
    `性别：${genderText}；出生：${formatBirthSummary(person)}`,
    [
      `已选体系（共 ${computedSystems.length} 套）：${computedLabels.join('、') || '无'}`,
      flowYear ? `参考流年：${flowYear} 年` : '',
    ]
      .filter(Boolean)
      .join('；'),
    computedSystems.some((id) => id === 'qizheng' || id === 'vedic' || id === 'suyao' || id === 'human-design')
      ? '岁运与过境以各证据条目所列参考时点或参考日为准。'
      : '',
    alignment?.kind === 'candidates'
      ? `时间对齐：八字与紫微按真实半开时间区间对齐，共 ${alignment.candidates.length} 个候选交集段（未锁定单一出生时刻）`
      : alignment?.kind === 'incompatible'
        ? `时间对齐：不兼容（${alignment.reason}）`
        : '',
    baziZiweiError ? `八字与紫微互证计算失败：${baziZiweiError}` : '',
    omitted.length > 0
      ? `未纳入：${omitted.map((o) => `${o.label}（${o.reason}）`).join('、')}`
      : '',
  ].filter(Boolean);
  const layer1 = `【命主基准与合参范围】\n${layer1Lines.join('\n')}`;

  const alignmentSection = alignment
    ? formatBaziZiweiAlignmentSection(alignment, baziRaw, ziweiRaw)
    : '';

  // Layer 2: 跨体系主题矩阵
  const topic = parseQuestionContext(cleanQuestion).inferredTopic;
  const layer2 =
    !hasIncompatibleAlignment ? buildCrossTopicMatrix(computedSystems, computedMap, topic) : '';

  // Layer 3: 同源结构化互证与无共同量纲边界说明
  const hasExactBaziZiweiBalance =
    alignment?.kind === 'exact' &&
    Boolean(corroboration?.crossSystemBalance) &&
    corroboration!.crossSystemBalance.incomparable.length === 0;
  const hasAnyCorroboration =
    (alignment?.kind === 'exact' && Boolean(corroboration)) || pairedCorroborations.length > 0;

  const layer3Parts: string[] = [];
  if (alignment?.kind === 'exact' && corroboration) {
    layer3Parts.push(
      '范围说明（八字×紫微）：以下结构化对照仅适用于同一确切出生时刻的八字×紫微专用结构化互证，不代表全术数投票、打分或通用跨体系映射；除显式列出的同源互证外，不得自行补造其他跨体系互证。',
    );
    layer3Parts.push(formatCorroborationSection(corroboration));
    if (crossResonance?.formattedText) {
      layer3Parts.push(crossResonance.formattedText);
    }
    const supplementaryBalance = formatBaziZiweiSupplementaryBalanceLines(corroboration);
    if (supplementaryBalance) {
      layer3Parts.push(supplementaryBalance);
    }
  }
  for (const pair of pairedCorroborations) {
    layer3Parts.push(formatPairedCorroborationSection(pair));
  }
  if (!hasUnknownTime && (!hasIncompatibleAlignment || hasAnyCorroboration)) {
    if (hasAnyCorroboration && unpairedSystems.length > 0) {
      const unpairedLabels = unpairedSystems.map((id) => HECAN_SYSTEM_MAP.get(id)?.label ?? id);
      layer3Parts.push(
        `其余已选体系边界（${unpairedLabels.join('、')}）：未纳入上述同源结构化互证，无共同量纲（无法比较/依据不足），严禁以同对象、同时间或同口径为由自创跨体系映射、投票或共振结论，请按下方独立盘面事实分别陈述。`,
      );
    }
  }

  const layer3 =
    layer3Parts.length > 0
      ? `【跨体系共振与分歧预筛】\n${layer3Parts.join('\n')}`
      : hasUnknownTime
        ? '【跨体系对照说明】\n因出生时辰未定（输入不足/无法比较），未生成结构化跨体系互证；严禁从候选盘中挑选单一候选凑互证，请仅按已列真实时间交集分段或各体系独立边界陈述。'
        : hasIncompatibleAlignment
          ? '【跨体系对照说明】\n因已选盘面时间基准或精度不兼容（无法比较/依据不足），未生成结构化互证；严禁合并为跨体系印证或冲突结论，请按各体系独立事实分别陈述。'
          : computedSystems.length >= 2
            ? '【跨体系对照说明】\n全术数自选合参默认逐体系独立呈现。当前已选组合之间无同源天文/干支量纲，未随提示词提供结构化跨体系互证对象，跨体系维度一律按“无法比较/依据不足”处理；严禁以同对象、同时间或同口径为由将不同体系的术语、宫位、星曜、五行标签自创映射、投票、打分或硬凑一致结论。'
            : '';

  // Layer 4: 各体系精要证据卡（全 8 体系）
  const layer4Cards = computedSystems
    .map((id, idx) => {
      const num = CN_NUMERALS[idx] ?? String(idx + 1);
      const label = HECAN_SYSTEM_MAP.get(id)?.label ?? id;
      const body = buildEvidenceCard(id, computedMap[id]!);
      if (!body) return '';
      return `【${num}、${label}精要】\n${body}`;
    })
    .filter(Boolean);

  // 可选：典籍参考合并去重（仅显式开启 includeClassics === true 时注入）
  const includeClassics = options?.includeClassics === true;
  let classicsSection = '';
  if (includeClassics) {
    const seenClassics = new Set<string>();
    const classicLines: string[] = [];
    const classicsHeaderPatterns = [
      /^【典籍片段】$/u,
      /^【经典依据】$/u,
      /^【经典资料摘要】$/u,
    ];
    for (const id of computedSystems) {
      const raw = computedMap[id]?.result.prompt?.text ?? '';
      for (const pattern of classicsHeaderPatterns) {
        const block = extractNamedPromptBlock(raw, pattern);
        if (!block) continue;
        for (const line of block.split('\n')) {
          const trimmed = line.trim();
          if (!trimmed || trimmed.startsWith('- 说明：')) continue;
          if (seenClassics.has(trimmed)) continue;
          seenClassics.add(trimmed);
          classicLines.push(trimmed);
        }
      }
    }
    classicsSection =
      classicLines.length > 0
        ? `【典籍参考】\n${classicLines.slice(0, 10).join('\n')}`
        : '【典籍参考】\n- 说明：当前所选各体系盘面、主题或范围暂无可公开核验且匹配的古籍条文；请仅依据实算盘面事实解读，严禁自行补造原典引文。';
  }

  // Layer 5: 问题 + 定制契约
  const questionSection = `【问题】\n${cleanQuestion}`;
  const contractSection = buildMultiHecanContract({
    computedSystems,
    question: cleanQuestion,
    flowYear,
    alignmentStatus: alignment?.kind ?? 'none',
    hasUnknownTime,
    hasExactBaziZiweiBalance,
    hasAnyCorroboration,
    hasUnpairedSystems: unpairedSystems.length > 0,
    includeClassics,
    promptPrefs: options?.promptPrefs,
  });
  const topAnchor = buildTopTaskAnchorIfNeeded(flowYear, options?.promptPrefs);

  const text = [
    topAnchor,
    layer1,
    alignmentSection,
    layer2,
    layer3,
    ...layer4Cards,
    classicsSection,
    contractSection,
    questionSection,
  ]
    .filter(Boolean)
    .join('\n\n');

  const charts: Partial<Record<HecanSystemId, unknown>> = {};
  for (const id of computedSystems) {
    charts[id] = computedMap[id]!.result.data;
  }

  const titleName =
    computedLabels.length <= 3
      ? `${computedLabels.join('·')}合参`
      : `全术数合参（${computedLabels.length}项）`;

  return {
    currentTime: new Date().toISOString(),
    summary: {
      title: titleName || `全术数合参（${selectedLabels.join('·')}）`,
      tags: computedLabels.length > 0 ? computedLabels : selectedLabels,
      lines: [
        `已纳入 ${computedSystems.length} 项术数：${computedLabels.join('、') || '无'}`,
        ...(pairedCorroborations.length > 0 || (alignment?.kind === 'exact' && corroboration)
          ? [
              `同源结构化互证：${[
                ...(alignment?.kind === 'exact' && corroboration ? ['八字×紫微'] : []),
                ...pairedCorroborations.map((p) => p.title.split('（')[0]),
              ].join('、')}`,
            ]
          : []),
        ...(alignment?.kind === 'candidates'
          ? [`真实时间交集：共 ${alignment.candidates.length} 个候选时段（未锁定单一出生时刻）`]
          : alignment?.kind === 'incompatible'
            ? [`时间对齐提醒：${alignment.reason}`]
            : []),
        ...(omitted.length > 0
          ? [`未计算：${omitted.map((o) => `${o.label}（${o.reason}）`).join('、')}`]
          : []),
      ],
    },
    data: {
      kind: 'multi-hecan',
      selectedSystems,
      computedSystems,
      anchors,
      omitted,
      ...(alignment ? { alignment } : {}),
      ...(corroboration ? { corroboration } : {}),
      ...(baziZiweiError ? { baziZiweiError } : {}),
      ...(crossResonance ? { crossResonance } : {}),
      ...(pairedCorroborations.length ? { pairedCorroborations } : {}),
      ...(pairedSystems.length ? { pairedSystems } : {}),
      ...(unpairedSystems.length ? { unpairedSystems } : {}),
      flowYear,
      charts,
    },
    prompt: { text },
  };
}
