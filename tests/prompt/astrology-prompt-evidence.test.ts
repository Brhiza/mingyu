import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';

describe("astrology prompt evidence", () => {
  test('Wave 3A C01 西占本命推运：修正终局定位星图论、补全十二宫头与宫主、标月亮空相与四轴相位、附轻量外行星行运', async () => {
    const input = {
      question: '近两年事业转型与财务增长机会在哪？',
      currentTime: '2026-12-09T04:00:00Z',
      birth: { year: 1989, month: 3, day: 19, hour: 13, minute: 45, latitude: 22.54, longitude: 114.06, timezone: 8 },
      prompt: { topic: 'career' as const },
    };
    const res = await calculate('astrolabe', input);
    const text = res.prompt.text;

    assert.match(text, /无单一终局定位星/u);
    assert.doesNotMatch(text, /终局定位星：土星/u);
    assert.match(text, /互容闭环：木星→水星→木星|互容闭环：水星→木星→水星/u);
    assert.match(text, /每年03-19换限/u);
    assert.match(text, /【推运参考】[\s\S]*近两年重点过境触发：/u);
    assert.match(text, /十二宫首：[^\n]*3宫[^\n]*8宫[^\n]*12宫/u);
    assert.match(text, /第3宫|3宫处女\(主水星→8\)/u);
    assert.match(text, /空相提示：月亮（第1宫主）[^\n]*空相（无紧主相位）/u);
    assert.match(text, /四轴紧密相位：[^\n]*上升/u);
    assert.doesNotMatch(text, /1\/5\/9宫补/u);
    assert.match(text, /坐标 \(22\.54, 114\.06\)/u);

    const follow = await reprompt({
      method: 'astrolabe',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
      prompt: input.prompt,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 3A C02 西占合盘：清理单盘小限契约串台、展开合相、土星保底、补第7宫与坐标一致性、过滤同星自接纳与世代外行星', async () => {
    const input = {
      question: '两人的情感沟通模式与长期稳定性如何？',
      person1: { name: '周先生', year: 1989, month: 3, day: 19, hour: 13, minute: 45, latitude: 22.54, longitude: 114.06, timezone: 8 },
      person2: { name: '许女士', year: 1991, month: 11, day: 2, hour: 19, minute: 10, latitude: 31.23, longitude: 121.47, timezone: 8 },
    };
    const res = await calculate('astrolabe-synastry', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /小限年主|多候选时分别说明差异/u);
    assert.match(text, /合盘层级：/u);
    assert.match(text, /合相能量聚焦：[^\n]*偏差/u);
    assert.match(text, /【跨盘相位】\n[^\n]*土星/u);
    assert.match(text, /第7宫摩羯[^\n]*主土星→6宫|第7宫天蝎[^\n]*主火星→6宫/u);
    assert.match(text, /周先生[^\n]*第7宫/u);
    assert.match(text, /许女士[^\n]*第7宫/u);
    assert.doesNotMatch(text, /金星以[^\n]*接纳[^\n]*金星/u);
    assert.match(text, /接纳方自身弱势，缓冲有限/u);
    const derivedStart = text.indexOf('【组合中点盘】');
    assert.ok(derivedStart > 0);
    const derivedSection = text.slice(derivedStart);
    assert.doesNotMatch(derivedSection, /天王星与海王星(?:合|拱|刑|冲|六合)/u);

    const follow = await reprompt({
      method: 'astrolabe-synastry',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 3A B12 卜卦占星：排除外围太阳火星互容污染、修水星冷干性情、显式界表、十二宫转宫及出灼/反映点入相', async () => {
    const input = {
      question: '对方公司是否诚心推进这项合作？',
      divinationTime: '2026-11-08T06:20:00Z',
      currentTime: '2026-11-08T06:20:00Z',
      horary: { latitude: 31.23, longitude: 121.47, quesitedHouse: 7, houseSystem: 'regiomontanus' as const },
    };
    const res = await calculate('horary', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /成事路径总断：[^\n]*互容缓和/u);
    assert.match(text, /成事路径总断：[^\n]*事体主逆行且焦伤、无正向接纳/u);
    assert.doesNotMatch(text, /水星.*风象性情|同性合根/u);
    assert.match(text, /本盘锁定口径：埃及界（默认界表）/u);
    assert.match(text, /十二宫首与宫主：[^\n]*8宫天蝎2\.8°\(主火星\)/u);
    assert.match(text, /转宫参考：第8宫为对方第2宫/u);
    assert.match(text, /主征象接纳与排斥：[^\n]*水星\(天蝎座\)：[^\n]*月亮落陷之地/u);
    assert.match(text, /水星：[^\n]*焦伤\(出灼远离\)/u);
    assert.match(text, /反映点：月亮 → 木星[^\n]*入相/u);

    const follow = await reprompt({
      method: 'horary',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 3B C03 七政四余：修正天福计都定性、余奴不带（—）、夏令时提示、婚配三方四正与寡宿、范围标明本命兼大限', async () => {
    const input = {
      question: '本命婚姻格局与近年感情动向怎么看？',
      birth: { year: 1990, month: 9, day: 11, hour: 20, minute: 30, latitude: 23.13, longitude: 113.26, timezone: 8 },
      prompt: { topicId: 'relationship' },
    };
    const res = await calculate('qizheng', input);
    const text = res.prompt.text;

    assert.match(text, /天福计都[\s\S]*制难护命/u);
    assert.doesNotMatch(text, /计都[^、。\n]*克命|计都[^、。\n]*吉化转难/u);
    assert.match(text, /夏令时/u);
    assert.match(text, /妻妾宫\([^)]+\)三方四正/u);
    assert.match(text, /未提供性别（乾\/坤造）/u);
    assert.match(text, /三方四正/u);
    assert.match(text, /寡宿/u);
    assert.match(text, /常逆/u);
    assert.doesNotMatch(text, /失陷\/逆行减力|（—）|合相/u);
    assert.match(text, /范围：本命兼大限趋势/u);

    const follow = await reprompt({
      method: 'qizheng',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      prompt: input.prompt,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 3B C04 印度占星：修正Dasha运主定性、补充中运节点与全十二宫主、Ashtottari黑昼白夜拦截、Virupa与坐标说明', async () => {
    const input = {
      question: '今明两年大运（Dasha）处于什么阶段，职业怎么布局？',
      referenceTime: '2026-11-08T06:20:00Z',
      birth: { year: 1989, month: 3, day: 19, hour: 13, minute: 45, latitude: 22.54, longitude: 114.06, timezone: 8 },
      prompt: { topic: 'career' as const },
    };
    const res = await calculate('vedic', input);
    const text = res.prompt.text;

    assert.match(text, /运主定性：大运主月亮[^\n]*中运主土星[^\n]*相对5位/u);
    assert.doesNotMatch(text, /运主定性：大运主太阳[^\n]*中运主太阳/u);
    assert.match(text, /当前大运分运节点：[^\n]*2026-04–2027-11 月亮\/土星〔当前〕[^\n]*2027-11–2029-04 月亮\/水星/u);
    assert.match(text, /其余宫主：[^\n]*3宫[^\n]*7宫[^\n]*8宫[^\n]*12宫/u);
    assert.match(text, /第10宫\(\d+点\)/u);
    assert.match(text, /第11宫\(\d+点\)/u);
    assert.doesNotMatch(text, /一百零八年制（Ashtottari）：[^\n]*／/u);
    assert.match(text, /60=1 Rupa/u);
    assert.doesNotMatch(text, /（已破格）〔已破格〕|火星煞：未触发/u);
    assert.match(text, /坐标 \(22\.54, 114\.06\)/u);

    const follow = await reprompt({
      method: 'vedic',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      prompt: input.prompt,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 3B C05 人类图：静态本命问题隐藏流日回归、二分孤岛与广二分桥接、完全空白与休眠闸门区分、13+13全星激活与动态关键过境星', async () => {
    const staticInput = {
      question: '我的内在权威决策机制与团队协作盲区是什么？',
      referenceTime: '2026-11-08T06:20:00Z',
      birth: { year: 1989, month: 3, day: 19, hour: 13, minute: 45, latitude: 22.54, longitude: 114.06, timezone: 8 },
    };
    const staticRes = await calculate('human-design', staticInput);
    const staticText = staticRes.prompt.text;

    assert.doesNotMatch(staticText, /【每日过境叠加】|【四大生命回归】/u);
    assert.match(staticText, /孤岛1\[[^\]]+\]；孤岛2\[[^\]]+\]/u);
    assert.match(staticText, /广二分/u);
    assert.match(staticText, /脾中心[^\n]*完全开放·0闸门/u);
    assert.match(staticText, /黑\/个性（意识）与红\/设计（潜意识）13 星激活/u);
    assert.match(staticText, /UTC\+8|东八区|北京时间/u);

    const timingInput = {
      ...staticInput,
      question: '今日过境与太阳回归如何？',
    };
    const timingRes = await calculate('human-design', timingInput);
    const timingText = timingRes.prompt.text;

    assert.match(timingText, /【每日过境叠加】[\s\S]*【四大生命回归】/u);
    const compromiseMatch = timingText.match(/妥协通道：([^\n]+)/u);
    if (compromiseMatch) {
      assert.doesNotMatch(compromiseMatch[1], /\b(?:4-63|1-8|10-20|20-34|25-51)\b/u);
    }
    assert.match(timingText, /关键过境星：[^\n]*(?:月亮|木星|冥王星)/u);

    const follow = await reprompt({
      method: 'human-design',
      result: JSON.parse(JSON.stringify(staticRes)),
      question: staticInput.question,
    });
    assert.equal(follow.prompt.text, staticText);
  });

  test('Wave 3B C06 二十八星宿：修正年运三九方向、真宿有向差与恒星月说明、临界换宿提示、双口径合参及纯合盘去噪', async () => {
    const input = {
      question: '双方星宿关系定位及相处化解要点？',
      person1: { name: '周先生', year: 1989, month: 3, day: 19, hour: 13, minute: 45, timezone: 8 },
      person2: { name: '许女士', year: 1991, month: 11, day: 2, hour: 19, minute: 10, timezone: 8 },
    };
    const res = await calculate('suyao', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /d=|m=|\*\*双口径比对\*\*/u);
    assert.match(text, /双口径比对/u);
    assert.match(text, /退1宿|退3宿/u);
    assert.doesNotMatch(text, /差26宿|差24宿/u);
    assert.match(text, /恒星月与朔望月均值/u);
    assert.doesNotMatch(text, /按近点月均值/u);
    assert.match(text, /0\.09°|临界换宿提示/u);
    assert.match(text, /关系基调（口径二）/u);
    assert.match(text, /宿性×角色/u);
    assert.doesNotMatch(text, /月亮柳土獐|建除十二神|每日凌犯与择日宜忌/u);

    const yearFlowRes = await calculate('suyao', {
      question: '2026年整体运势如何？',
      targetDate: { year: 2026, month: 6, day: 15 },
      person1: { year: 1989, month: 3, day: 19, hour: 13, minute: 45, timezone: 8 },
    });
    assert.match(yearFlowRes.prompt.text, /农历 2026 年值星宿，流年三九为亲/u);

    const follow = await reprompt({
      method: 'suyao',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B2-1 西洋星盘：跨年外行星过境覆盖三年窗、晚生日小限换限提示、太阳返照四轴落本命宫', async () => {
    const input = {
      question: '2026至2028年未来三年事业升迁与转岗窗口如何？',
      currentTime: '2026-04-12T06:00:00Z',
      birth: { year: 1991, month: 11, day: 18, hour: 15, minute: 20, latitude: 31.23, longitude: 121.47, timezone: 8 },
      flow: { reference: { kind: 'instant' as const, at: '2026-04-12T06:00:00Z' }, techniques: ['transit', 'solar-return'] as const },
    };
    const res = await calculate('astrolabe', input);
    const text = res.prompt.text;

    assert.match(text, /生日切换（出生地当地时间）：2026-11-18[^\n]*起为/u);
    assert.match(text, /返照(?:上升|天顶)落本命第\d+宫/u);

    const noFlow = await calculate('astrolabe', {
      question: input.question,
      currentTime: input.currentTime,
      birth: input.birth,
    });
    assert.match(noFlow.prompt.text, /近三年重点过境触发|近三年外行星对四轴/u);

    const follow = await reprompt({
      method: 'astrolabe',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B2-2 七政四余：行限不重复打印、消除平·中平同义反复、多主题焦点合并、日月拱命含难仇注记', async () => {
    const input = {
      question: '我今年事业晋升和偏财投资两方面该如何权衡？',
      currentTime: '2026-11-08T06:20:00Z',
      gender: 'male' as const,
      birth: { year: 1990, month: 6, day: 15, hour: 21, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      flow: { kind: 'year' as const, year: 2026 },
    };
    const res = await calculate('qizheng', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /·平·中平/u);
    assert.match(text, /官禄[^\n]*财帛|财帛[^\n]*官禄/u);
    assert.match(text, /洞微十二宫：/u);

    const follow = await reprompt({
      method: 'qizheng',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B2-3 印度占星：全十二宫SAV完整输出、空焦点宫Graha照临、具体火星煞位置与交点星座', async () => {
    const input = {
      question: '我的婚姻伴侣缘分和2026年过境运势如何？',
      referenceTime: '2026-11-08T06:20:00Z',
      birth: { year: 1992, month: 8, day: 21, hour: 10, minute: 15, latitude: 22.54, longitude: 114.06, timezone: 8 },
    } as const;
    const res = await calculate('vedic', input);
    const text = res.prompt.text;

    assert.match(text, /十二宫SAV：1宫\d+｜2宫\d+｜[\s\S]*｜12宫\d+/u);
    assert.match(text, /罗睺／计都轴：罗睺[^\n]+、计都[^\n]+，月亮起第/u);
    assert.match(text, /火星煞：[\s\S]*命中 \d+ 个参考点（火星落自/u);

    const follow = await reprompt({
      method: 'vedic',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B2-4 人类图：通道标出红黑双色来源、悬空与休眠闸门区分、Tone感知名称及开放中心制约动力学', async () => {
    const input = {
      question: '我的内在权威决策机制与开放中心制约盲区是什么？',
      referenceTime: '2026-11-08T06:20:00Z',
      birth: { year: 1989, month: 3, day: 19, hour: 13, minute: 45, latitude: 22.54, longitude: 114.06, timezone: 8 },
    } as const;
    const res = await calculate('human-design', input);
    const text = res.prompt.text;

    assert.match(text, /C\d+·T\d+(?:嗅觉|味觉|视觉|冥想|感受|触觉)/u);
    assert.match(text, /已定义通道（\d+\/36）：[\s\S]*\d+[黑红双]-\d+[黑红双]/u);
    assert.match(text, /\[(?:跨岛单门桥接挂门|已定义中心悬空门|未定义中心休眠闸门)\]/u);
    assert.match(text, /开放中心契约与制约：/u);

    const follow = await reprompt({
      method: 'human-design',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 B2-5 宿曜：轻躁/犁格正字、极近换宿预警、去掉宿曜本命线非宿曜二十八宿归并噪点', async () => {
    const input = {
      question: '我的本命宿曜性格特质和近况如何？',
      person1: { name: '林小姐', year: 1995, month: 5, day: 14, hour: 14, minute: 30, timezone: 8 },
    } as const;
    const res = await calculate('suyao', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /轻燥|梨格/u);
    assert.doesNotMatch(text, /（归并27宿：/u);
    assert.match(text, /本命七曜：[^\n]+/u);
    assert.doesNotMatch(text, /值日「/u);

    const follow = await reprompt({
      method: 'suyao',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round3 Wave4: 西洋星盘全扫描空相与星座坐标、印度占星7宫复合与Rashi Sandhi预警', async () => {
    const astro = await calculate('astrolabe', {
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      question: '未来三年事业和太阳返照需要注意什么？',
      flow: { reference: { kind: 'day', year: 2026, month: 9, day: 21 }, techniques: ['transit', 'solar-return'] },
    });
    assert.doesNotMatch(astro.prompt.text, /太阳与本命太阳合相（偏差0\.00°）/);
    assert.doesNotMatch(astro.prompt.text, /太阳黄经\d+\.\d+°/);
    assert.match(astro.prompt.text, /近三年重点过境触发/);

    const vedic = await calculate('vedic', {
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      referenceTime: '2026-09-21T10:00:00+08:00',
      question: '今年适合与合伙人推进新项目合作，2027年走势如何？',
    });
    assert.match(vedic.prompt.text, /火星煞：/);
    assert.match(vedic.prompt.text, /2027-/);
  });

  test('Round3 Wave4: 七政四余60度去地道六合与宿全度、人类图去逆行与坐标、宿曜心月狐属水与公历凌犯区间', async () => {
    const qizheng = await calculate('qizheng', {
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      gender: 'male',
      question: '今年流年事业走向如何？',
      flow: { kind: 'year', year: 2026 },
    });
    assert.doesNotMatch(qizheng.prompt.text, /(?<!地)六合\(/);
    assert.match(qizheng.prompt.text, /宿\d+\.\d+°\/\d+\.\d+°/);

    const hd = await calculate('human-design', {
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
      question: '我的情绪权威与开放中心制约盲区有哪些？',
    });
    assert.doesNotMatch(hd.prompt.text, /℞/);
    assert.doesNotMatch(hd.prompt.text, /坐标 \(39\.9/);

    const suyao = await calculate('suyao', {
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8 },
      targetDate: { year: 2026, month: 6, day: 23 },
      question: '这个月运势与凌犯影响如何？',
    });
    assert.match(suyao.prompt.text, /本命看流年=/);
    assert.match(suyao.prompt.text, /农历[^\n]*月[^\n]*值/);
    assert.match(suyao.prompt.text, /公历 2026-\d{2}-\d{2} 至 2026-\d{2}-\d{2}/);
    assert.doesNotMatch(suyao.prompt.text, /禽狐属火/);
  });

  test('Round3 Wave4: 黄历节假日与时序、玄空财位/7-9单宫、八宅办公与去重、运势脱斜杠与五运胜复校验', async () => {
    const almanac = await calculate('almanac', {
      topic: 'contract',
      startDate: '2026-09-23',
      endDate: '2026-09-26',
      question: '公司签约并筹备开业择日需要注意哪些工作时段与节假日？',
    });
    assert.doesNotMatch(almanac.prompt.text, /·通书|\[次选补位\]|常规可用：/);
    assert.match(almanac.prompt.text, /中秋法定节假|寅时/);

    const bazhai = await calculate('bazhai', {
      person: { kind: 'birth', year: 1986, month: 4, day: 28, gender: 'male' },
      house: { kind: 'measurement', reading: 'door-to-interior', degree: 142, northReference: 'true', uncertaintyDegrees: 2 },
      question: '办公室与核心工位如何布置以催财稳业务？',
    });
    assert.match(bazhai.prompt.text, /办公三要素/);
    assert.doesNotMatch(bazhai.prompt.text, /压宅凶 [^\n]*西北（祸害/);

    const xuankong = await calculate('xuankong', {
      question: '九运财位在哪里？',
      construction: { year: 2025 },
      orientation: { kind: 'mountain', sitMountain: '亥' },
      flow: { kind: 'date', year: 2026, month: 11, day: 8 },
    });
    assert.doesNotMatch(xuankong.prompt.text, /·，须先化煞，须先化煞/);
    assert.match(xuankong.prompt.text, /仅限【[^\n]+】|五行通关化解路径/);

    const fortune = await calculate('fortune', {
      scope: 'daily',
      question: '今日综合运势如何？',
      target: { year: 2026, month: 11, day: 10 },
    });
    assert.doesNotMatch(fortune.prompt.text, /流时干支：|值符[^\n]* \/ 值使/);

    const wuyun = await calculate('wuyun-liuqi', {
      wuyun: { year: 2026 },
      currentTime: '2026-09-21T12:00:00+08:00',
      question: '丙午年五运六气养生需要注意什么？',
    });
    assert.doesNotMatch(wuyun.prompt.text, /当察司天少阴君火\(火\)制化/);
    assert.match(wuyun.prompt.text, /严禁开具具体中药处方/);
    assert.match(wuyun.prompt.text, /岁运与在泉病机参考/);
  });

  const NOW = '2026-09-20T06:00:00.000Z';

  test('Batch 3: astrolabe 多轮过境首轮锚定、返照同宫换座区分与全年主段标注', async () => {
    const ast = await calculate('astrolabe', {
      question: '2026年至2028年事业转型、合作与返照盘重点怎么看？',
      currentTime: NOW,
      flow: { reference: { kind: 'instant', at: NOW }, techniques: ['transit', 'solar-return'] },
      birth: { year: 1990, month: 12, day: 10, hour: 9, minute: 30, latitude: 31.23, longitude: 121.47, timezone: 8 },
    });
    // 多轮过境 ymd 应落于 multi-pass 的最早精确月份（若出现多轮）
    for (const m of ast.prompt.text.matchAll(/(\d{4})-(\d{2})\((\d{2}(?:\/\d{2})+)多轮\)/gu)) {
      const ymMonth = m[2];
      const firstMonth = m[3]!.split('/')[0];
      assert.equal(ymMonth, firstMonth, `多轮过境 ${m[0]} 应以首轮 exact 月份为 ymd`);
    }
    // 不得再把任何换座一律笼统标为“ASC临界微差可跨宫”
    assert.doesNotMatch(ast.prompt.text, /ASC临界微差可跨宫/u);
    // 12月返照主辖次年全年主段应有标注
    assert.match(ast.prompt.text, /主辖20\d{2}年全年主段，约占90%/u);
  });

  test('Batch 3: astrolabe 北交点采用均速逆行定出入相而不受瞬时章动符号反转', async () => {
    // 1995-03-15 北京时间 08:30 为真交点瞬时顺行（speed > 0）典型日期窗口之一，验证不再出现无意义错误或始终基于平均逆行方向评估
    const ast = await calculate('astrolabe', {
      question: '看本命北交点相位走势',
      currentTime: NOW,
      birth: { year: 1995, month: 3, day: 15, hour: 8, minute: 30, latitude: 39.9, longitude: 116.4, timezone: 8 },
    });
    assert.ok(ast.data.aspects.length > 0);
    const nodeAspects = ast.data.aspects.filter((a) => a.first === 'true_node' || a.second === 'true_node');
    for (const asp of nodeAspects) {
      assert.ok(asp.applying === true || asp.applying === false || asp.applying === null);
    }
  });

  test('Batch 3: vedic 罗计反证去重、AshtamaShani 分流与 Neechabhanga 表述自洽', async () => {
    const vd = await calculate('vedic', {
      question: '2027年合作合伙财务与亲密关系稳定性如何？',
      referenceTime: NOW,
      birth: { year: 1990, month: 10, day: 12, hour: 6, minute: 20, latitude: 31.23, longitude: 121.47, timezone: 8 },
    });
    assert.doesNotMatch(vd.prompt.text, /罗睺\([^；\n]*眼照[^；\n]*计都/u);
    assert.doesNotMatch(vd.prompt.text, /计都\([^；\n]*眼照[^；\n]*罗睺/u);
    assert.doesNotMatch(vd.prompt.text, /罗睺[^\n]*相位照[^\n]*计都/u);
    assert.doesNotMatch(vd.prompt.text, /计都[^\n]*相位照[^\n]*罗睺/u);
    assert.doesNotMatch(vd.prompt.text, /7位眼照[^；\n]*罗计5\/9眼属拓展派/u);
    assert.doesNotMatch(vd.prompt.text, /完整解救未成立/u);
    if (vd.prompt.text.includes('轻度日光')) {
      assert.match(vd.prompt.text, /轻度日光\(>5°·不按严重灼伤论\)/u);
    }
    assert.doesNotMatch(vd.prompt.text, /第8宫涉KantakaShani/u);
    assert.doesNotMatch(vd.prompt.text, /命8[^)；\n]*KantakaShani/u);
  });

  test('Batch 3: horary 显式分离古典主权接纳与现代Frawley态位好恶', async () => {
    const hr = await calculate('horary', {
      question: '这段合作与感情能否修成正果？',
      divinationTime: '2026-06-15T06:20:00Z',
      currentTime: '2026-06-15T06:20:00Z',
      horary: { latitude: 31.23, longitude: 121.47, quesitedHouse: 7 },
    });
    assert.doesNotMatch(hr.prompt.text, /主权定位：|态位好恶：/u);
    assert.match(hr.prompt.text, /古典主权\/接纳：|现代态位好恶\(Frawley\)：/u);
  });

  test('Batch 3: qizheng 跨历元岁差校正与夏令时西部日落昼生注记', async () => {
    const qz = await calculate('qizheng', {
      question: '1989年7月成都19:25生，看2026年流曜运势',
      currentTime: NOW,
      flow: { kind: 'year', year: 2026 },
      birth: { year: 1989, month: 7, day: 12, hour: 19, minute: 25, latitude: 30.67, longitude: 104.06, timezone: 8 },
    });
    assert.match(qz.prompt.text, /114\.9°E，以西虽时支退入酉时/u);
    assert.match(qz.prompt.text, /110°E以西夏季19:25尚在日落前仍属昼生/u);
    assert.match(qz.prompt.text, /跨历元岁差校正Δψ=/u);
  });

  test('Batch 3: suyao 本月宜用吉宿日、凌犯转吉转凶清单与单人流运焦点标签', async () => {
    const sy = await calculate('suyao', {
      question: '本月整体协作与签约节奏如何把握？',
      currentTime: '2026-12-09T04:00:00.000Z',
      person1: { name: '许先生', year: 1994, month: 9, day: 5, hour: 11, minute: 20, timezone: 8 },
    });
    assert.match(sy.prompt.text, /本月非凌犯期宜用吉宿日（荣\/成\/亲\/友）：/u);
    assert.match(sy.prompt.text, /其余逆转逐日对照（/u);
    assert.match(sy.prompt.text, /双口径星宿与本命流运/u);
    assert.doesNotMatch(sy.prompt.text, /双口径星宿与三九主客/u);
  });
});

describe("astrology prompt scenarios", () => {
  const NOW = '2026-09-20T06:00:00.000Z';

  test('astrolabe：过境跨度、返照与四轴', async () => {
    {
      const result = await calculate('astrolabe', {
        question: '2026至2028年未来三年跨国调动与晋升时机如何？',
        currentTime: NOW,
        birth: { year: 1993, month: 11, day: 25, hour: 16, minute: 40, latitude: 39.9, longitude: 116.4, timezone: 8 },
        flow: { reference: { kind: 'instant', at: NOW }, techniques: ['transit', 'solar-return'] },
      });
      assert.match(result.prompt.text, /【多年度外行星过境扫描】/u);
      assert.match(result.prompt.text, /未来返照/u);
      assert.match(result.prompt.text, /2028-/u);
      assert.match(result.prompt.text, /返照命主/u);
      assert.match(result.prompt.text, /返照太阳第/u);
      assert.doesNotMatch(result.prompt.text, /2029-/u);
      assert.match(result.prompt.text, /木星刑相天顶\(5\.16°\)/u);
      assert.doesNotMatch(result.prompt.text, /木星与其余九大星体及四轴间无容许度内/u);
      assert.match(result.prompt.text, /偏差约\d+分钟即可能换座/u);
      assert.equal((result.prompt.text.match(/生日切换（出生地当地时间）：/gu) ?? []).length, 1);
      assert.match(result.prompt.text, /整宫|四分仪|普拉西德/u);
      assert.match(result.prompt.text, /本命天王星|本命海王星|本命冥王星/u);
      assert.match(result.prompt.text, /精确成相/u);
      assert.match(result.prompt.text, /主星宽容许度主相位补充/u);
      assert.match(result.prompt.text, /返照盘内紧相：/u);
      assert.match(result.prompt.text, /(?:精确成相|逼近[\d.]+°)/u);
      assert.match(result.prompt.text, /返照(?:ASC|MC)[^\n]*本命/u);
      assert.match(result.prompt.text, /2028-11/u);
      assert.match(result.prompt.text, /月土六合|月亮(?:与)?土星六合/u);
      assert.match(result.prompt.text, /宽容许/u);
      assert.match(result.prompt.text, /斜升速率/u);
      assert.match(result.prompt.text, /迁居\/异地推运分界/u);
      assert.match(result.prompt.text, /返照(?:太阳|月亮|火星|土星)[^\n]*(?:摩羯|白羊|落陷|入旺|入庙)/u);
    }

    {
      const result = await calculate('astrolabe', {
        question: '2027年如果移居海外工作，事业搬迁与返照怎么看？',
        currentTime: NOW,
        birth: { year: 1990, month: 6, day: 12, hour: 10, minute: 20, timezone: 8, latitude: 31.23, longitude: 121.47 },
        flow: { reference: { kind: 'year', year: 2026 }, techniques: ['solar-return', 'transit', 'profection'] },
      });
      assert.doesNotMatch(result.prompt.text, /太阳合本命太阳/u);
      assert.match(result.prompt.text, /整宫制第\d+宫\([^\)]*勿混四分仪本命宫\)/u);
      assert.match(result.prompt.text, /MC主/u);
      assert.match(result.prompt.text, /移居\/异地年须按实际所在城市重算/u);
      assert.match(result.prompt.text, /第4宫（家宅根基）与第9宫（远行迁移）/u);
    }
  });

  test('human-design：内在权威、中心与回归', async () => {
    {
      const result = await calculate('human-design', {
        question: '我的内在权威决策方式和开放中心盲区怎么避坑？',
        referenceTime: NOW,
        birth: { year: 1993, month: 4, day: 11, hour: 8, minute: 35, latitude: 22.54, longitude: 114.06, timezone: 8 },
      });
      assert.match(result.prompt.text, /2\.8分钟/u);
      assert.match(result.prompt.text, /非医学|非医疗/u);
      assert.match(result.prompt.text, /太阳\/地球色调约每37–39分钟切换，南北交点色调约每4–12\+小时切换/u);
      assert.match(result.prompt.text, /距Tone 色界T6↔T1 仅 [\d.]+°/u);
      assert.match(result.prompt.text, /色位同步翻转C\d+[^↔]+↔C\d+/u);
      assert.match(result.prompt.text, /权威压制顺位：/u);
      assert.match(result.prompt.text, /\[(?:跨岛单门桥接挂门|已定义中心悬空门|未定义中心休眠闸门)\]：/u);
      assert.match(result.prompt.text, /防(?:生存移向欲望|可能性移向概率|权力移向个人|欲望移向生存|概率移向可能性|个人移向权力)/u);
      assert.match(result.prompt.text, /顺流标志|满足/u);
      assert.doesNotMatch(result.prompt.text, /若出生时刻或出生地待核/u);
      assert.match(result.prompt.text, /人类图按地心UTC排盘，不受真太阳时或出生地经度影响/u);
      assert.match(result.prompt.text, /即时人身安全警报豁免等待/u);
      assert.doesNotMatch(result.prompt.text, /夏令时与临界换时/u);
      assert.match(result.prompt.text, /唯一内在权威为/u);
      assert.match(result.prompt.text, /与荐骨续航孤岛断开/u);
      assert.match(result.prompt.text, /双色/u);
      assert.match(result.prompt.text, /实际不可孤立翻转为/u);
      assert.match(result.prompt.text, /未定义／开放中心（/u);
      assert.match(result.prompt.text, /双色61\[设计太阳/u);
      assert.doesNotMatch(result.prompt.text, /但太阳\/月亮已先换Tone/u);
      assert.match(result.prompt.text, /跨中心磁吸指向/u);
      assert.match(result.prompt.text, /13红\/46红/u);
    }

    {
      const result = await calculate('human-design', {
        question: '我的类型、交叉与变量四箭头怎么解读？',
        currentTime: NOW,
        birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /幻相/u);
      assert.match(result.prompt.text, /动机[^\n]*视角[^\n]*消化[^\n]*环境/u);
      assert.match(result.prompt.text, /跨岛单门桥接挂门|已定义中心悬空门|未定义中心休眠闸门/u);
    }

    {
      const result = await calculate('human-design', {
        question: '我的内在权威、开放中心与情绪心理盲区怎么看？',
        referenceTime: NOW,
        birth: { year: 1989, month: 3, day: 19, hour: 13, minute: 45, latitude: 22.54, longitude: 114.06, timezone: 8 },
      });
      assert.match(result.prompt.text, /月亮色调\(Tone\)约每2\.8分钟切换，太阳\/地球色调约每37–39分钟切换，南北交点色调约每4–12\+小时切换/u);
      assert.match(result.prompt.text, /非医疗、精神科临床诊断或营养处方/u);
    }
  });

  test('qizheng：流限、宿度与受照', async () => {
    {
      const result = await calculate('qizheng', {
        question: '2026年事业晋升与偏财投资怎么平衡？',
        currentTime: NOW,
        gender: 'female',
        birth: { year: 1991, month: 8, day: 14, hour: 19, minute: 25, latitude: 39.9, longitude: 116.4, timezone: 8 },
        flow: { kind: 'year', year: 2026 },
      });
      assert.doesNotMatch(result.prompt.text, /六分助照\(60°\)/u);
      assert.doesNotMatch(result.prompt.text, /(?<!地)六合\(/u);
      assert.doesNotMatch(result.prompt.text, /(?:罗睺\(火余\)-计都\(土余\)|计都\(土余\)-罗睺\(火余\)|流曜罗睺[^；\n]*本命计都|流曜计都[^；\n]*本命罗睺)[^；\n]*对照/u);
      assert.doesNotMatch(result.prompt.text, /紫炁\(木余\)寅→丑/u);
      assert.match(result.prompt.text, /月孛\(水余\)[^\n]*→/u);
      assert.match(result.prompt.text, /全宽[\d.]+°，距[^\n]+宿尚余[\d.]+°/u);
      assert.match(result.prompt.text, /兼昼天乙贵人寅/u);
      assert.match(result.prompt.text, /木余|月孛/u);
      assert.match(result.prompt.text, /·太阳伏日\/焦伤/u);
      assert.match(result.prompt.text, /伤命主/u);
      assert.doesNotMatch(result.prompt.text, /紫炁祥瑞\/兼恩星护命/u);
      assert.match(result.prompt.text, /动态延伸核对（飞宫\/太岁\/小限）/u);
      assert.match(result.prompt.text, /114\.9°E，以西(?:亦|虽时支)退入酉时/u);
      assert.doesNotMatch(result.prompt.text, /跨宫(?:合相|对冲)/u);
      assert.doesNotMatch(result.prompt.text, /命度女宿21\.15°/u);
      assert.doesNotMatch(result.prompt.text, /流曜(?:罗睺|计都)[^；\n]*，顺行/u);
      assert.doesNotMatch(result.prompt.text, /同取上列子命盘/u);
      assert.match(result.prompt.text, /伏日焦伤/u);
      assert.match(result.prompt.text, /年度慢星过宫移位分段对照/u);
      assert.match(result.prompt.text, /114\.9°E，以西虽时支退入酉时/u);
    }

    {
      const result = await calculate('qizheng', {
        question: '2026年事业与财运双线怎么看？',
        currentTime: NOW,
        gender: 'male',
        flow: { kind: 'year', year: 2026 },
        birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 39.9, longitude: 116.4, timezone: 8 },
      });
      assert.match(result.prompt.text, /年度慢星（立春基准·木土罗计炁孛）/u);
      assert.doesNotMatch(result.prompt.text, /立春瞬时快星（日月水金火，非全年固定）/u);
    }
  });

  test('suyao：真宿、历表与凌犯', async () => {
    {
      const result = await calculate('suyao', {
        question: '我的本命宿曜性格弱点与本月协作注意什么？',
        person1: { name: '许先生', year: 1994, month: 9, day: 5, hour: 11, minute: 20, timezone: 8 },
      });
      assert.match(result.prompt.text, /凌犯/u);
      assert.doesNotMatch(result.prompt.text, /慎兴造/u);
    }

    {
      const result = await calculate('suyao', {
        question: '2026年12月整体流年流月与凌犯如何看？',
        currentTime: '2026-12-09T04:00:00Z',
        person1: { name: '许先生', year: 1994, month: 9, day: 5, hour: 11, minute: 20, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /历表流年[^\n]*真宿/u);
      assert.match(result.prompt.text, /历表凌犯期（七曜陵逼非天文日月星掩犯）/u);
    }

    {
      const result = await calculate('suyao', {
        question: '我的本命宿曜性格弱点与本月协作注意什么？',
        currentTime: NOW,
        person1: { name: '许先生', year: 1994, month: 9, day: 5, hour: 11, minute: 20, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /【中国传统二十八星宿（演禽全宿）】/u);
      assert.match(result.prompt.text, /单人盘协作边界：/u);
    }

    {
      const result = await calculate('suyao', {
        question: '本月整体协作与签约节奏如何把握？',
        currentTime: '2026-12-09T04:00:00.000Z',
        person1: { name: '许先生', year: 1994, month: 9, day: 5, hour: 11, minute: 20, timezone: 8 },
      });
      assert.match(result.prompt.text, /本月高危凌犯段提醒：/u);
      assert.doesNotMatch(result.prompt.text, /值日「/u);
      assert.match(result.prompt.text, /命中六害具体日：/u);
    }

    {
      const result = await calculate('suyao', {
        question: '结合演禽值日看本月整体协作与签约节奏如何把握？',
        currentTime: '2026-12-09T04:00:00.000Z',
        person1: { name: '许先生', year: 1994, month: 9, day: 5, hour: 11, minute: 20, timezone: 8 },
      });
      assert.match(result.prompt.text, /区别于二十七宿流日/u);
    }

    {
      const result = await calculate('suyao', {
        question: '我的本命宿曜性格弱点与本月协作注意什么？',
        currentTime: '2026-12-09T04:00:00.000Z',
        person1: { name: '许先生', year: 1994, month: 9, day: 5, hour: 11, minute: 20, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /值日「心月狐」/u);
      assert.match(result.prompt.text, /本月非凌犯期慎用日/u);
      assert.match(result.prompt.text, /UTC\+8口径/u);
      assert.match(result.prompt.text, /本命看流年=/u);
      assert.match(result.prompt.text, /原凶不转吉、原吉亦直落大凶/u);
      assert.doesNotMatch(result.prompt.text, /恒星真宿[^\n]*同源流日对照/u);
      assert.doesNotMatch(result.prompt.text, /值日「/u);
      assert.doesNotMatch(result.prompt.text, /第\d足/u);
      assert.match(result.prompt.text, /凌犯逆转仅作用于流日三九/u);
      assert.match(result.prompt.text, /跨系同名防呆/u);
      assert.match(result.prompt.text, /流年定基调→流月定阶段/u);
    }
  });

  test('vedic：分盘、尊贵与行运', async () => {
    {
      const result = await calculate('vedic', {
        question: '事业发展方向如何？',
        referenceTime: NOW,
        birth: { year: 1990, month: 2, day: 4, hour: 12, minute: 30, latitude: 31.23, longitude: 121.47, timezone: 8 },
      });
      assert.doesNotMatch(result.prompt.text, /⚠️[^\n]*夏令时|夏令时（/u);
    }

    {
      const result = await calculate('vedic', {
        question: '2027年合作合伙财务与亲密关系稳定性如何？',
        referenceTime: NOW,
        birth: { year: 1990, month: 10, day: 12, hour: 6, minute: 20, latitude: 31.23, longitude: 121.47, timezone: 8 },
      });
      assert.match(result.prompt.text, /未来换座过境摘要/u);
      assert.match(result.prompt.text, /火星煞：/u);
      assert.match(result.prompt.text, /九分盘第7宫（/u);
      assert.match(result.prompt.text, /影星·代落座主/u);
      assert.match(result.prompt.text, /2027年中过境快照：[^\n]*BAV\d+\/SAV\d+/u);
      assert.match(result.prompt.text, /关键受克反证：/u);
      assert.doesNotMatch(result.prompt.text, /满足其一即成四正解救[^\n]*完整解救未成立/u);
      assert.match(result.prompt.text, /月相历元：/u);
      assert.match(result.prompt.text, /2027年中过境快照：/u);
      assert.match(result.prompt.text, /2027年中?辅运参考：Yogini/u);
      assert.match(result.prompt.text, /罗计恒冲|同宫缠缚/u);
      assert.match(result.prompt.text, /第7宫主木星落D9第3宫天蝎座（友/u);
      assert.match(result.prompt.text, /D9照临：木星/u);
      assert.match(result.prompt.text, /2027-06木星/u);
      assert.match(result.prompt.text, /仅月亮第\d+宫四正/u);
      assert.match(result.prompt.text, /水日合智格〔[^〕]*受克减力〕/u);
      assert.match(result.prompt.text, /2027年木土双照窗口：/u);
      assert.doesNotMatch(result.prompt.text, /影星牵动多变数/u);
      assert.match(result.prompt.text, /KantakaShani/u);
      assert.match(result.prompt.text, /木星／水星/u);
      assert.doesNotMatch(result.prompt.text, /sun\/mercury\/venus/u);
      assert.match(result.prompt.text, /KantakaShani（四正土煞）/u);
      assert.match(result.prompt.text, /轻度日光/u);
      assert.match(result.prompt.text, /以Vimshottari 120年为主轴/u);
    }

    {
      const result = await calculate('vedic', {
        question: '我们合伙开新公司的财务收益与长期关系怎么看？',
        currentTime: NOW,
        birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, second: 0, latitude: 31.23, longitude: 121.47, timezone: 8 },
      });
      assert.match(result.prompt.text, /合作|关系/u);
      assert.match(result.prompt.text, /Badhakesh|阻滞主/u);
    }

    {
      const result = await calculate('vedic', {
        question: '我和伴侣准备合伙融资创业，2027年合作财务与亲密关系怎么看？',
        currentTime: NOW,
        birth: { year: 1991, month: 4, day: 18, hour: 15, minute: 30, timezone: 8, latitude: 31.23, longitude: 121.47 },
      }, { topic: 'shiye' });
      assert.match(result.prompt.text, /D1第\d+宫/u);
      assert.doesNotMatch(result.prompt.text, /D1\d+宫/u);
      assert.doesNotMatch(result.prompt.text, /D9\s*婚神/u);
      assert.match(result.prompt.text, /2027年中过境快照/u);
    }
  });
});
