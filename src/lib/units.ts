import type { UnitSystem } from "./types.ts";

export const METRES_PER_YARD = 0.9144;
export const YARDS_PER_METRE = 1 / METRES_PER_YARD;
export const FEET_PER_METRE = 3.28084;
export const MPH_PER_MPS = 2.23694;
export const KMH_PER_MPS = 3.6;

export function yardsToMetres(yards: number): number {
  return yards * METRES_PER_YARD;
}

export function metresToYards(metres: number): number {
  return metres * YARDS_PER_METRE;
}

export function toDisplayDistance(metres: number, unit: UnitSystem): number {
  return unit === "yd" ? metresToYards(metres) : metres;
}

export function formatDistance(
  metres: number | undefined | null,
  unit: UnitSystem,
  decimals = 0,
): string {
  if (metres === undefined || metres === null || Number.isNaN(metres)) {
    return "—";
  }
  const value = toDisplayDistance(metres, unit);
  const label = unit === "yd" ? "yd" : "m";
  return `${value.toFixed(decimals)}${label}`;
}

export function formatShortDistance(
  metres: number | undefined | null,
  unit: UnitSystem,
): string {
  if (metres === undefined || metres === null || Number.isNaN(metres)) {
    return "—";
  }
  return String(Math.round(toDisplayDistance(metres, unit)));
}

export function formatLateral(
  sideM: number | undefined | null,
  unit: UnitSystem,
): string {
  if (sideM === undefined || sideM === null || Number.isNaN(sideM)) {
    return "—";
  }
  const absVal = Math.abs(toDisplayDistance(sideM, unit));
  if (absVal < 0.3) {
    return `0${unit}`;
  }
  const dir = sideM > 0 ? "R" : "L";
  return `${absVal.toFixed(1)}${unit} ${dir}`;
}

export function formatSpeed(
  mps: number | undefined | null,
  unit: UnitSystem,
): string {
  if (mps === undefined || mps === null || Number.isNaN(mps)) {
    return "—";
  }
  if (unit === "yd") {
    return `${(mps * MPH_PER_MPS).toFixed(1)} mph`;
  }
  return `${(mps * KMH_PER_MPS).toFixed(1)} km/h`;
}

export function formatCountdown(expiresAt: number, now: number = Date.now()): string {
  const remainingMs = expiresAt - now;
  if (remainingMs <= 0) {
    return "Expired";
  }
  const totalMinutes = Math.floor(remainingMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) {
    return `${hours}h ${minutes}m`;
  }
  return `${Math.max(1, minutes)}m`;
}
