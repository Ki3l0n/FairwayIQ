"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Activity,
  ClipboardList,
  Compass,
  Flag,
  Map as MapIcon,
  Moon,
  Sun,
  Target,
  Wifi,
  WifiOff,
} from "lucide-react";
import type { ReactNode } from "react";
import { useSettings } from "./SettingsContext";

const NAV_ITEMS = [
  { href: "/", label: "Courses", icon: MapIcon },
  { href: "/play", label: "Play", icon: Compass },
  { href: "/green", label: "Green", icon: Target },
  { href: "/swing", label: "Swing", icon: Activity },
  { href: "/range", label: "Range", icon: Flag },
  { href: "/rounds", label: "Rounds", icon: ClipboardList },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { unit, toggleUnit, theme, toggleTheme, isOnline } = useSettings();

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
        <div className="mx-auto grid max-w-5xl grid-cols-6">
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
    </div>
  );
}
