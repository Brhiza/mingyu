/**
 * 屏幕坐标系的极坐标。宿曜与七政从正上方顺时针量角。
 */
function pointAtAngle(cx: number, cy: number, r: number, deg: number): [number, number] {
  const rad = (deg * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
}

export function polarXY(cx: number, cy: number, r: number, degFromTop: number): [number, number] {
  return pointAtAngle(cx, cy, r, degFromTop - 90);
}

export function buildArcPath(cx: number, cy: number, r: number, startDeg: number, endDeg: number): string {
  const [x1, y1] = polarXY(cx, cy, r, startDeg);
  const [x2, y2] = polarXY(cx, cy, r, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return `M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`;
}

export function buildWedgePath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
): string {
  const [ix1, iy1] = polarXY(cx, cy, rInner, startDeg);
  const [ox1, oy1] = polarXY(cx, cy, rOuter, startDeg);
  const [ox2, oy2] = polarXY(cx, cy, rOuter, endDeg);
  const [ix2, iy2] = polarXY(cx, cy, rInner, endDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    `L ${ox1.toFixed(2)} ${oy1.toFixed(2)}`,
    `A ${rOuter} ${rOuter} 0 ${largeArc} 1 ${ox2.toFixed(2)} ${oy2.toFixed(2)}`,
    `L ${ix2.toFixed(2)} ${iy2.toFixed(2)}`,
    `A ${rInner} ${rInner} 0 ${largeArc} 0 ${ix1.toFixed(2)} ${iy1.toFixed(2)}`,
    'Z',
  ].join(' ');
}

/**
 * 传统西洋星盘坐标系：上升点 (ASC / 1宫头) 锚定左侧 9 点钟 (180°)，黄道与宫位逆时针排布
 */
export function toWheelPoint(longitude: number, ascLongitude: number, radius: number, cx = 210, cy = 210) {
  const screenDeg = 180 - (longitude - ascLongitude);
  const [x, y] = pointAtAngle(cx, cy, radius, screenDeg);
  return { x, y };
}

export function angularDiff(a: number, b: number): number {
  const diff = Math.abs(a - b) % 360;
  return diff > 180 ? 360 - diff : diff;
}

function midpointLongitude(a: number, b: number): number {
  const span = (b - a + 360) % 360;
  return (a + span / 2) % 360;
}

const ROMAN_HOUSES = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'] as const;

const ZODIAC_SIGNS = [
  { symbol: '♈', element: 'fire' },
  { symbol: '♉', element: 'earth' },
  { symbol: '♊', element: 'air' },
  { symbol: '♋', element: 'water' },
  { symbol: '♌', element: 'fire' },
  { symbol: '♍', element: 'earth' },
  { symbol: '♎', element: 'air' },
  { symbol: '♏', element: 'water' },
  { symbol: '♐', element: 'fire' },
  { symbol: '♑', element: 'earth' },
  { symbol: '♒', element: 'air' },
  { symbol: '♓', element: 'water' },
] as const;

export const ZODIAC_WHEEL = { cx: 210, cy: 210, outer: 186, zodiacInner: 154, core: 68 } as const;

interface ZodiacHouseWheelSpec {
  variant: 'astrolabe' | 'horary';
  ascLongitude: number;
  houses: readonly { house: number; longitude: number }[];
  quesitedHouse?: number;
}

export function appendZodiacHouseWheel(
  svg: SVGSVGElement,
  svgEl: (tag: 'circle' | 'line' | 'text', attrs: Record<string, string | number | undefined>, text?: string) => SVGElement,
  { variant, ascLongitude, houses, quesitedHouse }: ZodiacHouseWheelSpec,
): void {
  const horary = variant === 'horary';
  const digits = horary ? 1 : 2;
  const fill = horary ? 'none' : undefined;
  const anchor = horary ? 'middle' : undefined;
  const { cx, cy, outer, zodiacInner, core } = ZODIAC_WHEEL;
  const houseNumber = horary ? 143 : 144;

  svg.append(
    svgEl('circle', { cx, cy, r: outer, fill, class: `${variant}-ring-outer` }),
    svgEl('circle', { cx, cy, r: zodiacInner, fill, class: `${variant}-ring-inner` }),
    svgEl('circle', { cx, cy, r: core, fill, class: `${variant}-ring-core` }),
  );

  const point = (longitude: number, radius: number) => toWheelPoint(longitude, ascLongitude, radius);
  const line = (longitude: number, from: number, to: number, className: string) => {
    const start = point(longitude, from);
    const end = point(longitude, to);
    return svgEl('line', {
      x1: start.x.toFixed(digits), y1: start.y.toFixed(digits),
      x2: end.x.toFixed(digits), y2: end.y.toFixed(digits), class: className,
    });
  };
  const label = (longitude: number, radius: number, className: string, text: string) => {
    const at = point(longitude, radius);
    return svgEl('text', {
      x: at.x.toFixed(digits), y: at.y.toFixed(digits), class: className,
      'text-anchor': anchor, 'dominant-baseline': 'central',
    }, text);
  };

  ZODIAC_SIGNS.forEach(({ symbol, element }, index) => {
    const longitude = index * 30;
    svg.append(
      line(longitude, zodiacInner, outer, `${variant}-zodiac-line`),
      label(longitude + 15, (zodiacInner + outer) / 2,
        `${variant}-zodiac-label is-${horary ? '' : 'el-'}${element}`, horary ? symbol : `${symbol}\uFE0E`),
    );
    if (!horary) {
      for (const offset of [10, 20]) {
        svg.append(line(longitude + offset, zodiacInner, zodiacInner + 5, 'astrolabe-degree-tick'));
      }
    }
  });

  houses.forEach(({ house, longitude }, index) => {
    const next = houses[(index + 1) % houses.length]!;
    const isAngle = house === 1 || house === 4 || house === 7 || house === 10;
    const highlighted = horary && house === quesitedHouse;
    svg.append(
      line(longitude, core, zodiacInner, `${variant}-house-line${isAngle ? ' is-angle' : ''}`),
      label(midpointLongitude(longitude, next.longitude), houseNumber,
        `${variant}-house-num${highlighted ? ' is-quesited' : ''}`, ROMAN_HOUSES[house - 1] ?? String(house)),
    );
  });
}
