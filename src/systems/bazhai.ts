import type { z } from 'zod';
import type { bazhaiInput } from '../schemas/index';
import { assertSavedSnapshotMatch } from '../core/snapshot-verify';
import { describeMountain, measureSitDirection } from './compass';
import { bazhaiPalaces, birthYearCandidates, compareMingHouse, guaGroup, mingGuaForYear, starPalaceRelations } from './bazhai/foundation';
import { buildBazhaiThreeEssentials, renderBazhaiPrompt } from './bazhai/prompt';

export * from './bazhai/dayounian';
export * from './bazhai/sanyao';
export { buildBazhaiThreeEssentials };

type Input = z.infer<typeof bazhaiInput>;
type Source = Pick<Input, 'person' | 'house'>;

function calculateData(source: Source) {
  const input = { person: source.person, ...(source.house ? { house: source.house } : {}) };
  const birth = input.person.kind === 'birth' ? birthYearCandidates(input.person) : null;
  const persons = input.person.kind === 'gua' ? [{ gua: input.person.mingGua, group: guaGroup(input.person.mingGua), year: null }]
    : birth!.years.map((year) => mingGuaForYear(year, input.person.kind === 'birth' ? input.person.gender : 'male'));
  const measurement = input.house?.kind === 'measurement' ? { reading: input.house.reading, ...measureSitDirection(input.house) } : null;
  const houses = input.house?.kind === 'mountain' ? [describeMountain(input.house.sitMountain)]
    : measurement?.candidates ?? [];
  return { input, birth, persons, measurement, houses,
    mingPalaces: persons.map((person) => ({ year: person.year, gua: person.gua, palaces: bazhaiPalaces(person.gua), starPalaces: starPalaceRelations(person.gua) })),
    housePalaces: houses.map((house) => ({ sitMountain: house.sitMountain, houseGua: house.houseGua, starPalaces: starPalaceRelations(house.houseGua) })),
    comparisons: persons.flatMap((person) => houses.map((house) => ({ year: person.year, ...compareMingHouse(person.gua, house.sitMountain) }))),
    limitation: '八宅仅列传统命卦、宅卦与八方对应，不包含玄空飞星、形峦、建筑安全或现实结果判断。' };
}

export type BazhaiCalculationData = ReturnType<typeof calculateData>;

export function bazhai(input: Input) {
  const data = calculateData(input);
  return { data, summary: { title: '八宅', lines: [`命卦候选：${data.persons.map((person) => person.gua).join('、')}`, `坐山候选：${data.houses.length}`] }, prompt: renderBazhaiPrompt(data, input.question, input.prompt) };
}

export function promptForSavedBazhai(data: unknown, source: Source, question: string, options?: Input['prompt']) {
  const expected = calculateData(source);
  assertSavedSnapshotMatch(data, expected, '八宅结果与输入资料不一致。');
  return renderBazhaiPrompt(expected, question, options);
}
