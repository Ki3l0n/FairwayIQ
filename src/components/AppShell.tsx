"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ClipboardList,
  Compass,
  ExternalLink,
  Flag,
  KeyRound,
  Map as MapIcon,
  Moon,
  SlidersHorizontal,
  Sun,
  Target,
  Wifi,
  WifiOff,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useSettings } from "./SettingsContext";
import { OnboardingModal } from "./OnboardingModal";

const NAV_ITEMS = [
  { href: "/", label: "Courses", icon: MapIcon },
  { href: "/play", label: "Play", icon: Compass },
  { href: "/green", label: "Green", icon: Target },
  { href: "/swing", label: "Swing", icon: Activity },
  { href: "/range", label: "Range", icon: Flag },
  { href: "/fitting", label: "Fitting", icon: SlidersHorizontal },
  { href: "/rounds", label: "Rounds", icon: ClipboardList },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const {
    unit,
    toggleUnit,
    theme,
    toggleTheme,
    isOnline,
    golfKitReady,
    openSetupModal,
  } = useSettings();
  const [showQuitGolfModal, setShowQuitGolfModal] = useState(false);
  const [golfbidderUrl, setGolfbidderUrl] = useState(
    "https://www.golfbidder.com/sell-or-part-exchange",
  );
  const fittingTapRef = useRef<{ count: number; timer: number | null }>({
    count: 0,
    timer: null,
  });

  useEffect(() => {
    const tapState = fittingTapRef.current;
    return () => {
      if (tapState.timer !== null) {
        window.clearTimeout(tapState.timer);
      }
    };
  }, []);

  useEffect(() => {
    if (!showQuitGolfModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShowQuitGolfModal(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showQuitGolfModal]);

  const handleFittingTap = () => {
    const state = fittingTapRef.current;
    if (state.timer !== null) {
      window.clearTimeout(state.timer);
    }
    state.count += 1;
    if (state.count >= 5) {
      state.count = 0;
      state.timer = null;
      try {
        const raw = localStorage.getItem("fairwayiq_fitting_profile");
        const parsed = raw ? (JSON.parse(raw) as { region?: string }) : null;
        setGolfbidderUrl(
          parsed?.region === "uk"
            ? "https://www.golfbidder.co.uk/sell-or-part-exchange"
            : "https://www.golfbidder.com/sell-or-part-exchange",
        );
      } catch {
        setGolfbidderUrl("https://www.golfbidder.com/sell-or-part-exchange");
      }
      setShowQuitGolfModal(true);
      return;
    }
    state.timer = window.setTimeout(() => {
      state.count = 0;
      state.timer = null;
    }, 2500);
  };

  return (
    <div className="min-h-screen flex flex-col">
      <header
        className="sticky top-0 z-40 border-b backdrop-blur-md"
        style={{
          backgroundColor: "color-mix(in srgb, var(--surface) 92%, transparent)",
          borderColor: "var(--border)",
        }}
      >
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-3 sm:px-5">
          <Link href="/" className="flex items-center gap-2 font-extrabold tracking-tight">
            <span
              className="flex h-8 w-8 items-center justify-center rounded-lg"
              style={{ backgroundColor: "var(--primary)", color: "var(--primary-text)" }}
            >
              <Flag className="h-4 w-4" />
            </span>
            <span className="text-base sm:text-lg">FairwayIQ</span>
          </Link>

          <div className="flex items-center gap-1.5 sm:gap-2">
            <span
              className="inline-flex items-center gap-1 rounded-full px-2 py-1 text-[11px] font-bold"
              style={{
                backgroundColor: isOnline ? "var(--ok-bg)" : "var(--accent-bg)",
                color: isOnline ? "var(--ok)" : "var(--accent)",
              }}
              title={isOnline ? "Connected" : "Offline mode active"}
            >
              {isOnline ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
              <span className="hidden sm:inline">{isOnline ? "Online" : "Offline"}</span>
            </span>

            <button
              type="button"
              onClick={() => openSetupModal(golfKitReady ? 0 : 1)}
              className="inline-flex h-9 items-center gap-1 rounded-full border px-2.5 text-xs font-extrabold cursor-pointer"
              style={{
                backgroundColor: golfKitReady ? "var(--ok-bg)" : "var(--accent-bg)",
                borderColor: golfKitReady ? "var(--ok)" : "var(--accent)",
                color: golfKitReady ? "var(--ok)" : "var(--accent)",
              }}
              aria-label={golfKitReady ? "GolfKit setup and walkthrough" : "Connect GolfKit API key"}
              title={golfKitReady ? "GolfKit connected — open walkthrough" : "Connect your GolfKit API key"}
            >
              <KeyRound className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">{golfKitReady ? "Key" : "Setup"}</span>
            </button>

            <button
              type="button"
              onClick={toggleUnit}
              className="inline-flex h-9 items-center rounded-full border px-2.5 text-xs font-extrabold tracking-wide cursor-pointer"
              style={{
                backgroundColor: "var(--surface-muted)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
              aria-label="Toggle distance unit between metres and yards"
            >
              <span style={{ opacity: unit === "m" ? 1 : 0.45 }}>M</span>
              <span className="mx-1 opacity-40">/</span>
              <span style={{ opacity: unit === "yd" ? 1 : 0.45 }}>YD</span>
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full border cursor-pointer"
              style={{
                backgroundColor: "var(--surface-muted)",
                borderColor: "var(--border)",
                color: "var(--text)",
              }}
              aria-label={theme === "sunlight" ? "Switch to dark mode" : "Switch to sunlight mode"}
              title={theme === "sunlight" ? "Sunlight Mode (tap for Dark)" : "Dark Mode (tap for Sunlight)"}
            >
              {theme === "sunlight" ? (
                <Sun className="h-4 w-4 text-amber-600" />
              ) : (
                <Moon className="h-4 w-4 text-emerald-300" />
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-3 py-4 sm:px-5 pb-safe-nav">
        {children}
      </main>

      <nav
        className="fixed bottom-0 left-0 right-0 z-40 border-t"
        style={{
          backgroundColor: "var(--surface)",
          borderColor: "var(--border)",
          paddingBottom: "env(safe-area-inset-bottom, 0px)",
        }}
        aria-label="Primary Navigation"
      >
        <div className="mx-auto grid max-w-5xl grid-cols-7">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.href === "/"
                ? pathname === "/"
                : pathname.startsWith(item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={item.href === "/fitting" ? handleFittingTap : undefined}
                className="flex min-h-[58px] flex-col items-center justify-center gap-0.5 text-[10px] sm:text-xs font-bold transition-colors"
                style={{
                  color: active ? "var(--primary)" : "var(--text-muted)",
                  borderTop: active
                    ? "3px solid var(--primary)"
                    : "3px solid transparent",
                }}
              >
                <Icon className="h-5 w-5" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      {showQuitGolfModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="quit-golf-title"
          onClick={() => setShowQuitGolfModal(false)}
        >
          <div
            className="w-full max-w-sm rounded-2xl border p-5 shadow-2xl space-y-4"
            style={{
              backgroundColor: "var(--surface)",
              borderColor: "var(--border)",
              color: "var(--text)",
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <span
                className="rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider"
                style={{
                  backgroundColor: "var(--danger-bg)",
                  color: "var(--danger)",
                }}
              >
                Caddie Intervention
              </span>
              <button
                type="button"
                onClick={() => setShowQuitGolfModal(false)}
                className="rounded-full p-1 cursor-pointer hover:opacity-75"
                style={{ color: "var(--text-muted)" }}
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2">
              <h2 id="quit-golf-title" className="text-xl font-extrabold tracking-tight">
                Time to Give Up Golf?
              </h2>
              <p className="text-sm leading-relaxed" style={{ color: "var(--text-muted)" }}>
                If you&apos;ve tapped <strong>Fitting</strong> five times looking for a miracle, maybe it&apos;s not the shaft flex… maybe it&apos;s time to cash out before the next triple bogey and take up bowling.
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <a
                href={golfbidderUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="caddie-btn-primary w-full gap-2 text-sm"
              >
                <span>Sell My Clubs on Golfbidder</span>
                <ExternalLink className="h-4 w-4" />
              </a>
              <button
                type="button"
                onClick={() => setShowQuitGolfModal(false)}
                className="caddie-btn-secondary w-full text-xs cursor-pointer"
              >
                Fine, I&apos;ll shoot 72 next round
              </button>
            </div>
          </div>
        </div>
      )}
      <OnboardingModal />
    </div>
  );
}
