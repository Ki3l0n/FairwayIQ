# Contributing to FairwayIQ

Thank you for your interest in contributing to FairwayIQ!

## Local Setup

1. Fork and clone the repository:
   ```bash
   git clone https://github.com/Ki3l0n/FairwayIQ.git
   cd FairwayIQ
   npm install
   ```
2. Copy `.env.example` to `.env` and add your own GolfKit API key from [golfkit.dev/app](https://golfkit.dev/app):
   ```bash
   cp .env.example .env
   ```
3. Run the development server:
   ```bash
   npm run dev          # Next.js dev server (http://localhost:3000)
   npm run dev:vinext   # Cloudflare Workers dev server via vinext (http://localhost:3001)
   ```

## Security & Privacy Guidelines

- **Never commit `.env`, API keys, tokens, or personal golf/round exports.**
- Keep `GOLFKIT_API_KEY` strictly server-side inside `src/app/api/**`.
- Respect GolfKit's [terms](https://api.golfkit.dev/terms): keep the 24-hour IndexedDB cache expiry for real-time course data and preserve required OpenStreetMap / elevation / Mapbox attributions.

## Before Opening a Pull Request

Run all checks and make sure they pass:

```bash
npm run typecheck
npm test
npm run build
npm run build:vinext
```

### Pull Request Tips

- Keep PRs focused on a single feature or fix.
- Add or update unit tests in `tests/` for new logic or bug fixes.
- Use extensionless `@/` imports inside `src/app/` and `src/components/` for Next.js webpack compatibility, and keep pure helpers under `src/lib/` runnable under Node's native test runner (`node --test`).
- Note any UI screenshots (with personal info removed) for visual changes.
