import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { AppShell } from "@/components/AppShell";
import { ServiceWorkerRegistrar } from "@/components/ServiceWorkerRegistrar";
import { SettingsProvider } from "@/components/SettingsContext";

export const metadata: Metadata = {
  title: "FairwayIQ — GolfKit GPS Caddie & Performance PWA",
  description:
    "Mobile-first offline golf GPS caddie, 3D green-reading assistant, swing video analyzer with TrackMan timestamp sync, and 18Birdies round tracker powered by GolfKit.",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "FairwayIQ",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b4a2b",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" data-theme="sunlight" suppressHydrationWarning>
      <body>
        <SettingsProvider>
          <ServiceWorkerRegistrar />
          <AppShell>{children}</AppShell>
        </SettingsProvider>
      </body>
    </html>
  );
}
