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

type Window = { start: string; end: string; count_points: number };

type Result = {
  count_points: number;
  now: Point;
  next_window: Window | null;
  windows: Window[];
  points: Point[];
  note?: string;
};

type Criteria = {
  ws50mMax: number; // knots
  hmaxMax: number; // feet
  tpMax: number; // seconds (kept as original requirement)
  tzOffset: string;
};

const DEFAULT_CRITERIA: Criteria = {
  ws50mMax: 22,
  hmaxMax: 5, // matches screenshot default
  tpMax: 5.0, // original requirement kept (not shown in panel)
  tzOffset: "+04:00",
};

function gstParts(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Dubai",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(new Date(iso)).reduce<Record<string, string>>((parts, part) => {
    if (part.type !== "literal") parts[part.type] = part.value;
    return parts;
  }, {});
}
function dayNameFromISO(iso: string) {
  return gstParts(iso).weekday.toUpperCase();
}
function ddmmFromISO(iso: string) {
  const parts = gstParts(iso);
  return `${parts.day}/${parts.month}`;
}
function hhmmFromISO(iso: string) {
  const parts = gstParts(iso);
  return `${parts.hour}:${parts.minute}`;
}
function n1(x: number) {
  return Number.isFinite(x) ? Number(x.toFixed(1)) : x;
}

function formatReason(criteria: Criteria, v: { ws50m?: number; hmax?: number; tp?: number }) {
  const parts: string[] = [];
  if (v.hmax !== undefined && Number.isFinite(v.hmax) && v.hmax > criteria.hmaxMax) {
    parts.push(`Sea ${n1(v.hmax)}>${criteria.hmaxMax}ft`);
  }
  if (v.tp !== undefined && Number.isFinite(v.tp) && v.tp > criteria.tpMax) {
    parts.push(`Tp ${n1(v.tp)}>${criteria.tpMax}s`);
  }
  if (v.ws50m !== undefined && Number.isFinite(v.ws50m) && v.ws50m >= criteria.ws50mMax) {
    parts.push(`Wind ${n1(v.ws50m)}≥${criteria.ws50mMax}kts`);
  }
  return parts.length ? parts.join(", ") : "Within limits";
}

