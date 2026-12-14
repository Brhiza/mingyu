import * as React from 'react';
import { houseCuspDirection, normalizeDegrees } from '../../../../systems/astronomy/circle-math';
export { shortestArcDegrees as angularDiff } from '../../../../systems/astronomy/circle-math';

export function svgButton(label: string, pressed: boolean, select: () => void) {
  return {
    role: 'button',
    tabIndex: 0,
    'aria-label': label,
    'aria-pressed': pressed,
    onClick: select,
    onKeyDown: (event: React.KeyboardEvent<SVGGElement>) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      select();
    },
  };
}

export function WheelRings({ cx, cy, prefix, rings, fill }: {
  cx: number;
  cy: number;
  prefix: string;
  rings: Record<string, number>;
  fill?: string;
}) {
  return Object.entries(rings).map(([name, radius]) => (
    <circle key={name} cx={cx} cy={cy} r={radius} className={`${prefix}-ring-${name}`} fill={fill} />
  ));
}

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

export function toWheelPoint(longitude: number, ascLongitude: number, radius: number, cx = 210, cy = 210) {
  const screenDeg = 180 - (longitude - ascLongitude);
  const [x, y] = pointAtAngle(cx, cy, radius, screenDeg);
  return { x, y };
}

/** 按实际宫序找区间，转为 SVG 所用的递增角度。宫头混序时只绘制已知宫线。 */
export function zodiacHouseSectors(houses: readonly { house: number; longitude: number }[], ascLongitude: number) {
  const direction = houseCuspDirection(houses.map(house => house.longitude));
  return houses.map(({ house, longitude }, index) => {
    const next = houses[(index + 1) % houses.length].longitude;
    const span = normalizeDegrees(direction * (next - longitude));
    const midpoint = longitude + direction * span / 2;
    const start = 270 - (midpoint + span / 2 - ascLongitude);
    return { house, longitude, midpoint, start, span };
  });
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

export function ZodiacHouseWheelLayer({
  variant,
  ascLongitude,
  houses,
  quesitedHouse,
}: {
  variant: 'astrolabe' | 'horary';
  ascLongitude: number;
  houses: readonly { house: number; longitude: number }[];
  quesitedHouse?: number;
}) {
  const horary = variant === 'horary';
  const digits = horary ? 1 : 2;
  const fill = horary ? 'none' : undefined;
  const anchor = horary ? 'middle' : undefined;
  const { cx, cy, outer, zodiacInner, core } = ZODIAC_WHEEL;
  const houseNumber = horary ? 143 : 144;

  const point = (longitude: number, radius: number) => toWheelPoint(longitude, ascLongitude, radius);
  const lineProps = (longitude: number, from: number, to: number, className: string) => {
    const start = point(longitude, from);
    const end = point(longitude, to);
    return {
      x1: start.x.toFixed(digits),
      y1: start.y.toFixed(digits),
      x2: end.x.toFixed(digits),
      y2: end.y.toFixed(digits),
      className,
    };
  };

  return (
    <g>
      <WheelRings cx={cx} cy={cy} prefix={variant} rings={{ outer, inner: zodiacInner, core }} fill={fill} />

      {ZODIAC_SIGNS.map(({ symbol, element }, index) => {
        const longitude = index * 30;
        const labelPos = point(longitude + 15, (zodiacInner + outer) / 2);
        return (
          <React.Fragment key={index}>
            <line {...lineProps(longitude, zodiacInner, outer, `${variant}-zodiac-line`)} />
            <text
              x={labelPos.x.toFixed(digits)}
              y={labelPos.y.toFixed(digits)}
              className={`${variant}-zodiac-label is-${horary ? '' : 'el-'}${element}`}
              textAnchor={anchor}
              dominantBaseline="central"
            >
              {horary ? symbol : `${symbol}\uFE0E`}
            </text>
            {!horary ? (
              <>
                <line {...lineProps(longitude + 10, zodiacInner, zodiacInner + 5, 'astrolabe-degree-tick')} />
                <line {...lineProps(longitude + 20, zodiacInner, zodiacInner + 5, 'astrolabe-degree-tick')} />
              </>
            ) : null}
          </React.Fragment>
        );
      })}

      {zodiacHouseSectors(houses, ascLongitude).map(({ house, longitude, midpoint, span }) => {
        const isAngle = house === 1 || house === 4 || house === 7 || house === 10;
        const highlighted = horary && house === quesitedHouse;
        const labelPos = point(midpoint, houseNumber);
        return (
          <React.Fragment key={house}>
            <line {...lineProps(longitude, core, zodiacInner, `${variant}-house-line${isAngle ? ' is-angle' : ''}`)} />
            {span > 0 && <text
              x={labelPos.x.toFixed(digits)}
              y={labelPos.y.toFixed(digits)}
              className={`${variant}-house-num${highlighted ? ' is-quesited' : ''}`}
              textAnchor={anchor}
              dominantBaseline="central"
            >
              {ROMAN_HOUSES[house - 1] ?? String(house)}
            </text>}
          </React.Fragment>
        );
      })}
    </g>
  );
}
