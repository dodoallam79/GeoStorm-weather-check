"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

type Point = {
  time: string;
  ws50m_knots?: number;
  tp_s?: number;
  hmax_ft?: number;
  dir?: string;
  pass: boolean;
  failed: string[];
};

type Window = {
  start: string;
  end: string | null;
  last_pass_time?: string;
  count_points: number;
  is_open?: boolean;
  duration_hours?: number | null;
  observed_span_hours?: number;
};

type Result = {
  count_points: number;
  now: Point;
  next_window: Window | null;
  windows: Window[];
  points: Point[];
  total_closed_workable_hours?: number;
  open_workable_windows?: number;
  note?: string;
};

type Criteria = {
  ws50mMax: number;
  hmaxMax: number;
  tpMax: number;
  tzOffset: string;
};

const DEFAULT_CRITERIA: Criteria = {
  ws50mMax: 22,
  hmaxMax: 5,
  tpMax: 5,
  tzOffset: "+04:00",
};

function gstParts(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(new Date(iso)).reduce<Record<string, string>>((parts, part) => {
    if (part.type !== "literal") parts[part.type] = part.value;
    return parts;
  }, {});
}
function dayNameFromISO(iso: string) { return gstParts(iso).weekday.toUpperCase(); }
function ddmmFromISO(iso: string) { const p = gstParts(iso); return `${p.day}/${p.month}`; }
function hhmmFromISO(iso: string) { const p = gstParts(iso); return `${p.hour}:${p.minute}`; }
function n1(x: number) { return Number.isFinite(x) ? Number(x.toFixed(1)) : x; }
function formatReason(criteria: Criteria, v: { ws50m?: number; hmax?: number; tp?: number }) {
  const parts: string[] = [];
  if (v.hmax !== undefined && Number.isFinite(v.hmax) && v.hmax > criteria.hmaxMax) parts.push(`Sea ${n1(v.hmax)}>${criteria.hmaxMax}ft`);
  if (v.tp !== undefined && Number.isFinite(v.tp) && v.tp >= criteria.tpMax) parts.push(`Tp ${n1(v.tp)}≥${criteria.tpMax}s`);
  if (v.ws50m !== undefined && Number.isFinite(v.ws50m) && v.ws50m >= criteria.ws50mMax) parts.push(`Wind ${n1(v.ws50m)}≥${criteria.ws50mMax}kts`);
  return parts.length ? parts.join(", ") : "Within limits";
}

