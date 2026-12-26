"use client";

import { useLiveQuery } from "dexie-react-hooks";
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  FileJson,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { useSettings } from "@/components/SettingsContext";
import { getDb } from "@/lib/db";
import {
  createSample18BirdiesExport,
  parse18BirdiesJson,
} from "@/lib/importers/eighteen-birdies";
import {
  detectGolfJsonPlatform,
  parseGarminGolfJson,
  parseGolfRoundsCsv,
} from "@/lib/importers/golf-platforms";
import type { ActiveRound, ImportedRound, ImportedRoundHole } from "@/lib/types";

export default function RoundsPage() {
  const { unit } = useSettings();
  const [importMsg, setImportMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
  const [csvUnitOverride, setCsvUnitOverride] = useState<"auto" | "yd" | "m">("auto");
  const [copied, setCopied] = useState(false);

  const activeRound = useLiveQuery(async () => {
    const all = await getDb().activeRounds.orderBy("startedAt").reverse().toArray();
    return all[0] ?? null;
  }, [], null as ActiveRound | null);

  const rounds = useLiveQuery(
    async () => {
      const all = await getDb().importedRounds.toArray();
      return all.sort((a, b) => b.playedAt - a.playedAt);
    },
    [],
    [] as ImportedRound[],
  );

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (files.length === 0) return;
    setImportMsg(null);
    try {
      let totalRounds = 0;
      let totalShots = 0;
      const detectedSources = new Set<string>();

      for (const file of files) {
        const text = await file.text();
        const isJson =
          file.name.toLowerCase().endsWith(".json") ||
          text.trim().startsWith("{") ||
          text.trim().startsWith("[");

        if (isJson) {
          const parsedJson: unknown = JSON.parse(text);
          const platform = detectGolfJsonPlatform(parsedJson);
          if (platform === "garmin") {
            const { rounds: r, shots: s } = parseGarminGolfJson(parsedJson);
            if (r.length > 0) await getDb().importedRounds.bulkPut(r);
            if (s.length > 0) await getDb().onCourseShots.bulkPut(s);
            totalRounds += r.length;
            totalShots += s.length;
            if (r.length > 0 || s.length > 0) detectedSources.add("Garmin Golf");
          } else {
            const { rounds: r, shots: s } = parse18BirdiesJson(parsedJson);
            if (r.length > 0) await getDb().importedRounds.bulkPut(r);
            if (s.length > 0) await getDb().onCourseShots.bulkPut(s);
            totalRounds += r.length;
            totalShots += s.length;
            if (r.length > 0 || s.length > 0) detectedSources.add("18Birdies");
          }
        } else {
          const { platform, rounds: r, shots: s } = parseGolfRoundsCsv(text, {
            unitOverride: csvUnitOverride,
            fallbackUnit: unit,
          });
          if (r.length > 0) await getDb().importedRounds.bulkPut(r);
          if (s.length > 0) await getDb().onCourseShots.bulkPut(s);
          totalRounds += r.length;
          totalShots += s.length;
          if (r.length > 0 || s.length > 0) {
            detectedSources.add(platform === "golfpad" ? "Golf Pad" : "CSV");
          }
        }
      }

      if (totalRounds === 0 && totalShots === 0) {
        throw new Error(
          "No valid rounds or shots found. Supported: Garmin Golf JSON, 18Birdies JSON, Golf Pad CSV, and generic round/shot CSV.",
        );
      }

      const sourceLabel = Array.from(detectedSources).join(" + ") || "export";
      setImportMsg({
        type: "ok",
        text: `Imported ${totalRounds} round(s) and ${totalShots} shot(s) from ${sourceLabel}.`,
      });
    } catch (err) {
      setImportMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to parse uploaded file(s).",
      });
    } finally {
      e.target.value = "";
    }
  };

  const handleExportBackup = async () => {
    const db = getDb();
    const [allRounds, allShots] = await Promise.all([
      db.importedRounds.toArray(),
      db.onCourseShots.toArray(),
    ]);
    const payload = JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        rounds: allRounds,
        shots: allShots,
      },
      null,
      2,
    );
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `golf-rounds-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleLoadSample = async () => {
    const sample = createSample18BirdiesExport();
    const { rounds: parsedRounds } = parse18BirdiesJson(sample);
    await getDb().importedRounds.bulkPut(parsedRounds);
    setImportMsg({
      type: "ok",
      text: `Loaded ${parsedRounds.length} sample 18Birdies rounds (Pebble Beach hole averages now appear on hole cards).`,
    });
  };

  const updateActiveHole = async (
    holeNum: number,
    patch: Partial<{
      score: number;
      putts: number;
      fir: "hit" | "left" | "right" | "na";
      gir: boolean;
    }>,
  ) => {
    if (!activeRound) return;
    const prev = activeRound.holes[holeNum] ?? { par: 4 };
    await getDb().activeRounds.put({
      ...activeRound,
      holes: {
        ...activeRound.holes,
        [holeNum]: { ...prev, ...patch },
      },
    });
  };

  const saveActiveRoundToHistory = async () => {
    if (!activeRound) return;
    const holes: ImportedRoundHole[] = [];
    for (let h = 1; h <= 18; h++) {
      const entry = activeRound.holes[h];
      if (!entry) continue;
      holes.push({
        hole: h,
        par: entry.par,
        score: entry.score ?? entry.par,
        putts: entry.putts,
        fir: entry.fir,
        gir: entry.gir,
      });
    }
    const totalScore = holes.reduce((s, h) => s + h.score, 0);
    const totalPar = holes.reduce((s, h) => s + h.par, 0);
    const totalPutts = holes.some((h) => h.putts !== undefined)
      ? holes.reduce((s, h) => s + (h.putts ?? 0), 0)
      : undefined;

    await getDb().importedRounds.put({
      id: `live_${activeRound.id}`,
      source: "live",
      courseName: activeRound.courseName,
      courseId: activeRound.courseId,
      playedAt: activeRound.startedAt,
      totalScore,
      totalPar,
      totalPutts,
      holes,
    });
    await getDb().activeRounds.delete(activeRound.id);
    setImportMsg({
      type: "ok",
      text: `Saved ${activeRound.courseName} (${totalScore}) to permanent round history.`,
    });
  };

  const activeSummary = useMemo(() => {
    if (!activeRound) return null;
    const rows = Array.from({ length: 18 }, (_, i) => {
      const hole = i + 1;
      const entry = activeRound.holes[hole] ?? { par: 4 };
      return { hole, ...entry };
    });
    const sum = (arr: typeof rows) => ({
      par: arr.reduce((s, r) => s + r.par, 0),
      score: arr.reduce((s, r) => s + (r.score ?? r.par), 0),
      putts: arr.reduce((s, r) => s + (r.putts ?? 0), 0),
      firHit: arr.filter((r) => r.fir === "hit").length,
      firChance: arr.filter((r) => r.par > 3).length,
      girHit: arr.filter((r) => r.gir).length,
    });
    return {
      rows,
      front: sum(rows.slice(0, 9)),
      back: sum(rows.slice(9, 18)),
      total: sum(rows),
    };
  }, [activeRound]);

  const copyTranscriptionCard = async () => {
    if (!activeRound || !activeSummary) return;
    const lines = [
      `${activeRound.courseName} (${activeRound.teeName}) — ${new Date(activeRound.startedAt).toLocaleDateString()}`,
      `TOTAL: ${activeSummary.total.score} (Par ${activeSummary.total.par}) | Putts: ${activeSummary.total.putts} | FIR: ${activeSummary.total.firHit}/${activeSummary.total.firChance} | GIR: ${activeSummary.total.girHit}/18`,
      "",
      "Hole | Par | Score | Putts | FIR | GIR",
      ...activeSummary.rows.map(
        (r) =>
          `${String(r.hole).padStart(2, " ")}   |  ${r.par}  |   ${r.score ?? r.par}   |   ${r.putts ?? "-"}   | ${r.fir ?? "-"} | ${r.gir ? "Y" : "N"}`,
      ),
    ];
    try {
      await navigator.clipboard.writeText(lines.join("\n"));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const careerStats = useMemo(() => {
    if (rounds.length === 0) return null;
    const fullRounds = rounds.filter(
      (r) => (r.holesPlayed ?? r.holes.length) >= 15,
    );
    const scorePool = fullRounds.length > 0 ? fullRounds : rounds;
    const avgScore =
      scorePool.reduce((s, r) => s + r.totalScore, 0) / scorePool.length;
    const avgScoreLabel = fullRounds.length > 0 ? "Avg 18h" : "Avg Score";
    const puttsPool = fullRounds.length > 0 ? fullRounds : rounds;
    const puttsRounds = puttsPool.filter(
      (r) => r.totalPutts !== undefined && r.totalPutts > 0,
    );
    const avgPutts =
      puttsRounds.length > 0
        ? puttsRounds.reduce((s, r) => s + (r.totalPutts ?? 0), 0) /
          puttsRounds.length
        : undefined;

    let firHit = 0;
    let firTotal = 0;
    let girHit = 0;
    let girTotal = 0;
    for (const r of rounds) {
      const hasHoleFir = r.holes.some((h) => h.par > 3 && h.fir && h.fir !== "na");
      if (hasHoleFir) {
        for (const h of r.holes) {
          if (h.par > 3 && h.fir && h.fir !== "na") {
            firTotal++;
            if (h.fir === "hit") firHit++;
          }
        }
      } else if (r.firTotal !== undefined && r.firTotal > 0) {
        firTotal += r.firTotal;
        firHit += r.firHit ?? 0;
      }

      const hasHoleGir = r.holes.some((h) => h.gir !== undefined);
      if (hasHoleGir) {
        for (const h of r.holes) {
          if (h.gir !== undefined) {
            girTotal++;
            if (h.gir) girHit++;
          }
        }
      } else if (r.girTotal !== undefined && r.girTotal > 0) {
        girTotal += r.girTotal;
        girHit += r.girHit ?? 0;
      }
    }

    return {
      count: rounds.length,
      avgScore: avgScore.toFixed(1),
      avgScoreLabel,
      avgPutts: avgPutts?.toFixed(1),
      firPct: firTotal > 0 ? `${Math.round((firHit / firTotal) * 100)}%` : "—",
      girPct: girTotal > 0 ? `${Math.round((girHit / girTotal) * 100)}%` : "—",
    };
  }, [rounds]);

  return (
    <div className="space-y-4">
      {/* End-of-Round Transcription Card */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h1 className="text-xl font-extrabold tracking-tight">
              Rounds &amp; End-of-Round Scorecard
            </h1>
            <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
              Fast 30-second transcription card (WHS / GHIN / Golf Ireland / 18Birdies) + permanent 18Birdies JSON history.
            </p>
          </div>
          {activeRound && activeSummary && (
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void copyTranscriptionCard()}
                className="caddie-btn-secondary px-3 text-xs cursor-pointer"
              >
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? "Copied!" : "Copy Summary"}
              </button>
              <button
                type="button"
                onClick={() => void saveActiveRoundToHistory()}
                className="caddie-btn-primary px-3 text-xs cursor-pointer"
              >
                <Save className="h-4 w-4" />
                Save Round
              </button>
            </div>
          )}
        </div>

        {activeRound && activeSummary ? (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs tabular-nums">
              <thead>
                <tr
                  className="border-b"
                  style={{ borderColor: "var(--border)", color: "var(--text-muted)" }}
                >
                  <th className="py-1.5 pr-2 font-bold">Hole</th>
                  <th className="py-1.5 pr-2 font-bold">Par</th>
                  <th className="py-1.5 pr-2 font-bold">Gross</th>
                  <th className="py-1.5 pr-2 font-bold">Putts</th>
                  <th className="py-1.5 pr-2 font-bold">FIR</th>
                  <th className="py-1.5 font-bold">GIR</th>
                </tr>
              </thead>
              <tbody>
                {activeSummary.rows.map((r) => (
                  <tr
                    key={r.hole}
                    className="border-b last:border-b-0"
                    style={{ borderColor: "var(--border)" }}
                  >
                    <td className="py-1.5 pr-2 font-bold">{r.hole}</td>
                    <td className="py-1.5 pr-2">{r.par}</td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={1}
                        max={15}
                        value={r.score ?? r.par}
                        onChange={(e) =>
                          void updateActiveHole(r.hole, {
                            score: Number.parseInt(e.target.value, 10) || r.par,
                          })
                        }
                        className="w-12 rounded border px-1.5 py-0.5 font-bold"
                        style={{
                          backgroundColor: "var(--bg)",
                          borderColor: "var(--border)",
                        }}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <input
                        type="number"
                        min={0}
                        max={10}
                        value={r.putts ?? 2}
                        onChange={(e) =>
                          void updateActiveHole(r.hole, {
                            putts: Number.parseInt(e.target.value, 10) || 0,
                          })
                        }
                        className="w-12 rounded border px-1.5 py-0.5 font-bold"
                        style={{
                          backgroundColor: "var(--bg)",
                          borderColor: "var(--border)",
                        }}
                      />
                    </td>
                    <td className="py-1.5 pr-2">
                      <button
                        type="button"
                        onClick={() => {
                          const order: ("hit" | "left" | "right" | "na")[] = [
                            "hit",
                            "left",
                            "right",
                            "na",
                          ];
                          const next =
                            order[(order.indexOf(r.fir ?? "na") + 1) % order.length];
                          void updateActiveHole(r.hole, { fir: next });
                        }}
                        className="rounded border px-2 py-0.5 text-[10px] font-bold uppercase cursor-pointer"
                        style={{ borderColor: "var(--border)" }}
                      >
                        {r.fir ?? "na"}
                      </button>
                    </td>
                    <td className="py-1.5">
                      <button
                        type="button"
                        onClick={() => void updateActiveHole(r.hole, { gir: !r.gir })}
                        className="rounded border px-2 py-0.5 text-[10px] font-bold cursor-pointer"
                        style={{
                          backgroundColor: r.gir ? "var(--ok-bg)" : "transparent",
                          borderColor: r.gir ? "var(--ok)" : "var(--border)",
                          color: r.gir ? "var(--ok)" : "var(--text)",
                        }}
                      >
                        {r.gir ? "✓" : "—"}
                      </button>
                    </td>
                  </tr>
                ))}
                <tr className="font-black" style={{ backgroundColor: "var(--surface-muted)" }}>
                  <td className="py-2 pl-2">OUT / IN / TOT</td>
                  <td>
                    {activeSummary.front.par}/{activeSummary.back.par}/{activeSummary.total.par}
                  </td>
                  <td>
                    {activeSummary.front.score}/{activeSummary.back.score}/{activeSummary.total.score}
                  </td>
                  <td>
                    {activeSummary.front.putts}/{activeSummary.back.putts}/{activeSummary.total.putts}
                  </td>
                  <td>
                    {activeSummary.total.firHit}/{activeSummary.total.firChance}
                  </td>
                  <td>{activeSummary.total.girHit}/18</td>
                </tr>
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            Start logging scores on the <strong>Play</strong> tab to populate your live 18-hole End-of-Round transcription grid.
          </p>
        )}
      </section>

      {/* Multi-Platform Rounds & Shots Importer */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-extrabold">
              Import Rounds &amp; Shots
            </h2>
            <p className="text-[11px] font-medium" style={{ color: "var(--text-muted)" }}>
              Garmin Golf · 18Birdies · Golf Pad · Shot/Round CSV
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void handleLoadSample()}
              className="caddie-btn-secondary px-3 text-xs cursor-pointer"
            >
              <Sparkles className="h-3.5 w-3.5" />
              Sample
            </button>
            {rounds.length > 0 && (
              <button
                type="button"
                onClick={() => void handleExportBackup()}
                className="caddie-btn-secondary px-3 text-xs cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                Backup
              </button>
            )}
          </div>
        </div>

        <label
          className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed p-4 text-center text-sm font-bold"
          style={{
            backgroundColor: "var(--surface-muted)",
            borderColor: "var(--border)",
          }}
        >
          <FileJson className="h-5 w-5" style={{ color: "var(--primary)" }} />
          <span>Choose Export File(s) (.json or .csv)</span>
          <span className="text-[11px] font-normal" style={{ color: "var(--text-muted)" }}>
            Select multiple files at once (e.g. Garmin Golf-SCORECARD.json + Golf-SHOT.json)
          </span>
          <input
            type="file"
            accept="application/json,.json,text/csv,.csv"
            multiple
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </label>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="font-bold" style={{ color: "var(--text-muted)" }}>
            CSV Shot Distance Unit
          </span>
          <select
            value={csvUnitOverride}
            onChange={(e) => setCsvUnitOverride(e.target.value as "auto" | "yd" | "m")}
            className="h-9 rounded-lg border px-2 font-bold"
            style={{
              backgroundColor: "var(--bg)",
              borderColor: "var(--border)",
              color: "var(--text)",
            }}
          >
            <option value="auto">Auto-detect</option>
            <option value="yd">Yards</option>
            <option value="m">Metres</option>
          </select>
        </div>

        <details
          className="rounded-xl border p-3 text-xs"
          style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
        >
          <summary className="cursor-pointer font-extrabold">
            How to export from Garmin, 18Birdies, Golf Pad &amp; other apps
          </summary>
          <ul className="mt-2 list-disc space-y-1.5 pl-4 leading-relaxed" style={{ color: "var(--text-muted)" }}>
            <li>
              <strong>Garmin Golf:</strong> Request your archive at{" "}
              <a
                href="https://www.garmin.com/en-US/account/datamanagement/exportdata/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-0.5 font-bold underline"
                style={{ color: "var(--primary)" }}
              >
                Garmin Data Management
                <ExternalLink className="h-3 w-3" />
              </a>{" "}
              and upload <code>Golf-SCORECARD.json</code> / <code>Golf-SHOT.json</code> from <code>DI_CONNECT</code>.
            </li>
            <li>
              <strong>18Birdies:</strong> Settings → Account → Request My Data → upload <code>18Birdies_archive.json</code>.
            </li>
            <li>
              <strong>Golf Pad:</strong> Web dashboard → Rounds / Shots → <em>Export to CSV</em>.
            </li>
            <li>
              <strong>Arccos / Shot Scope / Golfshot / TheGrint:</strong> These apps do not offer public consumer APIs or direct bulk JSON exports yet — if you obtain a CSV report, drop it here and we&apos;ll parse it automatically.
            </li>
          </ul>
        </details>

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

      {/* Career Stats */}
      {careerStats && (
        <section className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          <div className="caddie-card p-3 text-center">
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Rounds
            </div>
            <div className="text-2xl font-black tabular-nums">{careerStats.count}</div>
          </div>
          <div className="caddie-card p-3 text-center">
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              {careerStats.avgScoreLabel}
            </div>
            <div className="text-2xl font-black tabular-nums">{careerStats.avgScore}</div>
          </div>
          <div className="caddie-card p-3 text-center">
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              Avg Putts
            </div>
            <div className="text-2xl font-black tabular-nums">{careerStats.avgPutts ?? "—"}</div>
          </div>
          <div className="caddie-card p-3 text-center">
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              FIR %
            </div>
            <div className="text-2xl font-black tabular-nums">{careerStats.firPct}</div>
          </div>
          <div className="caddie-card p-3 text-center">
            <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
              GIR %
            </div>
            <div className="text-2xl font-black tabular-nums">{careerStats.girPct}</div>
          </div>
        </section>
      )}

      {/* Past Rounds History */}
      <section className="caddie-card p-4 space-y-2.5">
        <h2 className="text-base font-extrabold">Past Rounds History</h2>
        {rounds.length === 0 ? (
          <p className="text-xs" style={{ color: "var(--text-muted)" }}>
            No rounds imported or saved yet.
          </p>
        ) : (
          <div className="space-y-2">
            {rounds.map((round) => {
              const delta = round.totalScore - round.totalPar;
              return (
                <details
                  key={round.id}
                  className="rounded-xl border p-3"
                  style={{ borderColor: "var(--border)" }}
                >
                  <summary className="flex cursor-pointer items-center justify-between gap-2 text-sm font-bold">
                    <div>
                      <span>{round.courseName}</span>
                      <span className="ml-2 text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                        {new Date(round.playedAt).toLocaleDateString()} ·{" "}
                        {round.holesPlayed ?? round.holes.length}h
                        {round.totalPutts ? ` · ${round.totalPutts} putts` : ""}
                        {round.roundHandicap !== undefined
                          ? ` · HCP ${round.roundHandicap}`
                          : ""}{" "}
                        · {round.source}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 tabular-nums">
                      <span className="rounded-full px-2.5 py-0.5 text-xs font-black" style={{ backgroundColor: "var(--surface-muted)" }}>
                        {round.totalScore} ({delta >= 0 ? `+${delta}` : delta})
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          void getDb().importedRounds.delete(round.id);
                        }}
                        className="rounded p-1 cursor-pointer"
                        style={{ color: "var(--danger)" }}
                        aria-label="Delete round"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </summary>
                  {round.holes.length > 0 && (
                    <div className="mt-2 grid grid-cols-6 gap-1 text-center text-[11px] tabular-nums sm:grid-cols-9">
                      {round.holes.map((h) => (
                        <div
                          key={h.hole}
                          className="rounded border p-1"
                          style={{
                            borderColor: "var(--border)",
                            backgroundColor:
                              h.score < h.par
                                ? "var(--ok-bg)"
                                : h.score > h.par + 1
                                  ? "var(--danger-bg)"
                                  : "var(--bg)",
                          }}
                        >
                          <div className="text-[9px] font-bold opacity-70">H{h.hole}</div>
                          <div className="font-black">{h.score}</div>
                        </div>
                      ))}
                    </div>
                  )}
                </details>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
