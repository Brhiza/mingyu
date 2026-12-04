import { getDunJiaStem } from '../qimen/layout';
import { analyzeQimenPatternRelations } from '../qimen/patterns';
import { QIMEN_PALACE_ELEMENTS, hasTianPanStar, hasTianPanStem, inspectQimenPalaceObstructions } from '../qimen/palace';
import type { QimenData, QimenJiuGongGe } from '../qimen/types';
import { evaluateSchoolRules, clampScore, compareWuxing, signals, schoolNotes, renderNote } from './shared';

const QIMEN_GOOD_DOORS = new Set(['开门', '休门', '生门']);
const QIMEN_BAD_DOORS = new Set(['死门', '惊门', '伤门']);

function inspectQimenPalaceFlags(
  palace: QimenJiuGongGe | undefined,
  voidPalaceNums: ReadonlySet<number>,
): string[] {
  if (!palace) return [];
  const { doorPressure, punishments, tombs } = inspectQimenPalaceObstructions(palace);
  return [
    ...(doorPressure ? ['门迫'] : []),
    ...punishments.map((stem) => stem + '击刑'),
    ...tombs.map(({ stem }) => stem + '入墓'),
    ...(voidPalaceNums.has(palace.gong) ? ['逢旬空'] : []),
  ];
}

