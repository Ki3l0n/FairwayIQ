"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Save,
  Target,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { AttributionFooter } from "@/components/AttributionFooter";
import { GreenHeatmap } from "@/components/GreenHeatmap";
import { useSettings } from "@/components/SettingsContext";
import { getDb } from "@/lib/db";
import { computePuttRead, type NormPoint } from "@/lib/green-math";
import type { CoursePack, ManualGreenNote } from "@/lib/types";

export default function GreenPage() {
  const { activeCourseId, activeHole, setActiveHole, stimpFt, setStimpFt, unit } =
    useSettings();

  const [tapMode, setTapMode] = useState<"ball" | "pin">("ball");
  const [ball, setBall] = useState<NormPoint>({ x: 0.42, y: 0.78 });
  const [pin, setPin] = useState<NormPoint>({ x: 0.56, y: 0.28 });

  const [frontBackSlope, setFrontBackSlope] = useState("Back-to-Front (Moderate)");
  const [leftRightSlope, setLeftRightSlope] = useState("Flat");
  const [pinZone, setPinZone] = useState("Middle");
  const [notes, setNotes] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const coursePacks = useLiveQuery(
    () => getDb().coursePacks.toArray(),
    [],
    [] as CoursePack[],
  );

  const activePack = useMemo(() => {
    if (coursePacks.length === 0) return null;
    return (
      coursePacks.find((p) => p.courseId === activeCourseId) ?? coursePacks[0]
    );
  }, [coursePacks, activeCourseId]);

  const hole = useMemo(() => {
    if (!activePack) return null;
    return (
      activePack.holes.find((h) => h.holeNumber === activeHole) ??
      activePack.holes[0] ??
      null
    );
  }, [activePack, activeHole]);

  const noteId = activePack && hole ? `${activePack.courseId}:${hole.holeNumber}` : null;
  const savedNote = useLiveQuery(
    async () => {
      if (!noteId) return null;
      return (await getDb().manualGreenNotes.get(noteId)) ?? null;
    },
    [noteId],
    null as ManualGreenNote | null,
  );

  useEffect(() => {
    if (savedNote) {
      setFrontBackSlope(savedNote.frontBackSlope);
      setLeftRightSlope(savedNote.leftRightSlope);
      setPinZone(savedNote.pinZone);
      setNotes(savedNote.notes);
    } else {
      setFrontBackSlope("Back-to-Front (Moderate)");
      setLeftRightSlope("Flat");
      setPinZone("Middle");
      setNotes("");
    }
  }, [savedNote, noteId]);

  const puttRead = useMemo(() => {
    return computePuttRead({
      grid: hole?.green3d,
      slope: hole?.greenSlope,
      ball,
      pin,
      stimpFt,
    });
  }, [hole?.green3d, hole?.greenSlope, ball, pin, stimpFt]);

  const handleTapGreen = (pt: NormPoint) => {
    if (tapMode === "ball") {
      setBall(pt);
      setTapMode("pin");
    } else {
      setPin(pt);
      setTapMode("ball");
    }
  };

  const handleSaveManualNote = async () => {
    if (!activePack || !hole || !noteId) return;
    const record: ManualGreenNote = {
      id: noteId,
      courseId: activePack.courseId,
      hole: hole.holeNumber,
      frontBackSlope,
      leftRightSlope,
      stimp: stimpFt,
      pinZone,
      notes,
      updatedAt: Date.now(),
    };
    await getDb().manualGreenNotes.put(record);
    setSavedMsg("Saved manual green notes permanently to device.");
    window.setTimeout(() => setSavedMsg(null), 3000);
  };

  if (!activePack || !hole) {
    return (
      <div className="caddie-card p-6 text-center space-y-3">
        <Target className="mx-auto h-10 w-10" style={{ color: "var(--primary)" }} />
        <h1 className="text-xl font-extrabold">No Offline Course Pack Active</h1>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          Download a course pack on the Courses tab to read pre-cached 3D LiDAR greens and slope contours offline.
        </p>
        <Link href="/" className="caddie-btn-primary px-5 text-sm">
          Go to Courses
        </Link>
      </div>
    );
  }

  const hasLidar = Boolean(hole.green3d || hole.greenSlope);

  return (
    <div className="space-y-3">
      {/* Header & Hole Switcher */}
      <section className="caddie-card p-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() =>
            setActiveHole(activeHole > 1 ? activeHole - 1 : activePack.holesCount)
          }
          className="caddie-btn-secondary h-11 w-11 min-h-[44px] cursor-pointer"
          aria-label="Previous hole"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="text-center">
          <div className="text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>
            {activePack.courseName}
          </div>
          <div className="text-lg font-extrabold tabular-nums">
            Hole {hole.holeNumber} Green Reader
          </div>
          <div
            className="text-[11px] font-bold"
            style={{ color: hasLidar ? "var(--ok)" : "var(--accent)" }}
          >
            {hole.green3d
              ? "3D LiDAR Contour Grid (Offline)"
              : hole.greenSlope
                ? "Green Slope Summary (Offline)"
                : "No LiDAR Survey — Manual Fallback Mode"}
          </div>
        </div>

        <button
          type="button"
          onClick={() =>
            setActiveHole(activeHole < activePack.holesCount ? activeHole + 1 : 1)
          }
          className="caddie-btn-secondary h-11 w-11 min-h-[44px] cursor-pointer"
          aria-label="Next hole"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </section>

      {/* Tap Controls + Stimpmeter */}
      <section className="caddie-card p-3.5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setTapMode("ball")}
              className="rounded-lg border px-3 py-2 text-xs font-extrabold cursor-pointer"
              style={{
                backgroundColor:
                  tapMode === "ball" ? "var(--primary)" : "var(--surface-muted)",
                borderColor: tapMode === "ball" ? "var(--primary)" : "var(--border)",
                color: tapMode === "ball" ? "var(--primary-text)" : "var(--text)",
              }}
            >
              1. Tap Ball
            </button>
            <button
              type="button"
              onClick={() => setTapMode("pin")}
              className="rounded-lg border px-3 py-2 text-xs font-extrabold cursor-pointer"
              style={{
                backgroundColor:
                  tapMode === "pin" ? "var(--primary)" : "var(--surface-muted)",
                borderColor: tapMode === "pin" ? "var(--primary)" : "var(--border)",
                color: tapMode === "pin" ? "var(--primary-text)" : "var(--text)",
              }}
            >
              2. Tap Pin
            </button>
            <button
              type="button"
              onClick={() => {
                setBall({ x: 0.42, y: 0.78 });
                setPin({ x: 0.56, y: 0.28 });
                setTapMode("ball");
              }}
              className="rounded-lg border px-2.5 py-2 text-xs font-bold cursor-pointer"
              style={{
                backgroundColor: "var(--surface-muted)",
                borderColor: "var(--border)",
              }}
              aria-label="Reset ball and pin"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-2 text-xs font-bold">
            <span>Stimp</span>
            <select
              value={stimpFt}
              onChange={(e) => setStimpFt(Number.parseFloat(e.target.value))}
              className="h-9 rounded-lg border px-2 text-xs font-extrabold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              {[8, 8.5, 9, 9.5, 10, 10.5, 11, 11.5, 12, 13].map((v) => (
                <option key={v} value={v}>
                  {v} ft
                </option>
              ))}
            </select>
          </div>
        </div>

        <GreenHeatmap
          grid={hole.green3d}
          slope={hole.greenSlope}
          ball={ball}
          pin={pin}
          puttRead={hasLidar ? puttRead : undefined}
          onSelectPoint={handleTapGreen}
        />

        {/* Putt Read Metrics */}
        {hasLidar ? (
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="caddie-card-muted p-2.5">
              <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Straight / Plays Like
              </div>
              <div className="text-lg font-black tabular-nums">
                {unit === "m"
                  ? `${puttRead.distanceM.toFixed(1)}m`
                  : `${puttRead.distanceFt.toFixed(0)}ft`}
              </div>
              <div className="text-xs font-bold" style={{ color: "var(--primary)" }}>
                Plays{" "}
                {unit === "m"
                  ? `${puttRead.playsLikeM.toFixed(1)}m`
                  : `${puttRead.playsLikeFt.toFixed(0)}ft`}
              </div>
            </div>

            <div className="caddie-card-muted p-2.5">
              <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Elevation / Slope
              </div>
              <div className="text-lg font-black tabular-nums">
                {puttRead.elevationDeltaCm >= 0 ? "+" : ""}
                {puttRead.elevationDeltaCm.toFixed(0)} cm
              </div>
              <div className="text-xs font-semibold tabular-nums" style={{ color: "var(--text-muted)" }}>
                {puttRead.slopePct >= 0 ? "Uphill" : "Downhill"}{" "}
                {Math.abs(puttRead.slopePct).toFixed(1)}%
              </div>
            </div>

            <div className="caddie-card-muted p-2.5">
              <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Break Direction
              </div>
              <div className="text-base font-black">{puttRead.breakDirection}</div>
              <div className="text-xs font-semibold tabular-nums" style={{ color: "var(--text-muted)" }}>
                Side {Math.abs(puttRead.sideSlopeAvgPct).toFixed(1)}%
              </div>
            </div>

            <div
              className="rounded-xl border-2 p-2.5"
              style={{
                backgroundColor: "var(--primary)",
                borderColor: "var(--primary)",
                color: "var(--primary-text)",
              }}
            >
              <div className="text-[10px] font-bold uppercase opacity-90">
                Aim Offset
              </div>
              <div className="text-lg font-black tabular-nums">
                {puttRead.aimDirection === "Center"
                  ? "Dead Center"
                  : `${puttRead.aimOffsetCups.toFixed(1)} cups ${puttRead.aimDirection}`}
              </div>
              <div className="text-[11px] font-bold opacity-90 tabular-nums">
                {puttRead.aimOffsetCm.toFixed(0)} cm ({puttRead.aimOffsetIn.toFixed(1)} in)
              </div>
            </div>
          </div>
        ) : (
          <div
            className="rounded-lg px-3 py-2 text-xs font-semibold"
            style={{ backgroundColor: "var(--accent-bg)", color: "var(--accent)" }}
          >
            This course does not have a verified LiDAR green survey (common outside US LiDAR coverage). Use the manual slope &amp; break log below — saved permanently to this device for every future round here.
          </div>
        )}

        {hole.greenSlope && (
          <div className="caddie-card-muted p-3 text-xs grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
            <div>
              <div className="font-bold opacity-70">Overall Slope</div>
              <div className="font-extrabold">
                {hole.greenSlope.overallSlopePct?.toFixed(1) ?? "—"}%
              </div>
            </div>
            <div>
              <div className="font-bold opacity-70">Fall Line</div>
              <div className="font-extrabold">
                {hole.greenSlope.fallLineCompass ??
                  hole.greenSlope.fallLineDescription ??
                  "—"}
              </div>
            </div>
            <div>
              <div className="font-bold opacity-70">Pin-able Area</div>
              <div className="font-extrabold">
                {hole.greenSlope.flatPinPct !== undefined
                  ? `${Math.round(hole.greenSlope.flatPinPct)}%`
                  : "—"}
              </div>
            </div>
            <div>
              <div className="font-bold opacity-70">Tier Hint</div>
              <div className="font-extrabold">{hole.greenSlope.tierHint ?? "—"}</div>
            </div>
          </div>
        )}
      </section>

      {/* Manual Slope / Break Notes (Always available & primary fallback for non-LiDAR) */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-extrabold">
            Manual Green Notes — Hole {hole.holeNumber}
          </h2>
          <span className="text-[11px] font-bold" style={{ color: "var(--text-muted)" }}>
            Stored permanently
          </span>
        </div>

        <div className="grid gap-2 sm:grid-cols-3 text-xs font-bold">
          <label className="space-y-1">
            <span style={{ color: "var(--text-muted)" }}>Front / Back Slope</span>
            <select
              value={frontBackSlope}
              onChange={(e) => setFrontBackSlope(e.target.value)}
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option>Back-to-Front (Severe)</option>
              <option>Back-to-Front (Moderate)</option>
              <option>Flat</option>
              <option>Front-to-Back (Moderate)</option>
              <option>Front-to-Back (Severe)</option>
              <option>Two-Tiered</option>
            </select>
          </label>

          <label className="space-y-1">
            <span style={{ color: "var(--text-muted)" }}>Left / Right Slope</span>
            <select
              value={leftRightSlope}
              onChange={(e) => setLeftRightSlope(e.target.value)}
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option>Right-to-Left (Severe)</option>
              <option>Right-to-Left (Moderate)</option>
              <option>Flat</option>
              <option>Left-to-Right (Moderate)</option>
              <option>Left-to-Right (Severe)</option>
              <option>Crown / Ridge</option>
            </select>
          </label>

          <label className="space-y-1">
            <span style={{ color: "var(--text-muted)" }}>Pin Zone</span>
            <select
              value={pinZone}
              onChange={(e) => setPinZone(e.target.value)}
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option>Front Left</option>
              <option>Front Center</option>
              <option>Front Right</option>
              <option>Middle</option>
              <option>Back Left</option>
              <option>Back Center</option>
              <option>Back Right</option>
            </select>
          </label>
        </div>

        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={3}
          placeholder="e.g. Always miss below the hole; everything breaks toward the ocean/clubhouse..."
          className="w-full rounded-xl border p-3 text-sm font-medium outline-none"
          style={{
            backgroundColor: "var(--bg)",
            borderColor: "var(--border)",
            color: "var(--text)",
          }}
        />

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void handleSaveManualNote()}
            className="caddie-btn-primary px-4 text-xs cursor-pointer"
          >
            <Save className="h-4 w-4" />
            Save Hole {hole.holeNumber} Notes
          </button>
          {savedMsg && (
            <span className="text-xs font-bold" style={{ color: "var(--ok)" }}>
              {savedMsg}
            </span>
          )}
        </div>
      </section>

      <AttributionFooter
        attributions={activePack.attributions}
        elevationAttribution={
          hole.green3d?.elevationAttribution ??
          hole.greenSlope?.elevationAttribution ??
          activePack.elevationAttribution
        }
        termsVersion={activePack.termsVersion}
      />
    </div>
  );
}
