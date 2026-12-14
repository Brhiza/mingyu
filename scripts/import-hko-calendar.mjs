// Hong Kong Observatory, https://www.hko.gov.hk/tc/gts/time/conversion.htm
// node scripts/import-hko-calendar.mjs [--write] [directory with 1901.txt ... 2100.txt]
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const dir = process.argv.slice(2).find(arg => !arg.startsWith('--'));
const destination = new URL('../src/systems/data/hko-calendar.json', import.meta.url);
const months = '正 二 三 四 五 六 七 八 九 十 十一 十二'.split(' ');
const days = '初一 初二 初三 初四 初五 初六 初七 初八 初九 初十 十一 十二 十三 十四 十五 十六 十七 十八 十九 二十 廿一 廿二 廿三 廿四 廿五 廿六 廿七 廿八 廿九 三十'.split(' ');
const terms = '小寒 大寒 立春 雨水 驚蟄 春分 清明 穀雨 立夏 小滿 芒種 夏至 小暑 大暑 立秋 處暑 白露 秋分 寒露 霜降 立冬 小雪 大雪 冬至'.split(' ');

async function annualText(year) {
  if (dir) return readFile(join(dir, year + '.txt'), 'utf8');
  const url = `https://www.hko.gov.hk/tc/gts/time/calendar/text/files/T${year}c.txt`;
  const response = await fetch(url, { signal: AbortSignal.timeout(30000) });
  if (!response.ok) throw Error(`${url} HTTP ${response.status}`);
  return response.text();
}

const years = [];
const hash = createHash('sha256');
let next = Date.UTC(1901, 0, 1);
let lunarYear = 1900, month = 11, day = 10;
for (let year = 1901; year <= 2100; year++) {
  const text = await annualText(year);
  const starts = [], solarTerms = [];
  for (const [, y, m, d, lunar, dow, term] of text.matchAll(/^(\d+)年\s*(\d+)月\s*(\d+)日\s+(\S+)\s+星期(.)([^\r\n]*)/gmu)) {
    assert.equal(+y, year);
    assert.equal(Date.UTC(+y, +m - 1, +d), next, `公历日不连续 ${y}-${m}-${d}`);
    assert.equal('日一二三四五六'[new Date(next).getUTCDay()], dow);
    if (lunar.endsWith('月')) {
      assert.ok(day === 29 || day === 30);
      const number = months.indexOf(lunar.replace(/[閏月]/g, '')) + 1;
      const leap = lunar.startsWith('閏');
      assert.equal(number, leap ? month : Math.abs(month) % 12 + 1);
      month = leap ? -number : number;
      if (month === 1) lunarYear++;
      day = 1;
      starts.push([+m * 100 + +d, month]);
    } else {
      day++;
      assert.equal(days[day - 1], lunar);
    }
    const name = term.trim();
    if (name) {
      assert.equal(terms[solarTerms.length], name);
      assert.equal(Math.floor(solarTerms.length / 2) + 1, +m);
      solarTerms.push(+d);
    }
    hash.update([+y, +m, +d, lunarYear, month, day, name ? solarTerms.length : 0].join(',') + '\n');
    next += 86400000;
  }
  assert.equal(next, Date.UTC(year + 1, 0, 1));
  assert.equal(solarTerms.length, 24);
  assert.equal(lunarYear, year);
  years.push(`  "${year}": ${JSON.stringify({ starts, solarTerms })}`);
}
const contents = '{\n' + years.join(',\n') + '\n}\n';
if (process.argv.includes('--write')) await writeFile(destination, contents);
else assert.equal(await readFile(destination, 'utf8'), contents, '请核查香港天文台数据变更。');
console.log('HKO 1901–2100 daily SHA-256', hash.digest('hex'));
