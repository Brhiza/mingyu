#!/usr/bin/env node
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve } from 'node:path';

const require = createRequire(import.meta.url);
const ROOT = resolve(import.meta.dirname, '..');

function findPlaywright() {
  if (process.env.PLAYWRIGHT_PATH && existsSync(process.env.PLAYWRIGHT_PATH)) {
    return process.env.PLAYWRIGHT_PATH;
  }
  const candidates = [
    join(ROOT, 'node_modules/playwright'),
    '/Users/alice/Documents/github/_archive/panel/node_modules/playwright',
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  const found = execSync('find /Users -maxdepth 6 -name "playwright" -type d 2>/dev/null | head -n 1', {
    encoding: 'utf8',
  }).trim();
  if (!found) throw new Error('Playwright package not found. Set PLAYWRIGHT_PATH.');
  return found;
}

function findChrome() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ];
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  return undefined;
}

const VIEWPORTS = [
  { name: 'desktop', width: 1280, height: 800, hasTouch: false },
  { name: 'fold820', width: 820, height: 900, hasTouch: true },
  { name: 'fold712', width: 712, height: 1138, hasTouch: true },
  { name: 'mobile', width: 390, height: 844, hasTouch: true },
];

const ROUTES = [
  '/',
  '/fortune',
  '/chart',
  '/chart/compat',
  '/chart/time-reverse',
  '/divination/liuyao',
  '/divination/meihua',
  '/divination/xiaoliuren',
  '/divination/jinkoujue',
  '/divination/qimen',
  '/divination/liuren',
  '/divination/taiyi',
  '/divination/huangji-jingshi',
  '/divination/wuyun-liuqi',
  '/divination/tarot',
  '/divination/lenormand',
  '/divination/ssgw',
  '/divination/zhuge',
  '/utilities/almanac',
  '/utilities/residential',
  '/utilities/name-char',
  '/utilities/number-energy',
  '/cases',
  '/history',
  '/me',
  '/connect',
];

