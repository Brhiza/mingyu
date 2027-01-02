import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { calculate, reprompt } from '../../src/core';
import { createServer } from '../../src/mcp';
import { calculateBaziIndependentData } from '../../src/systems/bazi';
import worker from '../../src/worker';
import { loadCharacterDictionary, lookupCharacters, searchCharacters } from '../../src/systems/characters';
import {
  evaluatePhoneticsAndForm,
  extractNamingDefinition,
  COMPOUND_SURNAMES,
  evaluateStrokeScore,
  splitSurname,
  getSurnameReading,
} from '../../src/systems/naming-foundation';
import { analyzeChineseNameRelations } from '../../src/systems/chinese-name';
import { evaluateNamingHomophonePenalty, chineseNaming } from '../../src/systems/chinese-naming';
import { analyzeMagneticChainRelations, numberEnergy, numberEnergyPair } from '../../src/systems/number-energy';
import surnameReadings from '../../src/data/characters/surname-readings.json';
import { browserCharacterShard, type RawCharacterIndex } from '../../src/data/loaders/character-data';
import { verifyCharacterData } from '../../scripts/check-character-data.mjs';
import { getDivinationTime } from '../../src/systems/calendar';
import { trueSolarTime } from '../../src/systems/astronomy/true-solar';
import { createTimezoneOffsetReader, getCivilDateTimeAtFixedOffset } from '../../src/systems/shared/civil-time';
import { calculateBaziPillars } from '../../src/systems/bazi/pillars';

