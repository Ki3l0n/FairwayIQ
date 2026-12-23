"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Compass,
  Download,
  Loader2,
  MapPin,
  RefreshCw,
  Search,
  Target,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { AttributionFooter } from "@/components/AttributionFooter";
import { GreenHeatmap } from "@/components/GreenHeatmap";
import { HoleDiagram } from "@/components/HoleDiagram";
import { useSettings } from "@/components/SettingsContext";
import {
  REALTIME_OVERLAY_TTL_MS,
  RETAINED_COURSE_TTL_MS,
} from "@/lib/course-cache";
import { getDb } from "@/lib/db";
import { golfKitFetch } from "@/lib/golfkit-client-auth";
import { haversineMetres, nearestPolygonPoint } from "@/lib/geo";
import { computeCourseHoleAverages } from "@/lib/importers/eighteen-birdies";
import type {
  CachedHole,
  CoursePack,
  CourseSummary,
  HoleListEntry,
  ScorecardHole,
  TeeSetSummary,
} from "@/lib/types";
import {
  formatCountdown,
  formatDistance,
  formatShortDistance,
  yardsToMetres,
} from "@/lib/units";

export default function CoursesPage() {
  const {
    unit,
    activeCourseId,
    setActiveCourseId,
    activeHole,
    setActiveHole,
    golfKitReady,
    openSetupModal,
  } = useSettings();

  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResults, setSearchResults] = useState<CourseSummary[]>([]);
  const [searchAttributions, setSearchAttributions] = useState<string[]>([]);

  const [selectedCourse, setSelectedCourse] = useState<CourseSummary | null>(null);
  const [loadingCourse, setLoadingCourse] = useState(false);
  const [tees, setTees] = useState<TeeSetSummary[]>([]);
  const [selectedTee, setSelectedTee] = useState<TeeSetSummary | null>(null);
  const [scorecard, setScorecard] = useState<ScorecardHole[]>([]);
  const [courseError, setCourseError] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState<{
    current: number;
    total: number;
    label: string;
    costMicros: number;
  } | null>(null);

  const coursePacks = useLiveQuery(
    async () => {
      const all = await getDb().coursePacks.toArray();
      return all.sort((a, b) => b.downloadedAt - a.downloadedAt);
    },
    [],
    [] as CoursePack[],
  );

  const importedRounds = useLiveQuery(
    () => getDb().importedRounds.toArray(),
    [],
    [],
  );

  const activePack = useMemo(() => {
    if (!coursePacks || coursePacks.length === 0) return null;
    return (
      coursePacks.find((p) => p.courseId === activeCourseId) ?? coursePacks[0]
    );
  }, [coursePacks, activeCourseId]);

  const previewHole = useMemo(() => {
    if (!activePack) return null;
    return (
      activePack.holes.find((h) => h.holeNumber === activeHole) ??
      activePack.holes[0] ??
      null
    );
  }, [activePack, activeHole]);

  const holeAverages = useMemo(() => {
    if (!activePack) return {};
    return computeCourseHoleAverages(importedRounds, activePack.courseName);
  }, [activePack, importedRounds]);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!query.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await golfKitFetch("/api/golf/search", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query: query.trim(), limit: 12 }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Search failed.");
      }
      setSearchResults(json.courses ?? []);
      setSearchAttributions(json.attributions ?? []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : "Search failed.");
    } finally {
      setSearching(false);
    }
  };

  const handleNearMe = () => {
    if (!navigator.geolocation) {
      setSearchError("Geolocation is not supported by this browser.");
      return;
    }
    setSearching(true);
    setSearchError(null);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await golfKitFetch("/api/golf/search", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              radiusKm: 40,
              limit: 12,
            }),
          });
          const json = await res.json();
          if (!res.ok) {
            throw new Error(json?.error?.message ?? "Nearby search failed.");
          }
          setSearchResults(json.courses ?? []);
          setSearchAttributions(json.attributions ?? []);
        } catch (err) {
          setSearchError(err instanceof Error ? err.message : "Nearby search failed.");
        } finally {
          setSearching(false);
        }
      },
      (geoErr) => {
        setSearching(false);
        setSearchError(`Location error: ${geoErr.message}`);
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  };

  const loadCourseDetails = async (
    course: CourseSummary,
    teeOverride?: TeeSetSummary,
  ) => {
    setSelectedCourse(course);
    setLoadingCourse(true);
    setCourseError(null);
    try {
      const res = await golfKitFetch("/api/golf/course", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.courseId,
          ...(teeOverride ? { tee: teeOverride.name } : {}),
          ...(teeOverride?.gender ? { gender: teeOverride.gender } : {}),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json?.error?.message ?? "Could not load course details.");
      }
      const nextTees: TeeSetSummary[] = json.tees ?? [];
      setTees(nextTees);
      const matched =
        teeOverride ??
        nextTees.find(
          (t) =>
            t.name === json.selectedTee &&
            (!json.selectedGender || t.gender === json.selectedGender),
        ) ??
        nextTees[0] ??
        null;
      setSelectedTee(matched);
      setScorecard(json.scorecard ?? []);
      if (Array.isArray(json.attributions)) {
        setSearchAttributions((prev) =>
          Array.from(new Set([...prev, ...json.attributions])),
        );
      }
    } catch (err) {
      setCourseError(
        err instanceof Error ? err.message : "Failed to load course.",
      );
    } finally {
      setLoadingCourse(false);
    }
  };

  const downloadCoursePack = async (
    course: CourseSummary,
    tee: TeeSetSummary | null,
    existingScorecard: ScorecardHole[],
  ) => {
    setDownloading(true);
    setCourseError(null);
    let totalCostMicros = 0;

    try {
      setDownloadProgress({
        current: 0,
        total: 18,
        label: "Checking hole coverage...",
        costMicros: 0,
      });

      const listRes = await golfKitFetch("/api/golf/holes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.courseId,
          ...(tee ? { tee: tee.name } : {}),
          ...(tee?.gender ? { gender: tee.gender } : {}),
        }),
      });
      const listJson = await listRes.json();
      if (!listRes.ok) {
        throw new Error(listJson?.error?.message ?? "Failed to list holes.");
      }

      const holeEntries: HoleListEntry[] = listJson.holes ?? [];
      totalCostMicros += listJson.usage?.costMicros ?? 0;
      const attrs = new Set<string>(listJson.attributions ?? []);
      let elevationAttr: string | undefined;
      let termsVersion: string | undefined = listJson.termsVersion;

      const total = Math.max(1, holeEntries.length || course.holesPlayed || 18);
      const cachedHoles: CachedHole[] = [];

      for (let i = 0; i < holeEntries.length; i++) {
        const entry = holeEntries[i];
        setDownloadProgress({
          current: i + 1,
          total,
          label: `Downloading Hole ${entry.holeNumber} of ${total}...`,
          costMicros: totalCostMicros,
        });

        const bundleRes = await golfKitFetch("/api/golf/hole-bundle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            courseId: course.courseId,
            hole: entry.holeNumber,
            ...(tee ? { tee: tee.name } : {}),
            ...(tee?.gender ? { gender: tee.gender } : {}),
            coverage: entry.coverage,
          }),
        });
        const bundleJson = await bundleRes.json();
        if (bundleRes.ok && bundleJson.hole) {
          const scHole = existingScorecard.find(
            (s) => s.hole === entry.holeNumber,
          );
          const mergedHole: CachedHole = {
            ...bundleJson.hole,
            par: scHole?.par ?? bundleJson.hole.par ?? entry.par ?? 4,
            strokeIndex: scHole?.strokeIndex ?? bundleJson.hole.strokeIndex,
            yardage: scHole?.yardage ?? bundleJson.hole.yardage ?? entry.yardage,
            metres: scHole?.metres ?? bundleJson.hole.metres ?? entry.metres,
          };
          cachedHoles.push(mergedHole);
          totalCostMicros += bundleJson.costMicros ?? 0;
          if (Array.isArray(bundleJson.attributions)) {
            for (const a of bundleJson.attributions) attrs.add(a);
          }
          if (bundleJson.elevationAttribution) {
            elevationAttr = bundleJson.elevationAttribution;
          }
          if (bundleJson.termsVersion) {
            termsVersion = bundleJson.termsVersion;
          }
        }
      }

      if (cachedHoles.length === 0) {
        throw new Error(
          "No mapped holes were returned for this course. Try another course with verified hole geometry.",
        );
      }

      const now = Date.now();
      const hasRealtime = cachedHoles.some((h) =>
        Boolean(h.green3d || h.greenSlope || h.elevation),
      );
      const pack: CoursePack = {
        courseId: course.courseId,
        courseName: course.name,
        location: course.location,
        teeName: tee?.name ?? "Default",
        teeGender: tee?.gender ?? null,
        holesCount: cachedHoles.length,
        downloadedAt: now,
        expiresAt: now + RETAINED_COURSE_TTL_MS,
        retainedExpiresAt: now + RETAINED_COURSE_TTL_MS,
        realtimeExpiresAt: hasRealtime ? now + REALTIME_OVERLAY_TTL_MS : undefined,
        hasRealtimeOverlays: hasRealtime,
        holes: cachedHoles.sort((a, b) => a.holeNumber - b.holeNumber),
        scorecard: existingScorecard,
        attributions: Array.from(attrs),
        elevationAttribution: elevationAttr,
        termsVersion,
        totalCostMicros,
      };

      await getDb().coursePacks.put(pack);
      setActiveCourseId(pack.courseId);
      setActiveHole(pack.holes[0]?.holeNumber ?? 1);
      setDownloadProgress(null);
    } catch (err) {
      setCourseError(
        err instanceof Error ? err.message : "Failed to download course pack.",
      );
      setDownloadProgress(null);
    } finally {
      setDownloading(false);
    }
  };

  const refreshPack = async (pack: CoursePack) => {
    const courseSummary: CourseSummary = {
      courseId: pack.courseId,
      name: pack.courseName,
      location: pack.location,
      hasVerifiedGeometry: true,
      holesPlayed: pack.holesCount,
    };
    const teeObj: TeeSetSummary = {
      name: pack.teeName,
      gender: pack.teeGender ?? null,
    };
    await downloadCoursePack(courseSummary, teeObj, pack.scorecard);
  };

  const refreshRealtimeOverlays = async (pack: CoursePack) => {
    const eligible = pack.holes.filter(
      (h) => h.coverage.green || h.coverage.elevation,
    );
    if (eligible.length === 0) return;
    setDownloading(true);
    setCourseError(null);
    let costMicros = 0;
    try {
      const updatedMap = new Map<
        number,
        {
          greenSlope?: CachedHole["greenSlope"];
          green3d?: CachedHole["green3d"];
          elevation?: CachedHole["elevation"];
        }
      >();
      let elevationAttr = pack.elevationAttribution;
      const attrs = new Set(pack.attributions);

      for (let i = 0; i < eligible.length; i++) {
        const hole = eligible[i];
        setDownloadProgress({
          current: i + 1,
          total: eligible.length,
          label: `Refreshing 3D / Elevation for Hole ${hole.holeNumber}...`,
          costMicros,
        });
        const res = await golfKitFetch("/api/golf/hole-bundle", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            courseId: pack.courseId,
            hole: hole.holeNumber,
            coverage: hole.coverage,
            mode: "realtime_only",
          }),
        });
        const json = await res.json();
        if (res.ok) {
          updatedMap.set(hole.holeNumber, {
            greenSlope: json.greenSlope,
            green3d: json.green3d,
            elevation: json.elevation,
          });
          costMicros += json.costMicros ?? 0;
          if (json.elevationAttribution) elevationAttr = json.elevationAttribution;
          if (Array.isArray(json.attributions)) {
            for (const a of json.attributions) attrs.add(a);
          }
        }
      }

      const now = Date.now();
      const nextHoles = pack.holes.map((h) => {
        const patch = updatedMap.get(h.holeNumber);
        if (!patch) return h;
        return {
          ...h,
          greenSlope: patch.greenSlope ?? h.greenSlope,
          green3d: patch.green3d ?? h.green3d,
          elevation: patch.elevation ?? h.elevation,
        };
      });
      const hasRealtime = nextHoles.some((h) =>
        Boolean(h.green3d || h.greenSlope || h.elevation),
      );
      await getDb().coursePacks.put({
        ...pack,
        holes: nextHoles,
        attributions: Array.from(attrs),
        elevationAttribution: elevationAttr,
        realtimeExpiresAt: hasRealtime ? now + REALTIME_OVERLAY_TTL_MS : undefined,
        hasRealtimeOverlays: hasRealtime,
      });
      setDownloadProgress(null);
    } catch (err) {
      setCourseError(
        err instanceof Error
          ? err.message
          : "Could not refresh 3D greens / elevation.",
      );
      setDownloadProgress(null);
    } finally {
      setDownloading(false);
    }
  };

  const clearPack = async (courseId: string) => {
    await getDb().coursePacks.delete(courseId);
    if (activeCourseId === courseId) {
      setActiveCourseId(null);
    }
  };

  const scorecardTotals = useMemo(() => {
    const out = scorecard.filter((h) => h.hole <= 9);
    const inn = scorecard.filter((h) => h.hole > 9);
    const sum = (arr: ScorecardHole[]) => ({
      par: arr.reduce((s, h) => s + h.par, 0),
      m: arr.reduce(
        (s, h) => s + (h.metres ?? (h.yardage ? Math.round(yardsToMetres(h.yardage)) : 0)),
        0,
      ),
    });
    return { out: sum(out), inn: sum(inn), total: sum(scorecard) };
  }, [scorecard]);

  const previewHoleHazards = useMemo(() => {
    if (!previewHole?.tee) return [];
    const target = previewHole.green?.center;
    const all = [...previewHole.bunkers, ...previewHole.water];
    return all
      .map((hz) => {
        const res = nearestPolygonPoint(previewHole.tee!, hz.coordinates, target);
        return {
          id: hz.id,
          kind: hz.kind,
          penalty: hz.penalty,
          reachM: res.nearestM,
          carryM: res.carryM,
        };
      })
      .filter((h) => Number.isFinite(h.reachM))
      .sort((a, b) => a.reachM - b.reachM);
  }, [previewHole]);

  const teeToGreenM = useMemo(() => {
    if (!previewHole) return undefined;
    if (previewHole.metres) return previewHole.metres;
    if (previewHole.tee && previewHole.green?.center) {
      return haversineMetres(previewHole.tee, previewHole.green.center);
    }
    return undefined;
  }, [previewHole]);

  return (
    <div className="space-y-4">
      {/* Search Card */}
      <section className="caddie-card p-4">
        {!golfKitReady && (
          <div
            className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs"
            style={{
              backgroundColor: "var(--accent-bg)",
              borderColor: "var(--accent)",
              color: "var(--accent)",
            }}
          >
            <span className="font-bold">
              Connect your own GolfKit account to search courses &amp; download 24h packs.
            </span>
            <button
              type="button"
              onClick={() => openSetupModal(1)}
              className="rounded-lg px-2.5 py-1 text-[11px] font-extrabold cursor-pointer"
              style={{ backgroundColor: "var(--accent)", color: "#ffffff" }}
            >
              Connect GolfKit →
            </button>
          </div>
        )}
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              Courses &amp; Offline Packs
            </h1>
            <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              GPS shapes &amp; scorecards stay cached up to 12 months (§5.6). Real-time 3D greens &amp; elevation expire after 24h.
            </p>
          </div>
        </div>

        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2"
              style={{ color: "var(--text-muted)" }}
            />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder='Search "Pebble Beach", "Portmarnock", "Dublin"...'
              className="h-12 w-full rounded-xl border pl-9 pr-3 text-sm font-medium outline-none"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            />
          </div>
          <button
            type="submit"
            disabled={searching || !query.trim()}
            className="caddie-btn-primary px-4 text-sm cursor-pointer"
          >
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Search"}
          </button>
        </form>

        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleNearMe}
            disabled={searching}
            className="caddie-btn-secondary px-3 text-xs cursor-pointer"
          >
            <MapPin className="h-3.5 w-3.5" />
            Near Me
          </button>
          {["Pebble Beach", "Portmarnock", "St Andrews"].map((sample) => (
            <button
              key={sample}
              type="button"
              onClick={() => setQuery(sample)}
              className="caddie-btn-secondary px-3 text-xs cursor-pointer"
            >
              {sample}
            </button>
          ))}
        </div>

        {searchError && (
          <p
            className="mt-3 rounded-lg px-3 py-2 text-xs font-semibold"
            style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger)" }}
          >
            {searchError}
          </p>
        )}

        {searchResults.length > 0 && (
          <div className="mt-3 space-y-2">
            {searchResults.map((course) => (
              <button
                key={course.courseId}
                type="button"
                onClick={() => void loadCourseDetails(course)}
                className="flex w-full items-center justify-between rounded-xl border p-3 text-left transition-colors cursor-pointer"
                style={{
                  backgroundColor:
                    selectedCourse?.courseId === course.courseId
                      ? "var(--surface-muted)"
                      : "var(--bg)",
                  borderColor:
                    selectedCourse?.courseId === course.courseId
                      ? "var(--primary)"
                      : "var(--border)",
                }}
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate text-sm font-bold">{course.name}</div>
                  <div className="truncate text-xs" style={{ color: "var(--text-muted)" }}>
                    {course.location || "Location unavailable"}
                    {course.distanceKm !== undefined
                      ? ` · ${course.distanceKm.toFixed(1)} km`
                      : ""}
                  </div>
                </div>
                <span
                  className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
                  style={{
                    backgroundColor: course.hasVerifiedGeometry
                      ? "var(--ok-bg)"
                      : "var(--surface-muted)",
                    color: course.hasVerifiedGeometry
                      ? "var(--ok)"
                      : "var(--text-muted)",
                  }}
                >
                  {course.hasVerifiedGeometry ? "GPS Ready" : "Card Only"}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>

      {/* Selected Course Detail + Scorecard + Offline Download */}
      {selectedCourse && (
        <section className="caddie-card p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-lg font-extrabold">{selectedCourse.name}</h2>
              <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                {selectedCourse.location}
              </p>
            </div>
            <button
              type="button"
              disabled={downloading || loadingCourse}
              onClick={() =>
                void downloadCoursePack(selectedCourse, selectedTee, scorecard)
              }
              className="caddie-btn-primary px-4 text-xs sm:text-sm cursor-pointer"
            >
              {downloading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              Download Offline Course Pack
            </button>
          </div>

          {downloadProgress && (
            <div className="caddie-card-muted p-3 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold">
                <span>{downloadProgress.label}</span>
                <span className="tabular-nums">
                  {downloadProgress.current}/{downloadProgress.total} · $
                  {(downloadProgress.costMicros / 1_000_000).toFixed(3)}
                </span>
              </div>
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/15">
                <div
                  className="h-full transition-all duration-200"
                  style={{
                    backgroundColor: "var(--primary)",
                    width: `${Math.round((downloadProgress.current / Math.max(1, downloadProgress.total)) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}

          {courseError && (
            <p
              className="rounded-lg px-3 py-2 text-xs font-semibold"
              style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger)" }}
            >
              {courseError}
            </p>
          )}

          {loadingCourse ? (
            <div className="flex items-center gap-2 py-4 text-sm font-medium">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading tees &amp; scorecard...
            </div>
          ) : (
            <>
              {tees.length > 0 && (
                <div>
                  <div className="mb-1.5 text-xs font-bold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
                    Tee Sets
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {tees.map((tee) => {
                      const active =
                        selectedTee?.name === tee.name &&
                        selectedTee?.gender === tee.gender;
                      return (
                        <button
                          key={`${tee.name}-${tee.gender ?? "u"}`}
                          type="button"
                          onClick={() => void loadCourseDetails(selectedCourse, tee)}
                          className="rounded-xl border px-3 py-2 text-xs font-bold cursor-pointer"
                          style={{
                            backgroundColor: active
                              ? "var(--primary)"
                              : "var(--surface-muted)",
                            borderColor: active ? "var(--primary)" : "var(--border)",
                            color: active ? "var(--primary-text)" : "var(--text)",
                          }}
                        >
                          {tee.name}
                          {tee.gender ? ` (${tee.gender})` : ""}
                          {tee.totalYards
                            ? ` · ${formatDistance(yardsToMetres(tee.totalYards), unit)}`
                            : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {scorecard.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[460px] text-left text-xs tabular-nums">
                    <thead>
                      <tr
                        className="border-b"
                        style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
                      >
                        <th className="py-1.5 pr-2 font-bold">Hole</th>
                        <th className="py-1.5 pr-2 font-bold">Par</th>
                        <th className="py-1.5 pr-2 font-bold">SI</th>
                        <th className="py-1.5 pr-2 font-bold">
                          Dist ({unit === "m" ? "m" : "yd"})
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {scorecard.map((h) => {
                        const m =
                          h.metres ??
                          (h.yardage !== undefined ? yardsToMetres(h.yardage) : undefined);
                        return (
                          <tr
                            key={h.hole}
                            className="border-b last:border-b-0"
                            style={{ borderColor: "var(--border)" }}
                          >
                            <td className="py-1.5 pr-2 font-bold">{h.hole}</td>
                            <td className="py-1.5 pr-2">{h.par}</td>
                            <td className="py-1.5 pr-2">{h.strokeIndex ?? "—"}</td>
                            <td className="py-1.5 pr-2 font-semibold">
                              {formatShortDistance(m, unit)}
                            </td>
                          </tr>
                        );
                      })}
                      <tr className="font-extrabold" style={{ backgroundColor: "var(--surface-muted)" }}>
                        <td className="py-2 pl-2 pr-2">OUT / IN / TOT</td>
                        <td className="py-2 pr-2">
                          {scorecardTotals.out.par} / {scorecardTotals.inn.par} / {scorecardTotals.total.par}
                        </td>
                        <td className="py-2 pr-2">—</td>
                        <td className="py-2 pr-2">
                          {formatShortDistance(scorecardTotals.out.m, unit)} /{" "}
                          {formatShortDistance(scorecardTotals.inn.m, unit)} /{" "}
                          {formatShortDistance(scorecardTotals.total.m, unit)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </section>
      )}

      {/* Downloaded Offline Course Packs */}
      <section className="caddie-card p-4 space-y-3">
        <h2 className="text-base font-extrabold">Downloaded Offline Packs</h2>
        {coursePacks.length === 0 ? (
          <p className="text-sm" style={{ color: "var(--text-muted)" }}>
            No offline course packs saved yet. Search a course above and tap{" "}
            <strong>Download Course Pack</strong> before heading to the course.
          </p>
        ) : (
          <div className="space-y-2">
            {coursePacks.map((pack) => {
              const isSelected = activePack?.courseId === pack.courseId;
              const greenCount = pack.holes.filter((h) => h.green3d).length;
              const elevCount = pack.holes.filter((h) => h.elevation).length;
              const supportsRealtime = pack.holes.some(
                (h) => h.coverage.green || h.coverage.elevation,
              );
              const nowMs = Date.now();
              const retainedExp =
                pack.retainedExpiresAt ?? pack.downloadedAt + RETAINED_COURSE_TTL_MS;
              const daysLeft = Math.max(
                0,
                Math.ceil((retainedExp - nowMs) / (24 * 60 * 60 * 1000)),
              );
              const realtimeActive = Boolean(
                pack.hasRealtimeOverlays &&
                  pack.realtimeExpiresAt &&
                  pack.realtimeExpiresAt > nowMs,
              );
              return (
                <div
                  key={pack.courseId}
                  className="rounded-xl border p-3 space-y-2"
                  style={{
                    backgroundColor: isSelected ? "var(--surface-muted)" : "var(--bg)",
                    borderColor: isSelected ? "var(--primary)" : "var(--border)",
                  }}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-extrabold">{pack.courseName}</span>
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold"
                          style={{ backgroundColor: "var(--ok-bg)", color: "var(--ok)" }}
                        >
                          <CheckCircle2 className="h-3 w-3" />
                          Offline Ready ✓
                        </span>
                      </div>
                      <div className="mt-0.5 text-xs" style={{ color: "var(--text-muted)" }}>
                        {pack.teeName} · {pack.holesCount} holes · 3D Greens: {greenCount} · LiDAR Elev: {elevCount}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 justify-end">
                      <div
                        className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums"
                        style={{ backgroundColor: "var(--ok-bg)", color: "var(--ok)" }}
                        title="Scorecard & OSM geometry retained up to 12 months per GolfKit Terms §5.6"
                      >
                        <Clock className="h-3 w-3" />
                        {daysLeft > 30 ? "GPS & Card: 12mo" : `GPS: ${daysLeft}d left`}
                      </div>
                      {supportsRealtime && (
                        <div
                          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold tabular-nums"
                          style={{
                            backgroundColor: realtimeActive
                              ? "var(--accent-bg)"
                              : "var(--surface-muted)",
                            color: realtimeActive ? "var(--accent)" : "var(--text-muted)",
                          }}
                        >
                          {realtimeActive
                            ? `3D/Elev: ${formatCountdown(pack.realtimeExpiresAt!)}`
                            : "3D/Elev expired (24h)"}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveCourseId(pack.courseId)}
                      className="caddie-btn-primary px-3 min-h-[38px] text-xs cursor-pointer"
                    >
                      {isSelected ? "Active Pack" : "Set Active"}
                    </button>
                    <Link
                      href="/play"
                      onClick={() => setActiveCourseId(pack.courseId)}
                      className="caddie-btn-secondary px-3 min-h-[38px] text-xs"
                    >
                      <Compass className="h-3.5 w-3.5" />
                      Play GPS
                    </Link>
                    {supportsRealtime && !realtimeActive && (
                      <button
                        type="button"
                        disabled={downloading}
                        onClick={() => void refreshRealtimeOverlays(pack)}
                        className="caddie-btn-secondary px-3 min-h-[38px] text-xs cursor-pointer"
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                        Refresh 3D / Elev
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={downloading}
                      onClick={() => void refreshPack(pack)}
                      className="caddie-btn-secondary px-3 min-h-[38px] text-xs cursor-pointer"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Refresh
                    </button>
                    <button
                      type="button"
                      onClick={() => void clearPack(pack.courseId)}
                      className="caddie-btn-secondary px-3 min-h-[38px] text-xs cursor-pointer"
                      style={{ color: "var(--danger)" }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Clear Cache
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Pre-Game 18-Hole Flyover Preview (100% Offline) */}
      {activePack && previewHole && (
        <section className="caddie-card p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold">
                Pre-Game Flyover: {activePack.courseName}
              </h2>
              <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                Works 100% offline from your 24h course pack.
              </p>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  setActiveHole(
                    activeHole > 1 ? activeHole - 1 : activePack.holesCount,
                  )
                }
                className="caddie-btn-secondary h-10 w-10 min-h-[40px] cursor-pointer"
                aria-label="Previous hole"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <span className="min-w-[78px] text-center text-sm font-extrabold tabular-nums">
                Hole {previewHole.holeNumber}
              </span>
              <button
                type="button"
                onClick={() =>
                  setActiveHole(
                    activeHole < activePack.holesCount ? activeHole + 1 : 1,
                  )
                }
                className="caddie-btn-secondary h-10 w-10 min-h-[40px] cursor-pointer"
                aria-label="Next hole"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {activePack.holes.map((h) => {
              const selected = h.holeNumber === previewHole.holeNumber;
              return (
                <button
                  key={h.holeNumber}
                  type="button"
                  onClick={() => setActiveHole(h.holeNumber)}
                  className="h-9 min-w-[36px] shrink-0 rounded-lg border text-xs font-extrabold tabular-nums cursor-pointer"
                  style={{
                    backgroundColor: selected ? "var(--primary)" : "var(--surface-muted)",
                    borderColor: selected ? "var(--primary)" : "var(--border)",
                    color: selected ? "var(--primary-text)" : "var(--text)",
                  }}
                >
                  {h.holeNumber}
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="caddie-card-muted p-2.5">
              <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Par / SI
              </div>
              <div className="text-lg font-extrabold tabular-nums">
                {previewHole.par} / {previewHole.strokeIndex ?? "—"}
              </div>
            </div>
            <div className="caddie-card-muted p-2.5">
              <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Tee to Green
              </div>
              <div className="text-lg font-extrabold tabular-nums">
                {formatDistance(teeToGreenM, unit)}
              </div>
            </div>
            <div className="caddie-card-muted p-2.5">
              <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Green Slope
              </div>
              <div className="text-lg font-extrabold tabular-nums">
                {previewHole.greenSlope?.overallSlopePct !== undefined
                  ? `${previewHole.greenSlope.overallSlopePct.toFixed(1)}%`
                  : "Manual"}
              </div>
            </div>
            <div className="caddie-card-muted p-2.5">
              <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Elevation Δ
              </div>
              <div className="text-lg font-extrabold tabular-nums">
                {previewHole.elevation?.netChangeM !== undefined
                  ? `${previewHole.elevation.netChangeM >= 0 ? "+" : ""}${previewHole.elevation.netChangeM.toFixed(1)}m`
                  : "—"}
              </div>
            </div>
          </div>

          {holeAverages[previewHole.holeNumber] && (
            <div
              className="rounded-lg px-3 py-2 text-xs font-semibold tabular-nums"
              style={{ backgroundColor: "var(--ok-bg)", color: "var(--ok)" }}
            >
              18Birdies History ({holeAverages[previewHole.holeNumber].count} rd): Avg{" "}
              {holeAverages[previewHole.holeNumber].avgScore}
              {holeAverages[previewHole.holeNumber].avgPutts !== undefined
                ? ` · ${holeAverages[previewHole.holeNumber].avgPutts} putts`
                : ""}
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2">
            <HoleDiagram hole={previewHole} />
            <div className="space-y-2">
              <GreenHeatmap
                grid={previewHole.green3d}
                slope={previewHole.greenSlope}
                ball={{ x: 0.5, y: 0.78 }}
                pin={{ x: 0.5, y: 0.28 }}
                compact
              />
              <div className="grid grid-cols-2 gap-2">
                <Link href="/play" className="caddie-btn-primary text-xs">
                  <Compass className="h-4 w-4" />
                  Open Live GPS
                </Link>
                <Link href="/green" className="caddie-btn-secondary text-xs">
                  <Target className="h-4 w-4" />
                  Read Green
                </Link>
              </div>
            </div>
          </div>

          {previewHoleHazards.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                Hazards from Tee
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {previewHoleHazards.map((hz) => (
                  <div
                    key={hz.id}
                    className="flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold tabular-nums"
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
                      Reach {formatDistance(hz.reachM, unit)} · Carry{" "}
                      {formatDistance(hz.carryM, unit)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      <AttributionFooter
        attributions={activePack?.attributions ?? searchAttributions}
        elevationAttribution={activePack?.elevationAttribution}
        termsVersion={activePack?.termsVersion}
      />
    </div>
  );
}
