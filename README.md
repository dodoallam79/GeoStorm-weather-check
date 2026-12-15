# GeoStorm

GeoStorm analyzes StormGeo forecast PDFs against operational weather criteria.

## Workability rules
- Wind: `Ws50m < user-configured maximum` (strict; equality fails).
- Sea: `Hmax <= user-configured maximum` (inclusive; equality passes).
- Peak period: `Tp < 5 seconds` (fixed application rule; not user-editable).
- A forecast point is workable only when all three conditions pass.
- A workable window remains continuous across forecast timestamp gaps and closes at the first failing forecast point.
- If the forecast ends during a workable window, its final duration is unknown and is not fabricated.
- Display timezone: GST / Asia-Dubai.

## Architecture
- `frontend/`: Next.js interface, statically exported and packaged with Capacitor for Android and iOS.
- `backend/`: FastAPI + pdfplumber analysis service. The phone uploads PDFs to this service over HTTPS.
- Internet is required for file upload and analysis. The analysis engine is hosted remotely, not embedded in the phone binary.

## Backend
Run from `backend`:
```bash
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
pytest -q
```

## Mobile frontend
1. Copy `.env.production.example` to `.env.production` and set `NEXT_PUBLIC_API_BASE` to the deployed FastAPI HTTPS origin.
2. From `frontend/`:
```bash
npm ci
npm run build
npm run cap:add:android   # once
npm run cap:add:ios       # once, on macOS
npm run cap:sync
npm run cap:open:android
npm run cap:open:ios
```
Android builds require Android Studio and the Android SDK. iOS builds require macOS and Xcode. App Store distribution additionally requires Apple Developer signing.

## Deployment
Deploy `backend/` as a Docker web service and configure `CORS_ORIGINS` to the exact frontend/app origins. The mobile app must use a stable HTTPS API URL. Do not use the ephemeral filesystem for persistent user history; add a managed database before enabling cross-device history.