export default function Page() {
  const [file, setFile] = useState<File | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [data, setData] = useState<Result | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<"overview" | "periods" | "settings">("overview");

  const [criteria, setCriteria] = useState<Criteria>(DEFAULT_CRITERIA);

  // Inline criteria panel (like screenshot)
  const [showCriteriaPanel, setShowCriteriaPanel] = useState(false);
  const panelRef = useRef<HTMLElement | null>(null);

  // Draft inputs (only wind + sea shown like screenshot)
  const [draftWs50m, setDraftWs50m] = useState<number>(DEFAULT_CRITERIA.ws50mMax);
  const [draftHmax, setDraftHmax] = useState<number>(DEFAULT_CRITERIA.hmaxMax);

  const apiBase = useMemo(() => {
    const raw = process.env.NEXT_PUBLIC_API_BASE || "";
    return raw.replace(/\/+$/, "");
  }, []);

  // Load saved criteria
  useEffect(() => {
    try {
      const raw = localStorage.getItem("weatherCriteria");
      if (raw) {
        const parsed = JSON.parse(raw);
        const merged: Criteria = { ...DEFAULT_CRITERIA, ...parsed };
        setCriteria(merged);
      } else {
        setCriteria(DEFAULT_CRITERIA);
      }
    } catch {
      setCriteria(DEFAULT_CRITERIA);
    }
  }, []);

  // Sync drafts with criteria
  useEffect(() => {
    setDraftWs50m(criteria.ws50mMax);
    setDraftHmax(criteria.hmaxMax);
  }, [criteria.ws50mMax, criteria.hmaxMax]);

  const location = useMemo(() => {
    if (!file?.name) return "—";
    const n = file.name.replace(/\.pdf$/i, "");
    // Preserve known three-part field names before applying the generic fallback.
    const m =
      n.match(/(?:^|[_-])(UMM[_-]SHAIF[_-]FIELD)(?=[_-]|$)/i) ||
      n.match(/(?:^|[_-])(ABK[_-]?FIELD)(?=[_-]|$)/i) ||
      n.match(/_([A-Z]+_[A-Z]+)_\\d{6,}/i) ||
      n.match(/_([A-Z]+_[A-Z]+)_/i);
    const rawLoc = m?.[1] || "";
    const cleaned = rawLoc.replace(/[-_]/g, " ").trim();
    return cleaned ? cleaned.toUpperCase() : "—";
  }, [file?.name]);

  const workableCount = useMemo(() => (data?.points || []).filter((p) => p.pass).length, [data]);
  const notWorkableCount = useMemo(() => (data?.points || []).filter((p) => !p.pass).length, [data]);
  const allMeet = useMemo(
    () => (data?.count_points || 0) > 0 && notWorkableCount === 0,
    [data?.count_points, notWorkableCount]
  );

  async function analyze(selectedFile: File, crit: Criteria) {
    setError(null);
    setBusy(true);
    try {
      if (!apiBase) throw new Error("Missing NEXT_PUBLIC_API_BASE in Vercel environment variables.");

      const form = new FormData();
      form.append("file", selectedFile);

      const url =
        `${apiBase}/analyze` +
        `?ws50m_max_knots=${encodeURIComponent(crit.ws50mMax)}` +
        `&hmax_max_ft=${encodeURIComponent(crit.hmaxMax)}` +
        `&tz_offset=${encodeURIComponent(crit.tzOffset)}`;

      const res = await fetch(url, { method: "POST", body: form });
      if (!res.ok) throw new Error(await res.text());

      setData((await res.json()) as Result);
    } catch (e: any) {
      setData(null);
      setError(e?.message || "Analyze failed");
    } finally {
      setBusy(false);
    }
  }

  function onPickFile(f: File | null) {
    if (!f) return;
    setFile(f);
    void analyze(f, criteria);
  }

  function toggleCriteriaPanel() {
    setShowCriteriaPanel((v) => !v);
    setTimeout(() => {
      panelRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    }, 0);
  }

  function applyChanges() {
    const cleaned: Criteria = {
      ...criteria,
      ws50mMax: Number(draftWs50m),
      hmaxMax: Number(draftHmax),
      // tpMax remains original and hidden
    };

    setCriteria(cleaned);
    try {
      localStorage.setItem("weatherCriteria", JSON.stringify(cleaned));
    } catch {}

    if (file) void analyze(file, cleaned);
  }

  const dailySummary = useMemo(() => {
    const pts = data?.points || [];
    const byDate = new Map<string, Point[]>();
    for (const p of pts) {
      const k = ddmmFromISO(p.time);
      byDate.set(k, [...(byDate.get(k) || []), p]);
    }

    const rows = Array.from(byDate.entries()).map(([ddmm, arr]) => {
      const maxWind = Math.max(...arr.map((x) => x.ws50m_knots ?? -Infinity));
      const maxSea = Math.max(...arr.map((x) => x.hmax_ft ?? -Infinity));
      const maxTp = Math.max(...arr.map((x) => x.tp_s ?? -Infinity));
      const dayPass = arr.every((x) => x.pass);

      const reason = dayPass
        ? "Within limits"
        : formatReason(criteria, {
            ws50m: Number.isFinite(maxWind) ? maxWind : undefined,
            hmax: Number.isFinite(maxSea) ? maxSea : undefined,
            tp: Number.isFinite(maxTp) ? maxTp : undefined,
          });

      return {
        day: dayNameFromISO(arr[0].time),
        date: ddmm,
        maxWind: Number.isFinite(maxWind) ? n1(maxWind) : null,
        maxSea: Number.isFinite(maxSea) ? n1(maxSea) : null,
        maxTp: Number.isFinite(maxTp) ? n1(maxTp) : null,
        status: dayPass ? "SUITABLE" : "NOT SUITABLE",
        reason,
      };
    });

    rows.sort((a, b) => {
      const ta = pts.find((p) => ddmmFromISO(p.time) === a.date)?.time || "";
      const tb = pts.find((p) => ddmmFromISO(p.time) === b.date)?.time || "";
      return ta.localeCompare(tb);
    });

    return rows;
  }, [data, criteria]);

  const periodRows = useMemo(() => {
    const pts = data?.points || [];
    return pts.map((p) => {
      const reason = p.pass
        ? "Within limits"
        : formatReason(criteria, {
            ws50m: p.ws50m_knots,
            hmax: p.hmax_ft,
            tp: p.tp_s,
          });

      return {
        date: ddmmFromISO(p.time),
        time: hhmmFromISO(p.time),
        day: dayNameFromISO(p.time),
        dir: p.dir || "—",
        ws50m: p.ws50m_knots ?? null,
        hmax: p.hmax_ft ?? null,
        tp: p.tp_s ?? null,
        pass: p.pass,
        reason,
      };
    });
  }, [data, criteria]);

  return (
    <main className="appShell">
      <header className="appTopbar">
        <div className="appBrand"><div className="appLogo">≋</div><div><div className="appName">GeoStorm</div><div className="appSubtitle">Marine Weather Operations</div></div></div>
        <div className={busy ? "connectionState isBusy" : "connectionState"}><span className="connectionDot" />{busy ? "Analyzing" : "Ready"}</div>
      </header>
      <div className="appContent">
        {activeTab === "overview" && <>
          <section className="welcomeBlock"><div className="eyebrow">FORECAST OVERVIEW</div><h1>Weather assessment</h1><p>Check marine conditions against your work criteria.</p></section>
          <section className="uploadPanel"><div className="panelIcon">↑</div><div className="uploadCopy"><h2>{file ? "Forecast selected" : "Upload StormGeo forecast"}</h2><p>{file ? file.name : "Choose a PDF report to analyze weather conditions."}</p></div><label className="primaryUpload"><input type="file" accept="application/pdf" onChange={(e) => onPickFile(e.target.files?.[0] ?? null)} />{busy ? "Analyzing…" : file ? "Replace PDF" : "Choose PDF"}</label>{error && <pre className="errorBox">{error}</pre>}{busy && <div className="progressTrack"><span /></div>}</section>
          <section className="sectionHeading"><div><div className="eyebrow">RESULTS</div><h2>Assessment summary</h2></div><span className="resultCount">{data?.count_points ?? 0} periods</span></section>
          <section className="mobileStats">
            <article className="statCard locationStat"><span className="statLabel">Location</span><strong>{location}</strong><small>Forecast area</small></article>
            <article className="statCard"><span className="statLabel">Total periods</span><strong>{data?.count_points ?? "—"}</strong><small>Forecast samples</small></article>
            <article className="statCard goodStat"><span className="statLabel">Workable</span><strong>{data ? workableCount : "—"}</strong><small>{data && data.count_points ? Math.round((workableCount / data.count_points) * 100) : 0}% of periods</small></article>
            <article className="statCard badStat"><span className="statLabel">Not workable</span><strong>{data ? notWorkableCount : "—"}</strong><small>Outside criteria</small></article>
          </section>
          {data && <section className={`assessmentBanner ${allMeet ? "assessmentGood" : "assessmentBad"}`}><span className="assessmentSymbol">{allMeet ? "✓" : "!"}</span><div><strong>{allMeet ? "All periods meet criteria" : "Some periods do not meet criteria"}</strong><p>Wind &lt; {criteria.ws50mMax} kts · Sea ≤ {criteria.hmaxMax} ft</p></div></section>}
          <section className="contentPanel"><div className="panelHeading"><div><div className="eyebrow">DAY BY DAY</div><h2>Daily summary</h2></div><span>{dailySummary.length} days</span></div>
            {dailySummary.length === 0 ? <div className="emptyState"><span>▤</span><strong>No forecast loaded</strong><p>Upload a StormGeo PDF to see the daily assessment.</p></div> :
              <div className="dailyCards">{dailySummary.map((r, i) => <article className="dailyCard" key={i}><div className="dailyCardTop"><div><strong>{r.day}</strong><span>{r.date}</span></div><span className={`statusBadge ${r.status === "SUITABLE" ? "statusGood" : "statusBad"}`}>{r.status}</span></div><div className="dailyMetrics"><div><span>Max wind</span><strong className={r.maxWind !== null && r.maxWind >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.maxWind ?? "—"} <small>kts</small></strong></div><div><span>Max sea</span><strong className={r.maxSea !== null && r.maxSea > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.maxSea ?? "—"} <small>ft</small></strong></div><div><span>Max TP</span><strong className={r.maxTp !== null && r.maxTp > criteria.tpMax ? "badNum" : "goodNum"}>{r.maxTp ?? "—"} <small>s</small></strong></div></div>{r.status !== "SUITABLE" && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}
          </section>
        </>}
        {activeTab === "periods" && <>
          <section className="welcomeBlock"><div className="eyebrow">DETAILED FORECAST</div><h1>Forecast periods</h1><p>Review each time slot and its workability result.</p></section>
          <section className="contentPanel"><div className="panelHeading"><div><div className="eyebrow">ALL DATA POINTS</div><h2>Period details</h2></div><span>{periodRows.length} periods</span></div>
            {periodRows.length === 0 ? <div className="emptyState"><span>◷</span><strong>No periods available</strong><p>Upload a StormGeo PDF from Overview first.</p></div> :
              <div className="periodCards">{periodRows.map((r, i) => <article className="periodCard" key={i}><div className="periodCardTop"><div><strong>{r.day}</strong><span>{r.date} · {r.time} GST</span></div><span className={`statusBadge ${r.pass ? "statusGood" : "statusBad"}`}>{r.pass ? "WORKABLE" : "NOT WORKABLE"}</span></div><div className="periodMetrics"><div><span>Wind direction</span><strong>{r.dir}</strong></div><div><span>Wind</span><strong className={r.ws50m !== null && r.ws50m >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.ws50m !== null ? n1(r.ws50m) : "—"} <small>kts</small></strong></div><div><span>Sea (Hmax)</span><strong className={r.hmax !== null && r.hmax > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.hmax !== null ? n1(r.hmax) : "—"} <small>ft</small></strong></div><div><span>Peak period</span><strong className={r.tp !== null && r.tp > criteria.tpMax ? "badNum" : "goodNum"}>{r.tp !== null ? n1(r.tp) : "—"} <small>s</small></strong></div></div>{!r.pass && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}
          </section>
        </>}
        {activeTab === "settings" && <>
          <section className="welcomeBlock"><div className="eyebrow">CONFIGURATION</div><h1>Work criteria</h1><p>Set the weather limits used to assess each forecast period.</p></section>
          <section className="contentPanel settingsPanel" ref={(el) => (panelRef.current = el)}><div className="panelHeading"><div><div className="eyebrow">THRESHOLDS</div><h2>Operating limits</h2></div><span>GST · UTC+4</span></div>
            <div className="settingsField"><label htmlFor="wind-limit">Maximum wind speed</label><div className="inputWithUnit"><input id="wind-limit" type="number" min="0" step="0.1" value={draftWs50m} onChange={(e) => setDraftWs50m(Number(e.target.value))}/><span>knots</span></div><small>Workable when wind is strictly below this limit.</small></div>
            <div className="settingsField"><label htmlFor="sea-limit">Maximum sea height (Hmax)</label><div className="inputWithUnit"><input id="sea-limit" type="number" min="0" step="0.1" value={draftHmax} onChange={(e) => setDraftHmax(Number(e.target.value))}/><span>ft</span></div><small>Workable when Hmax is at or below this limit.</small></div>
            <div className="criteriaPreview"><div><span>Wind limit</span><strong>&lt; {criteria.ws50mMax} kts</strong></div><div><span>Sea limit</span><strong>≤ {criteria.hmaxMax} ft</strong></div><div><span>Peak period</span><strong>&lt; {criteria.tpMax} s</strong></div></div>
            <button className="saveCriteriaBtn" type="button" onClick={applyChanges}>Save criteria{file ? " & re-analyze" : ""}</button>{error && <pre className="errorBox">{error}</pre>}
          </section>
          <section className="settingsNote"><strong>Analysis rules remain unchanged</strong><p>Only the wind and sea thresholds above are editable here. Peak period retains its existing 5-second limit.</p></section>
        </>}
      </div>
      <nav className="bottomNav" aria-label="Main navigation">
        <button type="button" className={activeTab === "overview" ? "navItem active" : "navItem"} onClick={() => setActiveTab("overview")}><span>⌂</span><small>Overview</small></button>
        <button type="button" className={activeTab === "periods" ? "navItem active" : "navItem"} onClick={() => setActiveTab("periods")}><span>▤</span><small>Periods</small></button>
        <button type="button" className={activeTab === "settings" ? "navItem active" : "navItem"} onClick={() => setActiveTab("settings")}><span>⚙</span><small>Criteria</small></button>
      </nav>
    </main>
  );
}
