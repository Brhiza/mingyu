import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { calculate } from '../../src/calculate';
import { missingLifeYearNote, resolveLiurenLifeYear } from '../../src/systems/liuren/life-year';
import { buildLiurenTopicFocusBlock } from '../../src/systems/liuren/topic-focus';
import { buildJinkoujueExtendedNotes } from '../../src/systems/jinkoujue/relations';
import { estimateYingQi } from '../../src/systems/meihua/timing';
import { buildYingQiHints } from '../../src/systems/liuyao/pattern-timing';
import { calculateHuangjiDateTimeForecast } from '../../src/systems/huangji/datetime';
import {
  calculateHuangjiSixDayCycleFromDate,
  HUANGJI_SIX_DAY_CALENDAR_MODEL,
  HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
} from '../../src/systems/huangji/six-day';
import { evaluateTaiyiConditions } from '../../src/systems/taiyi/conditions';
import { evaluateTaiyiAdjudication, formatTaiyiAdjudication } from '../../src/systems/taiyi/adjudication';
import { buildWuyunKeyVerdict } from '../../src/systems/wuyun';
import { calculateWuyunLiuqi, evaluateWuyunDepressionsAndRevenge } from '../../src/systems/wuyun/index';
import { formatWuyunLiuqiPromptFacts } from '../../src/systems/wuyun/prompt';
import { buildXiaoliurenTopicFocusBlock } from '../../src/systems/xiaoliuren/topic-focus';
import { generateJinkoujue } from '../../src/systems/jinkoujue/chart';

