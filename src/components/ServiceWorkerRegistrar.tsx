"use client";

import { useEffect } from "react";
import { purgeExpiredCoursePacks, seedDefaultBagIfEmpty } from "@/lib/db";

export function ServiceWorkerRegistrar() {
  useEffect(() => {
    // Enforce GolfKit 24-hour course pack expiry and seed stock bag on first launch
    void purgeExpiredCoursePacks();
    void seedDefaultBagIfEmpty();

    const interval = window.setInterval(() => {
      void purgeExpiredCoursePacks();
    }, 5 * 60 * 1000);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js", { scope: "/" })
        .catch(() => {
          // Service worker registration can fail on non-HTTPS non-localhost origins
        });
    }

    return () => {
      window.clearInterval(interval);
    };
  }, []);

  return null;
}
