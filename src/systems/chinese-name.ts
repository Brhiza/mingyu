import { birthElementCheck, manualElementTarget, namingElements } from './naming/element-evidence';
import { namingSchoolEvidence } from './naming/school-evidence';
import type { z } from 'zod';
import type { chineseNameInput } from '../schemas/index';
import type { CharacterIndexLoader, CharacterShardLoader } from '../data/loaders/character-data';
import type { StaticDatasetLoader } from '../data/loaders/static-data';
import { inputError } from '../core/domain-error-base';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import type { PromptMeta } from '../prompt/prompt-meta';
import { classifySancai } from './naming/sancai';
import { detectCrossPositionHomophonesAndTaboos } from './chinese-naming-relations';
import { allNameReadings, baseNameReading, birthFacts, birthForNaming, detectToneCategory, evaluatePhoneticsAndForm, firstNameReading, nameFacts, nameReading, nameStructure, namingDetails, namingPromptSelection, resolveNamingPreferences, splitSurname, summarizeMultiCharNumerology } from './naming-foundation';
import { digestChineseName } from './situation-digest/naming';
import { buildChineseNameTopicFocus } from './naming/topic-focus';

type Input = z.infer<typeof chineseNameInput>;
type Source = Omit<Input, 'question' | 'currentTime'>;
type NameAnalysis = ReturnType<typeof nameStructure>;
type NamePreference = ReturnType<typeof resolveNamingPreferences>['preference'];
type NameBirthContext = Awaited<ReturnType<typeof birthForNaming>>;