describe("chinese naming", () => {
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const question = '如何理解这个名字？';

  test('出生精确时复用八字条件模型，未知时辰保留各候选及共同与条件方向', async () => {
    const births = [
      ...[{ kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, { kind: 'unknown' as const }, { kind: 'shichen' as const, index: 8 }].map((clock) => ({ year: 1990, month: 5, day: 15, clock, timezone: 8 })),
      { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 11, minute: 22, second: 33 }, timeZoneId: 'America/New_York', timeStandard: 'true-solar' as const, longitude: -74 },
      { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' as const }, timeZoneId: 'America/New_York', timeStandard: 'true-solar' as const, longitude: -74 },
    ];
    for (const birth of births) {
      const direct = await calculateBaziIndependentData({ birth });
      const result = await calculate('chinese-name', { fullName: '张知远', birth, question });
      const context = result.data.birthContext!;
      const original = direct.chart ? [direct.chart] : direct.unknown!.segments;
      assert.equal(context.segments.length, original.length);
      for (const [index, segment] of context.segments.entries()) {
        assert.deepEqual(segment.pillars, ['year', 'month', 'day', 'hour'].map((key) => original[index].pillars[key as 'year' | 'month' | 'day' | 'hour'].ganZhi));
        assert.deepEqual(segment.favorable, original[index].usefulBaseline.favorable);
      }
      const stable = context.segments[0].favorable.filter((item) => context.segments.every((segment) => segment.favorable.includes(item)));
      const conditional = [...new Set(context.segments.flatMap((segment) => segment.favorable))].filter((item) => !stable.includes(item));
      assert.deepEqual(context.stableFavorable, stable); assert.deepEqual(context.conditionalFavorable, conditional);
      if (birth.timeStandard === 'true-solar') assert.match(result.prompt.text, /真太阳时/);
      const generated = await calculate('chinese-naming', { surname: '张', birth, limit: 3, question });
      assert.deepEqual(generated.data.birthContext, context);
      const bad = plain(result); bad.data.birthContext!.segments[0].pillars[0] = '伪造';
      await assert.rejects(() => reprompt({ method: 'chinese-name', result: bad, question }), /不一致/);
    }
  });

  test('原结果追问可变更范围，篡改姓名、数理和出生证据均被拒绝', async () => {
    for (const [method, input, subtopicId] of [
      ['chinese-name', { fullName: '欧阳知远', surnameLength: 2 }, 'name-analysis'],
      ['chinese-naming', { surname: '张', limit: 3, generationCharacter: '知' }, 'naming'],
    ] as const) {
      const result = await calculate(method, { ...input, question, prompt: { topicId: 'general', subtopicId, scope: 'natal' } });
      const original = plain(result), same = await reprompt({ method, result: original, question });
      assert.equal(same.prompt.text, result.prompt.text);
      const next = await reprompt({ method, result: original, question: '考虑日常使用', prompt: { topicId: 'general', subtopicId, scope: 'event' } });
      assert.match(next.prompt.text, /当前事项/);
      assert.match(next.prompt.text, /考虑日常使用/);
      const bad = plain(result);
      if (method === 'chinese-name') (bad.data as any).analysis.rawGrids.tian++;
      else (bad.data as any).candidates[0].fullName = '伪造';
      await assert.rejects(() => reprompt({ method, result: bad, question }), /不一致/);
      await assert.rejects(() => reprompt({ method, result: original, question, prompt: { scope: 'invalid' } }));
    }
  });

  test('多候选提示词共享重复用字资料，仍逐名保留五格与三才', async () => {
    const result = await calculate('chinese-naming', { surname: '张', limit: 50, question });
    assert.equal(result.data.candidates.length, 50);
    assert.ok(result.prompt.text.length < 30000);
    assert.equal((result.prompt.text.match(/姓字「张」/g) ?? []).length, 1);
    for (const candidate of result.data.candidates) {
      assert.ok(result.prompt.text.includes(`姓名：${candidate.fullName}`));
      assert.ok(result.prompt.text.includes(`三才：${candidate.analysis.sancaiEvidence.combo}`));
      for (const grid of candidate.analysis.gridDerivations) assert.ok(result.prompt.text.includes(`${grid.name}${grid.value}`));
    }
  });

  test('HTTP 与 MCP 使用相同姓名分析、起名和追问', async () => {
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'chinese-name,chinese-naming' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);
    const [ct, st] = InMemoryTransport.createLinkedPair(), server = createServer(['chinese-name', 'chinese-naming']), client = new Client({ name: 'naming-test', version: '1' });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      for (const [method, input] of [['chinese-name', { fullName: '张知远', question }], ['chinese-naming', { surname: '张', limit: 3, question }]] as const) {
        const response = await send('/api/calculate', { method, input }); assert.equal(response.status, 200);
        const result = await response.json();
        assert.equal((await send('/api/prompt', { method, result, question: '追问' })).status, 200);
        const mcp = await client.callTool({ name: method, arguments: input });
        assert.deepEqual(mcp.structuredContent?.data, result.data);
        const reply = await client.callTool({ name: 'reprompt', arguments: { method, result: mcp.structuredContent, question: '追问' } });
        assert.equal(reply.isError, undefined);
      }
    } finally { await client.close(); await server.close(); }
  });
  test('姓名和起名的字形、辈分与避讳条件明确', async () => {
    await assert.rejects(() => calculate('chinese-name', { fullName: '张頔', question }), /未收录/);
    await assert.rejects(() => calculate('chinese-name', { fullName: '张A', question }), /汉字/);
    await assert.rejects(() => calculate('chinese-name', { fullName: '欧阳', surnameLength: 2, question }), /姓名需/);
    const result = await calculate('chinese-naming', { surname: '单于', gender: 'female', generationCharacter: '思', generationPosition: 'second', preferredCharacters: '安寧', forbiddenCharacters: '宁', limit: 10, question });
    assert.ok(result.data.candidates.length > 0);
    assert.ok(result.data.candidates.every((item) => item.givenName.endsWith('思') && !/[宁寧]/.test(item.givenName)));
    assert.match(result.prompt.text, /避讳字形[\s\S]*宁、寧/);
    await assert.rejects(() => calculate('chinese-naming', { surname: '张', generationCharacter: '宁', forbiddenCharacters: '寧', question }));
    const missing = await calculate('chinese-naming', { surname: '张', preferredCharacters: '頔安', limit: 3, question });
    assert.deepEqual(missing.data.unavailablePreferredCharacters, ['頔']);
  });

  test('姓名分析使用独立字头的笔画并保留王姓四画', async () => {
    for (const [fullName, tian, zong] of [
      ['王安', 5, 10], ['曹安', 12, 17], ['岳安', 9, 14], ['朴安', 7, 12],
      ['万安', 4, 9], ['萬安', 16, 21], ['蘇安', 23, 28],
    ] as const) {
      const { data } = await calculate('chinese-name', { question: '核对五格', fullName });
      assert.equal(data.analysis.rawGrids.tian, tian, fullName);
      assert.equal(data.analysis.rawGrids.zong, zong, fullName);
    }
    const { data } = await calculate('chinese-naming', { question: '起名', surname: '蘇', limit: 1 });
    assert.equal(data.candidates[0].analysis.rawGrids.tian, 23);
  });

  test('字库按字头返回笔画、部首和原文，範可筛选并带释义', async () => {
    const { characters } = await lookupCharacters('王曹珉璇狍肷岳嶽朴樸万萬苏蘇簡標親範', true);
    assert.deepEqual(characters.map(({ detail }) => detail?.kangxiStrokes),
      [4, 11, 10, 16, 9, 10, 8, 17, 6, 16, 3, 15, 22, 22, 18, 15, 16, 15]);
    const byChar = Object.fromEntries(characters.map(({ char, detail }) => [char, detail]));
    assert.equal(byChar.苏?.traditional, '蘇');
    for (const [char, volume, section] of [
      ['朴', '辰集中', '木字部'], ['樸', '辰集中', '木字部'],
      ['万', '子集上', '一字部'], ['萬', '申集上', '艸字部'], ['蘇', '申集上', '艸字部'],
      ['簡', '未集上', '竹字部'], ['標', '辰集中', '木字部'],
      ['親', '酉集上', '見字部'], ['範', '未集上', '竹字部'],
    ] as const) {
      const detail = byChar[char];
      assert.equal(detail?.kangxiVolume, volume, char);
      assert.equal(detail.kangxiSection, section, char);
      assert.ok(detail.kangxiText?.startsWith(`【${volume}】【${section}】 ${char} `), char);
      assert.ok(detail.definition, char);
    }
    assert.doesNotMatch(byChar.万?.kangxiText ?? '', /\n（萬）/);
    assert.equal(byChar.親?.radical, '见');
    const dictionary = await loadCharacterDictionary();
    assert.equal(dictionary.recordId('範'), 9850);
    assert.deepEqual(new Set(dictionary.searchOrder), new Set(Object.values(dictionary.glyphs)));
    const { items } = await searchCharacters({ strokes: 15, radical: '竹', pinyin: 'fan', commonOnly: false });
    assert.ok(items.some((detail) => detail.char === '範' && detail.definition));
  });

  test('姓名分析与起名按范、範和蘢的准确字头取康熙笔画', async () => {
    const question = '按康熙笔画核对五格';
    for (const [fullName, rawGrids] of [
      ['范冰冰', { tian: 12, ren: 17, di: 12, wai: 7, zong: 23 }],
      ['範冰冰', { tian: 16, ren: 21, di: 12, wai: 7, zong: 27 }],
      ['李蘢', { tian: 8, ren: 30, di: 24, wai: 2, zong: 30 }],
    ] as const) {
      const { data } = await calculate('chinese-name', { question, fullName });
      assert.deepEqual(data.analysis.rawGrids, rawGrids);
    }
    const { data } = await calculate('chinese-naming', { question, surname: '范', limit: 1 });
    assert.equal(data.candidates[0].analysis.rawGrids.tian, 12);
  });

  test('手动五行覆盖八字喜用，用字与人格总格采用同一口径', async () => {
    const input = {
      question: '名字用字是否补益喜用？', fullName: '李清海',
      birth: { year: 1990, month: 7, day: 12, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } },
    } as const;
    const automatic = await calculate('chinese-name', input);
    assert.match(automatic.prompt.text, /名字补益喜用：清（水）、海（水）/);
    const manual = await calculate('chinese-name', { ...input, preferredElements: ['木'] });
    assert.equal(manual.data.preference.source, '用户指定');
    assert.deepEqual(manual.data.analysis.preferredElements, ['木']);
    assert.deepEqual(manual.data.analysis.elementMatches, []);
    assert.match(manual.prompt.text, /指定五行木：名字命中无/);
    assert.match(manual.prompt.text, /出生用神复核（水：喜）/);
    assert.doesNotMatch(manual.prompt.text, /(?:人|总)格水合喜用/);
  });

  test('evaluatePhoneticsAndForm 确定性检出双声、叠韵、三连上声、全平及繁简笔画跨度', () => {
    const flat = evaluatePhoneticsAndForm([
      { char: '林', pinyin: 'lín', kangxiStrokes: 8, simplifiedStrokes: 8 },
      { char: '岚', pinyin: 'lán', kangxiStrokes: 12, simplifiedStrokes: 7 },
    ]);
    assert.deepEqual(flat.alliterationPairs, ['林岚(l)']);
    assert.equal(flat.allFlat, true);
    assert.ok(flat.soundWarnings.includes('全平偏直'));

    // 张景清: zhāng jǐng qīng -> 景清 叠韵 (ing)
    const rhymeCase = evaluatePhoneticsAndForm([
      { char: '张', pinyin: 'zhāng', kangxiStrokes: 11, simplifiedStrokes: 7 },
      { char: '景', pinyin: 'jǐng', kangxiStrokes: 12, simplifiedStrokes: 12 },
      { char: '清', pinyin: 'qīng', kangxiStrokes: 12, simplifiedStrokes: 11 },
    ]);
    assert.deepEqual(rhymeCase.rhymePairs, ['景清(ing)']);
    assert.equal(rhymeCase.simplifiedTotal, 30);

    // 李敏朗: lǐ mǐn lǎng -> 三连上声 + 全仄
    const thirdToneCase = evaluatePhoneticsAndForm([
      { char: '李', pinyin: 'lǐ', kangxiStrokes: 7, simplifiedStrokes: 7 },
      { char: '敏', pinyin: 'mǐn', kangxiStrokes: 11, simplifiedStrokes: 11 },
      { char: '朗', pinyin: 'lǎng', kangxiStrokes: 11, simplifiedStrokes: 10 },
    ]);
    assert.equal(thirdToneCase.allOblique, true);
    assert.equal(thirdToneCase.threeThirdTones, true);
    assert.ok(thirdToneCase.soundWarnings.includes('三连上声变调拗口'));

    // 丁鑫耀: dīng xīn yào -> 简笔 2 + 24 + 20 含高笔画与跨度 >= 10
    const hardStrokeCase = evaluatePhoneticsAndForm([
      { char: '丁', pinyin: 'dīng', kangxiStrokes: 2, simplifiedStrokes: 2 },
      { char: '鑫', pinyin: 'xīn', kangxiStrokes: 24, simplifiedStrokes: 24 },
      { char: '耀', pinyin: 'yào', kangxiStrokes: 20, simplifiedStrokes: 20 },
    ]);
    assert.equal(hardStrokeCase.simplifiedTotal, 46);
    assert.equal(hardStrokeCase.simplifiedSpan, 22);
    assert.deepEqual(hardStrokeCase.hardChars, ['鑫(24画)', '耀(20画)']);
  });

  test('extractNamingDefinition 智能提取现代吉祥实义且绝不截断半句成语', async () => {
    const { characters } = await lookupCharacters('云张清景书瑞溪轩', true);
    const defs = Object.fromEntries(characters.map((c) => [
      c.char,
      extractNamingDefinition(c.detail?.definition, c.char === '张'),
    ]));
    for (const [char, def] of Object.entries(defs)) {
      assert.ok(def.length > 0 && def !== '待考', char);
      assert.equal(def.includes('…'), false, `${char} 不应出现截断省略号: ${def}`);
    }
    assert.match(defs['云']!, /水气/);
    assert.doesNotMatch(defs['云']!, /人云亦云|文言助词/);
    assert.match(defs['张']!, /开，展开/);
    assert.doesNotMatch(defs['张']!, /纲举目$/);
    assert.match(defs['清']!, /纯净透明/);
    assert.doesNotMatch(defs['清']!, /冷清/);
    assert.doesNotMatch(defs['轩']!, /ｃ．/);
  });

  test('Wave 5 十项引擎扫尾审计修复（反推/姓名/汉字/周易/塔罗/雷诺曼/数字/灵签/诸葛）', async () => {
    // 1. bazi-reverse：公元 1 年跨年候选仍可检出；夏令时仅标注重叠段；补充【任务】与子时换日边界提示
    const revRes: any = await calculate('bazi-reverse', {
      question: '看看有哪些时间段符合',
      pillars: { year: '甲子', month: '丙寅', day: '甲子', hour: '甲子' },
      startYear: 1984,
      endYear: 1984,
    });
    assert.match(revRes.prompt.text, /【四柱反推】/);
    assert.match(revRes.prompt.text, /00:00 换日/);

    // 2. 姓名与起名：保护 ü 两点不被 NFD 误吞（lǚ vs lù 不算近音冲突）；preferredElements 覆盖不自相矛盾
    assert.equal(evaluateNamingHomophonePenalty('lǚ', 'lù'), 0);
    assert.equal(evaluateNamingHomophonePenalty('lǚ', 'lǜ'), -30);

    const mockAnalysis: any = {
      sancaiEvidence: { combo: '木火土', relations: [{ relation: '生', explanation: '顺' }, { relation: '生', explanation: '顺' }] },
      grids: {
        tian: { level: '吉', wuxing: '木' },
        ren: { level: '吉', wuxing: '木' },
        di: { level: '吉', wuxing: '火' },
        wai: { level: '吉', wuxing: '火' },
        zong: { level: '吉', wuxing: '火' },
      },
      chars: [
        { char: '吕', isSurname: true, pinyin: 'lǚ', kangxiStrokes: 7, structure: '上下' },
        { char: '路', isSurname: false, pinyin: 'lù', kangxiStrokes: 13, structure: '左右', wuxing: '木' },
      ],
    };
    const nameRel = analyzeChineseNameRelations(
      mockAnalysis,
      { stable: ['木'], conditional: [], source: '手动指定喜用五行' } as any,
      {
        segments: [{ unfavorable: ['木'], usefulGod: { unfavorable: ['木'] } }],
        stableUsefulGod: ['火'],
      } as any,
    );
    assert.equal(nameRel.homophones.length, 0);
    assert.equal(nameRel.charFavorableHits.some((s) => s.includes('路（木）')), true);
    assert.equal(nameRel.charAvoidHits.length, 0);

    // 3. character-query：分页摘要明确提示未载入康熙字典原文
    const cqPage: any = await calculate('character-query', {
      question: '查火行常用字',
      query: { kind: 'search', wuxing: '火', limit: 3 },
    });
    assert.match(cqPage.prompt.text, /未载入《康熙字典》原文。/);
    assert.doesNotMatch(cqPage.prompt.text, /未载入.*部首结构/);
    assert.equal(cqPage.data.result.items.length, 3);
    for (const item of cqPage.data.result.items) {
      assert.ok(cqPage.prompt.text.includes(`康熙${item.kangxiStrokes}画，火，部首${item.radical ?? '待考'}，结构${item.structure ?? '待考'}`));
      assert.ok(!('kangxiText' in item));
    }

    // 4. zhouyi：search 分页显式展示省略与分页截断声明，禁止补造传注原文
    const zySearch: any = await calculate('zhouyi', {
      question: '检索元亨出现的卦',
      query: { kind: 'search', text: '元亨', limit: 3 },
    });
    assert.match(zySearch.prompt.text, /分页摘要|未展开/);
    assert.match(zySearch.prompt.text, /不得据此断言《周易》全文仅此几处/);

    // 5. tarot：仅 22 张大阿卡纳与单牌阵不输出过拟合占比主导结论
    const tarotMajorOnly: any = await calculate('tarot', {
      question: '看看近期方向',
      currentTime: '2026-06-15T12:00:00+08:00',
      tarot: { spread: 'single', deckScope: 'major', manualCards: [{ id: 1, reversed: false }] },
    });
    assert.match(tarotMajorOnly.prompt.text, /22 张大阿卡纳牌组/);
    assert.equal(tarotMajorOnly.prompt.text.includes('宏观阶段转折与核心课题占主导'), false);

    // 6. lenormand：decision 牌阵对称涵盖 当前处境->选择B（与 选择A 对称），不连接 A走向->B
    const lenDecision: any = await calculate('lenormand', {
      question: 'A 还是 B 更好？',
      currentTime: '2026-06-15T12:00:00+08:00',
      lenormand: { spread: 'decision', manualCardIds: [1, 2, 3, 4, 5, 6] },
    });
    assert.ok(lenDecision.data.combinations.some((c: any) => c.position1 === '当前处境' && c.position2 === '选择A'));
    assert.ok(lenDecision.data.combinations.some((c: any) => c.position1 === '当前处境' && c.position2 === '选择B'));
    assert.equal(lenDecision.data.combinations.some((c: any) => c.position1 === '选择A走向' && c.position2 === '选择B'), false);

    // 7. number-energy：识别 0 隐藏削弱、考验段后接伏位，并严禁恐吓宿命断言
    const numRes: any = await calculate('number-energy', {
      question: '分析 13912071222 号码',
      purpose: 'phone',
      value: '13912071222',
    });
    const rel = analyzeMagneticChainRelations(numRes.data);
    assert.ok(rel.remedyLinks.some((l) => l.pattern === '绝命→天医' && l.effect.includes('含 0 隐藏')));
    assert.ok(rel.unrescuedRiskSegments.some((seg) => seg.stars.includes('绝命') && !seg.stars.includes('伏位') && seg.tailReason === '后接伏位（守成），无助益星直接衔接'));
    assert.match(numRes.prompt.text, /严禁将“绝命、五鬼、六煞、祸害”及数理“凶\/大凶”字面恐吓化或宿命化/);

    // 8. ssgw & zhuge：铜钱空格兼容、带【局势要点】、close includeClassics 不泄传统取象，ssgw 禁编典故
    const ssgwRes: any = await calculate('ssgw', {
      question: '求问一事',
      currentTime: '2026-06-15T12:00:00+08:00',
      ssgw: { method: 'manual', number: 12 },
    });
    assert.match(ssgwRes.prompt.text, /严禁编造.*历史典故/);

    const zhugeCoins: any = await calculate('zhuge', {
      question: '五枚铜钱看看节奏',
      currentTime: '2026-06-15T12:00:00+08:00',
      zhuge: { method: 'coins', pattern: '正反正反正' },
      prompt: { includeClassics: false },
    });
    assert.match(zhugeCoins.prompt.text, /【局势要点】/);
    assert.equal(zhugeCoins.prompt.text.includes('【传统取象资料】'), false);
    assert.match(zhugeCoins.prompt.text, /严禁编造.*历史典故/);
  });

  describe('naming expansion', () => {
    const question = '请说明姓名结构与用字参考。';
    const CURATED_POOL_CHARS = new Set([
      ...'宇宸泽轩睿浩博彦辰昊铭骏承远航嘉瑞景安宁朗修文哲谦毅恒翊晨旭恺峻川源柏森楷钧锦熙煜昭曜清和弘允卓凡',
      ...'宁悦欣妍涵瑶琪琳玥璇诗雅舒婉晴萱芷若依然语桐清欢知夏念安嘉怡可馨慧敏灵韵昭月星澜雪柔梦竹云舒锦书沐瑾',
      ...'安宁嘉瑞清和知远明轩景行言希思齐书言亦辰予墨乐川星野云舟望舒怀瑾若水之恒以沫允和卓然修远闻溪',
    ]);

    test('百家姓多音姓氏保留原有条目并扩充常见特殊读音', async () => {
      const readings = surnameReadings as Record<string, string>;
      const expected: Record<string, string> = {
        万: 'wàn', 俟: 'sì', 乐: 'yuè', 单: 'shàn', 解: 'xiè', 曾: 'zēng',
        仇: 'qiú', 朴: 'pú、piáo', 柏: 'bó、bǎi', 查: 'zhā', 区: 'ōu', 翟: 'zhái',
        盖: 'gě', 种: 'chóng', 繁: 'pó', 华: 'huà', 燕: 'yān', 员: 'yùn',
        折: 'shé', 任: 'rén', 过: 'guō', 都: 'dū', 句: 'gōu', 黑: 'hè',
        祭: 'zhài', 洗: 'xiǎn', 冼: 'xiǎn', 秘: 'bì', 缪: 'miào', 盛: 'shèng',
        宿: 'sù', 谌: 'shèn、chén',
      };
      for (const [char, reading] of Object.entries(expected)) {
        assert.equal(readings[char], reading, `姓氏「${char}」读音应为 ${reading}`);
      }

      for (const [fullName, expectedReading] of [
        ['盖安', 'gě'],
        ['种明', 'chóng'],
        ['繁清', 'pó'],
        ['冼悦', 'xiǎn'],
        ['缪知', 'miào'],
        ['谌远', 'shèn、chén'],
      ] as const) {
        const result = await calculate('chinese-name', { fullName, question });
        const surnameChar = result.data.analysis.chars[0] as { surnameReading?: string };
        assert.equal(surnameChar.surnameReading, expectedReading);
      }
    });

    test('常见复姓列表完整且支持自动拆分与读音标注', async () => {
      const required = [
        '欧阳', '太史', '端木', '上官', '司马', '东方', '独孤', '南宫', '万俟', '闻人',
        '夏侯', '诸葛', '尉迟', '公羊', '赫连', '澹台', '皇甫', '宗政', '濮阳', '公冶',
        '太叔', '申屠', '公孙', '慕容', '仲孙', '钟离', '长孙', '宇文', '司徒', '鲜于',
        '司空', '闾丘', '子车', '亓官', '司寇', '巫马', '公西', '颛孙', '壤驷', '公良',
        '漆雕', '乐正', '宰父', '谷梁', '拓跋', '夹谷', '轩辕', '令狐', '段干', '百里',
        '呼延', '东郭', '南门', '羊舌', '微生', '公户', '公玉', '公仪', '梁丘', '公仲',
        '公上', '公门', '公山', '公坚', '左丘', '公伯', '西门', '公祖', '第五', '公乘',
        '贯丘', '公皙', '南荣', '东里', '东宫', '仲长', '子书', '子桑', '即墨', '达奚',
        '褚师', '单于',
      ];
      for (const surname of required) {
        assert.ok(COMPOUND_SURNAMES.includes(surname), `缺少复姓：${surname}`);
      }

      assert.deepEqual(splitSurname('诸葛亮'), {
        chars: ['诸', '葛', '亮'], surnameLength: 2, surname: '诸葛', given: '亮',
      });
      assert.deepEqual(splitSurname('歐陽修'), {
        chars: ['歐', '陽', '修'], surnameLength: 2, surname: '歐陽', given: '修',
      });
      assert.deepEqual(splitSurname('欧阳'), {
        chars: ['欧', '阳'], surnameLength: 1, surname: '欧', given: '阳',
      });

      for (const [fullName, surname, given, readings] of [
        ['尉迟恭', '尉迟', '恭', ['yù', 'chí']],
        ['万俟明', '万俟', '明', ['mò', 'qí']],
        ['单于安', '单于', '安', ['chán', 'yú']],
        ['长孙宁', '长孙', '宁', ['zhǎng', 'sūn']],
        ['乐正清', '乐正', '清', ['yuè', 'zhèng']],
      ] as const) {
        const result = await calculate('chinese-name', { fullName, question });
        assert.equal(result.data.analysis.surname, surname);
        assert.equal(result.data.analysis.given, given);
        assert.equal((result.data.analysis.chars[0] as { surnameReading?: string }).surnameReading, readings[0]);
        assert.equal((result.data.analysis.chars[1] as { surnameReading?: string }).surnameReading, readings[1]);
      }
    });

    test('全库起名筛选引擎结合五行、三才五格吉数与性别结构动态选字', async () => {
      const maleResult = await calculate('chinese-naming', {
        surname: '李',
        gender: 'male',
        preferredElements: ['木', '火'],
        limit: 15,
        question,
      });

      assert.equal(maleResult.data.candidates.length, 15);
      const nonCurated = maleResult.data.selectedCharacters.filter((char) => !CURATED_POOL_CHARS.has(char));
      assert.ok(nonCurated.length > 0, '候选字池应包含从全库动态筛选出的非小字池汉字');

      for (const candidate of maleResult.data.candidates) {
        const chars = [...candidate.givenName];
        assert.equal(chars.length, 2);
        assert.notEqual(chars[0], chars[1]);
        assert.ok(candidate.analysis.elementMatches.length > 0, `候选「${candidate.fullName}」应匹配偏好五行`);
        const surnameStrokes = candidate.analysis.chars.filter((c) => c.isSurname).map((c) => c.kangxiStrokes);
        const givenStrokes = candidate.analysis.chars.filter((c) => !c.isSurname).map((c) => c.kangxiStrokes);
        assert.ok(evaluateStrokeScore(surnameStrokes, givenStrokes) > 0, `候选「${candidate.fullName}」三才五格综合分应为正值`);
      }

      const compoundFemale = await calculate('chinese-naming', {
        surname: '欧阳',
        gender: 'female',
        preferredElements: ['水'],
        limit: 10,
        question,
      });
      assert.equal(compoundFemale.data.candidates.length, 10);
      assert.ok(compoundFemale.data.candidates.every((item) => item.fullName.startsWith('欧阳') && item.analysis.elementMatches.length > 0));
    });
  });
});

