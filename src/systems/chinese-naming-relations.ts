import { birthElementCheck, namingElements } from './naming/element-evidence';
import { namingSchoolEvidence } from './naming/school-evidence';
import copy from './data/chinese-naming-interpretation.json';
import type { z } from 'zod';
import type { chineseNamingInput } from '../schemas/index';
import type { CharacterDictionary } from './characters';
import { homophonePenalty, han, namingReading, type NamingReading } from './chinese-naming-pool';
import {
  birthFacts,
  birthForNaming,
  detectToneCategory,
  evaluatePhoneticsAndForm,
  nameCharacterFacts,
  nameFacts,
  nameReading,
  nameStructure,
  namingPreferences,
  namingPromptSelection,
} from './naming-foundation';
import { formatSections } from './shared/declarative';
import { digestChineseNaming } from './situation-digest/naming';
import { isSmoothNamingSancai } from './naming/sancai';
import { buildChineseNamingTopicFocus } from './naming/topic-focus';

type Input = z.infer<typeof chineseNamingInput>;
type Source = Omit<Input, 'question' | 'currentTime'>;

export interface NamingCandidateSummary {
  fullName: string;
  givenName: string;
  alternateSpellings?: string[];
  analysis: ReturnType<typeof nameStructure>;
  selectionEvidence: {
    preferredCharacters: string[];
    generationCharacter: string | null;
    generationPosition: string | null;
    favorableElementCharacters: string[];
    conditionalFavorableElementCharacters: string[];
  };
}

export interface NamingDataPayload {
  input: Source;
  birthContext: Awaited<ReturnType<typeof birthForNaming>>;
  preference: ReturnType<typeof namingPreferences>;
  unavailablePreferredCharacters: string[];
  selectedCharacters: string[];
  selectionScope: string;
  candidates: NamingCandidateSummary[];
}

export const HOMOPHONE_TABOO_HINTS: Readonly<Record<string, string>> = {
  书: '与“输”同音（如连姓或在意胜负谐音可酌情避开）',
  输: '含“输”负向字义/谐音',
  思: '与“死”音近（部分语境/方言留意）',
  斯: '与“死”音近（部分语境/方言留意）',
  梅: '与“霉”同音',
  杜: '与“堵”同音',
  范: '与“犯”同音',
  樊: '与“烦/犯”音近',
  史: '与“死/屎”音近',
  吴: '与“无”同音',
};

const NAMING_PHRASE_TABOOS = new Map<string, string>([
  ['du zi teng', '与“肚子疼”谐音'],
  ['shi zhen xiang', '与“屎真香”谐音'],
  ['mei wen hua', '与“没文化”谐音'],
  ['lai yue jing', '与“来月经”谐音'],
  ['wei sheng jin', '与“卫生巾”谐音'],
  ['zhu yi qun', '与“猪一群”谐音'],
  ['fan jian', '与“犯贱”谐音'],
  ['fan tong', '与“饭桶”谐音'],
  ['yang wei', '与“阳痿”谐音'],
  ['mei qian', '与“没钱”谐音'],
  ['mei yong', '与“没用”谐音'],
  ['qin shou', '与“禽兽”谐音'],
  ['pang guang', '与“膀胱”谐音'],
  ['xia jian', '与“下贱”谐音'],
  ['sha ren', '与“杀人”谐音'],
  ['liu mang', '与“流氓”谐音'],
  ['duan ming', '与“断命”谐音'],
  ['shi bai', '与“失败”谐音'],
  ['sha gua', '与“傻瓜”谐音'],
  ['zhu tou', '与“猪头”谐音'],
  ['wang ba', '与“王八”谐音'],
  ['la ji', '与“垃圾”谐音'],
  ['wu gui', '与“乌龟”谐音'],
  ['fan zui', '与“犯罪”谐音'],
  ['si wang', '与“死亡”谐音'],
  ['lao shu', '与“老鼠”谐音'],
  ['kui qian', '与“亏钱”谐音'],
  ['shu qian', '与“输钱”谐音'],
  ['bing tong', '与“病痛”谐音'],
  ['po chan', '与“破产”谐音'],
]);

export interface NamingReadingItem {
  char: string;
  isSurname: boolean;
  reading: string;
  base: string;
}

