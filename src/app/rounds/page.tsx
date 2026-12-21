"use client";

import { useLiveQuery } from "dexie-react-hooks";
import {
  Check,
  Copy,
  FileJson,
  Save,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useMemo, useState } from "react";
import { getDb } from "@/lib/db";
import {
  createSample18BirdiesExport,
  parse18BirdiesJson,
} from "@/lib/importers/eighteen-birdies";
import type { ActiveRound, ImportedRound, ImportedRoundHole } from "@/lib/types";

export default function RoundsPage() {
  const [importMsg, setImportMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);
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
    const file = e.target.files?.[0];
    if (!file) return;
    setImportMsg(null);
    try {
      const text = await file.text();
      const { rounds: parsedRounds, shots: parsedShots } = parse18BirdiesJson(text);
      if (parsedRounds.length === 0) {
        throw new Error("No valid rounds found in that JSON file.");
      }
      await getDb().importedRounds.bulkPut(parsedRounds);
      if (parsedShots.length > 0) {
        await getDb().onCourseShots.bulkPut(parsedShots);
      }
      setImportMsg({
        type: "ok",
        text:
          parsedShots.length > 0
            ? `Imported ${parsedRounds.length} round(s) and ${parsedShots.length} GPS shot(s) from 18Birdies archive.`
            : `Imported ${parsedRounds.length} round(s) from 18Birdies export.`,
      });
    } catch (err) {
      setImportMsg({
        type: "err",
        text: err instanceof Error ? err.message : "Failed to parse 18Birdies JSON.",
      });
    } finally {
      e.target.value = "";
    }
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

      {/* 18Birdies JSON Importer */}
      <section className="caddie-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-base font-extrabold">18Birdies JSON Importer</h2>
          <button
            type="button"
            onClick={() => void handleLoadSample()}
            className="caddie-btn-secondary px-3 text-xs cursor-pointer"
          >
            <Sparkles className="h-3.5 w-3.5" />
            Load Sample Export
          </button>
        </div>

        <label
          className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed p-4 text-sm font-bold"
          style={{
            backgroundColor: "var(--surface-muted)",
            borderColor: "var(--border)",
          }}
        >
          <FileJson className="h-5 w-5" style={{ color: "var(--primary)" }} />
          <span>Choose 18Birdies Export (.json)</span>
          <input
            type="file"
            accept="application/json,.json"
            onChange={(e) => void handleImportFile(e)}
            className="hidden"
          />
        </label>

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
