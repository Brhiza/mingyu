import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { threadCpuUsage } from 'node:process';
import test from 'node:test';
import worker from '../src/worker';
import { measureSitDirection } from '../src/systems/compass';
import { promptForSavedResidential, residential } from '../src/systems/residential';
import { promptForSavedXuankong, xuankong } from '../src/systems/xuankong';
import { castleGate } from '../src/systems/xuankong/castle-gate';
import { calculateXuanKongPlate } from '../src/systems/xuankong/foundation';
import { createSurnameStrokeScorer, evaluateStrokeScore } from '../src/systems/naming-foundation';

const yearOf = (yun: number) => 1869 + (yun - 1) * 20;
const stars = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const palaceMountains = ['壬子癸', '未坤申', '甲卯乙', '辰巽巳', '', '戌乾亥', '庚酉辛', '丑艮寅', '丙午丁'];
const palaceKeys = ['kan', 'kun', 'zhen', 'xun', 'center', 'qian', 'dui', 'gen', 'li'];
// 独立按元旦宫排好三元龙的替星及阴阳。原典〈挨星口诀〉武曲含戌，右弼四山。
const replacements = [[2, 1, 1], [2, 2, 1], [1, 2, 2], [6, 6, 6], [], [6, 6, 6], [9, 7, 7], [7, 7, 9], [7, 9, 9]];
const polarity = [[1, -1, -1], [-1, 1, 1], [1, -1, -1], [-1, 1, 1], [], [-1, 1, 1], [1, -1, -1], [-1, 1, 1], [1, -1, -1]];
const loushuSteps = [5, 6, 7, 8, 0, 1, 2, 3, 4];
const cycleStar = (raw: number) => ((raw - 1 + 18) % 9) + 1;
const expectedFlight = (center: number, sign: number) => loushuSteps.map((step) => cycleStar(center + sign * step));
type Chart = ReturnType<typeof calculateXuanKongPlate>;
const combination = (chart: Chart, name: string) => chart.combinations.find((item) => item.name === name);