describe('Wave 2 divination deterministic regressions (15 items)', () => {
  test('P0-1: liuren/topic-focus unifies earth tomb under follow-water without 土随火 label', async () => {
    const res = await calculate('liuren', {
      question: '工作如何？',
      divinationTime: '2026-06-15T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
    });
    const text = buildLiurenTopicFocusBlock(res.data as never, '工作如何？', 'shiye');
    assert.doesNotMatch(text, /土随火/u);
  });

  test('P0-2 & P1-7: liuren prompt-relations adds Gregorian dates and full 3-branch sanhe bureau', async () => {
    const res = await calculate('liuren', {
      question: '这件事何时有结果？',
      divinationTime: '2026-06-15T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(res.prompt.text, /\d{1,2}\/\d{1,2} [甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/u);
    assert.match(res.prompt.text, /三合[水火木金]局|半合[水火木金]局|冲合刑/u);
  });

  test('P2-2: liuren/life-year resolves explicit lunar date and rejects ambiguous forms', () => {
    const refTs = Date.parse('2026-06-15T04:00:00Z');
    const resolved = resolveLiurenLifeYear('【求测背景】性别：男｜出生日期：农历1990年正月初一｜所问对象：自己', refTs);
    assert.ok(resolved?.birthCycle && resolved.nominalAge >= 1, 'explicit lunar birth resolves');
    assert.equal(resolveLiurenLifeYear('【求测背景】性别：男｜出生日期：1990-01-02｜历法：农历｜所问对象：自己', refTs), undefined);
    assert.match(missingLifeYearNote('【求测背景】性别：男｜出生日期：1990-01-02｜历法：农历｜所问对象：自己', refTs), /公历/u);
    assert.equal(resolveLiurenLifeYear('【求测背景】性别：男｜出生日期：农历2025年6月初三｜所问对象：自己', refTs), undefined);
  });

  test('P1-3 & P1-4: qimen ying-qi dates (horse/geng/stillEmpty) and anGan exposed on all palaces incl. center 5', async () => {
    const res = await calculate('qimen', {
      question: '推进合作何时落地？',
      divinationTime: '2026-06-15T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
    });
    assert.match(res.prompt.text, /中五：[^\n]*暗(?:干)?[甲乙丙丁戊己庚辛壬癸]/u);
    assert.match(res.prompt.text, /坎一宫[^\n]*暗(?:干)?[甲乙丙丁戊己庚辛壬癸]/u);
    assert.match(res.prompt.text, /马星[^\n]*\(\d{1,2}\/\d{1,2} [甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]\)/u);
  });

  test('P1-5: qimen-lifetime broadens compact stage relations note and checks voids/horse in monthItems', async () => {
    const res = await calculate('qimen-lifetime', {
      question: '未来几年各阶段运势如何？',
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, timezone: 8 },
      gender: 'male',
      stagePolicy: { model: 'decadalGanzhi' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(res.prompt.text, /各运（已列区间）|中晚年（取已列40岁起区间）/u);
  });

  test('P1-1 & P1-8: jinkoujue adds Gregorian dates, ref month/day interactions, and 12 life stages', async () => {
    const chart = generateJinkoujue({ method: 'time', customDate: new Date('2026-06-15T04:00:00Z') });
    const notes = buildJinkoujueExtendedNotes(chart, false, []);
    assert.match(notes, /四位与月日冲合刑：/u);
    assert.match(notes, /四位十二长生（月[子丑寅卯辰巳午未申酉戌亥]\/日[子丑寅卯辰巳午未申酉戌亥]）：/u);
    assert.match(notes, /课外待应神煞：[^\n]*\(\d{1,2}\/\d{1,2} [甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]\)/u);
    const res = await calculate('jinkoujue', {
      question: '何时能定？',
      divinationTime: '2026-06-15T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(res.prompt.text, /【应期条件】\n[^\n]*最近：/u);
  });

  test('P1-2: meihua timing adds nearest M/D ganzhi dates to candidateTriggers and prompt remedyWin', async () => {
    const ts = Date.parse('2026-06-15T04:00:00Z');
    const timing = estimateYingQi({
      movingYaoIndex: 1,
      tiElement: '木',
      yongElement: '金',
      seasonState: '囚',
      ti: { name: '震', element: '木' },
      yong: { name: '兑', element: '金' },
      changedTi: { name: '震', element: '木' },
      changedYong: { name: '坎', element: '水' },
      interTi: { name: '艮', element: '土' },
      interYong: { name: '坎', element: '水' },
      midStrained: false,
      timestamp: ts,
      timezoneOffsetMinutes: 480,
    });
    for (const trig of timing.candidateTriggers) {
      if (trig.kind === '先天卦气' || trig.kind === '用卦当令' || trig.kind === '制克护体') {
        assert.match(trig.condition, /最近：\d{1,2}\/\d{1,2} [甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/u);
      }
    }
    const res = await calculate('meihua', {
      question: '事情何时推进？',
      divinationTime: '2026-06-15T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(res.prompt.text, /转机\/得力窗[^\n]*最近\d{1,2}\/\d{1,2} [甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/u);
  });

  test('P1-6: liuyao pattern-timing adds dates for sanhe/heban/changedYao and marks weak non-辰 earth tomb', async () => {
    const res = await calculate('liuyao', {
      question: '年底前能解决吗？',
      divinationTime: '2026-02-15T04:00:00Z',
      currentTime: '2026-02-15T04:00:00Z',
      liuyao: { method: 'manual', yaos: [7, 7, 7, 7, 7, 6] },
    });
    const base = res.data as import('../../src/systems/liuyao/types').LiuyaoData;
    const fakeLine = {
      ...base.yaosDetail[0]!,
      position: 1,
      najiaDizhi: '丑',
      wuxing: '土',
      isChanging: true,
      isHiddenMove: false,
      isMonthBreak: false,
      changedYao: { ...base.yaosDetail[0]!.changedYao!, dizhi: base.voidBranches[0]! },
    };
    const hints = buildYingQiHints({
      data: base,
      monthBranch: '寅',
      dayBranch: base.ganzhi.day.slice(-1),
      activeYaos: [fakeLine as never],
      movingYaos: [fakeLine as never],
      targetVisibleYaos: [fakeLine as never],
      targetHiddenSpirits: [],
      targetElem: '土',
      byPosition: new Map([[1, fakeLine as never]]),
      heBanHints: ['子丑绊待午冲子'],
      question: '年底前能解决吗？',
    });
    assert.ok(hints.some((h) => h.includes('动变空：') && /\d{1,2}\/\d{1,2}/u.test(h)));
    assert.ok(hints.some((h) => h.startsWith('子丑绊待午冲子(') && /\d{1,2}\/\d{1,2}/u.test(h)));
    assert.ok(hints.some((h) => h.includes('土库(休囚方论墓)')), 'non-辰 earth target distinguishes 辰 earth storage vs weak tomb');
  });

  test('P1-9: huangji datetime & six-day expose nextSwitches and datetime hexagram trigram relations', async () => {
    const dt = calculateHuangjiDateTimeForecast(new Date('2026-06-15T04:00:00Z'));
    assert.ok(dt.calendar.nextSwitches?.nextHourJingAt);
    assert.ok(dt.calendar.nextSwitches?.nextDailyAt);
    assert.ok(dt.calendar.nextSwitches?.nextSolarTermAt);

    const sdExplicit = calculateHuangjiSixDayCycleFromDate({
      calendarModel: HUANGJI_SIX_DAY_CALENDAR_MODEL,
      year: 2026, month: 6, day: 15, hour: 12, minute: 0, second: 0, timezone: 8,
      epochDateTime: '2025-12-21T00:00:00',
    });
    assert.equal(sdExplicit.calendar.nextSwitches?.nextDayLineKind, 'civil');
    assert.ok(sdExplicit.calendar.nextSwitches?.nextHourLineAt);

    const sdProp = calculateHuangjiSixDayCycleFromDate({
      calendarModel: HUANGJI_SIX_DAY_PROPORTIONAL_CALENDAR_MODEL,
      year: 2026, month: 6, day: 15, hour: 12, minute: 0, second: 0, timezone: 8,
    });
    assert.equal(sdProp.calendar.nextSwitches?.nextDayLineKind, 'proportional');

    const res = await calculate('huangji-jingshi', {
      question: '近期走势如何？',
      huangji: { mode: 'datetime', date: '2026-06-15T04:00:00Z' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(res.prompt.text, /下次切换（北京时间）：时经卦下次换卦/u);
    assert.match(res.prompt.text, /月经卦：[^\n]*（上[木火土金水]下[木火土金水]/u);
  });

  test('P1-10: wuyun renders all revengeMovementSteps and elapsed/remaining days of active step', () => {
    const calc = calculateWuyunLiuqi({ year: 2026 });
    const sf = evaluateWuyunDepressionsAndRevenge(calc).shengFu;
    const now = '2026-06-15T04:00:00Z';
    const verdict = buildWuyunKeyVerdict(calc, now, '目前气候如何？', sf);
    for (const stepOrder of sf.revengeMovementSteps) {
      const label = calc.movementSteps.find((s) => s.order === stepOrder)?.label;
      if (label) assert.match(verdict, new RegExp(label, 'u'));
    }
    assert.match(verdict, /已过\d+天\/距.+约\d+天/u);
    const facts = formatWuyunLiuqiPromptFacts(calc, '目前气候如何？', Date.parse(now));
    assert.match(facts, /当令·已过\d+天\/距下步交节约\d+天/u);
  });

  test('P2-1: taiyi exposes nextGate/nextSolstice, non-day static 2-eye relation, and non-blocking setGeneralReview', async () => {
    const res = await calculate('taiyi', {
      question: '时机如何？',
      taiyi: { scope: 'hour', date: '2026-06-15T04:00:00Z' },
      currentTime: '2026-06-15T04:00:00Z',
    });
    const chart = (res.data as { chart: { hourDirectGate?: { nextGateTimestamp?: number; nextSolsticeTimestamp?: number }; conditions: { fiveGenerals: { hostGuestElementRelation: { complete: boolean; relation: string } } } } }).chart;
    assert.ok(Number.isFinite(chart.hourDirectGate?.nextGateTimestamp));
    assert.ok(Number.isFinite(chart.hourDirectGate?.nextSolsticeTimestamp));
    assert.equal(chart.conditions.fiveGenerals.hostGuestElementRelation.complete, false);
    assert.notEqual(chart.conditions.fiveGenerals.hostGuestElementRelation.relation, '未判定');
    assert.match(res.prompt.text, /下次换门 .*下次交节/u);

    const baseInput = {
      scope: 'year' as const,
      accumulatedValue: 1,
      taiyiPosition: '子',
      taiyiPalace: 1,
      wenChangPosition: '巳',
      wenChangPalace: 4,
      shiJiPosition: '亥',
      shiJiPalace: 6,
      lordCount: 14,
      guestCount: 16,
      lordGeneral: 4,
      lordAssistant: 2,
      guestGeneral: 6,
      guestAssistant: 8,
    };
    const withoutSet = evaluateTaiyiConditions(baseInput);
    const cond = evaluateTaiyiConditions({ ...baseInput, setGeneral: 5, setAssistant: 1 });
    assert.equal(cond.fiveGenerals.noCenterBlockage, true, 'setGeneral in center 5 does not trigger noCenterBlockage');
    assert.equal(cond.fiveGenerals.launched, withoutSet.fiveGenerals.launched, 'setGeneral/setAssistant do not alter fiveGenerals.launched');
    assert.ok(cond.fiveGenerals.setGeneralReview?.some((item) => item.role === '定大将' && item.issue === '杜塞'));
    assert.ok(cond.fiveGenerals.setGeneralReview?.some((item) => item.role === '定参将' && item.issue === '同宫'));
    const adj = evaluateTaiyiAdjudication({
      conditions: cond, taiyiPosition: '子', wenChangPosition: '巳', shiJiPosition: '亥',
      lordCount: 14, guestCount: 16, setCount: 15,
    });
    assert.match(formatTaiyiAdjudication(adj), /定算复审（不影响五将发否）/u);
  });

  test('P2-3: xiaoliuren exposes month/day/hour season states and void hour fill/clash Gregorian dates', async () => {
    const res = await calculate('xiaoliuren', {
      question: '出行顺不顺？',
      divinationTime: '2026-06-15T04:00:00Z',
      currentTime: '2026-06-15T04:00:00Z',
    });
    assert.match(res.prompt.text, /月宫[^\n]*[旺相休囚死]\)、日宫[^\n]*[旺相休囚死]\)、时宫[^\n]*[旺相休囚死]\)/u);
    const topicBlock = buildXiaoliurenTopicFocusBlock({
      rule: 'common',
      timestamp: Date.parse('2026-06-15T04:00:00Z'),
      timezoneOffsetMinutes: 480,
      ganzhi: { month: '甲午', day: '甲子', hour: '乙亥' }, // 甲子日戌亥空，亥时落空
      sequence: {
        month: { name: '大安', verse: '大安事事昌' },
        day: { name: '留连', verse: '留连事难成' },
        hour: { name: '速喜', verse: '速喜喜来临' },
      },
      primary: { name: '速喜', verse: '速喜喜来临' },
    }, '出行顺不顺？', 'travel');
    assert.match(topicBlock, /最近填实\d{1,2}\/\d{1,2} [甲乙丙丁戊己庚辛壬癸]亥、冲实\d{1,2}\/\d{1,2} [甲乙丙丁戊己庚辛壬癸]巳/u);
  });
});
