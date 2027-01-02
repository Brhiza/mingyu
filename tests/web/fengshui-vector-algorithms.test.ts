import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import {
  MAX_VECTOR_OPENINGS,
  MAX_VECTOR_ROOMS,
  createDefaultFloorPlan,
  createTemplateVectorPlan,
  type FloorPlanVectorPlan,
} from '../../src/app/components/fengshui/fengshui-store';
import {
  angleMatchesFacing,
  detectFloorPlanHazards,
  perpendicularDistanceToOpeningLine,
  buildOccupancyGrid,
} from '../../src/app/components/fengshui/floor-plan-geometry-primitives';
import { traceOuterOutline, type CropBox } from '../../src/app/components/fengshui/floor-plan-mask-geometry';
import {
  buildRoomFromFreehand,
  rotateOpening90,
  snapOpeningToNearestWall,
} from '../../src/app/components/fengshui/floor-plan-vector-snap';
import { vectorizeFloorPlanMasks } from '../../src/app/components/fengshui/floor-plan-vectorizer';
import {
  buildAutoInitVectorPlanPatch,
  buildExportFloorPlanOptions,
  guardVectorPlanLimits,
} from '../../src/app/components/fengshui/floor-plan-overlay-actions';
import {
  inferFloorPlanFromRgba,
  inferFloorPlanFromRgbaAsync,
} from '../../src/app/components/fengshui/floorplan-vision-engine';

const fillRect = (mask: Uint8Array, size: number, x0: number, y0: number, x1: number, y1: number, value: number) => {
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      mask[y * size + x] = value;
    }
  }
};

