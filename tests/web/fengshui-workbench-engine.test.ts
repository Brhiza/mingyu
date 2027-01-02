import { setGlobal } from '../fixtures/browser';
import assert from 'node:assert/strict';
import { test, type TestContext, describe } from 'node:test';
import {
  buildComprehensiveFengShuiPrompt,
  buildPlainLayoutSummary,
  computeAnnualFengShuiSha,
  computeWorkbenchSnapshot,
  evaluateFloorPlanMarkers,
  evaluateRoomPlacements,
} from '../../src/app/components/fengshui/fengshui-engine';
import {
  createDefaultHouseProfile,
  getSimpleDirectionLabel,
  personalCaseToResident,
  createDefaultFloorPlan,
  createTemplateVectorPlan,
  decodeHouseProfilesStore,
  PROFILES_STORAGE_KEY,
  sanitizeFloorPlanVectorPlan,
  type FloorPlanVectorPlan,
  loadHouseProfilesStore,
  saveHouseProfilesStore,
  commitHouseProfilesStore,
  updateHouseProfile,
  type HouseProfile,
} from '../../src/app/components/fengshui/fengshui-store';
import {
  createDefaultPersonalCase,
  deletePersonalCase,
  getPersonalCaseById,
  PersonalCaseConflictError,
  savePersonalCase,
  withCaseRecordsWriteLock,
  type PersonalCase,
} from '../../src/web/workspace/cases-store';
import { analyzeFloorPlanGeometry, vectorPlanToMarkers } from '../../src/app/components/fengshui/floor-plan-geometry';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { calculate, reprompt } from '../../src/core';
import { createServer } from '../../src/mcp';
import { inputSchemas } from '../../src/schemas/index';
import { calculateRunesData } from '../../src/systems/runes';
import { normalizeAgentToolInput } from '../../src/core/tool-input-normalizer';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { persistCompatibilityPersons, type PersonFormCardHandle } from '../../src/app/components/person/person-form-helpers';
import { isQizhengPeriodShard } from '../../src/data/loaders/data-shard-validation';
import { browserQizhengPeriodDataset, parseQizhengPeriodShard, qizhengPeriodDataVersion } from '../../src/data/loaders/qizheng-period-data';
import { getSolarTermBoundary } from '../../src/systems/calendar';
import { validatePersonalCaseCivilClock } from '../../src/web/workspace/case-birth-validation';
import { saveWebAiProfile, WEB_AI_STORAGE_KEYS } from '../../src/web/web-ai';
import worker from '../../src/worker';
import React, { type ReactElement } from 'react';
import { CLASSICAL_PLANETS, WESTERN_PLANET_NAMES_ZH } from '../../src/systems/astrology/constants';
import { calculateHoraryData } from '../../src/systems/horary';
import { generateMeihuaChart } from '../../src/systems/meihua/chart';
import { calculateWuyunLiuqi } from '../../src/systems/wuyun/index';
import { selectHuangjiClassics } from '../../src/systems/classics/huangji';
import { selectWuyunClassics } from '../../src/systems/classics/wuyun';
import { getHexagramNajiaStems, getMonthBreakBranch } from '../../src/systems/liuyao/hexagram';
import { formatAstroHouseSystem } from '../../src/systems/prompt-format';
import { formatQimenXunHead } from '../../src/systems/qimen/layout';
import { getQimenStemHarm, inspectQimenPalaceObstructions, isQimenGateHarm } from '../../src/systems/qimen/palace';
import { starTimeliness } from '../../src/systems/xuankong/rules';
import { DIVINATION_FORM_METHODS } from '../../src/web/workspace/chart-tabs';
import { getDefaultQuestionForMethod } from '../../src/app/components/divination/divination-catalog';
import { DEFAULT_RESULT_QUESTIONS } from '../../src/app/components/result/result-state';
import { loadBrowserStyles, renderBoard } from './render-board';