export function evaluateQimenSchoolAlgorithms(
  data: QimenData,
  schools: readonly ('gongwei' | 'geju' | 'zhuke')[] | undefined,
) {
  if (!schools?.length) return [];
  const zhiFuPalace = data.jiuGongGe.find((g) => hasTianPanStar(g, data.zhiFu));
  const zhiShiPalace = data.jiuGongGe.find((g) => g.renPan.door === data.zhiShi);
  const voidPalaceNums = new Set(data.voidPalaces?.map((item) => item.palace));

  const methodLabel = data.method === 'feipan'
    ? `飞盘法（${data.feipanMode === 'all-fly' ? '九星八门九神全飞' : '九星飞宫·门神环转'}）`
    : '转盘法';

  const dayStem = getDunJiaStem(data.ganzhi.day);
  const hourStem = getDunJiaStem(data.ganzhi.hour);
  const dayPalace = data.jiuGongGe.find((g) => hasTianPanStem(g, dayStem));
  const hourPalace = data.jiuGongGe.find((g) => hasTianPanStem(g, hourStem));

  const rel = (a?: QimenJiuGongGe, b?: QimenJiuGongGe) =>
    a && b ? compareWuxing(QIMEN_PALACE_ELEMENTS[a.gong], QIMEN_PALACE_ELEMENTS[b.gong]) : '未明';
  const dayHourRel = rel(dayPalace, hourPalace);
  const zfZsRel = rel(zhiFuPalace, zhiShiPalace);
  const notes = schoolNotes.qimen;
  const [dayFlags, hourFlags, zfFlags, zsFlags] = [dayPalace, hourPalace, zhiFuPalace, zhiShiPalace]
    .map((palace) => inspectQimenPalaceFlags(palace, voidPalaceNums));
  const describe = (palace: QimenJiuGongGe, flags: string[]) =>
    `${palace.name}(${palace.renPan.door}${flags.length ? '·' + flags.join('/') : ''})`;
  const dayHourDesc = dayPalace && hourPalace
    ? `日干${dayStem}落${describe(dayPalace, dayFlags)}，时干${hourStem}落${describe(hourPalace, hourFlags)}：${notes.dayHour[dayHourRel].text}`
    : `值符${data.zhiFu}落${zhiFuPalace?.name ?? '中宫寄位'}，值使${data.zhiShi}落${zhiShiPalace?.name ?? '中宫寄位'}`;
  const zfZsDesc = notes.chiefs[zfZsRel].text;
  const uniqueFlags = [...new Set(signals(
    ...dayFlags.map((flag) => '日干宫' + flag), ...hourFlags.map((flag) => '时干宫' + flag), ...zsFlags.map((flag) => '值使宫' + flag),
    data.specialConditions?.isWuBuYuShi && '五不遇时', data.specialConditions?.isShiGanRuMu && '时干入墓',
  ))];
  const hasGoodDoor = [hourPalace, zhiShiPalace].some((palace) => palace && QIMEN_GOOD_DOORS.has(palace.renPan.door));
  const hasBadDoor = Boolean(hourPalace && QIMEN_BAD_DOORS.has(hourPalace.renPan.door));
  const aidsHost = ['客生主', '比和', '主克客'].includes(dayHourRel);
  const opposesHost = dayHourRel === '客克主';
  const warnings = signals(...uniqueFlags, opposesHost && '时克日', hasBadDoor && hourPalace && '时干临' + hourPalace.renPan.door);
  const verdict = uniqueFlags.length >= 2 || data.specialConditions?.isWuBuYuShi ? notes.outcomes.blocked
    : aidsHost && hasGoodDoor && !uniqueFlags.length ? notes.outcomes.favorable
      : uniqueFlags.length === 1 || hasBadDoor || opposesHost ? notes.outcomes.caution : notes.outcomes.balanced;
  const outcomeVerdict = renderNote(verdict, { flags: uniqueFlags.slice(0, 4).join('、'), warnings: warnings.join('、') });

  const horseLabel = data.horseStar ? data.horseStar.name + '(' + data.horseStar.branch + ')' : '无';

  const hasFlag = (tag: string) => uniqueFlags.some((flag) => flag.includes(tag));
  const timingHints = signals(
    hasFlag('旬空') && notes.timing.void, hasFlag('入墓') && notes.timing.tomb,
    (hasFlag('门迫') || hasFlag('击刑')) && notes.timing.obstruction,
    horseLabel !== '无' && renderNote(notes.timing.horse, { horseLabel }),
  );
  if (!timingHints.length) timingHints.push(notes.timing.normal);
  const totalPenalty = uniqueFlags.reduce((sum, flag) =>
    sum + (notes.penalties.find(({ tag }) => flag.includes(tag))?.score ?? 6), 0);
  const doorBonus = hasGoodDoor ? 12 : hasBadDoor ? -10 : 0;
  const dayHourBonus = notes.dayHour[dayHourRel].score;
  const zfZsBonus = notes.chiefs[zfZsRel].score;
  const panStyleTag = data.method === 'feipan' ? '飞盘' : data.isYangDun ? '阳遁转盘' : '阴遁转盘';
  const gongweiScore = clampScore(68 + doorBonus + Math.round(dayHourBonus * 0.6) - totalPenalty);
  const goodPatterns = data.classicPatterns?.filter((p) => p.type === 'good') ?? [];
  const badPatterns = data.classicPatterns?.filter((p) => p.type === 'bad') ?? [];
  const relations = schools?.includes('geju') ? analyzeQimenPatternRelations(data) : undefined;
  const rescues = relations?.badRescuePalaces.filter((p) => p.hasRescue) ?? [];
  const damaged = relations?.damagedGoodPalaces ?? [];
  const globalConstraints = relations?.globalConstraints ?? [];
  const gejuPatternBonus = Math.min(12, goodPatterns.length * 3) - Math.min(20, badPatterns.length * 3)
    + Math.min(6, rescues.length * 2) - Math.min(12, damaged.length * 3 + globalConstraints.length * 3);
  const gejuScore = clampScore(64 + doorBonus + gejuPatternBonus - Math.round(totalPenalty * 1.15));
  const zhukeScore = clampScore(62 + dayHourBonus + zfZsBonus - Math.round(totalPenalty * 0.5) + (data.isYangDun ? 3 : -2));

  const tone = (score: number, prefix: string) => prefix + '·' + (score >= 70 ? '偏顺可进' : score >= 50 ? '吉凶互见' : '弊病偏重宜避');
  const qimenFav = signals(
    hasGoodDoor && `得三吉门（${hourPalace?.renPan.door ?? zhiShiPalace?.renPan.door ?? ''}）`,
    ['客生主', '比和'].includes(dayHourRel) && '日时生比可控',
    zfZsBonus > 0 && zfZsDesc, !uniqueFlags.length && '关键宫无门迫击刑入墓空亡',
  );
  const dun = data.isYangDun ? '阳遁' : '阴遁';
  const common = { methodLabel, dun, data, horseLabel, dayHourDesc, outcomeVerdict, timing: timingHints.join('；') };

  return evaluateSchoolRules('qimen', schools, 'zhuke', {
    gongwei: () => ({
      ...common, fu: zhiFuPalace?.name ?? '中宫寄位', shi: zhiShiPalace?.name ?? '中宫寄位',
      heaven: zhiFuPalace?.tianPan.stem ?? '', earth: zhiFuPalace?.diPan.stem ?? '', god: zhiFuPalace?.shenPan.god ?? '',
      fuObstructions: zfFlags.length ? '·' + zfFlags.join('/') : '', shiObstructions: zsFlags.join('/') || '无迫刑空墓',
      voidBranches: data.voidBranches?.join('、') || '无', stance: tone(gongweiScore, panStyleTag + '宫位核验'),
      qimenFav, uniqueFlags, gongweiScore, panStyleTag, totalPenalty, verdict: outcomeVerdict.replace(/^成败裁定：/, ''),
    }),
    geju: () => {
      const names = (patterns: typeof goodPatterns) => patterns.slice(0, 4).map((pattern) => pattern.name);
      const good = names(goodPatterns), bad = names(badPatterns);
      return {
        ...common, good, bad, goodNames: good.join('、') || '无', badNames: bad.join('、') || '无',
        obstructions: uniqueFlags.join('、') || '日干/时干/值使未见门迫、击刑、入墓或旬空',
        stance: tone(gejuScore, '格局净值'), uniqueFlags, globalConstraints, gejuScore, gejuPatternBonus,
        rescues: rescues.slice(0, 3).map((item) => item.palaceName + '救应：' + item.rescueFactors.join('、')),
        damaged: damaged.slice(0, 3).map((item) => item.palaceName + item.verdict),
        qimenFav: qimenFav.slice(0, 2), penalty: Math.round(totalPenalty * 1.15),
      };
    },
    zhuke: () => ({
      ...common, zfZsDesc, initiative: data.isYangDun ? '阳遁利客先动' : '阴遁利主后发',
      balance: zhukeScore >= 65 ? '主客顺协' : zhukeScore >= 48 ? '主客拉锯' : '主客受制',
      dayFavorable: dayHourBonus > 0, chiefsFavorable: zfZsBonus > 0, dayRisk: dayHourBonus < 0, chiefsRisk: zfZsBonus < 0,
      uniqueFlags: uniqueFlags.slice(0, 2), zhukeScore, advantage: data.isYangDun ? '阳遁利客' : '阴遁利主',
    }),
  });
}