export function analyzeChineseNameRelations(
  analysis: NameAnalysis,
  preference: NamePreference,
  birthContext: NameBirthContext,
  manualOverride = manualElementTarget(preference),
) {
  const [tr, rd] = analysis.sancaiEvidence.relations;
  const sancaiFlow = classifySancai([tr, rd])?.flow ?? '三才关系待核';

  const gridValues = Object.values(analysis.grids);
  const jiGrids = gridValues.filter((g) => g.level === '大吉' || g.level === '吉').length;
  const halfJiGrids = gridValues.filter((g) => g.level === '半吉').length;
  const xiongGrids = gridValues.filter((g) => g.level === '凶' || g.level === '大凶').length;

  const readings = analysis.chars.map((c) => {
    const reading = firstNameReading(nameReading(c));
    return { char: c.char, isSurname: c.isSurname, reading, base: reading ? baseNameReading(reading) : '' };
  });
  const { adjacentHomophones, crossHomophones, tabooWarnings } = detectCrossPositionHomophonesAndTaboos(readings);
  const baseWarningSet = new Set([...adjacentHomophones, ...crossHomophones, ...tabooWarnings]);
  const basePf = evaluatePhoneticsAndForm(analysis.chars);
  const baseSoundWarnSet = new Set(basePf.soundWarnings);
  const polyphonicWarnings: string[] = [];
  analysis.chars.forEach((c, idx) => {
    const alts = allNameReadings(nameReading(c)).slice(1);
    for (const alt of alts) {
      const altReadings = readings.map((r, rIdx) => (rIdx === idx ? { ...r, reading: alt, base: baseNameReading(alt) } : r));
      const altRes = detectCrossPositionHomophonesAndTaboos(altReadings);
      for (const w of [...altRes.adjacentHomophones, ...altRes.crossHomophones, ...altRes.tabooWarnings]) {
        if (!baseWarningSet.has(w)) polyphonicWarnings.push(`${c.char}(${alt})：${w}`);
      }
      const altChars = analysis.chars.map((item, cIdx) => (
        cIdx === idx ? { ...item, ...('surnameReading' in item ? { surnameReading: alt } : { pinyin: alt }) } : item
      ));
      const altPf = evaluatePhoneticsAndForm(altChars);
      if (altPf.toneLabel !== basePf.toneLabel) {
        polyphonicWarnings.push(`${c.char}(${alt})：平仄${basePf.toneLabel}→${altPf.toneLabel}`);
      }
      for (const sw of altPf.soundWarnings) {
        if (!baseSoundWarnSet.has(sw)) polyphonicWarnings.push(`${c.char}(${alt})：声韵${sw}`);
      }
    }
  });
  const uniquePolyphonicWarnings = [...new Set(polyphonicWarnings)];
  const homophones = [...adjacentHomophones, ...crossHomophones];
  const tones = readings.map((r) => detectToneCategory(r.reading));
  const pf = basePf;
  const toneSummary =
    tones.every((t) => t !== '待考' && t === tones[0])
      ? `${tones.join('–')}（平仄单一）`
      : tones.includes('平') && tones.includes('仄')
        ? `${tones.join('–')}（平仄错落）`
        : tones.join('–');

  const structures = analysis.chars.map((c) => c.structure ?? '待考');
  const uniqueStructures = new Set(structures.filter((s) => s !== '待考'));
  const complexChars = analysis.chars.filter((c) => c.structure === '全包围' || c.structure === '穿插').map((c) => c.char);
  const strokes = analysis.chars.map((c) => c.kangxiStrokes);
  const strokeSpan = Math.max(...strokes) - Math.min(...strokes);
  const radicalCounts = new Map<string, string[]>();
  for (const c of analysis.chars) {
    if (!c.radical) continue;
    const list = radicalCounts.get(c.radical) ?? [];
    list.push(c.char);
    radicalCounts.set(c.radical, list);
  }
  const dupRadicals = [...radicalCounts.entries()].filter(([, cs]) => cs.length >= 2).map(([rad, cs]) => `${cs.join('')}同「${rad}」旁`);
  const adjacentText = adjacentHomophones.length ? adjacentHomophones.join('、') : pf.missingReading ? '待核' : '无同音或近音冲突';
  const soundIssuesText = (pf.missingReading ? '；读音不全，谐音仅核已知首读' : '')
    + (pf.soundWarnings.length ? `；声韵提示：${pf.soundWarnings.join('、')}` : pf.missingReading ? '' : '；按首读未见双声、叠韵或三连上声');
  const structureLabel = uniqueStructures.size > 1 ? '结构错落' : structures.includes('待考') ? '结构待考' : '结构单一';
  const formSummary = `${structures.join('–')}（${structureLabel}${complexChars.length ? `，含繁复结构：${complexChars.join('、')}` : ''}${dupRadicals.length ? `，同偏旁提醒：${dupRadicals.join('、')}` : ''}；${pf.simplifiedLabel}·${pf.simplifiedCounts.map(n => n ?? '待考').join('/')}画${pf.formWarnings.length ? `·${pf.formWarnings.join('、')}` : ''}；康熙跨度${strokeSpan}画）`;

  const givenChars = analysis.chars.filter((c) => !c.isSurname);
  const renElement = analysis.grids.ren.wuxing;
  const zongElement = analysis.grids.zong.wuxing;

  const { favorableAll, avoidElements, conditionalAvoidElements } = namingElements(birthContext, preference, manualOverride);

  const charFavorableHits = givenChars.filter((c) => c.wuxing && favorableAll.includes(c.wuxing)).map((c) => `${c.char}（${c.wuxing}）`);
  const charConditionalHits = givenChars
    .filter((c) => c.wuxing && !favorableAll.includes(c.wuxing) && preference.conditional.includes(c.wuxing))
    .map((c) => `${c.char}（${c.wuxing}）`);
  const charAvoidHits = givenChars.filter((c) => c.wuxing && avoidElements.includes(c.wuxing)).map((c) => `${c.char}（${c.wuxing}）`);
  const charConditionalAvoidHits = givenChars
    .filter((c) => c.wuxing && conditionalAvoidElements.includes(c.wuxing))
    .map((c) => {
      const segs = birthContext!.segments;
      const avoidCount = segs.filter((seg) => seg.usefulGod.unfavorable.includes(c.wuxing!)).length;
      return `${c.char}·${c.wuxing}[${avoidCount}/${segs.length}时段忌]`;
    });

  const gridCoordination: string[] = [];
  if (favorableAll.includes(renElement)) gridCoordination.push(`人格${renElement}${manualOverride ? '符合指定目标' : '合喜用'}`);
  else if (avoidElements.includes(renElement)) gridCoordination.push(`人格${renElement}涉忌神`);
  if (favorableAll.includes(zongElement)) gridCoordination.push(`总格${zongElement}${manualOverride ? '符合指定目标' : '合喜用'}`);
  else if (avoidElements.includes(zongElement)) gridCoordination.push(`总格${zongElement}涉忌神`);

  const modelCheck = manualOverride || birthContext?.segments.length && birthContext.segments.length > 1
    ? birthElementCheck(birthContext, givenChars.map(c => c.wuxing)) : '';
  const wuxingBalanceLine = manualOverride
    ? `指定五行${favorableAll.join('、')}：名字命中${charFavorableHits.join('、') || '无'}${gridCoordination.length ? `；数理五行呼应：${gridCoordination.join('、')}` : ''}。用户偏好不等于命局喜用。`
    : favorableAll.length || preference.conditional.length || avoidElements.length || conditionalAvoidElements.length
      ? `喜忌五行制衡：名字补益喜用：${charFavorableHits.join('、') || '无'}${charConditionalHits.length ? `（条件喜用：${charConditionalHits.join('、')}）` : ''}；涉忌神冲突：${charAvoidHits.join('、') || '无'}${charConditionalAvoidHits.length ? `（条件涉忌：${charConditionalAvoidHits.join('、')}）` : ''}${gridCoordination.length ? `；数理五行呼应：${gridCoordination.join('、')}` : ''}（净补益：喜用+${charFavorableHits.length}字/忌神-${charAvoidHits.length}字）。`
      : `喜忌五行制衡：未指定喜用或出生资料，名字用字五行：${givenChars.map((c) => `${c.char}（${c.wuxing ?? '待考'}）`).join('、')}；人格属${renElement}、总格属${zongElement}。`;

  const fullNameChain = summarizeMultiCharNumerology(analysis.chars.map((c) => ({
    char: c.char, kangxiStrokes: c.kangxiStrokes, wuxing: c.wuxing, radical: c.radical,
  })));
  const gridElementCounts = new Map<string, number>();
  for (const g of gridValues) gridElementCounts.set(g.wuxing, (gridElementCounts.get(g.wuxing) ?? 0) + 1);
  const gridElementSummary = ['木', '火', '土', '金', '水']
    .filter((el) => (gridElementCounts.get(el) ?? 0) > 0)
    .map((el) => `${el}${gridElementCounts.get(el)}`)
    .join('·');

  const lines = [
    `三才五格流通：${analysis.sancaiEvidence.combo}（${sancaiFlow}；成功运：${tr.explanation}，基础运：${rd.explanation}）；五格吉凶分布：吉 ${jiGrids}、半吉 ${halfJiGrids}、凶 ${xiongGrids}${gridElementSummary ? `；五格五行分布：${gridElementSummary}` : ''}。`,
    `音形义与谐音检查：读音 ${readings.map((r) => `${r.char}(${r.reading || '待考'})`).join(' ')}，平仄 ${toneSummary}；相邻同音/近音：${adjacentText}${crossHomophones.length ? `；跨位同音/近音：${crossHomophones.join('、')}` : ''}${tabooWarnings.length ? `；谐音忌讳提醒：${tabooWarnings.join('、')}` : ''}${uniquePolyphonicWarnings.length ? `；多音字备选音韵与谐音：${uniquePolyphonicWarnings.join('、')}` : ''}${soundIssuesText}；字形：${formSummary}。`,
    ...(fullNameChain ? [`全名五行与笔画流转：${fullNameChain}。`] : []),
    wuxingBalanceLine,
    ...(modelCheck ? [modelCheck] : []),
  ];

  return {
    sancaiFlow,
    missingReading: pf.missingReading,
    homophones,
    crossHomophones,
    tabooWarnings,
    toneSummary,
    manualOverride,
    charFavorableHits,
    charAvoidHits,
    charConditionalHits,
    charConditionalAvoidHits,
    gridCoordination,
    text: lines.join('\n'),
  };
}

