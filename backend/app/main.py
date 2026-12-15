import os

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware

from .parser import parse_stormgeo_pdf
from .rules import Thresholds, build_windows, evaluate_point

app = FastAPI(title="GeoStorm Analysis API", version="2.1.0")

cors_origins = [
    origin.strip()
    for origin in os.getenv("CORS_ORIGINS", "capacitor://localhost,https://localhost").split(",")
    if origin.strip()
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=cors_origins,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/health")
def health():
    return {"ok": True, "service": "GeoStorm Analysis API", "version": app.version}


@app.post("/analyze")
async def analyze(
    file: UploadFile = File(...),
    ws50m_max_knots: float = 22.0,
    hmax_max_ft: float = 5.0,
    tz_offset: str = "+04:00",
):
    if file.content_type not in ("application/pdf", "application/octet-stream"):
        raise HTTPException(status_code=415, detail="Please upload a PDF file.")

    pdf_bytes = await file.read()
    if not pdf_bytes.startswith(b"%PDF-"):
        raise HTTPException(status_code=400, detail="The uploaded file is not a valid PDF.")
    if len(pdf_bytes) > 25 * 1024 * 1024:
        raise HTTPException(status_code=413, detail="PDF exceeds the 25 MB upload limit.")

    if ws50m_max_knots <= 0 or hmax_max_ft <= 0:
        raise HTTPException(status_code=422, detail="Wind and Hmax limits must be positive.")

    if tz_offset != "+04:00":
        raise HTTPException(status_code=422, detail="GeoStorm reports are displayed in GST (UTC+04:00).")

    try:
        raw_points = parse_stormgeo_pdf(pdf_bytes, tz_offset="+04:00")
    except Exception as exc:
        raise HTTPException(status_code=422, detail="Unable to read this StormGeo PDF.") from exc

    if not raw_points:
        raise HTTPException(
            status_code=422,
            detail="No forecast rows were detected. The PDF layout may not be supported.",
        )

    # Fixed developer-controlled requirement: Tp < 5 seconds.
    thresholds = Thresholds(
        ws50m_max_knots=ws50m_max_knots,
        hmax_max_ft=hmax_max_ft,
    )
    points = [evaluate_point(point, thresholds) for point in raw_points]
    windows = build_windows(points)

    return {
        "thresholds": thresholds.__dict__,
        "count_points": len(points),
        "now": points[0],
        "windows": windows,
        "total_closed_workable_hours": round(
            sum(
                window["duration_hours"]
                for window in windows
                if window["duration_hours"] is not None
            ),
            2,
        ),
        "open_workable_windows": sum(1 for window in windows if window["is_open"]),
        "next_window": windows[0] if windows else None,
        "points": points,
    }
