# FairwayIQ

**Offline-first golf GPS caddie, 3D green-reading assistant, swing video analyzer, and TrackMan / 18Birdies performance tracker PWA** powered by the [GolfKit API](https://api.golfkit.dev/llms.txt) and Cloudflare Workers.

> **Live Demo (BYOK):** [fairwayiq.adrian-account-638.workers.dev](https://fairwayiq.adrian-account-638.workers.dev) — bring your own GolfKit API key from [golfkit.dev/app](https://golfkit.dev/app) (stored only in your browser).

## Features

- **24-Hour Offline Course Packs (`/`)** — Search courses, inspect tees and scorecards, and download full 18-hole packs (geometry, hazards, elevation, and 3D green grids where available) into IndexedDB with automatic 24-hour expiration and offline flyover preview.
- **100% Offline Live GPS Caddie (`/play`)** — Hardware `navigator.geolocation.watchPosition` Haversine distances to front, middle, and back green coordinates plus bunker/water hazards, smart club recommendations (TrackMan range carry vs. real on-course average), one-tap shot logging, auto-next-tee prompts, and quick hole scoring. Zero GolfKit API calls during play.
- **Offline 3D Green Reader (`/green`)** — Interactive contour heatmap powered by cached `get_green_3d` height grids. Tap ball and pin positions for slope percentage, elevation change, Stimpmeter-adjusted "plays like" distance, break direction, and aim offset in cups — with a manual notes fallback for courses without LiDAR surveys.
- **Swing Video Analyzer with TrackMan Sync (`/swing`)** — Extracts recording timestamps from uploaded phone videos (`MP4 mvhd` or `file.lastModified`) with a manual clock-offset slider, auto-pairs clips with TrackMan shots (`±15s`), obtains explicit user consent, and runs GolfKit's async swing analysis and optional shot tracer pipeline.
- **TrackMan Importer & Gap Dashboard (`/range`)** —
  - **Screenshots (AI OCR)**: Upload up to 6 scrolled TrackMan Golf range screenshots and extract club cards automatically using Cloudflare Workers AI (`@cf/mistralai/mistral-small-3.1-24b-instruct`), deduplicating overlapping cards and converting distances to your selected app unit (`m` or `yd`).
  - **Share URL & Launch Monitor CSV/JSON**: Import shared `trackmangolf.com` / `mytrackman.com` links (including PWA Web Share Target support), or upload CSV/JSON files from **Garmin Approach R10**, **Rapsodo MLM2PRO**, **FlightScope Mevo+**, **Foresight / SkyTrak**, and **TrackMan**.
  - **Range vs. On-Course Gapping**: Compare TrackMan carry/dispersion against real GPS on-course shot distances and manage your bag.
- **Club Fitting & Trade-In Lab (`/fitting`, Beta)** — Fuses TrackMan range data, GPS on-course shots, 18Birdies round history, and AI swing analyses to compute static length/lie & shaft flex baselines, flag outdriven drivers or bunched irons, generate optional Workers AI Master Fitter reports, plan trade-in upgrades, and deep-link to Golfbidder, GolfClubs4Cash, 2nd Swing, and Callaway Pre-Owned.
- **Multi-Platform Rounds & Scorecard OCR (`/rounds`)** — Snap/upload physical paper scorecards or screenshots from any golf app (AI OCR merges Front 9 + Back 9 with full 18-hole editing), import **Garmin Golf** (`DI_CONNECT` `Golf-SCORECARD.json` / `Golf-SHOT.json`), **18Birdies** archive JSON, **Golf Pad** CSV, and generic round/shot CSV files, export JSON backups, and copy a clean 18-hole summary for fast transcription into WHS / GHIN / Golf Ireland / 18Birdies.
- **Outdoor-Ready UX** — Defaults to high-contrast **Sunlight Mode** (with one-tap Dark Mode toggle) and **Metres** (with global one-tap **M / YD** toggle).

## Prerequisites

- **Node.js** `>= 22.6.0` (Node `24+` recommended for native TypeScript stripping in tests)
- A **GolfKit API key** from [golfkit.dev/app](https://golfkit.dev/app) (kept strictly server-side)
- *(Optional)* A **Cloudflare account** for deploying to Cloudflare Workers and using Workers AI for TrackMan screenshot OCR

## Hosted Demo — Bring Your Own GolfKit Key (BYOK)

Try FairwayIQ right away without deploying anything yourself — a first-run walkthrough guides you through connecting your own GolfKit account:

- **Live URL:** [https://fairwayiq.adrian-account-638.workers.dev](https://fairwayiq.adrian-account-638.workers.dev)
- **No server-side key is stored on the hosted instance.** Your `GOLFKIT_API_KEY` from [golfkit.dev/app](https://golfkit.dev/app) is stored **only in your browser's `localStorage`** and forwarded over HTTPS per request via the `X-GolfKit-Api-Key` header.
- **What works without a key:** TrackMan screenshot OCR & CSV/JSON imports, 18Birdies archive imports, the Club Fitting & Trade-In Lab (`/fitting`), and offline GPS / 3D green reading for already-cached course packs.

## Quick Start (Self-Hosted)

```bash
git clone https://github.com/Ki3l0n/FairwayIQ.git
cd FairwayIQ
npm install
cp .env.example .env
```

Edit `.env` and set your `GOLFKIT_API_KEY`:

```env
GOLFKIT_API_KEY=gk_live_your_key_here
```

Then start the app:

```bash
# Next.js dev server (http://localhost:3000)
npm run dev

# Cloudflare Workers local dev via vinext (http://localhost:3001)
npm run dev:vinext

# Production builds
npm run build && npm start
npm run build:vinext && npm run start:vinext
```

> **Note:** TrackMan **Screenshot OCR** requires the Cloudflare Workers AI binding (`env.AI`), which is available when running via `npm run dev:vinext` or deployed to Cloudflare Workers. All other features work in both Next.js and Cloudflare Workers runtimes.

## Deploy to Cloudflare Workers (HTTPS for Mobile PWA)

FairwayIQ is pre-configured for Cloudflare Workers via **vinext** (`cloudflare.config.ts` and `vite.config.ts`).

1. **Authenticate with Cloudflare**:
   ```bash
   npx cf auth login
   ```
2. **Optional**: Set `CLOUDFLARE_ACCOUNT_ID` in your shell or `.env` if you have multiple Cloudflare accounts:
   ```bash
   export CLOUDFLARE_ACCOUNT_ID=your_cloudflare_account_id
   ```
3. **Build and deploy with your server-side secrets**:
   ```bash
   npm run build:vinext
   npx cf deploy --prebuilt --secrets-file .env
   ```
   *(After initial secret upload, subsequent deploys can use `npm run deploy:vinext`.)*
4. **Install on your phone** by opening `https://<your-worker>.<your-subdomain>.workers.dev`:
   - **iPhone (Safari)**: Tap **Share** (`↑`) → **Add to Home Screen** → **Add**.
   - **Android (Chrome)**: Tap **⋮** → **Install app** (or **Add to Home screen**).

> Workers Logs, Traces (`5%` head sampling), and Issues are enabled in `cloudflare.config.ts`. On paid plans, observability usage beyond included limits may incur charges; see [Cloudflare Observability pricing](https://developers.cloudflare.com/observability/pricing/).

## Routes Overview

| Route | Feature | Offline? |
| --- | --- | --- |
| **`/`** | Courses & 24h Offline Pack + Pre-game flyover preview | Download online; flyover **100% offline** |
| **`/play`** | Live GPS yardages, Smart Caddie, shot logger, quick score bar | **100% offline** (0 API calls) |
| **`/green`** | 3D LiDAR contour heatmap, putt break calculator, manual notes | **100% offline** |
| **`/swing`** | Swing video upload, TrackMan timestamp sync, GolfKit analysis | Analysis online; reports offline |
| **`/range`** | TrackMan screenshot OCR, Share URL / CSV / JSON, gap dashboard | Dashboard **100% offline** |
| **`/fitting`** | Club Fitting & Trade-In Lab (Beta), bag gapping, swap planner | Core fitting **100% offline**; AI report online |
| **`/rounds`** | End-of-round card, Scorecard Photo OCR, Garmin / 18Birdies / Golf Pad / CSV | **100% offline** (except AI OCR scan) |

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Next.js development server. |
| `npm run dev:vinext` | Start Cloudflare Workers dev server via vinext. |
| `npm run build` | Build Next.js production bundle. |
| `npm run build:vinext` | Build Cloudflare Workers production bundle. |
| `npm run typecheck` | Run TypeScript check (`tsc --noEmit`). |
| `npm test` | Run unit tests via `node:test` (30 tests, mocked fetch). |
| `npm run verify` | Check GolfKit catalog reachability + free auth check (`list_feedback`). |
| `npm run verify -- --balance` | Same as above, plus check prepaid balance ($0.001). |
| `npm run demo [query]` | Search courses via `search_courses` ($0.001). |
| `npm run setup:mcp` | Configure the `golfkit` MCP server in `~/.gemini/config/mcp_config.json`. |

## Compliance & Offline Storage

- **Two-tier course pack retention**: Scorecard Data & OSM Course Shapes (tees, greens, centerlines, bunkers, water) stay cached in IndexedDB (`Dexie.js`, database `FairwayIQDB`) up to **12 months** per GolfKit Terms §5.6 (*Retained Data*). Real-time elevation & 3D green grids are automatically stripped after **24 hours** (§5.1a) and can be refreshed on demand.
- **Service Worker (`public/sw.js`)**: Precaches the app shell and static assets so the app loads offline, while explicitly bypassing `/api/*` so GolfKit's 24-hour caching rules are enforced strictly in IndexedDB.
- **Permanent user data**: Your logged shots, TrackMan sessions, swing analyses, 18Birdies round history, bag clubs, and manual green notes are stored locally on your device and never auto-deleted.
- **Attributions**: Displayed via `AttributionFooter` (`© OpenStreetMap contributors`, `elevationAttribution`, and `© Mapbox © OpenStreetMap` + "Improve this map" link when map imagery is shown).
- **Security**: `GOLFKIT_API_KEY` is read strictly server-side inside `src/app/api/golf/**` and never exposed to the client.

## Contributing

Contributions are welcome! Please see [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

## License

Released under the [MIT License](LICENSE).
