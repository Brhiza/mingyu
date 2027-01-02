import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { inferFortuneScope } from '../../src/router-model/fortune-scope';
import { parseQuestionContext } from '../../src/systems/question-context';

describe("natal prompt evidence", () => {
  const NOW = '2026-09-20T06:00:00.000Z';

  test('八字未知时辰区分民用换日、真太阳时和交节规则，西半球不套用东经提示', async () => {
    const input = {
      question: '不知时辰，想了解事业', currentTime: NOW, gender: 'female' as const,
      birth: { year: 1994, month: 2, day: 4, clock: { kind: 'unknown' as const }, timezone: 8 },
    };
    const west = await calculate('bazi', { ...input, birth: { ...input.birth, timezone: -5, day: 3 } });
    assert.match(west.prompt.text, /交节时刻按天文UTC绝对瞬时（当地 UTC-5 20:30）/);
    assert.match(west.prompt.text, /日柱、时柱按当地民用时间划分/);
    assert.doesNotMatch(west.prompt.text, /UTC\+-|东经-|按出生地真太阳时归属/);
    const civil = await calculate('bazi', { ...input, rules: { solarTermMode: 'civil-day' } });
    assert.match(civil.prompt.text, /交节按当地民用日换月，日柱、时柱按当地民用时间划分/);
    assert.doesNotMatch(civil.prompt.text, /交节时刻按天文UTC绝对瞬时/);
    const solar = await calculate('bazi', {
      ...input, birth: { ...input.birth, timeStandard: 'true-solar', longitude: 120 },
    });
    assert.match(solar.prompt.text, /日柱、时柱按真太阳时划分/);
  });

  test('ziwei-synastry 乙方经度换时提示', async () => {
    const zwSynWestLon = await calculate('ziwei-synastry', {
      question: '我们2027年异地买房和领证结婚哪年更稳？',
      currentTime: NOW,
      relationship: 'marriage',
      person1: { name: '陈先生', gender: 'male', birth: { year: 1989, month: 8, day: 16, clock: { kind: 'exact', hour: 10, minute: 20, second: 0 }, timezone: 8 } },
      person2: { name: '林女士', gender: 'female', birth: { year: 1992, month: 4, day: 22, clock: { kind: 'exact', hour: 18, minute: 10, second: 0 }, timezone: 8 } },
    });
    assert.match(zwSynWestLon.prompt.text, /林女士：未经真太阳时校正（当地 18:10，约东经\d+\.\d+°以西折真太阳时将退入申时重排命身宫）/u);
  });

  const FIXED_NOW = '2026-09-01T04:00:00.000Z';

  test('冬季重水忌印不误推官杀通关、财务与房产高风险门控、年柱龄锚及明年流月大运引动', async () => {
    const a01Input = {
      question: '今年事业转型和财务压力怎么破？',
      currentTime: FIXED_NOW,
      gender: 'female' as const,
      birth: { year: 1987, month: 12, day: 22, clock: { kind: 'exact' as const, hour: 5, minute: 30, second: 0 }, timezone: 8 },
    };
    const a01 = await calculate('bazi', a01Input);
    const text = a01.prompt.text;

    // 全域去重与去内部标签
    assert.doesNotMatch(text, /^所问：/m);
    assert.doesNotMatch(text, /未命中特格（存在反证）|（部分判定）|未覆写司令主轴/);
    assert.match(text, /基准2026-09-01（/);
    assert.match(text, /高风险现实领域边界/);

    assert.doesNotMatch(text, /时干时干/);

    // 财印相战 + 冬季水重，禁止误推官杀（金）通关（财生官、官生印），反而应明确严忌官杀（金）
    assert.match(text, /财印相战[\s\S]{0,100}严忌官杀（金）/);
    assert.doesNotMatch(text, /财生官、官生印/);

    // A12: 追问明年（2027）置业买房或投资：日禄归时格标成中有破、切至 2027 四季流月、含大运↔原局与半合/六害
    const a12 = await reprompt({
      method: 'bazi',
      result: JSON.parse(JSON.stringify(a01)),
      question: '那明年适合置业买房或投资吗？',
      currentTime: FIXED_NOW,
    });
    assert.match(a12.prompt.text, /日禄归时格[：:（(][^)\n]*成中有破/);
    assert.match(a12.prompt.text, /北京2027-01-01 00:00:00～01-05 22:09:58\)庚子/);
    assert.match(a12.prompt.text, /半合|六害/);
    assert.match(a12.prompt.text, /大运/);
  });

  test('喀什超西经真太阳时不误标年甲·冲且零分五行不充当主忌神', async () => {
    const a02 = await calculate('bazi', {
      question: '未来三年财运与健康注意事项？',
      currentTime: FIXED_NOW,
      gender: 'male',
      birth: {
        year: 1984,
        month: 8,
        day: 18,
        clock: { kind: 'exact', hour: 19, minute: 45, second: 0 },
        timezone: 8,
        timeStandard: 'true-solar',
        longitude: 75.99,
      },
    });
    assert.doesNotMatch(a02.prompt.text, /年甲·冲/);
    assert.doesNotMatch(a02.prompt.text, /主忌神：食伤/);
  });

  test('1980-01-03 冬季重土不误判曲直格，归偏印格、显闲平五行且保留 2028 忌年', async () => {
    const a03 = await calculate('bazi', {
      question: '事业发展方向与换运节点？',
      currentTime: FIXED_NOW,
      gender: 'male',
      birth: { year: 1980, month: 1, day: 3, clock: { kind: 'exact', hour: 6, minute: 0, second: 0 }, timezone: 8 },
    });
    const data = a03.data as { chart: { quzhi: { status: string }; patternOverview: { pattern: string } } };
    assert.notEqual(data.chart.quzhi.status, '条件成立');
    assert.equal(data.chart.patternOverview.pattern, '偏印格');
    assert.match(a03.prompt.text, /偏印格/);
    assert.doesNotMatch(a03.prompt.text, /曲直格（亥卯未木局）：条件成立/);
    assert.match(a03.prompt.text, /2028戊申/);

    const springQuzhi = await calculate('bazi', {
      question: '事业发展方向如何？',
      currentTime: FIXED_NOW,
      gender: 'male',
      birth: { year: 1983, month: 3, day: 28, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 },
    });
    assert.match(springQuzhi.prompt.text, /闲平五行/);
  });

  test('海外回拨日未知时辰纪元2不谬称年、月柱同纪元1，燥土火局不喜火且锁定当前大运辛丑', async () => {
    const a04 = await calculate('bazi', {
      question: '不知道几点出生，怎么看感情和职业？',
      currentTime: FIXED_NOW,
      gender: 'female',
      birth: {
        year: 2001,
        month: 11,
        day: 4,
        clock: { kind: 'unknown' },
        timeZoneId: 'America/New_York',
      },
    });
    assert.doesNotMatch(a04.prompt.text, /年、月柱同纪元1/);
    assert.match(a04.prompt.text, /7｜11:00–13:00 时柱甲午[^\n]*忌[^\n]*火/);
    assert.equal(a04.prompt.text.match(/辛丑\(第3步·当前·/gu)?.length, 2);
    assert.match(a04.prompt.text, /2026丙午\([^)]*大运辛丑/u);
  });

  test('未成年盘守卫：未时跨立秋正财格、交节分列大运，零成人婚恋/财务分工/幼童跳过残留', async () => {
    const a05 = await calculate('bazi', {
      question: '孩子以后事业和感情怎么样？',
      currentTime: FIXED_NOW,
      gender: 'male',
      birth: { year: 2021, month: 8, day: 7, clock: { kind: 'shichen', index: 7 }, timezone: 8 },
    });
    assert.match(a05.prompt.text, /正财格/);
    assert.doesNotMatch(a05.prompt.text, /伤官格/);
    assert.doesNotMatch(a05.prompt.text, /（未计未知时柱）/);
    assert.match(a05.prompt.text, /【参考大运（按年月日柱分列）】/);
    assert.doesNotMatch(a05.prompt.text, /理清照护与财务分工|婚恋|定盘核验线索|（幼童跳过）/);

    const minorExact = await calculate('bazi', {
      question: '孩子以后事业、财运和婚姻怎么样？',
      currentTime: FIXED_NOW,
      gender: 'male',
      birth: { year: 2021, month: 8, day: 10, clock: { kind: 'exact', hour: 10, minute: 15, second: 0 }, timezone: 8 },
    });
    assert.doesNotMatch(minorExact.prompt.text, /婚恋|（幼童跳过）/);
  });

  test('八字合盘保留性别、消除时柱干：与月/日月柱呈等泄漏，补全配偶星底盘且不误计跨盘三会', async () => {
    const a09 = await calculate('bazi-synastry', {
      question: '两人长期相处与婚姻契合度如何？',
      currentTime: FIXED_NOW,
      person1: {
        name: '林先生',
        gender: 'male',
        year: 1992,
        month: 4,
        day: 10,
        clock: { kind: 'exact', hour: 8, minute: 20, second: 0 },
        timezone: 8,
      },
      person2: {
        name: '陈女士',
        gender: 'female',
        year: 1994,
        month: 9,
        day: 25,
        clock: { kind: 'exact', hour: 16, minute: 40, second: 0 },
        timezone: 8,
      },
      relationship: 'marriage',
    });
    assert.doesNotMatch(a09.prompt.text, /时柱[甲乙丙丁戊己庚辛壬癸]：/);
    assert.doesNotMatch(a09.prompt.text, /月\/日月柱呈|因未提供性别未计算|跨盘申酉戌/);
    assert.match(a09.prompt.text, /配偶星底盘/);
  });

  describe('ziwei and minglu', () => {
    const FIXED_NOW = '2026-09-01T04:00:00.000Z';

    test('紫微精确女命禁止禄存自救禄逢两杀，补齐命宫截路、府相朝垣不写反且无合盘契约串台', async () => {
      const a06 = await calculate('ziwei', {
        question: '近期感情与换工作机会？',
        currentTime: FIXED_NOW,
        gender: 'female',
        birth: { year: 1993, month: 11, day: 18, clock: { kind: 'exact', hour: 21, minute: 15, second: 0 }, timezone: 8 },
      });
      const text = a06.prompt.text;

      // 禄逢两杀禁止被命宫禄存自身救应
      assert.doesNotMatch(text, /禄逢两杀[^\n]*命宫禄存/);
      assert.match(text, /禄逢两杀（凶格）→ 原局无明救/);

      // 命宫空亡与阴干截路极性准确不遗漏
      assert.match(text, /命宫（[^）\n]*）：[^\n]*空亡/);
      assert.match(text, /父母（[^）\n]*）：[^\n]*截路/);

      // 府相朝垣准确标注天相在财帛、天府在官禄（而非写反）
      assert.match(text, /财帛宫见天相、官禄宫见天府/);
      assert.doesNotMatch(text, /天府、天相分别坐财帛宫与官禄宫/);

      // 精确流年四化与大限公历年
      assert.match(text, /大限：[^\n]*\d{2}-\d{2}·当前\)\[农历正月初一换岁，\[北京\d{4}-[^)]+\)/);
      assert.match(text, /2026丙午\([^\n]*·禄[^/]+\/忌[^\n]+本[^\n·]+·流[^\n\]]+\]/);

      // 单人紫微不应混入合盘指令
      assert.doesNotMatch(text, /跨盘四化|合盘互补/);
      assert.match(text, /基准2026-09-01（32周岁\/虚岁34岁）/);
    });

    test('未成年未知紫微：聚类不截断候9、无重复所问，且未成年守卫阻断婚恋词', async () => {
      const a07 = await calculate('ziwei', {
        question: '不知时辰，看看事业和婚姻如何？',
        currentTime: FIXED_NOW,
        gender: 'female',
        birth: { year: 1989, month: 2, day: 12, clock: { kind: 'unknown' }, timezone: 8 },
      });
      assert.doesNotMatch(a07.prompt.text, /^所问：/m);
      // 验证簇9（酉/申或完整候选索引）没有因 [:4] 截断丢失候9特征
      const clusterBlock = a07.prompt.text.split('【考时预聚类与定盘核验锚点】')[1]?.split('【')[0] ?? '';
      assert.ok(clusterBlock.includes('候') && clusterBlock.includes('9'));
      assert.match(a07.prompt.text, /基准2026-09-01（37周岁\/虚岁38岁）/);

      const zwMinor = await calculate('ziwei', {
        question: '不知道时辰，孩子未来学业与婚恋？',
        currentTime: FIXED_NOW,
        gender: 'female',
        birth: { year: 2022, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 },
      });
      assert.match(zwMinor.prompt.text, /基准2026-09-01（4周岁\/虚岁5岁）/);
      const zwBody = zwMinor.prompt.text.split('【问题】')[0] ?? '';
      assert.doesNotMatch(zwBody, /婚恋|（幼童跳过）/);
    });

    test('八字×紫微合参修正宫位归属、空宫三方去重，且运限已列时不矛盾宣称未列可定位日期', async () => {
      const a08 = await calculate('bazi-ziwei', {
        question: '事业、财运与感情整体怎么看？',
        currentTime: FIXED_NOW,
        gender: 'female',
        birth: { year: 1987, month: 12, day: 26, clock: { kind: 'exact', hour: 5, minute: 30, second: 0 }, timezone: 8 },
      });
      const text = a08.prompt.text;
      assert.match(text, /基准2026-09-01（38周岁\/虚岁40岁）/);

      // 【大运与流年】只列运限，不再把仆役塞进大运与流年
      const timingLine = text.split('\n').find((line) => line.startsWith('【大运与流年】')) ?? '';
      assert.ok(timingLine.length > 0);
      assert.doesNotMatch(timingLine, /仆役/);

      // 【事业与发展】只列官禄，不抢走财帛
      const careerLine = text.split('\n').find((line) => line.startsWith('【事业与发展】')) ?? '';
      assert.ok(careerLine.length > 0);
      assert.doesNotMatch(careerLine, /财帛/);

      // 无"参考第X大限...之后紧接本次资料未列可定位的紫微运限日期"自相矛盾
      assert.doesNotMatch(text, /本次资料未列可定位的紫微运限日期/);

      const wealth = text.split('\n').find(line => line.startsWith('财帛'));
      assert.ok(wealth && wealth.includes('借福德·廉贞·贪狼'));
      const stars = wealth.match(/三方\[([^\]]+)\]/)?.[1].split('、');
      assert.deepEqual(stars, ['廉贞(借对)', '贪狼(借对)', '天府(合)', '天相(合)']);
    });

    test('紫微合盘修正化禄(照对)、空宫不双计、丁丑命宫与福德同入缓解、补福德专焦、分离生年化忌与附注当前大限', async () => {
      const a10 = await calculate('ziwei-synastry', {
        question: '双人互动摩擦点与互补点在哪里？',
        currentTime: FIXED_NOW,
        person1: {
          name: '林先生',
          gender: 'male',
          birth: { year: 1992, month: 4, day: 10, clock: { kind: 'exact', hour: 8, minute: 20, second: 0 }, timezone: 8 },
        },
        person2: {
          name: '陈女士',
          gender: 'female',
          birth: { year: 1994, month: 9, day: 25, clock: { kind: 'exact', hour: 16, minute: 40, second: 0 }, timezone: 8 },
        },
        relationship: 'marriage',
      });
      const text = a10.prompt.text;

      // 化禄/权/科入对宫不再错标 (冲对)
      assert.doesNotMatch(text, /化禄[^、；\n]*\(冲对\)/);
      assert.match(text, /化禄[^；\n]*\(照对\)/);

      // 双方重点宫干四化纳入福德宫
      assert.match(text, /福德[甲乙丙丁戊己庚辛壬癸][子丑寅卯辰巳午未申酉戌亥]/);

      // 丁丑命宫与丁卯福德同入缓解合并保留（陈女士丁干）
      assert.match(text, /陈女士(?:命宫\/福德|福德\/命宫)飞禄\(太阴\)同宫缓解/);

      // 局势要点区分宫干飞忌与生年化忌（来因同源生年与对应生年化忌合并去重）
      assert.match(text, /关键宫飞忌 \d+ 处[^\n]*；跨盘生年化忌入关键宫 2 处/);
      assert.match(text, /来因同源生年/);
      assert.match(text, /【当前大限参考（2026年）】/);

      // 女方命宫空宫借迁移武曲贪狼，三方去重不双计
      const femaleMing = text.split('\n').find((line) => line.startsWith('命宫丁丑(借迁移')) ?? '';
      assert.ok(femaleMing.length > 0);
      const sf = femaleMing.match(/三方\[([^\]]+)\]/)?.[1] ?? '';
      assert.equal((sf.match(/贪狼/g) ?? []).length, 1, `女方命宫三方不应重复计数贪狼：${sf}`);
    });

    test('综合命录阻止生年忌与无破格煞忌打架、消除运限未列自相矛盾且保留官禄截空', async () => {
      const a11 = await calculate('minglu', {
        question: '今年整体运势与突破口？',
        currentTime: FIXED_NOW,
        gender: 'female',
        include: { ziwei: true, astrolabe: true, bazhai: true },
        birth: {
          year: 1991,
          month: 7,
          day: 3,
          clock: { kind: 'exact', hour: 10, minute: 30, second: 0 },
          timezone: 8,
        },
        location: { longitude: 121.47, latitude: 31.23 },
      });
      const text = a11.prompt.text;

      assert.doesNotMatch(text, /紫微未触特殊大格亦无明显破格煞忌/);
      assert.doesNotMatch(text, /本次资料未列可定位的紫微运限日期/);
      assert.match(text, /田宅（[^）\n]*）：[^\n]*空亡/);
      assert.match(text, /官禄（[^）\n]*）：[^\n]*截路/);
      assert.match(text, /大限田宅壬辰\(35-44·当前\)\[农历正月初一换岁，\[北京2025-01-28 23:00:00～2035-02-07 23:00:00\)/);
      assert.match(text, /2026丙午\([^\n]*\[本[^\n·]+·流[^\n\]]+\]/);
    });
  });

  describe('natal synastry', () => {
    const NOW = '2026-08-18T06:30:00.000Z';

    test('bazi 晚子时分歧/丑财库/大运三合/岁运天干合冲 + 未知时辰立秋四柱神煞流年', async () => {
      // V01: 1985-12-22 23:15 126.53E 女命 (丙申日主)
      const v01 = await calculate('bazi', {
        question: '未来两年的财运、家宅与事业动向？',
        currentTime: NOW,
        gender: 'female',
        birth: {
          year: 1985, month: 12, day: 22,
          clock: { kind: 'exact', hour: 23, minute: 15, second: 0 },
          timezone: 8, timeStandard: 'true-solar', longitude: 126.53,
        },
      });
      const t1 = v01.prompt.text;
      assert.match(t1, /晚子时分歧（23:00–23:59）：当前按23:00子初换次日排盘/);
      assert.match(t1, /财库年丑/);
      assert.doesNotMatch(t1, /无财库|另见大运库位开合/);
      assert.match(t1, /申子辰三合局忌水/);
      assert.match(t1, /2026丙午[^\n]*干冲大运壬辰/);
      assert.match(t1, /2027丁未[^\n]*干合大运壬辰/);
      assert.doesNotMatch(t1, /年酉半合忌金/);

      // V02: 1990-08-08 立秋日男命
      const v02 = await calculate('bazi', {
        question: '不知时辰，看看事业和2026年后流年走势？',
        currentTime: NOW,
        gender: 'male',
        birth: { year: 1990, month: 8, day: 8, clock: { kind: 'unknown' }, timezone: 8 },
      });
      const t2 = v02.prompt.text;
      assert.match(t2, /灾煞|岁破/);
      assert.match(t2, /天德合/);
      const epoch3 = t2.split('【纪元 3')[1] ?? '';
      assert.match(epoch3, /四柱明字五行俱全|四柱关系/);
      assert.doesNotMatch(epoch3, /未计未知时柱/);
      assert.match(t2, /考时预聚类与定盘核验锚点[\s\S]+差异项/u);
      assert.match(t2, /近期流年参考[^\n]*2026丙午/);
    });

    test('ziwei 临界换时/无双冒号/权科与忌冲/腊月不截断/火贵格/财帛煞曜互证', async () => {
      // V04: 1993-02-14 21:20 女命竞聘
      const v04 = await calculate('ziwei', {
        question: '2026下半年体制内竞聘与年底前定岗机会如何？',
        currentTime: NOW,
        gender: 'female',
        birth: { year: 1993, month: 2, day: 14, clock: { kind: 'exact', hour: 21, minute: 20, second: 0 }, timezone: 8 },
      });
      const t4 = v04.prompt.text;
      assert.match(t4, /⚠️ 临界时辰：距邻近换时仅 20 分钟/);
      assert.doesNotMatch(t4, /核心飞化闭环：核心离心自化/);
      assert.match(t4, /大限：[^\n]*\/权[^/\n]+@[^\n]+\/科[^/\n]+@/);
      assert.match(t4, /当前大限十二宫\(/);
      assert.match(t4, /2026丙午\([^\n]*·岁限同宫[^\n]*·权天机@[^\n]+\/科文昌@[^\n]+·忌冲本/);
      assert.match(t4, /仆役[甲乙丙丁戊己庚辛壬癸]/);
      assert.match(t4, /2026-12-08 23:00–2027-01-01 00:00（UTC\+8，终点不含））农历11月庚子/u);
      const lunar = await calculate('ziwei', { ...v04.data.input, currentTime: NOW, question: '2026年农历腊月的竞聘如何？' });
      assert.match(lunar.prompt.text, /农历12月辛丑/u);
    });

    test('bazi-synastry & ziwei-synastry 默认运限/中和判别/半合/叠忌与空宫忌冲', async () => {
      // V05: 1988-10-19 周(中和) x 1991-06-25 吴
      const v05 = await calculate('bazi-synastry', {
        question: '我们准备2027年领证并一起开工作室，婚姻与合伙财务是否匹配？',
        currentTime: NOW,
        relationship: 'marriage',
        person1: { name: '周先生', gender: 'male', year: 1988, month: 10, day: 19, clock: { kind: 'exact', hour: 7, minute: 30, second: 0 }, timezone: 8 },
        person2: { name: '吴女士', gender: 'female', year: 1991, month: 6, day: 25, clock: { kind: 'exact', hour: 15, minute: 10, second: 0 }, timezone: 8 },
      });
      const t5 = v05.prompt.text;
      assert.doesNotMatch(t5, /喜用互补：资料不足/);
      assert.match(t5, /【双方当前大运与目标流年参考】\n基准日期：2026-08-18/);
      assert.match(t5, /2027丁未/);
      assert.match(t5, /墓地半合\(合火\)|午戌半合/);

      // V06: 1986-04-12 午时 x 1990-11-03 戌时
      const v06 = await calculate('ziwei-synastry', {
        question: '异地恋两年了，2026年底到2027年能不能修成正果？',
        currentTime: NOW,
        relationship: 'marriage',
        person1: { name: '郑先生', gender: 'male', birth: { year: 1986, month: 4, day: 12, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 }, timezone: 8 } },
        person2: { name: '孙女士', gender: 'female', birth: { year: 1990, month: 11, day: 3, clock: { kind: 'exact', hour: 20, minute: 0, second: 0 }, timezone: 8 } },
      });
      const t6 = v06.prompt.text;
      assert.doesNotMatch(t6, /流年流月需传参考时刻展开/);
      assert.match(t6, /【当前大限参考（2026年）】[\s\S]*2027丁未/);
      assert.match(t6, /孙女士本命天同化忌（形成叠忌）|本宫自化忌\(天机\)/);
      assert.match(t6, /忌冲命宫\(空宫借星\)/);
    });

    test('minglu 成都经度+夏令时跨体系警告、火贵格纠偏、2027运限与星盘紧前6排序', async () => {
      // V03: 1989-05-06 09:40 成都 男命
      const v03 = await calculate('minglu', {
        question: '2027年拓展海外业务兼看婚姻稳定度，整体格局和节奏',
        currentTime: NOW,
        gender: 'male',
        include: { ziwei: true, astrolabe: true, bazhai: true },
        birth: { year: 1989, month: 5, day: 6, clock: { kind: 'exact', hour: 9, minute: 40, second: 0 }, timezone: 8 },
        location: { longitude: 104.07, latitude: 30.67, locationName: '成都' },
      });
      const t3 = v03.prompt.text;
      assert.match(t3, /跨体系真太阳时口径提示[^\n]*成都[^\n]*辰时/);
      assert.match(t3, /【近期动态窗口（各体系独立，不跨盘合分）】[\s\S]*2027丁未/);
      assert.match(t3, /偏差<0\.01°[^\n]*偏差0\.04°[^\n]*（列紧前6条）/);
      assert.doesNotMatch(t3, /火贵格/);
      assert.doesNotMatch(t3, /禄逢两杀[^\n]*天空/);
      assert.match(t3, /紫微火星入财帛/);
      assert.match(t3, /四吉方\[/);
    });
  });

  test('出海/海外子公司审批走事业轴而非出行，年底范围延伸至次年1月', async () => {
    const ctx = parseQuestionContext('海外子公司审批资质合规与代理协议股权推进如何？');
    assert.equal(ctx.inferredTopic, 'shiye');
    assert.notEqual(ctx.inferredTopic, 'travel');

    const range = inferFortuneScope('2026年底签约推进如何？', 2026, Date.parse('2026-11-10T04:00:00Z'));
    assert.ok(range.months.some((m) => m.year === 2026 && m.month === 12));
    assert.ok(!range.months.some((m) => m.year === 2027), '明确截止年底不额外列翌年1月');
  });

  test('八字财运财库纠偏、食伤泄秀优先与三合忌神降格校验', async () => {
    const res = await calculate('bazi', {
      birth: { year: 1988, month: 11, day: 14, clock: { kind: 'exact', hour: 23, minute: 20, second: 0 }, timezone: 8, timeStandard: 'true-solar', longitude: 121.47 },
      gender: 'male',
      referenceTime: '2026-06-15T12:00:00+08:00',
      question: '今年签约拓展与财运积蓄如何？',
    });
    // 甲木日主财库取戌不取辰；商业合同触发高风险合规护栏
    assert.doesNotMatch(res.prompt.text, /财库[^。\n]*辰/);
    assert.match(res.prompt.text, /合同|条款|协议|法律/);
  });

  test('未知时辰分柱三柱流年各用其日干、同簇不混中和与身强、忌无不印药字', async () => {
    const res = await calculate('bazi', {
      birth: { year: 1994, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
      gender: 'female',
      question: '不知时辰，核查婚姻定盘与近期流年。',
      currentTime: '2026-06-15T12:00:00+08:00',
    });
    assert.match(res.prompt.text, /交节时刻按天文UTC绝对瞬时/);
    assert.match(res.prompt.text, /近期流年参考[^\n]*2026丙午/);
    assert.doesNotMatch(res.prompt.text, /忌无｜药/);
  });

  test('八字合盘去除半合误标，全盘对冲/主用零命中降级有效互补，申辰日支识别暗拱水', async () => {
    const syn = await calculate('bazi-synastry', {
      person1: {
        name: '陈',
        year: 1989, month: 8, day: 16, clock: { kind: 'exact', hour: 10, minute: 20, second: 0 }, timezone: 8,
        gender: 'male',
      },
      person2: {
        name: '林',
        year: 1992, month: 4, day: 10, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8,
        gender: 'female',
      },
      relationship: 'career',
      question: '两人创业合伙与股权分配如何？',
    });
    assert.doesNotMatch(syn.prompt.text, /五合\/六合\/半合\/跨盘三合三会/);
    assert.match(syn.prompt.text, /合伙|股权/);
  });

  test('紫微补印农历生辰、真实均时差、大迁/大疾与仆役自化科，防伪吉夹', async () => {
    const res = await calculate('ziwei', {
      birth: { year: 1991, month: 7, day: 28, clock: { kind: 'exact', hour: 19, minute: 15, second: 0 }, timezone: 8 },
      gender: 'male',
      referenceTime: '2026-09-20T12:00:00+08:00',
      question: '今年年底前竞聘晋升与正财如何？',
    });
    assert.match(res.prompt.text, /农历/);
    assert.doesNotMatch(res.prompt.text, /2月\/11月极值可达±14–16分/);
    assert.match(res.prompt.text, /当前大限十二宫\([\s\S]*大迁→本[\s\S]*大疾→本/);
    assert.match(res.prompt.text, /参考流月：[\s\S]*2026\/12/);
  });

  test('紫微合盘消除跨星伪造禄忌交战，保留迁移田宅及子女宫飞禄缓冲与夏令时提示', async () => {
    const res = await calculate('ziwei-synastry', {
      person1: { name: '赵', birth: { year: 1987, month: 6, day: 9, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 }, gender: 'male' },
      person2: { name: '周', birth: { year: 1991, month: 5, day: 12, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 }, gender: 'female' },
      relationship: 'marriage',
      question: '异地跨城2027上半年同城定居如何？',
    });
    assert.match(res.prompt.text, /时辰与夏令时提醒/);
    assert.match(res.prompt.text, /迁移[\s\S]*田宅/);
    assert.doesNotMatch(res.prompt.text, /禄忌交战\(天梁\)/);
    assert.doesNotMatch(res.prompt.text, /吉\[[^\]]*文昌化忌[^\]]*\]/);
  });

  test('命录成都真太阳时区分当前巳时与退入辰时，格局张力与煞曜风险分列', async () => {
    const res = await calculate('minglu', {
      birth: { year: 1990, month: 6, day: 12, clock: { kind: 'exact', hour: 10, minute: 15, second: 0 }, timezone: 8 },
      gender: 'male',
      location: { longitude: 104.06, latitude: 30.67, locationName: '成都' },
      referenceTime: '2026-09-20T12:00:00+08:00',
      question: '出海业务与婚姻稳固度如何？',
    });
    assert.doesNotMatch(res.prompt.text, /折真太阳时为\d{2}:\d{2}将入「巳时」/);
    assert.match(res.prompt.text, /仍落「巳时」/);
    assert.match(res.prompt.text, /将退入辰时/);
    assert.match(res.prompt.text, /风险共振.*羊刃.*擎羊/);
    assert.match(res.prompt.text, /格局层跨盘共振、互补与张力均未触显著阈值/);
  });
});

