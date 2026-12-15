import re
from datetime import datetime
from io import BytesIO
from typing import Any, Dict, List

import pdfplumber

NUM_RE = re.compile(r"^-?\d+(\.\d+)?$")


def _extract_year(all_text: str) -> int:
    """Extract the forecast year from the StormGeo issue header when present."""
    issued = re.search(
        r"forecast\s+issued\s+at\s+\d{1,2}\s+[A-Za-z]{3}\s+(\d{2,4})",
        all_text,
        re.IGNORECASE,
    )
    if issued:
        token = issued.group(1)
        year = int(token)
        return year + 2000 if len(token) == 2 else year

    numeric = re.search(r"\b\d{2}\.\d{2}\.(\d{4})\b", all_text)
    if numeric:
        return int(numeric.group(1))

    named = re.search(r"\b\d{1,2}\s+[A-Za-z]{3}\s+(\d{2,4})\b", all_text)
    if named:
        token = named.group(1)
        year = int(token)
        return year + 2000 if len(token) == 2 else year

    return datetime.utcnow().year


def parse_stormgeo_pdf(pdf_bytes: bytes, tz_offset: str = "+04:00") -> List[Dict[str, Any]]:
    """
    Parse StormGeo rows and map the first eight numeric columns after wind
    direction to Ws10m, Wg10m, Ws50m, Wg50m, Hs, Hmax, Tz and Tp.
    """
    points: List[Dict[str, Any]] = []
    with pdfplumber.open(BytesIO(pdf_bytes)) as pdf:
        all_text = "\n".join(page.extract_text() or "" for page in pdf.pages)

    year = _extract_year(all_text)
    for line in all_text.splitlines():
        tokens = line.strip().split()
        if len(tokens) < 10:
            continue
        if not re.match(r"^\d{2}/\d{2}$", tokens[0]):
            continue
        if not re.match(r"^\d{2}$", tokens[1]):
            continue

        day, month = map(int, tokens[0].split("/"))
        hour = int(tokens[1])
        direction_index = 3
        if tokens[2] != "●" and re.match(r"^[A-Z]{1,3}$", tokens[2]):
            direction_index = 2
        if direction_index >= len(tokens):
            continue

        wind_direction = tokens[direction_index]
        numeric_tokens = [
            token for token in tokens[direction_index + 1:] if NUM_RE.match(token)
        ]
        if len(numeric_tokens) < 8:
            continue

        try:
            ws10, wg10, ws50, wg50, hs, hmax, tz, tp = map(
                float, numeric_tokens[:8]
            )
            # Validate the date instead of silently constructing impossible dates.
            timestamp = datetime(year, month, day, hour)
        except (ValueError, TypeError):
            continue

        points.append({
            "time": timestamp.isoformat() + ":00" + tz_offset,
            "dir": wind_direction,
            "ws10_knots": ws10,
            "wg10_knots": wg10,
            "ws50m_knots": ws50,
            "wg50m_knots": wg50,
            "hs_ft": hs,
            "hmax_ft": hmax,
            "tz_s": tz,
            "tp_s": tp,
        })

    points.sort(key=lambda point: point["time"])
    return points
