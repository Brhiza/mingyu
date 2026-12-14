import { LIUHE_MAP, type EarthlyBranch } from '../ganzhi-foundation';
import { describeQimenLayout, describeQimenStem, findDiPanByStem, getDunJiaStem } from '../qimen/layout';
import { activeLabels, qimenHostScope } from '../qimen/scope';
import { analyzeQimenPatternRelations } from '../qimen/patterns';
import { QIMEN_PALACE_ELEMENTS, findTianPanByStem, findQimenStar, findQimenDoor, inspectQimenPalaceObstructions } from '../qimen/palace';
import type { QimenData, QimenJiuGongGe } from '../qimen/types';
import { getTongzongDayComparison } from '../qimen/year-month';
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
  const zhiFuPalace = findQimenStar(data, data.zhiFu);
  const zhiShiPalace = findQimenDoor(data, data.zhiShi);
  const voidPalaceNums = new Set(data.voidPalaces?.map((item) => item.palace));

  const methodLabel = describeQimenLayout(data);

  const scope = data.scope ?? 'hour';
  const isHourScope = scope === 'hour';
  const hostScope = qimenHostScope(scope);
  const hostLabel = activeLabels[hostScope];
  const hostGanZhi = data.ganzhi[hostScope];
  const hostStem = getDunJiaStem(hostGanZhi);
  const hostPalace = findTianPanByStem(data, hostStem);
  const hourStem = isHourScope ? getDunJiaStem(data.ganzhi.hour) : '';
  const guestPalace = isHourScope ? findTianPanByStem(data, hourStem) : zhiShiPalace;

  const rel = (a?: QimenJiuGongGe, b?: QimenJiuGongGe) =>
    a && b ? compareWuxing(QIMEN_PALACE_ELEMENTS[a.gong], QIMEN_PALACE_ELEMENTS[b.gong]) : '未明';
  const earth = schools.includes('zhuke') ? findDiPanByStem(data, hostStem) : undefined;
  const guestHost = earth && hostPalace
    ? `${hostLabel}${describeQimenStem(hostGanZhi)}分动静：地盘为主${earth.name}${earth.element}，天盘为客${hostPalace.name}${hostPalace.element}，${earth.gong === hostPalace.gong ? '同宫' : ''}${rel(earth, hostPalace)}（与主事干宫对照分看，不另计分）`
    : '';
  const dayHourRel = rel(hostPalace, guestPalace);
  const zfZsRel = rel(zhiFuPalace, zhiShiPalace);
  const notes = schoolNotes.qimen;
  const [hostFlags, guestFlags, zfFlags, zsFlags] = [hostPalace, guestPalace, zhiFuPalace, zhiShiPalace]
    .map((palace) => inspectQimenPalaceFlags(palace, voidPalaceNums));
  const describe = (palace: QimenJiuGongGe, flags: string[]) => {
    const detail = signals(palace.renPan.door, flags.join('/')).join('·');
    return detail ? `${palace.name}(${detail})` : palace.name;
  };
  const pairRelText = isHourScope
    ? notes.dayHour[dayHourRel].text
    : notes.dayHour[dayHourRel].text
      .replace(/时干宫/gu, '值使宫')
      .replace(/日干宫/gu, `${hostLabel}宫`)
      .replace(/日时/gu, `${hostLabel}与值使`);
  const dayHourDesc = hostPalace && guestPalace
    ? isHourScope
      ? `日干${describeQimenStem(hostGanZhi)}落${describe(hostPalace, hostFlags)}，时干${describeQimenStem(data.ganzhi.hour)}落${describe(guestPalace, guestFlags)}：${pairRelText}`
      : `${hostLabel}${describeQimenStem(hostGanZhi)}落${describe(hostPalace, hostFlags)}，值使${data.zhiShi}落${describe(guestPalace, guestFlags)}：${pairRelText}`
    : `值符${data.zhiFu}落${zhiFuPalace?.name ?? '中宫寄位'}，值使${data.zhiShi}落${zhiShiPalace?.name ?? '中宫寄位'}`;
  const zfZsDesc = notes.chiefs[zfZsRel].text;
  // 同一宫的同一项制约只扣一次。值符即使不同于日时和值使宫，也须纳入核验。
  const issues = new Map<number, { roles: string[]; flags: string[] }>();
  for (const [palace, label, flags] of [
    [hostPalace, hostLabel, hostFlags], [isHourScope ? guestPalace : undefined, '时干', guestFlags],
    [zhiFuPalace, '值符', zfFlags], [zhiShiPalace, '值使', zsFlags],
  ] as const) {
    if (!palace || !flags.length) continue;
    const item = issues.get(palace.gong);
    if (item) item.roles.push(label);
    else issues.set(palace.gong, { roles: [label], flags });
  }
  const uniqueFlags = [...issues.values()].flatMap(({ roles, flags }) =>
    flags.map(flag => roles.join('/') + '宫' + flag));
  if (isHourScope && data.specialConditions?.isWuBuYuShi) uniqueFlags.push('五不遇时');
  // 六甲自身入墓与所遁六仪入墓可能不同，不能漏计或重复扣同一宫同一干。
  if (isHourScope && data.specialConditions?.isShiGanRuMu && !guestFlags.includes(data.ganzhi.hour[0] + '入墓')) uniqueFlags.push('时干入墓');
  if (scope === 'day' && data.specialConditions?.isRiGanRuMu && !hostFlags.includes(hostStem + '入墓')) uniqueFlags.push('日干入墓');
  const goodDoor = [guestPalace, zhiShiPalace].find((palace) => palace && QIMEN_GOOD_DOORS.has(palace.renPan.door))?.renPan.door;
  const badDoorNotes = signals(
    guestPalace && QIMEN_BAD_DOORS.has(guestPalace.renPan.door)
      && (isHourScope ? '时干临' : '值使临') + guestPalace.renPan.door,
    zhiShiPalace && zhiShiPalace !== guestPalace && QIMEN_BAD_DOORS.has(zhiShiPalace.renPan.door)
      && '值使临' + zhiShiPalace.renPan.door,
  );
  const hasBadDoor = badDoorNotes.length > 0;
  const pairText = isHourScope ? '日时' : `${hostLabel}与值使`;
  const favorable = notes.outcomes.favorable.replace('日时生比可控',
    dayHourRel === '主克客' ? '主克客须亲力推促' : pairText + '生比可控');
  const aidsHost = ['客生主', '比和', '主克客'].includes(dayHourRel);
  const opposesHost = dayHourRel === '客克主';
  const warnings = signals(
    ...uniqueFlags,
    opposesHost && (isHourScope ? '时克日' : `值使宫克${hostLabel}宫`),
    ...badDoorNotes,
  );
  const verdict = uniqueFlags.length >= 2 || (isHourScope && data.specialConditions?.isWuBuYuShi) ? notes.outcomes.blocked
    : aidsHost && goodDoor && !hasBadDoor && !uniqueFlags.length
      ? favorable
      : uniqueFlags.length === 1 || hasBadDoor || opposesHost ? notes.outcomes.caution : notes.outcomes.balanced;
  const outcomeVerdict = renderNote(verdict, { flags: uniqueFlags.join('、'), warnings: warnings.join('、') });

  const horseLabel = data.horseStar ? data.horseStar.name + '(' + data.horseStar.branch + ')' : '无';
  const monthBranch = data.ganzhi?.month?.[1];
  const dayBranch = data.ganzhi?.day?.[1];
  const voidBranchesList = data.voidBranches ?? [];
  const links = voidBranchesList.filter((b): b is EarthlyBranch => Object.hasOwn(LIUHE_MAP, b))
    .map(empty => {
      const match = LIUHE_MAP[empty];
      const tags = signals(match === monthBranch && '月', match === dayBranch && '日').join('/');
      return { empty, match, tags };
    });
  const activeHeVoid = links.filter(({ tags }) => tags).map(({ empty, match }) => empty + '合' + match);
  const heVoidNote = links.length ? '六合解空：' + links.map(({ empty, match, tags }) =>
    tags ? `${empty}空已值${tags}${match}合暂解` : `${empty}空候${match}合`).join('、') + '（逐支仍候填实）' : '';
  const tongzongDayNote = scope === 'day' && typeof data.timestamp === 'number' && Number.isFinite(data.timestamp)
    ? (() => {
        const tz = getTongzongDayComparison(data);
        const sameJu = tz.isYangDun === data.isYangDun && tz.juShu === data.juShu;
        return `《统宗》日家对照：${tz.solstice}后${tz.cycleStartDayGanZhi}起${tz.yuan}${tz.isYangDun ? '阳遁' : '阴遁'}${tz.juShu}局（第${tz.daysIntoCycle}日；正盘${data.isYangDun ? '阳遁' : '阴遁'}${data.juShu}局·${sameJu ? '双口径同局' : '双口径异局参看'}）`;
      })()
    : '';

  const hasFlag = (tag: string) => uniqueFlags.some((flag) => flag.includes(tag));
  const timingHints = signals(
    hasFlag('旬空') && notes.timing.void,
    hasFlag('入墓') && notes.timing.tomb,
    (hasFlag('门迫') || hasFlag('击刑')) && notes.timing.obstruction,
    horseLabel !== '无' && renderNote(notes.timing.horse, { horseLabel }),
  );
  if (!timingHints.length) {
    timingHints.push(isHourScope ? notes.timing.normal : notes.timing.normal.replace('日时落宫', `${hostLabel}落宫`));
  }
  const totalPenalty = uniqueFlags.reduce((sum, flag) =>
    sum + (notes.penalties.find(({ tag }) => flag.includes(tag))?.score ?? 6), 0);
  // 沿用已有项目分制，吉门命中优先计一次；并见凶门时须明示另一宫的制约。
  const doorBonus = goodDoor ? 12 : guestPalace && QIMEN_BAD_DOORS.has(guestPalace.renPan.door) ? -10 : 0;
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
  const gejuPenalty = Math.round(totalPenalty * 1.15);
  const gejuScore = clampScore(64 + doorBonus + gejuPatternBonus - gejuPenalty);
  const zhukeScore = clampScore(62 + dayHourBonus + zfZsBonus - Math.round(totalPenalty * 0.5) + (data.isYangDun ? 3 : -2));

  const tone = (score: number, prefix: string) => prefix + '·' + (score >= 70 ? warnings.length ? '得分偏高仍有制约' : '偏顺可进' : score >= 50 ? '吉凶互见' : '弊病偏重宜避');
  const qimenFav = signals(
    goodDoor && `得三吉门（${goodDoor}）`,
    ['客生主', '比和'].includes(dayHourRel) && (isHourScope ? '日时生比可控' : `${hostLabel}与值使生比可控`),
    zfZsBonus > 0 && zfZsDesc, !uniqueFlags.length && '关键宫无门迫击刑入墓空亡',
  );
  const dun = data.isYangDun ? '阳遁' : '阴遁';
  const mixedDoors = goodDoor && hasBadDoor
    ? `吉凶门分见：${guestPalace?.renPan.door === goodDoor ? '时干' : '值使'}临${goodDoor}，${badDoorNotes.join('、')}；门项按吉门计一次，另一宫制约另审` : '';
  const schoolExtra = signals(heVoidNote, tongzongDayNote, mixedDoors);
  const common = { methodLabel, dun, data, horseLabel, dayHourDesc, outcomeVerdict, timing: timingHints.join('；') };
  const pairFavorableLabel = isHourScope ? '日时关系向我' : `${hostLabel}与值使${dayHourRel === '主克客' ? '主克客' : '生比向我'}`;
  const pairRiskLabel = isHourScope ? '时干宫克泄日干宫' : `值使宫克泄${hostLabel}宫`;

  return evaluateSchoolRules('qimen', schools, 'zhuke', {
    gongwei: () => ({
      ...common, fu: zhiFuPalace?.name ?? '中宫寄位', shi: zhiShiPalace?.name ?? '中宫寄位',
      heaven: zhiFuPalace?.tianPan.stem ?? '', earth: zhiFuPalace?.diPan.stem ?? '', god: zhiFuPalace?.shenPan.god ?? '',
      fuObstructions: zfFlags.length ? '·' + zfFlags.join('/') : '', shiObstructions: zsFlags.join('/') || '无迫刑空墓',
      voidBranches: data.voidBranches?.join('、') || '无', stance: tone(gongweiScore, panStyleTag + '宫位核验'),
      qimenFav: activeHeVoid.length ? [...qimenFav, `六合解空(${activeHeVoid.join('、')})暂解`] : qimenFav,
      extra: schoolExtra,
      uniqueFlags: [...uniqueFlags, ...badDoorNotes], gongweiScore, panStyleTag, totalPenalty, verdict: outcomeVerdict.replace(/^成败裁定：/, ''),
    }),
    geju: () => {
      const names = (patterns: typeof goodPatterns) => patterns.map(({ name, palaces }) =>
        palaces?.length ? name + '（' + palaces.join('、') + '宫）' : name);
      const good = names(goodPatterns), bad = names(badPatterns);
      return {
        ...common, extra: signals(mixedDoors), good, bad, goodNames: good.join('、') || '无', badNames: bad.join('、') || '无',
        obstructions: uniqueFlags.join('、') || (isHourScope ? '日干/时干/值符/值使未见门迫、击刑、入墓或旬空' : `${hostLabel}/值符/值使未见门迫、击刑、入墓或旬空`),
        stance: tone(gejuScore, '格局净值'), uniqueFlags, globalConstraints, gejuScore, gejuPatternBonus,
        rescues: rescues.map((item) => item.palaceName + '救应：' + item.rescueFactors.join('、')),
        damaged: damaged.map((item) => item.palaceName + item.verdict),
        qimenFav, penalty: gejuPenalty,
      };
    },
    zhuke: () => ({
      ...common, extra: signals(guestHost, ...schoolExtra), zfZsDesc, initiative: data.isYangDun ? '阳遁利客先动' : '阴遁利主后发',
      balance: zhukeScore >= 65 ? '主客顺协' : zhukeScore >= 48 ? '主客拉锯' : '主客受制',
      dayFavorable: dayHourBonus > 0, chiefsFavorable: zfZsBonus > 0, dayRisk: dayHourBonus < 0, chiefsRisk: zfZsBonus < 0,
      pairFavorableLabel, pairRiskLabel,
      uniqueFlags, zhukeScore, advantage: data.isYangDun ? '阳遁利客' : '阴遁利主',
    }),
  });
}
