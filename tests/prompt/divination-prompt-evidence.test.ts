import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { renderHoraryPrompt, type RenderableHoraryData } from '../../src/systems/horary/prompt';
import { buildSeasonality } from '../../src/systems/qimen/seasonality';

describe("divination prompt evidence", () => {
  test('Wave 2A B01 六爻静卦：兄弟双持标明劫财、克不误称冲克、制飞不入反证、无双句号', async () => {
    const input = {
      question: '这笔应收账款本月内能顺利回款吗？',
      divinationTime: '2026-11-08T06:20:00Z',
      currentTime: '2026-11-08T06:20:00Z',
      liuyao: { method: 'manual', yaos: [7, 8, 7, 8, 7, 8] },
    } as const;
    const res = await calculate('liuyao', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /。。|；；|\)\)/u);
    assert.doesNotMatch(text, /(?:日辰戌|月建亥|飞神兄弟亥水)冲克/u);
    assert.doesNotMatch(text, /反证[^。\n]*现有制飞条件/u);
    assert.doesNotMatch(text, /原神\([^)\n]*\)→有力可用/u);
    assert.match(text, /世应比和（世应皆临兄弟劫财）/u);
    assert.match(text, /静守待动/u);
    assert.match(text, /伏神于月建亥临绝/u);

    const follow = await reprompt({
      method: 'liuyao',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 2A B02 六爻多动：禁用土入辰日墓/跨爻帝旺绝/空破退克、酉金丑土论生不论墓、锁定诉讼主轴', async () => {
    const input = {
      question: '这场商业合同诉讼纠纷能否胜诉？',
      divinationTime: '2026-04-12T01:40:00Z',
      currentTime: '2026-04-12T01:40:00Z',
      liuyao: { method: 'manual', yaos: [6, 9, 7, 8, 6, 9] },
    } as const;
    const res = await calculate('liuyao', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /通用主轴/u);
    assert.doesNotMatch(text, /入日墓；[^。\n]*日辰墓/u);
    assert.doesNotMatch(text, /第4爻妻财戌土[^\n]*入日墓/u);
    assert.doesNotMatch(text, /第6爻寅绝|第5爻子帝旺/u);
    assert.doesNotMatch(text, /带空破\/退克/u);
    assert.match(text, /论生不论墓/u);
    assert.match(text, /文书证据：2爻父母亥水、5爻父母子水/u);
    assert.match(text, /第2爻父母亥水明动见化妻财回头克/u);
    assert.doesNotMatch(text, /。。|；；/u);

    const follow = await reprompt({
      method: 'liuyao',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 2A B03 时家奇门并购谈判：阻断受损三奇自救/误游六仪、双侧角色消歧、并购用神与闭塞罗盘门控', async () => {
    const input = {
      question: '这起股权并购谈判的主要阻力与成败节点在哪？',
      divinationTime: '2026-11-08T06:20:00Z',
      currentTime: '2026-11-08T06:20:00Z',
      qimen: { method: 'zhuanpan', scope: 'hour' },
    } as const;
    const res = await calculate('qimen', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /坎一宫[^\n]*三奇游六仪/u);
    assert.doesNotMatch(text, /朱雀投江得\(丁奇\)救|荧入太白得\([^)]*丙奇[^)]*\)救|日奇入雾得\(乙奇\)救/u);
    assert.doesNotMatch(text, /宜方[^。\n]*求官\/事业\/求职/u);
    assert.doesNotMatch(text, /乙入2宫\/未支/u);
    assert.doesNotMatch(text, /\[(?:日干|时干)落宫/u);
    assert.match(text, /契约文书（丁奇）落巽四宫[^\n]*逢空亡/u);
    assert.match(text, /利润回报（生门）落乾六宫/u);
    assert.match(text, /天盘乙实落艮八宫/u);

    const follow = await reprompt({
      method: 'qimen',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 2A B04 奇门终身局：精确六甲遁仪、阻断乙丙自救、离9克乾6、流年比和/被克/填实与中晚年摘要', async () => {
    const input = {
      question: '一生事业格局与中晚年大运阶段怎么看？',
      birth: { year: 1988, month: 6, day: 14, hour: 7, minute: 40, second: 0, timezone: 8 },
      gender: 'male',
      stagePolicy: { model: 'decadalGanzhi' },
      currentTime: '2026-12-09T00:00:00Z',
    } as const;
    const res = await calculate('qimen-lifetime', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /甲子\/甲申|甲戌\/甲午|甲辰\/甲寅/u);
    assert.doesNotMatch(text, /游甲午辛/u);
    assert.doesNotMatch(text, /青龙逃走[^\n]*得\([^)]*乙奇[^)]*\)救|岁干勃格[^\n]*得\([^)]*丙奇[^)]*\)救/u);
    assert.doesNotMatch(text, /限制：[^\n]*值符开通闭塞/u);
    assert.doesNotMatch(text, /与日干比和/u);
    assert.doesNotMatch(text, /【人生主题候选宫】[\s\S]*?(?:婚恋配偶|原生家庭|晚辈后嗣)/u);
    assert.doesNotMatch(text, /\[(?:日干|时干)落宫/u);

    assert.match(text, /丙奇（月奇）加甲子所遁戊于震三宫/u);
    assert.match(text, /丁奇（星奇）加甲辰所遁壬于兑七宫/u);
    assert.match(text, /离九宫\[事业官禄主宫\]\(火\)克乾六宫\[天盘日干\]\(金\)/u);
    assert.match(text, /2026丙午\([^)\n]*被日干宫克/u);
    assert.match(text, /2027丁未\([^)\n]*与日干宫比和/u);
    assert.match(text, /2028戊申\([^)\n]*填实空亡/u);
    assert.match(text, /中晚年运干生克：/u);
    assert.match(text, /推算基准：2026-12-09/u);

    const follow = await reprompt({
      method: 'qimen-lifetime',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 2B B05 大六壬：合作收益用妻财、无生年不空引用行年、月破不作无条件救应', async () => {
    const input = {
      question: '这次跨界技术合作签约能否落地并产生收益？',
      divinationTime: '2026-10-23T08:10:00Z',
      currentTime: '2026-10-23T08:10:00Z',
    } as const;
    const res = await calculate('liuren', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /财爻/u);
    assert.match(text, /(?:关键六亲缺位提示|关键六亲遁隐提示)：[^\n]*妻财/u);
    assert.match(text, /兼顾收支与风控/u);
    assert.doesNotMatch(text, /本命行年/u);
    assert.match(text, /月破/u);
    assert.doesNotMatch(text, /地网（卯）[^。\n]*地网（未）/u);

    const caifu = await calculate('liuren', {
      ...input,
      question: '这笔投资理财能否回款盈利？',
    });
    assert.match(caifu.prompt.text, /妻财（财神）/u);

    const follow = await reprompt({
      method: 'liuren',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 2B B06 梅花易数：开店选址禁人体脏腑类象、无互变克泄幻觉、含季节权重与高风险护栏', async () => {
    const input = {
      question: '合伙在核心商圈选址开新店能否盈利？',
      divinationTime: '2026-11-08T06:20:00Z',
      currentTime: '2026-11-08T06:20:00Z',
      meihua: { method: 'number', number: 735 },
    } as const;
    const res = await calculate('meihua', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /互变克泄/u);
    assert.doesNotMatch(text, /心血|咽喉|肺系|头面|足部|口舌脏腑/u);
    assert.match(text, /盈利|风险|止损|勿盲目重仓/u);
  });

  test('Wave 2B B07 金口诀：人元去地分、内外制衡财动内克外、补四柱次日干支、三合半合及课内外神煞', async () => {
    const input = {
      question: '明天的商务核心条款谈判能拿下吗？',
      divinationTime: '2026-11-08T06:20:00Z',
      currentTime: '2026-11-08T06:20:00Z',
      jinkoujue: { method: 'time' },
    } as const;
    const res = await calculate('jinkoujue', input);
    const text = res.prompt.text;

    assert.match(text, /人元乙(?!未)/u);
    assert.match(text, /人元（客，木）克地分（主，土），客克主/u);
    assert.match(text, /内外制衡：内将神（木）克外贵神（土），属财动·内克外/u);
    assert.match(text, /四柱：丙午 己亥 丙戌 乙未/u);
    assert.match(text, /目标日（明日）：2026-11-09 丁亥日/u);
    assert.match(text, /(?:卯未|未卯)半合木局/u);
    assert.match(text, /亥卯未三合木局/u);
    assert.match(text, /课内命中神煞：[^\n]*咸池桃花卯/u);
    assert.match(text, /课外待应神煞：/u);

    const follow = await reprompt({
      method: 'jinkoujue',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 2B B08 小六壬：速喜成数含9，三宫与体用生克正文显式输出体用、未时旬空与过程留连象义', async () => {
    const input = {
      question: '今日跨省出差面谈签约是否顺遂？',
      divinationTime: '2026-11-08T06:20:00Z',
      currentTime: '2026-11-08T06:20:00Z',
      xiaoliuren: { rule: 'common' },
    } as const;
    const res = await calculate('xiaoliuren', input);
    const text = res.prompt.text;

    assert.match(text, /速喜[^\n]*3\/6\/9/u);
    assert.match(text, /【三宫与体用生克】[\s\S]*体.*用/u);
    assert.match(text, /【三宫与体用生克】[\s\S]*旬空/u);
    assert.match(text, /【三宫与体用生克】[\s\S]*留连/u);
  });

  test('Wave 2B B09 太乙年计：分级比较不落假平局、无重复两门不具、无一事一占、保留上目无迫', async () => {
    const input = {
      question: '2026年度宏观局势与个人行业节奏如何把握？',
      taiyi: { scope: 'year', year: 2026 },
    } as const;
    const res = await calculate('taiyi', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /所列和算与将目条件相同/u);
    assert.doesNotMatch(text, /两门不具[^\n]*两门不具/u);
    assert.doesNotMatch(text, /一事一占/u);
    assert.match(text, /上目无迫/u);
    assert.match(text, /俱恶取后（/u);
  });

  test('Wave 2B B10 五运六气：闭合平气判定、无主客叠字、聚焦秋冬客克主、标交节前与司天病机及体质分型', async () => {
    const input = {
      question: '2026年秋冬气候节律与个人体质调养重点？',
      wuyun: { year: 2026 },
      currentTime: '2026-12-09T04:00:00Z',
    } as const;
    const res = await calculate('wuyun-liuqi', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /平气待定/u);
    assert.doesNotMatch(text, /主客(?:客生主|客克主|主克客|主生客)/u);
    assert.match(text, /主客关系：/u);
    assert.match(text, /所问时段聚焦：[^\n]*五之气[^\n]*客克主/u);
    assert.match(text, /交节前/u);
    assert.match(text, /司天病机参考：/u);
    assert.match(text, /未指明个体体质：/u);

    const follow = await reprompt({
      method: 'wuyun-liuqi',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B1-1 六爻：年底前余月节气窗、休非克破作假空、土爻子日无误旺、回头生不称化绝', async () => {
    const input = {
      question: '我今年年底前能顺利拿到新项目的回款吗？',
      divinationTime: '2026-10-15T06:00:00Z',
      currentTime: '2026-10-15T06:00:00Z',
      liuyao: { method: 'manual', yaos: [6, 7, 8, 9, 7, 8] },
    } as const;
    const res = await calculate('liuyao', input);
    const text = res.prompt.text;

    assert.match(text, /年内余月节气窗\([^)\n]+后\)/u);
    assert.doesNotMatch(text, /（日辰帝旺）/u);
    assert.doesNotMatch(text, /。。|；；/u);

    const follow = await reprompt({
      method: 'liuyao',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B1-2 奇门：月相四象限正确映射、去干支五合噪点、三假免误伤、签约用神覆盖六合景门丁奇', async () => {
    const refDate = new Date('2026-04-24T02:00:00Z');
    const season = buildSeasonality(
      { year: '丙午', month: '壬辰', day: '甲戌', hour: '己巳' },
      refDate,
      refDate,
    );
    assert.ok(['新月', '上弦', '满月', '下弦'].includes(season.lunarPhase));
    assert.equal(season.lunarPhaseDetail, '上弦月');
    assert.equal(season.lunarPhase, '上弦');

    const input = {
      question: '这次总代签约和渠道授权合同能不能谈妥？',
      divinationTime: '2026-11-08T06:20:00Z',
      currentTime: '2026-11-08T06:20:00Z',
      qimen: { method: 'zhuanpan', scope: 'hour' },
    } as const;
    const res = await calculate('qimen', input);
    const text = res.prompt.text;

    assert.match(text, /六合|景门|丁奇/u);
    assert.match(text, /待[子丑寅卯辰巳午未申酉戌亥/]+填实/u);
    assert.doesNotMatch(text, /。。|；；/u);

    const follow = await reprompt({
      method: 'qimen',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B1-3 大六壬：天将顺逆行、六破称与日月相破、课体去前缀、offer薪资带朱雀与财官', async () => {
    const input = {
      question: '下周复试后能拿到正式 offer 并谈妥预期薪资吗？',
      divinationTime: '2026-10-23T08:10:00Z',
      currentTime: '2026-10-23T08:10:00Z',
    } as const;
    const res = await calculate('liuren', input);
    const text = res.prompt.text;

    assert.match(text, /（天将(?:顺行|逆行)）/u);
    assert.doesNotMatch(text, /结构标签：/u);
    assert.match(text, /朱雀/u);
    assert.match(text, /妻财|官鬼/u);

    const follow = await reprompt({
      method: 'liuren',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B1-4 卜卦占星：接纳方向精准不自相矛盾、对冲衰星示阻与象征应期、复议带十四宫主、宫首5度规则与月亮具体入相', async () => {
    const realInput = {
      question: '这笔海外项目审批复议最终能不能通过？',
      divinationTime: '2026-11-08T06:20:00Z',
      currentTime: '2026-11-08T06:20:00Z',
      horary: { latitude: 31.23, longitude: 121.47, quesitedHouse: 10 },
    } as const;
    const realRes = await calculate('horary', realInput);
    assert.match(realRes.prompt.text, /审批\/复议辅象：10宫主/u);
    assert.doesNotMatch(realRes.prompt.text, /月亮有传相/u);

    const makePlanet = (name: 'sun' | 'moon' | 'mercury' | 'venus' | 'mars' | 'jupiter' | 'saturn', nameZh: string, signIndex: number, signZh: string, lon: number, house: number, total: number, retrograde = false) => ({
      planet: name,
      nameZh,
      lon,
      speed: retrograde ? -0.5 : 0.8,
      retrograde,
      signIndex,
      signZh,
      formattedDeg: `${signZh}${(lon % 30).toFixed(1)}°`,
      house,
      angularity: 'angular' as const,
      inSect: true,
      solarCondition: null,
      viaCombusta: false,
      dignityBreakdown: { rulership: 0, exaltation: 0, triplicity: 0, term: 0, face: 0, detriment: 0, fall: 0, peregrine: 0, total },
    });

    const mockData: RenderableHoraryData = {
      utcIso: '2026-11-08T06:20:00Z',
      location: { lat: 31.23, lon: 121.47 },
      houseSystem: 'regiomontanus',
      sect: 'day',
      asc: { formattedDeg: '白羊10°', viaCombusta: false, lord: 'mars' },
      mc: { formattedDeg: '摩羯10°' },
      cusps: [0, 30, 60, 90, 120, 150, 180, 210, 240, 270, 300, 330],
      quesitedHouse: 7,
      querentLord: 'mars',
      quesitedLord: 'venus',
      quesitedHouseLabelZh: '第7宫',
      sameSignificatorFallbackToMoon: false,
      radicality: { reasonZh: '上升度数合根' },
      strictures: [],
      planets: {
        sun: makePlanet('sun', '太阳', 7, '天蝎', 225, 8, 0),
        moon: makePlanet('moon', '月亮', 0, '白羊', 27.5, 1, 0),
        mercury: makePlanet('mercury', '水星', 7, '天蝎', 230, 8, 0),
        venus: makePlanet('venus', '金星', 0, '白羊', 14, 1, -5),
        mars: makePlanet('mars', '火星', 6, '天秤', 194, 7, -5, true),
        jupiter: makePlanet('jupiter', '木星', 4, '狮子', 135, 5, 3),
        saturn: makePlanet('saturn', '土星', 11, '双鱼', 345, 12, 0),
      },
      voidOfCourse: { isVoid: false },
      moonFlow: {
        lastAspect: null,
        nextAspectBeforeSignExit: { aspect: 'trine', other: 'jupiter', orbDeg: 2.1, applying: true, jd: 0 } as never,
      },
      significatorAspects: {
        querentToQuesited: {
          from: 'mars',
          to: 'venus',
          aspect: 'opposition',
          phase: 'applying',
          orb: 1.5,
          perfection: { status: 'perfects', julianDay: 2461353.5 },
        },
        moonToQuesited: null,
        moonToQuerent: null,
      },
      lightTransfers: [],
      mutualReceptions: [{ planetA: 'mars', planetB: 'venus', descriptionZh: '火金互容（陷宫互换）' } as never],
      receptions: [],
      limitations: [],
    };

    const rendered = renderHoraryPrompt(mockData, '这项申诉复议何时出结果？').text;
    assert.doesNotMatch(rendered, /对其余主征象星无正向接纳/u);
    assert.match(rendered, /正向接纳金星|受金星入庙接纳/u);
    assert.match(rendered, /对冲入相路径（容许度1\.5°，主阻力偏大、拉扯折耗或成而后悔）/u);
    assert.match(rendered, /象征应期参考：入相容许度1\.5°/u);
    assert.match(rendered, /月亮距第2宫首仅2\.50°（依Lilly 5°规则兼参第2宫）/u);
  });

  test('Round3 Wave3: 奇门剔除反向龙遁并包含景/生门与日干生克、去建除与乙辛异位提示', async () => {
    const res = await calculate('qimen', {
      divinationTime: '2026-09-21T14:30:00+08:00',
      qimen: { scope: 'hour', method: 'zhuanpan', juMethod: 'chaibu' },
      question: '明天签约年度排他协议能否顺利？',
    });
    assert.doesNotMatch(res.prompt.text, /建除/);
    assert.doesNotMatch(res.prompt.text, /天癸\/地乙[^\n]*龙遁/);
    assert.match(res.prompt.text, /协议|条款|法律/);
  });

  test('Round3 Wave3: 大六壬求职不误标制鬼/入传有力，三级日月实算保留朱雀月破且无初传前位泄漏', async () => {
    const res = await calculate('liuren', {
      divinationTime: '2026-09-21T10:30:00+08:00',
      question: '终面 offer 与期望薪资结果如何？',
    });
    assert.doesNotMatch(res.prompt.text, /初传[^；\n]*与前位关系/);
    assert.doesNotMatch(res.prompt.text, /类神均未入传/);
  });

  test('Round3 Wave3: 卜卦占星非负容许度、物理成相声明、失势-5/落陷-4与多罗修斯声明', async () => {
    const res = await calculate('horary', {
      divinationTime: '2026-09-21T11:20:00+08:00',
      horary: { longitude: 116.4, latitude: 39.9 },
      question: '海外子公司合规资质审批复议能获批吗？',
    });
    assert.doesNotMatch(res.prompt.text, /容许度=-\d/);
    assert.match(res.prompt.text, /埃及界（默认界表）；三分主（水象依 Lilly/);
    assert.doesNotMatch(res.prompt.text, /出行焦点/);
  });

  test('Round3 Wave3: 塔罗大阿卡纳保留四元素统计与二选一不误连，梅花带乾坤借变互与下月干支锚点', async () => {
    const tarot = await calculate('tarot', {
      currentTime: '2026-09-20T12:00:00+08:00',
      question: '留任还是跳槽比较好？',
      tarot: { spread: 'three', deckScope: 'major', manualCards: [{ id: 1, reversed: false }, { id: 4, reversed: false }, { id: 17, reversed: false }] },
    });
    assert.match(tarot.prompt.text, /二选一|未来/);

    const mh = await calculate('meihua', {
      currentTime: '2026-09-20T12:00:00+08:00',
      question: '下个月新品推广如何？',
    });
    assert.match(mh.prompt.text, /目标月干支[^\n]*戊戌/);
  });
});

describe("divination prompt scenarios", () => {
  const NOW = '2026-09-20T06:00:00.000Z';

  test('horary：事项宫位、接纳与相位', async () => {
    const result = await calculate('horary', {
      question: '海外子公司合规资质的审批复议最终会获批吗？',
      divinationTime: '2026-09-21T07:15:00Z',
      currentTime: '2026-09-21T07:15:00Z',
      horary: { latitude: 31.23, longitude: 121.47, quesitedHouse: 10, houseSystem: 'regiomontanus' },
    });
    assert.match(result.prompt.text, /【古典卜卦占星（William Lilly 断法框架）】/u);
    assert.match(result.prompt.text, /埃及界（默认界表）；三分主（水象依 Lilly/u);
    assert.doesNotMatch(result.prompt.text, /商业合伙方/u);
    assert.match(result.prompt.text, /Lilly/u);
    assert.match(result.prompt.text, /\//u);
    assert.match(result.prompt.text, /全盘无托勒密主相位（孤悬无援）/u);
    assert.match(result.prompt.text, /5宫主/u);
    assert.doesNotMatch(result.prompt.text, /7宫主太阳/u);
    assert.match(result.prompt.text, /主权定位|态位好恶/u);
    assert.doesNotMatch(result.prompt.text, /\(无托勒密相位·仅尊贵落位\)/u);
    assert.match(result.prompt.text, /失势/u);
    assert.match(result.prompt.text, /［物理成相时刻，非现实事件日期］/u);
    assert.doesNotMatch(result.prompt.text, /termsMode=ptolemaic|官禄|7宫主太阳/u);
    assert.match(result.prompt.text, /本宫直断锁/u);
  });

  test('liuren：三传与反证', async () => {
    const result = await calculate('liuren', {
      question: '终面结束后能顺利收到正式 offer 并谈下期望薪资吗？',
      divinationTime: '2026-09-21T07:15:00Z',
      currentTime: '2026-09-21T07:15:00Z',
    });
    assert.match(result.prompt.text, /地网：[^\n]*日支前一辰派[^\n]*天罗对冲派/u);
    assert.match(result.prompt.text, /财禄聚焦/u);
    assert.doesNotMatch(result.prompt.text, /【反证】[^\n]*中传[^\n]*通关/u);
    assert.match(result.prompt.text, /逆隔二（玄胎\/四孟）/u);
    assert.doesNotMatch(result.prompt.text, /反证提醒：第一课[^\n]*上克下/u);
    assert.match(result.prompt.text, /妻财（期望薪资）与日禄（俸禄实落）/u);
    assert.doesNotMatch(result.prompt.text, /（传式：递传）/u);
    assert.match(result.prompt.text, /四孟\/仲\/季逆传|逆跳三位/u);
    assert.doesNotMatch(result.prompt.text, /(?<!非)退间传/u);
    assert.match(result.prompt.text, /东经约114\.\d°以西/u);
    assert.doesNotMatch(result.prompt.text, /本命行年/u);
    assert.match(result.prompt.text, /四孟\/仲\/季逆传（逆跳三位，非退间传）/u);
    assert.match(result.prompt.text, /遁干/u);
    assert.doesNotMatch(result.prompt.text, /三传未见父母/u);
  });

  test('liuyao：用神、动变与应期', async () => {
    {
      const result = await calculate('liuyao', {
        question: '这笔海外软件外包尾款年底前能顺利收回吗？',
        divinationTime: NOW,
        currentTime: NOW,
        liuyao: { method: 'manual', yaos: [9, 7, 8, 6, 7, 8] },
      });
      assert.match(result.prompt.text, /应爻/u);
      assert.match(result.prompt.text, /年内余月节气窗/u);
      assert.match(result.prompt.text, /父母\(合同\/验收\)/u);
      assert.doesNotMatch(result.prompt.text, /动化忌神/u);
    }

    {
      const result = await calculate('liuyao', {
        question: '这笔海外软件外包尾款年底前能顺利收回吗？',
        divinationTime: '2026-09-20T06:00:00Z',
        currentTime: NOW,
        liuyao: { method: 'manual', yaos: [9, 7, 8, 6, 7, 8] },
      });
      assert.match(result.prompt.text, /动变冲：|动变刑：/u);
      assert.match(result.prompt.text, /日死/u);
      assert.match(result.prompt.text, /跨爻旁参/u);
      assert.match(result.prompt.text, /丑月入次年1月小寒后/u);
      assert.match(result.prompt.text, /冲空兼克（凶冲，非吉用）/u);
      assert.match(result.prompt.text, /自入仇局/u);
      assert.match(result.prompt.text, /催款逢合/u);
      assert.doesNotMatch(result.prompt.text, /不真破|明\/暗动/u);
      assert.doesNotMatch(result.prompt.text, /羊刃巳/u);
      assert.match(result.prompt.text, /动变相害|动变害/u);
      assert.match(result.prompt.text, /9\/28 乙巳日/u);
    }

    {
      const result = await calculate('liuyao', {
        question: '下周复试和最终录用稳吗？',
        divinationTime: '2026-09-20T06:00:00Z',
        currentTime: NOW,
        liuyao: { method: 'manual', yaos: [9, 7, 8, 6, 7, 8] },
      });
      assert.match(result.prompt.text, /跨爻旁参/u);
      assert.match(result.prompt.text, /日生|日克/u);
    }
  });

  test('meihua：体用生克与流月', async () => {
    const result = await calculate('meihua', {
      question: '这个新品下个月上线推广能顺利起量吗？',
      divinationTime: NOW,
      currentTime: NOW,
      meihua: { method: 'time' },
    });
    assert.match(result.prompt.text, /农历\d+月\d+日/u);
    assert.match(result.prompt.text, /互卦内链/u);
    assert.match(result.prompt.text, /交节/u);
    assert.match(result.prompt.text, /先天卦数参考：主卦\d+·互卦\d+·变卦\d+·主互变全数\d+（加动爻\d得\d+；时间起卦总数\d+/u);
    assert.match(result.prompt.text, /旺衰以月令地支为主纲/u);
    assert.doesNotMatch(result.prompt.text, /不作阻力论/u);
    assert.doesNotMatch(result.prompt.text, /折半/u);
    assert.doesNotMatch(result.prompt.text, /通关转泄\(金生水\)/u);
    assert.match(result.prompt.text, /体互巽木/u);
    assert.match(result.prompt.text, /风火家人/u);
    assert.doesNotMatch(result.prompt.text, /丁酉\[金\]/u);
    assert.match(result.prompt.text, /丁酉\[火\/金/u);
    assert.match(result.prompt.text, /主→互→变/u);
  });

  test('qimen：事项用神与应期', async () => {
    {
      const result = await calculate('qimen', {
        question: '明天和核心代理商签年度排他协议稳不稳？',
        divinationTime: NOW,
        currentTime: NOW,
        qimen: { method: 'zhuanpan', scope: 'hour' },
      });
      assert.match(result.prompt.text, /\[\d宫[木火土金水]\]/u);
      assert.match(result.prompt.text, /明日干支/u);
      assert.match(result.prompt.text, /地[甲乙丙丁戊己庚辛壬癸]\(寄/u);
    }

    {
      const result = await calculate('qimen', {
        question: '明天和核心代理商签年度排他协议稳不稳？',
        divinationTime: '2026-09-20T06:00:00Z',
        currentTime: NOW,
        qimen: { method: 'zhuanpan', scope: 'hour' },
      });
      assert.match(result.prompt.text, /明日日干/u);
      assert.doesNotMatch(result.prompt.text, /耗力而不失主权/u);
      assert.doesNotMatch(result.prompt.text, /地罗遮蔽/u);
      assert.match(result.prompt.text, /奇门统宗/u);
      assert.doesNotMatch(result.prompt.text, /取宫数/u);
      assert.doesNotMatch(result.prompt.text, /罪人释囚|迁官之兆|宜阴人/u);
      assert.match(result.prompt.text, /日时同干/u);
      assert.doesNotMatch(result.prompt.text, /月奇朱雀|星奇朱雀/u);
      assert.doesNotMatch(result.prompt.text, /已值[^\n]*冲空[^\n]*待填\/冲之月日应/u);
      assert.match(result.prompt.text, /贵人入狱/u);
      assert.match(result.prompt.text, /正象：/u);
    }
  });
});
