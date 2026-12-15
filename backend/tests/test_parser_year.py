from datetime import datetime
from app.parser import _extract_year, parse_stormgeo_pdf


def test_extracts_two_digit_year_from_issue_header():
    assert _extract_year("Forecast issued at 15 Dec 26 02:41 GST") == 2026


def test_extracts_four_digit_year_from_issue_header():
    assert _extract_year("Forecast issued at 15 Dec 2026 02:41 GST") == 2026


def test_extracts_year_from_numeric_report_date():
    assert _extract_year("Report date 18.02.2025") == 2025


def test_parser_emits_valid_iso_timestamp_with_timezone(monkeypatch):
    class FakePage:
        def extract_text(self):
            return "Forecast issued at 15 Dec 26 02:41 GST\n15/12 02 ● N 10 12 15 18 2 3 4 4"

    class FakePdf:
        pages = [FakePage()]

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    monkeypatch.setattr("app.parser.pdfplumber.open", lambda _: FakePdf())
    points = parse_stormgeo_pdf(b"%PDF-fake")
    assert len(points) == 1
    assert datetime.fromisoformat(points[0]["time"]).isoformat() == "2026-12-15T02:00:00+04:00"
