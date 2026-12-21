"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Crosshair,
  Flag,
  LocateFixed,
  Navigation,
  Sparkles,
  Square,
} from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { AttributionFooter } from "@/components/AttributionFooter";
import { HoleDiagram } from "@/components/HoleDiagram";
import { useSettings } from "@/components/SettingsContext";
import { getDb } from "@/lib/db";
import {
  classifyMissDirection,
  findNearbyNextTee,
  haversineMetres,
  nearestPolygonPoint,
  pointAlongCenterline,
} from "@/lib/geo";
import { computeCourseHoleAverages } from "@/lib/importers/eighteen-birdies";
import type {
  ActiveRound,
  CoursePack,
  LatLng,
  OnCourseShot,
} from "@/lib/types";
import { formatDistance, formatShortDistance } from "@/lib/units";

export default function PlayPage() {
  const { unit, activeCourseId, activeHole, setActiveHole } = useSettings();

  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [simFraction, setSimFraction] = useState<number | null>(null);
  const [playerPos, setPlayerPos] = useState<LatLng | null>(null);
  const [gpsAccuracyM, setGpsAccuracyM] = useState<number | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);

  const [autoAdvance, setAutoAdvance] = useState(true);
  const [nextTeePrompt, setNextTeePrompt] = useState<number | null>(null);
  const [selectedClub, setSelectedClub] = useState<string>("7 Iron");
  const [shotToast, setShotToast] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  const coursePacks = useLiveQuery(
    () => getDb().coursePacks.toArray(),
    [],
    [] as CoursePack[],
  );

  const bagClubs = useLiveQuery(
    () => getDb().myBagClubs.orderBy("order").toArray(),
    [],
    [],
  );

  const trackmanSessions = useLiveQuery(
    () => getDb().trackmanSessions.toArray(),
    [],
    [],
  );

  const onCourseShots = useLiveQuery(
    () => getDb().onCourseShots.toArray(),
    [],
    [] as OnCourseShot[],
  );

  const importedRounds = useLiveQuery(
    () => getDb().importedRounds.toArray(),
    [],
    [],
  );

  const activeRound = useLiveQuery(async () => {
    const rounds = await getDb().activeRounds.orderBy("startedAt").reverse().toArray();
    return rounds[0] ?? null;
  }, [], null as ActiveRound | null);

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

  // Live hardware GPS watchPosition (100% offline local Haversine math)
  useEffect(() => {
    if (!gpsEnabled) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    if (!navigator.geolocation) {
      setGpsError("Geolocation is unavailable on this device.");
      setGpsEnabled(false);
      return;
    }

    setSimFraction(null);
    setGpsError(null);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setPlayerPos({ lat: pos.coords.latitude, lng: pos.coords.longitude });
        setGpsAccuracyM(pos.coords.accuracy);
      },
      (err) => {
        setGpsError(`GPS error: ${err.message}`);
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 15_000,
      },
    );

    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, [gpsEnabled]);

  // Update simulated position when slider moves
  useEffect(() => {
    if (simFraction === null || !hole) return;
    const pt = pointAlongCenterline(hole, simFraction);
    if (pt) {
      setPlayerPos(pt);
      setGpsAccuracyM(3);
    }
  }, [simFraction, hole]);

  // Detect proximity to next tee box
  useEffect(() => {
    if (!autoAdvance || !playerPos || !activePack || !hole) {
      setNextTeePrompt(null);
      return;
    }
    const nearby = findNearbyNextTee(playerPos, activePack.holes, hole.holeNumber, 25);
    setNextTeePrompt(nearby);
  }, [autoAdvance, playerPos, activePack, hole]);

  const greenDistances = useMemo(() => {
    if (!playerPos || !hole?.green) {
      return { front: null, center: null, back: null };
    }
    return {
      front: hole.green.front ? haversineMetres(playerPos, hole.green.front) : null,
      center: hole.green.center ? haversineMetres(playerPos, hole.green.center) : null,
      back: hole.green.back ? haversineMetres(playerPos, hole.green.back) : null,
    };
  }, [playerPos, hole]);

  const hazardsAhead = useMemo(() => {
    if (!playerPos || !hole) return [];
    const target = hole.green?.center;
    const distToGreen = greenDistances.center ?? Infinity;
    return [...hole.bunkers, ...hole.water]
      .map((hz) => {
        const res = nearestPolygonPoint(playerPos, hz.coordinates, target);
        return {
          id: hz.id,
          kind: hz.kind,
          penalty: hz.penalty,
          reachM: res.nearestM,
          carryM: res.carryM,
        };
      })
      .filter((h) => Number.isFinite(h.reachM) && h.reachM <= distToGreen + 40)
      .sort((a, b) => a.reachM - b.reachM)
      .slice(0, 6);
  }, [playerPos, hole, greenDistances.center]);

  // Compute TrackMan Range Carry & Real On-Course Average per club
  const clubStats = useMemo(() => {
    const tmMap = new Map<string, number[]>();
    for (const session of trackmanSessions) {
      for (const shot of session.shots) {
        const list = tmMap.get(shot.club) ?? [];
        list.push(shot.carryM);
        tmMap.set(shot.club, list);
      }
    }

    const courseMap = new Map<string, number[]>();
    for (const shot of onCourseShots) {
      if (typeof shot.actualDistanceM === "number" && shot.actualDistanceM > 5) {
        const list = courseMap.get(shot.club) ?? [];
        list.push(shot.actualDistanceM);
        courseMap.set(shot.club, list);
      }
    }

    const avg = (arr?: number[]) =>
      arr && arr.length > 0
        ? arr.reduce((s, v) => s + v, 0) / arr.length
        : undefined;

    return bagClubs
      .filter((c) => c.name !== "Putter")
      .map((club) => ({
        name: club.name,
        shortName: club.shortName,
        stockCarryM: club.stockCarryM,
        trackmanCarryM: avg(tmMap.get(club.name)),
        onCourseAvgM: avg(courseMap.get(club.name)),
      }));
  }, [bagClubs, trackmanSessions, onCourseShots]);

  const caddieRecommendation = useMemo(() => {
    if (greenDistances.center === null || clubStats.length === 0) return null;
    const targetM = greenDistances.center;
    let best = clubStats[0];
    let bestDiff = Infinity;
    for (const c of clubStats) {
      const refM = c.onCourseAvgM ?? c.trackmanCarryM ?? c.stockCarryM;
      const diff = Math.abs(refM - targetM);
      if (diff < bestDiff) {
        bestDiff = diff;
        best = c;
      }
    }
    return best;
  }, [greenDistances.center, clubStats]);

  useEffect(() => {
    if (caddieRecommendation) {
      setSelectedClub(caddieRecommendation.name);
    }
  }, [caddieRecommendation?.name]);

  const ensureActiveRound = async (): Promise<ActiveRound> => {
    if (activeRound && activePack && activeRound.courseId === activePack.courseId) {
      return activeRound;
    }
    const holesMap: ActiveRound["holes"] = {};
    for (const h of activePack?.holes ?? []) {
      holesMap[h.holeNumber] = { par: h.par };
    }
    const next: ActiveRound = {
      id: `round_${Date.now()}`,
      courseId: activePack?.courseId ?? "offline",
      courseName: activePack?.courseName ?? "Offline Round",
      teeName: activePack?.teeName ?? "Default",
      startedAt: Date.now(),
      holes: holesMap,
    };
    await getDb().activeRounds.put(next);
    return next;
  };

  const holeShots = useMemo(() => {
    if (!activePack || !hole) return [];
    return onCourseShots
      .filter(
        (s) =>
          s.courseId === activePack.courseId &&
          s.hole === hole.holeNumber &&
          (!activeRound || s.roundId === activeRound.id),
      )
      .sort((a, b) => a.timestamp - b.timestamp);
  }, [onCourseShots, activePack, hole, activeRound]);

  const handleMarkShot = async () => {
    if (!activePack || !hole) return;
    const startPos = playerPos ?? hole.tee ?? hole.green?.center;
    if (!startPos) {
      setShotToast("Enable GPS or Simulate position first.");
      return;
    }

    const round = await ensureActiveRound();
    const db = getDb();

    // If there is an open previous shot on this hole, finalize its real GPS distance
    const previousOpen = [...holeShots]
      .reverse()
      .find((s) => s.actualDistanceM === undefined);

    let feedback = `Marked ${selectedClub} on Hole ${hole.holeNumber}.`;
    if (previousOpen) {
      const distM = haversineMetres(previousOpen.start, startPos);
      const target = hole.green?.center ?? startPos;
      const miss = classifyMissDirection(previousOpen.start, startPos, target);
      await db.onCourseShots.update(previousOpen.id, {
        end: startPos,
        actualDistanceM: Number(distM.toFixed(1)),
        missDirection: miss,
      });
      feedback = `Saved ${previousOpen.club}: ${formatDistance(distM, unit)} (${miss}). Marked ${selectedClub}.`;
    }

    const shot: OnCourseShot = {
      id: `shot_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      roundId: round.id,
      courseId: activePack.courseId,
      courseName: activePack.courseName,
      hole: hole.holeNumber,
      shotNumber: holeShots.length + 1,
      club: selectedClub,
      timestamp: Date.now(),
      start: startPos,
      targetDistanceM: greenDistances.center ?? undefined,
    };
    await db.onCourseShots.put(shot);
    setShotToast(feedback);
    window.setTimeout(() => setShotToast(null), 4000);
  };

  const handleCloseOutHole = async () => {
    if (!hole || !hole.green?.center) return;
    const previousOpen = [...holeShots]
      .reverse()
      .find((s) => s.actualDistanceM === undefined);
    if (!previousOpen) {
      setShotToast("All shots on this hole are already finalized.");
      return;
    }
    const endPos = playerPos ?? hole.green.center;
    const distM = haversineMetres(previousOpen.start, endPos);
    const miss = classifyMissDirection(previousOpen.start, endPos, hole.green.center);
    await getDb().onCourseShots.update(previousOpen.id, {
      end: endPos,
      actualDistanceM: Number(distM.toFixed(1)),
      missDirection: miss,
    });
    setShotToast(`Finalized ${previousOpen.club}: ${formatDistance(distM, unit)} (${miss}).`);
    window.setTimeout(() => setShotToast(null), 3500);
  };

  const updateHoleScore = async (
    patch: Partial<{ score: number; putts: number; fir: "hit" | "left" | "right" | "na"; gir: boolean }>,
  ) => {
    if (!hole) return;
    const round = await ensureActiveRound();
    const existing = round.holes[hole.holeNumber] ?? { par: hole.par };
    const next: ActiveRound = {
      ...round,
      holes: {
        ...round.holes,
        [hole.holeNumber]: { ...existing, ...patch },
      },
    };
    await getDb().activeRounds.put(next);
  };

  const currentScoreEntry = hole
    ? activeRound?.holes[hole.holeNumber] ?? { par: hole.par }
    : null;

  const historicalAvg = useMemo(() => {
    if (!activePack || !hole) return undefined;
    const avgs = computeCourseHoleAverages(importedRounds, activePack.courseName);
    return avgs[hole.holeNumber];
  }, [activePack, hole, importedRounds]);

  if (!activePack || !hole) {
    return (
      <div className="caddie-card p-6 text-center space-y-3">
        <Navigation className="mx-auto h-10 w-10" style={{ color: "var(--primary)" }} />
        <h1 className="text-xl font-extrabold">No Offline Course Pack Active</h1>
        <p className="text-sm" style={{ color: "var(--text-muted)" }}>
          Download a 24-hour course pack on the Courses tab to use live offline GPS yardages, hazard carries, and shot tracking.
        </p>
        <Link href="/" className="caddie-btn-primary px-5 text-sm">
          Go to Courses
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Top Hole Switcher */}
      <section className="caddie-card p-3 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            setActiveHole(activeHole > 1 ? activeHole - 1 : activePack.holesCount);
            setSimFraction(null);
          }}
          className="caddie-btn-secondary h-11 w-11 min-h-[44px] cursor-pointer"
          aria-label="Previous hole"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <div className="text-center min-w-0">
          <div className="truncate text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
            {activePack.courseName}
          </div>
          <div className="text-lg font-extrabold tabular-nums">
            Hole {hole.holeNumber} · Par {hole.par}
            {hole.strokeIndex ? ` · SI ${hole.strokeIndex}` : ""}
          </div>
          {historicalAvg && (
            <div className="text-[11px] font-bold" style={{ color: "var(--ok)" }}>
              18Birdies Avg: {historicalAvg.avgScore}
              {historicalAvg.avgPutts !== undefined ? ` (${historicalAvg.avgPutts} putts)` : ""}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setActiveHole(activeHole < activePack.holesCount ? activeHole + 1 : 1);
            setSimFraction(null);
          }}
          className="caddie-btn-secondary h-11 w-11 min-h-[44px] cursor-pointer"
          aria-label="Next hole"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </section>

      {nextTeePrompt !== null && (
        <div
          className="flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-bold"
          style={{
            backgroundColor: "var(--ok-bg)",
            borderColor: "var(--ok)",
            color: "var(--ok)",
          }}
        >
          <span>Near Hole {nextTeePrompt} tee box</span>
          <button
            type="button"
            onClick={() => {
              setActiveHole(nextTeePrompt);
              setNextTeePrompt(null);
              setSimFraction(null);
            }}
            className="rounded-lg px-3 py-1.5 font-extrabold text-white cursor-pointer"
            style={{ backgroundColor: "var(--ok)" }}
          >
            Advance →
          </button>
        </div>
      )}

      {/* Giant High-Contrast F / M / B Yardages */}
      <section className="caddie-card p-4">
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="caddie-card-muted py-3 px-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Back
            </div>
            <div className="text-3xl sm:text-4xl font-black tabular-nums leading-tight">
              {formatShortDistance(greenDistances.back, unit)}
            </div>
            <div className="text-[10px] font-bold opacity-70">{unit}</div>
          </div>

          <div
            className="rounded-xl py-3 px-2 border-2"
            style={{
              backgroundColor: "var(--primary)",
              borderColor: "var(--primary)",
              color: "var(--primary-text)",
            }}
          >
            <div className="text-[11px] font-extrabold uppercase tracking-wider opacity-90">
              Middle
            </div>
            <div className="text-4xl sm:text-5xl font-black tabular-nums leading-tight">
              {formatShortDistance(greenDistances.center, unit)}
            </div>
            <div className="text-[10px] font-bold opacity-90">{unit} · 0 API Calls</div>
          </div>

          <div className="caddie-card-muted py-3 px-2">
            <div className="text-[11px] font-extrabold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              Front
            </div>
            <div className="text-3xl sm:text-4xl font-black tabular-nums leading-tight">
              {formatShortDistance(greenDistances.front, unit)}
            </div>
            <div className="text-[10px] font-bold opacity-70">{unit}</div>
          </div>
        </div>

        {/* GPS Controls & Simulation Slider */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setGpsEnabled((prev) => !prev)}
            className="caddie-btn-primary px-4 text-xs cursor-pointer flex-1"
          >
            {gpsEnabled ? <Square className="h-4 w-4" /> : <LocateFixed className="h-4 w-4" />}
            {gpsEnabled ? "Pause Live GPS" : "Start Hardware GPS"}
          </button>

          <button
            type="button"
            onClick={() => {
              setGpsEnabled(false);
              setSimFraction((prev) => (prev === null ? 0.0 : prev < 0.4 ? 0.55 : prev < 0.8 ? 0.85 : 0.0));
            }}
            className="caddie-btn-secondary px-3 text-xs cursor-pointer"
          >
            <Crosshair className="h-4 w-4" />
            Simulate Spot
          </button>

          <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => setAutoAdvance(e.target.checked)}
            />
            Auto-next tee
          </label>
        </div>

        {simFraction !== null && (
          <div className="mt-2.5 flex items-center gap-3 text-xs font-bold">
            <span>Tee</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={simFraction}
              onChange={(e) => setSimFraction(Number.parseFloat(e.target.value))}
              className="flex-1"
            />
            <span>Green</span>
          </div>
        )}

        <div className="mt-2 flex items-center justify-between text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
          <span>
            {playerPos
              ? simFraction !== null
                ? `Simulated GPS (${playerPos.lat.toFixed(5)}, ${playerPos.lng.toFixed(5)})`
                : `Live GPS ±${gpsAccuracyM?.toFixed(0) ?? "?"}m`
              : "Tap Start Hardware GPS or Simulate Spot to calculate distances."}
          </span>
          {gpsError && <span style={{ color: "var(--danger)" }}>{gpsError}</span>}
        </div>
      </section>

      {/* Smart Club Caddie Overlay */}
      {caddieRecommendation && (
        <section
          className="caddie-card p-3.5 border-2"
          style={{ borderColor: "var(--primary)" }}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-5 w-5" style={{ color: "var(--primary)" }} />
              <div>
                <div className="text-[11px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                  Smart Caddie Pick
                </div>
                <div className="text-xl font-black">{caddieRecommendation.name}</div>
              </div>
            </div>
            <div className="flex gap-3 text-right text-xs tabular-nums">
              <div>
                <div className="font-bold opacity-70">TrackMan Carry</div>
                <div className="text-sm font-extrabold">
                  {formatDistance(
                    caddieRecommendation.trackmanCarryM ?? caddieRecommendation.stockCarryM,
                    unit,
                  )}
                </div>
              </div>
              <div>
                <div className="font-bold opacity-70">On-Course Avg</div>
                <div className="text-sm font-extrabold">
                  {caddieRecommendation.onCourseAvgM !== undefined
                    ? formatDistance(caddieRecommendation.onCourseAvgM, unit)
                    : "No shots"}
                </div>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* One-Tap Shot Logger */}
      <section className="caddie-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-2">
          <select
            value={selectedClub}
            onChange={(e) => setSelectedClub(e.target.value)}
            className="h-12 flex-1 rounded-xl border px-3 text-sm font-bold"
            style={{
              backgroundColor: "var(--bg)",
              borderColor: "var(--border)",
              color: "var(--text)",
            }}
            aria-label="Select club"
          >
            {bagClubs.map((club) => (
              <option key={club.id} value={club.name}>
                {club.name}
                {club.stockCarryM > 0 ? ` (${formatDistance(club.stockCarryM, unit)})` : ""}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void handleMarkShot()}
            className="caddie-btn-primary px-4 text-sm cursor-pointer"
          >
            <Flag className="h-4 w-4" />
            Mark Shot
          </button>

          <button
            type="button"
            onClick={() => void handleCloseOutHole()}
            className="caddie-btn-secondary px-3 min-h-[48px] text-xs cursor-pointer"
            title="Finalize open shot at green"
          >
            <CheckCircle2 className="h-4 w-4" />
            On Green
          </button>
        </div>

        {shotToast && (
          <div
            className="rounded-lg px-3 py-2 text-xs font-bold"
            style={{ backgroundColor: "var(--ok-bg)", color: "var(--ok)" }}
          >
            {shotToast}
          </div>
        )}

        {holeShots.length > 0 && (
          <div className="space-y-1 text-xs tabular-nums">
            {holeShots.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between rounded-lg px-2.5 py-1.5"
                style={{ backgroundColor: "var(--surface-muted)" }}
              >
                <span className="font-bold">
                  #{s.shotNumber} {s.club}
                </span>
                <span>
                  {s.actualDistanceM !== undefined
                    ? `${formatDistance(s.actualDistanceM, unit)} (${s.missDirection ?? "center"})`
                    : "In progress — mark next shot"}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Live Hole Map + Hazards */}
      <div className="grid gap-3 md:grid-cols-2">
        <HoleDiagram hole={hole} playerPos={playerPos} shots={holeShots} />

        <div className="space-y-3">
          <section className="caddie-card p-3.5 space-y-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
              Hazards Ahead (Local Haversine)
            </h2>
            {hazardsAhead.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                {playerPos
                  ? "No mapped bunkers or water ahead of your position."
                  : "Start GPS or Simulate Spot to see hazard reaches and carries."}
              </p>
            ) : (
              <div className="space-y-1.5">
                {hazardsAhead.map((hz) => (
                  <div
                    key={hz.id}
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-bold tabular-nums"
                    style={{
                      backgroundColor:
                        hz.kind === "water" ? "var(--water-bg)" : "var(--accent-bg)",
                      borderColor: "var(--border)",
                      color: hz.kind === "water" ? "var(--water)" : "var(--accent)",
                    }}
                  >
                    <span className="capitalize">
                      {hz.kind}
                      {hz.penalty ? ` (${hz.penalty})` : ""}
                    </span>
                    <span>
                      {formatDistance(hz.reachM, unit)} / Carry {formatDistance(hz.carryM, unit)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Compact Hole Score Entry (feeds End-of-Round Card) */}
          {currentScoreEntry && (
            <section className="caddie-card p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                  Hole {hole.holeNumber} Score
                </h2>
                <Link href="/rounds" className="text-xs font-bold underline" style={{ color: "var(--primary)" }}>
                  Full Card →
                </Link>
              </div>
              <div className="grid grid-cols-2 gap-2 text-xs font-bold">
                <div className="flex items-center justify-between rounded-lg border p-2" style={{ borderColor: "var(--border)" }}>
                  <span>Gross</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void updateHoleScore({
                          score: Math.max(1, (currentScoreEntry.score ?? hole.par) - 1),
                        })
                      }
                      className="h-8 w-8 rounded bg-black/10 font-black cursor-pointer"
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-base tabular-nums">
                      {currentScoreEntry.score ?? hole.par}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void updateHoleScore({
                          score: (currentScoreEntry.score ?? hole.par) + 1,
                        })
                      }
                      className="h-8 w-8 rounded bg-black/10 font-black cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between rounded-lg border p-2" style={{ borderColor: "var(--border)" }}>
                  <span>Putts</span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        void updateHoleScore({
                          putts: Math.max(0, (currentScoreEntry.putts ?? 2) - 1),
                        })
                      }
                      className="h-8 w-8 rounded bg-black/10 font-black cursor-pointer"
                    >
                      -
                    </button>
                    <span className="w-6 text-center text-base tabular-nums">
                      {currentScoreEntry.putts ?? 2}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        void updateHoleScore({
                          putts: (currentScoreEntry.putts ?? 2) + 1,
                        })
                      }
                      className="h-8 w-8 rounded bg-black/10 font-black cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5 text-xs font-bold">
                {(["hit", "left", "right", "na"] as const).map((firVal) => (
                  <button
                    key={firVal}
                    type="button"
                    onClick={() => void updateHoleScore({ fir: firVal })}
                    className="rounded-lg border px-2.5 py-1.5 uppercase cursor-pointer"
                    style={{
                      backgroundColor:
                        currentScoreEntry.fir === firVal
                          ? "var(--primary)"
                          : "var(--surface-muted)",
                      borderColor: "var(--border)",
                      color:
                        currentScoreEntry.fir === firVal
                          ? "var(--primary-text)"
                          : "var(--text)",
                    }}
                  >
                    FIR {firVal === "hit" ? "✓" : firVal === "left" ? "←" : firVal === "right" ? "→" : "N/A"}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    void updateHoleScore({ gir: !currentScoreEntry.gir })
                  }
                  className="rounded-lg border px-2.5 py-1.5 uppercase cursor-pointer"
                  style={{
                    backgroundColor: currentScoreEntry.gir
                      ? "var(--ok-bg)"
                      : "var(--surface-muted)",
                    borderColor: currentScoreEntry.gir
                      ? "var(--ok)"
                      : "var(--border)",
                    color: currentScoreEntry.gir ? "var(--ok)" : "var(--text)",
                  }}
                >
                  GIR {currentScoreEntry.gir ? "✓" : "—"}
                </button>
              </div>
            </section>
          )}
        </div>
      </div>

      <AttributionFooter
        attributions={activePack.attributions}
        elevationAttribution={activePack.elevationAttribution}
        termsVersion={activePack.termsVersion}
      />
    </div>
  );
}
