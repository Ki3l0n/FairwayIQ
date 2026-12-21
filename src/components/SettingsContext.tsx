"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type { ThemeMode, UnitSystem } from "@/lib/types";
import {
  getStoredGolfKitKey,
  hasCompletedOnboarding,
} from "@/lib/golfkit-client-auth";
import { maskGolfKitKey } from "@/lib/golfkit-byok";

interface SettingsContextValue {
  unit: UnitSystem;
  setUnit: (unit: UnitSystem) => void;
  toggleUnit: () => void;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  activeCourseId: string | null;
  setActiveCourseId: (id: string | null) => void;
  activeHole: number;
  setActiveHole: (hole: number) => void;
  stimpFt: number;
  setStimpFt: (stimp: number) => void;
  isOnline: boolean;
  hasUserGolfKitKey: boolean;
  serverKeyConfigured: boolean;
  golfKitReady: boolean;
  maskedUserKey: string;
  setupModalOpen: boolean;
  setupModalInitialStep: number;
  openSetupModal: (step?: number) => void;
  closeSetupModal: () => void;
  refreshGolfKitAuth: () => void;
}

const SettingsContext = createContext<SettingsContextValue | null>(null);

const STORAGE_KEYS = {
  unit: "fairwayiq_unit",
  theme: "fairwayiq_theme",
  courseId: "fairwayiq_active_course_id",
  hole: "fairwayiq_active_hole",
  stimp: "fairwayiq_stimp_ft",
};

