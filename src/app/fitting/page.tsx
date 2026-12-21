"use client";

import Link from "next/link";
import { useLiveQuery } from "dexie-react-hooks";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Copy,
  ExternalLink,
  Loader2,
  SlidersHorizontal,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { useSettings } from "@/components/SettingsContext";
import { getDb } from "@/lib/db";
import { runClubFittingAnalysis } from "@/lib/fitting-engine";
import {
  buildMarketplaceSearchLinks,
  buildTradeInLinks,
  formatTradeInClipboardText,
  getCurrencyForRegion,
} from "@/lib/marketplace";
import type {
  AiFitterReport,
  FittingBudgetTier,
  FittingProfile,
  FittingRegion,
  ImportedRound,
  MyBagClub,
  OnCourseShot,
  ShaftFlex,
  SwingAnalysisRecord,
  TrackManSession,
} from "@/lib/types";
import { formatDistance, toDisplayDistance } from "@/lib/units";

const PROFILE_STORAGE_KEY = "fairwayiq_fitting_profile";
const AI_REPORT_STORAGE_KEY = "fairwayiq_ai_fitting_report";

const DEFAULT_PROFILE: FittingProfile = {
  handedness: "right",
  region: "eu",
  budgetTier: "value",
  primaryGoal: "consistency",
};

const PRIORITY_BADGE_STYLE = {
  high: { bg: "var(--danger-bg)", color: "var(--danger)", label: "HIGH PRIORITY" },
  medium: { bg: "var(--accent-bg)", color: "var(--accent)", label: "MEDIUM" },
  low: { bg: "var(--surface-muted)", color: "var(--text-muted)", label: "BASELINE" },
};

const CONDITION_OPTIONS: Array<{ value: NonNullable<MyBagClub["condition"]>; label: string }> = [
  { value: "mint", label: "Mint (9/10)" },
  { value: "good", label: "Good (7–8/10)" },
  { value: "average", label: "Average (6/10)" },
  { value: "well_used", label: "Well Used (≤5/10)" },
];

