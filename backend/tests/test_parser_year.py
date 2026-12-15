from app.parser import _extract_year


def test_extracts_two_digit_year_from_issue_header():
    assert _extract_year("Forecast issued at 15 Dec 26 02:41 GST") == 2026


def test_extracts_four_digit_year_from_issue_header():
    assert _extract_year("Forecast issued at 15 Dec 2026 02:41 GST") == 2026


def test_extracts_year_from_numeric_report_date():
    assert _extract_year("Report date 18.02.2025") == 2025