describe("character query", () => {
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));
  const question = '如何理解这些字？';

  test('浏览器字库分片合并并发请求，失败后可重试', async () => {
    const original = globalThis.fetch;
    let requests = 0;
    try {
      globalThis.fetch = async () => { requests++; return new Response(JSON.stringify({ 1: '资料' }), { headers: { 'content-type': 'application/json' } }); };
      const [a, b] = await Promise.all([browserCharacterShard('definitions', 29), browserCharacterShard('definitions', 29)]);
      assert.deepEqual(a, b); assert.equal(requests, 1);
      globalThis.fetch = async () => { requests++; return requests === 2 ? new Response('missing', { status: 404 }) : Response.json({ 1: null }); };
      await assert.rejects(() => browserCharacterShard('references', 29), /字库资源缺失/);
      await browserCharacterShard('references', 29);
      assert.equal(requests, 3);
    } finally { globalThis.fetch = original; }
  });

  test('原资料可追问，修改笔画或原文后拒绝复用', async () => {
    for (const query of [{ kind: 'text', text: '复複髮𠮷' }, { kind: 'text', text: '知远', includeReferences: false }, { kind: 'search', pinyin: 'an', limit: 3 }] as const) {
      const result = await calculate('character-query', { question, query });
      const saved = plain(result), next = await reprompt({ method: 'character-query', result: saved, question: '如何搭配？' });
      assert.match(next.prompt.text, /如何搭配/);
      if ('characters' in saved.data.result) {
        const entry = saved.data.result.characters.find((item: any) => item.detail);
        entry.detail.kangxiStrokes = 100;
      } else saved.data.result.items[0].definition = '伪造';
      await assert.rejects(() => reprompt({ method: 'character-query', result: saved, question }), /不一致/);
    }
    for (const query of [{ kind: 'text', text: '你好A' }, { kind: 'text', text: '一'.repeat(21) }, { kind: 'search', limit: 101 }]) {
      await assert.rejects(() => calculate('character-query', { question, query }));
    }
  });

  test('HTTP 与 MCP 返回同一查询及追问', async () => {
    const input = { query: { kind: 'text', text: '知远' }, question, currentTime: '2025-01-01T00:00:00Z' };
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'character-query' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);
    const response = await send('/api/calculate', { method: 'character-query', input });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.match(result.prompt.text, /康熙字典原文/);
    assert.equal((await send('/api/prompt', { method: 'character-query', result, question: '追问' })).status, 200);
    const [ct, st] = InMemoryTransport.createLinkedPair(), server = createServer(['character-query']), client = new Client({ name: 'character-test', version: '1' });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const computed = await client.callTool({ name: 'character-query', arguments: input });
      assert.deepEqual(computed.structuredContent?.data, result.data);
      const follow = await client.callTool({ name: 'reprompt', arguments: { method: 'character-query', result: computed.structuredContent, question: '追问' } });
      assert.equal(follow.isError, undefined);
      assert.match(String((follow.structuredContent?.prompt as { text: string }).text), /追问/);
    } finally { await client.close(); await server.close(); }
  });
  test('字库筛选可按顺序分页且参数错误明确拒绝', async () => {
    const first = await searchCharacters({ radical: '木', limit: 25 });
    const second = await searchCharacters({ radical: '木', limit: 25, offset: first.nextOffset! });
    const combined = await searchCharacters({ radical: '木', limit: 50 });
    assert.deepEqual([...first.items, ...second.items], combined.items);
    assert.ok(combined.items.every((item) => item.radical === '木'));
    assert.equal(combined.total, first.total);
    assert.equal(new Set(combined.items.map((item) => item.char)).size, combined.items.length);
    await assert.rejects(() => searchCharacters({ strokesMin: 10, strokesMax: 5 }), /最小笔画/);
    const missing = await lookupCharacters('𠮷髮', true);
    assert.deepEqual(missing.unknownCharacters, ['𠮷']);
    assert.equal(missing.totalKangxiStrokes, null);
  });

  test('现代起名高频字与常用姓氏用字均可查到笔画、五行、拼音与释义', async () => {
    const groups = ['梓瑜皓熠焓煊垚淼焱鑫', '笙珩珝栀柚姝妤婧婷娴', '你嗯邰'];
    for (const group of groups) {
      const res = await lookupCharacters(group, true);
      assert.deepEqual(res.unknownCharacters, []);
      assert.equal(typeof res.totalKangxiStrokes, 'number');
      for (const item of res.characters) {
        assert.ok(item.detail, `${item.char} 应有详情`);
        assert.ok(item.detail.kangxiStrokes > 0, `${item.char} 应有康熙笔画`);
        assert.ok(item.detail.wuxing, `${item.char} 应有五行`);
        assert.ok(item.detail.pinyin, `${item.char} 应有拼音`);
        assert.ok(item.detail.definition, `${item.char} 应有释义`);
      }
    }
  });

  test('字库全量离线质检不变量通过（版本、字形映射、康熙显式笔画、三才125、数理81、姓氏专读）', () => {
    const report = verifyCharacterData();
    assert.ok(report.activeCount >= 9855);
    assert.equal(report.sancaiCount, 125);
    assert.equal(report.shuliCount, 81);
    assert.ok(report.explicitKangxiChecked >= 55);
  });

  describe('characters naming fixes', () => {
    const question = '核对姓名与字库资料。';

    test('拼音搜索兼容 ɑ、ɡ 及其声调形式', async () => {
      const dictionary = await loadCharacterDictionary();
      for (const [pinyin, char] of [
        ['ba', '扒'], ['zhan', '蘸'], ['gun', '衮'], ['qiang', '羟'], ['hang', '颃'],
        ['ying', '颍'], ['zhai', '瘵'], ['ta', '遢'], ['sang', '颡'],
      ]) {
        const id = dictionary.recordId(char)!;
        assert.ok(dictionary.searchReadings(id).includes(pinyin), char);
        const result = await searchCharacters({ pinyin, strokes: dictionary.detailAt(id).kangxiStrokes, commonOnly: false });
        assert.ok(result.items.some((item) => item.char === char), char);
      }
      for (const [pinyin, char] of [['Bɑ̌3', '扒'], ['ꞬǓN3', '衮'], ['QIǍNɡ3', '羟']]) {
        const result = await searchCharacters({ pinyin, commonOnly: false, limit: 100 });
        assert.ok(result.items.some((item) => item.char === char), pinyin);
      }
    });

    test('单字起名按全量候选的最终分取前 N 名', async () => {
      const input = { surname: '舒', givenNameLength: 1, question } as const;
      const result = await calculate('chinese-naming', { ...input, limit: 50 });
      const candidates = result.data.candidates.map(({ fullName }) => fullName);
      assert.equal(candidates.length, 50);
      assert.ok(candidates.includes('舒巴'));
      const short = await calculate('chinese-naming', { ...input, limit: 15 });
      assert.deepEqual(short.data.candidates.map(({ fullName }) => fullName), candidates.slice(0, 15));
      assert.equal(result.data.selectedCharacters.length, 80);
      assert.ok(result.data.candidates.every(({ givenName }) => result.data.selectedCharacters.includes(givenName)));

      type Row = RawCharacterIndex['records'][number];
      const row = (char: string, strokes: number, radical: string, pinyin: string): Row =>
        [char, char, char, strokes, radical, '水', pinyin, strokes, strokes, '独体', null, null, true];
      const fillers = Array.from({ length: 90 }, (_, offset) => String.fromCodePoint(0x3400 + offset));
      const run = (fillerStrokes: number, fillerRadical: string, fillerReading: string) => {
        const records = [row('舒', 12, '口', 'shū'), ...fillers.map((char) => row(char, fillerStrokes, fillerRadical, fillerReading)),
          row('巴', 4, '口', 'bā')];
        const glyphs = Object.fromEntries(records.map(([char], id) => [char, id]));
        const searchOrder = records.slice(1).map((_, index) => index + 1);
        return chineseNaming({ ...input, limit: 1 }, async () => ({}), async () => ({ index: { glyphs, records }, searchOrder }));
      };
      assert.equal(evaluateStrokeScore([12], [4]) - evaluateStrokeScore([12], [12]), 3);
      const grids = await run(12, '木', 'bā');
      assert.equal(grids.data.candidates[0].fullName, '舒巴');
      const homophones = await run(4, '口', 'shū');
      assert.equal(homophones.data.candidates[0].fullName, '舒巴');
    });

    test('单姓读音与复姓拆分、分析和起名共享字形归一', async () => {
      for (const [surname, reading] of [['谌', 'shèn、chén'], ['諶', 'shèn、chén'], ['卜', 'bǔ'], ['覃', 'qín']]) {
        assert.equal(getSurnameReading([surname], 0), reading);
        const result = await calculate('chinese-name', { fullName: surname + '安', question });
        assert.equal(result.data.analysis.chars[0].surnameReading, reading);
      }
      for (const [surname, readings] of [
        ['尉遲', ['yù', 'chí']], ['鍾離', ['zhōng', 'lí']], ['锺离', ['zhōng', 'lí']], ['澹臺', ['tán', 'tái']],
      ] as const) {
        assert.equal(splitSurname(surname + '安').surname, surname);
        assert.deepEqual([...surname].map((_, index) => getSurnameReading([...surname], index)), readings);
        const analyzed = await calculate('chinese-name', { fullName: surname + '安', question });
        const generated = await calculate('chinese-naming', { surname, givenNameLength: 1, generationCharacter: '安', question });
        for (const analysis of [analyzed.data.analysis, generated.data.candidates[0].analysis]) {
          assert.equal(analysis.surname, surname);
          assert.equal(analysis.given, '安');
          assert.deepEqual(analysis.chars.filter((char) => char.isSurname).map((char) => char.surnameReading), readings);
        }
      }
      assert.equal(splitSurname('澹檯安').surname, '澹');
      assert.equal(getSurnameReading(['澹', '檯'], 0), undefined);
      const analyzed = await calculate('chinese-name', { fullName: '澹檯安', question });
      assert.equal(analyzed.data.analysis.given, '檯安');
    });

    test('笔画修订保留既有字目数量、排序文件和诸葛取数', async () => {
      const dictionary = await loadCharacterDictionary();
      const expected = { 王: 4, 卜: 2, 扎: 5, 捻: 12, 涌: 11, 沓: 8, 憷: 17, 苘: 11, 莜: 13, 攥: 24,
        咸: 9, 鹹: 20, 药: 21, 藥: 21, 葯: 15, 涩: 16, 澀: 16, 潞: 17, 范: 11, 朴: 6, 岳: 8, 脏: 24, 臟: 24 };
      for (const [char, strokes] of Object.entries(expected)) {
        assert.equal(dictionary.metadata(char)?.kangxiStrokes, strokes, char);
      }
      assert.equal(dictionary.rows.length, 9947);
      assert.equal(dictionary.recordId('咸'), 3602);
      assert.notEqual(dictionary.recordId('咸'), dictionary.recordId('鹹'));
      assert.equal(dictionary.searchOrder.at(-1), dictionary.recordId('鹹'));
      assert.deepEqual(new Set(dictionary.searchOrder), new Set(Object.values(dictionary.glyphs)));
      const result = await searchCharacters({ pinyin: 'bo', strokes: 2, commonOnly: false });
      assert.ok(result.items.some((item) => item.char === '卜'));
      const salty = await searchCharacters({ pinyin: 'xian', strokes: 20, commonOnly: false });
      assert.ok(salty.items.some((item) => item.char === '鹹'));
      const zhuge = await calculate('zhuge', { zhuge: { text: '卜王咸' }, question });
      assert.deepEqual(zhuge.data.strokes, [2, 4, 9]);
      const zhugeTrad = await calculate('zhuge', { zhuge: { text: '潞澀鹹' }, question });
      assert.deepEqual(zhugeTrad.data.strokes, [17, 16, 20]);
    });

    test('纠正错配原文并分开咸鹹、藥葯的字义', async () => {
      const dictionary = await loadCharacterDictionary();
      for (const [char, id] of [['开', 1836], ['沪', 2712], ['历', 3015], ['镚', 9087], ['茍', 5509], ['苟', 1438]] as const) {
        assert.equal(dictionary.recordId(char), id);
      }
      const { characters, unknownCharacters } = await lookupCharacters('開滬曆鏰茍苟咸鹹药藥葯脏臟', true);
      assert.deepEqual(unknownCharacters, []);
      const byChar = Object.fromEntries(characters.map(({ char, detail }) => [char, detail]));
      const reference = (char: string) => (byChar[char] as { kangxiText: string | null }).kangxiText;
      for (const [char, headword, body] of [
        ['開', '門字部', '苦哀切'], ['滬', '水字部', '列竹於海澨曰滬'], ['曆', '日字部', '曆象日月星辰'],
        ['茍', '艸字部', '紀力切'], ['苟', '艸字部', '古厚切'], ['咸', '口字部', '庶績咸熙'],
        ['鹹', '鹵字部', '潤下作鹹'], ['藥', '艸字部', '治病草'], ['葯', '艸字部', '辛夷楣兮葯房'],
        ['臟', '肉字部', '五臟也'],
      ]) {
        const text = reference(char);
        assert.ok(text?.split('\n')[0].endsWith(`【${headword}】 ${char} `), char);
        assert.ok(text.includes(body), char);
      }
      assert.equal(reference('鏰'), null);
      assert.equal(reference('药'), reference('藥'));
      assert.equal(reference('脏'), reference('臟'));
      assert.doesNotMatch(reference('茍')!, /古厚切/);
      assert.doesNotMatch(reference('苟')!, /紀力切/);
      assert.match(byChar['咸']!.definition!, /咸受其益/);
      assert.match(byChar['鹹']!.definition!, /咸味/);
      assert.match(byChar['葯']!.definition!, /白芷/);
    });

    test('18 个补齐字形可用于字库及姓名查询', async () => {
      const variants = '羋奼餚痾弒穭紲廝謚賾鯽鎸繮贋鰲鰐歷臺';
      const simplified = '芈姹肴疴弑稆绁厮谥赜鲫镌缰赝鳌鳄历台';
      const result = await lookupCharacters(variants, false);
      assert.deepEqual(result.unknownCharacters, []);
      assert.equal(result.characters.map(({ detail }) => detail?.simplified).join(''), simplified);
      for (const variant of variants) {
        const name = await calculate('chinese-name', { fullName: '王' + variant, question });
        assert.equal(name.data.analysis.given, variant);
        assert.ok(name.data.analysis.chars[1].kangxiStrokes > 0);
      }
    });

    test('姓名五格数理 46 和 73 的吉凶分级', async () => {
      const first = await calculate('chinese-name', { fullName: '王碍变', question });
      const second = await calculate('chinese-name', { fullName: '爨蔼蔼', question });
      const grids = [...Object.values(first.data.analysis.grids), ...Object.values(second.data.analysis.grids)];
      const net = grids.find(({ num }) => num === 46);
      const ambition = grids.find(({ num }) => num === 73);
      assert.equal(net?.level, '大凶');
      assert.equal(ambition?.level, '半吉');
    });

    test('复姓令狐/褚师与单姓褚专读纠偏、80/81数理一致性及数词四至十笔画说明', async () => {
      assert.equal(getSurnameReading(['令', '狐'], 0), 'líng');
      assert.equal(getSurnameReading(['令', '狐'], 1), 'hú');
      assert.equal(getSurnameReading(['褚', '师'], 0), 'chǔ');
      assert.equal(getSurnameReading(['褚', '师'], 1), 'shī');
      assert.equal(getSurnameReading(['褚'], 0), 'chǔ');
      assert.equal(getSurnameReading(['諶'], 0), 'shèn、chén');
      const namingTables = (await import('../../src/systems/data/naming-foundation.json')).default;
      assert.equal('諶' in namingTables.COMPOUND_SURNAME_TRAD_TO_SIMP, false);
      const numerology80 = (await import('../../src/systems/number-numerology.json')).default;
      const shuli81 = (await import('../../src/data/characters/shuli-81.json')).default;
      assert.equal(numerology80[0]!.level, '大吉');
      assert.equal(shuli81.level, '大吉');
      assert.equal(numerology80[37]!.level, '半吉');
      assert.equal(numerology80[57]!.level, '半吉');
      assert.equal(numerology80[72]!.level, '半吉');
      assert.equal('73' in shuli81.overrides, false);
      const { characters } = await lookupCharacters('四五六七八九十', false);
      for (const { char, detail } of characters) {
        assert.match(detail?.strokeNote ?? '', /按《康熙字典》字形取 \d+ 画；部分姓名学数理派按数词本义计 \d+ 画。/, char);
      }
    });
  });
});