export default function FittingPage() {
  const { unit } = useSettings();

  const [profile, setProfile] = useState<FittingProfile>(DEFAULT_PROFILE);
  const [bagNotes, setBagNotes] = useState("");
  const [aiReport, setAiReport] = useState<AiFitterReport | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [copiedTradeList, setCopiedTradeList] = useState(false);

  useEffect(() => {
    try {
      const rawProfile = localStorage.getItem(PROFILE_STORAGE_KEY);
      if (rawProfile) {
        const parsed = JSON.parse(rawProfile) as Partial<FittingProfile>;
        setProfile({ ...DEFAULT_PROFILE, ...parsed });
      }
      const rawReport = localStorage.getItem(AI_REPORT_STORAGE_KEY);
      if (rawReport) {
        setAiReport(JSON.parse(rawReport) as AiFitterReport);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  const updateProfile = (patch: Partial<FittingProfile>) => {
    setProfile((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(PROFILE_STORAGE_KEY, JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const bagClubs = useLiveQuery(
    () => getDb().myBagClubs.orderBy("order").toArray(),
    [],
    [] as MyBagClub[],
  );
  const trackmanSessions = useLiveQuery(
    () => getDb().trackmanSessions.toArray(),
    [],
    [] as TrackManSession[],
  );
  const onCourseShots = useLiveQuery(
    () => getDb().onCourseShots.toArray(),
    [],
    [] as OnCourseShot[],
  );
  const rounds = useLiveQuery(
    () => getDb().importedRounds.toArray(),
    [],
    [] as ImportedRound[],
  );
  const swingAnalyses = useLiveQuery(
    () => getDb().swingAnalyses.toArray(),
    [],
    [] as SwingAnalysisRecord[],
  );

  const analysis = useMemo(
    () =>
      runClubFittingAnalysis({
        profile,
        bagClubs,
        trackmanSessions,
        onCourseShots,
        rounds,
        swingAnalyses,
        unit,
      }),
    [profile, bagClubs, trackmanSessions, onCourseShots, rounds, swingAnalyses, unit],
  );

  const currency = useMemo(
    () => getCurrencyForRegion(profile.region),
    [profile.region],
  );

  const tradeInLinks = useMemo(
    () => buildTradeInLinks(profile.region),
    [profile.region],
  );

  const maxEffectiveM = useMemo(
    () => Math.max(100, ...analysis.clubSummaries.map((c) => c.effectiveDistanceM)),
    [analysis.clubSummaries],
  );

  const tradeSummary = useMemo(() => {
    const candidates = bagClubs.filter((c) => c.tradeInCandidate);
    const totalTradeIn = candidates.reduce(
      (sum, c) => sum + (c.estimatedTradeInValue ?? 0),
      0,
    );
    const totalReplacement = candidates.reduce(
      (sum, c) => sum + (c.targetReplacementPrice ?? 0),
      0,
    );
    return {
      count: candidates.length,
      totalTradeIn,
      totalReplacement,
      netCost: Math.max(0, totalReplacement - totalTradeIn),
    };
  }, [bagClubs]);

  const handleUpdateBagClub = async (
    id: string,
    patch: Partial<MyBagClub>,
  ) => {
    await getDb().myBagClubs.update(id, patch);
  };

  const handleCopyTradeList = async () => {
    const text = formatTradeInClipboardText(
      bagClubs,
      profile.handedness,
      currency.symbol,
    );
    try {
      await navigator.clipboard.writeText(text);
      setCopiedTradeList(true);
      window.setTimeout(() => setCopiedTradeList(false), 2500);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleGenerateAiReport = async () => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await fetch("/api/fitting/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          summary: analysis,
          unit,
          bagNotes: bagNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(`${json.error ?? "AI report failed."} ${json.hint ?? ""}`.trim());
      }
      const report = json.report as AiFitterReport;
      setAiReport(report);
      try {
        localStorage.setItem(AI_REPORT_STORAGE_KEY, JSON.stringify(report));
      } catch {}
    } catch (err) {
      setAiError(
        err instanceof Error ? err.message : "Could not generate AI fitting report.",
      );
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Confidence */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-extrabold tracking-tight">
                Club Fitting &amp; Trade-In Lab
              </h1>
              <span
                className="rounded-full px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider"
                style={{ backgroundColor: "var(--accent-bg)", color: "var(--accent)" }}
              >
                Beta
              </span>
            </div>
            <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              Data-driven fitting from your TrackMan range sessions, GPS on-course shots, 18Birdies rounds, and AI swing analysis — with Golfbidder &amp; GolfClubs4Cash trade-in links.
            </p>
          </div>
          <div
            className="rounded-xl border px-3 py-2 text-right tabular-nums"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Fit Confidence
            </div>
            <div className="text-xl font-extrabold" style={{ color: "var(--primary)" }}>
              {analysis.confidencePct}%
            </div>
          </div>
        </div>

        {/* Data Readiness Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center text-xs tabular-nums">
          <Link
            href="/range"
            className="rounded-lg border p-2 hover:opacity-85"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <div className="text-base font-extrabold">{analysis.dataSources.trackmanShots}</div>
            <div className="text-[10px] font-bold" style={{ color: "var(--text-muted)" }}>
              Range Shots
            </div>
          </Link>
          <Link
            href="/play"
            className="rounded-lg border p-2 hover:opacity-85"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <div className="text-base font-extrabold">{analysis.dataSources.onCourseShots}</div>
            <div className="text-[10px] font-bold" style={{ color: "var(--text-muted)" }}>
              GPS Shots
            </div>
          </Link>
          <Link
            href="/rounds"
            className="rounded-lg border p-2 hover:opacity-85"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <div className="text-base font-extrabold">{analysis.dataSources.rounds}</div>
            <div className="text-[10px] font-bold" style={{ color: "var(--text-muted)" }}>
              Rounds
            </div>
          </Link>
          <Link
            href="/swing"
            className="rounded-lg border p-2 hover:opacity-85"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <div className="text-base font-extrabold">{analysis.dataSources.swingAnalyses}</div>
            <div className="text-[10px] font-bold" style={{ color: "var(--text-muted)" }}>
              AI Swings
            </div>
          </Link>
          <div
            className="col-span-2 sm:col-span-1 rounded-lg border p-2"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
          >
            <div className="text-base font-extrabold">
              {analysis.inferredHandicap !== undefined ? analysis.inferredHandicap : "—"}
            </div>
            <div className="text-[10px] font-bold" style={{ color: "var(--text-muted)" }}>
              Handicap
            </div>
          </div>
        </div>

        {/* Confidence bar */}
        <div
          className="h-2 w-full overflow-hidden rounded-full"
          style={{ backgroundColor: "var(--surface-muted)" }}
        >
          <div
            className="h-full rounded-full transition-all"
            style={{
              width: `${analysis.confidencePct}%`,
              backgroundColor: "var(--primary)",
            }}
          />
        </div>

        {analysis.missingDataTips.length > 0 && (
          <div
            className="rounded-lg p-3 text-xs space-y-1"
            style={{ backgroundColor: "var(--surface-muted)" }}
          >
            <div className="font-extrabold">Improve fitting accuracy:</div>
            <ul className="list-disc pl-4 space-y-0.5" style={{ color: "var(--text-muted)" }}>
              {analysis.missingDataTips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Golfer Fitting Profile */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex items-center gap-2">
          <SlidersHorizontal className="h-4 w-4" style={{ color: "var(--primary)" }} />
          <h2 className="text-base font-extrabold">Golfer Fitting Profile</h2>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
          <label className="space-y-1 font-bold">
            <span style={{ color: "var(--text-muted)" }}>Handedness</span>
            <select
              value={profile.handedness}
              onChange={(e) =>
                updateProfile({ handedness: e.target.value as "right" | "left" })
              }
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="right">Right-Handed</option>
              <option value="left">Left-Handed</option>
            </select>
          </label>

          <label className="space-y-1 font-bold">
            <span style={{ color: "var(--text-muted)" }}>Handicap (optional)</span>
            <input
              type="number"
              step="0.1"
              min={-5}
              max={54}
              placeholder={
                analysis.inferredHandicap !== undefined
                  ? `Auto: ${analysis.inferredHandicap}`
                  : "e.g. 24"
              }
              value={profile.handicap ?? ""}
              onChange={(e) =>
                updateProfile({
                  handicap: e.target.value ? Number.parseFloat(e.target.value) : undefined,
                })
              }
              className="h-10 w-full rounded-lg border px-2.5 font-semibold tabular-nums"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            />
          </label>

          <label className="space-y-1 font-bold">
            <span style={{ color: "var(--text-muted)" }}>Height (cm)</span>
            <input
              type="number"
              min={130}
              max={220}
              placeholder="e.g. 178"
              value={profile.heightCm ?? ""}
              onChange={(e) =>
                updateProfile({
                  heightCm: e.target.value ? Number.parseFloat(e.target.value) : undefined,
                })
              }
              className="h-10 w-full rounded-lg border px-2.5 font-semibold tabular-nums"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            />
          </label>

          <label className="space-y-1 font-bold">
            <span style={{ color: "var(--text-muted)" }}>Wrist-to-Floor (cm)</span>
            <input
              type="number"
              min={60}
              max={115}
              placeholder="e.g. 86"
              value={profile.wristToFloorCm ?? ""}
              onChange={(e) =>
                updateProfile({
                  wristToFloorCm: e.target.value
                    ? Number.parseFloat(e.target.value)
                    : undefined,
                })
              }
              className="h-10 w-full rounded-lg border px-2.5 font-semibold tabular-nums"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            />
          </label>

          <label className="space-y-1 font-bold">
            <span style={{ color: "var(--text-muted)" }}>Marketplace Region</span>
            <select
              value={profile.region}
              onChange={(e) => updateProfile({ region: e.target.value as FittingRegion })}
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="eu">Ireland / EU (€)</option>
              <option value="uk">UK (£)</option>
              <option value="us">US ($)</option>
            </select>
          </label>

          <label className="space-y-1 font-bold">
            <span style={{ color: "var(--text-muted)" }}>Budget Tier</span>
            <select
              value={profile.budgetTier}
              onChange={(e) =>
                updateProfile({ budgetTier: e.target.value as FittingBudgetTier })
              }
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="value">Value / Pre-Owned</option>
              <option value="mid">Mid-Range (1–2 gen)</option>
              <option value="latest">Latest Generation</option>
            </select>
          </label>

          <label className="space-y-1 font-bold col-span-2">
            <span style={{ color: "var(--text-muted)" }}>Primary Goal</span>
            <select
              value={profile.primaryGoal}
              onChange={(e) =>
                updateProfile({
                  primaryGoal: e.target.value as FittingProfile["primaryGoal"],
                })
              }
              className="h-10 w-full rounded-lg border px-2 font-semibold"
              style={{
                backgroundColor: "var(--bg)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
            >
              <option value="consistency">Tighter Dispersion &amp; Fairways</option>
              <option value="distance">More Carry &amp; Tee Distance</option>
              <option value="scoring">Lower Scores &amp; Short Game</option>
            </select>
          </label>
        </div>
      </section>

      {/* Static Baseline & Round Snapshot */}
      <section className="caddie-card p-4 space-y-3">
        <h2 className="text-base font-extrabold">Static Fit &amp; Shaft Baseline</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
          <div className="rounded-lg border p-2.5" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Recommended Flex
            </div>
            <div className="text-lg font-extrabold" style={{ color: "var(--primary)" }}>
              {analysis.staticFit.recommendedFlex}-Flex
            </div>
          </div>
          <div className="rounded-lg border p-2.5" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Length / Lie
            </div>
            <div className="font-extrabold">
              {analysis.staticFit.lengthAdjustment.startsWith("Standard")
                ? "Standard"
                : analysis.staticFit.lengthAdjustment}{" "}
              · {analysis.staticFit.lieAdjustment}
            </div>
          </div>
          <div className="rounded-lg border p-2.5" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Driver Shaft Wt
            </div>
            <div className="font-extrabold">{analysis.staticFit.driverShaftWeightRange}</div>
          </div>
          <div className="rounded-lg border p-2.5" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Iron Shaft Wt
            </div>
            <div className="font-extrabold">{analysis.staticFit.ironShaftWeightRange}</div>
          </div>
        </div>
        <p className="text-xs" style={{ color: "var(--text-muted)" }}>
          {analysis.staticFit.flexRationale}
        </p>

        {analysis.roundMetrics.avgScore !== undefined && (
          <div className="flex flex-wrap gap-2 text-[11px] font-bold tabular-nums">
            <span className="rounded-full px-2.5 py-1" style={{ backgroundColor: "var(--surface-muted)" }}>
              Avg Score: {analysis.roundMetrics.avgScore}
            </span>
            {analysis.roundMetrics.avgPutts !== undefined && (
              <span className="rounded-full px-2.5 py-1" style={{ backgroundColor: "var(--surface-muted)" }}>
                Avg Putts: {analysis.roundMetrics.avgPutts}
              </span>
            )}
            {analysis.roundMetrics.firPct !== undefined && (
              <span className="rounded-full px-2.5 py-1" style={{ backgroundColor: "var(--surface-muted)" }}>
                FIR: {analysis.roundMetrics.firPct}%
              </span>
            )}
            {analysis.roundMetrics.girPct !== undefined && (
              <span className="rounded-full px-2.5 py-1" style={{ backgroundColor: "var(--surface-muted)" }}>
                GIR: {analysis.roundMetrics.girPct}%
              </span>
            )}
          </div>
        )}

        {analysis.swingSignals.length > 0 && (
          <div
            className="rounded-lg border p-3 text-xs space-y-1"
            style={{ backgroundColor: "var(--ok-bg)", borderColor: "var(--ok)" }}
          >
            <div className="font-extrabold" style={{ color: "var(--ok)" }}>
              AI Swing &amp; Delivery Signals
            </div>
            <ul className="list-disc pl-4 space-y-0.5">
              {analysis.swingSignals.map((sig) => (
                <li key={sig}>{sig}</li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Bag Gapping & Problem-Club Visualizer */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold">
            Bag Gapping Ladder ({unit === "m" ? "Metres" : "Yards"})
          </h2>
          <span className="text-[11px] font-semibold" style={{ color: "var(--text-muted)" }}>
            Uses GPS (≥3 shots) → TrackMan Carry → Bag Stock
          </span>
        </div>

        {analysis.gapAlerts.length > 0 && (
          <div className="space-y-1.5">
            {analysis.gapAlerts.map((alert) => (
              <div
                key={alert.id}
                className="flex items-start gap-2 rounded-lg px-3 py-2 text-xs"
                style={{
                  backgroundColor:
                    alert.severity === "high" ? "var(--danger-bg)" : "var(--accent-bg)",
                  color: alert.severity === "high" ? "var(--danger)" : "var(--accent)",
                }}
              >
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <span className="font-extrabold">{alert.title}: </span>
                  <span className="font-medium">{alert.detail}</span>
                </div>
              </div>
            ))}
          </div>
        )}

        <div className="space-y-2 tabular-nums text-xs">
          {analysis.clubSummaries.map((c) => {
            const pct = Math.max(8, Math.round((c.effectiveDistanceM / maxEffectiveM) * 100));
            const hasHighAlert = analysis.gapAlerts.some(
              (a) => a.severity === "high" && a.clubs.includes(c.club),
            );
            const hasMedAlert = analysis.gapAlerts.some(
              (a) => a.severity === "medium" && a.clubs.includes(c.club),
            );
            const barColor = hasHighAlert
              ? "var(--danger)"
              : hasMedAlert
                ? "var(--accent)"
                : "var(--primary)";

            return (
              <div key={c.club} className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-extrabold w-20 shrink-0">{c.club}</span>
                    <span
                      className="rounded px-1.5 py-0.5 text-[10px] font-bold uppercase shrink-0"
                      style={{
                        backgroundColor: "var(--surface-muted)",
                        color: "var(--text-muted)",
                      }}
                    >
                      {c.distanceSource === "on_course"
                        ? `GPS (${c.onCourseCount})`
                        : c.distanceSource === "trackman"
                          ? `TM (${c.rangeShotCount})`
                          : "Stock"}
                    </span>
                    {c.rangeStdDevM !== undefined && (
                      <span className="text-[11px]" style={{ color: "var(--text-muted)" }}>
                        ±{Math.round(toDisplayDistance(c.rangeStdDevM, unit))}{unit}
                      </span>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-extrabold">
                      {formatDistance(c.effectiveDistanceM, unit)}
                    </span>
                    {c.gapToNextM !== undefined && (
                      <span
                        className="w-12 text-right text-[10px] font-bold"
                        style={{
                          color:
                            c.gapToNextM < 7
                              ? "var(--danger)"
                              : c.gapToNextM > 20
                                ? "var(--accent)"
                                : "var(--text-muted)",
                        }}
                      >
                        Δ{Math.round(toDisplayDistance(c.gapToNextM, unit))}{unit}
                      </span>
                    )}
                  </div>
                </div>
                <div
                  className="h-2.5 w-full overflow-hidden rounded-full"
                  style={{ backgroundColor: "var(--surface-muted)" }}
                >
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${pct}%`, backgroundColor: barColor }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Prioritized Fitting Recommendations + Marketplace Search Links */}
      <section className="space-y-3">
        <div className="flex items-center gap-2 px-1">
          <TrendingUp className="h-4 w-4" style={{ color: "var(--primary)" }} />
          <h2 className="text-base font-extrabold">Recommended Fits &amp; Pre-Owned Shortlist</h2>
        </div>

        {analysis.recommendations.map((rec) => {
          const badge = PRIORITY_BADGE_STYLE[rec.priority];
          return (
            <article key={rec.id} className="caddie-card p-4 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <span
                    className="inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold tracking-wide mb-1"
                    style={{ backgroundColor: badge.bg, color: badge.color }}
                  >
                    {badge.label}
                  </span>
                  <h3 className="text-base font-extrabold">{rec.title}</h3>
                </div>
                {rec.replaceClubs && rec.replaceClubs.length > 0 && (
                  <span
                    className="rounded-lg border px-2 py-1 text-[11px] font-bold"
                    style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
                  >
                    Target: {rec.replaceClubs.join(", ")}
                  </span>
                )}
              </div>

              <p className="text-xs leading-relaxed" style={{ color: "var(--text)" }}>
                {rec.summary}
              </p>

              <div className="grid gap-2 sm:grid-cols-2 text-xs">
                {rec.evidence.length > 0 && (
                  <div className="rounded-lg p-2.5 space-y-1" style={{ backgroundColor: "var(--bg)" }}>
                    <div className="text-[10px] font-extrabold uppercase" style={{ color: "var(--text-muted)" }}>
                      Evidence
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5">
                      {rec.evidence.map((item) => (
                        <li key={item}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="rounded-lg p-2.5 space-y-1" style={{ backgroundColor: "var(--bg)" }}>
                  <div className="text-[10px] font-extrabold uppercase" style={{ color: "var(--text-muted)" }}>
                    Target Specs
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 font-semibold">
                    {rec.targetSpecs.map((spec) => (
                      <li key={spec}>{spec}</li>
                    ))}
                  </ul>
                </div>
              </div>

              {rec.suggestions.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] font-extrabold uppercase" style={{ color: "var(--text-muted)" }}>
                    Search Used / Trade-In Platforms ({profile.handedness === "left" ? "Left-Handed" : "Right-Handed"})
                  </div>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {rec.suggestions.map((model) => {
                      const links = buildMarketplaceSearchLinks({
                        query: model.searchQuery,
                        category: model.category,
                        handedness: profile.handedness,
                        flex: analysis.staticFit.recommendedFlex,
                        region: profile.region,
                        brand: model.brand,
                      });
                      return (
                        <div
                          key={model.name}
                          className="rounded-xl border p-3 flex flex-col justify-between gap-2"
                          style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
                        >
                          <div className="space-y-1">
                            <div className="text-xs font-extrabold">{model.name}</div>
                            <p className="text-[11px] leading-snug" style={{ color: "var(--text-muted)" }}>
                              {model.why}
                            </p>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {links.slice(0, 3).map((link) => (
                              <a
                                key={link.id}
                                href={link.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold hover:opacity-80"
                                style={{
                                  backgroundColor: link.shipsToRegion
                                    ? "var(--surface)"
                                    : "var(--surface-muted)",
                                  borderColor: "var(--border)",
                                  color: "var(--text)",
                                }}
                              >
                                {link.name}
                                <ExternalLink className="h-2.5 w-2.5" />
                              </a>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </section>

      {/* AI Master Fitter Deep-Dive */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold">AI Master Fitter Report</h2>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Uses Cloudflare Workers AI to synthesize a fitting-bay test plan and upgrade order from your metrics.
            </p>
          </div>
          <button
            type="button"
            disabled={aiLoading}
            onClick={() => void handleGenerateAiReport()}
            className="caddie-btn-primary px-4 text-xs cursor-pointer"
          >
            {aiLoading ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Analyzing Bag...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Generate AI Master Fitter Report
              </>
            )}
          </button>
        </div>

        <textarea
          rows={2}
          value={bagNotes}
          onChange={(e) => setBagNotes(e.target.value)}
          placeholder="Optional notes: e.g. 'My miss is a slice with Driver, budget €400, playing links courses in wind...'"
          className="w-full rounded-xl border p-2.5 text-xs outline-none"
          style={{
            backgroundColor: "var(--bg)",
            borderColor: "var(--border)",
            color: "var(--text)",
          }}
        />

        {aiError && (
          <div
            className="rounded-lg px-3 py-2 text-xs font-semibold"
            style={{ backgroundColor: "var(--danger-bg)", color: "var(--danger)" }}
          >
            {aiError}
          </div>
        )}

        {aiReport && (
          <div
            className="rounded-xl border p-3.5 space-y-3 text-xs"
            style={{ backgroundColor: "var(--bg)", borderColor: "var(--primary)" }}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-extrabold">{aiReport.headline}</div>
              <span className="shrink-0 text-[10px]" style={{ color: "var(--text-muted)" }}>
                {new Date(aiReport.generatedAt).toLocaleDateString()}
              </span>
            </div>

            {aiReport.topPriorities.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-extrabold uppercase" style={{ color: "var(--text-muted)" }}>
                  Top ROI Priorities
                </div>
                {aiReport.topPriorities.map((p, idx) => (
                  <div
                    key={`${p.title}_${idx}`}
                    className="rounded-lg border p-2.5"
                    style={{ backgroundColor: "var(--surface)", borderColor: "var(--border)" }}
                  >
                    <div className="font-extrabold">
                      {idx + 1}. {p.title}
                    </div>
                    <div className="mt-0.5">{p.action}</div>
                    <div className="mt-1 text-[11px] font-bold" style={{ color: "var(--ok)" }}>
                      Impact: {p.expectedImpact}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {aiReport.fittingBayChecklist.length > 0 && (
              <div>
                <div className="text-[10px] font-extrabold uppercase mb-1" style={{ color: "var(--text-muted)" }}>
                  Fitting Bay Checklist
                </div>
                <ul className="list-disc pl-4 space-y-0.5">
                  {aiReport.fittingBayChecklist.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rounded-lg p-2.5" style={{ backgroundColor: "var(--surface-muted)" }}>
              <span className="font-extrabold">Swap &amp; Trade-In Strategy: </span>
              {aiReport.swapStrategy}
            </div>

            <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
              {aiReport.caveats}
            </p>
          </div>
        )}
      </section>

      {/* My Bag & Trade-In Swap Planner */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold">
              My Bag &amp; Trade-In Swap Planner ({currency.label})
            </h2>
            <p className="text-xs" style={{ color: "var(--text-muted)" }}>
              Record your current club specs and quotes from Golfbidder or GolfClubs4Cash to estimate net upgrade cost.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyTradeList()}
            className="caddie-btn-secondary px-3 text-xs cursor-pointer"
          >
            {copiedTradeList ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            {copiedTradeList ? "Copied!" : "Copy Trade-In List"}
          </button>
        </div>

        {/* Totals Strip */}
        <div className="grid grid-cols-3 gap-2 text-center text-xs tabular-nums">
          <div className="rounded-lg border p-2.5" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Trade-In ({tradeSummary.count})
            </div>
            <div className="text-base font-extrabold" style={{ color: "var(--ok)" }}>
              {currency.symbol}{tradeSummary.totalTradeIn.toFixed(0)}
            </div>
          </div>
          <div className="rounded-lg border p-2.5" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Target Spend
            </div>
            <div className="text-base font-extrabold">
              {currency.symbol}{tradeSummary.totalReplacement.toFixed(0)}
            </div>
          </div>
          <div className="rounded-lg border p-2.5" style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}>
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Net Upgrade
            </div>
            <div className="text-base font-extrabold" style={{ color: "var(--primary)" }}>
              {currency.symbol}{tradeSummary.netCost.toFixed(0)}
            </div>
          </div>
        </div>

        {/* Trade-In Portal Buttons */}
        <div className="grid gap-2 sm:grid-cols-3">
          {tradeInLinks.map((portal) => (
            <a
              key={portal.id}
              href={portal.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2.5 text-xs hover:opacity-85"
              style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
            >
              <div>
                <div className="font-extrabold">{portal.name}</div>
                <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                  {portal.subtitle}
                </div>
              </div>
              <ArrowRight className="h-4 w-4 shrink-0" style={{ color: "var(--primary)" }} />
            </a>
          ))}
        </div>

        {/* Editable Bag Table */}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-xs tabular-nums">
            <thead>
              <tr
                className="border-b"
                style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
              >
                <th className="py-1.5 pr-2 font-bold">Swap</th>
                <th className="py-1.5 pr-2 font-bold">Club</th>
                <th className="py-1.5 pr-2 font-bold">Brand</th>
                <th className="py-1.5 pr-2 font-bold">Model</th>
                <th className="py-1.5 pr-2 font-bold">Flex</th>
                <th className="py-1.5 pr-2 font-bold">Condition</th>
                <th className="py-1.5 pr-2 font-bold">Trade ({currency.symbol})</th>
                <th className="py-1.5 font-bold">Buy ({currency.symbol})</th>
              </tr>
            </thead>
            <tbody>
              {bagClubs.map((club) => (
                <tr
                  key={club.id}
                  className="border-b last:border-b-0"
                  style={{ borderColor: "var(--border)" }}
                >
                  <td className="py-1.5 pr-2">
                    <input
                      type="checkbox"
                      checked={Boolean(club.tradeInCandidate)}
                      onChange={(e) =>
                        void handleUpdateBagClub(club.id, {
                          tradeInCandidate: e.target.checked,
                        })
                      }
                      aria-label={`Mark ${club.name} for trade-in`}
                    />
                  </td>
                  <td className="py-1.5 pr-2 font-extrabold whitespace-nowrap">
                    {club.name}
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      type="text"
                      value={club.brand ?? ""}
                      placeholder="Callaway"
                      onChange={(e) =>
                        void handleUpdateBagClub(club.id, {
                          brand: e.target.value || undefined,
                        })
                      }
                      className="h-8 w-24 rounded border px-1.5"
                      style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      type="text"
                      value={club.model ?? ""}
                      placeholder="Paradym"
                      onChange={(e) =>
                        void handleUpdateBagClub(club.id, {
                          model: e.target.value || undefined,
                        })
                      }
                      className="h-8 w-28 rounded border px-1.5"
                      style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
                    />
                  </td>
                  <td className="py-1.5 pr-2">
                    <select
                      value={club.shaftFlex ?? ""}
                      onChange={(e) =>
                        void handleUpdateBagClub(club.id, {
                          shaftFlex: (e.target.value || undefined) as ShaftFlex | undefined,
                        })
                      }
                      className="h-8 rounded border px-1"
                      style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
                    >
                      <option value="">—</option>
                      <option value="L">L</option>
                      <option value="A">A</option>
                      <option value="R">R</option>
                      <option value="S">S</option>
                      <option value="X">X</option>
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <select
                      value={club.condition ?? ""}
                      onChange={(e) =>
                        void handleUpdateBagClub(club.id, {
                          condition: (e.target.value || undefined) as MyBagClub["condition"],
                        })
                      }
                      className="h-8 rounded border px-1"
                      style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
                    >
                      <option value="">—</option>
                      {CONDITION_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-1.5 pr-2">
                    <input
                      type="number"
                      min={0}
                      value={club.estimatedTradeInValue ?? ""}
                      placeholder="0"
                      onChange={(e) =>
                        void handleUpdateBagClub(club.id, {
                          estimatedTradeInValue: e.target.value
                            ? Number.parseFloat(e.target.value)
                            : undefined,
                        })
                      }
                      className="h-8 w-20 rounded border px-1.5"
                      style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
                    />
                  </td>
                  <td className="py-1.5">
                    <input
                      type="number"
                      min={0}
                      value={club.targetReplacementPrice ?? ""}
                      placeholder="0"
                      onChange={(e) =>
                        void handleUpdateBagClub(club.id, {
                          targetReplacementPrice: e.target.value
                            ? Number.parseFloat(e.target.value)
                            : undefined,
                        })
                      }
                      className="h-8 w-20 rounded border px-1.5"
                      style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p className="text-[11px]" style={{ color: "var(--text-muted)" }}>
          <strong>Alpha/Beta Notice:</strong> Marketplace buttons open official Golfbidder, GolfClubs4Cash, 2nd Swing, and Callaway Pre-Owned search/trade-in portals directly — no unofficial scraping is performed. Valuations are user-entered quotes and fitting advice should be validated in a launch-monitor bay before ordering.
        </p>
      </section>
    </div>
  );
}
