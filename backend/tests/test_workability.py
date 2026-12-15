from app.rules import Thresholds, build_windows, evaluate_point


def point(time, wind=10, hmax=3, tp=4, passed=None):
    result = {
        "time": time,
        "ws50m_knots": wind,
        "hmax_ft": hmax,
        "tp_s": tp,
    }
    return evaluate_point(result, Thresholds(ws50m_max_knots=22, hmax_max_ft=5))


def test_wind_is_strict_and_equality_fails():
    assert point("2026-12-15T00:00:00+04:00", wind=21.9)["pass"] is True
    result = point("2026-12-15T00:00:00+04:00", wind=22)
    assert result["pass"] is False
    assert "Ws50m" in result["failed"][0]


def test_hmax_is_inclusive_and_equality_passes():
    assert point("2026-12-15T00:00:00+04:00", hmax=5)["pass"] is True
    assert point("2026-12-15T00:00:00+04:00", hmax=5.1)["pass"] is False


def test_tp_is_fixed_strictly_below_five():
    assert point("2026-12-15T00:00:00+04:00", tp=4.9)["pass"] is True
    assert point("2026-12-15T00:00:00+04:00", tp=5)["pass"] is False


def test_all_criteria_must_pass():
    assert point("2026-12-15T00:00:00+04:00", wind=22, hmax=5, tp=4)["pass"] is False
    assert point("2026-12-15T00:00:00+04:00", wind=21, hmax=5, tp=5)["pass"] is False


def test_missing_measurement_fails_closed():
    result = evaluate_point(
        {"time": "2026-12-15T00:00:00+04:00", "ws50m_knots": 10, "hmax_ft": 3},
        Thresholds(),
    )
    assert result["pass"] is False
    assert result["failed"] == ["Missing data"]


def test_single_passing_point_is_retained_and_open():
    points = [point("2026-12-15T00:00:00+04:00")]
    windows = build_windows(points)
    assert len(windows) == 1
    assert windows[0]["is_open"] is True
    assert windows[0]["duration_hours"] is None
    assert windows[0]["count_points"] == 1


def test_forecast_gaps_do_not_split_window_and_end_is_exclusive():
    points = [
        point("2026-12-15T00:00:00+04:00"),
        point("2026-12-15T06:00:00+04:00"),
        point("2026-12-15T14:00:00+04:00", wind=22),
    ]
    windows = build_windows(points)
    assert len(windows) == 1
    assert windows[0]["start"] == points[0]["time"]
    assert windows[0]["end"] == points[2]["time"]
    assert windows[0]["duration_hours"] == 14
    assert windows[0]["count_points"] == 2


def test_open_window_has_observed_span_not_confirmed_duration():
    points = [
        point("2026-12-15T00:00:00+04:00"),
        point("2026-12-15T09:00:00+04:00"),
    ]
    window = build_windows(points)[0]
    assert window["is_open"] is True
    assert window["duration_hours"] is None
    assert window["observed_span_hours"] == 9