export function SettingsProvider({ children }: { children: ReactNode }) {
  const [unit, setUnitState] = useState<UnitSystem>("m");
  const [theme, setThemeState] = useState<ThemeMode>("sunlight");
  const [activeCourseId, setActiveCourseIdState] = useState<string | null>(null);
  const [activeHole, setActiveHoleState] = useState<number>(1);
  const [stimpFt, setStimpFtState] = useState<number>(10);
  const [isOnline, setIsOnline] = useState<boolean>(true);
  const [hasUserGolfKitKey, setHasUserGolfKitKey] = useState<boolean>(false);
  const [maskedUserKey, setMaskedUserKey] = useState<string>("");
  const [serverKeyConfigured, setServerKeyConfigured] = useState<boolean>(false);
  const [setupModalOpen, setSetupModalOpen] = useState<boolean>(false);
  const [setupModalInitialStep, setSetupModalInitialStep] = useState<number>(0);

  const refreshGolfKitAuth = useCallback(() => {
    const key = getStoredGolfKitKey();
    setHasUserGolfKitKey(Boolean(key));
    setMaskedUserKey(key ? maskGolfKitKey(key) : "");
  }, []);

  const openSetupModal = useCallback((step = 0) => {
    setSetupModalInitialStep(step);
    setSetupModalOpen(true);
  }, []);

  const closeSetupModal = useCallback(() => {
    setSetupModalOpen(false);
  }, []);

  useEffect(() => {
    refreshGolfKitAuth();
    if (!hasCompletedOnboarding()) {
      setSetupModalInitialStep(0);
      setSetupModalOpen(true);
    }
    fetch("/api/golf/config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { serverKeyConfigured?: boolean } | null) => {
        if (data && typeof data.serverKeyConfigured === "boolean") {
          setServerKeyConfigured(data.serverKeyConfigured);
        }
      })
      .catch(() => {
        // Offline or unreachable — keep false default
      });
  }, [refreshGolfKitAuth]);

  useEffect(() => {
    try {
      const savedUnit = localStorage.getItem(STORAGE_KEYS.unit);
      if (savedUnit === "m" || savedUnit === "yd") setUnitState(savedUnit);

      const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
      if (savedTheme === "sunlight" || savedTheme === "dark") {
        setThemeState(savedTheme);
      }

      const savedCourse = localStorage.getItem(STORAGE_KEYS.courseId);
      if (savedCourse) setActiveCourseIdState(savedCourse);

      const savedHole = Number.parseInt(
        localStorage.getItem(STORAGE_KEYS.hole) ?? "1",
        10,
      );
      if (Number.isInteger(savedHole) && savedHole >= 1 && savedHole <= 36) {
        setActiveHoleState(savedHole);
      }

      const savedStimp = Number.parseFloat(
        localStorage.getItem(STORAGE_KEYS.stimp) ?? "10",
      );
      if (Number.isFinite(savedStimp) && savedStimp >= 6 && savedStimp <= 15) {
        setStimpFtState(savedStimp);
      }
    } catch {
      // Ignore storage errors in restricted browsing modes
    }

    setIsOnline(navigator.onLine);
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const setUnit = useCallback((next: UnitSystem) => {
    setUnitState(next);
    try {
      localStorage.setItem(STORAGE_KEYS.unit, next);
    } catch {}
  }, []);

  const toggleUnit = useCallback(() => {
    setUnitState((prev) => {
      const next: UnitSystem = prev === "m" ? "yd" : "m";
      try {
        localStorage.setItem(STORAGE_KEYS.unit, next);
      } catch {}
      return next;
    });
  }, []);

  const setTheme = useCallback((next: ThemeMode) => {
    setThemeState(next);
    try {
      localStorage.setItem(STORAGE_KEYS.theme, next);
    } catch {}
  }, []);

  const toggleTheme = useCallback(() => {
    setThemeState((prev) => {
      const next: ThemeMode = prev === "sunlight" ? "dark" : "sunlight";
      try {
        localStorage.setItem(STORAGE_KEYS.theme, next);
      } catch {}
      return next;
    });
  }, []);

  const setActiveCourseId = useCallback((id: string | null) => {
    setActiveCourseIdState(id);
    try {
      if (id) localStorage.setItem(STORAGE_KEYS.courseId, id);
      else localStorage.removeItem(STORAGE_KEYS.courseId);
    } catch {}
  }, []);

  const setActiveHole = useCallback((hole: number) => {
    const clamped = Math.max(1, Math.min(36, Math.round(hole)));
    setActiveHoleState(clamped);
    try {
      localStorage.setItem(STORAGE_KEYS.hole, String(clamped));
    } catch {}
  }, []);

  const setStimpFt = useCallback((stimp: number) => {
    const clamped = Math.max(6, Math.min(15, stimp));
    setStimpFtState(clamped);
    try {
      localStorage.setItem(STORAGE_KEYS.stimp, String(clamped));
    } catch {}
  }, []);

  const golfKitReady = hasUserGolfKitKey || serverKeyConfigured;

  const value = useMemo(
    () => ({
      unit,
      setUnit,
      toggleUnit,
      theme,
      setTheme,
      toggleTheme,
      activeCourseId,
      setActiveCourseId,
      activeHole,
      setActiveHole,
      stimpFt,
      setStimpFt,
      isOnline,
      hasUserGolfKitKey,
      serverKeyConfigured,
      golfKitReady,
      maskedUserKey,
      setupModalOpen,
      setupModalInitialStep,
      openSetupModal,
      closeSetupModal,
      refreshGolfKitAuth,
    }),
    [
      unit,
      setUnit,
      toggleUnit,
      theme,
      setTheme,
      toggleTheme,
      activeCourseId,
      setActiveCourseId,
      activeHole,
      setActiveHole,
      stimpFt,
      setStimpFt,
      isOnline,
      hasUserGolfKitKey,
      serverKeyConfigured,
      golfKitReady,
      maskedUserKey,
      setupModalOpen,
      setupModalInitialStep,
      openSetupModal,
      closeSetupModal,
      refreshGolfKitAuth,
    ],
  );

  return (
    <SettingsContext.Provider value={value}>
      {children}
    </SettingsContext.Provider>
  );
}

export function useSettings(): SettingsContextValue {
  const ctx = useContext(SettingsContext);
  if (!ctx) {
    throw new Error("useSettings must be used inside SettingsProvider");
  }
  return ctx;
}
