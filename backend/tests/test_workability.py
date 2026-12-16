from app.rules import Thresholds, build_windows, evaluate_point


def evaluate(time, wind=10, hmax=3, tp=4):
    return evaluate_point(
        {"time": time, "ws50m_knots": wind, "hmax_ft": hmax, "tp_s": tp},
        Thresholds(ws50m_max_knots=22, hmax_max_ft=5),
    )


def test_wind_limit_is_strict():
    assert evaluate("2026-12-15T00:00:00+04:00", wind=21.9)["pass"]
    assert not evaluate("2026-12-15T00:00:00+04:00", wind=22)["pass"]


def test_hmax_limit_is_inclusive():
    assert evaluate("2026-12-15T00:00:00+04:00", hmax=5)["pass"]
    assert not evaluate("2026-12-15T00:00:00+04:00", hmax=5.1)["pass"]


def test_tp_limit_is_fixed_and_inclusive():
    assert evaluate("2026-12-15T00:00:00+04:00", tp=4.9)["pass"]
    assert evaluate("2026-12-15T00:00:00+04:00", tp=5)["pass"]
    assert not evaluate("2026-12-15T00:00:00+04:00", tp=5.1)["pass"]


def test_all_three_criteria_must_pass():
    assert not evaluate("2026-12-15T00:00:00+04:00", wind=22, hmax=5, tp=4)["pass"]
    assert evaluate("2026-12-15T00:00:00+04:00", wind=21, hmax=5, tp=5)["pass"]


def test_missing_values_fail_closed():
    result = evaluate_point(
        {"time": "2026-12-15T00:00:00+04:00", "ws50m_knots": 10, "hmax_ft": 3},
        Thresholds(),
    )
    assert result["pass"] is False
    assert result["failed"] == ["Missing data"]


def test_single_pass_point_is_retained():
    windows = build_windows([evaluate("2026-12-15T00:00:00+04:00")])
    assert len(windows) == 1
    assert windows[0]["is_open"] is True
    assert windows[0]["duration_hours"] is None
    assert windows[0]["count_points"] == 1


def test_forecast_gaps_do_not_split_a_window():
    points = [
        evaluate("2026-12-15T00:00:00+04:00"),
        evaluate("2026-12-15T06:00:00+04:00"),
        evaluate("2026-12-15T14:00:00+04:00", wind=22),
    ]
    windows = build_windows(points)
    assert len(windows) == 1
    assert windows[0]["duration_hours"] == 14
    assert windows[0]["end"] == points[2]["time"]
    assert windows[0]["count_points"] == 2


def test_open_window_does_not_claim_final_duration():
    windows = build_windows([
        evaluate("2026-12-15T00:00:00+04:00"),
        evaluate("2026-12-15T09:00:00+04:00"),
    ])
    assert windows[0]["is_open"] is True
    assert windows[0]["duration_hours"] is None
    assert windows[0]["observed_span_hours"] == 9
