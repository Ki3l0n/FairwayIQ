# GolfKit Integration Rules

- Read `GOLFKIT_API_KEY` from the environment (`.env` locally via Node `--env-file-if-exists=.env`). Never commit `.env` or print, log, or hardcode API keys.
- Prefer the `golfkit` MCP tools when connected in Antigravity, or use [src/golfkit.ts](../../src/golfkit.ts) for application code calling the REST API.
- Follow the API usage rules from https://api.golfkit.dev/llms.txt and https://api.golfkit.dev/terms:
  - **Real-time data**: display to the end user only in the requesting app; cache at most 24 hours for that user's session. Do not bulk-download, scrape, store, log, embed in vector stores/agent memory, or train models on it. Course IDs, job IDs, and billing records may be stored.
  - **Map images** (`get_hole_map`, `get_course_map`): display only, cache at most 30 days, show `© Mapbox © OpenStreetMap` and the "Improve this map" link (`terms.mapbox`). Do not tile, trace, or extract data.
  - **OSM-derived geometry**: show `© OpenStreetMap contributors` wherever displayed (`terms.odbl`).
  - **Wind data**: show `Weather data by Open-Meteo.com` with a link (`terms.weather`).
  - **Elevation / 3D greens**: show the `elevationAttribution` field.
  - **Swing videos / shot tracer**: obtain end-user consent before uploading (Grassy retains swing videos and may use them to improve models).
  - **Downloadable assets** (`get_playable_*`): storing on your own servers to run one app needs no license, but distributing inside copies of a video game requires a Game Licence and offline storage on users' devices requires a Ship Plan.
