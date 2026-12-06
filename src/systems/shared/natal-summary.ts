import { asArr, asRec, asStr, names, records } from '../hecan/read-chart';
import { resolveOppositePalace } from '../ziwei/index';

export function formatZiweiPalaceSummaryFromRecords(
  palaces: ReturnType<typeof records>,
  name: string,
  emptyLabel = '空宫',
): string {
  const palace = palaces.find((item) => asStr(item?.name) === name);
  if (!palace) return '';
  const fmt = (star: unknown) => {
    const rec = asRec(star);
    const starName = asStr(rec?.name);
    if (!starName) return '';
    const mutagen = asStr(rec?.mutagen);
    return mutagen ? `${starName}(化${mutagen})` : starName;
  };
  const majors = asArr(palace.majorStars).map(fmt).filter(Boolean).join('、');
  if (majors) return majors;
  const opp = typeof palace.index === 'number'
    ? resolveOppositePalace(palaces as Array<{ index: number }>, palace.index) as ReturnType<typeof asRec>
    : undefined;
  const oppMajors = asArr(opp?.majorStars).map(fmt).filter(Boolean).join('、');
  return oppMajors ? `空宫借${asStr(opp?.name)}[${oppMajors}]` : emptyLabel;
}

export function indexAstrolabeNatal(astroData: Record<string, unknown> | undefined) {
  const points = records(astroData?.points);
  const angles = records(astroData?.angles);
  const pointById = new Map(points.map((point) => [asStr(point?.id), point]));
  const angleById = new Map(angles.map((angle) => [asStr(angle?.id), angle]));
  const houseStars = (house: number) =>
    points.filter((point) => point?.house === house).map((point) => asStr(point?.name)).filter(Boolean).join('、');
  return { points, angles, pointById, angleById, houseStars };
}

export function indexQizhengNatal(qizhengData: Record<string, unknown> | undefined) {
  const twelvePalaces = records(qizhengData?.twelvePalaces);
  const rawStars = asArr(qizhengData?.stars);
  const placements = (rawStars.length ? rawStars : asArr(qizhengData?.starPlacements)).map(asRec);
  const palaceStars = (palace: string) =>
    placements.filter((star) => asStr(star?.palace) === palace)
      .map((star) => `${asStr(star?.name)}(${asStr(star?.dignity)})`)
      .join('、');
  return { twelvePalaces, placements, palaceStars };
}
