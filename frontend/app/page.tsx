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
  const [activeTab, setActiveTab] = useState<"overview" | "analyze" | "settings" | "insights">("overview");
  const [analysisView, setAnalysisView] = useState<"timeline" | "summary" | "details">("timeline");

  const [criteria, setCriteria] = useState<Criteria>(DEFAULT_CRITERIA);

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
    <main className="appShell offshoreShell">
      <header className="appTopbar offshoreTopbar">
        <div className="appBrand"><div className="appLogo">≋</div><div><div className="appName">GeoStrom analysis</div><div className="appSubtitle">OFFSHORE INTELLIGENCE</div></div></div>
        <div className={busy ? "connectionState isBusy" : "connectionState"}><span className="connectionDot" />{busy ? "ANALYZING" : "SYSTEM READY"}</div>
      </header>

      <div className="appContent offshoreContent">
        {activeTab === "overview" && <>
          <section className="referenceHomeHero">
            <div className="referenceBrand"><span className="brandWave">≋</span><div><strong>GeoStorm</strong><small>Weather Criteria Checker</small></div></div>
            <div className="referenceForecast"><b>／ StormGeo</b> Forecast Analyzer</div>
            <div className="vesselScene" aria-label="Offshore support vessel illustration">
              <div className="sceneSun"></div><div className="sceneHorizon"></div>
              <svg viewBox="0 0 620 250" role="img" aria-label="Offshore support vessel" className="vesselSvg">
                <path d="M34 168 L575 168 L535 213 L112 213 Q63 202 34 168Z" fill="#073d68" stroke="#36bce8" strokeWidth="3"/>
                <path d="M75 165 L130 139 L180 139 L180 165Z" fill="#e4a72f" stroke="#f4cf62" strokeWidth="3"/>
                <path d="M145 139 L162 95 L175 95 L190 139" fill="none" stroke="#f5c34e" strokeWidth="8"/>
                <path d="M175 164 L215 116 L274 116 L305 164Z" fill="#0c5b91" stroke="#8bd7ed" strokeWidth="2"/>
                <rect x="225" y="84" width="68" height="33" rx="3" fill="#dce9f2"/><rect x="239" y="58" width="44" height="26" fill="#eaf3f7"/>
                <rect x="246" y="42" width="5" height="16" fill="#eaf3f7"/><path d="M248 42 L260 23 L263 42" fill="none" stroke="#eaf3f7" strokeWidth="3"/>
                <rect x="301" y="130" width="185" height="34" fill="#07508a"/><path d="M318 130 L336 101 L455 101 L486 130Z" fill="#0e6da6"/>
                <rect x="349" y="78" width="92" height="23" fill="#e6eef3"/><rect x="364" y="58" width="62" height="20" fill="#f4f7f8"/>
                <path d="M355 58 V34 H360 V58 M355 36 L385 20" stroke="#e9f1f6" strokeWidth="4" fill="none"/>
                <g fill="#173d5a"><rect x="235" y="91" width="12" height="9"/><rect x="253" y="91" width="12" height="9"/><rect x="271" y="91" width="12" height="9"/><rect x="366" y="64" width="13" height="10"/><rect x="385" y="64" width="13" height="10"/><rect x="404" y="64" width="13" height="10"/></g>
                <text x="405" y="153" fill="#ffffff" fontSize="16" fontWeight="800" textAnchor="middle">ADNOC</text>
                <path d="M18 220 Q70 205 120 221 T220 221 T320 221 T420 221 T520 221 T620 221" stroke="#32bde7" strokeWidth="5" fill="none" opacity=".85"/>
                <path d="M0 236 Q50 224 100 236 T200 236 T300 236 T400 236 T500 236 T620 236" stroke="#a6eaff" strokeWidth="2" fill="none" opacity=".7"/>
              </svg>
            </div>
            <div className="homeActionGrid">
              <button type="button" className="homeAction analyzeAction" onClick={() => setActiveTab("analyze")}><span>▤</span><strong>Analyze<br/>Forecast</strong><small>Upload StormGeo PDF</small></button>
              <button type="button" className="homeAction criteriaAction" onClick={() => setActiveTab("settings")}><span>☷</span><strong>Criteria</strong><small>Set Wind &amp; Wave Limits</small></button>
              <button type="button" className="homeAction insightsAction" onClick={() => setActiveTab("insights")}><span>▥</span><strong>Insights</strong><small>Trends &amp; Statistics</small></button>
            </div>
            <div className="homeCriteria" onClick={() => setActiveTab("settings")} role="button" tabIndex={0}>
              <strong>◎ Criteria (Default)　›</strong>
              <div><span>≋ <b>Ws50m</b><em>&lt; {criteria.ws50mMax} kn</em></span><span>≋ <b>Hmax</b><em>≤ {criteria.hmaxMax} ft</em></span><span>◴ <b>Tp</b><em>&lt; {criteria.tpMax} s</em></span></div>
            </div>
          </section>

          <section className="missionHeader">
            <div><div className="eyebrow">OPERATIONAL STATUS</div><h2>Weather decision</h2></div>
            <span className="resultCount">{data?.count_points ?? 0} forecast periods</span>
          </section>
          <section className={`decisionPanel ${!data ? "decisionPending" : allMeet ? "decisionGo" : "decisionNoGo"}`}>
            <div className="decisionLeft">
              <span className="decisionEyebrow">{!data ? "AWAITING FORECAST" : "OVERALL ASSESSMENT"}</span>
              <strong>{!data ? "NO DATA" : allMeet ? "GO" : "NO-GO"}</strong>
              <span className="decisionCaption">{!data ? "Upload a StormGeo PDF to assess conditions." : allMeet ? "All forecast periods meet the current criteria." : "One or more periods exceed the operating limits."}</span>
            </div>
            <div className="decisionGauge">{!data ? "—" : allMeet ? "✓" : "!"}</div>
          </section>

          <section className="criteriaStrip">
            <div><span>WIND · WS50M</span><strong>&lt; {criteria.ws50mMax} <small>KTS</small></strong></div>
            <div><span>SEA · HMAX</span><strong>≤ {criteria.hmaxMax} <small>FT</small></strong></div>
            <div><span>PEAK PERIOD</span><strong>&lt; {criteria.tpMax} <small>SEC</small></strong></div>
          </section>

          <section className="uploadPanel offshoreUpload">
            <div className="uploadCopy"><div className="eyebrow">FORECAST INPUT</div><h2>{file ? "Forecast loaded" : "Analyze a StormGeo forecast"}</h2><p>{file ? file.name : "Import the latest PDF to calculate safe weather windows."}</p></div>
            <label className="primaryUpload"><input type="file" accept="application/pdf" onChange={(e) => onPickFile(e.target.files?.[0] ?? null)} />{busy ? "ANALYZING FORECAST…" : file ? "REPLACE REPORT" : "＋  UPLOAD FORECAST PDF"}</label>
            {error && <pre className="errorBox">{error}</pre>}{busy && <div className="progressTrack"><span /></div>}
          </section>

          <section className="missionHeader">
            <div><div className="eyebrow">FORECAST PERFORMANCE</div><h2>Operational snapshot</h2></div>
            <span className="resultCount">{location}</span>
          </section>
          <section className="mobileStats offshoreStats">
            <article className="statCard locationStat"><span className="statLabel">FIELD / LOCATION</span><strong>{location}</strong><small>Forecast area</small></article>
            <article className="statCard"><span className="statLabel">TOTAL PERIODS</span><strong>{data?.count_points ?? "—"}</strong><small>Forecast samples</small></article>
            <article className="statCard goodStat"><span className="statLabel">WORKABLE</span><strong>{data ? workableCount : "—"}</strong><small>{data && data.count_points ? Math.round((workableCount / data.count_points) * 100) : 0}% of periods</small></article>
            <article className="statCard badStat"><span className="statLabel">NOT WORKABLE</span><strong>{data ? notWorkableCount : "—"}</strong><small>Outside criteria</small></article>
          </section>

          <section className="contentPanel offshorePanel">
            <div className="panelHeading"><div><div className="eyebrow">CONTINUOUS OPERABILITY</div><h2>Next workable window</h2></div><span className="windowMark">GST · UTC+4</span></div>
            {data?.next_window ? <div className="nextWindow"><div><span>NEXT AVAILABLE</span><strong>{ddmmFromISO(data.next_window.start)} · {hhmmFromISO(data.next_window.start)}</strong></div><div><span>UNTIL</span><strong>{ddmmFromISO(data.next_window.end)} · {hhmmFromISO(data.next_window.end)}</strong></div><div><span>VALID PERIODS</span><strong>{data.next_window.count_points}</strong></div></div> : <div className="windowEmpty">{data ? "No workable window identified in this forecast." : "Your next workable weather window will appear here after analysis."}</div>}
            {data?.windows?.length ? <div className="windowList">{data.windows.slice(0,4).map((w,i)=><div className="windowRow" key={i}><span className="windowIndex">0{i+1}</span><div><strong>{ddmmFromISO(w.start)} · {hhmmFromISO(w.start)} — {ddmmFromISO(w.end)} · {hhmmFromISO(w.end)}</strong><small>{w.count_points} workable forecast periods</small></div><span className="windowTag">GO</span></div>)}</div> : null}
          </section>

          <section className="contentPanel offshorePanel">
            <div className="panelHeading"><div><div className="eyebrow">DAILY OPERABILITY</div><h2>Daily assessment</h2></div><span>{dailySummary.length} days</span></div>
            {dailySummary.length === 0 ? <div className="emptyState"><strong>Forecast data not loaded</strong><p>Upload a StormGeo PDF to generate daily operational status.</p></div> :
              <div className="dailyCards">{dailySummary.map((r,i)=><article className="dailyCard" key={i}><div className="dailyCardTop"><div><strong>{r.day}</strong><span>{r.date}</span></div><span className={`statusBadge ${r.status === "SUITABLE" ? "statusGood" : "statusBad"}`}>{r.status === "SUITABLE" ? "GO" : "NO-GO"}</span></div><div className="dailyMetrics"><div><span>MAX WIND</span><strong className={r.maxWind !== null && r.maxWind >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.maxWind ?? "—"} <small>KTS</small></strong></div><div><span>MAX SEA</span><strong className={r.maxSea !== null && r.maxSea > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.maxSea ?? "—"} <small>FT</small></strong></div><div><span>MAX TP</span><strong className={r.maxTp !== null && r.maxTp > criteria.tpMax ? "badNum" : "goodNum"}>{r.maxTp ?? "—"} <small>SEC</small></strong></div></div>{r.status !== "SUITABLE" && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}
          </section>
        </>}

        {activeTab === "analyze" && <>
          <section className="subpageHero">
            <div className="eyebrow">STORMGEO FORECAST ANALYZER</div><h1>Analysis Result</h1><p>{file ? file.name : "Upload a StormGeo forecast PDF to begin analysis."}</p>
          </section>
          <section className="analysisUpload">
            <label className="primaryUpload"><input type="file" accept="application/pdf" onChange={(e) => onPickFile(e.target.files?.[0] ?? null)} />{busy ? "ANALYZING…" : file ? "REPLACE FORECAST PDF" : "＋  UPLOAD FORECAST PDF"}</label>
            {error && <pre className="errorBox">{error}</pre>}
          </section>
          {data && <>
            <section className="resultGaugePanel">
              <div className="gaugeRing" style={{"--progress": `${Math.round((workableCount / Math.max(data.count_points,1))*100)}%` } as React.CSSProperties}>
                <div><strong>{Math.round((workableCount / Math.max(data.count_points,1))*100)}%</strong><b>{notWorkableCount === 0 ? "GO ✓" : "GO / NO-GO"}</b><small>Operational Windows</small></div>
              </div>
            </section>
            <section className="resultMetricGrid">
              <article><span>≋</span><b>Ws50m</b><strong>{data.points.length ? n1(Math.max(...data.points.map(p=>p.ws50m_knots ?? 0))) : "—"} <small>kn</small></strong></article>
              <article><span>≈</span><b>Hmax</b><strong>{data.points.length ? n1(Math.max(...data.points.map(p=>p.hmax_ft ?? 0))) : "—"} <small>ft</small></strong></article>
              <article><span>◴</span><b>Tp</b><strong>{data.points.length ? n1(Math.max(...data.points.map(p=>p.tp_s ?? 0))) : "—"} <small>s</small></strong></article>
            </section>
          </>}
          <div className="resultSegment">
            <button type="button" className="selected" onClick={() => setAnalysisView("timeline")}>▦ Timeline</button>
            <button type="button" className={analysisView === "summary" ? "selected" : ""} onClick={() => setAnalysisView("summary")}>▥ Summary</button>
            <button type="button" className={analysisView === "details" ? "selected" : ""} onClick={() => setAnalysisView("details")}>▤ Details</button>
          </div>
          {analysisView === "summary" ? <section className="contentPanel offshorePanel"><div className="panelHeading"><h2>Daily Summary</h2><span>{dailySummary.length} days</span></div>{dailySummary.map((r,i)=><div className="summaryLine" key={i}><b>{r.day} · {r.date}</b><span>{r.maxWind ?? "—"} kts</span><span>{r.maxSea ?? "—"} ft</span><strong className={r.status === "SUITABLE" ? "goodNum" : "badNum"}>{r.status === "SUITABLE" ? "GO" : "NO-GO"}</strong></div>)}</section> :
          <section className="contentPanel offshorePanel"><div className="panelHeading"><div><div className="eyebrow">DETAILED CONDITIONS</div><h2>{analysisView === "details" ? "All forecast details" : "Operational timeline"}</h2></div><span>{periodRows.length} periods</span></div>
            {periodRows.length === 0 ? <div className="emptyState"><strong>No forecast loaded</strong><p>Upload a StormGeo PDF to view its weather periods.</p></div> :
              <div className="periodCards">{periodRows.map((r,i)=><article className="periodCard" key={i}><div className="periodCardTop"><div><strong>{r.day} · {r.date}</strong><span>{r.time} GST</span></div><span className={`statusBadge ${r.pass ? "statusGood" : "statusBad"}`}>{r.pass ? "GO" : "NO-GO"}</span></div><div className="periodMetrics"><div><span>WIND DIRECTION</span><strong>{r.dir}</strong></div><div><span>Ws50m</span><strong className={r.ws50m !== null && r.ws50m >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.ws50m !== null ? n1(r.ws50m) : "—"} <small>kn</small></strong></div><div><span>Hmax</span><strong className={r.hmax !== null && r.hmax > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.hmax !== null ? n1(r.hmax) : "—"} <small>ft</small></strong></div><div><span>Tp</span><strong className={r.tp !== null && r.tp > criteria.tpMax ? "badNum" : "goodNum"}>{r.tp !== null ? n1(r.tp) : "—"} <small>s</small></strong></div></div>{!r.pass && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}
          </section>}
          {data && <button type="button" className="exportReport" onClick={() => window.print()}>⇩　Export Report (PDF)</button>}
        </>}
        {activeTab === "insights" && <>
          <section className="subpageHero"><div className="eyebrow">TRENDS &amp; STATISTICS</div><h1>Insights</h1><p>Weather patterns across the analyzed forecast.</p></section>
          {!data ? <section className="contentPanel offshorePanel"><div className="emptyState"><strong>No analysis available</strong><p>Analyze a StormGeo PDF to view trends and statistics.</p></div></section> :
            <><section className="mobileStats offshoreStats"><article className="statCard"><span className="statLabel">WORKABLE RATE</span><strong>{Math.round(workableCount/Math.max(data.count_points,1)*100)}%</strong></article><article className="statCard"><span className="statLabel">TOTAL WINDOWS</span><strong>{data.windows.length}</strong></article></section>
            <section className="contentPanel offshorePanel"><div className="panelHeading"><h2>Daily workability</h2><span>{dailySummary.length} days</span></div>{dailySummary.map((r,i)=><div className="insightBar" key={i}><span>{r.day} {r.date}</span><div><i style={{width:`${r.status === "SUITABLE" ? 100 : 35}%`}}/></div><b>{r.status === "SUITABLE" ? "GO" : "NO-GO"}</b></div>)}</section></>}
        </>}
<div className="eyebrow">FORECAST DATA · GST</div><h1>Period analysis</h1><p>Every forecast sample, checked against the active operating limits.</p></section>
          <section className="contentPanel offshorePanel"><div className="panelHeading"><div><div className="eyebrow">DETAILED CONDITIONS</div><h2>Forecast periods</h2></div><span>{periodRows.length} records</span></div>
            {periodRows.length === 0 ? <div className="emptyState"><strong>No forecast loaded</strong><p>Upload a StormGeo PDF from Overview first.</p></div> :
              <div className="periodCards">{periodRows.map((r,i)=><article className="periodCard" key={i}><div className="periodCardTop"><div><strong>{r.day} · {r.date}</strong><span>{r.time} GST</span></div><span className={`statusBadge ${r.pass ? "statusGood" : "statusBad"}`}>{r.pass ? "GO" : "NO-GO"}</span></div><div className="periodMetrics"><div><span>WIND DIRECTION</span><strong>{r.dir}</strong></div><div><span>WIND SPEED</span><strong className={r.ws50m !== null && r.ws50m >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.ws50m !== null ? n1(r.ws50m) : "—"} <small>KTS</small></strong></div><div><span>SEA HEIGHT</span><strong className={r.hmax !== null && r.hmax > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.hmax !== null ? n1(r.hmax) : "—"} <small>FT</small></strong></div><div><span>PEAK PERIOD</span><strong className={r.tp !== null && r.tp > criteria.tpMax ? "badNum" : "goodNum"}>{r.tp !== null ? n1(r.tp) : "—"} <small>SEC</small></strong></div></div>{!r.pass && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}
          </section>
        </>}

        {activeTab === "settings" && <>
          <section className="subpageHero"><div className="eyebrow">OPERATIONAL LIMITS</div><h1>Work criteria</h1><p>Configure the limits used by the weather assessment engine.</p></section>
          <section className="contentPanel settingsPanel offshorePanel" ref={(el) => (panelRef.current = el)}><div className="panelHeading"><div><div className="eyebrow">THRESHOLD CONTROL</div><h2>Operating limits</h2></div><span className="windowMark">GST · UTC+4</span></div>
            <div className="settingsField"><label htmlFor="wind-limit">Maximum wind speed · Ws50m</label><div className="inputWithUnit"><input id="wind-limit" type="number" min="0" step="0.1" value={draftWs50m} onChange={(e) => setDraftWs50m(Number(e.target.value))}/><span>knots</span></div><small>Workable when wind is strictly below this limit.</small></div>
            <div className="settingsField"><label htmlFor="sea-limit">Maximum sea height · Hmax</label><div className="inputWithUnit"><input id="sea-limit" type="number" min="0" step="0.1" value={draftHmax} onChange={(e) => setDraftHmax(Number(e.target.value))}/><span>ft</span></div><small>Workable when Hmax is at or below this limit.</small></div>
            <div className="criteriaPreview"><div><span>WIND LIMIT</span><strong>&lt; {criteria.ws50mMax} kts</strong></div><div><span>SEA LIMIT</span><strong>≤ {criteria.hmaxMax} ft</strong></div><div><span>PEAK PERIOD</span><strong>&lt; {criteria.tpMax} sec</strong></div></div>
            <button className="saveCriteriaBtn" type="button" onClick={applyChanges}>SAVE OPERATING LIMITS{file ? " & RE-ANALYZE" : ""}</button>{error && <pre className="errorBox">{error}</pre>}
          </section>
          <section className="settingsNote"><strong>Assessment engine unchanged</strong><p>Wind, sea and peak-period evaluation retain their existing rules. Only the wind and sea thresholds are editable here.</p></section>
        </>}
      </div>
      <nav className="bottomNav offshoreNav" aria-label="Main navigation">
        <button type="button" className={activeTab === "overview" ? "navItem active" : "navItem"} onClick={() => setActiveTab("overview")}><span>⌂</span><small>Home</small></button>
        <button type="button" className={activeTab === "analyze" || activeTab === "analyze" ? "navItem active" : "navItem"} onClick={() => setActiveTab("analyze")}><span>▤</span><small>Analyze</small></button>
        <button type="button" className={activeTab === "settings" ? "navItem active" : "navItem"} onClick={() => setActiveTab("settings")}><span>⚙</span><small>Settings</small></button>
      </nav>
    </main>
  );
}
