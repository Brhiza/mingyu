import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { buildFortuneOverview } from '../../src/systems/fortune/scoring';
import { buildDailyHoursTimeline } from '../../src/systems/fortune/timeline';
import { calculateAlmanacData } from '../../src/systems/almanac';

describe("calendar and oracle prompt evidence", () => {
  test('Wave 4A B11 黄历择日：分级非对称裁剪、全列慎用日期、无简版说明噪音、补生肖坐向红线', async () => {
    const input = {
      topic: 'move' as const,
      startDate: '2026-11-10',
      endDate: '2026-11-18',
      question: '2026年11月10日至18日哪天最适合搬家入宅，具体选什么吉时？',
    };
    const res = await calculate('almanac', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /【简版说明】|时辰初筛：/u);
    const cautionLine = text.split('\n').find((l) => l.startsWith('慎用日期（7天）：')) ?? '';
    assert.ok(cautionLine, '应列出慎用日期（7天）');
    for (const d of ['2026-11-10', '2026-11-11', '2026-11-14', '2026-11-15', '2026-11-16', '2026-11-17', '2026-11-18']) {
      assert.ok(cautionLine.includes(d), `慎用列表应包含 ${d}`);
    }
    assert.match(text, /冲猴\(申·属猴避主事\)、煞北\(坐北向南宅忌\)/u);
    assert.match(text, /冲鸡\(酉·属鸡避主事\)、煞西\(坐西向东宅忌\)/u);
    assert.match(text, /安全核对：未提供参与人生肖与房屋坐向/u);

    const lines = text.split('\n');
    const idx15 = lines.findIndex((l) => l.startsWith('2026-11-15 '));
    assert.ok(idx15 >= 0);
    assert.ok(!lines[idx15 + 1]?.startsWith('时辰'), '淘汰破日不应浪费字数展开时辰表');

    const follow = await reprompt({
      method: 'almanac',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 4A C07 八宅风水：同宅卦合并去重、消解异组灶压生气与书房冲突、补星宫制衡8宫及准确小空亡提示', async () => {
    const input = {
      question: '主卧与书房方位该如何布置以稳事业健康？',
      person: { kind: 'birth' as const, year: 1986, month: 4, day: 28, gender: 'male' as const },
      house: { kind: 'measurement' as const, reading: 'door-to-interior' as const, degree: 142, northReference: 'true' as const, uncertaintyDegrees: 2 },
    };
    const res = await calculate('bazhai', input);
    const text = res.prompt.text;

    const starPalaceMatches = text.match(/星宫制衡：/g) ?? [];
    assert.equal(starPalaceMatches.length, 1, '同属巽宅的巽/巳两山应合并去重为1组宅盘星宫制衡');
    assert.match(text, /巽\/巳山巽宅/u);

    const essentialsLine = text.split('\n').find((l) => l.startsWith('异组三要素：')) ?? '';
    assert.ok(essentialsLine, '应输出异组三要素');
    const stovePart = essentialsLine.slice(essentialsLine.indexOf('灶座/厨卫压宅凶'));
    assert.doesNotMatch(stovePart, /东北（绝命/u);
    assert.match(stovePart, /西南|西（六煞/u);

    const remainMatch = essentialsLine.match(/其余命吉 ([^）]+）)/u);
    if (remainMatch) {
      assert.doesNotMatch(remainMatch[1], /西北（延年/u);
    }
    assert.match(text, /场景聚焦（书房\/学业·桌床朝向优先）[^\n]*宜作个人书桌\/床头朝向而非重压全宅大门/u);
    assert.match(text, /凶星克宫伤宫（[^\n]*西南[^\n]*西北|凶星生宫泄凶（[^\n]*西南|[^\n]*西北/u);
    assert.match(text, /小空亡边缘[^\n]*不涉大空亡/u);
    assert.doesNotMatch(text, /须防大空亡|跨立春时保留两种候选/u);
    assert.match(text, /出生日期：1986-04-28/u);

    const follow = await reprompt({
      method: 'bazhai',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 4A C08 玄空飞星：双星到坐禁开坐山正门、纯流月过滤流日并出节气月界、补全流月组合煞及伏吟反吟宫位', async () => {
    const input = {
      question: '2026年11月这套九运新宅的流月飞星吉凶与避煞重点？',
      construction: { year: 2025 },
      orientation: { kind: 'mountain' as const, sitMountain: '亥' },
      flow: { kind: 'date' as const, year: 2026, month: 11, day: 8 },
    };
    const res = await calculate('xuankong', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /流日五黄叠临|流日中宫/u);
    assert.match(text, /节气月界：2026-11-08[^\n]*立冬[^\n]*己亥月[^\n]*戊戌月/u);

    const doorVerdict = text.split('\n').find((l) => l.includes('宫位落点裁定：')) ?? '';
    assert.match(doorVerdict, /大门\/纳气优选 (?:西兑宫|东震宫)[^\n]*(?:东震宫|西兑宫)/u);
    assert.doesNotMatch(doorVerdict, /大门\/纳气优选 西北乾宫/u);
    assert.match(doorVerdict, /真城门/u);
    assert.match(doorVerdict, /双星到坐[^\n]*忌开正门/u);
    assert.match(doorVerdict, /主卧\/静室优选 西北乾宫[^\n]*二黑叠九紫火生土/u);

    assert.match(text, /流曜叠原局组合煞：[\s\S]*南离宫[^\n]*碧黄同宫/u);
    assert.match(text, /流曜叠原局组合煞：[\s\S]*东震宫[^\n]*(?:月6叠山3|交剑)/u);
    assert.match(text, /流曜叠原局组合煞：[\s\S]*东南巽宫[^\n]*七九穿途/u);
    assert.match(text, /单宫伏吟（山星）［东震宫］/u);
    assert.match(text, /单宫反吟（向星）［东北艮宫］/u);

    const goodLine = text.split('\n').find((l) => l.includes('旺生吉位：')) ?? '';
    assert.doesNotMatch(goodLine, /东北艮宫/u);

    const follow = await reprompt({
      method: 'xuankong',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 4B B11 黄历 P0-2 & P0-3：五不遇时不误标未见已列限制，推荐吉时优先白天醒着时段并标日旬空', async () => {
    const res = await calculate('almanac', {
      topic: 'move',
      startDate: '2026-11-10',
      endDate: '2026-11-18',
      question: '2026年11月10日至18日哪天最适合搬家入宅，具体选什么吉时？',
    });
    const day12 = res.data.days.find((d: any) => d.date === '2026-11-12')!;
    const zaozi12 = day12.hours.find((h: any) => h.name === '早子时')!;
    assert.equal(zaozi12.screening.status, '需要核对', '早子时含五不遇时不得标为未见已列限制');
    const rec12 = res.data.recommendations.ranked.find((r: any) => r.date === '2026-11-12')!;
    assert.notEqual(rec12.bestHours[0]?.name, '早子时');
    assert.notEqual(rec12.bestHours[0]?.name, '寅时');
    assert.ok(['卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '丑时'].includes(rec12.bestHours[0]?.name));
  });

  test('Wave 4B C09 塔罗全逆位6牌抉择阵：修正DAG元素尊贵拓扑、圣杯四逆位破停滞牌义、摘要6牌齐全及文案精修', async () => {
    const input = {
      question: '合作项目为何反复受阻，两条路线该如何抉择？',
      currentTime: '2026-11-08T06:20:00Z',
      tarot: {
        spread: 'decision' as const,
        manualCards: [
          { id: 25, reversed: true },
          { id: 26, reversed: true },
          { id: 40, reversed: true },
          { id: 16, reversed: true },
          { id: 12, reversed: true },
          { id: 10, reversed: true },
        ],
      },
    };
    const res = await calculate('tarot', input);
    const text = res.prompt.text;

    const justiceDignity = res.data.evidenceAnalysis.elementalDignities[4]!;
    assert.notEqual(justiceDignity.tier, 'ill_dignified', '选择B结果·正义不得被跨位隐士误夹击成严重受克');
    assert.doesNotMatch(text, /选择B结果·正义[^\n]*严重受克/u);
    assert.match(text, /最佳建议·隐士\(逆\)[^\n]*独立建议位/u);

    assert.match(text, /圣杯四（逆位）[^\n]*逆位重点：打破倦怠与封闭观望/u);
    assert.doesNotMatch(text, /圣杯四（逆位）[^\n]*不宜按正位直断顺遂/u);
    assert.match(text, /全逆位共振：原有稳固框架松动/u);

    assert.match(text, /牌阵落象：[^\n]*选择B结果·正义\(逆\)，最佳建议·隐士\(逆\)/u);
    assert.match(text, /主导：火（2 张）/u);
    assert.doesNotMatch(text, /主导：火（各 2 张）/u);
    assert.match(text, /小牌缺：风、土（其中风、土已由大阿卡纳占星元素补足）/u);
    assert.match(text, /大牌元素属性：恶魔\(土\)、正义\(风\)、隐士\(土\)/u);

    const follow = await reprompt({
      method: 'tarot',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 4B C10 雷诺曼五牌：更名五牌线性阵、补齐商业高频固定组合、去媒介标签与重复列表、定位女士牌角色', async () => {
    const input = {
      question: '这段商业合作的真实底层走势如何？',
      currentTime: '2026-11-08T06:20:00Z',
      lenormand: { spread: 'five' as const, manualCardIds: [21, 13, 25, 29, 31] },
    };
    const res = await calculate('lenormand', input);
    const text = res.prompt.text;

    assert.match(text, /牌阵：五牌线性阵/u);
    assert.doesNotMatch(text, /五牌十字阵|固定组合 0 组|媒介引动/u);
    assert.match(text, /【牌面组合】[\s\S]*山 \+ [\s\S]*孩子 \+ [\s\S]*戒指 \+ [\s\S]*女士 \+ [\s\S]*太阳/u);
    assert.match(text, /优先作外部女性关键人\/合作接收方解/u);
    const pairSection = text.slice(text.indexOf('【牌阵结构与牌间呼应关系】'), text.indexOf('【牌面组合】'));
    assert.doesNotMatch(pairSection, /代表组合：|核心组合：/u);

    const follow = await reprompt({
      method: 'lenormand',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 4B C11 紫微牌五张：修正财务路由、阵眼辐射五边拓扑、天钺落阻力位暗面反转、附五行方位与岁末窗口', async () => {
    const input = {
      question: '今年财务突破口与贵人助力在哪个方向？',
      currentTime: '2026-11-08T06:20:00Z',
      ziweiCards: { spread: 'five' as const, manualCardIds: ['tianxiang', 'tanlang', 'wenchang', 'tianyue', 'zuofu'] },
    };
    const res = await calculate('ziwei-cards', input);
    const text = res.prompt.text;

    assert.doesNotMatch(text, /人际社交焦点|外界期待与边界/u);
    assert.match(text, /财运焦点/u);
    assert.match(text, /阵眼辐射与合力牌位/u);
    assert.ok(res.data.elementFlow.links.length >= 6);
    assert.match(text, /- 阻力（[^）]+）：天钺[^\n]*\n  阻力位暗面\/掣肘：[^\n]*吉星「天钺」落阻力位/u);
    assert.match(text, /方位参看（五行落方与占干魁钺）[^\n]*丙干天魁在西北\(亥\)、天钺在正西\(酉\)/u);
    assert.match(text, /时间窗口：占时已近岁末（公历11月）/u);

    const follow = await reprompt({
      method: 'ziwei-cards',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Wave 4B C12 个人日运：方位剔除忌神土及惊门空亡西南、优先流日丙戌三合刑合、行运月亮与节点轴线、降级敲定冲突', async () => {
    const input = {
      question: '今日整体能量节奏与重点避坑事项？',
      currentTime: '2026-11-08T06:20:00Z',
      scope: 'daily' as const,
      target: { year: 2026, month: 11, day: 8 },
      birth: { year: 1989, month: 3, day: 19, clock: { kind: 'exact' as const, hour: 13, minute: 45, second: 0 }, timezone: 8 },
      gender: 'female' as const,
      location: { latitude: 22.54, longitude: 114.06 },
    };
    const res = await calculate('fortune', input);
    const text = res.prompt.text;

    const dirs = res.data.overview.actionGuide.luckyElements.directions;
    assert.ok(!dirs.includes('西南'), `开运方位不得含忌神土兼惊门空亡西南: ${dirs.join(',')}`);
    assert.ok(!dirs.includes('正北'), `开运方位不得含日煞正北: ${dirs.join(',')}`);
    assert.ok(dirs.some((d: string) => ['正东', '东南', '正西', '西北'].includes(d)));

    const interactionLine = text.split('\n').find((l) => l.includes('**干支互动**')) ?? '';
    assert.match(interactionLine, /流日丙戌/u);
    assert.match(interactionLine, /寅午戌三合(?:局)?火/u);

    const astroLine = text.split('\n').find((l) => l.includes('**西洋行运**')) ?? '';
    assert.match(astroLine, /行运月亮落/u);
    assert.match(astroLine, /行运[^\n]*本命/u);
    const nodeSqMatches = astroLine.match(/刑相本命(?:北交点|南交点|南北交点轴线)/g) ?? [];
    assert.ok(nodeSqMatches.length <= 1, '南北交点同角刑相不应重复凑数双列');

    const suitableLine = text.split('\n').find((l) => l.startsWith('宜：')) ?? '';
    assert.doesNotMatch(suitableLine, /敲定协作|签约|拍板/u);
    assert.match(text, /吉格：(?:日奇得使|月奇得使)（/u);
    assert.match(text, /历法口径：八字按节气取己亥月，紫微按农历/u);
    assert.doesNotMatch(text, /农历农历/u);

    const follow = await reprompt({
      method: 'fortune',
      result: JSON.parse(JSON.stringify(res)),
      question: input.question,
      currentTime: input.currentTime,
    });
    assert.equal(follow.prompt.text, text);
  });

  test('Round 2 C1 黄历择日：严格模式及提示词吉时剔除五不遇/日破、参与人本地时段+天克地冲+多参与人交集、首日降档因', async () => {
    const strictRes = await calculateAlmanacData({
      topic: 'move',
      screeningMode: 'strict',
      startDate: '2026-11-10',
      endDate: '2026-11-15',
      question: '这几天哪天适合搬家开业？',
    });
    for (const day of strictRes.recommendations.ranked) {
      for (const h of day.bestHours) {
        assert.ok(!h.hourCautions?.includes('五不遇时'), `${day.date} ${h.name} 不应入选吉时`);
        assert.ok(!h.hourCautions?.includes('日破时'), `${day.date} ${h.name} 不应入选吉时`);
      }
    }

    const res = await calculate('almanac', {
      topic: 'contract',
      startDate: '2026-08-18',
      endDate: '2026-08-25',
      question: '我们两人8月哪天适合合作签约？',
      participants: [
        { name: '张总', gender: 'male', birth: { year: 1988, month: 4, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } },
        { name: '李总', gender: 'female', birth: { year: 1991, month: 9, day: 20, clock: { kind: 'unknown' }, timezone: 8 } },
      ],
    });
    const text = res.prompt.text;
    assert.doesNotMatch(text, /T\d{2}:\d{2}:\d{2}\.000Z至/u);
    assert.match(text, /多参与人(?:共同无直接冲刑害破交集日|交集提示)/u);

    const follow = await reprompt({
      method: 'almanac',
      result: JSON.parse(JSON.stringify(res)),
      question: '继续核对这两天的吉时。',
    });
    assert.ok(follow.prompt.text.includes('继续核对这两天的吉时。'));
  });

  test('Round 2 C2 玄空飞星：移除山星与运星伪伏吟、九运对八运城门退气提示、硬拦截五黄岁破三煞、办公室场景去主卧词', async () => {
    const fakeChart = await calculate('xuankong', {
      question: '这套2005年建的八运宅，2026年九运期间公司办公室催财纳气如何布局？',
      construction: { year: 2005 },
      orientation: { kind: 'mountain', sitMountain: '卯' },
      flow: { kind: 'date', year: 2026, month: 11, day: 8 },
    });
    const text = fakeChart.prompt.text;
    assert.doesNotMatch(text, /伏吟（山星与运星）/u);
    assert.match(text, /原建8运城门于当前9运已退气/u);
    assert.match(text, /纳气受煞暂缓口/u);
    assert.match(text, /核心工位\/决策室优选/u);
    assert.doesNotMatch(text, /主卧\/静室优选/u);
    assert.match(text, /严避五黄岁破三煞位/u);
    assert.ok(!fakeChart.data.charts[0]!.combinations.some((c: { name: string }) => c.name.includes('山星与运星')));
  });

  test('Round 2 C3 个人日运：十恶大败/杨公忌封顶、日破时强制定档为慎、煞西与五行色系消歧与多主题', async () => {
    const baseInput = {
      scope: 'daily' as const,
      calendar: {
        targetDate: '2026-11-10',
        year: 2026,
        month: 11,
        day: 10,
        lunarDate: '十月初一',
        weekday: '星期二',
        solarTerm: '立冬',
        ganzhi: { year: '丙午', month: '己亥', day: '甲辰' },
        nayin: { year: '天河水', month: '平地木', day: '覆灯火' },
        dayOfficer: '破',
        twelveStar: '青龙',
        twentyEightStar: '角',
        twentyEightStarLuck: '吉' as const,
        nineStar: '一白水',
        clash: '冲猴(申)煞西',
        goodGods: ['天德', '月德', '三合'],
        recommends: ['开市', '交易'],
        avoids: [],
        dailyDirections: { joy: '东北', wealth: '东北', mascot: '正南', yangGui: '西南', yinGui: '东北' },
        gods: [{ name: '十恶大败', luck: '凶' as const }],
      },
      wuyunRelation: '平' as const,
      bazi: {
        dayMaster: '庚',
        dayMasterElement: '金',
        useful: '比劫助身',
        favorableWuxing: ['金', '土'],
        unfavorableWuxing: ['火'],
        natalPillars: { year: '庚午', month: '己丑', day: '庚辰', hour: '丁丑' },
        flowYearGanZhi: '丙午',
        flowMonthGanZhi: '己亥',
        flowDayGanZhi: '甲辰',
        flowTenGods: { year: '七杀', month: '正印', day: '偏财' },
        interactions: [],
        shenshaHits: [],
        strengthStatus: '偏弱',
        pattern: '杂气正印格',
        precisionNote: '',
      },
    };
    const overview = buildFortuneOverview(baseInput);
    assert.ok(overview.overallScore < 60, `十恶大败破日总分应封顶低于60，实际=${overview.overallScore}`);
    assert.ok(['谨慎', '波动'].includes(overview.overallTier));
    assert.match(overview.actionGuide.luckyElements.focusTip, /日煞西方仅指出行\/坐向避忌，与个人服饰色系五行「金」分属不同维度/u);

    const openOverview = buildFortuneOverview({
      ...baseInput,
      calendar: { ...baseInput.calendar, dayOfficer: '开' },
    });
    assert.ok(openOverview.overallScore <= 69, `十恶大败封顶应<=69，实际=${openOverview.overallScore}`);

    const hours = buildDailyHoursTimeline(2026, 11, 10, null);
    const brokenHour = hours.find((h) => h.note.includes('日破时'));
    if (brokenHour) {
      assert.equal(brokenHour.rating, '慎');
    }

    const fullFortune = await calculate('fortune', {
      scope: 'daily',
      question: '今日综合运势，兼顾事业拓展与财务签约决策如何？',
      target: { year: 2026, month: 11, day: 10 },
    });
    assert.match(fullFortune.prompt.text, /关注主题：综合运势（侧重：/u);
  });

  const NOW = '2026-09-20T06:00:00.000Z';

  function assertParensBalanced(text: string, label: string) {
    let depth = 0;
    for (let i = 0; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === '(' || ch === '（') depth += 1;
      else if (ch === ')' || ch === '）') {
        depth -= 1;
        assert.ok(depth >= 0, `${label} 出现多余闭合括号 (index=${i}): ${text}`);
      }
    }
    assert.equal(depth, 0, `${label} 括号未闭合 (depth=${depth}): ${text}`);
  }

  test('Batch 1: minglu 紫微流年括号平衡与流夫流迁外置', async () => {
    const ml = await calculate('minglu', {
      question: '未来两年的核心转型机遇、婚姻感情与海外迁移机遇？',
      currentTime: NOW,
      gender: 'male',
      birth: { year: 1990, month: 5, day: 18, clock: { kind: 'exact', hour: 7, minute: 50, second: 0 }, timezone: 8 },
    });
    const ziweiTimingLine = ml.prompt.text.split('\n').find((line) => line.startsWith('- 紫微（独立）：')) ?? '';
    assert.ok(ziweiTimingLine, '应输出紫微（独立）动态行');
    assertParensBalanced(ziweiTimingLine, 'minglu 紫微（独立）');
    assert.match(ziweiTimingLine, /流夫本/u);
    assert.match(ziweiTimingLine, /流迁本/u);
    assert.doesNotMatch(ziweiTimingLine, /流禄[子丑寅卯辰巳午未申酉戌亥]\([^)]*流夫本/u);
  });

  test('Batch 1: fortune 奇门日家口径、物假释义、紫微生年忌及死门白虎避让', async () => {
    const ft = await calculate('fortune', {
      question: '今天工作签约、偏财和感情沟通整体注意什么？',
      currentTime: NOW,
      scope: 'daily',
      target: { year: 2026, month: 9, day: 26 },
      birth: { year: 1992, month: 3, day: 19, clock: { kind: 'exact', hour: 15, minute: 40, second: 0 }, timezone: 8 },
      gender: 'male',
      location: { longitude: 121.47, latitude: 31.23 },
    });
    assert.match(ft.prompt.text, /日家奇门·阴1局（节气三元日干支口径）/u);
    assert.doesNotMatch(ft.prompt.text, /物假[^。\n]*阴私谋密/u);
    assert.match(ft.prompt.text, /生年忌：/u);

    const data = ft.data as {
      qimenSummary?: { criticalAvoidDirections?: string[] };
      overview: { actionGuide: { luckyElements: { directions: string[] } } };
    };
    const criticalDirs = new Set(data.qimenSummary?.criticalAvoidDirections ?? []);
    const luckyDirs = data.overview.actionGuide.luckyElements.directions;
    for (const dir of luckyDirs) {
      assert.ok(!criticalDirs.has(dir), `开运方位「${dir}」不应与奇门死门/白虎位 [${[...criticalDirs].join(',')}] 冲突`);
    }
  });

  test('Batch 1: liuren 去除干空与寄宫虚支入刑冲，并 wired 天德/月德解救', async () => {
    const lr = await calculate('liuren', {
      question: '终面结束后能顺利收到正式 offer 并谈下期望薪资吗？',
      divinationTime: '2026-09-20T06:00:00Z',
      currentTime: NOW,
    });
    assert.doesNotMatch(lr.prompt.text, /干空:/u);
    assert.doesNotMatch(lr.prompt.text, /\(干空\/坐空发用\)/u);
    const netLine = lr.prompt.text.split('\n').find((l) => l.startsWith('课传地支合会刑冲：')) ?? '';
    assert.doesNotMatch(netLine, /日干寄宫/u);

    // 验证德神（天德/月德）临传或上神不空时触发德神解救
    const lrDe = await calculate('liuren', {
      question: '近期合作签约能否化险为夷顺利落地？',
      divinationTime: '2026-09-21T02:00:00Z',
      currentTime: NOW,
    });
    const hasDe = /德神解救：/u.test(lr.prompt.text) || /德神解救：/u.test(lrDe.prompt.text);
    assert.ok(hasDe, '天德或月德临传/上神不空时应输出德神解救提示');
  });

  test('Batch 1: wuyun-liuqi 不再出现司天直接生克在泉', async () => {
    for (const year of [2024, 2025, 2026]) {
      const wy = await calculate('wuyun-liuqi', {
        question: `${year}年五运六气特征及调养重点是什么？`,
        currentTime: '2026-12-09T04:00:00.000Z',
        wuyun: { year },
      });
      assert.doesNotMatch(wy.prompt.text, /司天[^；\n｜]*(?:相?生|相?克|偏克|反侮)[^；\n｜]*在泉/u);
      assert.match(wy.prompt.text, /司天主岁半前、在泉主岁半后（分司上下半年，各自与岁运论生克，互不直接论生克）/u);
    }
  });

  test('Batch 1: bazhai 修复出生地磁偏角、贴门框及真北翻转风险自相矛盾', async () => {
    const bz = await calculate('bazhai', {
      question: '这套住宅主卧、入户门与工位怎么按命卦调适布局？',
      person: { kind: 'gua', mingGua: '离' },
      house: { kind: 'measurement', reading: 'sit', degree: 192.5, northReference: 'true', uncertaintyDegrees: 1.5 },
    });
    assert.doesNotMatch(bz.prompt.text, /出生地磁偏角/u);
    assert.doesNotMatch(bz.prompt.text, /贴门框/u);
    assert.match(bz.prompt.text, /住宅所在地磁偏角/u);
    assert.match(bz.prompt.text, /未纠磁偏角前属高翻转风险（稳定仅指未纠偏读数本身/u);
  });

  test('Batch 1: almanac 13 时辰完整分区覆盖丑时，条件提示不混入明确限制', async () => {
    const al = await calculate('almanac', {
      question: '我们两位合伙人9月下旬哪天适合签约并启用新工作室？',
      topic: 'contract',
      startDate: '2026-09-22',
      endDate: '2026-09-29',
      participants: [
        { name: '吴总', gender: 'male', birth: { year: 1986, month: 5, day: 18, clock: { kind: 'exact', hour: 11, minute: 0, second: 0 }, timezone: 8 } },
        { name: '郑总', gender: 'female', birth: { year: 1993, month: 7, day: 24, clock: { kind: 'unknown' }, timezone: 8 } },
      ],
    });
    const avoidLine = al.prompt.text.split('\n').find((l) => l.includes('2026-09-28避：')) ?? '';
    assert.match(avoidLine, /丑时\(黄道·非办公时段\)/u);
    const all13Hours = ['早子时', '丑时', '寅时', '卯时', '辰时', '巳时', '午时', '未时', '申时', '酉时', '戌时', '亥时', '晚子时'];
    const pickSection = al.prompt.text.split('\n').find((l) => l.includes('2026-09-28(') && l.includes('吉时:')) ?? '';
    const avoid0928Segment = avoidLine.split('｜').find((s) => s.includes('2026-09-28避：')) ?? '';
    for (const hName of all13Hours) {
      assert.ok(pickSection.includes(hName) || avoid0928Segment.includes(hName), `2026-09-28 时辰分区遗漏 ${hName}`);
    }
    assert.doesNotMatch(al.prompt.text, /有明确限制\([^）]*合中带破/u);
  });

  test('Batch 1: xuankong 四七9紫禁添绿木、照神退气警示与2-5-8七星假打劫不误判破损', async () => {
    const xk = await calculate('xuankong', {
      question: '2009年建的八运写字楼卯山酉向，2026年九运公司办公室如何催财避煞？',
      construction: { year: 2009 },
      orientation: { kind: 'mountain', sitMountain: '卯' },
      flow: { kind: 'date', year: 2026, month: 9, day: 25 },
    });
    assert.doesNotMatch(xk.prompt.text, /四七金木相战兼当令9紫旺火[^\n]*宜极少量绿木/u);
    assert.match(xk.prompt.text, /本宫向星8在9运已属退气，待年星移宫后亦不宜强催动水/u);
    assert.doesNotMatch(xk.prompt.text, /七星假打劫[^\n]*格局破损忌强催/u);

    // 验证 2-5-8 七星假打劫在当运且无流五黄时不误杀
    const xk8In8 = await calculate('xuankong', {
      question: '2009年建的八运写字楼卯山酉向，2015年如何催财？',
      construction: { year: 2009 },
      orientation: { kind: 'mountain', sitMountain: '卯' },
      flow: { kind: 'year', year: 2015 },
    });
    assert.doesNotMatch(xk8In8.prompt.text, /七星假打劫[^\n]*格局破损忌强催/u);
  });
});

describe("calendar prompt scenarios", () => {
  const NOW = '2026-09-20T06:00:00.000Z';

  test('almanac：事项、参与人与可用时段', async () => {
    {
      const result = await calculate('almanac', {
        question: '我们两位合伙人9月下旬哪天适合签约并启用新工作室？',
        topic: 'contract',
        startDate: '2026-09-22',
        endDate: '2026-09-29',
        participants: [
          { name: '吴总', gender: 'male', birth: { year: 1986, month: 5, day: 18, clock: { kind: 'exact', hour: 11, minute: 0, second: 0 }, timezone: 8 } },
          { name: '郑总', gender: 'female', birth: { year: 1993, month: 7, day: 24, clock: { kind: 'unknown' }, timezone: 8 } },
        ],
      });
      assert.match(result.prompt.text, /启用|开业|签约/u);
      assert.match(result.prompt.text, /%\s*时段/u);
      assert.match(result.prompt.text, /开业启动/u);
      assert.doesNotMatch(result.prompt.text, /搬家入宅/u);
      assert.doesNotMatch(result.prompt.text, /吉时:[^\n]*寅时/u);
      assert.match(result.prompt.text, /2026-09-29（余事勿取/u);
      assert.match(result.prompt.text, /无全吉优选则直说不强凑/u);
      assert.doesNotMatch(result.prompt.text, /鸣吠/u);
      assert.match(result.prompt.text, /〔区间边界提示/u);
      assert.match(result.prompt.text, /截路空亡/u);
      assert.match(result.prompt.text, /候选日避时明细：/u);
      assert.doesNotMatch(result.prompt.text, /2026-09-28（[^）]*可用时辰：[^）]*未时/u);
      assert.doesNotMatch(result.prompt.text, /2026-09-25（[^）]*可用时辰：[^）]*巳时/u);
      assert.match(result.prompt.text, /二者互斥/u);
      assert.match(result.prompt.text, /次选 1 天（另应急兜底 1 天）/u);
      assert.match(result.prompt.text, /次选日期（1天）/u);
      assert.match(result.prompt.text, /应急兜底（1天/u);
      assert.match(result.prompt.text, /按真实候选时段毫秒占比/u);
    }

    {
      const result = await calculate('almanac', {
        question: '九月底哪天适合团队签约并正式入驻启用新工作室？',
        startDate: '2026-09-21',
        endDate: '2026-09-30',
        topic: 'contract',
        participants: [{ name: '合伙人', birth: { year: 1990, month: 8, day: 1, clock: { kind: 'unknown' }, timezone: 8 } }],
      });
      assert.match(result.prompt.text, /签约立券|开业启动|搬家入宅/u);
    }
  });

  test('bazhai：坐向候选与宅内用途', async () => {
    {
      const result = await calculate('bazhai', {
        question: '这套住宅主卧、入户门与工位怎么按命卦调理？',
        person: { kind: 'gua', mingGua: '离' },
        house: { kind: 'measurement', reading: 'sit', degree: 192.5, northReference: 'true', uncertaintyDegrees: 1.5 },
      });
      assert.match(result.prompt.text, /居家工位/u);
      assert.match(result.prompt.text, /凶星克宫伤宫/u);
      assert.match(result.prompt.text, /吉星生宫（养宫略泄：/u);
      assert.match(result.prompt.text, /命宅同卦（同属离卦），八方六亲归宫：/u);
      assert.match(result.prompt.text, /不作木泄论/u);
      assert.doesNotMatch(result.prompt.text, /不作木泄\/木克论/u);
      const stoveSegment = result.prompt.text.match(/灶座\([^\n]+/)?.[0] ?? '';
      assert.match(stoveSegment, /灶座\([^\n]*西南（六煞/u);
      assert.doesNotMatch(stoveSegment, /卫浴\/排污\(阴水\)可压 西北/u);
      assert.match(result.prompt.text, /未提供实测户型大门与各室落宫方位/u);
      assert.match(result.prompt.text, /宅内宫位五行|东（生气/u);
      assert.doesNotMatch(result.prompt.text, /场景聚焦（健康\/静养卧房/u);
      assert.doesNotMatch(result.prompt.text, /泌尿血液/u);
    }

    {
      const result = await calculate('bazhai', {
        question: '离命配离山离宅，门主灶与厨卫怎么安？',
        person: { kind: 'gua', mingGua: '离' },
        house: { kind: 'mountain', sitMountain: '午' },
      });
      assert.match(result.prompt.text, /命宅同卦（同属离卦）/u);
      assert.match(result.prompt.text, /灶座\(阳火避乾天门与兑金\)/u);
      assert.match(result.prompt.text, /卫浴\/排污\(阴水\)/u);
    }

    {
      const result = await calculate('bazhai', {
        question: '这套住宅主卧、入户门与工位怎么按命卦调适布局？',
        person: { kind: 'gua', mingGua: '离' },
        house: { kind: 'measurement', reading: 'sit', degree: 192.5, northReference: 'true', uncertaintyDegrees: 1.5 },
      });
      assert.match(result.prompt.text, /严禁替代建筑承重结构/u);
      assert.match(result.prompt.text, /主卧\/静室优选 北（延年/u);
      assert.match(result.prompt.text, /命宅同卦，人宅同吉方/u);
      assert.match(result.prompt.text, /存量房若(?:大门|入户门)/u);
      assert.match(result.prompt.text, /背靠坐山方位角，对应向首约/u);
      assert.match(result.prompt.text, /左辅木顺生本宫火/u);
      assert.match(result.prompt.text, /《八宅明镜》/u);
      assert.match(result.prompt.text, /磁北为准/u);
      assert.match(result.prompt.text, /未山坤宅·西四/u);
      assert.match(result.prompt.text, /全盘翻转/u);
    }
  });

  test('tarot：抉择牌位及元素联动', async () => {
    {
      const result = await calculate('tarot', {
        question: '现阶段是继续留任等晋升，还是年内跳槽去新团队？',
        currentTime: NOW,
        tarot: { spread: 'three', manualCards: [{ id: 1, reversed: false }, { id: 13, reversed: true }, { id: 21, reversed: false }] },
      });
      assert.match(result.prompt.text, /元素属/u);
      assert.match(result.prompt.text, /严禁为未抽牌(?:的另一)?选项脑补牌意/u);
      assert.match(result.prompt.text, /四元素|元素缺失|小阿卡纳/u);
      assert.doesNotMatch(result.prompt.text, /仅映射当前主线\/延续路径/u);
    }

    {
      const result = await calculate('tarot', {
        question: '现阶段是继续留任等晋升，还是年内跳槽去新团队？',
        currentTime: NOW,
        tarot: { spread: 'three', manualCards: [{ id: 13, reversed: true }, { id: 6, reversed: false }, { id: 19, reversed: false }] },
      });
      assert.match(result.prompt.text, /全大阿卡纳\(3\/3\)群聚/u);
      assert.match(result.prompt.text, /不抄录内部标签/u);
      assert.doesNotMatch(result.prompt.text, /单一默认情景直解/u);
      assert.match(result.prompt.text, /双侧元素相济/u);
    }

    {
      const result = await calculate('tarot', {
        question: '现阶段是继续留任等晋升，还是年内跳槽去新团队？',
        currentTime: NOW,
        tarot: { spread: 'three', manualCards: [{ id: 12, reversed: true }, { id: 6, reversed: false }, { id: 19, reversed: false }] },
      });
      assert.doesNotMatch(result.prompt.text, /无谓牺牲/u);
      assert.doesNotMatch(result.prompt.text, /增力（边位单侧呼应/u);
      assert.match(result.prompt.text, /西洋四元素尊贵规则/u);
      assert.doesNotMatch(result.prompt.text, /邻位增力但主牌逆位/u);
      assert.match(result.prompt.text, /冲突仲裁：/u);
    }
  });

  test('wuyun-liuqi：步气、胜复与调养边界', async () => {
    {
      const result = await calculate('wuyun-liuqi', {
        question: '2026丙午年五运六气特征及调养重点是什么？',
        wuyun: { year: 2026 },
      });
      assert.match(result.prompt.text, /主胜|客胜/u);
    }

    {
      const result = await calculate('wuyun-liuqi', {
        question: '丙午年全年运气与气候病机总览怎么看？',
        currentTime: '2026-12-09T04:00:00Z',
        wuyun: { year: 2026 },
      });
      assert.match(result.prompt.text, /问全年运气须综观五步六气全盘（勿偏执单一步位）；/u);
      assert.match(result.prompt.text, /寒包火/u);
      assert.doesNotMatch(result.prompt.text, /反克司天/u);
    }

    {
      const result = await calculate('wuyun-liuqi', {
        question: '2026丙午年五运六气特征及调养重点是什么？',
        currentTime: '2026-12-09T04:00:00.000Z',
        wuyun: { year: 2026 },
      });
      assert.match(result.prompt.text, /二火并临/u);
      assert.match(result.prompt.text, /二火同气顺亢步位（非不相得，惟防暑热亢盛）：/u);
      assert.match(result.prompt.text, /问全年运气须综观五步六气全盘（勿偏执单一步位）；/u);
      assert.doesNotMatch(result.prompt.text, /问全年时须综观六步）：[^\n]*终之气/u);
      assert.doesNotMatch(result.prompt.text, /南北政：/u);
      assert.doesNotMatch(result.prompt.text, /胜复之气/u);
      assert.match(result.prompt.text, /二火同气顺亢步位/u);
      assert.match(result.prompt.text, /依定气交节按古典步距推算/u);
      assert.match(result.prompt.text, /至终之气（小雪后）寒水叠燥金方构“寒燥叠加”/u);
      assert.match(result.prompt.text, /中原\/北半球温带节气气候/u);
      assert.match(result.prompt.text, /燥金乘克肝木/u);
      assert.match(result.prompt.text, /四运客太宫土/u);
      assert.equal(result.prompt.text.match(/中原\/北半球温带节气气候/gu)?.length, 1);
      assert.match(result.prompt.text, /《素问》古典气候病候文献/u);
      assert.match(result.prompt.text, /严禁套用运气文字延误诊治/u);
      assert.match(result.prompt.text, /初之气双寒偏重、三之气二火并临暑热极亢，须分气辨寒热/u);
      assert.match(result.prompt.text, /《运气要诀》以主定客推演/u);
    }
  });

  test('xuankong：宫位吉凶与运盘制衡', async () => {
    {
      const result = await calculate('xuankong', {
        question: '2009年建的八运写字楼卯山酉向，2026年九运公司办公室如何催财避煞？',
        construction: { year: 2009 },
        orientation: { kind: 'mountain', sitMountain: '卯' },
        flow: { kind: 'date', year: 2026, month: 9, day: 25 },
      });
      assert.match(result.prompt.text, /飞星|九运/u);
      assert.doesNotMatch(result.prompt.text, /余可用吉宫[^\n]*东震宫/u);
      const goodLine = result.prompt.text.split('\n').find((l) => l.includes('旺生吉位：')) ?? '';
      assert.doesNotMatch(goodLine, /东北艮宫/u);
      assert.match(result.prompt.text, /旺星带煞位（须先化煞，勿作纯吉）：[^\n]*东北艮宫/u);
      assert.doesNotMatch(result.prompt.text, /已熔断忌催/u);
      assert.match(result.prompt.text, /年3三碧是非临/u);
      assert.doesNotMatch(result.prompt.text, /白玉/u);
      assert.match(result.prompt.text, /太岁叠年5黄/u);
      assert.match(result.prompt.text, /三八木克土/u);
      assert.match(result.prompt.text, /兼三煞丑位忌动土/u);
      assert.doesNotMatch(result.prompt.text, /泄木和金/u);
      assert.doesNotMatch(result.prompt.text, /重金/u);
      assert.match(result.prompt.text, /受限带煞财位/u);
      assert.match(result.prompt.text, /二七合火/u);
      assert.match(result.prompt.text, /四七金木相战/u);
      assert.doesNotMatch(result.prompt.text, /三七穿途|七三穿途/u);
      assert.match(result.prompt.text, /二黑病符土煞/u);
      assert.match(result.prompt.text, /尚未入囚/u);
      assert.doesNotMatch(result.prompt.text, /西兑宫[^\n]*带五黄\/二黑土煞/u);
      assert.doesNotMatch(result.prompt.text, /西北乾宫（[^）]*带五黄\/二黑土煞/u);
      assert.doesNotMatch(result.prompt.text, /仅限【西兑宫】[^\n]*或以静水\/黑蓝通关/u);
      assert.doesNotMatch(result.prompt.text, /公司大门\/前台纳气优选/u);
      assert.match(result.prompt.text, /纳气受煞暂缓口/u);
      assert.match(result.prompt.text, /严忌见水扑当令9紫火/u);
      assert.match(result.prompt.text, /叠三八木克土，暂忌见水生木助克/u);
      assert.match(result.prompt.text, /先天离火生助五黄/u);
      assert.doesNotMatch(result.prompt.text, /屋顶重修/u);
    }

    {
      const result = await calculate('xuankong', {
        question: '八运旧宅在2026九运办公怎么看财位与吉凶？',
        construction: { year: 2010, month: 6, day: 1 },
        orientation: { kind: 'mountain', sitMountain: '子' },
        flow: { kind: 'year', year: 2026 },
      });
      assert.match(result.prompt.text, /年8\(八白退气\)/u);
    }
  });
});