describe("natal prompt scenarios", () => {
  const NOW = '2026-09-20T06:00:00.000Z';

  test('bazi：节气候选、岁运行运与格局', async () => {
    {
      const result = await calculate('bazi', {
        question: '不知时辰，帮我看婚姻和近两年动向',
        currentTime: NOW,
        gender: 'female',
        birth: { year: 1990, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
      });
      assert.match(result.prompt.text, /纪元 3/u);
      assert.match(result.prompt.text, /均时差/u);
    }

    {
      const result = await calculate('bazi', {
        question: '2026年底至2027年事业跳转与现金流风险如何？',
        currentTime: NOW,
        gender: 'male',
        birth: {
          year: 1988, month: 11, day: 14,
          clock: { kind: 'exact', hour: 23, minute: 20, second: 0 },
          timezone: 8, timeStandard: 'true-solar', longitude: 121.47,
        },
      });
      assert.doesNotMatch(result.prompt.text, /严禁以忌神官杀属本局忌神/u);
      assert.doesNotMatch(result.prompt.text, /地支合忌\(以干喜抑局\)/u);
      assert.doesNotMatch(result.prompt.text, /干冲[年月日时]\(牵动原局合绊，须辨喜干制忌vs冲开释忌\)/u);
      assert.match(result.prompt.text, /天干透喜·地支合忌\(以干喜(?:泄忌|制忌)\)/u);
      assert.match(result.prompt.text, /牵动原局合绊/u);
      assert.doesNotMatch(result.prompt.text, /⚠️[^\n]*夏令时|夏令时（/u);
      assert.deepEqual([...new Set([...result.prompt.text.matchAll(/北京2027-(\d\d)-01 00:00:00/gu)].map(m => Number(m[1])))], Array.from({ length: 12 }, (_, i) => i + 1));
      assert.match(result.prompt.text, /·支[木火土金水]/u);
      assert.match(result.prompt.text, /丁卯\(39-49·当前\):[^\n]*合日/u);
      assert.match(result.prompt.text, /北京2027-12-07 16:37:41～2028-01-01 00:00:00\)壬子/u);
      assert.doesNotMatch(result.prompt.text, /北京2028-01-01/u);
      assert.doesNotMatch(result.prompt.text, /\[合大运[^\]\n]*辰戌冲\]/u);
      assert.match(result.prompt.text, /23:39/u);
      assert.match(result.prompt.text, /1\/5小寒/u);
      assert.match(result.prompt.text, /干合年/u);
      assert.doesNotMatch(result.prompt.text, /顺引合化（或待岁运冲开合绊后再以财制印）/u);
      assert.match(result.prompt.text, /合绊牵制忌印/u);
      // 原局辰戌，2027年立春前是丙午，立春后丁未但直到2028小寒才遇丑月。
      assert.doesNotMatch(result.prompt.text, /辰戌丑未四库齐冲/u);
      const jan = await reprompt({ method: 'bazi', result, currentTime: NOW, question: '2028年1月事业跳转与现金流风险如何？' });
      assert.match(jan.prompt.text, /北京2028-01-06 [^)]*\)癸丑\(1\/6小寒·流年2027丁未[^)]*\)·辰戌丑未四库齐冲/u);
      assert.match(result.prompt.text, /严禁以忌神官杀/u);
      assert.match(result.prompt.text, /牵动原局合绊/u);
      assert.match(result.prompt.text, /争合流月/u);
    }

    {
      const result = await calculate('bazi', {
        question: '2027年事业跳转与现金流风险如何？',
        currentTime: NOW,
        gender: 'male',
        birth: {
          year: 1988, month: 11, day: 14,
          clock: { kind: 'exact', hour: 23, minute: 20, second: 0 },
          timezone: 8, timeStandard: 'true-solar', longitude: 121.47,
        },
      });
      assert.match(result.prompt.text, /北京2027-03-06 03:39:33～04-01 00:00:00\)癸卯\(3\/6惊蛰/u);
    }

    {
      const result = await calculate('bazi', {
        question: '不知时辰，帮我看婚姻和近两年动向',
        currentTime: NOW,
        gender: 'female',
        birth: { year: 1990, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8, timeStandard: 'true-solar', longitude: 115.7 },
      });
      assert.match(result.prompt.text, /辰时，候5/u);
      assert.match(result.prompt.text, /跨界纪元分界与核验/u);
    }

    {
      const result = await calculate('bazi', {
        question: '事业格局与用神怎么看？',
        currentTime: NOW,
        gender: 'male',
        birth: {
          year: 1988, month: 11, day: 14,
          clock: { kind: 'exact', hour: 23, minute: 20, second: 0 },
          timezone: 8, timeStandard: 'true-solar', longitude: 121.47,
        },
      });
      assert.match(result.prompt.text, /五鼠遁/u);
    }

    {
      const result = await calculate('bazi', {
        question: '2026年底至2027年事业跳转与现金流风险如何？',
        birth: { year: 1988, month: 11, day: 14, clock: { kind: 'exact', hour: 23, minute: 20, second: 0 }, timeStandard: 'true-solar', longitude: 121.47, timezone: 8 },
        gender: 'male',
        referenceTime: NOW,
      });
      assert.match(result.prompt.text, /所问时段连续流月窗（共16个月）/u);
      assert.match(result.prompt.text, /北京2026-09-01 00:00:00～/u);
      assert.match(result.prompt.text, /～2028-01-01 00:00:00\)壬子/u);
      assert.doesNotMatch(result.prompt.text, /北京2028-01-01/u);
      assert.match(result.prompt.text, /2027丁未\(运丁卯·伤官·喜火·支土\(合忌木\)/u);
      assert.match(result.prompt.text, /已计经度与均时差/u);
    }

    {
      const result = await calculate('bazi', {
        question: '不知时辰，帮我看婚姻和近两年动向',
        birth: { year: 1994, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
        gender: 'female',
        currentTime: NOW,
      });
      assert.match(result.prompt.text, /按当地民用钟表（UTC\+8，未代扣均时差与经度差）切分/u);
      assert.match(result.prompt.text, /中和见财坐印/u);
      assert.match(result.prompt.text, /时庚偏印/u);
      assert.match(result.prompt.text, /扶抑印比\(土金\)·水先润燥/u);
      assert.match(result.prompt.text, /月丙正官\(合绊\)/u);
      assert.match(result.prompt.text, /东经127\.2°/u);
      assert.match(result.prompt.text, /（主药：金·通关：水）/u);
    }

    {
      const result = await calculate('bazi', {
        question: '不知时辰，帮我看婚姻和2027年动向',
        currentTime: NOW,
        gender: 'female',
        birth: { year: 1994, month: 2, day: 4, clock: { kind: 'unknown' }, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /中和见财藏印比/u);
      assert.match(result.prompt.text, /东经\d+\.\d+°–\d+\.\d+°之间民用22:45–23:00部分跨入23:00，东经\d+\.\d+°以东则22:45起即满真太阳时23:00提前换入次日纪元/u);
      assert.match(result.prompt.text, /官星争合或支冲提纲，核感情竞争拉扯与关系波折节点/u);
      assert.doesNotMatch(result.prompt.text, /丙申时[^\n]*夫星到位有担当/u);
      assert.match(result.prompt.text, /东经127\.2°/u);
      assert.match(result.prompt.text, /核感情|婚期责任|正缘互动/u);
      assert.match(result.prompt.text, /东经123\.5°/u);
      assert.match(result.prompt.text, /正官主事簇［申时，候10］：中和·正财格/u);
      assert.match(result.prompt.text, /官杀混杂簇［酉时，候11］：中和·正财格；官杀混杂兼动夫妻宫/u);
      assert.doesNotMatch(result.prompt.text, /［申\/酉时，候10,11］/u);
      assert.match(result.prompt.text, /中和喜印护身/u);
      assert.match(result.prompt.text, /23:00–24:00/u);
      assert.match(result.prompt.text, /UTC\+8/u);
      assert.match(result.prompt.text, /合忌金/u);
    }

    {
      const result = await calculate('bazi', {
        question: '2026年底至2027年事业跳转与现金流风险如何？',
        currentTime: NOW,
        gender: 'male',
        birth: { year: 1988, month: 11, day: 14, clock: { kind: 'exact', hour: 23, minute: 40, second: 0 }, timezone: 8, timeStandard: 'true-solar', longitude: 121.47 },
      });
      assert.match(result.prompt.text, /日戌·冲\(本戊·藏辛丁\)/u);
      assert.match(result.prompt.text, /优先以食伤（火）泄秀生财、顺引合化/u);
      assert.doesNotMatch(result.prompt.text, /丑戌未三刑·冲破亥卯未三合局/u);
      const jan = await reprompt({ method: 'bazi', result, currentTime: NOW, question: '2028年1月事业跳转与现金流风险如何？' });
      assert.match(jan.prompt.text, /丑戌未三刑·冲破亥卯未三合局/u);
    }
  });

  test('bazi-synastry：跨盘岁运与合冲', async () => {
    const result = await calculate('bazi-synastry', {
      question: '我们计划2027年结婚并联合创业做设计品牌，合适吗？',
      person1: { name: '陈先生', gender: 'male', year: 1989, month: 8, day: 16, clock: { kind: 'exact', hour: 10, minute: 20, second: 0 }, timezone: 8 },
      person2: { name: '林女士', gender: 'female', year: 1992, month: 4, day: 22, clock: { kind: 'exact', hour: 18, minute: 10, second: 0 }, timezone: 8 },
      relationship: 'marriage',
      currentTime: NOW,
    });
    assert.match(result.prompt.text, /林女士：[^\n]*东经\d+\.\d+°以西折真太阳时将退入前一时辰/u);
    const crossLine = result.prompt.text.split('\n').find((l) => l.startsWith('跨盘岁运联动：')) ?? '';
    assert.ok(crossLine, '应输出跨盘岁运联动');
    assert.doesNotMatch(crossLine, /流年干[甲乙丙丁戊己庚辛壬癸]合(?:陈先生|林女士)[年月日时]干/u);
    assert.match(crossLine, /2027丁未年\[北京2027-02-04 09:46:18～2028-02-04 15:31:13\)：[^\n]*(?:大运辛丑|大运)[^\n]*陈先生/u);
    assert.match(result.prompt.text, /暗拱忌水/u);
    assert.match(result.prompt.text, /转入大运庚子/u);
    assert.match(result.prompt.text, /申子辰三合局忌水/u);
    assert.doesNotMatch(result.prompt.text, /喜忌对冲/u);
    assert.match(result.prompt.text, /生地半合\(合金\)/u);
    assert.match(result.prompt.text, /东经116\.1°以西[^\n]*丙辰/u);
    assert.match(result.prompt.text, /净合 1 vs 实计冲刑害 2/u);
    assert.match(result.prompt.text, /半合转忌提示/u);
    assert.doesNotMatch(result.prompt.text, /相刑\/害/u);
    assert.doesNotMatch(result.prompt.text, /春土丙丁燥湿\b/u);
    assert.match(result.prompt.text, /春土喜丙丁暖土除湿/u);
    assert.match(result.prompt.text, /跨盘岁运联动：[^\n]*戊辰(?:同柱)?伏吟/u);
    assert.match(result.prompt.text, /商业决策|联合创业|合伙/u);
    assert.match(result.prompt.text, /双盘跨柱合刑破同步重构/u);
  });

  test('fortune：评分与宜忌分层', async () => {
    {
      const result = await calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 9, day: 20 },
        question: '今天综合运势怎么样，哪些方位要避开？',
        currentTime: '2026-09-20T06:00:00.000Z',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /跨体系总分/u);
    }

    {
      const result = await calculate('fortune', {
        question: '今天工作签约、偏财和感情沟通整体注意什么？',
        currentTime: NOW,
        scope: 'daily',
        target: { year: 2026, month: 9, day: 26 },
        birth: { year: 1992, month: 3, day: 19, clock: { kind: 'exact', hour: 15, minute: 40, second: 0 }, timezone: 8 },
        gender: 'male',
        location: { longitude: 121.47, latitude: 31.23 },
      });
      assert.match(result.prompt.text, /日家奇门·阴1局（节气三元日干支口径）/u);
      assert.doesNotMatch(result.prompt.text, /物假[^。\n]*阴私谋密/u);
      assert.match(result.prompt.text, /生年忌：/u);

      const data = result.data as {
        qimenSummary?: { criticalAvoidDirections?: string[] };
        overview: { actionGuide: { luckyElements: { directions: string[] } } };
      };
      const criticalDirs = new Set(data.qimenSummary?.criticalAvoidDirections ?? []);
      const luckyDirs = data.overview.actionGuide.luckyElements.directions;
      for (const dir of luckyDirs) {
        assert.ok(!criticalDirs.has(dir), `开运方位「${dir}」不应与奇门死门/白虎位 [${[...criticalDirs].join(',')}] 冲突`);
      }
      assert.match(result.prompt.text, /偏\d+\.\d+°/u);
      assert.match(result.prompt.text, /偏\d+\.\d+°·强度\d+%\)/u);
      assert.doesNotMatch(result.prompt.text, /(?<!强度)(?<!\d)\d+%\)/u);
      assert.match(result.prompt.text, /\*\*吉时\*\*：本次有效时段内未列吉时/u);
      assert.doesNotMatch(result.prompt.text, /当前命主/u);
      assert.doesNotMatch(result.prompt.text, /复诊调理/u);
      assert.match(result.prompt.text, /5[0-9]分|综合[^\n]*5[0-9]/u);
      assert.match(result.prompt.text, /谨慎/u);
      assert.doesNotMatch(result.prompt.text, /巳时[^\n]*吉/u);
      assert.doesNotMatch(result.prompt.text, /申时[^\n]*吉/u);
      assert.match(result.prompt.text, /性别：乾造（男）/u);
      assert.match(result.prompt.text, /偏滞/u);
      assert.match(result.prompt.text, /12:00采样/u);
      assert.doesNotMatch(result.prompt.text, /奇门八门\/九星伏吟停滞/u);
      assert.match(result.prompt.text, /奇门八门伏吟停滞/u);
      assert.match(result.prompt.text, /23:00已换次日/u);
    }

    {
      const result = await calculate('fortune', {
        question: '今天适合签约或推进重大合作吗？',
        currentTime: NOW,
        scope: 'daily',
        target: { year: 2026, month: 9, day: 25 },
        birth: { year: 1990, month: 5, day: 18, clock: { kind: 'exact', hour: 7, minute: 50, second: 0 }, timezone: 8 },
        gender: 'male',
      });
      const ftData = result.data as { overview: { overallScore: number; dimensions: Array<{ score: number }> } };
      const dimMean = ftData.overview.dimensions.reduce((s, d) => s + d.score, 0) / ftData.overview.dimensions.length;
      assert.ok(Math.abs(ftData.overview.overallScore - dimMean) <= 3.5, `总分(${ftData.overview.overallScore})与五维均值(${dimMean.toFixed(1)})差距过大`);
      assert.doesNotMatch(result.prompt.text, /立刻动手/u);
    }
  });

  test('minglu：出生时钟与合参证据', async () => {
    {
      const result = await calculate('minglu', {
        question: '2027年出海业务拓展与婚姻稳固度怎么评估？',
        birth: { year: 1990, month: 6, day: 12, clock: { kind: 'exact', hour: 10, minute: 15, second: 0 }, timezone: 8 },
        gender: 'female',
        include: { ziwei: true, astrolabe: true, bazhai: true },
        location: { locationName: '成都', longitude: 104.07, latitude: 30.67 },
        currentTime: NOW,
      });
      assert.match(result.prompt.text, /若退「辰时」对照锚点：八字时柱丙辰・紫微命宫寅/u);
      assert.match(result.prompt.text, /寅巳申三刑/u);
      assert.match(result.prompt.text, /煞曜失制而非受制约消解/u);
      assert.match(result.prompt.text, /未见天乙贵人（按标准甲戊庚牛羊口径，非字段缺失）/u);
      assert.match(result.prompt.text, /驿马/u);
      assert.doesNotMatch(result.prompt.text, /，重构时柱与命身。/u);
      assert.match(result.prompt.text, /性别：坤造（女）/u);
      assert.match(result.prompt.text, /夫妻宫/u);
      assert.doesNotMatch(result.prompt.text, /擎羊[^\n]*呈落陷或化忌/u);
      assert.match(result.prompt.text, /呈失势受困/u);
      assert.doesNotMatch(result.prompt.text, /检出 1 项同向条件/u);
      assert.match(result.prompt.text, /推运目标：2027年 小限（出生地当地时间）36岁·1宫狮子·年主太阳 → 2027-06-12T10:15:00起 37岁·2宫处女·年主水星/u);
    }

    {
      const result = await calculate('minglu', {
        question: '未来两年的核心转型机遇与防坑重点？',
        currentTime: NOW,
        gender: 'male',
        birth: { year: 1990, month: 5, day: 18, clock: { kind: 'exact', hour: 7, minute: 50, second: 0 }, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /见【推运参考】/u);
    }
  });

  test('ziwei：四化及流月', async () => {
    {
      const result = await calculate('ziwei', {
        question: '2026年底体制内遴选晋升与正财机会如何？',
        birth: { year: 1991, month: 7, day: 28, clock: { kind: 'exact', hour: 19, minute: 15, second: 0 }, timezone: 8 },
        gender: 'male',
        currentTime: NOW,
        prompt: { schools: ['feixing'] },
      });
      assert.match(result.prompt.text, /邻近酉时备选对照：[^\n]*官禄（[^\n]*财帛（[^\n]*大限/u);
      assert.match(result.prompt.text, /农历初一换月界/u);
      assert.match(result.prompt.text, /兄弟申丙干化权天机→仆役寅/u);
      assert.match(result.prompt.text, /子女午甲干化忌太阳→田宅子/u);
    }

    {
      const result = await calculate('ziwei', {
        question: '2026年底体制内遴选晋升与正财机会如何？',
        currentTime: NOW,
        gender: 'male',
        birth: { year: 1991, month: 7, day: 28, clock: { kind: 'exact', hour: 19, minute: 15, second: 0 }, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /若依周岁\/生日换限/u);
      assert.match(result.prompt.text, /紫微大限以虚岁计/u);
      assert.match(result.prompt.text, /对宫双禄对拱/u);
      assert.match(result.prompt.text, /财荫夹印/u);
      assert.match(result.prompt.text, /〔当前流月〕/u);
      assert.doesNotMatch(result.prompt.text, /时柱、起运或命宫/u);
      assert.equal(result.prompt.text.includes('首段按公历月初截取'), /公历\d{4}\/\d+(?:–\d+)?月（\d{4}-\d{2}-01 00:00/u.test(result.prompt.text));
      assert.match(result.prompt.text, /通行四化\(庚干阳武阴同\)/u);
      assert.doesNotMatch(result.prompt.text, /对宫向心射入/u);
      assert.match(result.prompt.text, /向心飞入对宫[^\n]*非[^\n]*离心自化/u);
      assert.match(result.prompt.text, /交脱|空库|露库/u);
    }
  });

  test('ziwei-synastry：流年叠宫', async () => {
    const result = await calculate('ziwei-synastry', {
      question: '跨城恋一年多，2027上半年同城定居能不能成？',
      person1: { name: '赵先生', gender: 'male', birth: { year: 1987, month: 6, day: 9, clock: { kind: 'exact', hour: 14, minute: 0, second: 0 }, timezone: 8 } },
      person2: { name: '周女士', gender: 'female', birth: { year: 1991, month: 12, day: 18, clock: { kind: 'exact', hour: 20, minute: 30, second: 0 }, timezone: 8 } },
      relationship: 'marriage',
      currentTime: NOW,
    });
    assert.match(result.prompt.text, /\d{4}流年[^\n]+忌(?:同宫|对冲)/u);
    if (result.prompt.text.includes('禄煞交错锚点')) {
      assert.match(result.prompt.text, /禄煞交错锚点：[^\n]*⚠️同宫叠见：[^\n]*非纯吉单边窗口/u);
    }
    assert.match(result.prompt.text, /仅同星禄忌交战\([^\n]*不作纯缓冲论/u);
    assert.match(result.prompt.text, /本宫自化禄\(贪狼\)/u);
    assert.match(result.prompt.text, /2027丁未\[北京2027-02-05 23:00:00～07-01 00:00:00\)\(大限叠本子女\[空借天同·天梁\]·流命本财帛\[/u);
    assert.match(result.prompt.text, /同星交战，缓冲减力/u);
    assert.match(result.prompt.text, /文昌化忌/u);
    assert.match(result.prompt.text, /⚠️(?:双忌叠冲|禄忌交战)/u);
    assert.match(result.prompt.text, /双方流运共振/u);
    assert.doesNotMatch(result.prompt.text, /流田同叠/u);
    const yinOverlayCount = result.prompt.text.match(/赵先生田宅（天同、天梁）叠周女士命宫（七杀）于寅宫/gu)?.length ?? 0;
    assert.equal(yinOverlayCount, 1);
  });
});
