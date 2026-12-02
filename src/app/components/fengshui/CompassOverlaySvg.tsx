import type { ComponentPropsWithRef } from 'react';
import { mountains, trigrams } from '../../../systems/compass';
import type { PalaceViewModel } from './fengshui-engine';
import type { HouseProfile } from './fengshui-store';

const SECTOR_LABELS = ['北', '东北', '东', '东南', '南', '西南', '西', '西北'] as const;

function compassPoint(index: number, total: number, radius: number, offset = -90) {
  const angle = ((offset + (index * 360) / total) * Math.PI) / 180;
  return { x: 200 + Math.cos(angle) * radius, y: 200 + Math.sin(angle) * radius };
}

function sectorPath(
  centerX: number,
  centerY: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number,
): string {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const x1 = centerX + Math.cos(toRad(startDeg)) * outerR;
  const y1 = centerY + Math.sin(toRad(startDeg)) * outerR;
  const x2 = centerX + Math.cos(toRad(endDeg)) * outerR;
  const y2 = centerY + Math.sin(toRad(endDeg)) * outerR;
  const x3 = centerX + Math.cos(toRad(endDeg)) * innerR;
  const y3 = centerY + Math.sin(toRad(endDeg)) * innerR;
  const x4 = centerX + Math.cos(toRad(startDeg)) * innerR;
  const y4 = centerY + Math.sin(toRad(startDeg)) * innerR;
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 0 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 0 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    'Z',
  ].join(' ');
}

type CompassOverlaySvgProps = ComponentPropsWithRef<'svg'> & {
  layers: Pick<HouseProfile['floorPlan'], 'showCompass' | 'showBazhaiLayer' | 'showXuankongLayer'>;
  palaceByDir: ReadonlyMap<string, PalaceViewModel>;
};

export function CompassOverlaySvg({ layers, palaceByDir, ...svgProps }: CompassOverlaySvgProps) {
  return (
    <svg
      {...svgProps}
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 400 400"
      role="img"
      aria-label="户型方位叠盘"
    >
      <circle
        cx="200"
        cy="200"
        r="197"
        fill="#fffdf8"
        fillOpacity={layers.showCompass ? '0.86' : '0.35'}
        stroke="#6d4b59"
        strokeWidth="3.5"
      />
      <circle cx="200" cy="200" r="178" fill="none" stroke="#866774" strokeWidth="1.2" />
      <circle cx="200" cy="200" r="151" fill="none" stroke="#866774" strokeWidth="1.2" />
      <circle
        cx="200"
        cy="200"
        r="124"
        fill="#f6eee5"
        fillOpacity="0.42"
        stroke="#866774"
        strokeWidth="1.2"
      />

      {layers.showBazhaiLayer
        ? SECTOR_LABELS.map((label, idx) => {
            const palace = palaceByDir.get(label);
            const isGood = palace?.bazhai?.mingLuck === '吉';
            const startDeg = -112.5 + idx * 45;
            const endDeg = startDeg + 45;
            const pt = compassPoint(idx, 8, 86);
            return (
              <g key={`bz-${label}`}>
                <path
                  d={sectorPath(200, 200, 44, 124, startDeg, endDeg)}
                  fill={isGood ? '#1b6e4a' : '#a93226'}
                  fillOpacity="0.18"
                  stroke="#866774"
                  strokeWidth="0.7"
                />
                {palace?.bazhai ? (
                  <text
                    x={pt.x}
                    y={pt.y}
                    fill={isGood ? '#135337' : '#8b2319'}
                    fontSize="11.5"
                    fontWeight="800"
                    textAnchor="middle"
                    dominantBaseline="central"
                  >
                    {isGood ? '吉' : '避'}
                  </text>
                ) : null}
              </g>
            );
          })
        : null}

      {layers.showCompass
        ? mountains.map((label, idx) => {
            const p1 = compassPoint(idx, 24, 151, -97.5);
            const p2 = compassPoint(idx, 24, 178, -97.5);
            const pt = compassPoint(idx, 24, 164);
            return (
              <g key={label}>
                <line x1={p1.x} y1={p1.y} x2={p2.x} y2={p2.y} stroke="#9b7e86" strokeWidth="1" />
                <text
                  x={pt.x}
                  y={pt.y}
                  fill="#49343d"
                  fontSize="13"
                  fontWeight="600"
                  textAnchor="middle"
                  dominantBaseline="central"
                >
                  {label}
                </text>
              </g>
            );
          })
        : null}

      {SECTOR_LABELS.map((label, idx) => {
        const s1 = compassPoint(idx, 8, 124, -112.5);
        const s2 = compassPoint(idx, 8, 151, -112.5);
        const sp = compassPoint(idx, 8, 138);
        const tp = compassPoint(idx, 8, layers.showBazhaiLayer ? 108 : 105);
        const palace = palaceByDir.get(label);
        return (
          <g key={label}>
            <line x1={s1.x} y1={s1.y} x2={s2.x} y2={s2.y} stroke="#6d4b59" strokeWidth="1.4" />
            <text
              x={sp.x}
              y={sp.y}
              fill="#7b3148"
              fontSize="14"
              fontWeight="700"
              textAnchor="middle"
              dominantBaseline="central"
            >
              {label}
            </text>
            {layers.showXuankongLayer && palace?.xuankong ? (
              <text
                x={tp.x}
                y={tp.y}
                fill={palace.xuankong.hasFiveSha ? '#a93226' : '#31252c'}
                fontSize="11.5"
                fontWeight="800"
                textAnchor="middle"
                dominantBaseline="central"
              >
                {`${palace.xuankong.mountainStar}/${palace.xuankong.waterStar}`}
              </text>
            ) : (
              <text
                x={tp.x}
                y={tp.y}
                fill="#6d4b59"
                fontSize="17"
                textAnchor="middle"
                dominantBaseline="central"
              >
                {trigrams[idx]}
              </text>
            )}
          </g>
        );
      })}

      <path d="M200 18 L190 45 L200 40 L210 45 Z" fill="#b33e50" stroke="#fff" strokeWidth="1" />
      <circle cx="200" cy="200" r="40" fill="#fffdf8" fillOpacity="0.86" stroke="#6d4b59" strokeWidth="2" />
      <line x1="176" y1="200" x2="224" y2="200" stroke="#7b3148" strokeWidth="1.6" />
      <line x1="200" y1="176" x2="200" y2="224" stroke="#7b3148" strokeWidth="1.6" />
      <circle cx="200" cy="200" r="5" fill="#7b3148" />
    </svg>
  );
}
