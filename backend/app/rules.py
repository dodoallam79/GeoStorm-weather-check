from dataclasses import dataclass
from datetime import datetime
from typing import Any, Dict, List


@dataclass
class Thresholds:
    # User-configurable work criteria
    ws50m_max_knots: float = 22.0
    hmax_max_ft: float = 5.0
    # Fixed operating rule: Tp up to and including 5 seconds is acceptable.
    tp_max_s: float = 5.0


def evaluate_point(p: Dict[str, Any], t: Thresholds) -> Dict[str, Any]:
    failed: List[str] = []
    ws50 = p.get("ws50m_knots")
    hmax = p.get("hmax_ft")
    tp = p.get("tp_s")

    if ws50 is None or hmax is None or tp is None:
        failed.append("Missing data")
        return {**p, "pass": False, "failed": failed}

    # Wind is strict: equality to the configured maximum fails.
    if ws50 >= t.ws50m_max_knots:
        failed.append(f"Ws50m ≥ {t.ws50m_max_knots} kt")

    # Hmax is inclusive: equality to the configured maximum passes.
    if hmax > t.hmax_max_ft:
        failed.append(f"Hmax > {t.hmax_max_ft} ft")

    # Tp is fixed by the application and is not user-configurable.
    if tp > t.tp_max_s:
        failed.append(f"Tp > {t.tp_max_s} s")

    return {**p, "pass": not failed, "failed": failed}


def _hours_between(start: str, end: str) -> float:
    start_dt = datetime.fromisoformat(start)
    end_dt = datetime.fromisoformat(end)
    return round((end_dt - start_dt).total_seconds() / 3600, 2)


def build_windows(points: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    """
    A window stays continuous across forecast timestamp gaps and closes only
    when the next available forecast point fails. The failing point's time is
    the exclusive end boundary. A window still open at forecast end has no
    confirmed final duration.
    """
    windows: List[Dict[str, Any]] = []
    start = None
    last_pass = None

    for i, point in enumerate(points):
        if point.get("pass"):
            if start is None:
                start = i
            last_pass = i
        elif start is not None:
            start_time = points[start]["time"]
            end_boundary = point["time"]
            windows.append({
                "start": start_time,
                "end": end_boundary,
                "last_pass_time": points[last_pass]["time"],
                "end_is_exclusive": True,
                "is_open": False,
                "duration_hours": _hours_between(start_time, end_boundary),
                "count_points": last_pass - start + 1,
            })
            start = None
            last_pass = None

    if start is not None:
        start_time = points[start]["time"]
        last_pass_time = points[last_pass]["time"]
        windows.append({
            "start": start_time,
            "end": None,
            "last_pass_time": last_pass_time,
            "end_is_exclusive": True,
            "is_open": True,
            "duration_hours": None,
            "observed_span_hours": _hours_between(start_time, last_pass_time),
            "count_points": last_pass - start + 1,
        })

    return windows
