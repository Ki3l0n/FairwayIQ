"use client";

import { useMemo, type MouseEvent } from "react";
import type { NormPoint, PuttReadResult } from "@/lib/green-math";
import type { Green3DGrid, GreenSlopeData } from "@/lib/types";

interface GreenHeatmapProps {
  grid?: Green3DGrid;
  slope?: GreenSlopeData;
  ball: NormPoint;
  pin: NormPoint;
  puttRead?: PuttReadResult;
  onSelectPoint?: (pt: NormPoint) => void;
  compact?: boolean;
}

function heightToColor(t: number): string {
  // Smooth color ramp: low (blue) -> mid (emerald) -> high (amber/red)
  const clamped = Math.max(0, Math.min(1, t));
  if (clamped < 0.5) {
    const k = clamped * 2;
    const r = Math.round(29 + (34 - 29) * k);
    const g = Math.round(78 + (197 - 78) * k);
    const b = Math.round(216 + (94 - 216) * k);
    return `rgb(${r}, ${g}, ${b})`;
  }
  const k = (clamped - 0.5) * 2;
  const r = Math.round(34 + (220 - 34) * k);
  const g = Math.round(197 + (38 - 197) * k);
  const b = Math.round(94 + (38 - 94) * k);
  return `rgb(${r}, ${g}, ${b})`;
}

