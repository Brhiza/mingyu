import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import {
  buildComprehensiveFengShuiPrompt,
  computeAnnualFengShuiSha,
  computeWorkbenchSnapshot,
  evaluateFloorPlanMarkers,
} from '../../src/app/components/fengshui/fengshui-engine';
import {
  analyzeFloorPlanGeometry,
  vectorPlanToMarkers,
} from '../../src/app/components/fengshui/floor-plan-geometry';
import {
  createDefaultFloorPlan,
  createDefaultHouseProfile,
  createTemplateVectorPlan,
  decodeHouseProfilesStore,
  PROFILES_STORAGE_KEY,
  sanitizeFloorPlanVectorPlan,
  type FloorPlanVectorPlan,
} from '../../src/app/components/fengshui/fengshui-store';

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

test('无底图纯矢量手绘 Canvas 导出不依赖源图片 URL，且 Store 清洗保留合法矢量数据', async (t: TestContext) => {
  const { exportFloorPlanCanvas } = await import('../../src/app/components/fengshui/exportFloorPlanCanvas');
  const plan = createTemplateVectorPlan('studio');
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
  const noop = () => {};
  const ctx = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    fillRect: (x: number, y: number, w: number, h: number) => calls.push(`fillRect:${w}x${h}`),
    strokeRect: noop,
    fillText: (text: string) => calls.push(`text:${text}`),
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

  assert.equal(canvas.width, 1200);
  assert.equal(canvas.height, 900);
  assert.ok(calls.includes('fillRect:1200x900'));
  assert.ok(calls.some((c) => c === 'text:起居卧区'));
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
