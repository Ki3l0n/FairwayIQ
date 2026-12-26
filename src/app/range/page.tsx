"use client";

import { useLiveQuery } from "dexie-react-hooks";
import {
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  Link2,
  Loader2,
  Plus,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useSettings } from "@/components/SettingsContext";
import { getDb } from "@/lib/db";
import { parseLaunchMonitorCsv } from "@/lib/importers/launch-monitors";
import { createSampleTrackManSession } from "@/lib/importers/trackman";
import {
  getClubRowDisplayValues,
  recomputeClubRowDistances,
  screenshotExtractionToSession,
  updateClubRowInUnit,
  type TrackManScreenshotClubRow,
  type TrackManScreenshotExtraction,
} from "@/lib/importers/trackman-screenshot";
import type { MyBagClub, TrackManSession } from "@/lib/types";
import {
  formatDistance,
  formatLateral,
  formatSpeed,
  toDisplayDistance,
  yardsToMetres,
} from "@/lib/units";

async function resizeImageToDataUrl(file: File, maxWidth = 1024): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          throw new Error("Could not initialize image canvas.");
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.85);
        resolve(dataUrl);
      } catch (err) {
        reject(err);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error(`Could not load image ${file.name}.`));
    };
    img.src = url;
  });
}

function RangeContent() {
  const { unit } = useSettings();
  const searchParams = useSearchParams();

  const [tab, setTab] = useState<"screenshot" | "url" | "paste">("screenshot");
  const [reportUrl, setReportUrl] = useState("");
  const [pasteText, setPasteText] = useState("");
  const [csvUnitOverride, setCsvUnitOverride] = useState<"auto" | "yd" | "m">("auto");
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const [screenshotFiles, setScreenshotFiles] = useState<File[]>([]);
  const [screenshotPreviews, setScreenshotPreviews] = useState<string[]>([]);
  const [extraction, setExtraction] = useState<
    (TrackManScreenshotExtraction & { duplicatesRemoved?: number }) | null
  >(null);
  const [reviewSessionName, setReviewSessionName] = useState("");
  const [updateBagStock, setUpdateBagStock] = useState(false);

  const [newClubName, setNewClubName] = useState("");
  const [newClubCarry, setNewClubCarry] = useState("");

  // PWA Web Share Target support (URL shared directly from TrackMan Golf mobile app)
  useEffect(() => {
    const sharedUrl = searchParams.get("sharedUrl") ?? searchParams.get("url");
    const sharedText = searchParams.get("text");
    const candidate =
      sharedUrl ??
      sharedText?.match(/https:\/\/[^\s]+trackman[^\s]*/i)?.[0] ??
      "";
    if (candidate) {
      setTab("url");
      setReportUrl(candidate);
    }
  }, [searchParams]);

  const sessions = useLiveQuery(
    async () => {
      const all = await getDb().trackmanSessions.toArray();
      return all.sort((a, b) => b.importedAt - a.importedAt);
    },
    [],
    [] as TrackManSession[],
  );

  const onCourseShots = useLiveQuery(
    () => getDb().onCourseShots.toArray(),
    [],
    [],
  );

  const bagClubs = useLiveQuery(
    () => getDb().myBagClubs.orderBy("order").toArray(),
    [],
    [] as MyBagClub[],
  );

  const handleImportUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportUrl.trim()) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const res = await fetch("/api/trackman/import-report", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: reportUrl.trim() }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(
          `${json.error ?? "Import failed."} ${json.hint ?? ""}`.trim(),
        );
      }
      const session: TrackManSession = {
        id: `tm_${Date.now()}`,
        name: json.sessionName ?? "TrackMan Shared Report",
        sourceUrl: json.sourceUrl ?? reportUrl.trim(),
        importedAt: Date.now(),
        shots: json.shots ?? [],
      };
      await getDb().trackmanSessions.put(session);
      setImportMsg({
        type: "ok",
        text: `Imported ${session.shots.length} shots from TrackMan report.`,
      });
      setReportUrl("");
    } catch (err) {
      setImportMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Could not import report.",
      });
    } finally {
      setImporting(false);
    }
  };

  const handleImportPaste = async () => {
    if (!pasteText.trim()) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const trimmed = pasteText.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        const res = await fetch("/api/trackman/import-report", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jsonPayload: JSON.parse(trimmed) }),
        });
        const json = await res.json();
        if (!res.ok) {
          throw new Error(json.error ?? "Could not parse JSON data.");
        }
        const session: TrackManSession = {
          id: `tm_${Date.now()}`,
          name: json.sessionName ?? "Launch Monitor Export",
          importedAt: Date.now(),
          shots: json.shots ?? [],
        };
        await getDb().trackmanSessions.put(session);
        setImportMsg({
          type: "ok",
          text: `Imported ${session.shots.length} shots.`,
        });
        setPasteText("");
        return;
      }

      const parsed = parseLaunchMonitorCsv(trimmed, {
        unitOverride: csvUnitOverride,
        fallbackUnit: unit,
      });
      if (parsed.shots.length === 0) {
        throw new Error(
          "No valid shots detected. Ensure headers include Club and Carry/Total Distance.",
        );
      }
      const session: TrackManSession = {
        id: `lm_${Date.now()}`,
        name: `${parsed.source} · ${new Date().toLocaleDateString()}`,
        importedAt: Date.now(),
        shots: parsed.shots,
      };
      await getDb().trackmanSessions.put(session);
      setImportMsg({
        type: "ok",
        text: `Imported ${parsed.shots.length} shots from ${parsed.source} (${parsed.detectedUnit === "yd" ? "yards/mph" : "metres/km/h"}).`,
      });
      setPasteText("");
    } catch (err) {
      setImportMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Invalid CSV/JSON data.",
      });
    } finally {
      setImporting(false);
    }
  };

  const handleUploadLaunchMonitorFiles = async (
    e: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setImporting(true);
    setImportMsg(null);
    try {
      let totalShots = 0;
      const sources = new Set<string>();
      for (const file of files) {
        const text = await file.text();
        const trimmed = text.trim();
        if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
          const res = await fetch("/api/trackman/import-report", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ jsonPayload: JSON.parse(trimmed) }),
          });
          const json = await res.json();
          if (!res.ok) throw new Error(json.error ?? `Failed to parse ${file.name}`);
          const shots = json.shots ?? [];
          if (shots.length > 0) {
            await getDb().trackmanSessions.put({
              id: `lm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: json.sessionName ?? file.name.replace(/\.(json|csv)$/i, ""),
              importedAt: Date.now(),
              shots,
            });
            totalShots += shots.length;
            sources.add("JSON Export");
          }
        } else {
          const parsed = parseLaunchMonitorCsv(trimmed, {
            unitOverride: csvUnitOverride,
            fallbackUnit: unit,
          });
          if (parsed.shots.length > 0) {
            await getDb().trackmanSessions.put({
              id: `lm_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
              name: `${parsed.source} · ${file.name.replace(/\.csv$/i, "")}`,
              importedAt: Date.now(),
              shots: parsed.shots,
            });
            totalShots += parsed.shots.length;
            sources.add(parsed.source);
          }
        }
      }
      if (totalShots === 0) {
        throw new Error("No valid shot rows found in the selected file(s).");
      }
      setImportMsg({
        type: "ok",
        text: `Imported ${totalShots} shot(s) from ${Array.from(sources).join(", ")}.`,
      });
    } catch (err) {
      setImportMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Could not read file(s).",
      });
    } finally {
      setImporting(false);
      e.target.value = "";
    }
  };

  const handleLoadSample = async () => {
    const sample = createSampleTrackManSession();
    await getDb().trackmanSessions.put(sample);
    setImportMsg({
      type: "ok",
      text: `Loaded ${sample.shots.length} sample TrackMan shots with timestamps for instant pairing.`,
    });
  };

  useEffect(() => {
    return () => {
      screenshotPreviews.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [screenshotPreviews]);

  const handleSelectScreenshots = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []).slice(0, 6);
    if (files.length === 0) return;
    screenshotPreviews.forEach((u) => URL.revokeObjectURL(u));
    setScreenshotFiles(files);
    setScreenshotPreviews(files.map((f) => URL.createObjectURL(f)));
    setExtraction(null);
    setImportMsg(null);
    e.target.value = "";
  };

  const handleReadScreenshots = async () => {
    if (screenshotFiles.length === 0) return;
    setImporting(true);
    setImportMsg(null);
    try {
      const dataUrls = await Promise.all(
        screenshotFiles.map((f) => resizeImageToDataUrl(f, 1024)),
      );
      const res = await fetch("/api/trackman/import-screenshot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ images: dataUrls }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(
          `${json.error ?? "Screenshot reading failed."} ${json.hint ?? ""}`.trim(),
        );
      }
      const nextExtraction = json as TrackManScreenshotExtraction & {
        duplicatesRemoved?: number;
        warnings?: string[];
      };
      setExtraction(nextExtraction);
      setReviewSessionName(
        [nextExtraction.facility || "TrackMan Range Session", nextExtraction.date]
          .filter(Boolean)
          .join(" · "),
      );
      const dedupText =
        nextExtraction.duplicatesRemoved && nextExtraction.duplicatesRemoved > 0
          ? ` (${nextExtraction.duplicatesRemoved} overlapping card(s) merged)`
          : "";
      setImportMsg({
        type: "ok",
        text: `Read ${nextExtraction.clubs.length} club(s) from ${screenshotFiles.length} screenshot(s)${dedupText}. Review below and tap Save Range Session.`,
      });
    } catch (err) {
      setImportMsg({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Could not extract data from screenshots.",
        });
    } finally {
      setImporting(false);
    }
  };

  const updateExtractionMetric = (nextMetric: "total" | "carry") => {
    setExtraction((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        metric: nextMetric,
        clubs: prev.clubs.map((c) => recomputeClubRowDistances(c, nextMetric)),
      };
    });
  };

  const updateExtractionRow = (
    id: string,
    patch: Partial<Pick<TrackManScreenshotClubRow, "club" | "shots" | "avgDistance" | "variation">>,
  ) => {
    setExtraction((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        clubs: prev.clubs.map((c) =>
          c.id === id ? updateClubRowInUnit(c, prev.metric, unit, patch) : c,
        ),
      };
    });
  };

  const handleAddExtractionRow = () => {
    setExtraction((prev) => {
      if (!prev) return prev;
      const newRow = recomputeClubRowDistances(
        {
          id: `tm_ocr_manual_${Date.now()}`,
          label: "7 Iron",
          club: "7 Iron",
          shots: 1,
          avgDistance: unit === "yd" ? 160 : 146,
          unit,
          metric: prev.metric,
          avgCarryM: 0,
        },
        prev.metric,
      );
      return { ...prev, clubs: [...prev.clubs, newRow] };
    });
  };

  const handleSaveExtractedSession = async () => {
    if (!extraction || extraction.clubs.length === 0) return;
    const db = getDb();
    const session = screenshotExtractionToSession(extraction, reviewSessionName);
    await db.trackmanSessions.put(session);

    if (updateBagStock) {
      const existingBag = await db.myBagClubs.toArray();
      const byName = new Map(existingBag.map((c) => [c.name.toLowerCase(), c]));
      let nextOrder = existingBag.length + 1;
      for (const row of extraction.clubs) {
        if (row.club === "Putter") continue;
        const found = byName.get(row.club.toLowerCase());
        const carryM = Math.round(row.avgCarryM);
        const totalM = Math.round(row.avgTotalM ?? row.avgCarryM * 1.06);
        if (found) {
          await db.myBagClubs.update(found.id, {
            stockCarryM: carryM,
            stockTotalM: totalM,
          });
        } else {
          await db.myBagClubs.put({
            id: `club_${Date.now()}_${nextOrder}`,
            name: row.club,
            shortName: row.badge || row.club.slice(0, 3).toUpperCase(),
            order: nextOrder++,
            stockCarryM: carryM,
            stockTotalM: totalM,
          });
        }
      }
    }

    setImportMsg({
      type: "ok",
      text: `Saved "${session.name}" (${extraction.clubs.length} clubs, ${session.shots.length} weighted shots)${updateBagStock ? " and updated My Bag stock distances." : "."}`,
    });
    setExtraction(null);
    setScreenshotFiles([]);
    screenshotPreviews.forEach((u) => URL.revokeObjectURL(u));
    setScreenshotPreviews([]);
  };

  const handleAddClub = async () => {
    const name = newClubName.trim();
    const rawCarry = Number.parseFloat(newClubCarry);
    if (!name || !Number.isFinite(rawCarry) || rawCarry <= 0) return;
    const carryM = unit === "yd" ? yardsToMetres(rawCarry) : rawCarry;
    await getDb().myBagClubs.put({
      id: `club_${Date.now()}`,
      name,
      shortName: name.slice(0, 3).toUpperCase(),
      order: bagClubs.length + 1,
      stockCarryM: Math.round(carryM),
      stockTotalM: Math.round(carryM * 1.07),
    });
    setNewClubName("");
    setNewClubCarry("");
  };

  // Aggregate Range vs. On-Course Gap Dashboard per club
  const comparisonRows = useMemo(() => {
    const avg = (nums: number[]) =>
      nums.length > 0 ? nums.reduce((s, v) => s + v, 0) / nums.length : undefined;

    const tmByClub = new Map<string, { carry: number[]; total: number[]; side: number[] }>();
    for (const session of sessions) {
      for (const shot of session.shots) {
        const entry = tmByClub.get(shot.club) ?? { carry: [], total: [], side: [] };
        entry.carry.push(shot.carryM);
        if (shot.totalM !== undefined) entry.total.push(shot.totalM);
        if (shot.sideM !== undefined) entry.side.push(shot.sideM);
        tmByClub.set(shot.club, entry);
      }
    }

    const ocByClub = new Map<
      string,
      { dist: number[]; left: number; center: number; right: number }
    >();
    for (const shot of onCourseShots) {
      if (shot.actualDistanceM === undefined || shot.actualDistanceM <= 5) continue;
      const entry = ocByClub.get(shot.club) ?? { dist: [], left: 0, center: 0, right: 0 };
      entry.dist.push(shot.actualDistanceM);
      if (shot.missDirection === "left") entry.left++;
      else if (shot.missDirection === "right") entry.right++;
      else entry.center++;
      ocByClub.set(shot.club, entry);
    }

    const knownClubs = new Set(bagClubs.map((c) => c.name));
    const extraClubs: MyBagClub[] = [];
    const seenExtra = new Set<string>();
    for (const clubName of [...tmByClub.keys(), ...ocByClub.keys()]) {
      if (clubName !== "Putter" && !knownClubs.has(clubName) && !seenExtra.has(clubName)) {
        seenExtra.add(clubName);
        extraClubs.push({
          id: `extra_${clubName}`,
          name: clubName,
          shortName: clubName.slice(0, 3).toUpperCase(),
          order: 100 + extraClubs.length,
          stockCarryM: 0,
          stockTotalM: 0,
        });
      }
    }

    return [...bagClubs, ...extraClubs]
      .filter((c) => c.name !== "Putter")
      .map((club) => {
        const tm = tmByClub.get(club.name);
        const oc = ocByClub.get(club.name);
        const tmCarryM = tm ? avg(tm.carry) : undefined;
        const tmTotalM = tm ? avg(tm.total) : undefined;
        const tmSideM = tm ? avg(tm.side) : undefined;
        const ocAvgM = oc ? avg(oc.dist) : undefined;
        const ocCount = oc?.dist.length ?? 0;
        const gapM =
          tmCarryM !== undefined && ocAvgM !== undefined
            ? ocAvgM - tmCarryM
            : undefined;
        return {
          club,
          tmCarryM,
          tmTotalM,
          tmSideM,
          tmCount: tm?.carry.length ?? 0,
          ocAvgM,
          ocCount,
          ocMiss: oc
            ? `L${Math.round((oc.left / Math.max(1, ocCount)) * 100)} / C${Math.round((oc.center / Math.max(1, ocCount)) * 100)} / R${Math.round((oc.right / Math.max(1, ocCount)) * 100)}`
            : "—",
          gapM,
        };
      });
  }, [bagClubs, sessions, onCourseShots]);

  return (
    <div className="space-y-4">
      {/* TrackMan Importer */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              TrackMan Range &amp; Gap Dashboard
            </h1>
            <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              Import TrackMan shared report links (or TPS CSV/JSON) and compare against real GPS shots.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleLoadSample()}
            className="caddie-btn-secondary px-3 text-xs cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Load Sample Session
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
          <button
            type="button"
            onClick={() => setTab("screenshot")}
            className="caddie-btn-secondary px-2 text-xs cursor-pointer"
            style={{
              backgroundColor: tab === "screenshot" ? "var(--primary)" : "var(--surface-muted)",
              color: tab === "screenshot" ? "var(--primary-text)" : "var(--text)",
            }}
          >
            <Camera className="h-4 w-4 shrink-0" />
            <span>Screenshots</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("url")}
            className="caddie-btn-secondary px-2 text-xs cursor-pointer"
            style={{
              backgroundColor: tab === "url" ? "var(--primary)" : "var(--surface-muted)",
              color: tab === "url" ? "var(--primary-text)" : "var(--text)",
            }}
          >
            <Link2 className="h-4 w-4 shrink-0" />
            <span>Share URL</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("paste")}
            className="caddie-btn-secondary px-2 text-xs cursor-pointer"
            style={{
              backgroundColor: tab === "paste" ? "var(--primary)" : "var(--surface-muted)",
              color: tab === "paste" ? "var(--primary-text)" : "var(--text)",
            }}
          >
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
            <span>Garmin / CSV</span>
          </button>
        </div>

        {tab === "screenshot" ? (
          <div className="space-y-3">
            <label
              className="flex min-h-[104px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center"
              style={{
                backgroundColor: "var(--surface-muted)",
                borderColor: "var(--border)",
              }}
            >
              <Camera className="mb-1.5 h-6 w-6" style={{ color: "var(--primary)" }} />
              <span className="text-sm font-extrabold">
                {screenshotFiles.length > 0
                  ? `${screenshotFiles.length} screenshot(s) selected`
                  : "Upload TrackMan Range Screenshots"}
              </span>
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                Select up to 6 scrolled screenshots — overlapping clubs are merged automatically
              </span>
              <input
                type="file"
                accept="image/*"
                multiple
                onChange={handleSelectScreenshots}
                className="hidden"
              />
            </label>

            {screenshotPreviews.length > 0 && (
              <div className="flex items-center gap-2 overflow-x-auto pb-1">
                {screenshotPreviews.map((src, i) => (
                  <img
                    key={src}
                    src={src}
                    alt={`TrackMan screenshot ${i + 1}`}
                    className="h-24 w-auto shrink-0 rounded-lg border object-cover"
                    style={{ borderColor: "var(--border)" }}
                  />
                ))}
              </div>
            )}

            <button
              type="button"
              disabled={importing || screenshotFiles.length === 0}
              onClick={() => void handleReadScreenshots()}
              className="caddie-btn-primary w-full text-sm cursor-pointer"
            >
              {importing ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Reading Screenshots with Workers AI...
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  Read {screenshotFiles.length > 0 ? `${screenshotFiles.length} ` : ""}Screenshot{screenshotFiles.length === 1 ? "" : "s"}
                </>
              )}
            </button>

            {extraction && (
              <div
                className="rounded-xl border p-3 space-y-3"
                style={{
                  backgroundColor: "var(--bg)",
                  borderColor: "var(--primary)",
                }}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-sm font-extrabold">Review Extracted Clubs</div>
                  <div className="flex items-center gap-1 rounded-lg border p-0.5 text-[11px] font-bold" style={{ borderColor: "var(--border)" }}>
                    <button
                      type="button"
                      onClick={() => updateExtractionMetric("total")}
                      className="rounded px-2 py-1 cursor-pointer"
                      style={{
                        backgroundColor: extraction.metric === "total" ? "var(--primary)" : "transparent",
                        color: extraction.metric === "total" ? "var(--primary-text)" : "var(--text)",
                      }}
                    >
                      Source: Total
                    </button>
                    <button
                      type="button"
                      onClick={() => updateExtractionMetric("carry")}
                      className="rounded px-2 py-1 cursor-pointer"
                      style={{
                        backgroundColor: extraction.metric === "carry" ? "var(--primary)" : "transparent",
                        color: extraction.metric === "carry" ? "var(--primary-text)" : "var(--text)",
                      }}
                    >
                      Source: Carry
                    </button>
                  </div>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 text-xs">
                  <label className="space-y-1 font-bold">
                    <span style={{ color: "var(--text-muted)" }}>Session Name</span>
                    <input
                      type="text"
                      value={reviewSessionName}
                      onChange={(e) => setReviewSessionName(e.target.value)}
                      className="h-9 w-full rounded-lg border px-2.5 font-semibold"
                      style={{
                        backgroundColor: "var(--surface)",
                        borderColor: "var(--border)",
                        color: "var(--text)",
                      }}
                    />
                  </label>
                  <label className="space-y-1 font-bold">
                    <span style={{ color: "var(--text-muted)" }}>Date</span>
                    <input
                      type="text"
                      value={extraction.date ?? ""}
                      onChange={(e) =>
                        setExtraction((prev) =>
                          prev ? { ...prev, date: e.target.value } : prev,
                        )
                      }
                      className="h-9 w-full rounded-lg border px-2.5 font-semibold"
                      style={{
                        backgroundColor: "var(--surface)",
                        borderColor: "var(--border)",
                        color: "var(--text)",
                      }}
                    />
                  </label>
                </div>

                <div className="overflow-x-auto">
                  <table className="w-full min-w-[540px] text-left text-xs tabular-nums">
                    <thead>
                      <tr className="border-b" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>
                        <th className="py-1.5 pr-2 font-bold">Club</th>
                        <th className="py-1.5 pr-2 font-bold">Shots</th>
                        <th className="py-1.5 pr-2 font-bold">
                          {extraction.metric === "total" ? "Total" : "Carry"} ({unit})
                        </th>
                        {extraction.metric === "total" && (
                          <th className="py-1.5 pr-2 font-bold">Est. Carry ({unit})</th>
                        )}
                        <th className="py-1.5 pr-2 font-bold">Var ± ({unit})</th>
                        <th className="py-1.5 font-bold"></th>
                      </tr>
                    </thead>
                    <tbody>
                      {extraction.clubs.map((row) => {
                        const display = getClubRowDisplayValues(row, unit);
                        return (
                          <tr key={row.id} className="border-b last:border-b-0" style={{ borderColor: "var(--border)" }}>
                            <td className="py-1.5 pr-2">
                              <input
                                type="text"
                                value={row.club}
                                onChange={(e) =>
                                  updateExtractionRow(row.id, { club: e.target.value })
                                }
                                className="h-8 w-28 rounded border px-1.5 font-bold"
                                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
                              />
                              {row.label && row.label !== row.club && (
                                <div className="text-[10px] opacity-65">{row.label}</div>
                              )}
                            </td>
                            <td className="py-1.5 pr-2">
                              <input
                                type="number"
                                min={1}
                                value={row.shots}
                                onChange={(e) =>
                                  updateExtractionRow(row.id, {
                                    shots: Math.max(1, Number.parseInt(e.target.value, 10) || 1),
                                  })
                                }
                                className="h-8 w-14 rounded border px-1.5 font-bold"
                                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
                              />
                            </td>
                            <td className="py-1.5 pr-2">
                              <input
                                type="number"
                                step="0.1"
                                value={display.avgDistance > 0 ? display.avgDistance : ""}
                                onChange={(e) =>
                                  updateExtractionRow(row.id, {
                                    avgDistance: e.target.value
                                      ? Number.parseFloat(e.target.value) || 0
                                      : 0,
                                  })
                                }
                                className="h-8 w-20 rounded border px-1.5 font-bold"
                                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
                              />
                            </td>
                            {extraction.metric === "total" && (
                              <td className="py-1.5 pr-2 font-bold" style={{ color: "var(--primary)" }}>
                                {formatDistance(row.avgCarryM, unit)}
                              </td>
                            )}
                            <td className="py-1.5 pr-2">
                              <input
                                type="number"
                                step="0.1"
                                value={display.variation ?? ""}
                                onChange={(e) =>
                                  updateExtractionRow(row.id, {
                                    variation: e.target.value
                                      ? Number.parseFloat(e.target.value)
                                      : undefined,
                                  })
                                }
                                className="h-8 w-16 rounded border px-1.5"
                                style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
                              />
                            </td>
                            <td className="py-1.5 text-right">
                              <button
                                type="button"
                                onClick={() =>
                                  setExtraction((prev) =>
                                    prev
                                      ? {
                                          ...prev,
                                          clubs: prev.clubs.filter((c) => c.id !== row.id),
                                        }
                                      : prev,
                                  )
                                }
                                className="rounded p-1 cursor-pointer"
                                style={{ color: "var(--danger)" }}
                                aria-label="Remove club row"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {(extraction.metric === "total" || extraction.unit !== unit) && (
                  <div className="space-y-1 text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {extraction.unit !== unit && (
                      <p>
                        Converted from screenshot ({extraction.unit === "yd" ? "yds" : "m"}) to{" "}
                        <strong>{unit === "m" ? "Metres (m)" : "Yards (yd)"}</strong> to match your app setting.
                      </p>
                    )}
                    {extraction.metric === "total" && (
                      <p>
                        Your screenshot shows <strong>Total</strong> distance — FairwayIQ estimated carry using club-specific roll factors (editable above). Switch to <strong>Source: Carry</strong> if your screenshot shows Carry.
                      </p>
                    )}
                  </div>
                )}

                <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={updateBagStock}
                    onChange={(e) => setUpdateBagStock(e.target.checked)}
                  />
                  Also update My Bag stock carry distances from this session
                </label>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleSaveExtractedSession()}
                    className="caddie-btn-primary px-4 text-xs cursor-pointer"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Save Range Session
                  </button>
                  <button
                    type="button"
                    onClick={handleAddExtractionRow}
                    className="caddie-btn-secondary px-3 min-h-[44px] text-xs cursor-pointer"
                  >
                    <Plus className="h-4 w-4" />
                    Add Row
                  </button>
                  <button
                    type="button"
                    onClick={() => setExtraction(null)}
                    className="caddie-btn-secondary px-3 min-h-[44px] text-xs cursor-pointer"
                  >
                    Discard
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : tab === "url" ? (
          <form onSubmit={handleImportUrl} className="flex gap-2">
            <input
              type="url"
              value={reportUrl}
              onChange={(e) => setReportUrl(e.target.value)}
              placeholder="https://portal.trackmangolf.com/player/activities/..."
              className="h-12 flex-1 rounded-xl border px-3 text-sm font-medium outline-none"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            />
            <button
              type="submit"
              disabled={importing || !reportUrl.trim()}
              className="caddie-btn-primary px-4 text-sm cursor-pointer"
            >
              {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : "Import"}
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <label
              className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-4 text-center"
              style={{
                backgroundColor: "var(--surface-muted)",
                borderColor: "var(--border)",
              }}
            >
              <FileSpreadsheet className="h-5 w-5" style={{ color: "var(--primary)" }} />
              <span className="text-sm font-extrabold">
                Upload Launch Monitor CSV / JSON
              </span>
              <span className="text-xs" style={{ color: "var(--text-muted)" }}>
                Auto-detects Garmin Approach R10, Rapsodo MLM2PRO, FlightScope Mevo+, Foresight/SkyTrak &amp; TrackMan
              </span>
              <input
                type="file"
                accept=".csv,.txt,.json,text/csv,application/json"
                multiple
                onChange={(e) => void handleUploadLaunchMonitorFiles(e)}
                className="hidden"
              />
            </label>

            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-bold" style={{ color: "var(--text-muted)" }}>
                Export Units (if CSV omits headers)
              </span>
              <select
                value={csvUnitOverride}
                onChange={(e) =>
                  setCsvUnitOverride(e.target.value as "auto" | "yd" | "m")
                }
                className="h-9 rounded-lg border px-2 font-bold"
                style={{
                  backgroundColor: "var(--bg)",
                  borderColor: "var(--border)",
                  color: "var(--text)",
                }}
              >
                <option value="auto">Auto-detect</option>
                <option value="yd">Yards &amp; mph</option>
                <option value="m">Metres &amp; km/h</option>
              </select>
            </div>

            <textarea
              rows={4}
              value={pasteText}
              onChange={(e) => setPasteText(e.target.value)}
              placeholder="Or paste CSV (comma, semicolon, or tab separated) / JSON from Garmin R10, Rapsodo, Mevo+, SkyTrak, or TrackMan..."
              className="w-full rounded-xl border p-3 text-xs font-mono outline-none"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            />
            <button
              type="button"
              disabled={importing || !pasteText.trim()}
              onClick={() => void handleImportPaste()}
              className="caddie-btn-primary px-4 text-xs cursor-pointer"
            >
              {importing ? <Loader2 className="h-4 w-4 animate-spin" /> : "Parse & Save Session"}
            </button>

            <details
              className="rounded-xl border p-3 text-xs"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
            >
              <summary className="cursor-pointer font-extrabold">
                How to export from Garmin R10, Rapsodo, Mevo+ &amp; TrackMan
              </summary>
              <ul className="mt-2 list-disc space-y-1 pl-4" style={{ color: "var(--text-muted)" }}>
                <li><strong>Garmin Approach R10:</strong> Open Garmin Golf app → Driving Range session → ⋯ → <em>Export to CSV</em>. European semicolon CSVs are supported automatically.</li>
                <li><strong>Rapsodo MLM2PRO:</strong> Export session CSV via R-Cloud web portal and upload directly above.</li>
                <li><strong>FlightScope Mevo+ / FS Golf:</strong> Export session CSV from FS Golf or MyFlightScope.</li>
                <li><strong>Foresight / SkyTrak:</strong> Export shot table CSV from FSX / SkyTrak app and drop it here.</li>
              </ul>
            </details>
          </div>
        )}

        {importMsg && (
          <div
            className="rounded-lg px-3 py-2 text-xs font-semibold"
            style={{
              backgroundColor:
                importMsg.type === "ok" ? "var(--ok-bg)" : "var(--danger-bg)",
              color: importMsg.type === "ok" ? "var(--ok)" : "var(--danger)",
            }}
          >
            {importMsg.text}
          </div>
        )}
      </section>

      {/* Range vs On-Course Gap Dashboard */}
      <section className="caddie-card p-4 space-y-3">
        <h2 className="text-base font-extrabold">
          Range vs. On-Course Club Gapping ({unit === "m" ? "Metres" : "Yards"})
        </h2>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[600px] text-left text-xs tabular-nums">
            <thead>
              <tr
                className="border-b"
                style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
              >
                <th className="py-2 pr-2 font-bold">Club</th>
                <th className="py-2 pr-2 font-bold">Stock</th>
                <th className="py-2 pr-2 font-bold">TM Carry (n)</th>
                <th className="py-2 pr-2 font-bold">TM Side</th>
                <th className="py-2 pr-2 font-bold">On-Course (n)</th>
                <th className="py-2 pr-2 font-bold">Gap</th>
                <th className="py-2 font-bold">Miss L/C/R</th>
              </tr>
            </thead>
            <tbody>
              {comparisonRows.map((row) => (
                <tr
                  key={row.club.id}
                  className="border-b last:border-b-0"
                  style={{ borderColor: "var(--border)" }}
                >
                  <td className="py-2 pr-2 font-extrabold">{row.club.name}</td>
                  <td className="py-2 pr-2">{formatDistance(row.club.stockCarryM, unit)}</td>
                  <td className="py-2 pr-2 font-bold">
                    {row.tmCarryM !== undefined
                      ? `${formatDistance(row.tmCarryM, unit)} (${row.tmCount})`
                      : "—"}
                  </td>
                  <td className="py-2 pr-2">{formatLateral(row.tmSideM, unit)}</td>
                  <td className="py-2 pr-2 font-bold">
                    {row.ocAvgM !== undefined
                      ? `${formatDistance(row.ocAvgM, unit)} (${row.ocCount})`
                      : "—"}
                  </td>
                  <td
                    className="py-2 pr-2 font-extrabold"
                    style={{
                      color:
                        row.gapM === undefined
                          ? "var(--text-muted)"
                          : row.gapM >= 0
                            ? "var(--ok)"
                            : "var(--accent)",
                    }}
                  >
                    {row.gapM !== undefined
                      ? `${row.gapM >= 0 ? "+" : ""}${Math.round(toDisplayDistance(row.gapM, unit))}${unit}`
                      : "—"}
                  </td>
                  <td className="py-2">{row.ocMiss}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap gap-2 pt-2">
          <input
            type="text"
            value={newClubName}
            onChange={(e) => setNewClubName(e.target.value)}
            placeholder="Add club (e.g. 2 Iron)"
            className="h-10 rounded-lg border px-3 text-xs font-semibold"
            style={{
              backgroundColor: "var(--bg)",
              borderColor: "var(--border)",
              color: "var(--text)",
            }}
          />
          <input
            type="number"
            value={newClubCarry}
            onChange={(e) => setNewClubCarry(e.target.value)}
            placeholder={`Carry (${unit})`}
            className="h-10 w-28 rounded-lg border px-3 text-xs font-semibold tabular-nums"
            style={{
              backgroundColor: "var(--bg)",
              borderColor: "var(--border)",
              color: "var(--text)",
            }}
          />
          <button
            type="button"
            onClick={() => void handleAddClub()}
            className="caddie-btn-secondary px-3 min-h-[40px] text-xs cursor-pointer"
          >
            <Plus className="h-4 w-4" />
            Add Club
          </button>
        </div>

        <Link
          href="/fitting"
          className="flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-bold hover:opacity-85"
          style={{
            backgroundColor: "var(--bg)",
            borderColor: "var(--primary)",
            color: "var(--text)",
          }}
        >
          <span>
            Ready to optimize your bag? Open{" "}
            <span style={{ color: "var(--primary)" }}>Club Fitting Lab (Beta)</span>
          </span>
          <span aria-hidden="true" style={{ color: "var(--primary)" }}>→</span>
        </Link>
      </section>

      {/* Imported TrackMan Sessions */}
      <section className="caddie-card p-4 space-y-3">
        <h2 className="text-base font-extrabold">Imported TrackMan Sessions</h2>
        {sessions.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            No TrackMan sessions imported yet. Paste a link, CSV/JSON, or click{" "}
            <strong>Load Sample Session</strong> above.
          </p>
        ) : (
          <div className="space-y-2.5">
            {sessions.map((session) => (
              <details
                key={session.id}
                className="rounded-xl border p-3"
                style={{ borderColor: "var(--border)" }}
              >
                <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm font-bold">
                  <span>
                    {session.name} ({session.shots.length} shots)
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      void getDb().trackmanSessions.delete(session.id);
                    }}
                    className="rounded p-1.5 cursor-pointer"
                    style={{ color: "var(--danger)" }}
                    aria-label="Delete session"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </summary>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-[11px] tabular-nums">
                    <thead>
                      <tr className="border-b" style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}>
                        <th className="py-1 pr-2">Time</th>
                        <th className="py-1 pr-2">Club</th>
                        <th className="py-1 pr-2">Carry</th>
                        <th className="py-1 pr-2">Total</th>
                        <th className="py-1 pr-2">Side</th>
                        <th className="py-1 pr-2">Ball Spd</th>
                        <th className="py-1 pr-2">Path / Face</th>
                        <th className="py-1">Spin</th>
                      </tr>
                    </thead>
                    <tbody>
                      {session.shots.map((shot) => (
                        <tr key={shot.id} className="border-b last:border-b-0" style={{ borderColor: "var(--border)" }}>
                          <td className="py-1 pr-2">{new Date(shot.timestamp).toLocaleTimeString()}</td>
                          <td className="py-1 pr-2 font-bold">{shot.club}</td>
                          <td className="py-1 pr-2">{formatDistance(shot.carryM, unit)}</td>
                          <td className="py-1 pr-2">{formatDistance(shot.totalM, unit)}</td>
                          <td className="py-1 pr-2">{formatLateral(shot.sideM, unit)}</td>
                          <td className="py-1 pr-2">{formatSpeed(shot.ballSpeedMps, unit)}</td>
                          <td className="py-1 pr-2">
                            {shot.clubPathDeg?.toFixed(1) ?? "—"}° / {shot.faceAngleDeg?.toFixed(1) ?? "—"}°
                          </td>
                          <td className="py-1">{shot.spinRateRpm ? `${Math.round(shot.spinRateRpm)}` : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </details>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function RangePage() {
  return (
    <Suspense fallback={<div className="caddie-card p-6 text-sm">Loading Range Dashboard...</div>}>
      <RangeContent />
    </Suspense>
  );
}