describe('fengshui vector algorithms', () => {
  test('vectorizeFloorPlanMasks 提取外轮廓、房间分类（含主卧晋升）与门窗，且噪声图返回中文提示', () => {
    const size = 64;
    const box: CropBox = { padX: 0, padY: 0, nw: 64, nh: 64, origWidth: 800, origHeight: 600 };
    const emptyStruct = new Uint8Array(size * size);
    const emptyRoom = new Uint8Array(size * size);
    const emptyRes = vectorizeFloorPlanMasks(emptyStruct, emptyRoom, box, size, 'ai_photo');
    assert.equal(emptyRes.plan, null);
    assert.match(emptyRes.warning ?? '', /未识别出/);

    const struct = new Uint8Array(size * size);
    const room = new Uint8Array(size * size);
    // 房屋主轮廓（墙体像素值 2，室内值 1，门值 3，窗值 4）
    fillRect(struct, size, 8, 8, 56, 56, 2);
    // 客厅
    fillRect(struct, size, 10, 10, 32, 42, 1);
    fillRect(room, size, 10, 10, 32, 42, 1);
    // 较大卧室 -> 应晋升为主卧
    fillRect(struct, size, 34, 10, 54, 34, 1);
    fillRect(room, size, 34, 10, 54, 34, 2);
    // 较小卫生间
    fillRect(struct, size, 34, 36, 54, 52, 1);
    fillRect(room, size, 34, 36, 54, 52, 4);
    // 底部入户门 + 内部房门 + 顶部外窗
    fillRect(struct, size, 16, 54, 26, 56, 3);
    fillRect(struct, size, 32, 20, 34, 28, 3);
    fillRect(struct, size, 14, 8, 28, 10, 4);

    const res = vectorizeFloorPlanMasks(struct, room, box, size, 'ai_sketch');
    assert.ok(res.plan);
    assert.equal(res.plan.source, 'ai_sketch');
    assert.ok(res.plan.outline.length >= 4);
    assert.equal(res.roomCount, 3);
    assert.ok(res.plan.rooms.some((r) => r.kind === 'living'));
    assert.ok(res.plan.rooms.some((r) => r.kind === 'masterBed'));
    assert.ok(res.plan.rooms.some((r) => r.kind === 'bath'));
    assert.ok(res.plan.openings.some((o) => o.kind === 'mainDoor'));
    assert.ok(res.plan.openings.some((o) => o.kind === 'roomDoor'));
    assert.ok(res.plan.openings.some((o) => o.kind === 'window'));
  });

  test('traceOuterOutline 采用 Jacob 终止条件，正确追踪 8 字捏点与单像素桥且不早停', () => {
    const box: CropBox = { padX: 0, padY: 0, nw: 40, nh: 40, origWidth: 400, origHeight: 400 };
    const size = 40;

    // 单孤立像素返回空数组
    const dot = new Uint8Array(size * size);
    dot[10 * size + 10] = 1;
    assert.deepEqual(traceOuterOutline(dot, size, box), []);

    // 1 像素水平细桥正常终止且不死循环
    const bridge = new Uint8Array(size * size);
    for (let x = 5; x <= 25; x++) bridge[10 * size + x] = 1;
    const bridgePoly = traceOuterOutline(bridge, size, box);
    assert.ok(Array.isArray(bridgePoly));

    // L 型凹缺轮廓保留至少 6 个关键顶点
    const lMask = new Uint8Array(size * size);
    fillRect(lMask, size, 4, 4, 20, 36, 1);
    fillRect(lMask, size, 20, 20, 36, 36, 1);
    const lPoly = traceOuterOutline(lMask, size, box);
    assert.ok(lPoly.length >= 6, `L 型外轮廓应保留凹角，实际顶点=${lPoly.length}`);

    // 8 字双叶捏点图形：起点 (20, 4) 仅通过斜对角 (19, 5) 与 (21, 5) 连接左右两叶，旧实现会在返回起点后漏掉左叶
    const pinch = new Uint8Array(size * size);
    pinch[4 * size + 20] = 1;
    fillRect(pinch, size, 6, 5, 20, 28, 1);
    fillRect(pinch, size, 21, 5, 34, 28, 1);
    const pinchPoly = traceOuterOutline(pinch, size, box);
    const minX = Math.min(...pinchPoly.map((p) => p.x));
    const maxX = Math.max(...pinchPoly.map((p) => p.x));
    assert.ok(minX <= 22 && maxX >= 78, `双叶外轮廓应同时覆盖左右两叶，实际 x=[${minX}, ${maxX}]`);
  });

  test('snapOpeningToNearestWall 与 buildRoomFromFreehand 正确吸附墙线并生成 vr_ 客户端 ID', () => {
    const plan = createTemplateVectorPlan('studio');
    // 靠近底部外墙 y=88
    const snappedH = snapOpeningToNearestWall({ x: 60, y: 84 }, plan, 'window', 'op_h');
    assert.equal(snappedH.y1, 88);
    assert.equal(snappedH.y2, 88);
    // 靠近房间竖墙 x=38
    const snappedV = snapOpeningToNearestWall({ x: 40, y: 40 }, plan, 'roomDoor', 'op_v');
    assert.equal(snappedV.x1, 38);
    assert.equal(snappedV.x2, 38);
    // 远离所有墙线 (>9) 回退为水平居中放置
    const free = snapOpeningToNearestWall({ x: 62, y: 42 }, plan, 'mainDoor', 'op_f');
    assert.equal(free.y1, free.y2);
    assert.equal(free.y1, 42);

    // 过小笔迹拒绝成房
    assert.equal(buildRoomFromFreehand([{ x: 10, y: 10 }, { x: 12, y: 12 }], 0), null);
    const r1 = buildRoomFromFreehand([{ x: 10, y: 10 }, { x: 40, y: 35 }], 0);
    const r2 = buildRoomFromFreehand([{ x: 45, y: 10 }, { x: 75, y: 35 }], 1);
    assert.ok(r1 && r2);
    assert.match(r1.id, /^vr_/);
    assert.match(r2.id, /^vr_/);
    assert.notEqual(r1.id, r2.id);
    assert.equal(r1.kind, 'living');
    assert.equal(r2.kind, 'bedroom');
  });

  test('rotateOpening90 按 aspectRatio 校准物理长度并安全 clamp 到 [0, 100]', () => {
    const wideDoor = { id: 'o1', kind: 'mainDoor' as const, x1: 40, y1: 50, x2: 60, y2: 50 };
    // aspectRatio=2 (W=200, H=100): 水平 20%(=40px) -> 竖直 40%(=40px)
    const rot1 = rotateOpening90(wideDoor, 2);
    assert.equal(rot1.x1, 50);
    assert.equal(rot1.x2, 50);
    assert.equal(rot1.y1, 70);
    assert.equal(rot1.y2, 30);
    // 再次旋转还原物理长度与位置
    const rot2 = rotateOpening90(rot1, 2);
    assert.deepEqual([rot2.x1, rot2.y1, rot2.x2, rot2.y2], [60, 50, 40, 50]);

    // 贴顶边界旋转：平移保持长度且不越出 [0, 100]
    const topEdge = { id: 'o2', kind: 'window' as const, x1: 45, y1: 2, x2: 55, y2: 2 };
    const topRot = rotateOpening90(topEdge, 4 / 3);
    assert.ok(topRot.y1 >= 0 && topRot.y1 <= 100 && topRot.y2 >= 0 && topRot.y2 <= 100);
    assert.ok(Math.abs(Math.abs(topRot.y1 - topRot.y2) - 10 * (4 / 3)) < 0.05);

    // 超出画布尺寸旋转：两端 clamp 在 [0, 100]
    const huge = { id: 'o3', kind: 'window' as const, x1: 0, y1: 50, x2: 100, y2: 50 };
    const hugeRot = rotateOpening90(huge, 2);
    assert.equal(hugeRot.y1, 100);
    assert.equal(hugeRot.y2, 0);
  });

  test('穿堂煞/门冲法向夹角与垂直距离统一按 (x, y / aspectRatio) 物理空间计算', () => {
    const hDoor = { id: 'd', kind: 'mainDoor' as const, x1: 50, y1: 10, x2: 60, y2: 10 };
    // aspectRatio=2 时，纵向 50% 物理距离等价于横向 25%
    assert.equal(perpendicularDistanceToOpeningLine({ x: 55, y: 60 }, hDoor, 2), 25);
    assert.equal(perpendicularDistanceToOpeningLine({ x: 55, y: 60 }, hDoor, 1), 50);

    // 横向偏移 30%（物理 60），纵向 50%（物理 25），cos≈0.38 < 0.68（宽图不应误判正对）
    assert.equal(angleMatchesFacing(hDoor, { x: 85, y: 60 }, 2), false);
    // 若误用 1:1 坐标（dx=30, dy=50 -> cos≈0.86 >= 0.68）会错判为正对
    assert.equal(angleMatchesFacing(hDoor, { x: 85, y: 60 }, 1), true);

    const widePlan: FloorPlanVectorPlan = {
      version: 1,
      source: 'sketch',
      aspectRatio: 2,
      outline: [{ x: 5, y: 10 }, { x: 95, y: 10 }, { x: 95, y: 90 }, { x: 5, y: 90 }],
      rooms: [{ id: 'r1', kind: 'living', label: '宽厅', x: 5, y: 10, width: 90, height: 80 }],
      openings: [
        hDoor,
        { id: 'w', kind: 'window', x1: 80, y1: 60, x2: 90, y2: 60 },
      ],
    };
    const { grid } = buildOccupancyGrid(widePlan);
    const wideHazards = detectFloorPlanHazards(widePlan, grid, 50, 50, { width: 90, height: 80 }, 2);
    assert.equal(wideHazards.some((h) => h.kind === 'chuantang'), false);

    // 窄长竖图（aspectRatio=0.5）下同一位置纵向物理距离拉长为 100，构成直对穿堂
    const tallHazards = detectFloorPlanHazards({ ...widePlan, aspectRatio: 0.5 }, grid, 50, 50, { width: 90, height: 80 }, 0.5);
    assert.equal(tallHazards.some((h) => h.kind === 'chuantang'), true);
  });

  test('buildAutoInitVectorPlanPatch 与 guardVectorPlanLimits 保护底图直画与上限不覆盖末项', () => {
    const imgOnlyFp = {
      ...createDefaultFloorPlan(),
      imageWidth: 1600,
      imageHeight: 800,
      topDirection: 'unknown' as const,
      vectorPlan: undefined,
    };
    const autoInit = buildAutoInitVectorPlanPatch(imgOnlyFp);
    assert.ok(autoInit);
    assert.equal(autoInit.patch.showVectorLayer, true);
    assert.equal(autoInit.patch.vectorPlan?.aspectRatio, 2);
    assert.equal(autoInit.patch.topDirection, 'north');

    const fullRoomsPlan: FloorPlanVectorPlan = {
      version: 1,
      source: 'sketch',
      aspectRatio: 4 / 3,
      outline: [],
      rooms: Array.from({ length: MAX_VECTOR_ROOMS }, (_, i) => ({
        id: `r_${i + 1}`, kind: 'bedroom' as const, label: `房${i + 1}`, x: 10, y: 10, width: 10, height: 10,
      })),
      openings: Array.from({ length: MAX_VECTOR_OPENINGS }, (_, i) => ({
        id: `o_${i + 1}`, kind: 'window' as const, x1: 10, y1: 10, x2: 20, y2: 10,
      })),
    };
    // 正常改名/移动允许
    assert.deepEqual(guardVectorPlanLimits(fullRoomsPlan, {
      ...fullRoomsPlan,
      rooms: fullRoomsPlan.rooms.map((r, i) => (i === 0 ? { ...r, label: '改名' } : r)),
    }), { allowed: true });
    // 删除末项允许
    assert.deepEqual(guardVectorPlanLimits(fullRoomsPlan, {
      ...fullRoomsPlan,
      rooms: fullRoomsPlan.rooms.slice(0, MAX_VECTOR_ROOMS - 1),
    }), { allowed: true });
    // 静默截断覆盖第 24 房必须拦截并提示中文
    const roomOverflow = guardVectorPlanLimits(fullRoomsPlan, {
      ...fullRoomsPlan,
      rooms: [...fullRoomsPlan.rooms.slice(0, MAX_VECTOR_ROOMS - 1), { id: 'r_new', kind: 'living', label: '新厅', x: 20, y: 20, width: 10, height: 10 }],
    });
    assert.ok(!roomOverflow.allowed);
    assert.match(roomOverflow.message, /最多可添加 24 个房间/);
    assert.equal(roomOverflow.rejectedId, 'r_new');
    // 静默截断覆盖第 32 门窗必须拦截并提示中文
    const opOverflow = guardVectorPlanLimits(fullRoomsPlan, {
      ...fullRoomsPlan,
      openings: [...fullRoomsPlan.openings.slice(0, MAX_VECTOR_OPENINGS - 1), { id: 'o_new', kind: 'window', x1: 30, y1: 10, x2: 40, y2: 10 }],
    });
    assert.ok(!opOverflow.allowed);
    assert.match(opOverflow.message, /最多可添加 32 处门窗/);
    assert.equal(opOverflow.rejectedId, 'o_new');
  });

  test('buildExportFloorPlanOptions 与 exportFloorPlanCanvas 去重二次 cloneNode', async (t) => {
    const { exportFloorPlanCanvas } = await import('../../src/app/components/fengshui/exportFloorPlanCanvas');
    let cloneCalls = 0;
    const clonedNode = { removeAttribute() {}, setAttribute() {} };
    const svg = {
      cloneNode(deep: boolean) {
        assert.equal(deep, true);
        cloneCalls++;
        return clonedNode;
      },
    } as unknown as SVGSVGElement;
    const fp = { ...createDefaultFloorPlan(), topDirection: 'north' as const, showCompass: true };
    const options = buildExportFloorPlanOptions({
      hasImage: false,
      imageUrl: '',
      profileName: '单克隆校验',
      floorPlan: fp,
      compassSvg: svg,
      compassRotation: 0,
      markerReportMap: new Map(),
      geometryReport: null,
    });
    assert.equal(cloneCalls, 1);

    const noop = () => {};
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({
        fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1,
        fillRect: noop, beginPath: noop, moveTo: noop, lineTo: noop, stroke: noop,
        save: noop, restore: noop, translate: noop, rotate: noop, drawImage: noop,
      }),
      toBlob: (cb: (b: Blob) => void) => cb(new Blob(['png'], { type: 'image/png' })),
    };
    const prevDoc = globalThis.document;
    const prevWin = globalThis.window;
    const prevSer = globalThis.XMLSerializer;
    t.mock.method(URL, 'createObjectURL', () => 'blob:mock-compass');
    t.mock.method(URL, 'revokeObjectURL', noop);
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { createElement: (tag: string) => (tag === 'canvas' ? canvas : { click: noop, remove: noop }), body: { appendChild: noop } },
    });
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { setTimeout: noop } });
    Object.defineProperty(globalThis, 'XMLSerializer', {
      configurable: true,
      value: class { serializeToString(node: unknown) { assert.equal(node, clonedNode); return '<svg/>'; } },
    });
    t.after(() => {
      Object.defineProperty(globalThis, 'document', { configurable: true, value: prevDoc });
      Object.defineProperty(globalThis, 'window', { configurable: true, value: prevWin });
      Object.defineProperty(globalThis, 'XMLSerializer', { configurable: true, value: prevSer });
    });

    await exportFloorPlanCanvas({ ...options, loadImage: async () => ({} as HTMLImageElement) });
    assert.equal(cloneCalls, 1, '导出流程不得对已快照的罗盘 SVG 二次 cloneNode');
    assert.equal(canvas.width, 0);
    assert.equal(canvas.height, 0);
  });

  test('inferFloorPlanFromRgbaAsync 分片推理与同步版逐像素一致且支持中止', async () => {
    const size = 64;
    const rgba = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const isWall = (x >= 10 && x <= 53 && (y === 10 || y === 11 || y === 52 || y === 53)) ||
          (y >= 10 && y <= 53 && (x === 10 || x === 11 || x === 52 || x === 53));
        const c = isWall ? 0 : 255;
        rgba[idx] = c;
        rgba[idx + 1] = c;
        rgba[idx + 2] = c;
        rgba[idx + 3] = 255;
      }
    }
    const syncPred = inferFloorPlanFromRgba(rgba, size, size);
    const asyncPred = await inferFloorPlanFromRgbaAsync(rgba, size, size);
    assert.ok(asyncPred);
    assert.deepEqual(asyncPred.structMask, syncPred.structMask);
    assert.deepEqual(asyncPred.roomMask, syncPred.roomMask);
    assert.deepEqual(asyncPred.cropBox, syncPred.cropBox);

    const aborted = await inferFloorPlanFromRgbaAsync(rgba, size, size, { shouldAbort: () => true });
    assert.equal(aborted, null);
  });
});