test('逐盘复核 216 局下卦与 216 局替卦的入中、三元龙阴阳及全局格局证据', () => {
  const downCounts = new Map<string, number>();
  const fixedStars = new Set<string>();
  const changedStars = new Set<string>();
  let checked = 0;
  for (const yun of stars) {
    for (const [sitIndex, group] of palaceMountains.entries()) {
      for (const [yuan, sit] of [...group].entries()) {
        const faceIndex = 8 - sitIndex;
        const face = palaceMountains[faceIndex][yuan];
        for (const mode of ['下卦', '替卦'] as const) {
          const label = `${yun}运${sit}${face}${mode}`;
          const chart = calculateXuanKongPlate(yearOf(yun), sit, mode);
          const expectedYun = expectedFlight(yun, 1);
          assert.equal(chart.facingMountain, face, label);
          assert.deepEqual(chart.plates.yun, expectedYun, label);
          for (const [part, position, plate] of [
            ['mountain', sitIndex, chart.plates.shan], ['facing', faceIndex, chart.plates.xiang],
          ] as const) {
            const original = expectedYun[position];
            const reference = original === 5 ? position : original - 1;
            const replaced = original === 5 ? 5 : replacements[reference][yuan];
            const direction = polarity[reference][yuan];
            assert.deepEqual(plate, expectedFlight(mode === '替卦' ? replaced : original, direction), `${label} ${part}`);
            if (mode === '替卦') {
              const leg = chart.replacement?.[part];
              assert.ok(leg);
              assert.equal(leg.sourcePalace, position + 1, label);
              assert.equal(leg.originalCenterStar, original, label);
              assert.equal(leg.referenceMountain, palaceMountains[reference][yuan], label);
              assert.equal(leg.replacementStar, replaced, label);
              assert.equal(leg.direction, direction === 1 ? '顺飞' : '逆飞', label);
              if (original !== 5) (replaced === original ? fixedStars : changedStars).add(leg.referenceMountain);
            }
          }
          for (const plate of Object.values(chart.plates)) assert.deepEqual([...plate].sort(), stars, label);
          const { shan, xiang } = chart.plates;
          const expectedFormation = shan[sitIndex] === yun && xiang[faceIndex] === yun ? '旺山旺向'
            : shan[faceIndex] === yun && xiang[sitIndex] === yun ? '上山下水'
            : shan[sitIndex] === yun && xiang[sitIndex] === yun ? '双星到坐'
            : shan[faceIndex] === yun && xiang[faceIndex] === yun ? '双星到向'
            : '替卦未成四正局';
          assert.equal(chart.formationEvidence.plateFormation, expectedFormation, label);
          assert.deepEqual(chart.formationEvidence.sitting, { palace: palaceKeys[sitIndex], mountain: shan[sitIndex], water: xiang[sitIndex] }, label);
          assert.deepEqual(chart.formationEvidence.facing, { palace: palaceKeys[faceIndex], mountain: shan[faceIndex], water: xiang[faceIndex] }, label);

          const triples = stars.map((_, i) => [expectedYun[i], shan[i], xiang[i]].sort().join(''));
          const exact = [
            ['父母三般卦', triples.every((t) => ['147', '258', '369'].includes(t))],
            ['连珠三般卦', triples.every((t) => ['123', '234', '345', '456', '567', '678', '789', '189', '129'].includes(t))],
            ['山星合十', shan.every((n, i) => n + expectedYun[i] === 10)],
            ['向星合十', xiang.every((n, i) => n + expectedYun[i] === 10)],
            ['山向合十', shan.every((n, i) => n + xiang[i] === 10)],
            ['全盘伏吟（山星）', shan.every((n, i) => n === i + 1)],
            ['全盘伏吟（向星）', xiang.every((n, i) => n === i + 1)],
            ['全盘反吟（山星）', shan.every((n, i) => n === 9 - i)],
            ['全盘反吟（向星）', xiang.every((n, i) => n === 9 - i)],
          ] as const;
          for (const [name, applies] of exact) {
            const item = combination(chart, name);
            assert.equal(Boolean(item), applies, `${label} ${name}`);
            if (item && 'matches' in item.evidence) assert.equal(item.evidence.matches.length, 9, label);
          }
          const triads = [[3, 6, 9], [1, 4, 7]];
          const triad = triads.findIndex((set) => set.includes(faceIndex + 1));
          const robbery = chart.combinations.find((item) => item.evidence.rule === 'seven-star-robbery');
          const robberyExpected = expectedFormation === '双星到向' && triad >= 0;
          assert.equal(Boolean(robbery), robberyExpected, label);
          if (robbery?.evidence.rule === 'seven-star-robbery') {
            const e = robbery.evidence;
            assert.equal(e.triad, triad === 0 ? '离宫' : '坎宫', label);
            assert.equal(e.confinementYun, xiang[sitIndex], label);
            assert.deepEqual(e.waterStars.toSorted(), triads[triad].map((n) => xiang[n - 1]).toSorted(), label);
          }
          for (const [name, plate] of [['山星入囚', shan], ['向星入囚', xiang]] as const) {
            assert.equal(Boolean(combination(chart, name)), yun !== 5 && plate[4] === yun, label);
          }
          if (mode === '下卦') {
            for (const name of [chart.formation, ...chart.combinations.map((item) => item.name)]) {
              downCounts.set(name, (downCounts.get(name) ?? 0) + 1);
            }
            if (robbery?.kind === 'inauspicious') downCounts.set('blocked', (downCounts.get('blocked') ?? 0) + 1);
          }
          checked++;
        }
      }
    }
  }
  assert.equal(checked, 432);
  assert.equal(changedStars.size, 13);
  assert.equal(fixedStars.size, 11);
  // 卷一〈论七星打劫〉、〈论夫妇合十〉与卷二〈论四十八局〉的局数。
  assert.equal(downCounts.get('旺山旺向'), 48);
  assert.equal((downCounts.get('山星合十') ?? 0) + (downCounts.get('向星合十') ?? 0), 24);
  assert.equal(downCounts.get('七星真打劫'), 24);
  assert.equal(downCounts.get('七星假打劫'), 24);
  assert.equal(downCounts.get('blocked'), 6);
});

