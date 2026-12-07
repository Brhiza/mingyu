import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';

const ROOT = path.resolve(import.meta.dirname, '../..');

test('命盘结果页助手栏不得残留 col-start-1 / row-start-1 覆盖分栏列位', () => {
  const tsx = fs.readFileSync(path.join(ROOT, 'src/app/components/result/ResultWorkbench.tsx'), 'utf8');
  const layerLine = tsx.split('\n').find((line) => line.includes('result-assistant-layer'));
  assert.ok(layerLine, 'expected result-assistant-layer container');
  assert.equal(/\bcol-start-1\b/.test(layerLine), false);
  assert.equal(/\brow-start-1\b/.test(layerLine), false);

  const css = fs.readFileSync(path.join(ROOT, 'src/styles/result-workbench.css'), 'utf8');
  assert.match(css, /workspace-result-chart-pane[\s\S]*grid-column:\s*1;\s*grid-row:\s*1;/);
  assert.match(css, /workspace-result-assistant-pane[\s\S]*grid-column:\s*2;\s*grid-row:\s*1;/);
  assert.match(css, /is-assistant-expanded[\s\S]*grid-column:\s*1;/);
});