export function detectCrossPositionHomophonesAndTaboos(items: readonly NamingReadingItem[]) {
  const adjacentHomophones: string[] = [];
  const crossHomophones: string[] = [];
  const tabooWarnings: string[] = [];

  for (let i = 0; i < items.length; i += 1) {
    const a = items[i]!;
    if (!a.isSurname) {
      const hint = HOMOPHONE_TABOO_HINTS[a.char];
      if (hint) tabooWarnings.push(`含「${a.char}」（${hint}）`);
    }
    if (!a.reading) continue;
    for (let j = i + 1; j < items.length; j += 1) {
      const b = items[j]!;
      if (!b.reading) continue;
      const isAdjacent = j === i + 1;
      if (a.reading === b.reading) {
        if (isAdjacent) adjacentHomophones.push(`${a.char}${b.char}（完全同音 ${b.reading}）`);
        else crossHomophones.push(`${a.char}…${b.char}（跨位同音 ${b.reading}）`);
      } else if (a.base && a.base === b.base) {
        if (isAdjacent) adjacentHomophones.push(`${a.char}${b.char}（近音同韵 ${a.reading}/${b.reading}）`);
        else crossHomophones.push(`${a.char}…${b.char}（跨位近音 ${a.reading}/${b.reading}）`);
      }

      if (a.base && b.base) {
        const pairReason = NAMING_PHRASE_TABOOS.get(`${a.base} ${b.base}`);
        if (pairReason) {
          tabooWarnings.push(
            isAdjacent
              ? `连读谐音忌讳「${a.char}${b.char}」（${pairReason}）`
              : `跨位谐音忌讳「${a.char}…${b.char}」（${pairReason}）`,
          );
        }
      }
      for (let k = j + 1; k < items.length; k += 1) {
        const c = items[k]!;
        if (!a.base || !b.base || !c.base) continue;
        const tripleReason = NAMING_PHRASE_TABOOS.get(`${a.base} ${b.base} ${c.base}`);
        if (tripleReason) {
          const contiguous = j === i + 1 && k === j + 1;
          tabooWarnings.push(
            contiguous
              ? `连读谐音忌讳「${a.char}${b.char}${c.char}」（${tripleReason}）`
              : `跨位谐音忌讳「${a.char}${j === i + 1 ? '' : '…'}${b.char}${k === j + 1 ? '' : '…'}${c.char}」（${tripleReason}）`,
          );
        }
      }
    }
  }

  return {
    adjacentHomophones,
    crossHomophones,
    tabooWarnings: [...new Set(tabooWarnings)],
  };
}

export function formatCandidateText(candidates: Array<{ fullName: string; alternateSpellings?: string[]; analysis: ReturnType<typeof nameStructure> }>) {
  const seenSancai = new Set<string>();
  return candidates.map((candidate, index) =>
    `${index + 1}. ${candidate.fullName}${candidate.alternateSpellings ? `（可选写法：${candidate.alternateSpellings.join('、')}）` : ''}\n${nameFacts(candidate.analysis, false, { seenSancai })}`
  ).join('\n\n');
}