const AUDIT_FN = () => {
  const isVisible = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 1 && r.height > 1;
  };
  const sig = (el) => {
    const tag = el.tagName.toLowerCase();
    const cls =
      typeof el.className === 'string'
        ? el.className.trim().split(/\s+/).filter(Boolean).slice(0, 3).join('.')
        : '';
    return cls ? `${tag}.${cls}` : tag;
  };

  const overflow = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
  const flexOrphans = [];
  const pairWraps = [];
  const gridOrphans = [];
  const textWidows = [];

  for (const el of document.querySelectorAll('*')) {
    if (!isVisible(el)) continue;
    const cs = getComputedStyle(el);

    if ((cs.display === 'flex' || cs.display === 'inline-flex') && cs.flexWrap === 'wrap' && cs.flexDirection.startsWith('row')) {
      const kids = Array.from(el.children).filter(isVisible);
      if (kids.length >= 2) {
        const rows = [];
        for (const k of kids) {
          const top = k.getBoundingClientRect().top;
          let row = rows.find((r) => Math.abs(r.top - top) < 12);
          if (!row) {
            row = { top, items: [] };
            rows.push(row);
          }
          row.items.push(k);
        }
        if (rows.length >= 2) {
          const counts = rows.map((r) => r.items.length);
          const last = rows[rows.length - 1];
          if (kids.length >= 3 && rows[0].items.length >= 2 && last.items.length === 1) {
            const orphanTxt = (last.items[0].innerText || '').trim().replace(/\s+/g, ' ').slice(0, 32);
            flexOrphans.push({
              container: sig(el),
              rowCounts: counts,
              orphan: orphanTxt,
              width: Math.round(el.getBoundingClientRect().width),
            });
          } else if (kids.length === 2 && rows.length === 2 && cs.justifyContent === 'space-between') {
            pairWraps.push({
              container: sig(el),
              first: (kids[0].innerText || '').trim().replace(/\s+/g, ' ').slice(0, 24),
              second: (kids[1].innerText || '').trim().replace(/\s+/g, ' ').slice(0, 24),
              width: Math.round(el.getBoundingClientRect().width),
            });
          }
        }
      }
    }

    if (cs.display === 'grid' || cs.display === 'inline-grid') {
      const kids = Array.from(el.children).filter(isVisible);
      if (kids.length >= 4) {
        const rows = [];
        for (const k of kids) {
          const top = k.getBoundingClientRect().top;
          let row = rows.find((r) => Math.abs(r.top - top) < 12);
          if (!row) {
            row = { top, items: [] };
            rows.push(row);
          }
          row.items.push(k);
        }
        if (rows.length >= 2 && rows[0].items.length >= 3 && rows[rows.length - 1].items.length === 1) {
          const firstN = rows[0].items.length;
          if (rows.slice(0, -1).every((r) => r.items.length === firstN)) {
            const containerWidth = el.getBoundingClientRect().width;
            const lastWidth = rows[rows.length - 1].items[0].getBoundingClientRect().width;
            // Deliberately full-width spanning footer cards (grid-column: 1 / -1) are intentional, not orphans
            if (lastWidth < containerWidth * 0.72) {
              const orphanTxt = (rows[rows.length - 1].items[0].innerText || '').trim().replace(/\s+/g, ' ').slice(0, 32);
              gridOrphans.push({
                container: sig(el),
                rowCounts: rows.map((r) => r.items.length),
                orphan: orphanTxt,
                width: Math.round(containerWidth),
              });
            }
          }
        }
      }
    }

    const isShortControl = el.matches(
      'button, a, th, .bazi-pillars-cell.is-label, .bazi-pillars-cell.is-head, .board-chip, .board-title, [class*="badge"], [class*="chip"], [class*="pill"], [class*="tab"], label, .bazi-wuxing-bar-name, .bazi-wuxing-bar-pct',
    );
    if (isShortControl) {
      for (const node of el.childNodes) {
        if (node.nodeType !== 3) continue;
        const txt = (node.textContent || '').trim();
        if (txt.length < 2 || txt.length > 10 || txt.includes('\n')) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        const rects = Array.from(range.getClientRects()).filter((r) => r.width > 1 && r.height > 1);
        const lines = [];
        for (const r of rects) {
          if (!lines.some((y) => Math.abs(y - r.top) < 6)) lines.push(r.top);
        }
        if (lines.length >= 2) {
          textWidows.push({
            el: sig(el),
            text: txt,
            lines: lines.length,
            width: Math.round(el.getBoundingClientRect().width),
          });
        }
      }
    }
  }

  return {
    overflow,
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    flexOrphans,
    pairWraps,
    gridOrphans,
    textWidows,
  };
};