describe("fengshui workbench engine", () => {
  test('personalCaseToResident 正确将农历档案转为公历年月日', () => {
    const lunarCase = createDefaultPersonalCase({
      id: 'c_lunar',
      name: '农历成员',
      gender: 'female',
      calendar: 'lunar',
      isLeapMonth: false,
      year: '1990',
      month: '1',
      day: '1',
    });
    const res = personalCaseToResident(lunarCase);
    assert.equal(res.birthYear, 1990);
    assert.equal(res.birthMonth, 1);
    assert.equal(res.birthDay, 27);
    assert.equal(res.gender, 'female');
  });

  test('computeWorkbenchSnapshot 同步生成九宫融合盘与多家人配房且替卦自动兜底', () => {
    const profile = createDefaultHouseProfile({
      sitMountain: '午',
      constructionYear: 2024,
      xuankongMode: '替卦',
      orientationKind: 'degree',
      degreeReading: 'sit',
      degree: 180,
      northReference: 'unspecified',
      uncertaintyDegrees: 2,
      residents: [
        { id: 'r1', name: '男主', birthYear: 1990, gender: 'male', role: '宅主' },
        { id: 'r2', name: '女主', birthYear: 1992, birthMonth: 2, birthDay: 4, gender: 'female' },
      ],
      primaryResidentId: 'r1',
    });

    const snap = computeWorkbenchSnapshot(profile);
    assert.equal(snap.palaces.length, 9);
    assert.equal(snap.residentAnalyses.length, 2);
    assert.equal(snap.effectiveMode, '下卦');
    assert.ok(snap.fallbackNotice);
    assert.equal(snap.sitMountain, '午');
    assert.equal(snap.facingMountain, '子');
    assert.equal(snap.houseGua, '离');
  });

  test('computeAnnualFengShuiSha 正确算出丙午年太岁/岁破/三煞与十二节气月飞星', () => {
    const sha2026 = computeAnnualFengShuiSha(2026);
    assert.equal(sha2026.ganZhi, '丙午');
    assert.equal(sha2026.taiSui.direction, '南');
    assert.equal(sha2026.suiPo.direction, '北');
    assert.equal(sha2026.sanSha.direction, '北');
    assert.equal(sha2026.monthlyPlates.length, 24);
    assert.equal(sha2026.annualPalaces.length, 9);
  });

  test('evaluateFloorPlanMarkers 按图片矩形宽高比与旋转角精确映射方位并生成综合提示词', () => {
    const profile = createDefaultHouseProfile({
      name: '测试住宅',
      sitMountain: '子',
      constructionYear: 2024,
    });
    profile.floorPlan.imageWidth = 2000;
    profile.floorPlan.imageHeight = 1000;
    profile.floorPlan.compassCenterX = 50;
    profile.floorPlan.compassCenterY = 50;
    profile.floorPlan.topDirection = 'east'; // 图纸上方为东，正北在图纸左侧
    profile.floorPlan.markers = [
      { id: 'm1', kind: 'door', label: '大门', x: 25, y: 50 }, // 相对中心左侧 -> 正北
      { id: 'm2', kind: 'masterBed', label: '主卧', x: 50, y: 15 }, // 相对中心上方 -> 正东
    ];

    const snap = computeWorkbenchSnapshot(profile);
    const reports = evaluateFloorPlanMarkers(profile, snap);
    assert.equal(reports.length, 2);
    assert.equal(reports[0]!.direction, '北');
    assert.equal(reports[1]!.direction, '东');

    const sha = computeAnnualFengShuiSha(2026);
    const prompt = buildComprehensiveFengShuiPrompt(profile, snap, sha, reports);
    assert.match(prompt, /测试住宅/);
    assert.match(prompt, /户型图实景功能标点诊断/);
    assert.match(prompt, /大门/);
  });

  test('buildPlainLayoutSummary 与默认朝向生成普通人易懂的大白话建议', () => {
    const profile = createDefaultHouseProfile({
      orientationKind: 'mountain',
      sitMountain: '卯',
      residents: [{ id: 'r1', name: '小明', birthYear: 1990, gender: 'male' }],
      primaryResidentId: 'r1',
    });
    assert.equal(profile.floorPlan.topDirection, 'north');
    assert.equal(getSimpleDirectionLabel('卯'), '坐东朝西');

    const snap = computeWorkbenchSnapshot(profile);
    const sha = computeAnnualFengShuiSha(2026);
    const plain = buildPlainLayoutSummary(snap, sha);
    assert.equal(plain.directionLabel, '坐东朝西');
    assert.equal(plain.isMatch, true);
    assert.match(plain.headline, /人宅合拍/);
    assert.equal(plain.palacePlainCards.length, 9);
    assert.ok(plain.bedroomDirs.length > 0 && plain.avoidDirs.length > 0);
  });

  test('默认面向朝向自动换算坐山、支持房间方位诊断与跨周期入住提示', () => {
    const profile = createDefaultHouseProfile({
      degree: 270, // 面向正西 -> 坐东卯山
      constructionYear: 2015,
      moveInYear: 2025,
      roomPlacements: {
        door: '东',
        masterBed: '中',
        bath: '西',
      },
    });
    const snap = computeWorkbenchSnapshot(profile);
    assert.equal(snap.sitMountain, '卯');
    assert.equal(snap.facingMountain, '酉');
    assert.ok(snap.moveInCycleNotice && snap.moveInCycleNotice.includes('2025'));

    const roomDiags = evaluateRoomPlacements(profile.roomPlacements, snap);
    assert.equal(roomDiags.length, 3);
    assert.equal(roomDiags.find((r) => r.kind === 'masterBed')?.direction, '房子中心');
    assert.equal(roomDiags.find((r) => r.kind === 'masterBed')?.status, '平');
  });

  test('矩形标准户型方正无缺角，几何太极点精准居中', () => {
    const rectPlan: FloorPlanVectorPlan = {
      version: 1,
      source: 'sketch',
      aspectRatio: 4 / 3,
      outline: [
        { x: 10, y: 10 },
        { x: 90, y: 10 },
        { x: 90, y: 90 },
        { x: 10, y: 90 },
      ],
      rooms: [
        { id: 'r_liv', kind: 'living', label: '客厅', x: 10, y: 10, width: 40, height: 80 },
        { id: 'r_bed', kind: 'masterBed', label: '主卧', x: 50, y: 10, width: 40, height: 80 },
      ],
      openings: [
        { id: 'o_door', kind: 'mainDoor', x1: 24, y1: 90, x2: 34, y2: 90 },
      ],
    };

    const profile = createDefaultHouseProfile({
      sitMountain: '子',
      constructionYear: 2024,
      floorPlan: { ...createDefaultFloorPlan(), topDirection: 'north', vectorPlan: rectPlan },
    });
    const snap = computeWorkbenchSnapshot(profile);
    const report = analyzeFloorPlanGeometry(profile, snap);
    assert.ok(report);
    assert.ok(Math.abs(report.centroidX - 50) <= 1.0);
    assert.ok(Math.abs(report.centroidY - 50) <= 1.0);
    assert.equal(report.taijiAligned, true);
    assert.equal(report.completenessPct, 100);
    assert.equal(report.severeOrMildMissing.length, 0);
    assert.equal(report.hazards.length, 0);
  });

  test('L 型缺角户型精准算出缺失百分比，且对应方位随图纸朝向旋转', () => {
    const lPlan = createTemplateVectorPlan('l_missing'); // 缺右上角 (col=2, row=0)
    const profileNorth = createDefaultHouseProfile({
      sitMountain: '子',
      floorPlan: { ...createDefaultFloorPlan(), topDirection: 'north', vectorPlan: lPlan },
    });
    const snapNorth = computeWorkbenchSnapshot(profileNorth);
    const geoNorth = analyzeFloorPlanGeometry(profileNorth, snapNorth);
    assert.ok(geoNorth);
    assert.ok(geoNorth.severeOrMildMissing.some((c) => c.direction === '东北' && c.severity === 'severe' && c.missingPct >= 90));

    // 当图纸上方旋转为正东时，图纸右上角对应东南方
    const profileEast = createDefaultHouseProfile({
      sitMountain: '子',
      floorPlan: { ...createDefaultFloorPlan(), topDirection: 'east', vectorPlan: lPlan },
    });
    const geoEast = analyzeFloorPlanGeometry(profileEast, computeWorkbenchSnapshot(profileEast));
    assert.ok(geoEast);
    assert.ok(geoEast.severeOrMildMissing.some((c) => c.direction === '东南' && c.severity === 'severe'));
  });

  test('穿堂煞射线检测区分「直穿无阻」与「实墙隔断」', () => {
    const baseOpen: FloorPlanVectorPlan = {
      version: 1,
      source: 'sketch',
      aspectRatio: 4 / 3,
      outline: [
        { x: 10, y: 10 },
        { x: 90, y: 10 },
        { x: 90, y: 90 },
        { x: 10, y: 90 },
      ],
      rooms: [
        { id: 'r_liv', kind: 'living', label: '客厅', x: 10, y: 10, width: 80, height: 80 },
      ],
      openings: [
        { id: 'o_main', kind: 'mainDoor', x1: 44, y1: 10, x2: 56, y2: 10 },
        { id: 'o_win', kind: 'balconyDoor', x1: 42, y1: 90, x2: 58, y2: 90 },
      ],
    };

    const openProfile = createDefaultHouseProfile({
      floorPlan: { ...createDefaultFloorPlan(), topDirection: 'north', vectorPlan: baseOpen },
    });
    const openGeo = analyzeFloorPlanGeometry(openProfile, computeWorkbenchSnapshot(openProfile));
    assert.ok(openGeo?.hazards.some((h) => h.kind === 'chuantang'));

    // 在中间加入带实墙的非客厅实体房间阻隔视线
    const blockedPlan: FloorPlanVectorPlan = {
      ...baseOpen,
      rooms: [
        { id: 'r_liv1', kind: 'living', label: '门厅', x: 10, y: 10, width: 80, height: 35 },
        { id: 'r_study', kind: 'study', label: '隔断书房', x: 10, y: 45, width: 80, height: 45 },
      ],
    };
    const blockedProfile = createDefaultHouseProfile({
      floorPlan: { ...createDefaultFloorPlan(), topDirection: 'north', vectorPlan: blockedPlan },
    });
    const blockedGeo = analyzeFloorPlanGeometry(blockedProfile, computeWorkbenchSnapshot(blockedProfile));
    assert.ok(blockedGeo);
    assert.equal(blockedGeo.hazards.some((h) => h.kind === 'chuantang'), false);
  });

  test('卫生间压中宫与大门直冲卫生间门检测 + 多家人卧室匹配 + 提示词注入', () => {
    const plan: FloorPlanVectorPlan = {
      version: 1,
      source: 'sketch',
      aspectRatio: 4 / 3,
      outline: [
        { x: 10, y: 10 },
        { x: 90, y: 10 },
        { x: 90, y: 90 },
        { x: 10, y: 90 },
      ],
      rooms: [
        { id: 'r_liv', kind: 'living', label: '客厅', x: 10, y: 10, width: 80, height: 30 },
        { id: 'r_bath', kind: 'bath', label: '卫生间', x: 40, y: 40, width: 20, height: 22 },
        { id: 'r_bed1', kind: 'masterBed', label: '主卧', x: 60, y: 40, width: 30, height: 50, residentId: 'res_m' },
      ],
      openings: [
        { id: 'o_main', kind: 'mainDoor', x1: 45, y1: 10, x2: 55, y2: 10 },
        { id: 'o_bath', kind: 'roomDoor', x1: 46, y1: 40, x2: 54, y2: 40 },
      ],
    };

    const profile = createDefaultHouseProfile({
      sitMountain: '子',
      constructionYear: 2024,
      residents: [
        { id: 'res_m', name: '男主', birthYear: 1990, gender: 'male', role: '宅主' },
        { id: 'res_f', name: '女主', birthYear: 1992, gender: 'female' },
      ],
      primaryResidentId: 'res_m',
      floorPlan: { ...createDefaultFloorPlan(), topDirection: 'north', vectorPlan: plan },
    });

    const snap = computeWorkbenchSnapshot(profile);
    const geo = analyzeFloorPlanGeometry(profile, snap);
    assert.ok(geo);
    assert.ok(geo.hazards.some((h) => h.kind === 'center_wet'));
    assert.ok(geo.hazards.some((h) => h.kind === 'door_clash'));
    const bedDiag = geo.roomDiagnoses.find((d) => d.room.id === 'r_bed1');
    assert.equal(bedDiag?.assignedResidentName, '男主');

    const markers = vectorPlanToMarkers(plan);
    assert.ok(markers.some((m) => m.kind === 'door' && m.label === '大门入户'));
    assert.ok(markers.some((m) => m.kind === 'bath' && m.label === '卫生间'));

    const sha = computeAnnualFengShuiSha(2026);
    const prompt = buildComprehensiveFengShuiPrompt(profile, snap, sha, evaluateFloorPlanMarkers(profile, snap));
    assert.match(prompt, /【户型形峦几何体检】/);
    assert.match(prompt, /卫生间压太极中宫/);
    assert.match(prompt, /大门直冲卫生间门/);
  });

  test('细长户型缺角九宫严格一一对应八方不重复，无底图矢量模式与标点方位一致', () => {
    const longPlan = createTemplateVectorPlan('studio');
    longPlan.aspectRatio = 4 / 3;
    longPlan.rooms = [{ id: 'r_long', kind: 'living', label: '长厅', x: 5, y: 30, width: 90, height: 30 }];
    longPlan.openings = [];
    const profile = createDefaultHouseProfile({
      floorPlan: { ...createDefaultFloorPlan(), topDirection: 'north', compassCenterX: 50, compassCenterY: 50, vectorPlan: longPlan },
    });
    const snap = computeWorkbenchSnapshot(profile);
    const geo = analyzeFloorPlanGeometry(profile, snap);
    assert.ok(geo);
    const dirs = geo.missingCorners.map((item) => item.direction);
    assert.equal(new Set(dirs).size, 8);

    const vectorProfile = createDefaultHouseProfile({
      floorPlan: {
        ...createDefaultFloorPlan(),
        topDirection: 'north',
        imageWidth: 0,
        imageHeight: 0,
        compassCenterX: 50,
        compassCenterY: 50,
        vectorPlan: { ...createTemplateVectorPlan('studio'), aspectRatio: 4 / 3, rooms: [{ id: 'r_test', kind: 'bedroom', label: '次卧', x: 65, y: 15, width: 20, height: 20 }], openings: [] },
        markers: [{ id: 'mk_test', kind: 'bedroom', label: '次卧', x: 75, y: 25 }],
      },
    });
    const vSnap = computeWorkbenchSnapshot(vectorProfile);
    const vGeo = analyzeFloorPlanGeometry(vectorProfile, vSnap);
    const vMarkers = evaluateFloorPlanMarkers(vectorProfile, vSnap);
    assert.ok(vGeo);
    assert.equal(vMarkers[0]?.direction, vGeo.roomDiagnoses[0]?.direction);
  });

  test('无底图纯矢量手绘 Canvas 导出不依赖源图片 URL，且 Store 清洗保留合法矢量数据', async (t: TestContext) => {
    const { exportFloorPlanCanvas } = await import('../../src/app/components/fengshui/exportFloorPlanCanvas');
    const plan = createTemplateVectorPlan('l_missing');
    plan.rooms.push({ id: 'r_balc_test', kind: 'balcony', label: '南阳台', x: 56, y: 78, width: 30, height: 10 });
    plan.rooms.push({ id: 'r_bath_center', kind: 'bath', label: '中卫', x: 42, y: 46, width: 16, height: 14 });
    plan.openings.push({ id: 'o_balc_test', kind: 'balconyDoor', x1: 60, y1: 78, x2: 76, y2: 78 });
    const floorPlan = {
      ...createDefaultFloorPlan(),
      topDirection: 'north' as const,
      showCompass: false,
      showBazhaiLayer: false,
      showXuankongLayer: false,
      vectorPlan: plan,
    };
    const profile = createDefaultHouseProfile({ floorPlan });
    const snap = computeWorkbenchSnapshot(profile);
    const geo = analyzeFloorPlanGeometry(profile, snap);

    const calls: string[] = [];
    const strokes: string[] = [];
    const noop = () => {};
    let lastStrokeStyle = '';
    const ctx = {
      fillStyle: '',
      get strokeStyle() { return lastStrokeStyle; },
      set strokeStyle(v: string) { lastStrokeStyle = v; strokes.push(v); },
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      fillRect: (x: number, y: number, w: number, h: number) => calls.push(`fillRect:${w}x${h}`),
      strokeRect: noop,
      fillText: (text: string) => calls.push(`text:${text}`),
      arc: (_x: number, _y: number, r: number) => calls.push(`arc:${Math.round(r)}`),
      beginPath: noop,
      closePath: noop,
      moveTo: noop,
      lineTo: noop,
      stroke: noop,
      fill: noop,
      setLineDash: noop,
      save: noop,
      restore: noop,
    };
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ctx,
      toBlob: (cb: (b: Blob) => void) => cb(new Blob(['png'], { type: 'image/png' })),
    };
    const link = { href: '', download: '', click: t.mock.fn(), remove: t.mock.fn() };
    t.mock.method(URL, 'createObjectURL', () => 'blob:mock-export');
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement: (tag: string) => (tag === 'canvas' ? canvas : link), body: { appendChild: noop } },
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: { setTimeout: noop },
    });
    t.after(() => {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
    });

    await exportFloorPlanCanvas({
      imageUrl: '',
      profileName: '手绘单间',
      floorPlan,
      compassSvg: null,
      compassRotation: 0,
      markerReportMap: new Map(),
      geometryReport: geo,
      loadImage: async () => {
        throw new Error('不应在无底图时调用 loadImage');
      },
    });

    assert.equal(canvas.width, 0);
    assert.equal(canvas.height, 0);
    assert.ok(calls.includes('fillRect:1200x900'));
    assert.ok(calls.some((c) => c === 'text:客厅'));
    assert.ok(calls.some((c) => /^text:东北缺\d+%$/.test(c)), '应绘制缺角文字');
    assert.ok(strokes.includes('#059669'), '应使用 balconyDoor 绿色色值');
    assert.ok(strokes.includes('#7b3148'), '应绘制太极准星');
    assert.ok(calls.filter((c) => c.startsWith('arc:')).length >= 2, '应绘制 center_wet 隐患圆与太极准星圆');
    assert.equal(link.download, '手绘单间-户型吉凶图.png');
    assert.equal(link.click.mock.callCount(), 1);

    // Store 边界清洗检查
    assert.equal(sanitizeFloorPlanVectorPlan(null), undefined);
    const decoded = decodeHouseProfilesStore({
      version: 1,
      activeId: profile.id,
      profiles: [
        {
          ...profile,
          floorPlan: {
            ...floorPlan,
            vectorPlan: {
              ...plan,
              aspectRatio: 99,
              rooms: Array.from({ length: 40 }, (_, i) => ({
                id: `r_${i}`, kind: 'bedroom' as const, label: `房${i}`, x: 200, y: -10, width: 300, height: 1,
              })),
            },
          },
        },
      ],
    });
    assert.ok(decoded);
    const savedVp = decoded.profiles[0]!.floorPlan.vectorPlan!;
    assert.equal(savedVp.aspectRatio, 3);
    assert.equal(savedVp.rooms.length, 24);
    assert.ok(savedVp.rooms[0]!.x <= 96 && savedVp.rooms[0]!.height >= 4);
    assert.ok(PROFILES_STORAGE_KEY.length > 0);
  });

  const birthDate = { year: 1995, month: 3, day: 15, latitude: 31.23, longitude: 121.47, timezone: 8 };
  const methods = ['vedic', 'human-design'] as const;

  test('MCP Router 拒绝印占和人类图任一方缺少出生小时', async (t) => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const server = createServer(methods, undefined, { mode: 'router' });
    const client = new Client({ name: 'r2-birth-check', version: '1' });
    t.after(async () => { await Promise.all([client.close(), server.close()]); });
    await server.connect(serverTransport);
    await client.connect(clientTransport);

    for (const method of methods) {
      for (const [key, input] of [
        ['birth', { birth: birthDate }],
        ['birth2', { birth: { ...birthDate, hour: 9 }, birth2: '1995-03-15' }],
      ] as const) {
        const result = await client.callTool({ name: 'calculate', arguments: { method, input } });
        assert.equal(result.isError, true, `${method}.${key}`);
        assert.equal(result.structuredContent?.code, 'INPUT_VALIDATION_ERROR');
        assert.equal(result.structuredContent?.path, `${key}.hour`);
      }
    }
  });

  test('印占和人类图继续兼容显式小时与结构化时间', () => {
    for (const method of methods) {
      const input = normalizeAgentToolInput(method, {
        birth: { ...birthDate, hour: 0 },
        birth2: { ...birthDate, clock: { kind: 'exact', hour: '9', minute: '30', second: '24' } },
      });
      const { birth, birth2 } = inputSchemas[method].parse(input);
      assert.deepEqual([birth.hour, birth.minute, birth.second], [0, 0, 0]);
      assert.deepEqual([birth2?.hour, birth2?.minute, birth2?.second], [9, 30, 24]);
    }
  });

  test('风水房源保存读取时保留替卦和建成年份，旧房源默认下卦', (t) => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const values = new Map<string, string>();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
    } } });
    t.after(() => {
      if (previous) Object.defineProperty(globalThis, 'window', previous);
      else Reflect.deleteProperty(globalThis, 'window');
    });

    const profile = createDefaultHouseProfile({ id: 'historical', xuankongMode: '替卦', constructionYear: 1870, moveInYear: 1890 });
    const legacy = createDefaultHouseProfile({ id: 'legacy' });
    saveHouseProfilesStore({ version: 1, activeId: profile.id, profiles: [profile, legacy] });
    // 旧版存档可能没有 xuankongMode 字段。
    for (const [key, value] of values) {
      const stored = JSON.parse(value);
      delete stored.profiles[1].xuankongMode;
      values.set(key, JSON.stringify(stored));
    }
    const { activeId, profiles } = loadHouseProfilesStore();
    assert.equal(activeId, profile.id);
    assert.equal(profiles[0].xuankongMode, '替卦');
    assert.equal(profiles[0].constructionYear, 1870);
    assert.equal(profiles[0].moveInYear, 1890);
    assert.equal(profiles[1].xuankongMode, '下卦');
  });

  test('玄空和住宅接受 1864–2100 年的建成年份，工作台按真实年份排运', () => {
    const input = { question: '查看建造运盘', orientation: { kind: 'mountain', sitMountain: '子' } };
    for (const schema of [inputSchemas.xuankong, inputSchemas.residential]) {
      for (const year of [1864, 1870, 2100]) {
        assert.equal(schema.parse({ ...input, construction: { year } }).construction?.year, year);
      }
      for (const year of [1863, 2101]) {
        assert.equal(schema.safeParse({ ...input, construction: { year } }).success, false);
      }
    }
    assert.equal(inputSchemas.residential.safeParse({
      ...input, person: { kind: 'birth', year: 1899, gender: 'male' },
    }).success, false);
    const snapshot = computeWorkbenchSnapshot(createDefaultHouseProfile({ constructionYear: 1870, moveInYear: 1890 }));
    assert.equal(snapshot.periodRange, '1864–1883');
    assert.match(snapshot.moveInCycleNotice ?? '', /1870 年.*1890 年/);
  });

  test('风水向导年份字段显示范围并标记无效草稿', async () => {
    const { createElement } = await import('react');
    const { renderToStaticMarkup } = await import('react-dom/server');
    const { HouseResidentsStep } = await import('../../src/app/views/HouseResidentsStep');
    const house = createDefaultHouseProfile({ constructionYear: 1870 });
    const html = renderToStaticMarkup(createElement(HouseResidentsStep, {
      activeProfile: house, yearDrafts: { constructionYear: '1863', moveInYear: '1890' },
      setYearDrafts() {}, updateActiveProfile: async () => false, commitHouseYears: async () => false,
      personalCases: [], showCasePick: false, showAddMember: false,
      primaryResident: house.residents[0], memberName: '', memberYear: '', memberGender: 'male',
      setShowCasePick() {}, setShowAddMember() {}, setMemberName() {}, setMemberYear() {}, setMemberGender() {},
      handleAddFamilyMember() {}, goToWizardStep: async () => {}, finishWizardToReport: async () => {},
    }));
    assert.match(html, /aria-invalid="true"[^>]*value="1863"/);
    assert.match(html, /aria-invalid="false"[^>]*value="1890"/);
    assert.match(html, /1864.*2100/);
  });

  test('卢恩随机模式沿用已抽顺序和正逆位，并在计算与追问提示词中标注', async () => {
    const manualRunes = [{ id: 'fehu', reversed: true }, { id: 'isa', reversed: false }, { id: 'thurisaz', reversed: true }];
    const input = inputSchemas.runes.parse({ question: '如何推进', runes: { selectionMode: 'random', manualRunes } });
    const snapshot = calculateRunesData(input.runes, '2026-04-01T00:00:00Z', () => assert.fail('已抽符文不得重抽'));
    assert.deepEqual(snapshot.drawn.map(({ rune, reversed }) => ({ id: rune.id, reversed })), manualRunes);
    assert.match(snapshot.drawMethod, /随机抽取/);

    const result = await calculate('runes', input);
    const follow = await reprompt({ method: 'runes', result, question: '接下来怎么办？' });
    for (const prompt of [result.prompt.text, follow.prompt.text]) {
      assert.match(prompt, /\[1\][\s\S]*费胡[\s\S]*\[2\][\s\S]*伊萨[\s\S]*\[3\][\s\S]*苏里萨兹/);
      assert.doesNotMatch(prompt, /界面逐张亲手抽符/);
    }
    assert.equal(result.data.drawMethod, snapshot.drawMethod);
    assert.deepEqual(result.data.drawn, snapshot.drawn);
  });

  test('卢恩仅指定随机模式时正常抽符，手工和交互模式仍要求提供符文', async () => {
    const question = '如何推进';
    const result = await calculate('runes', { question, runes: { spread: 'single', selectionMode: 'random' } });
    assert.equal(result.data.drawn.length, 1);
    assert.match(result.data.drawMethod, /随机不放回抽符/);
    for (const selectionMode of ['manual', 'interactive']) {
      assert.equal(inputSchemas.runes.safeParse({ question, runes: { selectionMode } }).success, false);
    }
  });
});

