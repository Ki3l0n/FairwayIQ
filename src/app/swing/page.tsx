"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  Activity,
  Clock,
  Loader2,
  Trash2,
  Upload,
  Video,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSettings } from "@/components/SettingsContext";
import { getSwingPricingEstimate } from "@/lib/course-cache";
import { getDb } from "@/lib/db";
import { golfKitFetch } from "@/lib/golfkit-client-auth";
import {
  extractVideoTimestamp,
  matchVideoToTrackMan,
} from "@/lib/timestamp-sync";
import type {
  SwingAnalysisRecord,
  SwingFrameImage,
  TrackManShot,
} from "@/lib/types";
import { formatDistance, formatLateral, formatSpeed } from "@/lib/units";

function extractFrames(raw: unknown): SwingFrameImage[] {
  if (!raw || typeof raw !== "object") return [];
  const obj = raw as Record<string, unknown>;
  const list =
    (Array.isArray(obj.keyFrameImages) && obj.keyFrameImages) ||
    (Array.isArray(obj.frames) && obj.frames) ||
    [];

  return list
    .map((item, idx) => {
      if (!item || typeof item !== "object") return null;
      const f = item as Record<string, unknown>;
      const dataUrl =
        (typeof f.imageDataUrl === "string" && f.imageDataUrl) ||
        (typeof f.dataUrl === "string" && f.dataUrl) ||
        (typeof f.base64 === "string" &&
          `data:${typeof f.mimeType === "string" ? f.mimeType : "image/jpeg"};base64,${f.base64}`) ||
        (typeof f.image === "string" && f.image.startsWith("data:") && f.image) ||
        "";
      if (!dataUrl) return null;
      const frame: SwingFrameImage = {
        phase: String(f.phase ?? f.label ?? `Frame ${idx + 1}`),
        timeSec:
          typeof f.timeSec === "number"
            ? f.timeSec
            : typeof f.time === "number"
              ? f.time
              : undefined,
        imageDataUrl: dataUrl,
      };
      return frame;
    })
    .filter((x): x is SwingFrameImage => x !== null);
}