async function dataFor(input: Source, loadShard?: CharacterShardLoader, loadIndex?: CharacterIndexLoader, staticDataset?: StaticDatasetLoader) {
  const { chars, surnameLength, surname, given } = splitSurname(input.fullName, input.surnameLength);
  if (chars.some((char) => !/\p{Script=Han}/u.test(char))) throw inputError('姓名只能包含汉字。', 'fullName');
  if (chars.length <= surnameLength || chars.length > surnameLength + 2) throw inputError('姓名需由一至二字姓氏和一至二字名字组成。', 'fullName');
  const [details, birthContext] = await Promise.all([namingDetails(chars, loadShard, loadIndex), birthForNaming(input.birth, input.birthRange, staticDataset, input.baziRules)]);
  const { preference, manualOverride } = resolveNamingPreferences(input.preferredElements, birthContext);
  const analysis = nameStructure(surname, given, details, preference.stable, preference.conditional);
  return { data: { input, birthContext, preference, analysis }, manualOverride };
}
type Data = Awaited<ReturnType<typeof dataFor>>['data'];
function render(data: Data, question: string, options: Input['prompt'], manualOverride: boolean) {
  const relations = analyzeChineseNameRelations(data.analysis, data.preference, data.birthContext, manualOverride);
  const digestLines = digestChineseName({ ...data, relations });
  const topicFocus = buildChineseNameTopicFocus(data, relations, question);
  const birthSection = data.birthContext || data.preference.source !== '未指定'
    ? `【出生与五行参考】\n五行方向来源：${data.preference.source}。${data.birthContext ? `\n${birthFacts(data.birthContext)}` : ''}`
    : '';
  const text = [
    digestLines.length ? `【局势要点】\n${digestLines.join('\n')}` : '',
    `【姓名资料与计算】\n${nameFacts(data.analysis)}`,
    `【音形义与三才喜忌制衡关系】\n${relations.text}`,
    topicFocus,
    birthSection,
    namingSchoolEvidence(data.input, [data.analysis], options?.schools),
    namingPromptSelection(options, 'name-analysis'),
    `【问题】\n${question}`,
  ].filter(Boolean).join('\n\n');
  return { text };
}
export function buildChineseNamePromptMeta(data: { birthContext?: { precision?: string } | null }): PromptMeta {
  return {
    uncertainTime: data.birthContext?.precision === 'range',
    isPaginated: false,
    hasExactCrossBalance: false,
  };
}
export async function chineseName(input: Input, loadShard?: CharacterShardLoader, loadIndex?: CharacterIndexLoader, staticDataset?: StaticDatasetLoader) {
  const { question, currentTime: _time, ...source } = input;
  const { data, manualOverride } = await dataFor(source, loadShard, loadIndex, staticDataset);
  return { data, summary: { title: '姓名分析', lines: [`${data.analysis.surname}${data.analysis.given}`, `三才：${data.analysis.sancaiEvidence.combo}`] }, prompt: render(data, question, input.prompt, manualOverride), promptMeta: buildChineseNamePromptMeta(data) };
}
export async function promptForSavedChineseName(
  data: unknown,
  source: Source,
  question: string,
  options: Input['prompt'],
  loadShard?: CharacterShardLoader,
  loadIndex?: CharacterIndexLoader,
  staticDataset?: StaticDatasetLoader,
) {
  const { data: expected, manualOverride } = await dataFor(source, loadShard, loadIndex, staticDataset);
  assertSavedSnapshotMatch(data, expected, '姓名分析结果与输入不一致。');
  return render(expected, question, options ?? source.prompt, manualOverride);
}