test('城门正副、旺气和兼水神在九运二十四向逐一核对', () => {
  const clockwisePalaces = [1, 8, 3, 4, 9, 2, 7, 6];
  let waterOnly = 0;
  for (const yun of stars) for (const [faceIndex, group] of palaceMountains.entries()) {
    for (const [yuan, facing] of [...group].entries()) {
      const natal = calculateXuanKongPlate(yearOf(yun), palaceMountains[8 - faceIndex][yuan], '替卦');
      const gates = castleGate(yun, facing, natal.palaces);
      const ringIndex = clockwisePalaces.indexOf(faceIndex + 1);
      const adjacent = [clockwisePalaces[(ringIndex + 7) % 8], clockwisePalaces[(ringIndex + 1) % 8]];
      assert.deepEqual(gates.candidates.map((gate) => gate.gong), adjacent);
      assert.deepEqual(gates.candidates.map((gate) => gate.role).sort(), ['副城门', '正城门']);
      const sheng = cycleStar(yun + 1);
      for (const gate of gates.candidates) {
        const i = gate.gong - 1;
        assert.equal(gate.mountain, palaceMountains[i][yuan]);
        const yunStar = natal.plates.yun[i];
        const originalPalace = yunStar === 5 ? yun : yunStar;
        const expectedArrival = expectedFlight(yunStar, polarity[originalPalace - 1][yuan])[i];
        const water = natal.plates.xiang[i];
        const supportsWater = water === yun || (water === sheng && sheng !== 5);
        const supportsGate = expectedArrival === sheng && sheng !== 5;
        assert.equal(gate.arrivalStar, expectedArrival);
        assert.equal(gate.evidence.waterStar, water);
        assert.equal(gate.classification, expectedArrival === yun ? '真城门候选'
          : supportsWater || supportsGate ? '假城门候选' : '未成城门');
        if (expectedArrival !== yun && supportsWater && !supportsGate) waterOnly++;
      }
    }
  }
  assert.ok(waterOnly > 0);
});

test('名局与边界：七运卯酉、八运丑未及子午、九运午子和沈氏入囚与城门例', () => {
  const mao = calculateXuanKongPlate(1990, '卯', '替卦', 9);
  assert.equal(mao.replacementApplied, false);
  assert.equal(mao.replacement?.mountain.reason, '五黄仍入中');
  assert.equal(mao.replacement?.facing.referenceMountain, '午');
  assert.deepEqual(mao.plates.shan, [9, 8, 7, 6, 5, 4, 3, 2, 1]);
  assert.deepEqual(mao.plates.xiang, [4, 3, 2, 1, 9, 8, 7, 6, 5]);
  assert.ok(combination(mao, '全盘反吟（山星）'));
  assert.ok(combination(mao, '向星入囚'));
  const chou = calculateXuanKongPlate(2008, '丑', '替卦');
  assert.equal(chou.formationEvidence.plateFormation, '旺山旺向');
  assert.equal(chou.formation, '旺山旺向');
  assert.match(chou.formationEvidence.limitation ?? '', /待核/);
  const chouLean = calculateXuanKongPlate(2008, '丑', '替卦', undefined,
    measureSitDirection({ degree: 24.5, northReference: 'true', uncertaintyDegrees: 0.5 }));
  assert.equal(chouLean.formation, '替卦到山到向未成旺局');
  assert.ok(combination(chou, '山星合十'));
  assert.equal(calculateXuanKongPlate(2008, '午', '下卦').formation, '双星到坐');
  assert.equal(calculateXuanKongPlate(2008, '子', '下卦').formation, '双星到向');

  const firstZi = calculateXuanKongPlate(1869, '子', '下卦', 9);
  const firstRobbery = combination(firstZi, '七星真打劫');
  assert.equal(firstRobbery?.kind, 'inauspicious');
  assert.equal(firstRobbery?.evidence.rule === 'seven-star-robbery' && firstRobbery.evidence.confined, true);
  assert.deepEqual(firstRobbery?.evidence.rule === 'seven-star-robbery' && firstRobbery.evidence.waterStars.toSorted(), [1, 4, 7]);
  const ninthWu = calculateXuanKongPlate(2029, '午', '下卦');
  assert.equal(ninthWu.formation, '双星到向');
  assert.equal(combination(ninthWu, '七星假打劫')?.kind, 'auspicious');
  assert.ok(combination(ninthWu, '全盘反吟（向星）'));
  assert.equal(calculateXuanKongPlate(2029, '午', '替卦').formation, '替卦未成四正局');
  assert.equal(combination(calculateXuanKongPlate(1930, '乾', '下卦'), '七星假打劫')?.kind, 'inauspicious');

  const confinement = combination(calculateXuanKongPlate(1869, '辰', '下卦', 2), '向星入囚');
  assert.deepEqual(confinement?.evidence, { rule: 'center-confinement', plate: 'water', centerStar: 2, natalYun: 1, evaluationYun: 2, waterFivePalace: 'kun' });
  assert.match(confinement!.note, /坤宫，阳宅有门路、阴宅有水/);
  assert.equal(combination(calculateXuanKongPlate(2029, '午', '下卦', 5), '向星入囚'), undefined);

  const candidates = stars.map((yun) => castleGate(yun, '乾').candidates.find((gate) => gate.mountain === '子')!);
  assert.ok(candidates.every((gate) => gate.role === '正城门'));
  assert.deepEqual(candidates.map((gate) => gate.status === '旺星到位'), [false, true, false, true, true, false, true, false, true]);
  assert.equal(candidates[8].evidence.referenceMountain, '午');
  assert.equal(candidates[0].classification, '假城门候选');
  const ninthGate = castleGate(9, '酉').candidates.find((gate) => gate.mountain === '乾')!;
  assert.equal(ninthGate.role, '副城门');
  assert.equal(ninthGate.classification, '真城门候选');
  assert.equal(ninthGate.evidence.siteStatus, '待核实');
  const eighthZi = calculateXuanKongPlate(2008, '子', '下卦');
  const support = castleGate(8, '午', eighthZi.palaces).candidates.find((gate) => gate.mountain === '巽')!;
  assert.equal(support.evidence.waterStar, eighthZi.plates.xiang[3]);
});

