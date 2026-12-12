import assert from 'node:assert/strict';
import { test, describe } from 'node:test';
import { calculate, reprompt } from '../../src/core';
import { buildMethodSituationDigest } from '../../src/systems/situation-digest';
import { buildZiweiSynastryFlyingBalance, buildZiweiSynastryPromptMeta } from '../../src/systems/ziwei-synastry';
import { evaluateBaziZiweiCorroboration, formatCrossSystemBalanceSection } from '../../src/systems/bazi-ziwei-corroboration';
import { jinkoujue, analyzeJinkoujueRelations } from '../../src/systems/jinkoujue';
import { taiyi, analyzeTaiyiRelations } from '../../src/systems/taiyi';
import { calculateXiaoliuren, analyzeXiaoliurenRelations } from '../../src/systems/xiaoliuren';
import { calculateTarot, analyzeTarotRelations } from '../../src/systems/tarot';
import { calculateLenormand, analyzeLenormandRelations } from '../../src/systems/lenormand';
import { chineseName } from '../../src/systems/chinese-name';
import { chineseNaming, evaluateNamingHomophonePenalty } from '../../src/systems/chinese-naming';
import { buildBaziSynastryPromptMeta } from '../../src/systems/bazi-synastry';

describe("cross chart relations", () => {
  const personA = {
    name: '甲造',
    gender: 'male' as const,
    year: 1990,
    month: 5,
    day: 15,
    clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
    timezone: 8,
  };

  const personB = {
    name: '乙造',
    gender: 'female' as const,
    year: 1992,
    month: 8,
    day: 12,
    clock: { kind: 'exact' as const, hour: 9, minute: 0, second: 0 },
    timezone: 8,
  };

  test('bazi-synastry 输出【双盘喜忌互补与干支制衡关系】及结构化 synastryBalance', async () => {
    const result = (await calculate('bazi-synastry', {
      question: '双方婚恋契合度与磨合点是什么？',
      relationship: 'marriage',
      person1: personA,
      person2: personB,
    })) as any;

    const bal = result.data.compatibility.synastryBalance;
    assert.ok(bal);
    assert.ok(
      ['双向互补', '单向补益（第一人补第二人）', '单向补益（第二人补第一人）', '未见有效互补', '用神未完整裁定'].includes(
        bal.usefulDirection,
      ),
    );
    assert.ok(
      [
        '天地德合',
        '天克地冲',
        '日柱合刑并见',
        '合中有冲（外合内冲）',
        '克中有合（外克内合）',
        '日柱合和',
        '日干相冲（支平）',
        '日柱冲刑害',
        '日柱平和',
      ].includes(bal.dayPillarPattern),
    );
    assert.ok(['合多于冲', '冲刑多于合', '合冲并见', '干支平和'].includes(bal.overallBalanceTag));
    assert.equal(typeof bal.harmonyCount, 'number');
    assert.equal(typeof bal.clashHarmCount, 'number');

    assert.match(result.prompt.text, /【双方用神互补与盘面制衡】/);
    assert.match(result.prompt.text, /互补等级：/);
    assert.match(result.prompt.text, /日柱与月柱互动：/);
    assert.match(result.prompt.text, /干支合冲制衡：/);
    assert.match(result.prompt.text, /【局势要点】/);
    assert.match(result.prompt.text, /干支制衡：/);

    // 验证 reprompt 校验与一致性
    const saved = JSON.parse(JSON.stringify(result));
    const next = await reprompt({ method: 'bazi-synastry', result: saved, question: '追问月柱磨合？' });
    assert.match(next.prompt.text, /【双方用神互补与盘面制衡】/);
  });

  test('ziwei-synastry 默认输出【双向飞化与宫位制衡关系】且局势要点修复非命宫叠合筛选', async () => {
    const result = (await calculate('ziwei-synastry', {
      question: '双方婚恋互动与付出是否对等？',
      relationship: 'marriage',
      person1: {
        name: '甲造',
        gender: 'female',
        birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      },
      person2: {
        name: '乙造',
        gender: 'male',
        birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 },
      },
    })) as any;

    const fb = result.data.selected.evidence.flyingBalance;
    assert.ok(fb);
    assert.ok(
      ['双向互禄', '单向飞禄牵引（第一人→第二人）', '单向飞禄牵引（第二人→第一人）', '未见核心宫位互禄'].includes(fb.luPattern),
    );
    assert.ok(Array.isArray(fb.jiModulations));
    assert.ok(fb.coreOverlays.length >= 2);

    // 未开启 feixing 流派时也应默认输出【双向飞化与宫位制衡关系】
    assert.match(result.prompt.text, /【双向飞化与宫位制衡关系】/);
    assert.match(result.prompt.text, /互禄与飞禄牵引方向：/);
    assert.match(result.prompt.text, /飞忌冲击与缓解制衡：/);
    assert.match(result.prompt.text, /双向飞化制衡：/);

    // 验证 situation-digest 已修复非「命宫」宫名（如夫妻、福德）叠合筛选
    const digest = buildMethodSituationDigest('ziwei-synastry', result.data, '婚恋合盘');
    const overlayLine = digest.find((line) => line.startsWith('重点宫位叠合：'));
    assert.ok(overlayLine, '应输出重点宫位叠合');
    assert.match(overlayLine, /命宫|夫妻|福德/);

    // 独立验证飞忌四态（有缓冲 / 吉煞并见 / 叠忌承压 / 无明解）
    const directBalance = buildZiweiSynastryFlyingBalance(
      result.data.selected.natal.person1,
      result.data.selected.natal.person2,
      'career',
    );
    assert.equal(directBalance.relationship, 'career');
    for (const item of directBalance.jiModulations) {
      assert.ok(['有缓冲', '吉煞并见（须防叠忌/交战）', '叠忌承压', '无明解'].includes(item.status));
      if (item.status === '有缓冲') {
        assert.ok(item.reliefFactors.length > 0);
        assert.equal(item.aggravationFactors?.length ?? 0, 0);
      } else if (item.status === '吉煞并见（须防叠忌/交战）') {
        assert.ok(item.reliefFactors.length > 0 && (item.aggravationFactors?.length ?? 0) > 0);
      } else if (item.status === '叠忌承压') {
        assert.equal(item.reliefFactors.length, 0);
        assert.ok(item.aggravationFactors?.some((f) => f.includes('叠忌')));
      } else {
        assert.equal(item.reliefFactors.length, 0);
      }
    }
  });

  test('bazi-ziwei 输出【跨体系同向共振与分歧制衡】且修复顶部【局势要点】为空的 bug', async () => {
    const result = (await calculate('bazi-ziwei', {
      question: '综合评估事业格局与潜在风险点？',
      gender: 'male',
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
    })) as any;

    assert.ok(result.data.corroboration.crossSystemBalance);
    assert.equal(result.data.corroboration.crossSystemBalance.dataStatus, '双盘格局资料完整');
    assert.match(result.prompt.text, /【跨体系互证与制衡】/);
    assert.match(result.prompt.text, /【局势要点】/);
    assert.match(result.prompt.text, /命局骨架：/);

    const section = formatCrossSystemBalanceSection(result.data.corroboration);
    assert.match(section, /资料状态：双盘格局资料完整/);
    assert.match(section, /同向共振/);
    assert.match(section, /分歧制衡/);

    // 极简 mock 输入向后兼容：不报错且标注部分格局资料缺项
    const minimal = evaluateBaziZiweiCorroboration(
      {
        pillars: { year: { zhi: '子' }, month: { zhi: '卯' }, day: { zhi: '午' }, hour: { zhi: '酉' } },
        shensha: { entries: [{ name: '天乙贵人', position: 'year' }] },
        strength: { status: '身强' },
      },
      { natal: { palaces: [] } },
    );
    assert.equal(minimal.crossSystemBalance.dataStatus, '部分格局资料缺项');
  });

  test('fortune 修复紫微流年落宫取值与 situation-digest 综合分字段读取', async () => {
    const birth = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const targetIso = '2026-11-19T12:00:00+08:00';
    const [fRes, zwRes] = (await Promise.all([
      calculate('fortune', {
        scope: 'daily',
        target: { year: 2026, month: 11, day: 19 },
        birth,
        gender: 'female',
        question: '今日运势如何？',
      }),
      calculate('ziwei', {
        birth,
        gender: 'female',
        referenceTime: targetIso,
        question: '核对流年落宫',
      }),
    ])) as any[];

    const expectedYearlyNatalPalace = zwRes.data.natal.palaces[zwRes.data.reference.layers.yearly.index].name;
    assert.equal(fRes.data.ziweiSummary.yearlyPalace, expectedYearlyNatalPalace);

    const digest = buildMethodSituationDigest('fortune', fRes.data, '今日运势如何？');
    assert.ok(digest.length >= 1);
    assert.match(digest[0], new RegExp(`综合分 ${fRes.data.overview.overallScore}`));
  });

  test('situation-digest 精炼提炼八字、紫微、奇门、六爻、大六壬与梅花最新核心制衡关系', async () => {
    // 1. 八字（核心制衡：格局协同/病药制衡）
    const bz = (await calculate('bazi', {
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      question: '事业格局如何？',
    })) as any;
    const bzDigest = buildMethodSituationDigest('bazi', bz.data, '事业格局如何？');
    assert.ok(bzDigest.some((l) => l.startsWith('命局骨架：')));
    assert.ok(bzDigest.some((l) => l.startsWith('核心制衡：')));

    // 2. 紫微单盘（吉格受破 / 凶格救应 / 格局协同）
    const zw = (await calculate('ziwei', {
      birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      gender: 'male',
      question: '格局成败如何？',
    })) as any;
    const zwDigest = buildMethodSituationDigest('ziwei', zw.data, '格局成败如何？');
    assert.ok(zwDigest.some((l) => l.startsWith('命盘骨架：')));
    assert.ok(zwDigest.some((l) => l.startsWith('格局制衡：')));

    // 3. 奇门（含五不遇时 / 吉格折损 / 凶格救应）
    const qm = (await calculate('qimen', {
      currentTime: '2026-06-15T04:00:00Z',
      divinationTime: '2026-06-15T04:00:00Z',
      question: '这次合作能否顺利推进？',
    })) as any;
    const qmDigest = buildMethodSituationDigest('qimen', qm.data, '这次合作能否顺利推进？');
    assert.ok(qmDigest.some((l) => l.startsWith('局势总览：')));
    assert.ok(qmDigest.some((l) => l.startsWith('格局制衡：')));
    // 显式测试五不遇时进入局势要点
    const qmWubu = buildMethodSituationDigest(
      'qimen',
      { ...qm.data, specialConditions: { ...qm.data.specialConditions, isWuBuYuShi: true } },
      '能否推进？',
    );
    assert.ok(qmWubu.some((l) => l.includes('五不遇时')));

    // 4. 六爻（世应与动变制衡）
    const ly = (await calculate('liuyao', {
      currentTime: '2026-06-15T04:00:00Z',
      liuyao: { method: 'manual', yaos: [7, 8, 9, 7, 8, 6] },
      question: '近期求财能否落袋？',
    })) as any;
    const lyDigest = buildMethodSituationDigest('liuyao', ly.data, '近期求财能否落袋？');
    assert.ok(lyDigest.some((l) => l.startsWith('制衡要点：')));

    // 5. 大六壬（三传阶段制衡）
    const lr = (await calculate('liuren', {
      divinationTime: '2026-06-15T04:00:00Z',
      question: '这笔项目推进走势如何？',
    })) as any;
    const lrDigest = buildMethodSituationDigest('liuren', lr.data, '这笔项目推进走势如何？');
    assert.ok(lrDigest.some((l) => l.startsWith('三传制衡：')));

    // 6. 梅花易数（三阶段走势与月令制衡）
    const mh = (await calculate('meihua', {
      currentTime: '2026-06-15T04:00:00Z',
      meihua: { method: 'time' },
      question: '这次沟通结果如何？',
    })) as any;
    const mhDigest = buildMethodSituationDigest('meihua', mh.data, '这次沟通结果如何？');
    assert.ok(mhDigest.some((l) => l.startsWith('阶段制衡：')));
  });

  const NOW = '2026-06-15T08:00:00.000Z';

  test('金口诀：输出【四位生克与主客制衡关系】覆盖上下递生/克战链、主客偏向与用爻旺衰空亡', async () => {
    const res = await jinkoujue(
      {
        question: '问近期合作推进是否顺利',
        divinationTime: '2026-06-15T04:00:00.000Z',
        jinkoujue: { method: 'branch', branch: '申' },
      },
      NOW,
    );
    assert.match(res.prompt.text, /【四位生克与主客制衡关系】/);
    assert.match(res.prompt.text, /上下递生与克战链：/);
    assert.match(res.prompt.text, /主客体用制衡：/);
    assert.match(res.prompt.text, /用爻旺衰与空亡受制：/);

    if ('positions' in res.data) {
      const rel = analyzeJinkoujueRelations(res.data);
      assert.equal(rel.verticalPairs.length, 3);
      assert.equal(rel.verticalPairs[0].upper, '人元');
      assert.equal(rel.verticalPairs[0].lower, '贵神');
      assert.equal(rel.verticalPairs[1].upper, '贵神');
      assert.equal(rel.verticalPairs[1].lower, '将神');
      assert.equal(rel.verticalPairs[2].upper, '将神');
      assert.equal(rel.verticalPairs[2].lower, '地分');
      assert.equal(rel.usePosition, res.data.yinYangUse.usePosition);
    } else {
      assert.fail('单课应返回完整课盘');
    }
  });

  test('太乙神数：输出【主客算与将神制衡关系】覆盖主客算力对比、格象叠加与受迫助势条件', async () => {
    const yearRes = await taiyi(
      {
        question: '问本年大势攻守格局',
        taiyi: { scope: 'year', year: 2026 },
      },
      NOW,
    );
    assert.match(yearRes.prompt.text, /【主客算与将神制衡关系】/);
    assert.match(yearRes.prompt.text, /主客算力对比：/);
    assert.match(yearRes.prompt.text, /将神落宫与中宫状态：/);
    assert.match(yearRes.prompt.text, /格象叠加：/);
    assert.match(yearRes.prompt.text, /受迫与助势条件：.*三门.*阴阳和/);

    const dayRes = await taiyi(
      {
        question: '问当日行动主客强弱',
        taiyi: { scope: 'day', date: '2026-06-15T04:00:00.000Z' },
      },
      NOW,
    );
    assert.match(dayRes.prompt.text, /【主客算与将神制衡关系】/);
    assert.match(dayRes.prompt.text, /二目五行与日纳音：/);

    if ('chart' in dayRes.data) {
      const rel = analyzeTaiyiRelations(dayRes.data.chart as Parameters<typeof analyzeTaiyiRelations>[0]);
      assert.equal(rel.diff, dayRes.data.chart.lordCount - dayRes.data.chart.guestCount);
      assert.equal(rel.fiveGeneralsLaunched, dayRes.data.chart.conditions.fiveGenerals.launched);
    }
  });

  test('小六壬：三宫递进与体用制衡关系精准分类，三数起课清晰标注起课数', () => {
    // 连环递生 + 全程顺畅：大安(木,吉) → 速喜(火,吉) → 留连(土,迟滞) => 先顺后阻 + 连环递生
    const chain1 = analyzeXiaoliurenRelations({ month: '大安', day: '速喜', hour: '留连', hourBranch: '午' });
    assert.equal(chain1.trend, '先顺后阻');
    assert.match(chain1.chainFlow, /连环递生/);
    assert.equal(chain1.tiYongCode, '用生体'); // 午火生留连土

    // 先阻后通 + 体用比和：空亡(土,凶阻) → 赤口(金,凶阻) → 小吉(水,吉)，子时(水)
    const chain2 = analyzeXiaoliurenRelations({ month: '空亡', day: '赤口', hour: '小吉', hourBranch: '子' });
    assert.equal(chain2.trend, '先阻后通');
    assert.match(chain2.chainFlow, /连环递生/); // 土生金、金生水
    assert.equal(chain2.tiYongCode, '体用比和');

    // 中段波折、末宫复通 + 用克体：大安(木,吉) → 赤口(金,凶阻) → 大安(木,吉)，申时(金)
    const chain3 = analyzeXiaoliurenRelations({ month: '大安', day: '赤口', hour: '大安', hourBranch: '申' });
    assert.equal(chain3.trend, '中段波折、末宫复通');
    assert.equal(chain3.tiYongCode, '用克体');
    assert.ok(chain3.repeats.some((r) => r.includes('初/末同落大安')));

    const numRes = calculateXiaoliuren(
      {
        question: '问近期出行是否顺利',
        divinationTime: '2026-06-15T04:00:00.000Z',
        xiaoliuren: { numbers: [1, 3, 2] },
      },
      NOW,
    );
    assert.match(numRes.prompt.text, /起课方式：三数起课（1、3、2）/);
    assert.match(numRes.prompt.text, /【三宫与体用生克】/);
    assert.match(numRes.prompt.text, /五行生克：/);
    assert.match(numRes.prompt.text, /体用定性：/);
  });

  test('塔罗：输出【牌阵结构与牌间呼应关系】覆盖元素失衡、大阿卡纳占比、正逆张力与首尾演变', () => {
    // 2 张火元素（权杖王牌#23、权杖二#24）+ 1 张大阿卡纳（愚者#1），正-逆-正
    const mixed = calculateTarot(
      {
        question: '问近期项目推进状态',
        tarot: {
          spread: 'three',
          manualCards: [
            { id: 23, reversed: false },
            { id: 24, reversed: true },
            { id: 1, reversed: false },
          ],
        },
      },
      NOW,
    );
    assert.match(mixed.prompt.text, /【元素尊贵与牌阶群聚】/);
    assert.match(mixed.prompt.text, /同类强化/);
    assert.match(mixed.prompt.text, /大阿卡纳 1\/3、逆位 1\/3/);
    assert.match(mixed.prompt.text, /现在：权杖二（逆位）/);

    const majorOnly = calculateTarot(
      {
        question: '问阶段核心课题',
        tarot: {
          deckScope: 'major',
          spread: 'three',
          manualCards: [
            { id: 1, reversed: true },
            { id: 2, reversed: true },
            { id: 3, reversed: true },
          ],
        },
      },
      NOW,
    );
    const rel = analyzeTarotRelations(majorOnly.data.cards);
    assert.equal(rel.majorCount, 3);
    assert.equal(rel.majorRatio, 100);
    assert.equal(rel.reversedCount, 3);
    assert.match(rel.text, /全为大阿卡纳/);
    assert.match(rel.text, /全逆位/);
  });

  test('雷诺曼：修复大桌宫位编号错用 card.id 的 bug，并输出【牌阵结构与牌间呼应关系】', () => {
    // 倒序 36 张牌：第 1 宫（骑士宫）落入 #36 十字架
    const reversedIds = Array.from({ length: 36 }, (_, i) => 36 - i);
    const grand = calculateLenormand(
      {
        question: '问整体局势与人物关系',
        lenormand: { spread: 'grandTableau', manualCardIds: reversedIds },
      },
      NOW,
    );
    assert.match(grand.prompt.text, /十字架（#36）[\s\S]*落第1宫（骑士宫）/, '第1宫落牌必须标为落第1宫，不能误标为落第36宫');
    assert.doesNotMatch(grand.prompt.text, /落第36宫（骑士宫）/);
    assert.match(grand.prompt.text, /【牌阵结构与牌间呼应关系】/);
    assert.match(grand.prompt.text, /核心人物指示牌：.*女士落第8宫.*男士落第9宫/);

    // 三牌阵：太阳(#31 顺畅) + 云(#6 阻滞) + 星星(#16 顺畅)
    const three = calculateLenormand(
      {
        question: '问合作进展',
        lenormand: { spread: 'three', manualCardIds: [31, 6, 16] },
      },
      NOW,
    );
    const rel = analyzeLenormandRelations('three', three.data.cards, three.data.combinations);
    assert.equal(rel.positiveCount, 2);
    assert.equal(rel.challengingCount, 1);
    assert.equal(rel.valenceTilt, '顺畅占优');
    assert.match(grand.prompt.text, /【牌面组合】/);
    assert.doesNotMatch(three.prompt.text, /【牌面组合】/);
    assert.match(three.prompt.text, /首尾镜像对读：起因太阳 ↔ 走向星星/);
  });

  test('姓名学：修复多音姓氏谐音判定，并输出【音形义与三才喜忌制衡关系】', async () => {
    // 多音姓氏读音谐音判定：曾(zēng) 与 增(zēng) 完全同音 -50，与 层(céng) 无冲突 0
    assert.equal(evaluateNamingHomophonePenalty('zēng', 'zēng'), -50);
    assert.equal(evaluateNamingHomophonePenalty('zēng', 'céng'), 0);
    assert.equal(evaluateNamingHomophonePenalty('shàn', 'shān'), -30);

    // 单名分析（带出生资料）
    const nameRes = await chineseName({
      fullName: '曾增安',
      birth: { year: 1995, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      question: '分析该姓名的音形义与三才喜忌配合',
    });
    assert.match(nameRes.prompt.text, /【音形义与三才喜忌制衡关系】/);
    assert.match(nameRes.prompt.text, /三才五格流通：/);
    assert.match(nameRes.prompt.text, /音形义与谐音检查：.*曾增（完全同音 zēng）/);
    assert.match(nameRes.prompt.text, /喜忌五行制衡：.*涉忌神冲突：/);

    // 起名推荐（带出生资料 + 50 候选仍保持紧凑）
    const namingRes = await chineseNaming({
      surname: '曾',
      birth: { year: 1995, month: 6, day: 15, clock: { kind: 'exact', hour: 10, minute: 0, second: 0 }, timezone: 8 },
      limit: 50,
      question: '为新生儿推荐合适名字',
    });
    assert.match(namingRes.prompt.text, /【音形义与三才喜忌制衡关系】/);
    assert.match(namingRes.prompt.text, /三才流通统计：/);
    assert.match(namingRes.prompt.text, /音形义与谐音检查：/);
    assert.match(namingRes.prompt.text, /喜忌五行制衡：/);
    assert.match(namingRes.prompt.text, /前列候选制衡速览：/);
    assert.ok(namingRes.prompt.text.length < 30000, `50 候选提示词应保持紧凑，实际长度 ${namingRes.prompt.text.length}`);
  });
});

describe("synastry symmetry and digests", () => {
  const fixedNow = '2026-06-15T04:00:00Z';

  test('八字合盘对称性、有向性、年度同步与自动岁运配偶星各自日主基准', async () => {
    // 1990-05-15 14:30 男 (庚午 辛巳 庚辰 癸未, 日主庚) vs 1992-08-12 09:00 女 (壬申 戊申 己未 己巳, 日主己)
    // 2026 丙午年：对庚日主丙为七杀、午中丁己正官正印（无男方财星）；对己日主丙为正印、午为禄（无女方官杀）
    // 另选 1990-02-10 10:00 甲日主男 + 1992-08-12 09:00 辛/己日主女，校验对调后全部指标严格对称/对调
    const pA = {
      name: '甲君',
      gender: 'male' as const,
      year: 1990,
      month: 5,
      day: 15,
      clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 },
      timezone: 8,
    };
    const pB = {
      name: '乙君',
      gender: 'female' as const,
      year: 1992,
      month: 8,
      day: 12,
      clock: { kind: 'exact' as const, hour: 9, minute: 0, second: 0 },
      timezone: 8,
    };
    const baseInput = {
      question: '请综合看两人合婚与多年流年同步情况',
      currentTime: fixedNow,
      relationship: 'marriage' as const,
      syncYears: { startYear: 2026, endYear: 2028 },
    };

    const ab = await calculate('bazi-synastry', { ...baseInput, person1: pA, person2: pB });
    const ba = await calculate('bazi-synastry', { ...baseInput, person1: pB, person2: pA });

    const cAB = ab.data.compatibility!;
    const cBA = ba.data.compatibility!;

    // 对称指标严格一致
    assert.equal(cAB.synastryBalance.harmonyCount, cBA.synastryBalance.harmonyCount);
    assert.equal(cAB.synastryBalance.clashHarmCount, cBA.synastryBalance.clashHarmCount);
    assert.equal(cAB.synastryBalance.netHarmonyCount, cBA.synastryBalance.netHarmonyCount);
    assert.equal(cAB.synastryBalance.netClashHarmCount, cBA.synastryBalance.netClashHarmCount);
    assert.equal(cAB.synastryBalance.overallBalanceTag, cBA.synastryBalance.overallBalanceTag);
    assert.equal(cAB.synastryBalance.dayPillarPattern, cBA.synastryBalance.dayPillarPattern);
    assert.equal(cAB.spousePalaceDeep.isTianDeHe, cBA.spousePalaceDeep.isTianDeHe);
    assert.equal(cAB.spousePalaceDeep.isTianKeDiChong, cBA.spousePalaceDeep.isTianKeDiChong);
    assert.equal(cAB.usefulGodComplementarity.level, cBA.usefulGodComplementarity.level);

    // 有向指标精确对调
    assert.equal(cAB.dayMasterRelation.person1ToPerson2, cBA.dayMasterRelation.person2ToPerson1);
    assert.equal(cAB.dayMasterRelation.person2ToPerson1, cBA.dayMasterRelation.person1ToPerson2);
    assert.equal(cAB.dayMasterRelation.person2AsPerson1TenGod, cBA.dayMasterRelation.person1AsPerson2TenGod);
    assert.equal(cAB.dayMasterRelation.person1AsPerson2TenGod, cBA.dayMasterRelation.person2AsPerson1TenGod);
    assert.deepEqual(cAB.finalUsefulGodCoverage.person1FromPerson2, cBA.finalUsefulGodCoverage.person2FromPerson1);
    assert.deepEqual(cAB.finalUsefulGodCoverage.person2FromPerson1, cBA.finalUsefulGodCoverage.person1FromPerson2);

    const dirSwap: Record<string, string> = {
      '单向补益（第一人补第二人）': '单向补益（第二人补第一人）',
      '单向补益（第二人补第一人）': '单向补益（第一人补第二人）',
      '双向互补': '双向互补',
      '未见有效互补': '未见有效互补',
      '用神未完整裁定': '用神未完整裁定',
    };
    assert.equal(cBA.synastryBalance.usefulDirection, dirSwap[cAB.synastryBalance.usefulDirection]);

    // 年度同步精确对称与对调
    assert.equal(cAB.annualSync!.years.length, cBA.annualSync!.years.length);
    for (let i = 0; i < cAB.annualSync!.years.length; i++) {
      const yAB = cAB.annualSync!.years[i]!;
      const yBA = cBA.annualSync!.years[i]!;
      assert.equal(yAB.year, yBA.year);
      assert.equal(yAB.yearGanZhi, yBA.yearGanZhi);
      assert.equal(yAB.syncAssessment, yBA.syncAssessment);
      assert.equal(yAB.resonanceWindow, yBA.resonanceWindow);
      assert.deepEqual(yAB.person1, yBA.person2);
      assert.deepEqual(yAB.person2, yBA.person1);
    }

    // 自动岁运参考（无 syncYears 时走 bazi-synastry-fortune.ts）：不同日主对调后“同步动婚引动/同步冲克共振”必须严格一致
    const autoAB = await calculate('bazi-synastry', {
      question: '2026年到2029年感情婚期走势如何？',
      currentTime: '2026-06-15T04:00:00Z',
      relationship: 'marriage',
      person1: {
        name: '甲男',
        gender: 'male',
        year: 1991,
        month: 4,
        day: 8,
        clock: { kind: 'exact', hour: 10, minute: 0, second: 0 },
        timezone: 8,
      },
      person2: {
        name: '乙女',
        gender: 'female',
        year: 1993,
        month: 10,
        day: 12,
        clock: { kind: 'exact', hour: 15, minute: 0, second: 0 },
        timezone: 8,
      },
    });
    const autoBA = await calculate('bazi-synastry', {
      question: '2026年到2029年感情婚期走势如何？',
      currentTime: '2026-06-15T04:00:00Z',
      relationship: 'marriage',
      person1: {
        name: '乙女',
        gender: 'female',
        year: 1993,
        month: 10,
        day: 12,
        clock: { kind: 'exact', hour: 15, minute: 0, second: 0 },
        timezone: 8,
      },
      person2: {
        name: '甲男',
        gender: 'male',
        year: 1991,
        month: 4,
        day: 8,
        clock: { kind: 'exact', hour: 10, minute: 0, second: 0 },
        timezone: 8,
      },
    });
    const extractTriggers = (text: string) =>
      [...text.matchAll(/(\d{4}\S{2}年：[^。\n]*(?:同步动婚引动|同步冲克共振)[^。\n]*)/g)].map((m) => m[1]);
    assert.deepEqual(extractTriggers(autoAB.prompt.text), extractTriggers(autoBA.prompt.text));

    // 未知出生时辰优雅降级
    const unknownRes = await calculate('bazi-synastry', {
      question: '看双方合婚',
      currentTime: fixedNow,
      person1: { ...pA, clock: { kind: 'unknown' } },
      person2: pB,
    });
    assert.equal(unknownRes.data.compatibility, null);
    assert.ok(unknownRes.data.candidateComparison);
    assert.equal(buildBaziSynastryPromptMeta(unknownRes.data).uncertainTime, true);
    assert.match(unknownRes.prompt.text, /【八字双盘候选比较】/);
  });

  test('紫微合盘对称性、飞化方向对调、年度重叠及未知时辰降级', async () => {
    const birthA = { year: 1990, month: 5, day: 15, clock: { kind: 'exact' as const, hour: 14, minute: 30, second: 0 }, timezone: 8 };
    const birthB = { year: 1992, month: 8, day: 12, clock: { kind: 'exact' as const, hour: 9, minute: 0, second: 0 }, timezone: 8 };
    const base = {
      question: '双方感情合婚与多年运限共振如何？',
      currentTime: fixedNow,
      relationship: 'marriage' as const,
      syncYears: { startYear: 2026, endYear: 2028 },
    };
    const ab = await calculate('ziwei-synastry', {
      ...base,
      person1: { name: '张三', gender: 'male', birth: birthA },
      person2: { name: '李四', gender: 'female', birth: birthB },
    });
    const ba = await calculate('ziwei-synastry', {
      ...base,
      person1: { name: '李四', gender: 'female', birth: birthB },
      person2: { name: '张三', gender: 'male', birth: birthA },
    });

    const selAB = ab.data.selected!;
    const selBA = ba.data.selected!;
    assert.equal(selAB.evidence.overlays.length, selBA.evidence.overlays.length);

    // 同支叠合集合对称
    const overlayPairs = (overlays: typeof selAB.evidence.overlays, flip: boolean) =>
      overlays
        .filter((o) => o.sourcePerson === 'person1')
        .map((o) => flip
          ? `${o.earthlyBranch}:${o.targetPalace}->${o.sourcePalace}`
          : `${o.earthlyBranch}:${o.sourcePalace}->${o.targetPalace}`)
        .sort();
    assert.deepEqual(overlayPairs(selAB.evidence.overlays, false), overlayPairs(selBA.evidence.overlays, true));

    // 飞禄与飞忌方向精准对调
    const fbAB = selAB.evidence.flyingBalance;
    const fbBA = selBA.evidence.flyingBalance;
    assert.deepEqual(fbAB.p1ToP2Lu, fbBA.p2ToP1Lu);
    assert.deepEqual(fbAB.p2ToP1Lu, fbBA.p1ToP2Lu);
    const luSwap: Record<string, string> = {
      '单向飞禄牵引（第一人→第二人）': '单向飞禄牵引（第二人→第一人）',
      '单向飞禄牵引（第二人→第一人）': '单向飞禄牵引（第一人→第二人）',
      '双向互禄': '双向互禄',
      '未见核心宫位互禄': '未见核心宫位互禄',
    };
    assert.equal(fbBA.luPattern, luSwap[fbAB.luPattern]);

    const jiSig = (list: typeof fbAB.jiModulations, dir: 'person1->person2' | 'person2->person1') =>
      list
        .filter((j) => j.direction === dir)
        .map((j) => `${j.sourceType}:${j.sourcePalace}:${j.star}->${j.targetPalace}(${j.targetBranch}):${j.status}`)
        .sort();
    assert.deepEqual(jiSig(fbAB.jiModulations, 'person1->person2'), jiSig(fbBA.jiModulations, 'person2->person1'));
    assert.deepEqual(jiSig(fbAB.jiModulations, 'person2->person1'), jiSig(fbBA.jiModulations, 'person1->person2'));

    // 年度运限同步对调
    for (let i = 0; i < ab.data.annualSync!.years.length; i++) {
      const yAB = ab.data.annualSync!.years[i]!;
      const yBA = ba.data.annualSync!.years[i]!;
      assert.equal(yAB.status, 'ok');
      assert.equal(yBA.status, 'ok');
      if (yAB.status === 'ok' && yBA.status === 'ok') {
        assert.equal(yAB.decadalOverlap.sameDecadalBranch, yBA.decadalOverlap.sameDecadalBranch);
        assert.equal(yAB.decadalOverlap.person1DecadalOnPerson2Palace, yBA.decadalOverlap.person2DecadalOnPerson1Palace);
        assert.equal(yAB.decadalOverlap.person2DecadalOnPerson1Palace, yBA.decadalOverlap.person1DecadalOnPerson2Palace);
        assert.equal(yAB.yearlyOverlap.sameBranch, yBA.yearlyOverlap.sameBranch);
        assert.equal(yAB.yearlyOverlap.person1YearlyOnPerson2Palace, yBA.yearlyOverlap.person2YearlyOnPerson1Palace);
        assert.equal(yAB.yearlyOverlap.person2YearlyOnPerson1Palace, yBA.yearlyOverlap.person1YearlyOnPerson2Palace);
      }
    }

    // 未知出生时辰降级
    const unknown = await calculate('ziwei-synastry', {
      question: '合盘测试',
      currentTime: fixedNow,
      person1: { name: '张三', gender: 'male', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'unknown' }, timezone: 8 } },
      person2: { name: '李四', gender: 'female', birth: birthB },
    });
    assert.equal(unknown.data.selected, null);
    assert.ok(unknown.data.comparison);
    assert.equal(buildZiweiSynastryPromptMeta(unknown.data, fixedNow).uncertainTime, true);
  });

  test('西洋星盘合盘对称性（组合盘/Davison/外行星同步）、有向落宫与马克思盘对调', async () => {
    const astroA = { name: '甲方', year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4, coordinateAccuracy: 'user-provided' as const };
    const astroB = { name: '乙方', year: 1992, month: 8, day: 12, hour: 9, minute: 0, timezone: 8, latitude: 31.23, longitude: 121.47, coordinateAccuracy: 'administrative-center' as const };
    const base = {
      question: '双人关系与外行星同步行运如何？',
      referenceTime: fixedNow,
      syncYears: { startYear: 2026, endYear: 2028 },
    };
    const ab = await calculate('astrolabe-synastry', { ...base, person1: astroA, person2: astroB });
    const ba = await calculate('astrolabe-synastry', { ...base, person1: astroB, person2: astroA });

    // 对称：相位数量、组合盘、Davison 时空盘、年度同步共同引动星严格一致
    assert.equal(ab.data.counts.matchedAspects, ba.data.counts.matchedAspects);
    assert.deepEqual(ab.data.composite, ba.data.composite);
    assert.equal(ab.data.davison!.utcDateTime, ba.data.davison!.utcDateTime);
    assert.equal(ab.data.davison!.ascendant?.sign, ba.data.davison!.ascendant?.sign);
    assert.equal(
      Number(ab.data.davison!.ascendant?.degreeInSign.toFixed(6)),
      Number(ba.data.davison!.ascendant?.degreeInSign.toFixed(6)),
    );

    // 有向：落宫、接纳、马克思盘、行运、年度同步精确对调
    const overlaysFor = (overlays: typeof ab.data.overlays, visitor: 'person1' | 'person2') =>
      overlays.filter((o) => o.visitor === visitor).map((o) => `${o.point}:${o.house}`).sort();
    assert.deepEqual(overlaysFor(ab.data.overlays, 'person1'), overlaysFor(ba.data.overlays, 'person2'));
    assert.deepEqual(overlaysFor(ab.data.overlays, 'person2'), overlaysFor(ba.data.overlays, 'person1'));

    assert.equal(ab.data.marks!.person1ToPerson2.utcDateTime, ba.data.marks!.person2ToPerson1.utcDateTime);
    assert.equal(ab.data.marks!.person2ToPerson1.utcDateTime, ba.data.marks!.person1ToPerson2.utcDateTime);

    assert.deepEqual(ab.data.transits!.toPerson1, ba.data.transits!.toPerson2);
    assert.deepEqual(ab.data.transits!.toPerson2, ba.data.transits!.toPerson1);

    for (let i = 0; i < ab.data.annualSync!.years.length; i++) {
      const yAB = ab.data.annualSync!.years[i]!;
      const yBA = ba.data.annualSync!.years[i]!;
      assert.deepEqual(yAB.sharedBodies, yBA.sharedBodies);
      assert.deepEqual(yAB.toPerson1, yBA.toPerson2);
      assert.deepEqual(yAB.toPerson2, yBA.toPerson1);
    }

    // 非精确坐标边界提示
    assert.ok(ab.data.limitations.some((l) => l.includes('出生地坐标精度未经确认或为近似值')));
  });

  test('宿曜双人三九方向性、猛恶宿居安位不误判及未知时辰降级', async () => {
    // 1990-03-01 (农历二月初五，毕宿[17]·安重) vs 1990-02-26 (农历二月初二，娄宿[14]·急速)
    // 1990-05-15 (农历四月廿一，虚宿·猛恶? 实际查出来直接对比)
    // 1990-03-11: 二月十五 张宿/翼宿; 找一个 猛恶宿(如参/柳/鬼/尾/箕/壁等) 与 和善宿 构成 安坏 关系
    // 查《宿曜经》27宿索引：角0(和善), 亢1(和善)... 房3(和善), 心4(猛恶?), 尾5(猛恶)...
    // 1990-03-04 (二月初八 -> 参宿) vs 1990-03-01 (二月初五 -> 毕宿)
    const pA = { name: '甲甲', year: 1990, month: 3, day: 1, timezone: 8 };
    const pB = { name: '乙乙', year: 1990, month: 3, day: 4, timezone: 8 };
    const ab = await calculate('suyao', {
      question: '双方三九星宿关系与流日如何？',
      currentTime: fixedNow,
      person1: pA,
      person2: pB,
    });
    const ba = await calculate('suyao', {
      question: '双方三九星宿关系与流日如何？',
      currentTime: fixedNow,
      person1: pB,
      person2: pA,
    });

    const relAB = ab.data.synastry!.lunarRelation;
    const relBA = ba.data.synastry!.lunarRelation;
    assert.equal(relAB.relationType, relBA.relationType);
    assert.equal(relAB.distance, relBA.distance);
    assert.equal(relAB.aSeesB, relBA.bSeesA);
    assert.equal(relAB.bSeesA, relBA.aSeesB);
    assert.equal(relAB.aRoleLabel, relBA.bRoleLabel);
    assert.equal(relAB.bRoleLabel, relBA.aRoleLabel);

    // 猛恶宿居安位测试：找一对「猛恶宿为安方、非猛恶宿为坏方」的日期（如柳6[毒害]/鬼5/星7/参3[猛恶?]/尾3[猛恶?]）
    // 直接构造：已知角(0)=和善，房(3)=和善，尾(5)=刚柔? 用日期实跑若命中猛恶居安，不应输出“猛恶宿居主导/坏位”
    const pAn = { name: '安方甲', year: 1990, month: 2, day: 25, timezone: 8 }; // 农历二月初一 奎(13) -> d=0
    const pHuai = { name: '坏方乙', year: 1990, month: 3, day: 10, timezone: 8 }; // 二月十四 翼(26)?
    const checkAnHuai = await calculate('suyao', {
      question: '关系配对',
      currentTime: fixedNow,
      person1: pAn,
      person2: pHuai,
    });
    if (checkAnHuai.data.synastry?.lunarRelation.bSeesA === '安'
      && checkAnHuai.data.person1.lunarMansion.category7.includes('猛恶')
      && !checkAnHuai.data.person2.lunarMansion.category7.includes('猛恶')) {
      assert.doesNotMatch(checkAnHuai.prompt.text, /猛恶宿居主导\/坏位/);
    }

    // 未知出生时辰（未传 hour）优雅降级
    assert.equal(ab.data.person1.clockProvided, false);
    assert.equal(ab.data.person2!.clockProvided, false);
    assert.match(ab.prompt.text, /未提供出生时辰/);
  });

  test('人类图双人合图对称性（电磁/伴侣/中心）与有向通道（主导/妥协）精确对调及近似坐标降级', async () => {
    const bA = { name: '甲图', year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4, coordinateAccuracy: 'unspecified' as const };
    const bB = { name: '乙图', year: 1992, month: 8, day: 12, hour: 9, minute: 0, timezone: 8, latitude: 31.23, longitude: 121.47, coordinateAccuracy: 'administrative-center' as const };
    const ab = await calculate('human-design', { question: '双人合图通道与中心互动', currentTime: fixedNow, birth: bA, birth2: bB });
    const ba = await calculate('human-design', { question: '双人合图通道与中心互动', currentTime: fixedNow, birth: bB, birth2: bA });

    const cAB = ab.data.composite!;
    const cBA = ba.data.composite!;

    assert.equal(cAB.centerRatio, cBA.centerRatio);
    assert.deepEqual(cAB.combinedDefinedCenters, cBA.combinedDefinedCenters);
    assert.deepEqual(cAB.combinedOpenCenters, cBA.combinedOpenCenters);
    assert.deepEqual(cAB.newlyDefinedCenters, cBA.newlyDefinedCenters);
    assert.deepEqual(cAB.sharedDefinedCenters, cBA.sharedDefinedCenters);
    assert.deepEqual(cAB.singleDefinedCenters, cBA.singleDefinedCenters);

    // 电磁/伴侣/主导/妥协通道 ID 严格一致
    for (const kind of ['electromagnetic', 'companionship', 'dominance', 'compromise'] as const) {
      assert.deepEqual(
        cAB.channels[kind].map((c) => c.id),
        cBA.channels[kind].map((c) => c.id),
      );
    }
    // 电磁通道闸门贡献方精确对调
    for (let i = 0; i < cAB.channels.electromagnetic.length; i++) {
      assert.deepEqual(cAB.channels.electromagnetic[i]!.person1Gates, cBA.channels.electromagnetic[i]!.person2Gates);
      assert.deepEqual(cAB.channels.electromagnetic[i]!.person2Gates, cBA.channels.electromagnetic[i]!.person1Gates);
    }
    // 主导与妥协方精确对调
    const flipSide = (s?: 'person1' | 'person2') => (s === 'person1' ? 'person2' : s === 'person2' ? 'person1' : undefined);
    for (const kind of ['dominance', 'compromise'] as const) {
      for (let i = 0; i < cAB.channels[kind].length; i++) {
        assert.equal(cAB.channels[kind][i]!.dominantSide, flipSide(cBA.channels[kind][i]!.dominantSide));
        assert.equal(cAB.channels[kind][i]!.compromisedSide, flipSide(cBA.channels[kind][i]!.compromisedSide));
      }
    }
    // 非精确坐标仍可出盘并附带精确医院记录时间临界声明
    assert.ok(ab.data.limitations.some((l) => l.includes('精确医院记录时间') || l.includes('临界边缘')));
  });

  test('玛雅双人（只读）合盘 Kin 严格对称及 2/29 闰日无时辰候选降级', async () => {
    const pA = { name: '玛甲', year: 1990, month: 5, day: 15 };
    const pB = { name: '玛乙', year: 1992, month: 8, day: 12 };
    const ab = await calculate('maya', { question: '双人合盘 Kin 如何？', currentTime: fixedNow, person1: pA, person2: pB });
    const ba = await calculate('maya', { question: '双人合盘 Kin 如何？', currentTime: fixedNow, person1: pB, person2: pA });

    assert.equal(ab.data.composite!.compositeKin, ba.data.composite!.compositeKin);
    assert.equal(ab.data.composite!.compositeNode.fullName, ba.data.composite!.compositeNode.fullName);
    assert.deepEqual(
      [...ab.data.composite!.relationshipHints].sort(),
      [...ba.data.composite!.relationshipHints].sort(),
    );

    // 2/29 闰日未知时辰生成双候选
    const leapUnknown = await calculate('maya', {
      question: '闰日双人合盘',
      currentTime: fixedNow,
      person1: { year: 2000, month: 2, day: 29 },
      person2: { year: 1996, month: 2, day: 29 },
    });
    assert.equal(leapUnknown.data.natalKinCandidates?.length, 2);
    assert.equal(leapUnknown.data.composite?.partnerNatalKinCandidates?.length, 2);
  });

  test('印度占星双人（只读）Ashtakoota 无性别对称分严格相等、男女视角及 Manglik 精准对调', async () => {
    const vA = { name: '印甲', gender: 'male' as const, year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 };
    const vB = { name: '印乙', gender: 'female' as const, year: 1992, month: 8, day: 12, hour: 9, minute: 0, timezone: 8, latitude: 31.23, longitude: 121.47 };

    const abSym = await calculate('vedic', { question: '八部合婚如何？', currentTime: fixedNow, birth: vA, birth2: vB });
    const baSym = await calculate('vedic', { question: '八部合婚如何？', currentTime: fixedNow, birth: vB, birth2: vA });

    assert.equal(abSym.data.synastry!.perspectiveScores.symmetric, baSym.data.synastry!.perspectiveScores.symmetric);
    assert.equal(abSym.data.synastry!.p1AsGroomTotalScore, baSym.data.synastry!.p2AsGroomTotalScore);
    assert.equal(abSym.data.synastry!.p2AsGroomTotalScore, baSym.data.synastry!.p1AsGroomTotalScore);
    assert.equal(abSym.data.synastry!.mutual_manglik_cancellation, baSym.data.synastry!.mutual_manglik_cancellation);
    assert.equal(abSym.data.synastry!.hasUnresolvedManglik, baSym.data.synastry!.hasUnresolvedManglik);

    const abGroom = await calculate('vedic', {
      question: '男方视角合婚',
      currentTime: fixedNow,
      birth: vA,
      birth2: vB,
      options: { perspective: 'p1_as_groom' },
    });
    const baGroom = await calculate('vedic', {
      question: '同方向对调视角合婚',
      currentTime: fixedNow,
      birth: vB,
      birth2: vA,
      options: { perspective: 'p2_as_groom' },
    });
    assert.equal(abGroom.data.synastry!.totalScore, baGroom.data.synastry!.totalScore);
    assert.deepEqual(
      abGroom.data.synastry!.kootas.map((k) => k.score),
      baGroom.data.synastry!.kootas.map((k) => k.score),
    );
  });

  test('situation-digest 非锁定术数信息密度升级（印占/七政/宿曜/阳宅三要/五郁/合盘年度/牌卡签诗）', async () => {
    // 1. 印占：五要历、BhavaBala、功能吉凶、双人八部合婚
    const vRes = await calculate('vedic', {
      question: '命格与合婚如何？',
      currentTime: fixedNow,
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
      birth2: { year: 1992, month: 8, day: 12, hour: 9, minute: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
    });
    const vDigest = buildMethodSituationDigest('vedic', vRes.data).join('\n');
    assert.match(vDigest, /五要历与宫力：.*宫.*宫/);
    assert.match(vDigest, /功能吉凶：.*功能吉星/);
    assert.match(vDigest, /合婚要点：八部合婚/);

    // 2. 七政：顶度与伏留、五星动静
    const qzRes = await calculate('qizheng', {
      question: '星曜格局如何？',
      currentTime: fixedNow,
      birth: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
    });
    const qzDigest = buildMethodSituationDigest('qizheng', qzRes.data).join('\n');
    assert.match(qzDigest, /顶度与伏留：/);

    // 3. 宿曜：双口径、密日/特日、凌犯与流年流月流日
    const syRes = await calculate('suyao', {
      question: '今日凌犯与三九关系？',
      person1: { year: 1990, month: 3, day: 1, timezone: 8 },
      person2: { year: 1992, month: 8, day: 12, timezone: 8 },
      targetDate: { year: 2024, month: 2, day: 25 },
    });
    const syDigest = buildMethodSituationDigest('suyao', syRes.data).join('\n');
    assert.match(syDigest, /双口径与特日：.*甘露吉祥日/);
    assert.match(syDigest, /岁运与凌犯：流年.*流月.*流日/);

    // 4. 八宅与住宅：阳宅三要及灶落乾宫禁忌
    const bzSanYaoQ = '门在东、主卧在北、灶在西北，请看吉凶';
    const bzRes = await calculate('bazhai', {
      question: bzSanYaoQ,
      person: { kind: 'gua', mingGua: '坎' },
      house: { kind: 'mountain', sitMountain: '子' },
    });
    const bzDigest = buildMethodSituationDigest('bazhai', bzRes.data, bzSanYaoQ).join('\n');
    assert.match(bzDigest, /阳宅三要：.*灶落乾宫（火烧天门）/);

    const resiRes = await calculate('residential', {
      question: bzSanYaoQ,
      person: { kind: 'gua', mingGua: '坎' },
      orientation: { kind: 'mountain', sitMountain: '子' },
      construction: { year: 2020 },
    });
    const resiDigest = buildMethodSituationDigest('residential', resiRes.data, bzSanYaoQ).join('\n');
    assert.match(resiDigest, /阳宅三要：.*灶落乾宫（火烧天门）/);

    // 5. 五运六气：五郁与胜复
    const wyRes = await calculate('wuyun-liuqi', { question: '今年五运六气如何？', wuyun: { year: 2026 } });
    const wyDigest = buildMethodSituationDigest('wuyun-liuqi', wyRes.data).join('\n');
    assert.match(wyDigest, /五郁胜复：.*治则「/);

    // 6. 塔罗 / 雷诺曼（大桌）/ 卢恩 / 紫微牌 / 牙牌 / 三山灵签 / 诸葛神数 / 合盘年度共振
    const runesRes = await calculate('runes', {
      question: '近期进展如何？',
      currentTime: fixedNow,
      runes: { spread: 'three', selectionMode: 'manual', manualRunes: [{ id: 'fehu' }, { id: 'isa' }, { id: 'kenaz' }] },
    });
    assert.match(buildMethodSituationDigest('runes', runesRes.data).join('\n'), /符阵结构：/);

    const ziweiCardsRes = await calculate('ziwei-cards', {
      question: '近期进展如何？',
      currentTime: fixedNow,
      ziweiCards: { spread: 'three', selectionMode: 'manual', manualCardIds: ['ziwei', 'tianji', 'taiyang'] },
    });
    assert.match(buildMethodSituationDigest('ziwei-cards', ziweiCardsRes.data).join('\n'), /四化与组合：/);

    const baziSynRes = await calculate('bazi-synastry', {
      question: '合婚与年度共振',
      currentTime: fixedNow,
      person1: { gender: 'male', year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 },
      person2: { gender: 'female', year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 },
      syncYears: { startYear: 2026, endYear: 2028 },
    });
    assert.match(buildMethodSituationDigest('bazi-synastry', baziSynRes.data).join('\n'), /年度共振：/);

    const ziweiSynRes = await calculate('ziwei-synastry', {
      question: '合婚与年度运限',
      currentTime: fixedNow,
      person1: { gender: 'male', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } },
      person2: { gender: 'female', birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } },
      syncYears: { startYear: 2026, endYear: 2028 },
    });
    assert.match(buildMethodSituationDigest('ziwei-synastry', ziweiSynRes.data).join('\n'), /年度运限共振：/);

    const astroSynRes = await calculate('astrolabe-synastry', {
      question: '合盘同步与组合盘',
      currentTime: fixedNow,
      person1: { year: 1990, month: 5, day: 15, hour: 14, minute: 30, timezone: 8, latitude: 39.9, longitude: 116.4 },
      person2: { year: 1992, month: 8, day: 12, hour: 9, minute: 0, timezone: 8, latitude: 31.23, longitude: 121.47 },
      syncYears: { startYear: 2026, endYear: 2028 },
    });
    assert.match(buildMethodSituationDigest('astrolabe-synastry', astroSynRes.data).join('\n'), /组合与同步：/);

    const gtRes = await calculate('lenormand', {
      question: '大桌宫链如何？',
      currentTime: fixedNow,
      lenormand: { spread: 'grandTableau', selectionMode: 'manual', manualCardIds: Array.from({ length: 36 }, (_, i) => i + 1) },
    });
    assert.match(buildMethodSituationDigest('lenormand', gtRes.data).join('\n'), /大桌宫链：/);

    const yapaiRes = await calculate('yapai', {
      question: '看今日走势',
      currentTime: fixedNow,
      yapai: { spread: 'classic-three', selectionMode: 'manual', manualTileIds: [1, 2, 3, 4, 5, 6, 7, 8, 9] },
    });
    assert.match(buildMethodSituationDigest('yapai', yapaiRes.data).join('\n'), /点数结构：总/);

    const ssgwRes = await calculate('ssgw', { question: '求签问事', currentTime: fixedNow, ssgw: { method: 'manual', number: 70 } });
    const ssgwDigest = buildMethodSituationDigest('ssgw', ssgwRes.data).join('\n');
    assert.match(ssgwDigest, /灵签主线：/);
    assert.doesNotMatch(ssgwDigest, /。。/);

    const zhugeCoins = await calculate('zhuge', { question: '铜钱占断', currentTime: fixedNow, zhuge: { method: 'coins', pattern: '10110' } });
    assert.match(buildMethodSituationDigest('zhuge', zhugeCoins.data).join('\n'), /3阳2阴/);

    // 7. astrolabe-range 合同文案兼容
    const rangeRes = await calculate('astrolabe-range', {
      question: '范围边界校验',
      currentTime: fixedNow,
      birth: { year: 2024, month: 2, day: 19, hour: 11, minute: 24, second: 48, latitude: 39.9, longitude: 116.4, timezone: 8 },
      range: { start: '2024-02-19T11:24:48+08:00', end: '2024-02-19T11:24:56+08:00', pageSize: 2 },
    });
    assert.match(buildMethodSituationDigest('astrolabe-range', rangeRes.data).join('\n'), /本页覆盖 2 秒，全区间共 8 秒/);
  });
});