async function main() {
  const { chromium } = require(findPlaywright());
  const executablePath = findChrome();
  const port = 4186;
  const BASE = `http://127.0.0.1:${port}`;
  const srv = spawn('npx', ['vite', 'preview', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: ROOT,
    stdio: 'ignore',
  });

  for (let i = 0; i < 40; i++) {
    try {
      const r = await fetch(BASE);
      if (r.ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 250));
  }

  const outDir = process.env.ORPHAN_SHOT_DIR || '';
  if (outDir) mkdirSync(outDir, { recursive: true });

  const summary = {};
  const overflows = [];
  const consoleErrors = [];

  try {
    const browser = await chromium.launch(executablePath ? { executablePath } : {});
    for (const vp of VIEWPORTS) {
      const ctx = await browser.newContext({
        viewport: { width: vp.width, height: vp.height },
        hasTouch: vp.hasTouch,
      });
      const page = await ctx.newPage();
      page.on('pageerror', (e) => consoleErrors.push(`${vp.name}: ${e.message}`));
      summary[vp.name] = {};

      for (const route of ROUTES) {
        await page.goto(BASE + route, { waitUntil: 'domcontentloaded', timeout: 15000 });
        await page.waitForTimeout(480);
        const res = await page.evaluate(AUDIT_FN);
        if (res.overflow) overflows.push(`${vp.name}:${route} (${res.scrollWidth}>${res.clientWidth})`);
        if (res.flexOrphans.length || res.pairWraps.length || res.gridOrphans.length || res.textWidows.length || res.overflow) {
          summary[vp.name][route] = res;
        }
        if (outDir && ['/fortune', '/divination/qimen', '/divination/taiyi', '/divination/wuyun-liuqi', '/divination/huangji-jingshi', '/divination/tarot'].includes(route)) {
          const slug = route.replace(/\//g, '_').replace(/^_/, '') || 'home';
          await page.screenshot({ path: join(outDir, `${vp.name}_${slug}.png`) });
        }
      }

      // Result pages: Bazi + switcher tabs
      await page.goto(BASE + '/chart', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForTimeout(350);
      const goChart = page.getByRole('button', { name: '开始排盘' });
      if ((await goChart.count()) > 0) {
        await goChart.first().click();
        await page.waitForTimeout(800);
        const baziRes = await page.evaluate(AUDIT_FN);
        if (baziRes.overflow) overflows.push(`${vp.name}:/result/bazi (${baziRes.scrollWidth}>${baziRes.clientWidth})`);
        if (baziRes.flexOrphans.length || baziRes.pairWraps.length || baziRes.gridOrphans.length || baziRes.textWidows.length) {
          summary[vp.name]['/result/bazi'] = baziRes;
        }
        if (outDir) await page.screenshot({ path: join(outDir, `${vp.name}_result_bazi.png`) });

        for (const tab of ['紫微', '奇门', '星盘', '七政', '命录']) {
          const t = page.locator('.v2-chart-module-switcher button, .workspace-result-domain-tabs button', { hasText: tab });
          if ((await t.count()) > 0) {
            await t.first().click();
            await page.waitForTimeout(600);
            const r = await page.evaluate(AUDIT_FN);
            if (r.overflow) overflows.push(`${vp.name}:/result/${tab} (${r.scrollWidth}>${r.clientWidth})`);
            if (r.flexOrphans.length || r.pairWraps.length || r.gridOrphans.length || r.textWidows.length) {
              summary[vp.name][`/result/${tab}`] = r;
            }
          }
        }
      }

      // Liuyao result via 时间起卦
      await page.goto(BASE + '/divination/liuyao', { waitUntil: 'domcontentloaded', timeout: 15000 });
      await page.waitForTimeout(350);
      const timeTab = page.getByRole('button', { name: '时间起卦' });
      if ((await timeTab.count()) > 0) {
        await timeTab.first().click();
        await page.waitForTimeout(250);
        const submit = page.locator('.ritual-stage-frame button.btn-primary, .ritual-stage-frame button[type="button"]').filter({
          hasText: /起卦|排盘|生成/,
        });
        if ((await submit.count()) > 0) {
          await submit.first().click();
          await page.waitForTimeout(700);
          const r = await page.evaluate(AUDIT_FN);
          if (r.overflow) overflows.push(`${vp.name}:/result/liuyao (${r.scrollWidth}>${r.clientWidth})`);
          if (r.flexOrphans.length || r.pairWraps.length || r.gridOrphans.length || r.textWidows.length) {
            summary[vp.name]['/result/liuyao'] = r;
          }
          if (outDir) await page.screenshot({ path: join(outDir, `${vp.name}_result_liuyao.png`) });
        }
      }

      await ctx.close();
    }
    await browser.close();
  } finally {
    srv.kill();
  }

  const reportPath = process.env.ORPHAN_REPORT_PATH || '';
  if (reportPath) {
    writeFileSync(reportPath, JSON.stringify({ overflows, consoleErrors, summary }, null, 2));
  }

  const counts = {
    flexOrphans: new Map(),
    pairWraps: new Map(),
    gridOrphans: new Map(),
    textWidows: new Map(),
  };
  for (const [vp, routes] of Object.entries(summary)) {
    for (const [route, res] of Object.entries(routes)) {
      for (const kind of Object.keys(counts)) {
        for (const item of res[kind] || []) {
          const key = `${item.container || item.el} || ${item.orphan || item.text || item.second}`;
          if (!counts[kind].has(key)) counts[kind].set(key, []);
          counts[kind].get(key).push(`${vp}:${route}`);
        }
      }
    }
  }

  console.log(`OVERFLOWS (${overflows.length}):`, overflows);
  console.log(`PAGE_ERRORS (${consoleErrors.length}):`, consoleErrors);
  for (const [kind, map] of Object.entries(counts)) {
    console.log(`\n=== ${kind} (${map.size} distinct) ===`);
    for (const [k, locs] of [...map.entries()].sort((a, b) => b[1].length - a[1].length)) {
      console.log(`  [${locs.length}x] ${k} -> ${locs.slice(0, 4).join(', ')}${locs.length > 4 ? ` (+${locs.length - 4})` : ''}`);
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