export function analyzeChineseNamingRelations(data: NamingDataPayload) {
  const total = data.candidates.length;
  const counts = {
    ...copy.relationCounts,
    crossHomophoneConflictCount: 0,
    tabooConflictCount: 0,
  };
  if (!total) {
    return {
      ...counts,
      crossHomophoneCandidates: [] as string[],
      tabooAlerts: [] as string[],
      phoneticWarnings: [] as string[][],
      text: copy.noRelations,
    };
  }

  const { manual, favorableAll, avoidElements } = namingElements(data.birthContext, data.preference);

  const topLines: string[] = [];
  const readingsCache = new Map<string, NamingReading>();
  const read = (pinyin: string) => {
    const cached = readingsCache.get(pinyin);
    if (cached) return cached;
    const reading = namingReading(pinyin);
    readingsCache.set(pinyin, reading);
    return reading;
  };

  const phoneticWarnings: string[][] = [];
  const crossHomophoneCandidates: string[] = [];
  const tabooAlerts: string[] = [];

  for (const [index, candidate] of data.candidates.entries()) {
    const { analysis } = candidate;
    const isSmooth = isSmoothNamingSancai(candidate);

    const readings = analysis.chars.map((c) => nameReading(c) ?? '');
    const parsedReadings = readings.map(read);
    const tones = readings.map(detectToneCategory);
    const toneBalanced = tones.includes('平') && tones.includes('仄');
    const hasHomophone = parsedReadings.some((reading, i) => i > 0 && homophonePenalty(parsedReadings[i - 1]!, reading) < 0);
    const structures = new Set(analysis.chars.map((c) => c.structure).filter(Boolean));

    const readingItems: NamingReadingItem[] = analysis.chars.map((c, i) => ({
      char: c.char,
      isSurname: c.isSurname,
      reading: parsedReadings[i]!.first,
      base: parsedReadings[i]!.base,
    }));
    const { adjacentHomophones, crossHomophones, tabooWarnings } = detectCrossPositionHomophonesAndTaboos(readingItems);
    phoneticWarnings.push([...adjacentHomophones, ...crossHomophones, ...tabooWarnings]);
    if (crossHomophones.length) {
      counts.crossHomophoneConflictCount += 1;
      crossHomophoneCandidates.push(`${candidate.fullName}(${crossHomophones.join('、')})`);
    }
    if (tabooWarnings.length) {
      counts.tabooConflictCount += 1;
      for (const warning of tabooWarnings) {
        tabooAlerts.push(`${candidate.fullName}${warning}`);
      }
    }

    const givenChars = analysis.chars.filter((c) => !c.isSurname);
    const favHits = givenChars.filter((c) => c.wuxing && favorableAll.includes(c.wuxing)).map((c) => `${c.char}(${c.wuxing})`);
    const avoidHits = givenChars.filter((c) => c.wuxing && avoidElements.includes(c.wuxing)).map((c) => `${c.char}(${c.wuxing})`);
    counts.smoothSancaiCount += Number(isSmooth);
    counts.balancedToneCount += Number(toneBalanced);
    counts.homophoneConflictCount += Number(hasHomophone);
    counts.variedStructureCount += Number(structures.size > 1);
    counts.favorableHitCount += Number(favHits.length > 0);
    counts.avoidConflictCount += Number(avoidHits.length > 0);

    if (index < 3) {
      const pf = evaluatePhoneticsAndForm(analysis.chars);
      const sancaiTag = isSmooth ? `${analysis.sancaiEvidence.combo}无克` : `${analysis.sancaiEvidence.combo}含克（${analysis.sancai.level}）`;
      const soundTag = `${pf.toneLabel}/${hasHomophone ? '含近同音' : pf.missingReading ? '读音待核' : '无相邻叠音'}${pf.soundWarnings.length ? `·${pf.soundWarnings[0]}` : ''}·${pf.simplifiedLabel}`;
      const check = manual || data.birthContext?.precision === 'range'
        ? birthElementCheck(data.birthContext, givenChars.map(c => c.wuxing)) : '';
      const wxTag = manual ? `指定五行命中:${favHits.join('、') || '无'}`
        : favorableAll.length || avoidElements.length
          ? `补喜:${favHits.join('、') || '无'}｜涉忌:${avoidHits.join('、') || '无'}`
          : `名五行:${givenChars.map((c) => c.wuxing ?? '待考').join('/')}`;
      topLines.push(`${candidate.fullName}：${sancaiTag}｜${soundTag}｜${wxTag}${check ? '｜' + check : ''}`);
    }
  }

  const { smoothSancaiCount, balancedToneCount, variedStructureCount, homophoneConflictCount, crossHomophoneConflictCount, tabooConflictCount, favorableHitCount, avoidConflictCount } = counts;
  const lines = [
    `三才流通统计：共 ${total} 个候选，三才无相克 ${smoothSancaiCount}/${total} 个，含相克 ${total - smoothSancaiCount}/${total} 个。`,
    `按已知首读检查：平仄错落 ${balancedToneCount}/${total} 个；字形结构错落 ${variedStructureCount}/${total} 个；相邻同音/近音冲突 ${homophoneConflictCount}/${total} 个；跨位同音/近音冲突 ${crossHomophoneConflictCount}/${total} 个；谐音忌讳提醒 ${tabooConflictCount}/${total} 个。`,
    manual ? `指定五行（${favorableAll.join('、')}）命中候选 ${favorableHitCount}/${total} 个。用户偏好不等于命局喜用。${birthElementCheck(data.birthContext, favorableAll)}`
      : data.birthContext && !favorableAll.length && !avoidElements.length
      ? '喜忌五行制衡：没有共同喜用或共同忌神，逐时段核对。'
      : favorableAll.length || avoidElements.length
      ? `喜忌五行制衡：命中喜用（${favorableAll.join('、') || '无'}）候选 ${favorableHitCount}/${total} 个；涉共同忌神（${avoidElements.join('、') || '无'}）候选 ${avoidConflictCount}/${total} 个。`
      : `喜忌五行制衡：未指定喜用或出生资料，按三才五格与音形义排序。`,
    `前列候选制衡速览：${topLines.join('；')}。`,
    ...phoneticWarnings.flatMap((warnings, index) => warnings.length
      ? [`${data.candidates[index].fullName}音义提醒：${warnings.join('；')}。`] : []),
  ];

  return {
    ...counts,
    crossHomophoneCandidates,
    tabooAlerts: [...new Set(tabooAlerts)],
    phoneticWarnings,
    text: lines.join('\n'),
  };
}