describe("floor plan and case edits", () => {
  function browser(t: TestContext) {
    const data = new Map<string, string>();
    const storage: Storage = {
      get length() { return data.size; },
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => { data.set(key, value); },
      removeItem: (key) => { data.delete(key); },
      key: (index) => [...data.keys()][index] ?? null,
      clear: () => data.clear(),
    };
    const queues = new Map<string, Promise<unknown>>();
    const locks = {
      request<T>(key: string, work: (() => T) | object, callback?: () => T) {
        const next = (queues.get(key) ?? Promise.resolve()).then(callback ?? work as () => T);
        queues.set(key, next.catch(() => {}));
        return next;
      },
    };
    setGlobal(t, 'localStorage', storage);
    setGlobal(t, 'sessionStorage', storage);
    setGlobal(t, 'navigator', { locks });
    setGlobal(t, 'window', Object.assign(new EventTarget(), { localStorage: storage, sessionStorage: storage, navigator: { locks } }));
    setGlobal(t, 'indexedDB', undefined);
    return { storage, locks };
  }

  function mockImport(t: TestContext, parent: string, specifier: string, exports: Record<string, unknown>) {
    const key = `batch9:${t.name}`;
    setGlobal(t, key, exports);
    const source = Object.keys(exports).map((name) => `export const ${name} = globalThis[${JSON.stringify(key)}].${name};`).join('\n');
    const hooks = registerHooks({
      resolve(value, context, next) {
        return value === specifier && context.parentURL?.endsWith(parent)
          ? { url: 'data:text/javascript,' + encodeURIComponent(source), shortCircuit: true }
          : next(value, context);
      },
    });
    t.after(() => hooks.deregister());
  }

  function mockComponentHooks(t: TestContext, component: string, initial: unknown[] = []) {
    let cursor = 0;
    const slots = [...initial];
    function useState<T>(value: T | (() => T)) {
      const slot = cursor++;
      if (!(slot in slots)) slots[slot] = typeof value === 'function' ? (value as () => T)() : value;
      return [slots[slot], (next: T) => { slots[slot] = typeof next === 'function' ? next(slots[slot]) : next; }];
    }
    mockImport(t, component, 'react', {
      useState,
      useRef: <T>(current: T) => useState({ current })[0],
      useMemo: <T>(factory: () => T) => factory(),
      useCallback: <T>(fn: T) => fn,
      useEffect() {},
      useLayoutEffect() {},
      useId: () => 'batch9-component',
      useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    });
    return <T>(render: () => T) => {
      cursor = 0;
      return render();
    };
  }

  interface ComponentNode { type: unknown; props: Record<string, any> }
  function componentNodes(element: unknown): ComponentNode[] {
    if (Array.isArray(element)) return element.flatMap(componentNodes);
    if (!element || typeof element !== 'object' || !('props' in element)) return [];
    const node = element as ComponentNode;
    return [node, ...componentNodes(node.props.children)];
  }

  test('floor plan callbacks apply delete, rename, drag and add to the live marker list', async (t) => {
    const { locks } = browser(t);
    const renderHooks = mockComponentHooks(t, 'FloorPlanOverlayTab.tsx?batch9-markers', ['blob:test-floor']);
    const { FloorPlanOverlayTab } = await import('../../src/app/components/fengshui/FloorPlanOverlayTab.tsx?batch9-markers');
    const profile = createDefaultHouseProfile({
      id: 'house',
      floorPlan: {
        ...createDefaultFloorPlan(), imageWidth: 100, imageHeight: 100, showMarkers: true, topDirection: 'north',
        markers: [
          { id: 'door', kind: 'door', label: '大门', x: 10, y: 15 },
          { id: 'bedroom', kind: 'masterBed', label: '卧室', x: 60, y: 60 },
        ],
      },
    });
    assert.ok(saveHouseProfilesStore({ version: 1, activeId: profile.id, profiles: [profile] }));
    const writes: Promise<boolean>[] = [];
    const onUpdateProfile = (update: (live: HouseProfile) => HouseProfile) => {
      const pending = commitHouseProfilesStore((live) => updateHouseProfile(live, profile.id, update)).then(Boolean);
      writes.push(pending);
      return pending;
    };
    const render = () => componentNodes(renderHooks(() => FloorPlanOverlayTab({
      profile, snapshot: computeWorkbenchSnapshot(profile), isDefaultProfile: false, onUpdateProfile,
    })));
    const hold = Promise.withResolvers<void>();
    const lock = locks.request('mingyu_settings_write', () => hold.promise);
    t.after(() => hold.resolve());

    const nodes = render();
    nodes.find(({ props }) => props['aria-label'] === '删除标点 大门')!.props.onClick();
    const rename = { value: '主卧' };
    nodes.find(({ props }) => props.value === '卧室')!.props.onChange({ target: rename });
    rename.value = '输入框之后的值';
    nodes.find(({ props }) => componentNodes(props.children).some(({ props }) => props.children === '+ 厨房灶位') &&
      typeof props.className === 'string' && props.className.includes('fs-profile-chip'))!.props.onClick();

    const active = render();
    const stage = active.find(({ props }) => String(props.className).includes('fs-floor-stage'))!;
    stage.props.ref.current = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 100, height: 100 }) };
    stage.props.onClick({ clientX: 30, clientY: 40 });
    const drag = (label: string, clientX: number, clientY: number) => {
      const pin = active.find(({ props }) => String(props.className).includes('fs-marker-pin') &&
        componentNodes(props.children).some(({ props }) => props.children === label))!;
      const pointer = { pointerId: 1, currentTarget: { setPointerCapture() {} }, preventDefault() {}, stopPropagation() {}, clientX, clientY };
      pin.props.onPointerDown(pointer);
      pin.props.onPointerUp(pointer);
    };
    drag('卧室', 77, 25);
    drag('大门', 55, 55);
    hold.resolve();
    await lock;
    assert.deepEqual(await Promise.all(writes), [true, true, true, true, true]);
    assert.deepEqual(loadHouseProfilesStore().profiles[0]!.floorPlan.markers.map(({ label, x, y }) => ({ label, x, y })), [
      { label: '主卧', x: 77, y: 25 }, { label: '厨房灶位', x: 30, y: 40 },
    ]);
  });

  test('case save validates a merged exact clock against the civil timezone', async (t) => {
    browser(t);
    const base = savePersonalCase({
      year: '2024', month: '3', day: '9', birthTimeKind: 'exact',
      birthHour: '03', birthMinute: '30', timeZoneId: 'America/New_York', timezone: -5,
    });
    assert.deepEqual(validatePersonalCaseCivilClock({ ...base, birthHour: '02' }), { ok: true });
    const dateEdit = await withCaseRecordsWriteLock(() => savePersonalCase({ day: '10' }, base.id, base));
    assert.equal(dateEdit.day, '10');
    assert.throws(() => savePersonalCase({ birthHour: '02' }, base.id, base), (error) =>
      error instanceof PersonalCaseConflictError && /当地钟表时间.*不存在.*夏令时/.test(error.message));
    assert.deepEqual(getPersonalCaseById(base.id), dateEdit);
    const lunar = { ...base, calendar: 'lunar', month: '2', day: '1', birthHour: '02' } as const;
    assert.match(JSON.stringify(validatePersonalCaseCivilClock(lunar)), /2024-03-10T02:30:00 不存在/);

    const fall = { ...base, month: '11', day: '3', birthHour: '01' };
    assert.deepEqual(validatePersonalCaseCivilClock({ ...fall, timezone: -4 }), { ok: true });
    assert.deepEqual(validatePersonalCaseCivilClock({ ...fall, timezone: -5 }), { ok: true });
    assert.match(JSON.stringify(validatePersonalCaseCivilClock({ ...fall, timezone: undefined })), /夏令时回拨歧义/);
  });

  test('compatibility leaves both drafts and the surviving record intact when either target is deleted', async (t) => {
    browser(t);
    for (const deletedFirst of [false, true]) {
      const self = savePersonalCase({ name: '命主一' });
      const partner = savePersonalCase({ name: '命主二' });
      const applied: PersonalCase[] = [];
      const card = (baseCase: PersonalCase, label: string) => {
        const input = { ...baseCase, name: label };
        return {
          getPerson: () => input, shouldSaveToCase: () => true,
          getSaveDraft: () => ({ input, baseCase, validation: { label } }),
          applySavedCase: (saved: PersonalCase) => { applied.push(saved); },
          saveToCasesStore: () => assert.fail('dual saves use one case-store commit'),
        } as PersonFormCardHandle;
      };
      const first = card(self, '甲方草稿'), second = card(partner, '乙方草稿');
      const [deleted, survivor] = deletedFirst ? [self, partner] : [partner, self];
      await withCaseRecordsWriteLock(() => deletePersonalCase(deleted.id));
      await assert.rejects(async () => withCaseRecordsWriteLock(() => persistCompatibilityPersons(first, second)), {
        name: 'Error', message: /档案已删除/,
      });
      assert.deepEqual(applied, []);
      assert.deepEqual(getPersonalCaseById(survivor.id), survivor);
      assert.equal(getPersonalCaseById(deleted.id), null);
      assert.deepEqual([first.getPerson().name, second.getPerson().name], ['甲方草稿', '乙方草稿']);

      const replacement = savePersonalCase({ name: '重选档案' });
      const saved = await withCaseRecordsWriteLock(() =>
        persistCompatibilityPersons(deletedFirst ? card(replacement, '甲方草稿') : first, deletedFirst ? second : card(replacement, '乙方草稿')));
      assert.deepEqual(applied, [saved.self, saved.partner]);
      assert.equal(getPersonalCaseById(saved.self.id)?.name, '甲方草稿');
      assert.equal(getPersonalCaseById(saved.partner.id)?.name, '乙方草稿');
    }
  });

  const filename = 'shard-2025-2049.json';
  const shardName = filename.slice(0, -5);
  const shardPath = `/qizheng-period-data/${qizhengPeriodDataVersion}/${filename}`;
  const shardRaw = readFileSync(`src/systems/qizheng/period-data/${filename}`, 'utf8');
  const officialShard = () => new Response(shardRaw, { headers: { 'content-type': 'application/json' } });

  test("Qizheng validates coverage and shard bytes in the Worker and browser loaders", async (t) => {
    const parsed = JSON.parse(shardRaw);
    const missingYear = structuredClone(parsed);
    delete missingYear.years[2025];
    const truncated = structuredClone(parsed);
    const ingresses = Buffer.from(truncated.years[2025].true.ingresses, 'base64');
    assert.ok(ingresses.length > 10);
    truncated.years[2025].true.ingresses = ingresses.subarray(0, -10).toString('base64');

    assert.equal(isQizhengPeriodShard(missingYear), true);
    assert.equal(isQizhengPeriodShard(missingYear, filename), false);
    assert.equal(isQizhengPeriodShard(truncated, filename), true);
    assert.deepEqual(await parseQizhengPeriodShard(officialShard(), filename), parsed);
    for (const data of [missingYear, truncated]) {
      await assert.rejects(parseQizhengPeriodShard(Response.json(data), filename), /分片格式无效/);
    }
    assert.deepEqual(await parseQizhengPeriodShard(Response.json(missingYear)), missingYear);

    let attempts = 0;
    const input = {
      question: '查看 2025 年流曜',
      birth: { year: 1990, month: 6, day: 15, hour: 12, minute: 0, timezone: 8, longitude: 121.47, latitude: 31.23 },
      flow: { kind: 'year', year: 2025 }, periodEvents: true,
    };
    const calculateOnWorker = () => worker.fetch(new Request('https://batch9.test/api/calculate', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ method: 'qizheng', input }),
    }), {
      MINGYU_ASSET_CACHE_SCOPE: 'batch9-official-shard',
      ASSETS: { async fetch(request) {
        assert.equal(new URL(request.url).pathname, shardPath);
        attempts++;
        return attempts === 1 ? Response.json(missingYear) : attempts === 2 ? Response.json(truncated) : officialShard();
      } },
    });
    assert.equal((await calculateOnWorker()).status, 503);
    assert.equal((await calculateOnWorker()).status, 503);
    const restored = await calculateOnWorker();
    assert.equal(restored.status, 200);
    assert.ok((await restored.json()).data.flowing.period.events.length);
    assert.equal((await calculateOnWorker()).status, 200);
    assert.equal(attempts, 3);

    const browserRequests: Array<RequestCache | undefined> = [];
    setGlobal(t, 'fetch', async (url: string, init?: RequestInit) => {
      assert.equal(url, shardPath);
      browserRequests.push(init?.cache);
      return init?.cache === 'reload' ? officialShard() : Response.json(truncated);
    });
    assert.deepEqual(await browserQizhengPeriodDataset(shardName), parsed);
    assert.deepEqual(browserRequests, [undefined, 'reload']);
  });

  test('Qimen month windows show both sides of Lichun at the same instant used by an explicit range', async () => {
    const birth = { year: 1990, month: 5, day: 15, hour: 12, minute: 0, second: 0, timezone: 8 };
    const currentTime = '2025-05-01T04:00:00Z';
    const question = '2025年2月运势';
    const monthly = await calculate('qimen-lifetime', { birth, currentTime, question });
    const annual = (prompt: string) => prompt.split('\n').find((line) => line.startsWith('流年：'))!;
    const boundary = new Date(getSolarTermBoundary(2025, 3).utcTimestamp).toISOString();
    const [before, after] = annual(monthly.prompt.text).split('｜');
    assert.match(before!, /2025年立春前（甲辰）/);
    assert.ok(before!.includes(`至 ${boundary}，起点含、终点不含`));
    assert.match(after!, /2025年立春后（乙巳）/);
    assert.ok(after!.includes(`［${boundary} 至`));
    const explicit = await calculate('qimen-lifetime', { birth, currentTime, question, periodRange: { startDate: '2025-02-01', endDate: '2025-02-28' } });
    const [explicitBefore, explicitAfter] = annual(explicit.prompt.text).split('｜');
    assert.ok(explicitBefore!.includes(`至 ${boundary}，起点含、终点不含`));
    assert.ok(explicitAfter!.includes(`［${boundary} 至`));
    const replay = await reprompt({ method: 'qimen-lifetime', result: monthly, question });
    assert.equal(annual(replay.prompt.text), annual(monthly.prompt.text));
  });

  test('test-connection catches a cross-tab AI mode change and displays the warning', async (t) => {
    const { storage } = browser(t);
    saveWebAiProfile({ baseUrl: 'https://models.example/v1', apiKey: 'test-key', model: 'test-model' });
    const renderHooks = mockComponentHooks(t, 'WebAiConfigForm.tsx?batch9-connection');
    const { WebAiConfigForm } = await import('../../src/app/components/WebAiConfigForm.tsx?batch9-connection');
    const render = () => componentNodes(renderHooks(() => WebAiConfigForm({})));
    const connectionButton = (nodes: ComponentNode[]) => nodes.find(({ props }) => typeof props.onClick === 'function' &&
      componentNodes(props.children).some(({ props }) => props.children === '测试连通'))!;
    const button = connectionButton(render());
    assert.ok(button);
    let networkCalls = 0;
    setGlobal(t, 'fetch', async () => { networkCalls++; return Response.json({}); });
    storage.setItem(WEB_AI_STORAGE_KEYS.mode, 'builtin');
    button.props.onClick();
    await new Promise(setImmediate);
    const nodes = render();
    const status = nodes.find(({ props }) => props.role === 'status' && /模式.*切换/.test(props.children))!;
    assert.ok(status);
    assert.match(status.props.className, /danger-text/);
    assert.equal(connectionButton(nodes).props.disabled, false);
    assert.equal(networkCalls, 0);
  });

  const currentTime = '2026-01-15T04:00:00Z';
  const question = '核对盘面';
  const props = (method: string, data: unknown) => ({ method, data, result: undefined });

  test('卜卦退化盘显示七星与审盘原因，只有真实宫头才绘制盘轮', async (t) => {
    loadBrowserStyles(t);
    const { HoraryBoard } = await import('../../src/app/components/boards/astro/HoraryBoard');
    const horary = { houseSystem: 'whole_sign', quesitedHouse: 7 } as const;
    const degenerate = calculateHoraryData({ divinationTime: '2024-01-01T00:00:00Z', horary: {
      ...horary, latitude: 66.56159081410838, longitude: 169.84873659211394,
    } });
    assert.equal(degenerate.asc, null);
    const html = await renderBoard(HoraryBoard, props('horary', degenerate));
    assert.match(html, /黄道与地平重合/);
    assert.match(html, /古典七星落位与尊贵表/);
    assert.doesNotMatch(html, /古典卜卦十二宫星盘图/);
    for (const key of CLASSICAL_PLANETS) assert.ok(html.includes(WESTERN_PLANET_NAMES_ZH[key]), key);

    const regular = calculateHoraryData({ divinationTime: currentTime, horary: { ...horary, latitude: 39.9, longitude: 116.4 } });
    const aspect = { aspect: 'trine', phase: 'applying', orb: 2.25 };
    const chart = { ...regular, significatorAspects: { querentToQuesited: aspect } };
    const regularHtml = await renderBoard(HoraryBoard, props('horary', chart));
    assert.match(regularHtml, /古典卜卦十二宫星盘图/);
    assert.match(regularHtml, /三合（入相，相位偏差 2\.25°）/);
    assert.doesNotMatch(regularHtml, /容许度/);
    assert.doesNotMatch(await renderBoard(HoraryBoard, props('horary', { ...chart, cusps: [] })), /古典卜卦十二宫星盘图/);
  });

  test('梅花本互变卦按动爻标示上下卦体用，重复卦名不影响位置', async (t) => {
    loadBrowserStyles(t);
    const { HexagramBoard } = await import('../../src/app/components/boards/traditional/HexagramBoard');
    for (const [upperTrigramIndex, lowerTrigramIndex, movingYaoIndex, original] of [
      [1, 1, 1, '乾为天'], [4, 4, 5, '震为雷'], [1, 5, 1, '天风姤'],
    ] as const) {
      const data = generateMeihuaChart(new Date(currentTime), { method: 'random' }, { upperTrigramIndex, lowerTrigramIndex, movingYaoIndex });
      assert.equal(data.originalName, original);
      for (const snapshot of [data, { ...data, yaosDetail: undefined }]) {
        const html = await renderBoard(HexagramBoard, props('meihua', snapshot));
        const cards = [...html.matchAll(/<article class="hx-mh-card[\s\S]*?<\/article>/g)];
        assert.equal(cards.length, 3);
        for (const [card] of cards) {
          const roles = [...card.matchAll(/<small class="[^"]*\btext-primary-strong\b[^"]*">([体用])/g)].map((match) => match[1]);
          assert.deepEqual(roles, [data.yaosDetail[5].tiYong, data.yaosDetail[0].tiYong], original);
        }
      }
    }
  });

  test('大六壬十二宫仅给天盘旬空落点加虚线', async (t) => {
    loadBrowserStyles(t);
    const { LiurenBoard } = await import('../../src/app/components/boards/traditional/LiurenBoard');
    const { data } = await calculate('liuren', { question, divinationTime: '2026-01-20T12:00:00+08:00' });
    const html = await renderBoard(LiurenBoard, props('liuren', data));
    const cells = [...html.matchAll(/<div style="grid-column:\d;grid-row:\d" class="([^"]*)">[\s\S]*?<small class="text-muted-foreground">([子丑寅卯辰巳午未申酉戌亥])<\/small>/g)];
    assert.equal(cells.length, 12);
    const dashed = cells.filter(([, style]) => style.includes('border-dashed')).map(([, , under]) => under).sort();
    assert.deepEqual(dashed, data.heavenlyPlate.filter(({ isVoid }) => isVoid).map(({ under }) => under).sort());
    assert.notDeepEqual(dashed, [...data.xunKong].sort());
  });

  test('八宅按年份和坐山匹配不同顺序的候选，并提供命卦单盘八方', async (t) => {
    loadBrowserStyles(t);
    const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
    const person = { kind: 'birth', year: 2024, month: 2, day: 4, gender: 'female', timezone: 8 };
    const { data } = await calculate('bazhai', { question, person,
      house: { kind: 'measurement', reading: 'sit', degree: 22.5, northReference: 'true', uncertaintyDegrees: 1 },
    });
    const comparisons = [...data.comparisons].reverse();
    const selected = comparisons[0];
    const house = data.houses.find(({ sitMountain }) => sitMountain === selected.sitMountain)!;
    const mingPalace = data.mingPalaces.find(({ year }) => year === selected.year)!;
    const html = await renderBoard(TraditionBoard, props('bazhai', { ...data, comparisons }));
    assert.ok(html.includes(`${selected.year}年 · 女命 · 坐${house.sitMountain}向${house.facingMountain}`));
    for (const candidate of comparisons) assert.ok(html.includes(`${candidate.year}年 · 坐${candidate.sitMountain}`));
    const differentStar = mingPalace.starPalaces.find((slot) => data.mingPalaces[0].starPalaces
      .some((other) => slot.direction === other.direction && slot.relation !== other.relation));
    assert.ok(differentStar);
    assert.ok(html.includes(`<small>${differentStar.relation}</small>`));

    const personal = await calculate('bazhai', { question, person: { kind: 'gua', mingGua: '坎' } });
    const personalHtml = await renderBoard(TraditionBoard, props('bazhai', personal.data));
    assert.match(personalHtml, /bz-eight-grid/);
    assert.equal([...personalHtml.matchAll(/>命 [^<]+·[吉凶]</g)].length, 8);
    for (const { label, direction, luck } of personal.data.mingPalaces[0].palaces) {
      assert.ok(personalHtml.includes(`${direction} · `));
      assert.ok(personalHtml.includes(`命 ${label}·${luck}`));
    }
  });

  test('小六壬未选宫复用引擎方位与吉、迟滞、凶阻三态', async (t) => {
    loadBrowserStyles(t);
    const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
    const { data } = await calculate('xiaoliuren', { question, divinationTime: currentTime });
    const html = await renderBoard(TraditionBoard, props('xiaoliuren', { ...data, sequence: undefined }));
    assert.match(html, /wb-badge-neutral">迟滞<\/span><\/div><small>玄武 · 土 · 西南／东北 · 平迟/);
    assert.match(html, /六合 · 水 · 正北／西南 · 吉/);
    assert.match(html, /wb-badge-good">吉</);
    assert.match(html, /wb-badge-warn">凶阻</);
    assert.doesNotMatch(html, /玄武\/螣蛇/);
  });

  test('姓名区分指定偏好与命局取证，显示命中字与三才运势，字典搜索显示 items', async (t) => {
    loadBrowserStyles(t);
    const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
    const { data: name } = await calculate('chinese-name', { question, fullName: '李清海', preferredElements: ['水'] });
    const html = await renderBoard(TraditionBoard, props('chinese-name', name));
    assert.match(html.replace(/<[^>]+>/g, ''), /用户指定五行水（命中清、海）/);
    assert.doesNotMatch(html, /喜水（命中清、海）|命局取证|稳定五行方向/);
    assert.ok(html.includes(name.analysis.sancaiEvidence.relations.map(({ explanation }) => explanation).join(' ｜ ')));
    const birth = { year: 1990, month: 7, day: 12, timezone: 8, clock: { kind: 'exact', hour: 12, minute: 0, second: 0 } } as const;
    const { data: automatic } = await calculate('chinese-name', { question, fullName: '李清海', birth });
    const birthHtml = await renderBoard(TraditionBoard, props('chinese-name', automatic));
    const birthText = birthHtml.replace(/<[^>]+>/g, '');
    assert.match(birthText, /命局取证出生用神复核（水：喜）/);
    assert.ok(birthText.includes(`稳定五行方向${automatic.analysis.preferredElements.join('、')}（命中清、海）`));
    assert.doesNotMatch(birthText, /用户指定五行/);
    const { data: dictionary } = await calculate('character-query', { question, query: { kind: 'search', radical: '木', limit: 3 } });
    assert.ok('items' in dictionary.result);
    const dictionaryHtml = await renderBoard(TraditionBoard, props('character-query', dictionary));
    assert.match(dictionaryHtml, /汉字解析[\s\S]*?共 279 字 · 当前页 3 字/);
    for (const { char, kangxiStrokes } of dictionary.result.items) {
      assert.ok(dictionaryHtml.includes(`>${char}</strong>`));
      assert.ok(dictionaryHtml.includes(`康熙${kangxiStrokes}画`));
    }
  });

  test('皇极年月日时和六日逐爻主盘同时保留值年背景与当盘各卦', async (t) => {
    loadBrowserStyles(t);
    const { TaiyiBoard } = await import('../../src/app/components/boards/traditional/TaiyiBoard');
    for (const huangji of [
      { mode: 'datetime', date: currentTime },
      { mode: 'six-day', dateTime: '2026-08-24T15:30:00+08:00', calendarModel: 'six-day-seven-part' },
    ] as const) {
      const { data } = await calculate('huangji-jingshi', { question, huangji });
      const html = await renderBoard(TaiyiBoard, props('huangji-jingshi', data));
      assert.match(html, /值卦层级与卦变/);
      const labels = huangji.mode === 'datetime' ? ['值年卦', '月经卦', '旬纬卦', '日卦', '时经卦'] : ['经卦', '当日变卦', '时变卦'];
      const hexagrams = huangji.mode === 'datetime' ? data.chart.dateTimeForecast.hexagrams : data.chart.sixDayCycle.hexagrams;
      for (const [index, { name }] of Object.values(hexagrams).entries()) {
        assert.ok(html.includes(`<b>${labels[index]}</b>`));
        assert.ok(html.includes(`<strong>${name}</strong>`));
      }
    }
  });

  test('太乙和皇极范围盘列出半开时段，默认展示首个分支的单盘', async (t) => {
    loadBrowserStyles(t);
    const { TaiyiBoard } = await import('../../src/app/components/boards/traditional/TaiyiBoard');
    const range = { start: '2024-02-19T02:30:00Z', end: '2024-02-19T04:30:00Z' };
    const input = { question, currentTime, range };
    const taiyi = await calculate('taiyi', { ...input, taiyi: { scope: 'hour' } });
    const huangji = await calculate('huangji-jingshi', { ...input, huangji: { mode: 'datetime' } });
    for (const [method, { data }, title] of [
      ['taiyi', taiyi, '太乙神数九宫盘'], ['huangji', huangji, '年月日时经纬卦'],
    ] as const) {
      assert.ok('branches' in data);
      assert.ok(data.branches.length >= 2);
      const html = await renderBoard(TaiyiBoard, props(method, data));
      assert.match(html, /起点含、终点不含/);
      assert.match(html, /aria-pressed="true">分支 1 \[2024-02-19 10:30:00, 2024-02-19 \d\d:00:00\)/);
      assert.match(html, /aria-pressed="false">分支 2 \[/);
      assert.ok(html.includes(title));
      for (const branch of [data.branches[0], data.branches.at(-1)!]) {
        const branchHtml = await renderBoard(TaiyiBoard, props(method, { ...data, branches: [branch] }));
        const singleHtml = await renderBoard(TaiyiBoard, props(method, { chart: branch.chart }));
        assert.ok(branchHtml.endsWith(singleHtml));
      }
    }
  });

  test('看板典籍从皇极 position 与五运司天在泉的规范键取得相同摘录', async () => {
    const { resolveBoardClassicsData } = await import('../../src/app/components/boards/shared/board-classics');
    const { data } = await calculate('huangji-jingshi', { question, huangji: { mode: 'year', year: 2026 } });
    const huangji = await resolveBoardClassicsData('huangji-jingshi', data);
    assert.deepEqual(huangji?.excerpts, selectHuangjiClassics(['元', '会', '运', '世']));
    const chart = calculateWuyunLiuqi({ year: 2026 });
    const expected = selectWuyunClassics(['丙辛化水', '少阴君火司天', '阳明燥金在泉']);
    assert.equal(expected.length, 3);
    for (const annualMovement of [chart.annualMovement, { name: chart.annualMovement.name }]) {
      const wuyun = await resolveBoardClassicsData('wuyun-liuqi', { chart: { ...chart, annualMovement } });
      assert.deepEqual(wuyun?.excerpts, expected);
    }
  });

  test('数字能量可视化盘面正常渲染标准化号码、展开序列与数理摘要', async (t) => {
    loadBrowserStyles(t);
    const { TraditionBoard } = await import('../../src/app/components/boards/traditional/TraditionBoards');
    const { data } = await calculate('number-energy', { question, value: '102503' });
    const html = await renderBoard(TraditionBoard, props('number-energy', data));
    assert.ok(html.includes('数字能量八星磁场盘'));
    assert.ok(html.includes(data.normalized));
    assert.ok(html.includes(data.energySequence));
  });

  test('牙牌古法三轮仅作总计，逐轮分级且不采信外加总评级', async (t) => {
    loadBrowserStyles(t);
    const { YapaiBoard } = await import('../../src/app/components/boards/cards/YapaiBoard');
    const { data } = await calculate('yapai', { question, currentTime, yapai: { spread: 'classical-full', selectionMode: 'random' } });
    assert.ok(data.classical);
    const html = await renderBoard(YapaiBoard, props('yapai', data));
    assert.ok(html.includes(`<p>三轮合计 ${data.classical.totalOpenings} 开（只作统计，逐轮分级）</p>`));
    const graded = await renderBoard(YapaiBoard, props('yapai', { ...data, classical: { ...data.classical, grade: '上上' } }));
    assert.ok(graded.includes(`<p>三轮合计 ${data.classical.totalOpenings} 开（只作统计，逐轮分级）</p>`));
  });

  test('紫微合盘表头区分宫数和双向叠宫条数', async (t) => {
    loadBrowserStyles(t);
    const { ZiweiSynastryBoard } = await import('../../src/app/components/boards/natal-east/ZiweiSynastryBoard');
    const person1 = { gender: 'female', birth: { year: 1990, month: 5, day: 15, clock: { kind: 'exact', hour: 14, minute: 30, second: 0 }, timezone: 8 } };
    const person2 = { gender: 'male', birth: { year: 1992, month: 8, day: 12, clock: { kind: 'exact', hour: 9, minute: 0, second: 0 }, timezone: 8 } };
    const { data } = await calculate('ziwei-synastry', { question, person1, person2 });
    const html = await renderBoard(ZiweiSynastryBoard, props('ziwei-synastry', data));
    assert.match(html, /同支叠宫 12 宫 · 双向 24 条/);
    assert.match(html, /同支叠宫与流年同步[\s\S]*?12宫/);
  });

  test('宿曜 28 年条默认取斗，仅依流年归并规则，缺规则不擅自推断', async (t) => {
    loadBrowserStyles(t);
    const { SuyaoBoard } = await import('../../src/app/components/boards/astro/SuyaoBoard');
    const input = { question, person1: { year: 1990, month: 5, day: 15, timezone: 8 }, targetDate: { year: 2011, month: 6, day: 1 } };
    const { data } = await calculate('suyao', input);
    assert.equal(data.timing.year.oxMergeRule, 'dou');
    const defaultHtml = await renderBoard(SuyaoBoard, props('suyao', data));
    assert.equal(defaultHtml.match(/2010年<\/small><strong>([^<]+)/)?.[1], '斗宿');
    for (const [yearRule, optionRule, expected] of [
      [undefined, undefined, undefined], [undefined, 'nv', undefined], [undefined, 'dou', undefined],
      ['nv', 'dou', '女宿'], ['dou', 'nv', '斗宿'],
    ] as const) {
      const snapshot = { ...data, options: { oxMergeRule: optionRule }, timing: { ...data.timing, year: { ...data.timing.year, oxMergeRule: yearRule } } };
      const html = await renderBoard(SuyaoBoard, props('suyao', snapshot));
      assert.equal(html.match(/2010年<\/small><strong>([^<]+)/)?.[1], expected);
    }
  });

  test('立春前住宅向导、报告和户型图提示词共用流年，房间参考真北朝向', async (t) => {
    loadBrowserStyles(t);
    const { default: Workbench } = await import('../../src/app/components/fengshui/FengShuiWorkbench');
    const { FloorPlanOverlayTab } = await import('../../src/app/components/fengshui/FloorPlanOverlayTab');
    const { RoomDirectionPicker } = await import('../../src/app/components/fengshui/RoomDirectionPicker');
    const { createDefaultHouseProfile, PROFILES_STORAGE_KEY } = await import('../../src/app/components/fengshui/fengshui-store');
    const { computeAnnualFengShuiSha, computeWorkbenchSnapshot } = await import('../../src/app/components/fengshui/fengshui-engine');
    const profile = createDefaultHouseProfile({ constructionYear: 2020, orientationKind: 'degree', degreeReading: 'facing',
      degree: 20, northReference: 'magnetic', magneticDeclination: 10, flowGranularity: 'date', flowDate: '2026-01-15', flowYear: 2026 });
    const snapshot = computeWorkbenchSnapshot(profile);
    assert.equal(snapshot.correctedDegree, 210);
    assert.equal(snapshot.rawResidentialResult.data.xuankong?.flow?.year.year, 2025);
    const annual = computeAnnualFengShuiSha(2025);
    for (const palace of annual.annualPalaces) assert.equal(snapshot.palaces.find(({ earth }) => earth === palace.earth)?.xuankong?.yearStar, palace.star);

    setGlobal(t, 'window', { localStorage: { getItem: (key: string) => key === PROFILES_STORAGE_KEY
      ? JSON.stringify({ version: 1, activeId: profile.id, profiles: [profile] }) : null } });
    const workbenchProps = { personalCases: [], onExecuteDivination() {}, onOpenAlmanacPreset() {} };
    const wizard = await renderBoard(Workbench, workbenchProps);
    assert.match(wizard, /指南针角度[^>]*value="20"/);
    assert.match(wizard, /rotate\(30 130 130\)/);
    assert.match(wizard, /2025忌动土/);
    assert.doesNotMatch(wizard, /2026忌动土/);
    const rooms = findRenderProps(renderHookTree(() => Workbench(workbenchProps), [undefined, 3]),
      (element) => element.type === RoomDirectionPicker);
    assert.equal(rooms?.facingSideDir, '东北');

    profile.hasCompletedWizard = true;
    const report = await renderBoard(Workbench, workbenchProps);
    assert.match(report, /面向 30°/);
    assert.match(report, /2025年（乙巳）动土与旺位/);
    assert.doesNotMatch(report, /2026年（丙午）动土与旺位/);
    const overlay = renderHookTree(() => FloorPlanOverlayTab({ profile, snapshot, async onUpdateProfile() { return true; } }));
    const copy = findRenderProps(overlay, (element) => element.props.label === '复制提示词');
    assert.match(String(copy?.text), /2025（乙巳）年流年神煞/);
    assert.doesNotMatch(String(copy?.text), /2026（丙午）年流年神煞/);
    const direction = annual.annualPalaces.find(({ star }) => star === 5)?.direction;
    assert.ok(String(copy?.text).includes(`流年五黄：${direction}`));
  });

  test('奇门与六爻看板直接复用引擎口径，九宫击刑入墓门迫与纳甲月破零分歧', () => {
    const stems = ['乙', '丙', '丁', '戊', '己', '庚', '辛', '壬', '癸'] as const;
    for (let gong = 1; gong <= 9; gong++) {
      for (const stem of stems) {
        const checks = inspectQimenPalaceObstructions({
          gong,
          tianPan: { star: '天蓬', stem },
          renPan: { door: '休门' },
        });
        const expected = checks.punishments.includes(stem) && checks.tombs.some((t) => t.stem === stem) ? '刑墓'
          : checks.punishments.includes(stem) ? '击刑'
          : checks.tombs.some((t) => t.stem === stem) ? '入墓' : '';
        assert.equal(getQimenStemHarm(stem, gong), expected);
      }
      assert.equal(isQimenGateHarm('伤门', gong), gong === 2 || gong === 5 || gong === 8);
      assert.equal(isQimenGateHarm('开门', gong), gong === 3 || gong === 4);
    }
    assert.equal(getQimenStemHarm('己', 8), '入墓');
    assert.equal(getQimenStemHarm('庚', 8), '刑墓');
    assert.equal(getQimenStemHarm('癸', 2), '入墓');
    assert.equal(formatQimenXunHead('丙寅'), '甲子戊');
    assert.equal(formatQimenXunHead('癸未'), '甲戌己');
    assert.deepEqual(getHexagramNajiaStems('乾', '坤'), { inner: '甲', outer: '癸' });
    assert.equal(getMonthBreakBranch('丙子'), '午');
    assert.equal(starTimeliness(5, 4), '五黄煞');
    assert.equal(formatAstroHouseSystem('regiomontanus'), '雷吉奥蒙塔努斯');
    assert.equal(formatAstroHouseSystem('alcabitius'), '阿尔卡比特');
    for (const method of DIVINATION_FORM_METHODS) {
      assert.ok(DEFAULT_RESULT_QUESTIONS.has(getDefaultQuestionForMethod(method)), method);
    }
  });

  function renderHookTree(render: () => ReactElement, state: unknown[] = []) {
    const dispatcher = (React as unknown as { __CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE: { H: unknown } })
      .__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    let index = 0;
    const original = dispatcher.H;
    dispatcher.H = {
      useState: (initial: unknown) => [state[index++] ?? (typeof initial === 'function' ? initial() : initial), () => {}],
      useMemo: (factory: () => unknown) => factory(),
      useCallback: (callback: unknown) => callback,
      useRef: (current: unknown) => ({ current }),
      useEffect() {},
      useLayoutEffect() {},
      useSyncExternalStore: <T>(_subscribe: unknown, getSnapshot: () => T) => getSnapshot(),
    };
    try { return render(); } finally { dispatcher.H = original; }
  }

  function findRenderProps(tree: unknown, matches: (node: ReactElement<Record<string, unknown>>) => boolean): Record<string, unknown> | undefined {
    if (Array.isArray(tree)) {
      for (const child of tree) {
        const props = findRenderProps(child, matches);
        if (props) return props;
      }
    } else if (React.isValidElement<Record<string, unknown>>(tree)) {
      return matches(tree) ? tree.props : findRenderProps(tree.props.children, matches);
    }
  }
});