test('玄空及住宅提示词引用同一份结构证据并保留中心盘语义', () => {
  const input = { construction: { year: 2029 }, orientation: { kind: 'mountain', sitMountain: '午' }, question: '核对格局' } as const;
  const standalone = xuankong(input);
  const merged = residential(input);
  assert.deepEqual(merged.data.xuankong?.charts[0].combinations, standalone.data.charts[0].combinations);
  assert.match(standalone.prompt.text, /【格局证据】[\s\S]*七星假打劫[\s\S]*三宫向星/);
  assert.match(merged.prompt.text, /【玄空全局格局】\n9运午山子向.*七星假打劫/);
  const measured = residential({ ...input, orientation: { kind: 'degree', reading: 'sit', degree: 22.6, northReference: 'true', uncertaintyDegrees: 1 } });
  assert.equal(measured.data.xuankong?.charts.filter((chart) => chart.isCenterReading).length, 1);
  assert.match(measured.prompt.text, /中心读数盘，待复测核定/);
  assert.match(measured.prompt.text, /误差范围候选盘/);
});

test('旧版玄空及住宅保存盘仍可追问，盘星和城门数值继续核验', () => {
  const input = { construction: { year: 2029 }, orientation: { kind: 'mountain', sitMountain: '午' }, question: '核对旧盘' } as const;
  const oldChart = xuankong(input).data;
  const { formationEvidence, castleGate: gate, combinations, ...numericChart } = oldChart.charts[0];
  const oldShape = {
    ...oldChart,
    limitation: '本预览按所列运期与山向排盘；城门只计算盘面旺星到位，未核实实地可用性；不包含形峦或住宅合参。传统格局不单独证明现实结果。',
    charts: [{
      ...numericChart,
      combinations: combinations.map(({ evidence, ...item }) => item),
      castleGate: {
        hasWangStarGate: gate.hasWangStarGate,
        candidates: gate.candidates.map(({ classification, evidence, ...candidate }) => candidate),
        limitation: '仅按运盘计算旺星是否到位；实际可用性须结合水口、门路与实地形势核对。',
      },
    }],
  };
  assert.match(promptForSavedXuankong(oldShape, input, '追问').text, /格局证据/);
  const house = residential(input);
  assert.match(promptForSavedResidential({ ...house.data, xuankong: oldShape }, input, '追问').text, /玄空全局格局/);
  const altered = structuredClone(oldShape);
  altered.charts[0].castleGate.candidates[0].arrivalStar = 99;
  assert.throws(() => promptForSavedXuankong(altered, input, '追问'), /不一致/);
});