export function GreenHeatmap({
  grid,
  slope,
  ball,
  pin,
  puttRead,
  onSelectPoint,
  compact = false,
}: GreenHeatmapProps) {
  const { minH, maxH } = useMemo(() => {
    if (!grid) return { minH: 0, maxH: 1 };
    let lo = Infinity;
    let hi = -Infinity;
    for (const row of grid.heightsCm) {
      for (const v of row) {
        if (typeof v === "number" && Number.isFinite(v)) {
          if (v < lo) lo = v;
          if (v > hi) hi = v;
        }
      }
    }
    if (!Number.isFinite(lo) || hi <= lo) {
      return { minH: 0, maxH: 1 };
    }
    return { minH: lo, maxH: hi };
  }, [grid]);

  const handleClick = (e: MouseEvent<SVGSVGElement>) => {
    if (!onSelectPoint) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0.05, Math.min(0.95, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0.05, Math.min(0.95, (e.clientY - rect.top) / rect.height));
    onSelectPoint({ x, y });
  };

  const toX = (nx: number) => nx * 300;
  const toY = (ny: number) => ny * 300;

  return (
    <div
      className="relative overflow-hidden rounded-xl border select-none"
      style={{
        backgroundColor: "#14532d",
        borderColor: "var(--border)",
      }}
    >
      <svg
        viewBox="0 0 300 300"
        className={`w-full ${compact ? "h-56" : "h-72 sm:h-80"} ${onSelectPoint ? "cursor-crosshair" : ""}`}
        onClick={handleClick}
        role="img"
        aria-label="Interactive green contour heatmap"
      >
        {/* Background heatmap cells from LiDAR green_3d */}
        {grid ? (
          <>
            {grid.heightsCm.map((row, r) =>
              row.map((val, c) => {
                if (typeof val !== "number" || Number.isNaN(val)) return null;
                const onPutting =
                  !grid.puttingMask || grid.puttingMask[r]?.[c] !== false;
                const t = (val - minH) / Math.max(1, maxH - minH);
                const cellW = 300 / grid.cols;
                const cellH = 300 / grid.rows;
                return (
                  <rect
                    key={`${r}-${c}`}
                    x={c * cellW}
                    y={r * cellH}
                    width={cellW + 0.6}
                    height={cellH + 0.6}
                    fill={heightToColor(t)}
                    fillOpacity={onPutting ? 0.92 : 0.25}
                  />
                );
              }),
            )}
          </>
        ) : (
          <>
            {/* Schematic green surface when no 3D LiDAR grid is cached */}
            <defs>
              <radialGradient id="greenPadGrad" cx="50%" cy="50%" r="55%">
                <stop offset="0%" stopColor="#4ade80" />
                <stop offset="100%" stopColor="#166534" />
              </radialGradient>
            </defs>
            <ellipse
              cx="150"
              cy="150"
              rx="118"
              ry="126"
              fill="url(#greenPadGrad)"
              stroke="#ffffff"
              strokeWidth="2.5"
              strokeOpacity="0.85"
            />
            {[42, 74, 102].map((rad) => (
              <ellipse
                key={rad}
                cx="150"
                cy="150"
                rx={rad * 0.92}
                ry={rad}
                fill="none"
                stroke="#ffffff"
                strokeOpacity="0.22"
                strokeDasharray="4 4"
              />
            ))}
          </>
        )}

        {/* Subtle alignment gridlines */}
        {[75, 150, 225].map((pos) => (
          <g key={pos}>
            <line x1={pos} y1="0" x2={pos} y2="300" stroke="#ffffff" strokeOpacity="0.12" />
            <line x1="0" y1={pos} x2="300" y2={pos} stroke="#ffffff" strokeOpacity="0.12" />
          </g>
        ))}

        {/* Fall-line slope badge if available */}
        {slope?.fallLineCompass && (
          <g>
            <rect x="8" y="8" width="96" height="22" rx="6" fill="rgba(0,0,0,0.62)" />
            <text x="16" y="23" fill="#ffffff" fontSize="11" fontWeight="700">
              Fall: {slope.fallLineCompass} {slope.overallSlopePct?.toFixed(1) ?? ""}%
            </text>
          </g>
        )}

        {/* Elevation legend */}
        {grid && (
          <g>
            <rect x="196" y="270" width="96" height="22" rx="6" fill="rgba(0,0,0,0.62)" />
            <text x="204" y="285" fill="#93c5fd" fontSize="10" fontWeight="700">LOW</text>
            <text x="234" y="285" fill="#86efac" fontSize="10" fontWeight="700">MID</text>
            <text x="262" y="285" fill="#fca5a5" fontSize="10" fontWeight="700">HIGH</text>
          </g>
        )}

        {/* Straight reference line ball -> pin */}
        <line
          x1={toX(ball.x)}
          y1={toY(ball.y)}
          x2={toX(pin.x)}
          y2={toY(pin.y)}
          stroke="#ffffff"
          strokeOpacity="0.55"
          strokeWidth="1.5"
          strokeDasharray="4 4"
        />

        {/* Curved break trajectory + aim line */}
        {puttRead && (
          <>
            <line
              x1={toX(ball.x)}
              y1={toY(ball.y)}
              x2={toX(puttRead.aimPoint.x)}
              y2={toY(puttRead.aimPoint.y)}
              stroke="#fde047"
              strokeWidth="2"
              strokeDasharray="5 3"
            />
            <path
              d={`M ${toX(ball.x)} ${toY(ball.y)} Q ${toX(puttRead.curveControlPoint.x)} ${toY(puttRead.curveControlPoint.y)} ${toX(pin.x)} ${toY(pin.y)}`}
              fill="none"
              stroke="#ffffff"
              strokeWidth="3"
              strokeLinecap="round"
            />
            {puttRead.aimDirection !== "Center" && (
              <circle
                cx={toX(puttRead.aimPoint.x)}
                cy={toY(puttRead.aimPoint.y)}
                r="6"
                fill="#fde047"
                stroke="#0a140e"
                strokeWidth="2"
              />
            )}
          </>
        )}

        {/* Pin marker */}
        <g>
          <circle
            cx={toX(pin.x)}
            cy={toY(pin.y)}
            r="8"
            fill="#0a140e"
            stroke="#ffffff"
            strokeWidth="2"
          />
          <line
            x1={toX(pin.x)}
            y1={toY(pin.y)}
            x2={toX(pin.x)}
            y2={toY(pin.y) - 22}
            stroke="#ffffff"
            strokeWidth="2.5"
          />
          <polygon
            points={`${toX(pin.x)},${toY(pin.y) - 22} ${toX(pin.x) + 14},${toY(pin.y) - 17} ${toX(pin.x)},${toY(pin.y) - 12}`}
            fill="#ef4444"
          />
        </g>

        {/* Ball marker */}
        <circle
          cx={toX(ball.x)}
          cy={toY(ball.y)}
          r="9"
          fill="#ffffff"
          stroke="#0a140e"
          strokeWidth="3"
        />
      </svg>
    </div>
  );
}