export default function SwingPage() {
  const { unit, golfKitReady, openSetupModal } = useSettings();

  const [videoFile, setVideoFile] = useState<File | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoTimestampMs, setVideoTimestampMs] = useState<number | null>(null);
  const [timestampSource, setTimestampSource] = useState<string>("");
  const [clockOffsetSec, setClockOffsetSec] = useState<number>(0);
  const [windowSec, setWindowSec] = useState<number>(15);
  const [manualShotId, setManualShotId] = useState<string>("");

  const [club, setClub] = useState("7 Iron");
  const [handedness, setHandedness] = useState<"right" | "left">("right");
  const [view, setView] = useState<"down_the_line" | "face_on">("down_the_line");
  const [includeShotTracer, setIncludeShotTracer] = useState(false);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const pricing = useMemo(
    () => getSwingPricingEstimate(includeShotTracer && view === "down_the_line"),
    [includeShotTracer, view],
  );

  const [analyzing, setAnalyzing] = useState(false);
  const [pipelineStage, setPipelineStage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeReport, setActiveReport] = useState<SwingAnalysisRecord | null>(null);

  const trackmanSessions = useLiveQuery(
    () => getDb().trackmanSessions.toArray(),
    [],
    [],
  );

  const savedAnalyses = useLiveQuery(
    async () => {
      const all = await getDb().swingAnalyses.toArray();
      return all.sort((a, b) => b.createdAt - a.createdAt);
    },
    [],
    [] as SwingAnalysisRecord[],
  );

  const allTrackManShots = useMemo(() => {
    const out: TrackManShot[] = [];
    for (const s of trackmanSessions) {
      for (const shot of s.shots) out.push(shot);
    }
    return out.sort((a, b) => b.timestamp - a.timestamp);
  }, [trackmanSessions]);

  const matchCandidates = useMemo(() => {
    if (!videoTimestampMs || allTrackManShots.length === 0) return [];
    return matchVideoToTrackMan(
      videoTimestampMs,
      clockOffsetSec,
      allTrackManShots,
      windowSec,
    );
  }, [videoTimestampMs, clockOffsetSec, allTrackManShots, windowSec]);

  const pairedShot = useMemo(() => {
    if (manualShotId) {
      return allTrackManShots.find((s) => s.id === manualShotId) ?? null;
    }
    return matchCandidates[0]?.shot ?? null;
  }, [manualShotId, allTrackManShots, matchCandidates]);

  useEffect(() => {
    if (pairedShot) {
      setClub(pairedShot.club);
    }
  }, [pairedShot?.id]);

  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  const handleVideoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    setVideoFile(file);
    setVideoUrl(URL.createObjectURL(file));
    setManualShotId("");
    setError(null);
    const info = await extractVideoTimestamp(file);
    setVideoTimestampMs(info.timestampMs);
    setTimestampSource(
      info.source === "mp4_mvhd" ? "MP4 creation metadata" : "file.lastModified",
    );
  };

  const runSwingAnalysis = async () => {
    if (!videoFile || !consentConfirmed) return;
    setAnalyzing(true);
    setError(null);
    setPipelineStage("1/4 Creating GolfKit swing analysis job...");

    try {
      const contentType =
        videoFile.type === "video/quicktime" ||
        videoFile.type === "video/webm" ||
        videoFile.type === "video/mp4"
          ? videoFile.type
          : "video/mp4";

      const startRes = await golfKitFetch("/api/golf/swing/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          consentConfirmed: true,
          contentType,
          sizeBytes: videoFile.size,
          club,
          handedness,
          view,
          autoSubmit: true,
        }),
      });
      const startJson = await startRes.json();
      if (!startRes.ok) {
        throw new Error(startJson?.error?.message ?? "Could not start analysis.");
      }

      const jobId = String(startJson.jobId ?? "");
      const uploadUrl = startJson.upload?.url as string | undefined;
      if (!jobId || !uploadUrl) {
        throw new Error("GolfKit did not return a signed upload URL.");
      }

      // 2. Direct PUT to signed URL
      setPipelineStage("2/4 Uploading swing video securely...");
      const putRes = await fetch(uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": contentType },
        body: videoFile,
      });
      if (!putRes.ok) {
        throw new Error(`Video upload failed (HTTP ${putRes.status}).`);
      }

      // 3. Poll status until ready (max ~8 attempts)
      setPipelineStage("3/4 Analyzing 3D swing mechanics (polling GolfKit)...");
      let ready = false;
      for (let attempt = 0; attempt < 10; attempt++) {
        const statusRes = await golfKitFetch("/api/golf/swing/status", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ jobId }),
        });
        const statusJson = await statusRes.json();
        if (!statusRes.ok) {
          throw new Error(statusJson?.error?.message ?? "Status check failed.");
        }
        const state = String(statusJson.status?.status ?? statusJson.status?.state ?? "").toLowerCase();
        if (state === "ready" || state === "completed" || state === "done") {
          ready = true;
          break;
        }
        if (state === "failed" || state === "rejected" || state === "error") {
          throw new Error(
            statusJson.status?.reason ??
              statusJson.status?.message ??
              "Swing analysis could not process this clip.",
          );
        }
        setPipelineStage(`3/4 Processing swing (${state || "running"}, check ${attempt + 1})...`);
      }

      if (!ready) {
        throw new Error("Analysis is still processing. Try again in a moment.");
      }

      // 4. Fetch score, findings, coaching, frames, metrics (+ optional shot tracer)
      setPipelineStage("4/4 Fetching Swing Score, key frames & drills...");
      const resultsRes = await golfKitFetch("/api/golf/swing/results", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jobId,
          includeShotTracer: includeShotTracer && view === "down_the_line",
        }),
      });
      const resultsJson = await resultsRes.json();
      if (!resultsRes.ok) {
        throw new Error(resultsJson?.error?.message ?? "Failed to fetch results.");
      }

      const record: SwingAnalysisRecord = {
        id: `swing_${Date.now()}`,
        jobId,
        createdAt: Date.now(),
        videoName: videoFile.name,
        videoTimestamp: videoTimestampMs ?? Date.now(),
        clockOffsetSec,
        club,
        handedness,
        view,
        pairedTrackManShot: pairedShot ?? undefined,
        score: resultsJson.score,
        findings: resultsJson.findings,
        coaching: resultsJson.coaching,
        frames: extractFrames(resultsJson.frames),
        metrics: resultsJson.metrics,
        shotTracer: resultsJson.shotTracer,
        status: "ready",
      };

      await getDb().swingAnalyses.put(record);
      setActiveReport(record);
      setPipelineStage(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Swing analysis failed.");
      setPipelineStage(null);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleDeleteAnalysis = async (record: SwingAnalysisRecord) => {
    if (record.jobId && !record.deletedFromGolfKit) {
      await golfKitFetch("/api/golf/swing/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jobId: record.jobId }),
      }).catch(() => null);
    }
    await getDb().swingAnalyses.delete(record.id);
    if (activeReport?.id === record.id) setActiveReport(null);
  };

  return (
    <div className="space-y-4">
      <section className="caddie-card p-4 space-y-3">
        {!golfKitReady && (
          <div
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs"
            style={{
              backgroundColor: "var(--accent-bg)",
              borderColor: "var(--accent)",
              color: "var(--accent)",
            }}
          >
            <span className="font-bold">
              Connect your own GolfKit account to run AI swing video analysis.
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
        <div>
          <h1 className="text-xl font-extrabold tracking-tight">
            Swing Video Analyzer &amp; TrackMan Sync
          </h1>
          <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
            Pair phone swing video with TrackMan timestamps and analyze 3D mechanics via GolfKit.
          </p>
        </div>

        {/* Video Upload Input */}
        <label
          className="flex min-h-[108px] cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed p-4 text-center"
          style={{
            backgroundColor: "var(--surface-muted)",
            borderColor: "var(--border)",
          }}
        >
          <Video className="mb-1.5 h-7 w-7" style={{ color: "var(--primary)" }} />
          <span className="text-sm font-extrabold">
            {videoFile ? videoFile.name : "Select Phone Swing Video (.mp4 / .mov / .webm)"}
          </span>
          <span className="text-xs" style={{ color: "var(--text-muted)" }}>
            Trim to 1 swing for best accuracy
          </span>
          <input
            type="file"
            accept="video/*"
            onChange={(e) => void handleVideoPick(e)}
            className="hidden"
          />
        </label>

        {videoUrl && (
          <video
            src={videoUrl}
            controls
            playsInline
            className="max-h-72 w-full rounded-xl bg-black"
          />
        )}

        {/* Timestamp Extraction & Manual Clock Offset */}
        {videoTimestampMs !== null && (
          <div className="caddie-card-muted p-3 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 font-bold">
                <Clock className="h-4 w-4" style={{ color: "var(--primary)" }} />
                <span>
                  Clip Time:{" "}
                  {new Date(videoTimestampMs + clockOffsetSec * 1000).toLocaleString()}
                </span>
              </div>
              <span className="opacity-75">Source: {timestampSource}</span>
            </div>

            <div className="grid gap-2 sm:grid-cols-2">
              <div className="space-y-1">
                <div className="flex items-center justify-between font-bold">
                  <span>Phone Clock Offset</span>
                  <span className="tabular-nums">
                    {clockOffsetSec >= 0 ? "+" : ""}
                    {clockOffsetSec}s
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setClockOffsetSec((v) => v - 5)}
                    className="rounded border px-2 py-1 font-bold cursor-pointer"
                    style={{ borderColor: "var(--border)" }}
                  >
                    -5s
                  </button>
                  <input
                    type="range"
                    min={-60}
                    max={60}
                    value={clockOffsetSec}
                    onChange={(e) => setClockOffsetSec(Number(e.target.value))}
                    className="flex-1"
                  />
                  <button
                    type="button"
                    onClick={() => setClockOffsetSec((v) => v + 5)}
                    className="rounded border px-2 py-1 font-bold cursor-pointer"
                    style={{ borderColor: "var(--border)" }}
                  >
                    +5s
                  </button>
                </div>
              </div>

              <label className="space-y-1 font-bold">
                <span>Match Window (± seconds)</span>
                <input
                  type="number"
                  min={5}
                  max={180}
                  value={windowSec}
                  onChange={(e) => setWindowSec(Math.max(5, Number(e.target.value) || 15))}
                  className="h-9 w-full rounded-lg border px-2 tabular-nums"
                  style={{
                    backgroundColor: "var(--bg)",
                    borderColor: "var(--border)",
                    color: "var(--text)",
                  }}
                />
              </label>
            </div>
          </div>
        )}

        {/* TrackMan Shot Pairing Card */}
        <div className="rounded-xl border p-3 space-y-2.5" style={{ borderColor: "var(--border)" }}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wide" style={{ color: "var(--text-muted)" }}>
              Paired TrackMan Shot Telemetry
            </h2>
            {allTrackManShots.length === 0 ? (
              <Link href="/range" className="text-xs font-bold underline" style={{ color: "var(--primary)" }}>
                Import TrackMan shots →
              </Link>
            ) : (
              <span className="text-[11px] font-bold" style={{ color: pairedShot ? "var(--ok)" : "var(--accent)" }}>
                {manualShotId
                  ? "Manual override"
                  : matchCandidates[0]
                    ? `Auto-matched (Δ ${matchCandidates[0].deltaSec.toFixed(1)}s · ${matchCandidates[0].confidence})`
                    : "No shot within window — select manually"}
              </span>
            )}
          </div>

          {allTrackManShots.length > 0 && (
            <select
              value={manualShotId || pairedShot?.id || ""}
              onChange={(e) => setManualShotId(e.target.value)}
              className="h-10 w-full rounded-lg border px-2 text-xs font-bold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="">-- Auto-match by timestamp --</option>
              {allTrackManShots.slice(0, 60).map((shot) => (
                <option key={shot.id} value={shot.id}>
                  {new Date(shot.timestamp).toLocaleTimeString()} · {shot.club} · Carry{" "}
                  {formatDistance(shot.carryM, unit)}
                </option>
              ))}
            </select>
          )}

          {pairedShot && (
            <div className="grid grid-cols-3 gap-2 text-xs tabular-nums sm:grid-cols-5">
              <div className="caddie-card-muted p-2">
                <div className="opacity-70 font-bold">Club</div>
                <div className="font-black">{pairedShot.club}</div>
              </div>
              <div className="caddie-card-muted p-2">
                <div className="opacity-70 font-bold">Carry / Total</div>
                <div className="font-black">
                  {formatDistance(pairedShot.carryM, unit)} / {formatDistance(pairedShot.totalM, unit)}
                </div>
              </div>
              <div className="caddie-card-muted p-2">
                <div className="opacity-70 font-bold">Club / Ball</div>
                <div className="font-black">
                  {formatSpeed(pairedShot.clubSpeedMps, unit)} / {formatSpeed(pairedShot.ballSpeedMps, unit)}
                </div>
              </div>
              <div className="caddie-card-muted p-2">
                <div className="opacity-70 font-bold">Path / Face</div>
                <div className="font-black">
                  {pairedShot.clubPathDeg?.toFixed(1) ?? "—"}° / {pairedShot.faceAngleDeg?.toFixed(1) ?? "—"}°
                </div>
              </div>
              <div className="caddie-card-muted p-2">
                <div className="opacity-70 font-bold">Attack / Spin</div>
                <div className="font-black">
                  {pairedShot.attackAngleDeg?.toFixed(1) ?? "—"}° /{" "}
                  {pairedShot.spinRateRpm ? `${Math.round(pairedShot.spinRateRpm)}rpm` : "—"}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* GolfKit Analysis Options + Mandatory Consent */}
        <div className="grid grid-cols-3 gap-2 text-xs font-bold">
          <label className="space-y-1">
            <span style={{ color: "var(--text-muted)" }}>Club</span>
            <input
              type="text"
              value={club}
              onChange={(e) => setClub(e.target.value)}
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            />
          </label>
          <label className="space-y-1">
            <span style={{ color: "var(--text-muted)" }}>Handedness</span>
            <select
              value={handedness}
              onChange={(e) => setHandedness(e.target.value as "right" | "left")}
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="right">Right</option>
              <option value="left">Left</option>
            </select>
          </label>
          <label className="space-y-1">
            <span style={{ color: "var(--text-muted)" }}>Camera View</span>
            <select
              value={view}
              onChange={(e) =>
                setView(e.target.value as "down_the_line" | "face_on")
              }
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="down_the_line">Down the Line</option>
              <option value="face_on">Face On</option>
            </select>
          </label>
        </div>

        <label className="flex items-center gap-2 text-xs font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={includeShotTracer}
            onChange={(e) => setIncludeShotTracer(e.target.checked)}
          />
          <span>
            Request Shot Tracer overlay (down-the-line outdoor shots · +${pricing.shotTracerUsd.toFixed(2)}
            {pricing.isPostJan2027 ? "" : " → $0.10 on Jan 11, 2027"})
          </span>
        </label>

        <label
          className="flex items-start gap-2.5 rounded-xl border p-3 text-xs leading-relaxed cursor-pointer"
          style={{
            backgroundColor: "var(--accent-bg)",
            borderColor: "var(--accent)",
            color: "var(--text)",
          }}
        >
          <input
            type="checkbox"
            checked={consentConfirmed}
            onChange={(e) => setConsentConfirmed(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <strong>Upload Consent (GolfKit Terms):</strong> I consent to uploading this video for 3D swing analysis (~${pricing.totalUsd.toFixed(3)} estimated). GolfKit retains uploaded swing videos and results and may use them to improve its models.
            {!pricing.isPostJan2027 && (
              <>
                {" "}
                <em>Note: GolfKit pricing rises to $0.50/swing + $0.10/shot tracer on Jan 11, 2027 (00:00 UTC).</em>
              </>
            )}
          </span>
        </label>

        <button
          type="button"
          disabled={!videoFile || !consentConfirmed || analyzing}
          onClick={() => void runSwingAnalysis()}
          className="caddie-btn-primary w-full text-sm cursor-pointer"
        >
          {analyzing ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Upload className="h-4 w-4" />
          )}
          {analyzing
            ? pipelineStage ?? "Analyzing..."
            : `Run GolfKit Swing Analysis (~$${pricing.totalUsd.toFixed(2)})`}
        </button>

        {error && (
          <p
            className="rounded-lg px-3 py-2 text-xs font-semibold"
            style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger)" }}
          >
            {error}
          </p>
        )}
      </section>

      {/* Active Report: Side-by-Side Swing Score + TrackMan Numbers */}
      {activeReport && (
        <section className="caddie-card p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-extrabold">
              Analysis: {activeReport.club} ({activeReport.videoName})
            </h2>
            <span className="text-xs font-bold opacity-70">
              Job {activeReport.jobId}
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="caddie-card-muted p-3 space-y-2">
              <div className="flex items-center gap-2 text-sm font-extrabold">
                <Activity className="h-4 w-4" style={{ color: "var(--primary)" }} />
                Swing Score &amp; Findings
              </div>
              <pre className="max-h-56 overflow-auto rounded-lg bg-black/5 p-2 text-[11px] leading-relaxed">
                {JSON.stringify(
                  {
                    score: activeReport.score,
                    findings: activeReport.findings,
                    coaching: activeReport.coaching,
                  },
                  null,
                  2,
                )}
              </pre>
            </div>

            <div className="caddie-card-muted p-3 space-y-2">
              <div className="text-sm font-extrabold">
                Paired TrackMan Telemetry
              </div>
              {activeReport.pairedTrackManShot ? (
                <div className="grid grid-cols-2 gap-2 text-xs tabular-nums">
                  <div>Carry: <strong>{formatDistance(activeReport.pairedTrackManShot.carryM, unit)}</strong></div>
                  <div>Total: <strong>{formatDistance(activeReport.pairedTrackManShot.totalM, unit)}</strong></div>
                  <div>Side: <strong>{formatLateral(activeReport.pairedTrackManShot.sideM, unit)}</strong></div>
                  <div>Launch: <strong>{activeReport.pairedTrackManShot.launchAngleDeg?.toFixed(1) ?? "—"}°</strong></div>
                  <div>Club Speed: <strong>{formatSpeed(activeReport.pairedTrackManShot.clubSpeedMps, unit)}</strong></div>
                  <div>Ball Speed: <strong>{formatSpeed(activeReport.pairedTrackManShot.ballSpeedMps, unit)}</strong></div>
                  <div>Club Path: <strong>{activeReport.pairedTrackManShot.clubPathDeg?.toFixed(1) ?? "—"}°</strong></div>
                  <div>Face Angle: <strong>{activeReport.pairedTrackManShot.faceAngleDeg?.toFixed(1) ?? "—"}°</strong></div>
                  <div>Attack: <strong>{activeReport.pairedTrackManShot.attackAngleDeg?.toFixed(1) ?? "—"}°</strong></div>
                  <div>Spin: <strong>{activeReport.pairedTrackManShot.spinRateRpm ?? "—"} rpm</strong></div>
                </div>
              ) : (
                <p className="text-xs" style={{ color: "var(--text-muted)" }}>
                  No TrackMan shot paired with this clip.
                </p>
              )}
            </div>
          </div>

          {activeReport.frames && activeReport.frames.length > 0 && (
            <div>
              <h3 className="mb-2 text-xs font-extrabold uppercase" style={{ color: "var(--text-muted)" }}>
                Key Swing Frames
              </h3>
              <div className="flex gap-2 overflow-x-auto pb-2">
                {activeReport.frames.map((frame, i) => (
                  <figure key={`${frame.phase}-${i}`} className="w-36 shrink-0 space-y-1">
                    <img
                      src={frame.imageDataUrl}
                      alt={frame.phase}
                      className="h-44 w-full rounded-lg border object-cover"
                      style={{ borderColor: "var(--border)" }}
                    />
                    <figcaption className="text-center text-[11px] font-bold">
                      {frame.phase}
                      {frame.timeSec !== undefined ? ` (${frame.timeSec.toFixed(2)}s)` : ""}
                    </figcaption>
                  </figure>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Saved Analyses */}
      <section className="caddie-card p-4 space-y-2.5">
        <h2 className="text-base font-extrabold">Saved Swing Analyses</h2>
        {savedAnalyses.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Completed analyses are saved permanently in IndexedDB for side-by-side comparison.
          </p>
        ) : (
          <div className="space-y-2">
            {savedAnalyses.map((item) => (
              <div
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3"
                style={{ borderColor: "var(--border)" }}
              >
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">
                    {item.club} — {item.videoName}
                  </div>
                  <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                    {new Date(item.createdAt).toLocaleString()}
                    {item.pairedTrackManShot
                      ? ` · Paired TrackMan (${formatDistance(item.pairedTrackManShot.carryM, unit)})`
                      : ""}
                  </div>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveReport(item)}
                    className="caddie-btn-secondary px-3 min-h-[36px] text-xs cursor-pointer"
                  >
                    View
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteAnalysis(item)}
                    className="caddie-btn-secondary px-2.5 min-h-[36px] text-xs cursor-pointer"
                    style={{ color: "var(--danger)" }}
                    aria-label="Delete analysis"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