test('精确笔画评分的快路径与五格推导逐笔画等价', () => {
  for (const surnameStrokes of [[11], [15, 17], [29, 37]]) {
    const score = createSurnameStrokeScorer(surnameStrokes);
    for (let first = 1; first <= 40; first++) {
      assert.equal(score(first), evaluateStrokeScore(surnameStrokes, [first]));
      for (let second = 1; second <= 40; second++) {
        assert.equal(score(first, second), evaluateStrokeScore(surnameStrokes, [first, second]));
      }
    }
  }
});

test('Worker 起名 50 候选完整响应基线等价，热态主线程 CPU P95 小于 4 ms', async (t) => {
  const examples = [
    [{ surname: '张', givenNameLength: 2 }, 'f0b5c39376a0cd4b7e349bcaec809fdb13f5c5857f0910f65871a11dcf3e3c27'],
    [{ surname: '张' }, '94c48a71e99eb82cdce24cdb8eb165f04966a5500bcfa2fd49a2c60d349c55d3'],
    [{ surname: '單于', gender: 'female', generationCharacter: '檯', generationPosition: 'second', preferredCharacters: '鞦秋臺台檯', forbiddenCharacters: '寧' }, '0f439abf9027c550b2e9ea3768db2ce166256f451bbd0f7795dda7f40a9c4eef'],
    [{ surname: '張', gender: 'male', givenNameLength: 1, preferredCharacters: '台臺檯', preferredElements: ['火', '木'] }, '64edf4a53d5daff8e256c03ba806a587b6e662fd7df5043132df7f298410a74d'],
    [{ surname: '歐陽', preferredCharacters: '台臺檯濛蒙', preferredElements: ['水'] }, '13e98e415dff9b9800dbb951f14c56b04096c8ae4fb931cbb98e2e8251b0925c'],
  ] as const;
  const assets = new Map<string, Promise<Buffer>>();
  const fetchAsset = async (request: Request) => {
    const file = new URL(request.url).pathname.split('/').at(-1)!;
    let body = assets.get(file);
    if (!body) {
      body = readFile(new URL(`../src/data/characters/${file}`, import.meta.url));
      assets.set(file, body);
    }
    return new Response(new Uint8Array(await body), { headers: { 'content-type': 'application/json' } });
  };
  async function call(input: typeof examples[number][0], measure = false) {
    const request = new Request('https://worker.test/api/calculate', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ method: 'chinese-naming', input: { ...input, limit: 50, question: '问题', currentTime: '2026-06-15T04:00:00Z' } }),
    });
    const start = measure ? threadCpuUsage() : undefined;
    const response = await worker.fetch(request, { ASSETS: { fetch: fetchAsset }, MINGYU_ASSET_CACHE_SCOPE: 'v2-prod' });
    const body = await response.text();
    const cpu = start ? threadCpuUsage(start) : undefined;
    assert.equal(response.status, 200, body);
    return { body, ms: cpu ? (cpu.user + cpu.system) / 1000 : 0 };
  }
  for (const [input, digest] of examples) {
    const { body } = await call(input);
    const parsed = JSON.parse(body) as { data: { relations?: { smoothSancaiCount: number } } };
    assert.ok(parsed.data.relations && parsed.data.relations.smoothSancaiCount >= 0);
    delete parsed.data.relations;
    assert.equal(createHash('sha256').update(JSON.stringify(parsed)).digest('hex'), digest, input.surname);
  }
  for (let i = 0; i < 60; i++) await call(examples[0][0]);
  const times = [];
  for (let i = 0; i < 160; i++) times.push((await call(examples[0][0], true)).ms);
  times.sort((a, b) => a - b);
  const p50 = times[79], p95 = times[151];
  t.diagnostic(`Worker 主线程 CPU P50 ${p50.toFixed(3)} ms，P95 ${p95.toFixed(3)} ms（预热 60 次，采样 160 次）`);
  assert.ok(p95 < 4, `Worker 热态 P95 ${p95.toFixed(3)} ms`);
});
