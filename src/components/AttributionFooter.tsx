"use client";

export function AttributionFooter({
  attributions,
  elevationAttribution,
  showMapbox = false,
  termsVersion,
}: {
  attributions?: string[];
  elevationAttribution?: string;
  showMapbox?: boolean;
  termsVersion?: string;
}) {
  const list = new Set<string>(attributions ?? []);
  if (elevationAttribution && elevationAttribution.trim().length > 0) {
    list.add(elevationAttribution.trim());
  }
  if (list.size === 0 && !showMapbox) {
    list.add("Course & hole data via GolfKit API");
  }

  return (
    <footer
      className="mt-4 rounded-xl border px-3 py-2.5 text-[11px] leading-relaxed"
      style={{
        backgroundColor: "var(--surface-muted)",
        borderColor: "var(--border)",
        color: "var(--text-muted)",
      }}
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="font-bold">Data & Attribution:</span>
        {Array.from(list).map((item) => (
          <span key={item}>{item}</span>
        ))}
        {showMapbox && (
          <>
            <span>© Mapbox © OpenStreetMap</span>
            <a
              href="https://www.mapbox.com/map-feedback/"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold"
              style={{ color: "var(--primary)" }}
            >
              Improve this map
            </a>
          </>
        )}
        {termsVersion && (
          <span className="opacity-75">· Terms {termsVersion}</span>
        )}
      </div>
      <p className="mt-1 opacity-80">
        Real-time course &amp; green packs auto-expire after 24 hours per GolfKit API terms. Your logged shots, TrackMan sessions, swing analyses, and 18Birdies history stay permanently on this device.
      </p>
    </footer>
  );
}