export function renderChineseNamingPrompt(
  data: NamingDataPayload,
  question: string,
  options: Input['prompt'],
  dict: CharacterDictionary,
  candidateText: string,
  relations = analyzeChineseNamingRelations(data),
) {
  const forbiddenForms = [...new Set(han(data.input.forbiddenCharacters).flatMap((char) => {
    const item = dict.metadata(char);
    return item ? [item.simplified, item.traditional] : [char];
  }))];
  const gender = copy.gender[data.input.gender ?? 'general'];
  const femaleIntent = data.input.gender === 'female' || /(?:女宝|女儿|女孩|女生|千金|女婴)/u.test(question);
  const position = data.input.generationPosition === 'second' ? '名字末字' : '名字首字';
  const characters = new Map<string, Parameters<typeof nameCharacterFacts>[0]>();
  for (const candidate of data.candidates) for (const item of candidate.analysis.chars) characters.set(`${item.isSurname}:${item.char}`, item);
  const digestLines = digestChineseNaming({ ...data, relations });
  const birthRef = data.birthContext || data.preference.source !== '未指定'
    ? [`五行方向来源：${data.preference.source}。${data.birthContext ? `\n${birthFacts(data.birthContext)}` : ''}`]
    : [];
  const femaleFirmNums = new Set([21, 23, 33, 39]);
  const femaleFirmHits = femaleIntent
    ? data.candidates.flatMap((c) => {
        const hitGrids = (['ren', 'di', 'zong'] as const)
          .filter((k) => femaleFirmNums.has(c.analysis.grids[k].num))
          .map((k) => `${k === 'ren' ? '人格' : k === 'di' ? '地格' : '总格'}${c.analysis.grids[k].num}`);
        return hitGrids.length ? [`${c.fullName}(${hitGrids.join('/')})`] : [];
      })
    : [];
  const femaleNote = femaleFirmHits.length
    ? `女命数理提示：${femaleFirmHits.join('、')}命中传统首领刚毅数(21/23/33/39)；现代重独立事业无妨，偏好传统温婉可酌选。`
    : '';
  const seenNames = new Set<string>();
  const mirrorPairs: string[] = [];
  for (const { givenName: a } of data.candidates) {
    if ([...a].length !== 2 || seenNames.has(a)) continue;
    const rev = [...a].reverse().join('');
    if (seenNames.has(rev)) mirrorPairs.push(`${data.input.surname}${rev}/${data.input.surname}${a}`);
    seenNames.add(a);
  }
  const mirrorNote = mirrorPairs.length
    ? `同字互换候选提示：${mirrorPairs.join('、')}为双字互换组合，建议对比平仄意蕴并留意其余不同用字方案。`
    : '';
  const extraRelationNotes = [femaleNote, mirrorNote].filter(Boolean).join('\n');
  const topicFocus = buildChineseNamingTopicFocus(data, relations, question);
  // 排序随追问变化，标记只写入此次正文，不能污染共用候选缓存。
  const markedCandidates = topicFocus.selected.length ? candidateText.replace(/^(\d+)\. /gmu, (title, number: string) =>
    topicFocus.selected.includes(Number(number) - 1) ? title + '〔专轴优选〕' : title) : candidateText;
  const text = formatSections([
    { title: '局势要点', lines: digestLines },
    { title: '起名条件', lines: [
      data.selectionScope,
      [
        `姓氏${data.input.surname}`,
        `字数${data.input.givenNameLength ?? 2}`,
        `取向${femaleIntent && gender === '通用' ? '通用（所问提及女宝）' : gender}`,
        data.input.preferredCharacters ? `偏好字${data.input.preferredCharacters}` : '',
        data.input.forbiddenCharacters ? `忌用字${data.input.forbiddenCharacters}` : '',
        data.input.generationCharacter ? `辈分字${data.input.generationCharacter}（${position}）` : '',
        (data.input.givenNameLength ?? 2) === 2 ? '双字名排序兼顾结构变化，同部首适当减分' : '',
      ].filter(Boolean).join('；') + '。',
    ] },
    { title: '未收录偏好字', lines: [data.unavailablePreferredCharacters.length > 0 && `${data.unavailablePreferredCharacters.join('、')}未收录，未参与候选生成。`] },
    { title: '避讳字形', lines: [forbiddenForms.length > 0 && `对应简繁字形均回避：${forbiddenForms.join('、')}。`] },
    { title: '出生与五行参考', lines: birthRef },
    { title: '音形义与三才喜忌制衡关系', lines: [relations.text, extraRelationNotes].filter(Boolean) },
    { lines: [topicFocus.text] },
    { title: '候选用字', lines: [[...characters.values()].map((item) => nameCharacterFacts(item, { concise: true })).join('\n') || '当前没有候选用字。'] },
    { title: '候选姓名', lines: [markedCandidates || '当前约束下没有形成候选。'] },
    { lines: [namingSchoolEvidence(data.input, data.candidates.map(c => c.analysis), options?.schools, topicFocus.selected)] },
    { lines: [namingPromptSelection(options, 'naming')] },
    { lines: [`【问题】\n${question}`] },
  ]);
  return { text };
}
