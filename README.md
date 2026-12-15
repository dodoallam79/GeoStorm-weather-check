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
- `frontend/`: English-only Next.js interface packaged as a native Android/iOS app with Capacitor.
- `backend/`: FastAPI + pdfplumber analysis service. The phone uploads PDF files to this service over HTTPS.
- Internet is required for upload and analysis; the analysis engine is hosted remotely.

## Backend
From `backend/`:
```bash
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000
pytest -q
```

## Mobile build
1. Deploy the backend and obtain its stable HTTPS origin.
2. Copy `frontend/.env.production.example` to `frontend/.env.production` and set `NEXT_PUBLIC_API_BASE` to that origin.
3. From `frontend/`:
```bash
npm ci
npm run build
npx cap add android
npx cap add ios
npx cap sync
npx cap open android
npx cap open ios
```
Android requires Android Studio and the Android SDK. iOS requires macOS and Xcode. App Store distribution requires Apple Developer signing.

## Backend deployment
The repository includes `render.yaml` for deploying the FastAPI Docker service. Confirm the generated service URL and set `CORS_ORIGINS` in Render to the exact Capacitor origins. Do not use wildcard origins in production.

## Deployment limitation
The repository does not contain mobile signing credentials or a configured managed database. Do not enable shared cross-device analysis history until a persistent database is configured.