describe("naming birth range", () => {
  const cases = [
    { start: '2024-02-04T16:20:00+08:00', end: '2024-02-04T16:35:00+08:00', timezone: 8 },
    { start: '2024-06-15T22:45:00+08:00', end: '2024-06-15T23:15:00+08:00', timezone: 8 },
    { start: '2024-06-15T23:59:30+08:00', end: '2024-06-16T00:00:30+08:00', timezone: 8 },
    { start: '2024-06-15T22:45:00+08:00', end: '2024-06-15T23:15:00+08:00', timezone: 8, timeStandard: 'true-solar' as const, longitude: 121.5 },
    { start: '2024-11-03T05:30:00Z', end: '2024-11-03T07:00:00Z', timeZoneId: 'America/New_York' },
    { start: '2024-03-10T06:30:00Z', end: '2024-03-10T08:00:00Z', timeZoneId: 'America/New_York' },
    { start: '2011-12-30T09:59:58Z', end: '2011-12-30T10:00:02Z', timeZoneId: 'Pacific/Apia' },
    { start: '2024-01-01T00:00:00Z', end: '2024-01-01T00:00:01Z', timezone: 8 },
  ];
  const question = '分析姓名';
  const positions = ['year', 'month', 'day', 'hour'] as const;
  const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value));

  test('交节、午夜、真太阳时与夏令时范围逐秒覆盖，代表盘与独立八字逐项一致', async () => {
    for (const range of cases) {
      const result = await calculate('chinese-name', { fullName: '张知远', birthRange: range, question });
      const context = result.data.birthContext!;
      const segments = context.segments, start = Date.parse(range.start), end = Date.parse(range.end);
      assert.equal(Date.parse(segments[0].start!), start);
      assert.equal(Date.parse(segments.at(-1)!.end!), end);
      const offsetAt = range.timeZoneId ? createTimezoneOffsetReader(range.timeZoneId) : () => range.timezone ?? 8;
      for (const [index, segment] of segments.entries()) {
        const a = Date.parse(segment.start!), b = Date.parse(segment.end!);
        if (index) assert.equal(Date.parse(segments[index - 1].end!), a);
        for (let instant = a; instant < b; instant += 1000) {
          const offset = offsetAt(instant), actual = getDivinationTime(new Date(instant));
          const corrected = range.timeStandard === 'true-solar' ? trueSolarTime(new Date(instant), range.longitude!).effectiveTimestamp + (480 - offset * 60) * 60_000 : instant;
          const local = getDivinationTime(new Date(corrected), offset * 60);
          assert.equal(segment.timezone, offset);
          assert.deepEqual(segment.pillars, [actual.ganzhi.year, actual.ganzhi.month, local.ganzhi.day, local.ganzhi.hour], `${range.start}/${new Date(instant).toISOString()}`);
        }
        for (const instant of [...new Set([a, b - 1000, a + Math.floor((b - a) / 2000) * 1000])]) {
          const offset = offsetAt(instant), local = getCivilDateTimeAtFixedOffset(new Date(instant), offset);
          const chart = await calculateBaziPillars({ year: local.year, month: local.month, day: local.day,
            clock: { kind: 'exact', hour: local.hour, minute: local.minute, second: local.second }, timezone: offset,
            ...(range.timeStandard === 'true-solar' ? { timeStandard: 'true-solar', longitude: range.longitude } : {}) });
          assert.deepEqual(segment.pillars, positions.map((key) => chart.pillars[key].ganZhi));
          assert.deepEqual(segment.favorable, chart.usefulBaseline.favorable);
          assert.equal(segment.strength, chart.strength.status);
        }
      }
      const stable = segments[0].favorable.filter((item) => segments.every((segment) => segment.favorable.includes(item)));
      assert.deepEqual(context.stableFavorable, stable);
      assert.match(result.prompt.text, /出生范围/);
      assert.match(result.prompt.text, /终点不含/);
    }
  });

  test('四柱反推来源仅允许标准北京时间并核对整个半开范围', async () => {
    const start = '2024-02-04T16:00:00+08:00', end = '2024-02-04T16:10:00+08:00';
    const seed = await calculate('chinese-name', { fullName: '张知远', birthRange: { start, end }, question });
    const [year, month, day, hour] = seed.data.birthContext!.segments[0].pillars;
    const pillars = { year, month, day, hour };
    const valid = { start, end, pillars };
    const result = await calculate('chinese-naming', { surname: '张', limit: 3, birthRange: valid, question });
    assert.match(result.prompt.text, /四柱来源/);
    assert.match(result.prompt.text, /已核对所有分段/);
    await assert.rejects(() => calculate('chinese-name', { fullName: '张知远', birthRange: { ...valid, pillars: { ...pillars, hour: '甲子' } }, question }), /不一致/);
    await assert.rejects(() => calculate('chinese-name', { fullName: '张知远', birthRange: { start: '2024-02-04T16:20:00+08:00', end: '2024-02-04T16:35:00+08:00', pillars }, question }), /不一致/);
    for (const range of [
      { ...valid, timeZoneId: 'Asia/Shanghai' }, { ...valid, timezone: 9 }, { ...valid, timeStandard: 'true-solar', longitude: 120 },
      { start, end: start }, { start, end: '2024-02-04T18:00:01+08:00' }, { start: '2024-02-04T16:00:00.500+08:00', end },
      { start, end, timezone: 8, timeZoneId: 'Asia/Shanghai' }, { start, end, timeStandard: 'true-solar' },
    ]) await assert.rejects(() => calculate('chinese-name', { fullName: '张知远', birthRange: range, question }));
    await assert.rejects(() => calculate('chinese-name', { fullName: '张知远', birthRange: valid, birth: { year: 2024, month: 2, day: 4, clock: { kind: 'unknown' } }, question }));
    const saved = plain(result), next = await reprompt({ method: 'chinese-naming', result: saved, question: '继续追问' });
    assert.match(next.prompt.text, /继续追问/);
    saved.data.birthContext!.segments[0].pillars[0] = '伪造';
    await assert.rejects(() => reprompt({ method: 'chinese-naming', result: saved, question }), /不一致/);
  });

  test('范围通过 HTTP 与 MCP 计算并基于原范围追问', async () => {
    const input = { fullName: '张知远', birthRange: cases[1], question, currentTime: '2025-01-01T00:00:00Z' };
    const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'chinese-name' };
    const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);
    const response = await send('/api/calculate', { method: 'chinese-name', input }); assert.equal(response.status, 200);
    const result = await response.json(); assert.equal((await send('/api/prompt', { method: 'chinese-name', result, question: '追问' })).status, 200);
    const [ct, st] = InMemoryTransport.createLinkedPair(), server = createServer(['chinese-name']), client = new Client({ name: 'naming-range-test', version: '1' });
    await Promise.all([server.connect(st), client.connect(ct)]);
    try {
      const mcp = await client.callTool({ name: 'chinese-name', arguments: input });
      assert.deepEqual(mcp.structuredContent?.data, result.data);
      const reply = await client.callTool({ name: 'reprompt', arguments: { method: 'chinese-name', result: mcp.structuredContent, question: '追问' } });
      assert.equal(reply.isError, undefined);
    } finally { await client.close(); await server.close(); }
  });

  const NOW = '2026-05-15T04:00:00Z';

  test('chinese-name: 空问句或泛问不输出专轴；覆盖新生儿核名护栏、成人改名/事业/艺名/学业/婚恋/健康场景', async () => {
    const generic = await calculate('chinese-name', {
      fullName: '李清海',
      question: '帮我看看这个名字怎么样？',
      currentTime: NOW,
    });
    assert.doesNotMatch(generic.prompt.text, /【姓名占事专轴/);

    const minorBirth = { year: 2025, month: 4, day: 10, timezone: 8, clock: { kind: 'exact' as const, hour: 10, minute: 0, second: 0 } };
    const newborn = await calculate('chinese-name', {
      fullName: '张知远',
      birth: minorBirth,
      question: '给新生宝宝核名，顺便看以后婚恋怎么样？',
      currentTime: NOW,
    });
    assert.match(newborn.prompt.text, /【音形义与三才喜忌制衡关系】[\s\S]*\n\n【姓名占事专轴·新生儿核名】/);
    assert.match(newborn.prompt.text, /地格前运\d+.*人格主运\d+/);
    const focusSlice = newborn.prompt.text.slice(newborn.prompt.text.indexOf('【姓名占事专轴'));
    assert.doesNotMatch(focusSlice.split('\n\n【出生与五行参考】')[0]!, /婚恋|配偶|姻缘|桃花/);

    const adultBirth = { year: 1990, month: 7, day: 12, timezone: 8, clock: { kind: 'exact' as const, hour: 12, minute: 0, second: 0 } };
    const rename = await calculate('chinese-name', {
      fullName: '李清海',
      birth: adultBirth,
      question: '想成人改名用这个常用名合适吗？',
      currentTime: NOW,
    });
    assert.match(rename.prompt.text, /【姓名占事专轴·成人改名】/);
    assert.match(rename.prompt.text, /人格主运\d+.*总格后运\d+/);

    const career = await calculate('chinese-name', {
      fullName: '李清海',
      birth: adultBirth,
      question: '考公进体制及职场事业晋升用这个名字助力如何？',
      currentTime: NOW,
    });
    assert.match(career.prompt.text, /【姓名占事专轴·事业职场】/);

    const brand = await calculate('chinese-name', {
      fullName: '林星澜',
      question: '做自媒体和商业艺名用这个名字好传播吗？',
      currentTime: NOW,
    });
    assert.match(brand.prompt.text, /【姓名占事专轴·艺名商业名】/);
    assert.match(brand.prompt.text, /外格人际\d+/);

    const academic = await calculate('chinese-name', {
      fullName: '陈墨轩',
      question: '孩子升学考试学业成长用这个名字如何？',
      currentTime: NOW,
    });
    assert.match(academic.prompt.text, /【姓名占事专轴·学业成长】/);

    const love = await calculate('chinese-name', {
      fullName: '林星澜',
      birth: adultBirth,
      question: '看下这个名字对感情婚恋顺遂度有何影响？',
      currentTime: NOW,
    });
    assert.match(love.prompt.text, /【姓名占事专轴·婚恋感情】/);

    const health = await calculate('chinese-name', {
      fullName: '李清海',
      question: '这个名字对身体健康平安有何参考？',
      currentTime: NOW,
    });
    assert.match(health.prompt.text, /【姓名占事专轴·健康平安】/);
    assert.match(health.prompt.text, /民俗起名参考，不构成医疗诊断/);

    const saved = JSON.parse(JSON.stringify(career));
    const follow = await reprompt({ method: 'chinese-name', result: saved, question: '考公进体制及职场事业晋升用这个名字助力如何？' });
    assert.equal(follow.prompt.text, career.prompt.text);
  });

  test('chinese-naming: 泛问无专轴；真实筛选前三候选、区分男女宝护栏与多元起名诉求', async () => {
    const generic = await calculate('chinese-naming', {
      surname: '张',
      limit: 6,
      question: '帮我起几个名字',
      currentTime: NOW,
    });
    assert.doesNotMatch(generic.prompt.text, /【起名占事专轴/);

    const minorBirth = { year: 2025, month: 6, day: 1, timezone: 8, clock: { kind: 'exact' as const, hour: 9, minute: 30, second: 0 } };
    const girl = await calculate('chinese-naming', {
      surname: '林',
      gender: 'female',
      birth: minorBirth,
      limit: 8,
      question: '给新生女宝起名，希望文雅好听兼补五行，顺便看以后姻缘',
      currentTime: NOW,
    });
    assert.match(girl.prompt.text, /【音形义与三才喜忌制衡关系】[\s\S]*\n\n【起名占事专轴·新生女宝起名/);
    assert.match(girl.prompt.text, /优先筛选前 3 组：1\. 候选1·林[\u4e00-\u9fff]+.*2\. 候选2·林[\u4e00-\u9fff]+.*3\. 候选3·林[\u4e00-\u9fff]+/);
    const girlFocus = girl.prompt.text.slice(
      girl.prompt.text.indexOf('【起名占事专轴'),
      girl.prompt.text.indexOf('【候选用字】'),
    );
    assert.doesNotMatch(girlFocus, /婚恋|配偶|姻缘|桃花/);

    const boy = await calculate('chinese-naming', {
      surname: '陈',
      gender: 'male',
      limit: 6,
      question: '新生男宝起名，看重音韵声调和避谐音忌讳',
      currentTime: NOW,
    });
    assert.match(boy.prompt.text, /【起名占事专轴·新生男宝起名·音韵避忌】/);

    const careerRename = await calculate('chinese-naming', {
      surname: '王',
      limit: 6,
      question: '成人改名，希望格局大气利于事业发展',
      currentTime: NOW,
    });
    assert.match(careerRename.prompt.text, /【起名占事专轴·成人改名·重事业格局】/);

    const wuxing = await calculate('chinese-naming', {
      surname: '周',
      preferredElements: ['水', '木'],
      limit: 6,
      question: '优先按补五行喜用神筛选起名方案',
      currentTime: NOW,
    });
    assert.match(wuxing.prompt.text, /【起名占事专轴·补五行喜用优先】/);
    assert.match(wuxing.prompt.text, /指定五行命中/);
    assert.doesNotMatch(wuxing.prompt.text, /补喜用|涉忌归零/);

    const saved = JSON.parse(JSON.stringify(girl));
    const follow = await reprompt({
      method: 'chinese-naming',
      result: saved,
      question: '给新生女宝起名，希望文雅好听兼补五行，顺便看以后姻缘',
    });
    assert.equal(follow.prompt.text, girl.prompt.text);
  });

  test('number-energy: 泛问无专轴；覆盖求财/事业/感情/车牌出行/健康及0-5与未解风险段联动', async () => {
    const generic = await calculate('number-energy', {
      value: '139210859',
      purpose: 'phone',
      question: '这个号码怎么样？',
      currentTime: NOW,
    });
    assert.doesNotMatch(generic.prompt.text, /【数能占事专轴/);

    const wealth = await calculate('number-energy', {
      value: '139210859',
      purpose: 'phone',
      question: '这张银行卡和手机号拿来求财守财会漏财吗？',
      currentTime: NOW,
    });
    assert.match(wealth.prompt.text, /【磁场衔接与制化关系】[\s\S]*\n\n【数能占事专轴·求财】/);
    assert.match(wealth.prompt.text, /天医\(13\)/);
    assert.match(wealth.prompt.text, /绝命\(21\)/);
    assert.match(wealth.prompt.text, /制化链：/);
    assert.match(wealth.prompt.text, /夹0隐藏|夹5增强/);

    const plate = await calculate('number-energy', {
      value: '粤B21218',
      purpose: 'plate',
      question: '这个车牌号平时开车出行通勤安全平顺吗？',
      currentTime: NOW,
    });
    assert.match(plate.prompt.text, /【数能占事专轴·出行车牌】/);
    assert.match(plate.prompt.text, /车牌「出行车牌」定位/);
    assert.match(plate.prompt.text, /未解连续风险段：.*21→12/);

    const career = await calculate('number-energy', {
      value: '194131',
      purpose: 'general',
      question: '新工号对职场事业升职发展帮助大吗？',
      currentTime: NOW,
    });
    assert.match(career.prompt.text, /【数能占事专轴·事业】/);
    assert.match(career.prompt.text, /延年\(19\)/);
    assert.match(career.prompt.text, /生气\(41\)/);

    const love = await calculate('number-energy', {
      value: '16131',
      purpose: 'phone',
      question: '这个号对感情婚姻和桃花运有什么影响？',
      currentTime: NOW,
    });
    assert.match(love.prompt.text, /【数能占事专轴·感情】/);
    assert.match(love.prompt.text, /六煞\(16、61\)/);

    const health = await calculate('number-energy', {
      value: '179815',
      purpose: 'phone',
      question: '这个号码对我今年身体健康和睡眠调养有影响吗？',
      currentTime: NOW,
    });
    assert.match(health.prompt.text, /【数能占事专轴·健康】/);
    assert.match(health.prompt.text, /尾数5收口/);
    assert.match(health.prompt.text, /不构成医疗诊断或健康评估依据/);

    const saved = JSON.parse(JSON.stringify(wealth));
    const follow = await reprompt({
      method: 'number-energy',
      result: saved,
      question: '这张银行卡和手机号拿来求财守财会漏财吗？',
    });
    assert.equal(follow.prompt.text, wealth.prompt.text);
  });

  test('wuyun-liuqi: 泛问无专轴；覆盖体质季节调养(含分型与禁处方)、寒热燥湿、农事、情绪与五郁胜复', async () => {
    const generic = await calculate('wuyun-liuqi', {
      wuyun: { year: 2026 },
      currentTime: '2026-06-15T12:00:00+08:00',
      question: '今年五运六气整体怎么看？',
    });
    assert.doesNotMatch(generic.prompt.text, /【运气占事专轴/);

    const healthNoConst = await calculate('wuyun-liuqi', {
      wuyun: { year: 2026 },
      currentTime: '2026-06-15T12:00:00+08:00',
      question: '丙午年夏季养生防病怎么调养？',
    });
    assert.match(healthNoConst.prompt.text, /【年度运气资料】[\s\S]*\n\n【运气占事专轴·体质与季节调养防病】/);
    assert.match(healthNoConst.prompt.text, /未提供个体体质，须按偏寒\/偏热/);
    assert.match(healthNoConst.prompt.text, /严禁作医疗诊断或开具药方/);

    const healthWithConst = await calculate('wuyun-liuqi', {
      wuyun: { year: 2026 },
      currentTime: '2026-06-15T12:00:00+08:00',
      question: '阴虚偏热体质今年调养需要注意哪些步位？',
    });
    assert.match(healthWithConst.prompt.text, /问及「阴虚」体质/);

    const bias = await calculate('wuyun-liuqi', {
      wuyun: { year: 2026 },
      currentTime: '2026-06-15T12:00:00+08:00',
      question: '丙午年寒热燥湿偏性如何判断，会不会寒包火？',
    });
    assert.match(bias.prompt.text, /【运气占事专轴·寒热燥湿偏性判断】/);
    assert.match(bias.prompt.text, /寒包火/);

    const farming = await calculate('wuyun-liuqi', {
      wuyun: { year: 2025 },
      currentTime: '2025-07-01T12:00:00+08:00',
      question: '今年气候物候变化与农事种植节奏怎么把握？',
    });
    assert.match(farming.prompt.text, /【运气占事专轴·气候物候农事节奏】/);

    const emotion = await calculate('wuyun-liuqi', {
      wuyun: { year: 2025 },
      currentTime: '2025-07-01T12:00:00+08:00',
      question: '近期失眠焦虑情绪波动，作息怎么调摄？',
    });
    assert.match(emotion.prompt.text, /【运气占事专轴·情绪作息调摄】/);
    assert.match(emotion.prompt.text, /金郁泄之/);

    const shengfu = await calculate('wuyun-liuqi', {
      wuyun: { year: 2025 },
      currentTime: '2025-07-01T12:00:00+08:00',
      question: '乙巳年五郁胜复和复气观测期在什么时候？',
    });
    assert.match(shengfu.prompt.text, /【运气占事专轴·五郁胜复关键观测期】/);
    assert.match(shengfu.prompt.text, /复气观测窗：/);

    const saved = JSON.parse(JSON.stringify(healthNoConst));
    const follow = await reprompt({
      method: 'wuyun-liuqi',
      result: saved,
      currentTime: '2026-06-15T12:00:00+08:00',
      question: '丙午年夏季养生防病怎么调养？',
    });
    assert.equal(follow.prompt.text, healthNoConst.prompt.text);
  });

  test('huangji-jingshi: 泛问无专轴；覆盖宏观/年度/事业/六日逐爻/自定义纪元与范围防重复', async () => {
    const generic = await calculate('huangji-jingshi', {
      huangji: { mode: 'year', year: 2026 },
      currentTime: NOW,
      question: '整体变化如何',
    });
    assert.doesNotMatch(generic.prompt.text, /【皇极占事专轴/);

    const macro = await calculate('huangji-jingshi', {
      huangji: { mode: 'year', year: 2026 },
      currentTime: NOW,
      question: '从元会运世看当前所处的宏观时代阶段与大势如何？',
    });
    assert.match(macro.prompt.text, /【值年卦及层级】[\s\S]*\n\n【皇极占事专轴·宏观时代阶段】/);
    assert.match(macro.prompt.text, /十年卦「[\u4e00-\u9fff]+」.*值年卦「[\u4e00-\u9fff]+」/);

    const annualTrend = await calculate('huangji-jingshi', {
      huangji: { mode: 'year', year: 2026 },
      currentTime: NOW,
      question: '2026年年度趋势与转折怎么看？',
    });
    assert.match(annualTrend.prompt.text, /【皇极占事专轴·年度趋势与转折】/);
    assert.match(annualTrend.prompt.text, /互「[\u4e00-\u9fff]+」·错「[\u4e00-\u9fff]+」·综「[\u4e00-\u9fff]+」/);

    const career = await calculate('huangji-jingshi', {
      huangji: { mode: 'datetime', date: '2026-08-24T15:30:00+08:00' },
      currentTime: NOW,
      question: '今年事业决策是扩张还是稳进控节奏？',
    });
    assert.match(career.prompt.text, /【皇极占事专轴·事业决策与稳进节奏】/);
    assert.match(career.prompt.text, /年月日时：/);

    const sixDay = await calculate('huangji-jingshi', {
      huangji: { mode: 'six-day', dateTime: '2026-08-24T15:30:00+08:00', calendarModel: 'six-day-seven-part' },
      currentTime: NOW,
      question: '今天这个时段节点在六日逐爻里怎么把握时机？',
    });
    assert.match(sixDay.prompt.text, /【皇极占事专轴·时段节点细推】/);
    assert.match(sixDay.prompt.text, /六日逐爻：第\d+日/);

    const coord = await calculate('huangji-jingshi', {
      huangji: { mode: 'coordinate', epochYear: 500, elapsedYears: 11845 },
      currentTime: NOW,
      question: '从这个纪元坐标看宏观时代阶段如何？',
    });
    assert.match(coord.prompt.text, /【周期资料】[\s\S]*\n\n【皇极占事专轴·自定义纪元】\n周期定位：第1元·第2会·第3运·第11世第26年.*\n仅按所设纪元与本世位置观察周期，不套通行卦序断事/);
    assert.match(coord.prompt.text, /自定义纪元坐标模式/);

    const range = await calculate('huangji-jingshi', {
      huangji: { mode: 'datetime' },
      range: { start: '2024-02-19T03:00:00Z', end: '2024-02-19T05:00:00Z' },
      currentTime: NOW,
      question: '这两小时时段节点的事业节奏怎么看？',
    });
    assert.equal(range.data.branches.length, 3);
    assert.equal((range.prompt.text.match(/【皇极占事专轴·时段节点细推】/g) ?? []).length, range.data.branches.length);
    const replay = await reprompt({ method: 'huangji-jingshi', result: range, currentTime: NOW, question: '这两小时时段节点的事业节奏怎么看？' });
    assert.equal(replay.prompt.text, range.prompt.text);

    const saved = JSON.parse(JSON.stringify(sixDay));
    const follow = await reprompt({
      method: 'huangji-jingshi',
      result: saved,
      currentTime: NOW,
      question: '今天这个时段节点在六日逐爻里怎么把握时机？',
    });
    assert.equal(follow.prompt.text, sixDay.prompt.text);
  });

  describe('number energy', () => {
    const question = '这个号码如何？';

    test('保存的号码可用于新问题，修改计算事实会被拒绝', async () => {
      const result = await calculate('number-energy', { value: '粤B102503', purpose: 'plate', question, prompt: { topicId: 'general', subtopicId: 'number-energy', scope: 'custom' } });
      const saved = JSON.parse(JSON.stringify(result));
      const same = await reprompt({ method: 'number-energy', result: saved, question });
      assert.equal(same.prompt.text, result.prompt.text);
      const reply = await reprompt({ method: 'number-energy', result: saved, question: '如何选择？' });
      assert.match(reply.prompt.text, /如何选择/);
      for (const pair of saved.data.energyPairs) {
        assert.ok(reply.prompt.text.includes(pair.span));
        assert.ok(reply.prompt.text.includes(pair.name));
      }
      for (const mutate of [
        (data: any) => { data.energyPairs[0].name = '伪造'; },
        (data: any) => { data.primaryNumerology.poem = '伪造'; },
        (data: any) => { data.input.value = '999'; },
      ]) {
        const bad = structuredClone(saved); mutate(bad.data);
        await assert.rejects(() => reprompt({ method: 'number-energy', result: bad, question }), /不一致/);
      }
      saved.data.primaryNumerology.poem = '伪造';
      const fresh = await calculate('number-energy', { value: '粤B102503', purpose: 'plate', question });
      assert.notEqual(fresh.data.primaryNumerology.poem, '伪造');
    });

    test('HTTP 与 MCP 可发现、调用并追问数字能量', async () => {
      const input = { value: '102503', question, currentTime: '2025-01-01T00:00:00Z' };
      const env = { ASSETS: { fetch: async () => new Response('asset') }, ENABLED_METHODS: 'number-energy' };
      const send = (path: string, body: unknown) => worker.fetch(new Request(`https://local${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }), env);
      const response = await send('/api/calculate', { method: 'number-energy', input });
      assert.equal(response.status, 200);
      const result = await response.json();
      assert.match(result.prompt.text, /八星配对/);
      const reply = await send('/api/prompt', { method: 'number-energy', result, question: '新问题' });
      assert.equal(reply.status, 200);
      assert.match((await reply.json()).prompt.text, /新问题/);
      const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
      const server = createServer(['number-energy']);
      const client = new Client({ name: 'number-test', version: '1' });
      await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
      try {
        const { tools } = await client.listTools();
        assert.deepEqual(tools.map((tool) => tool.name), ['number-energy', 'reprompt', 'prompt_catalog']);
        const computed = await client.callTool({ name: 'number-energy', arguments: input });
        assert.deepEqual(computed.structuredContent?.data, result.data);
        const followup = await client.callTool({ name: 'reprompt', arguments: { method: 'number-energy', result: computed.structuredContent, question: '新问题' } });
        assert.equal(followup.isError, undefined);
        assert.match(String((followup.structuredContent?.prompt as { text: string }).text), /新问题/);
      } finally { await client.close(); await server.close(); }
    });
    test('八卦数字两两组合的变爻与来源可核对，非法号码拒绝', () => {
      for (const a of '12346789') for (const b of '12346789') {
        const pair = numberEnergyPair(a, b);
        const changed = pair.from.lines.flatMap((line, index) => line === pair.to.lines[index] ? [] : [index + 1]);
        assert.deepEqual(pair.changedLines, changed, `${a}${b}`);
        assert.equal(pair.from.digit, Number(a)); assert.equal(pair.to.digit, Number(b));
        assert.ok(pair.name && pair.starName && pair.explanation);
      }
      for (const value of ['', '中文', ' '.repeat(65), '1'.repeat(65)]) assert.throws(() => numberEnergy({ value, question }));
    });
  });
});
