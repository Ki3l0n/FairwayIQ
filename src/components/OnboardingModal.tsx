"use client";

import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Compass,
  ExternalLink,
  Eye,
  EyeOff,
  Flag,
  KeyRound,
  Loader2,
  Map as MapIcon,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useState } from "react";
import { useSettings } from "./SettingsContext";
import {
  clearStoredGolfKitKey,
  GOLFKIT_KEY_HEADER,
  setCompletedOnboarding,
  setStoredGolfKitKey,
} from "@/lib/golfkit-client-auth";

const TOTAL_STEPS = 4;

export function OnboardingModal() {
  const router = useRouter();
  const {
    unit,
    setUnit,
    theme,
    setTheme,
    hasUserGolfKitKey,
    serverKeyConfigured,
    maskedUserKey,
    setupModalOpen,
    setupModalInitialStep,
    closeSetupModal,
    refreshGolfKitAuth,
  } = useSettings();

  const [step, setStep] = useState(0);
  const [keyInput, setKeyInput] = useState("");
  const [showKey, setShowKey] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifyMsg, setVerifyMsg] = useState<{
    type: "ok" | "err";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (setupModalOpen) {
      setStep(setupModalInitialStep);
      setVerifyMsg(null);
    }
  }, [setupModalOpen, setupModalInitialStep]);

  useEffect(() => {
    if (!setupModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setCompletedOnboarding(true);
        closeSetupModal();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setupModalOpen, closeSetupModal]);

  if (!setupModalOpen) return null;

  const finishOnboarding = (navigateTo?: string) => {
    setCompletedOnboarding(true);
    closeSetupModal();
    if (navigateTo) router.push(navigateTo);
  };

  const handleVerifyAndSave = async () => {
    const trimmed = keyInput.trim();
    if (!trimmed) return;
    setVerifying(true);
    setVerifyMsg(null);
    try {
      const res = await fetch("/api/golf/verify-key", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          [GOLFKIT_KEY_HEADER]: trimmed,
        },
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(
          json?.error?.message ?? "Could not verify that GolfKit API key.",
        );
      }
      setStoredGolfKitKey(trimmed);
      refreshGolfKitAuth();
      setKeyInput("");
      setVerifyMsg({
        type: "ok",
        text: `Connected! Verified ${json.maskedKey ?? "your GolfKit key"} ($0.00 auth check).`,
      });
    } catch (err) {
      setVerifyMsg({
        type: "err",
        text:
          err instanceof Error
            ? err.message
            : "Verification failed. Double-check your key and try again.",
      });
    } finally {
      setVerifying(false);
    }
  };

  const handleClearKey = () => {
    clearStoredGolfKitKey();
    refreshGolfKitAuth();
    setVerifyMsg({
      type: "ok",
      text: "Removed your saved GolfKit key from this browser.",
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-3 sm:p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-title"
      onClick={() => finishOnboarding()}
    >
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-2xl border shadow-2xl overflow-hidden"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
          color: "var(--text)",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top bar */}
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="flex items-center gap-2">
            <span
              className="flex h-7 w-7 items-center justify-center rounded-lg"
              style={{
                backgroundColor: "var(--primary)",
                color: "var(--primary-text)",
              }}
            >
              <Flag className="h-3.5 w-3.5" />
            </span>
            <div>
              <h2 id="onboarding-title" className="text-sm font-extrabold leading-tight">
                {step === 0 && "Welcome to FairwayIQ"}
                {step === 1 && "Connect Your GolfKit Account"}
                {step === 2 && "How a Round Works"}
                {step === 3 && "Install on Your Phone"}
              </h2>
              <div className="text-[10px] font-bold" style={{ color: "var(--text-muted)" }}>
                Step {step + 1} of {TOTAL_STEPS}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => finishOnboarding()}
            className="rounded-full p-1.5 cursor-pointer hover:opacity-75"
            style={{ color: "var(--text-muted)" }}
            aria-label="Close setup walkthrough"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Step body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
          {step === 0 && (
            <>
              <p className="text-sm font-semibold leading-relaxed">
                Your offline-first golf GPS caddie, 3D green reader, swing analyzer, and club fitting lab — running right in your browser.
              </p>

              <div className="grid gap-2.5 sm:grid-cols-2">
                <div
                  className="rounded-xl border p-3 space-y-1.5"
                  style={{ backgroundColor: "var(--ok-bg)", borderColor: "var(--ok)" }}
                >
                  <div className="flex items-center gap-1.5 font-extrabold" style={{ color: "var(--ok)" }}>
                    <CheckCircle2 className="h-4 w-4" />
                    Works Immediately (Free)
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                    <li>Garmin R10, TrackMan, Rapsodo &amp; Mevo+ CSV/OCR</li>
                    <li>Scorecard photo OCR, Garmin, 18Birdies &amp; Golf Pad</li>
                    <li>Club Fitting &amp; Trade-In Lab (Beta)</li>
                    <li>Live GPS &amp; 3D green reader once cached</li>
                  </ul>
                </div>

                <div
                  className="rounded-xl border p-3 space-y-1.5"
                  style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
                >
                  <div className="flex items-center gap-1.5 font-extrabold">
                    <KeyRound className="h-4 w-4" style={{ color: "var(--primary)" }} />
                    Uses Your GolfKit Key
                  </div>
                  <ul className="list-disc pl-4 space-y-0.5 text-[11px]" style={{ color: "var(--text-muted)" }}>
                    <li>Search ~33,000 golf courses worldwide</li>
                    <li>Download offline GPS &amp; scorecard packs (12mo) + 24h 3D greens</li>
                    <li>AI swing video analysis &amp; shot tracer</li>
                  </ul>
                </div>
              </div>

              <div
                className="rounded-xl border p-3 space-y-2.5"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <div className="font-extrabold">Quick Preferences</div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                      Distance Unit
                    </div>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: "var(--border)" }}>
                      <button
                        type="button"
                        onClick={() => setUnit("m")}
                        className="rounded-md py-1.5 font-extrabold cursor-pointer"
                        style={{
                          backgroundColor: unit === "m" ? "var(--primary)" : "transparent",
                          color: unit === "m" ? "var(--primary-text)" : "var(--text)",
                        }}
                      >
                        Metres
                      </button>
                      <button
                        type="button"
                        onClick={() => setUnit("yd")}
                        className="rounded-md py-1.5 font-extrabold cursor-pointer"
                        style={{
                          backgroundColor: unit === "yd" ? "var(--primary)" : "transparent",
                          color: unit === "yd" ? "var(--primary-text)" : "var(--text)",
                        }}
                      >
                        Yards
                      </button>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <div className="text-[10px] font-bold uppercase" style={{ color: "var(--text-muted)" }}>
                      Display Mode
                    </div>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border p-0.5" style={{ borderColor: "var(--border)" }}>
                      <button
                        type="button"
                        onClick={() => setTheme("sunlight")}
                        className="rounded-md py-1.5 font-extrabold cursor-pointer"
                        style={{
                          backgroundColor: theme === "sunlight" ? "var(--primary)" : "transparent",
                          color: theme === "sunlight" ? "var(--primary-text)" : "var(--text)",
                        }}
                      >
                        Sunlight
                      </button>
                      <button
                        type="button"
                        onClick={() => setTheme("dark")}
                        className="rounded-md py-1.5 font-extrabold cursor-pointer"
                        style={{
                          backgroundColor: theme === "dark" ? "var(--primary)" : "transparent",
                          color: theme === "dark" ? "var(--primary-text)" : "var(--text)",
                        }}
                      >
                        Dark
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}

          {step === 1 && (
            <>
              {serverKeyConfigured && !hasUserGolfKitKey && (
                <div
                  className="rounded-xl border p-3 text-xs font-semibold"
                  style={{ backgroundColor: "var(--ok-bg)", borderColor: "var(--ok)", color: "var(--ok)" }}
                >
                  A server-side GolfKit key is already configured on this instance. You can optionally enter your own key below to override it.
                </div>
              )}

              {hasUserGolfKitKey && (
                <div
                  className="flex items-center justify-between gap-2 rounded-xl border p-3"
                  style={{ backgroundColor: "var(--ok-bg)", borderColor: "var(--ok)" }}
                >
                  <div className="flex items-center gap-2 font-bold" style={{ color: "var(--ok)" }}>
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>Connected: {maskedUserKey}</span>
                  </div>
                  <button
                    type="button"
                    onClick={handleClearKey}
                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold cursor-pointer"
                    style={{ color: "var(--danger)", backgroundColor: "var(--surface)" }}
                  >
                    <Trash2 className="h-3 w-3" />
                    Remove
                  </button>
                </div>
              )}

              <div
                className="rounded-xl border p-3 space-y-2"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <div className="font-extrabold">Bring Your Own GolfKit Key (takes ~1 minute)</div>
                <ol className="list-decimal pl-4 space-y-1 leading-relaxed" style={{ color: "var(--text-muted)" }}>
                  <li>
                    Open{" "}
                    <a
                      href="https://golfkit.dev/app"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-0.5 font-bold underline"
                      style={{ color: "var(--primary)" }}
                    >
                      golfkit.dev/app
                      <ExternalLink className="h-3 w-3" />
                    </a>{" "}
                    and sign in or create an account.
                  </li>
                  <li>
                    Create an API key (keys start with <code>gk_live_</code> and are shown once). Add a few dollars of prepaid balance — a full 18-hole pack typically costs just cents.
                  </li>
                  <li>Paste it below and tap <strong>Verify &amp; Save Key</strong> (uses a free $0.00 auth check).</li>
                </ol>
              </div>

              <div className="space-y-2">
                <label className="block font-bold" style={{ color: "var(--text-muted)" }}>
                  GolfKit API Key
                </label>
                <div className="flex gap-1.5">
                  <div className="relative flex-1">
                    <input
                      type={showKey ? "text" : "password"}
                      value={keyInput}
                      onChange={(e) => setKeyInput(e.target.value)}
                      placeholder="gk_live_..."
                      autoComplete="off"
                      spellCheck={false}
                      className="h-11 w-full rounded-xl border px-3 pr-10 font-mono text-xs outline-none"
                      style={{
                        backgroundColor: "var(--bg)",
                        borderColor: "var(--border)",
                        color: "var(--text)",
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => setShowKey((prev) => !prev)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer"
                      style={{ color: "var(--text-muted)" }}
                      aria-label={showKey ? "Hide API key" : "Show API key"}
                    >
                      {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={verifying || !keyInput.trim()}
                    onClick={() => void handleVerifyAndSave()}
                    className="caddie-btn-primary px-4 text-xs cursor-pointer shrink-0"
                  >
                    {verifying ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      "Verify & Save"
                    )}
                  </button>
                </div>
              </div>

              {verifyMsg && (
                <div
                  className="rounded-lg px-3 py-2 text-xs font-semibold"
                  style={{
                    backgroundColor:
                      verifyMsg.type === "ok" ? "var(--ok-bg)" : "var(--danger-bg)",
                    color: verifyMsg.type === "ok" ? "var(--ok)" : "var(--danger)",
                  }}
                >
                  {verifyMsg.text}
                </div>
              )}

              <div
                className="flex items-start gap-2 rounded-xl p-3 text-[11px] leading-relaxed"
                style={{ backgroundColor: "var(--surface-muted)", color: "var(--text-muted)" }}
              >
                <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--primary)" }} />
                <span>
                  <strong>Privacy first:</strong> Your key is stored only in your browser&apos;s <code>localStorage</code> and sent over HTTPS per request — never logged, saved, or shared on the FairwayIQ server. You can skip this step and still use TrackMan, 18Birdies, and Club Fitting immediately.
                </span>
              </div>
            </>
          )}

          {step === 2 && (
            <div className="space-y-2.5">
              <div
                className="flex items-start gap-3 rounded-xl border p-3"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <MapIcon className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--primary)" }} />
                <div>
                  <div className="font-extrabold">1. Pre-Round (Courses)</div>
                  <p className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                    Search your course, pick your tee box, and download an offline pack (GPS &amp; scorecards retained up to 12 months; real-time 3D greens &amp; elevation expire after 24 hours).
                  </p>
                </div>
              </div>

              <div
                className="flex items-start gap-3 rounded-xl border p-3"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <Compass className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--primary)" }} />
                <div>
                  <div className="font-extrabold">2. On-Course Offline (Play &amp; Green)</div>
                  <p className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                    Get live GPS yardages to front/middle/back and hazards, log shots, check Smart Club Caddie picks, and read 3D green contours with <strong>zero signal and zero API calls</strong>.
                  </p>
                </div>
              </div>

              <div
                className="flex items-start gap-3 rounded-xl border p-3"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <Sparkles className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--primary)" }} />
                <div>
                  <div className="font-extrabold">3. Post-Round &amp; Practice (Range, Swing, Fitting, Rounds)</div>
                  <p className="mt-0.5" style={{ color: "var(--text-muted)" }}>
                    Import Garmin R10 / TrackMan / Rapsodo sessions, Garmin Golf, 18Birdies &amp; Golf Pad rounds, pair swing videos, and let the <strong>Club Fitting Lab (Beta)</strong> spot gaps and trade-in upgrades.
                  </p>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-3">
              <div
                className="flex items-start gap-3 rounded-xl border p-3"
                style={{ backgroundColor: "var(--bg)", borderColor: "var(--border)" }}
              >
                <Smartphone className="mt-0.5 h-5 w-5 shrink-0" style={{ color: "var(--primary)" }} />
                <div className="space-y-1.5">
                  <div className="font-extrabold">Add FairwayIQ to Your Home Screen</div>
                  <p style={{ color: "var(--text-muted)" }}>
                    Installing as a PWA caches the entire app shell so it boots cleanly on the first tee even without mobile coverage.
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-[11px]">
                    <li>
                      <strong>iPhone (Safari):</strong> Tap <strong>Share</strong> (↑) → <strong>Add to Home Screen</strong> → <strong>Add</strong>.
                    </li>
                    <li>
                      <strong>Android (Chrome):</strong> Tap <strong>⋮</strong> → <strong>Install app</strong> (or <strong>Add to Home screen</strong>).
                    </li>
                  </ul>
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  onClick={() => finishOnboarding("/")}
                  className="caddie-btn-primary w-full text-xs cursor-pointer"
                >
                  Start Exploring Courses
                </button>
                <button
                  type="button"
                  onClick={() => finishOnboarding("/range")}
                  className="caddie-btn-secondary w-full text-xs cursor-pointer"
                >
                  Try Range &amp; Sample Data
                </button>
              </div>
              <p className="text-center text-[11px]" style={{ color: "var(--text-muted)" }}>
                Re-open this walkthrough or update your GolfKit key anytime using the <strong>Setup / Key</strong> button in the header.
              </p>
            </div>
          )}
        </div>

        {/* Footer nav */}
        <div
          className="flex items-center justify-between border-t px-4 py-3"
          style={{ borderColor: "var(--border)" }}
        >
          <div className="flex items-center gap-1.5">
            {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setStep(i)}
                className="h-2 rounded-full transition-all cursor-pointer"
                style={{
                  width: i === step ? "20px" : "8px",
                  backgroundColor: i === step ? "var(--primary)" : "var(--border)",
                }}
                aria-label={`Go to step ${i + 1}`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            {step > 0 ? (
              <button
                type="button"
                onClick={() => setStep((s) => Math.max(0, s - 1))}
                className="caddie-btn-secondary min-h-[36px] px-3 text-xs cursor-pointer"
              >
                Back
              </button>
            ) : (
              <button
                type="button"
                onClick={() => finishOnboarding()}
                className="px-2 py-1.5 text-xs font-bold cursor-pointer"
                style={{ color: "var(--text-muted)" }}
              >
                Skip
              </button>
            )}
            {step < TOTAL_STEPS - 1 && (
              <button
                type="button"
                onClick={() => setStep((s) => Math.min(TOTAL_STEPS - 1, s + 1))}
                className="caddie-btn-primary min-h-[36px] px-4 text-xs cursor-pointer"
              >
                {step === 1 && !hasUserGolfKitKey && !serverKeyConfigured
                  ? "Skip for now"
                  : "Next"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
