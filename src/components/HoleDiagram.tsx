"use client";

import type { CachedHole, LatLng, OnCourseShot } from "@/lib/types";

interface HoleDiagramProps {
  hole: CachedHole;
  playerPos?: LatLng | null;
  shots?: OnCourseShot[];
  className?: string;
}

/**
 * Renders an outdoor-high-contrast SVG hole map rotated so the hole plays bottom-to-top
 * (tee at bottom, green at top), completely offline from cached GolfKit geometry.
 */
export function HoleDiagram({
  hole,
  playerPos,
  shots = [],
  className = "",
}: HoleDiagramProps) {
  const allPoints: LatLng[] = [];
  if (hole.tee) allPoints.push(hole.tee);
  if (hole.green?.front) allPoints.push(hole.green.front);
  if (hole.green?.center) allPoints.push(hole.green.center);
  if (hole.green?.back) allPoints.push(hole.green.back);
  for (const pt of hole.centerline) allPoints.push(pt);
  for (const b of hole.bunkers) {
    for (const ring of b.coordinates) for (const pt of ring) allPoints.push(pt);
  }
  for (const w of hole.water) {
    for (const ring of w.coordinates) for (const pt of ring) allPoints.push(pt);
  }
  if (playerPos) allPoints.push(playerPos);

  if (allPoints.length < 2) {
    return (
      <div
        className={`flex h-64 items-center justify-center rounded-xl border text-sm font-medium ${className}`}
        style={{
          backgroundColor: "var(--surface-muted)",
          borderColor: "var(--border)",
          color: "var(--text-muted)",
        }}
      >
        Hole geometry not mapped for Hole {hole.holeNumber}.
      </div>
    );
  }

  const refLat =
    allPoints.reduce((s, p) => s + p.lat, 0) / allPoints.length;
  const refLng =
    allPoints.reduce((s, p) => s + p.lng, 0) / allPoints.length;
  const cosLat = Math.cos((refLat * Math.PI) / 180);

  // Convert lat/lng to local metres (x = east, y = north)
  const toLocal = (pt: LatLng) => ({
    x: (pt.lng - refLng) * 111_320 * cosLat,
    y: (pt.lat - refLat) * 110_540,
  });

  // Rotation angle so tee -> green points straight up (+Y)
  const startRef = hole.tee ?? hole.centerline[0] ?? allPoints[0];
  const endRef =
    hole.green?.center ??
    hole.centerline[hole.centerline.length - 1] ??
    allPoints[allPoints.length - 1];
  const ls = toLocal(startRef);
  const le = toLocal(endRef);
  const heading = Math.atan2(le.x - ls.x, le.y - ls.y); // angle clockwise from north
  const cosR = Math.cos(heading);
  const sinR = Math.sin(heading);

  const project = (pt: LatLng) => {
    const l = toLocal(pt);
    // Rotate by -heading so target direction maps to +y (up)
    const rx = l.x * cosR - l.y * sinR;
    const ry = l.x * sinR + l.y * cosR;
    return { x: rx, y: -ry }; // SVG y goes down
  };

  const projected = allPoints.map(project);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of projected) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }

  const width = Math.max(40, maxX - minX);
  const height = Math.max(60, maxY - minY);
  const padX = Math.max(18, width * 0.2);
  const padY = Math.max(20, height * 0.12);

  const viewBox = `${minX - padX} ${minY - padY} ${width + padX * 2} ${height + padY * 2}`;
  const scale = Math.max(width + padX * 2, height + padY * 2);
  const rPt = (factor: number) => scale * factor;

  const linePts = (
    hole.centerline.length >= 2
      ? hole.centerline
      : [hole.tee, hole.green?.center].filter((p): p is LatLng => Boolean(p))
  ).map(project);

  const polylineStr = linePts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  const toPolyPath = (rings: LatLng[][]) =>
    rings
      .map((ring) => {
        const pts = ring.map(project);
        if (pts.length < 3) return "";
        return (
          `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)} ` +
          pts
            .slice(1)
            .map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
            .join(" ") +
          " Z"
        );
      })
      .join(" ");

  const teeP = hole.tee ? project(hole.tee) : null;
  const gCenter = hole.green?.center ? project(hole.green.center) : null;
  const gFront = hole.green?.front ? project(hole.green.front) : null;
  const gBack = hole.green?.back ? project(hole.green.back) : null;
  const playerP = playerPos ? project(playerPos) : null;

  return (
    <div
      className={`overflow-hidden rounded-xl border ${className}`}
      style={{
        background: "linear-gradient(180deg, #1b4332 0%, #2d6a4f 100%)",
        borderColor: "var(--border)",
      }}
    >
      <svg
        viewBox={viewBox}
        className="h-72 w-full sm:h-80"
        role="img"
        aria-label={`Hole ${hole.holeNumber} overhead diagram`}
      >
        {/* Fairway corridor halo along centerline */}
        {polylineStr && (
          <polyline
            points={polylineStr}
            fill="none"
            stroke="#52b788"
            strokeOpacity="0.45"
            strokeWidth={Math.max(22, rPt(0.095))}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Water hazards */}
        {hole.water.map((w) => (
          <path
            key={w.id}
            d={toPolyPath(w.coordinates)}
            fill="#0284c7"
            stroke="#e0f2fe"
            strokeWidth={rPt(0.005)}
            opacity="0.92"
          />
        ))}

        {/* Bunkers */}
        {hole.bunkers.map((b) => (
          <path
            key={b.id}
            d={toPolyPath(b.coordinates)}
            fill="#fde68a"
            stroke="#b45309"
            strokeWidth={rPt(0.004)}
            opacity="0.95"
          />
        ))}

        {/* Tee-to-green centerline */}
        {polylineStr && (
          <polyline
            points={polylineStr}
            fill="none"
            stroke="#ffffff"
            strokeOpacity="0.85"
            strokeWidth={rPt(0.007)}
            strokeDasharray={`${rPt(0.02)} ${rPt(0.015)}`}
          />
        )}

        {/* Green pad highlight */}
        {gCenter && (
          <ellipse
            cx={gCenter.x}
            cy={gCenter.y}
            rx={Math.max(10, rPt(0.045))}
            ry={Math.max(12, rPt(0.055))}
            fill="#74c69d"
            stroke="#ffffff"
            strokeWidth={rPt(0.007)}
          />
        )}

        {/* Front / Center / Back dots */}
        {gFront && (
          <circle cx={gFront.x} cy={gFront.y} r={rPt(0.012)} fill="#fef08a" stroke="#0a140e" strokeWidth={rPt(0.004)} />
        )}
        {gBack && (
          <circle cx={gBack.x} cy={gBack.y} r={rPt(0.012)} fill="#fca5a5" stroke="#0a140e" strokeWidth={rPt(0.004)} />
        )}
        {gCenter && (
          <circle cx={gCenter.x} cy={gCenter.y} r={rPt(0.017)} fill="#ffffff" stroke="#0a140e" strokeWidth={rPt(0.006)} />
        )}

        {/* Tee marker */}
        {teeP && (
          <g>
            <rect
              x={teeP.x - rPt(0.022)}
              y={teeP.y - rPt(0.014)}
              width={rPt(0.044)}
              height={rPt(0.028)}
              rx={rPt(0.006)}
              fill="#0b4a2b"
              stroke="#ffffff"
              strokeWidth={rPt(0.006)}
            />
          </g>
        )}

        {/* Logged shots on this hole */}
        {shots.map((s) => {
          const sp = project(s.start);
          const ep = s.end ? project(s.end) : null;
          return (
            <g key={s.id}>
              {ep && (
                <line
                  x1={sp.x}
                  y1={sp.y}
                  x2={ep.x}
                  y2={ep.y}
                  stroke="#fbbf24"
                  strokeWidth={rPt(0.009)}
                />
              )}
              <circle
                cx={sp.x}
                cy={sp.y}
                r={rPt(0.013)}
                fill="#fbbf24"
                stroke="#0a140e"
                strokeWidth={rPt(0.004)}
              />
            </g>
          );
        })}

        {/* Live GPS player position & line to green center */}
        {playerP && gCenter && (
          <line
            x1={playerP.x}
            y1={playerP.y}
            x2={gCenter.x}
            y2={gCenter.y}
            stroke="#facc15"
            strokeWidth={rPt(0.008)}
            strokeDasharray={`${rPt(0.014)} ${rPt(0.012)}`}
          />
        )}
        {playerP && (
          <g>
            <circle
              cx={playerP.x}
              cy={playerP.y}
              r={rPt(0.036)}
              fill="#3b82f6"
              fillOpacity="0.28"
            />
            <circle
              cx={playerP.x}
              cy={playerP.y}
              r={rPt(0.019)}
              fill="#2563eb"
              stroke="#ffffff"
              strokeWidth={rPt(0.007)}
            />
          </g>
        )}
      </svg>
    </div>
  );
}
