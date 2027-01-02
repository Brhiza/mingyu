import { digestBazi, readBaziCharts } from './bazi';
import { summarizeZiweiPatternBalanceLines } from './ziwei';
import type { DigestRecord } from './types';

export function digestBaziZiwei(rec: DigestRecord): string[] {
  const { natal } = readBaziCharts(rec, true);
  return digestBazi(rec, 'bazi-ziwei', summarizeZiweiPatternBalanceLines(natal));
}
