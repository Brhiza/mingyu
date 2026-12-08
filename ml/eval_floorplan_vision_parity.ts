import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { inferFloorPlanFromRgba } from '../src/app/components/fengshui/floorplan-vision-engine';
import { vectorizeFloorPlanMasks } from '../src/app/components/fengshui/floor-plan-vectorizer';

interface ParitySample {
  index: number;
  domain: string;
  width: number;
  height: number;
  rgba_b64: string;
  gt_struct_b64: string;
  pred_struct_b64: string;
  pred_room_b64: string;
}

const fixturesPath = join(process.cwd(), 'ml/artifacts/floorplan_vision_fixtures.json');
const fixtures = JSON.parse(readFileSync(fixturesPath, 'utf8')) as { samples: ParitySample[] };

let totalStructMatch = 0;
let totalRoomMatch = 0;
let totalMs = 0;
let centroidErrSum = 0;
let centroidErrN = 0;

for (const sample of fixtures.samples) {
  const rgba = new Uint8Array(Buffer.from(sample.rgba_b64, 'base64'));
  const gtStruct = new Uint8Array(Buffer.from(sample.gt_struct_b64, 'base64'));
  const pyStruct = new Uint8Array(Buffer.from(sample.pred_struct_b64, 'base64'));
  const pyRoom = new Uint8Array(Buffer.from(sample.pred_room_b64, 'base64'));

  const pred = inferFloorPlanFromRgba(rgba, sample.width, sample.height);
  totalMs += pred.inferenceMs;

  let sMatch = 0;
  let rMatch = 0;
  let gxSum = 0;
  let gySum = 0;
  let gtOcc = 0;
  let pxSum = 0;
  let pySum = 0;
  let prOcc = 0;

  for (let i = 0; i < pred.structMask.length; i++) {
    if (pred.structMask[i] === pyStruct[i]) sMatch++;
    if (pred.roomMask[i] === pyRoom[i]) rMatch++;

    const y = Math.floor(i / pred.inputSize);
    const x = i - y * pred.inputSize;
    if (gtStruct[i] !== 0) {
      gxSum += x + 0.5;
      gySum += y + 0.5;
      gtOcc++;
    }
    if (pred.structMask[i] !== 0) {
      pxSum += x + 0.5;
      pySum += y + 0.5;
      prOcc++;
    }
  }

  const sPct = (sMatch / pred.structMask.length) * 100;
  const rPct = (rMatch / pred.roomMask.length) * 100;
  totalStructMatch += sPct;
  totalRoomMatch += rPct;

  let cErr = 0;
  if (gtOcc > 20 && prOcc > 20) {
    cErr = (Math.hypot(pxSum / prOcc - gxSum / gtOcc, pySum / prOcc - gySum / gtOcc) / pred.inputSize) * 100;
    centroidErrSum += cErr;
    centroidErrN++;
  }

  const vec = vectorizeFloorPlanMasks(pred.structMask, pred.roomMask, pred.cropBox, pred.inputSize);
  console.log(
    `#${String(sample.index).padStart(2, '0')} [${sample.domain.padEnd(12)}] ` +
      `TS-vs-Py struct=${sPct.toFixed(2)}% room=${rPct.toFixed(2)}% | cErr=${cErr.toFixed(2)}% ` +
      `| rooms=${vec.roomCount} openings=${vec.openingCount} | ${pred.inferenceMs.toFixed(1)}ms`,
  );
  assert.ok(vec.plan !== null, `Sample #${sample.index} failed vectorization: ${vec.warning}`);
}

const n = fixtures.samples.length;
const meanStructMatch = totalStructMatch / n;
const meanRoomMatch = totalRoomMatch / n;
const meanMs = totalMs / n;
const meanCErr = centroidErrSum / Math.max(1, centroidErrN);

console.log(
  `\nSUMMARY (n=${n}): TS-vs-Py struct=${meanStructMatch.toFixed(3)}%, room=${meanRoomMatch.toFixed(3)}%, ` +
    `meanCentroidErr=${meanCErr.toFixed(2)}%, avgInference=${meanMs.toFixed(1)}ms/img`,
);

assert.ok(meanStructMatch >= 99.5, `Struct parity dropped below 99.5%: ${meanStructMatch.toFixed(3)}%`);
assert.ok(meanRoomMatch >= 99.5, `Room parity dropped below 99.5%: ${meanRoomMatch.toFixed(3)}%`);
assert.ok(meanCErr <= 4.5, `Centroid error too large: ${meanCErr.toFixed(2)}%`);