export default function Page() {
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [criteria, setCriteria] = useState<Criteria>(DEFAULT_CRITERIA);
  const [showCriteriaPanel, setShowCriteriaPanel] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);
  const [draftWs50m, setDraftWs50m] = useState(DEFAULT_CRITERIA.ws50mMax);
  const [draftHmax, setDraftHmax] = useState(DEFAULT_CRITERIA.hmaxMax);
  const apiBase = useMemo(() => (process.env.NEXT_PUBLIC_API_BASE || "").replace(/\/+$/, ""), []);

  useEffect(() => {
    try {
      const raw = localStorage.getItem("weatherCriteria");
      if (raw) setCriteria({ ...DEFAULT_CRITERIA, ...JSON.parse(raw) });
    } catch { setCriteria(DEFAULT_CRITERIA); }
  }, []);
  useEffect(() => {
    setDraftWs50m(criteria.ws50mMax);
    setDraftHmax(criteria.hmaxMax);
  }, [criteria.ws50mMax, criteria.hmaxMax]);

  const location = useMemo(() => {
    if (!file?.name) return "—";
    const name = file.name.replace(/\.pdf$/i, "");
    const match = name.match(/_(ABK[_-]?FIELD)/i) || name.match(/_([A-Z]+_[A-Z]+)_\d{6,}/i) || name.match(/_([A-Z]+_[A-Z]+)_/i);
    return match?.[1]?.replace(/[-_]/g, " ").trim().toUpperCase() || "—";
  }, [file?.name]);

  const workableCount = useMemo(() => (data?.points || []).filter(p => p.pass).length, [data]);
  const notWorkableCount = useMemo(() => (data?.points || []).filter(p => !p.pass).length, [data]);
  const allMeet = useMemo(() => (data?.count_points || 0) > 0 && notWorkableCount === 0, [data?.count_points, notWorkableCount]);

  async function analyze(selectedFile: File, crit: Criteria) {
    setError(null); setBusy(true); setData(null);
    try {
      if (!apiBase) throw new Error("The analysis service is not configured. Please contact the administrator.");
      if (selectedFile.type !== "application/pdf" && !selectedFile.name.toLowerCase().endsWith(".pdf")) throw new Error("Please select a PDF file.");
      const form = new FormData();
      form.append("file", selectedFile);
      const query = new URLSearchParams({
        ws50m_max_knots: String(crit.ws50mMax),
        hmax_max_ft: String(crit.hmaxMax),
        tz_offset: crit.tzOffset,
      });
      const response = await fetch(`${apiBase}/analyze?${query.toString()}`, { method: "POST", body: form });
      if (!response.ok) {
        let message = `Analysis failed (HTTP ${response.status}).`;
        try { const body = await response.json(); message = body.detail || message; } catch {}
        throw new Error(message);
      }
      setData(await response.json() as Result);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed. Check your connection and try again.");
    } finally { setBusy(false); }
  }

  function onPickFile(selected: File | null) {
    if (!selected) return;
    setFile(selected);
    void analyze(selected, criteria);
  }
  function toggleCriteriaPanel() {
    setShowCriteriaPanel(v => !v);
    requestAnimationFrame(() => panelRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  }
  function applyChanges() {
    const wind = Number(draftWs50m);
    const sea = Number(draftHmax);
    if (!Number.isFinite(wind) || wind <= 0 || !Number.isFinite(sea) || sea <= 0) {
      setError("Wind and Hmax limits must be positive numbers.");
      return;
    }
    const updated = { ...criteria, ws50mMax: wind, hmaxMax: sea };
    setCriteria(updated);
    try { localStorage.setItem("weatherCriteria", JSON.stringify(updated)); } catch {}
    if (file) void analyze(file, updated);
  }

  const dailySummary = useMemo(() => {
    const points = data?.points || [];
    const dates = new Map<string, Point[]>();
    for (const point of points) {
      const date = ddmmFromISO(point.time);
      dates.set(date, [...(dates.get(date) || []), point]);
    }
    return Array.from(dates.entries()).map(([date, rows]) => {
      const maxWind = Math.max(...rows.map(p => p.ws50m_knots ?? -Infinity));
      const maxSea = Math.max(...rows.map(p => p.hmax_ft ?? -Infinity));
      const maxTp = Math.max(...rows.map(p => p.tp_s ?? -Infinity));
      const pass = rows.every(p => p.pass);
      return {
        day: dayNameFromISO(rows[0].time), date,
        maxWind: Number.isFinite(maxWind) ? n1(maxWind) : null,
        maxSea: Number.isFinite(maxSea) ? n1(maxSea) : null,
        maxTp: Number.isFinite(maxTp) ? n1(maxTp) : null,
        status: pass ? "SUITABLE" : "NOT SUITABLE",
        reason: pass ? "Within limits" : formatReason(criteria, {
          ws50m: Number.isFinite(maxWind) ? maxWind : undefined,
          hmax: Number.isFinite(maxSea) ? maxSea : undefined,
          tp: Number.isFinite(maxTp) ? maxTp : undefined,
        }),
      };
    });
  }, [data, criteria]);

  const periodRows = useMemo(() => (data?.points || []).map(point => ({
    date: ddmmFromISO(point.time), time: hhmmFromISO(point.time), day: dayNameFromISO(point.time),
    dir: point.dir || "—", ws50m: point.ws50m_knots ?? null, hmax: point.hmax_ft ?? null,
    tp: point.tp_s ?? null, pass: point.pass,
    reason: point.pass ? "Within limits" : formatReason(criteria, {
      ws50m: point.ws50m_knots, hmax: point.hmax_ft, tp: point.tp_s,
    }),
  })), [data, criteria]);

  return (
    <main className="page">
      <header className="topbar">
        <div className="brand">
          <div className="logo" aria-hidden="true">≋</div>
          <div><div className="title">GeoStorm</div><div className="subtitle">StormGeo Forecast Analyzer</div></div>
        </div>
        <button className="ghostBtn" type="button" onClick={toggleCriteriaPanel} aria-expanded={showCriteriaPanel}>
          <span className="gear" aria-hidden="true">⚙</span> Criteria
        </button>
      </header>

      {showCriteriaPanel && <section className="criteriaCard" ref={el => { panelRef.current = el; }}>
        <div className="criteriaHeader"><span className="criteriaIcon">⚙</span><span>Work Criteria Settings</span></div>
        <div className="criteriaInputs">
          <div className="criteriaField"><label htmlFor="wind-limit">Maximum Wind Speed (Ws50m) — knots</label>
            <input id="wind-limit" type="number" min="0.1" step="0.1" value={draftWs50m} onChange={e => setDraftWs50m(Number(e.target.value))}/></div>
          <div className="criteriaField"><label htmlFor="sea-limit">Maximum Sea Height (Hmax) — feet</label>
            <input id="sea-limit" type="number" min="0.1" step="0.1" value={draftHmax} onChange={e => setDraftHmax(Number(e.target.value))}/></div>
        </div>
        <p className="criteriaHint">Peak period rule is fixed: Tp &lt; 5 seconds.</p>
        <button className="applyBtn" type="button" onClick={applyChanges}>Apply Changes</button>
      </section>}

      <section className="criteriaRow" aria-label="Active criteria">
        <div className="chip"><span className="chipIcon">〰</span> Wind (Ws50m): <b>&lt; {criteria.ws50mMax} kts</b></div>
        <div className="chip"><span className="chipIcon">≋</span> Sea (Hmax): <b>≤ {criteria.hmaxMax} ft</b></div>
        <div className="chip"><span className="chipIcon">⌁</span> Peak Period (Tp): <b>&lt; 5 s</b></div>
      </section>

      <section className={`dropzone ${dragOver ? "dragOver" : ""}`}
        onDragOver={e => { e.preventDefault(); setDragOver(true); }}
        onDragLeave={() => setDragOver(false)}
        onDrop={e => { e.preventDefault(); setDragOver(false); onPickFile(e.dataTransfer.files?.[0] || null); }}>
        <div className="dropInner">
          <div className="uploadIcon" aria-hidden="true">⤴</div>
          <div className="dropTitle">Upload StormGeo Forecast</div>
          <div className="dropHint">Select a StormGeo PDF from your device. Internet connection is required for analysis.</div>
          <label className="fileBtn"><input type="file" accept="application/pdf,.pdf" onChange={e => onPickFile(e.target.files?.[0] || null)}/>{file ? file.name : "Choose PDF File"}</label>
          {busy && <div className="smallNote" role="status">Uploading and analyzing PDF…</div>}
          {error && <div className="errorBox" role="alert">{error}</div>}
        </div>
      </section>

      {data && <>
        <section className="cards">
          <div className="card"><div className="cardLabel">Location</div><div className="cardValue">{location}</div></div>
          <div className="card"><div className="cardLabel">Total Periods</div><div className="cardValue">{data.count_points}</div></div>
          <div className="card cardGood"><div className="cardLabel">Workable</div><div className="cardValue">{workableCount} ({data.count_points ? Math.round(workableCount / data.count_points * 100) : 0}%)</div></div>
          <div className="card cardBad"><div className="cardLabel">Not Workable</div><div className="cardValue">{notWorkableCount}</div></div>
          <div className="card"><div className="cardLabel">Confirmed Workable Hours</div><div className="cardValue">{data.total_closed_workable_hours ?? "—"}</div></div>
          <div className="card"><div className="cardLabel">Open Workable Windows</div><div className="cardValue">{data.open_workable_windows ?? 0}</div></div>
        </section>

        <section className={`banner ${allMeet ? "bannerOk" : "bannerNo"}`}>
          <div className="bannerIcon">{allMeet ? "✓" : "!"}</div>
          <div><div className="bannerTitle">{allMeet ? "All Periods Meet Criteria" : "Some Periods Do Not Meet Criteria"}</div>
            <div className="bannerSub">Wind (Ws50m) &lt; {criteria.ws50mMax} kts · Hmax ≤ {criteria.hmaxMax} ft · Tp &lt; 5 s</div></div>
        </section>

        <section className="tableCard">
          <div className="tableHeader">Workable Windows (GST)</div>
          <div className="tableScroll"><table className="tbl"><thead><tr><th>START</th><th>END</th><th>DURATION</th><th>POINTS</th><th>STATUS</th></tr></thead>
            <tbody>{data.windows.length === 0 ? <tr><td colSpan={5} className="emptyCell">No workable windows found.</td></tr> : data.windows.map((window, i) =>
              <tr key={i}><td className="mono">{`${ddmmFromISO(window.start)} ${hhmmFromISO(window.start)}`}</td>
                <td className="mono">{window.end ? `${ddmmFromISO(window.end)} ${hhmmFromISO(window.end)}` : "Open"}</td>
                <td>{window.is_open ? `Open · observed span ${window.observed_span_hours ?? 0} h` : `${window.duration_hours ?? "—"} h`}</td>
                <td>{window.count_points}</td><td><span className={`pill ${window.is_open ? "pillOpen" : "pillOk"}`}>{window.is_open ? "OPEN" : "CLOSED"}</span></td></tr>
            )}</tbody></table></div>
          <div className="smallNote windowNote">Closed windows end at the first failing forecast point (exclusive). Open windows have no confirmed final duration.</div>
        </section>

        <section className="tableCard tableGap">
          <div className="tableHeader">Daily Summary</div><div className="tableScroll"><table className="tbl"><thead><tr><th>DAY</th><th>DATE</th><th>MAX WIND (KTS)</th><th>MAX SEA (FT)</th><th>MAX TP (S)</th><th>STATUS</th><th>REASON</th></tr></thead>
            <tbody>{dailySummary.map((r, i) => <tr key={i}><td className="mono">{r.day}</td><td className="mono">{r.date}</td>
              <td className={r.maxWind !== null && r.maxWind >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.maxWind ?? "—"}</td>
              <td className={r.maxSea !== null && r.maxSea > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.maxSea ?? "—"}</td>
              <td className={r.maxTp !== null && r.maxTp >= 5 ? "badNum" : "goodNum"}>{r.maxTp ?? "—"}</td>
              <td><span className={`pill ${r.status === "SUITABLE" ? "pillOk" : "pillNo"}`}>{r.status}</span></td><td className="reason">{r.reason}</td></tr>)}</tbody></table></div>
        </section>

        <section className="tableCard tableGap">
          <div className="tableHeader">Forecast Periods (GST)</div><div className="tableScroll"><table className="tbl"><thead><tr><th>DATE</th><th>TIME</th><th>DAY</th><th>WIND DIR</th><th>WS50M (KTS)</th><th>HMAX (FT)</th><th>TP (S)</th><th>STATUS</th><th>REASON</th></tr></thead>
            <tbody>{periodRows.map((r, i) => <tr key={i}><td className="mono">{r.date}</td><td className="mono">{r.time}</td><td>{r.day}</td><td>{r.dir}</td>
              <td className={r.ws50m !== null && r.ws50m >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.ws50m === null ? "—" : n1(r.ws50m)}</td>
              <td className={r.hmax !== null && r.hmax > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.hmax === null ? "—" : n1(r.hmax)}</td>
              <td className={r.tp !== null && r.tp >= 5 ? "badNum" : "goodNum"}>{r.tp === null ? "—" : n1(r.tp)}</td>
              <td><span className={`pill ${r.pass ? "pillOk" : "pillNo"}`}>{r.pass ? "WORKABLE" : "NOT WORKABLE"}</span></td><td className="reason">{r.reason}</td></tr>)}</tbody></table></div>
        </section>
        <div className="reportActions"><button className="applyBtn" type="button" onClick={() => window.print()}>Export PDF Report</button></div>
      </>}
      <footer className="appFooter">GeoStorm · All times GST (Asia/Dubai) · Internet connection required</footer>
    </main>
  );
}
