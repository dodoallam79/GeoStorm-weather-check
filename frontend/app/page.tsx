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

type Window = { start: string; end: string | null; last_pass_time?: string; count_points: number };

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
      // Recalculate the day from the same raw values and inclusive/exclusive
      // limits used by the event cards; do not trust a possibly stale API flag.
      const dayPass = arr.every((x) =>
        x.ws50m_knots !== undefined &&
        x.hmax_ft !== undefined &&
        x.tp_s !== undefined &&
        x.ws50m_knots < criteria.ws50mMax &&
        x.hmax_ft <= criteria.hmaxMax &&
        x.tp_s <= criteria.tpMax
      );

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

      const withinCriteria =
        (p.ws50m_knots === undefined || p.ws50m_knots < criteria.ws50mMax) &&
        (p.hmax_ft === undefined || p.hmax_ft <= criteria.hmaxMax) &&
        (p.tp_s === undefined || p.tp_s <= criteria.tpMax);
      return {
        date: ddmmFromISO(p.time),
        time: hhmmFromISO(p.time),
        day: dayNameFromISO(p.time),
        dir: p.dir || "—",
        ws50m: p.ws50m_knots ?? null,
        hmax: p.hmax_ft ?? null,
        tp: p.tp_s ?? null,
        pass: withinCriteria,
        reason: withinCriteria ? "Within limits" : formatReason(criteria, {
          ws50m: p.ws50m_knots, hmax: p.hmax_ft, tp: p.tp_s,
        }),
      };
    });
  }, [data, criteria]);

  const timelineRows = useMemo(() => {
    const groups = new Map<string, typeof periodRows>();
    for (const row of periodRows) {
      groups.set(row.date, [...(groups.get(row.date) || []), row]);
    }
    const selected: typeof periodRows = [];
    for (const rows of Array.from(groups.values())) {
      if (!rows.length) continue;
      const atHour = (target: number) => rows.reduce((best, row) => {
        const hour = Number(row.time.slice(0, 2));
        const bestHour = Number(best.time.slice(0, 2));
        return Math.abs(hour - target) < Math.abs(bestHour - target) ? row : best;
      }, rows[0]);
      const chosen = new Map<string, typeof rows[number]>();
      chosen.set(atHour(6).time, atHour(6));
      chosen.set(atHour(18).time, atHour(18));
      // If operating status changes during the day, show the two samples
      // immediately around the first transition as well.
      for (let i = 1; i < rows.length; i++) {
        if (rows[i].pass !== rows[i - 1].pass) {
          chosen.set(rows[i - 1].time, rows[i - 1]);
          chosen.set(rows[i].time, rows[i]);
          break;
        }
      }
      selected.push(...Array.from(chosen.values()).sort((a,b) => a.time.localeCompare(b.time)));
    }
    return selected;
  }, [periodRows]);

  return (
    <main className="appShell offshoreShell">
      <header className="appTopbar offshoreTopbar">
        <div className="appBrand"><div className="appLogo">≋</div><div><div className="appName">GeoStorm criteria analysis</div><div className="appSubtitle">OFFSHORE INTELLIGENCE</div></div></div>
        <div className={busy ? "connectionState isBusy" : "connectionState"}><span className="connectionDot" />{busy ? "ANALYZING" : "SYSTEM READY"}</div>
      </header>

      <div className="appContent offshoreContent">
        {activeTab === "overview" && <>
          <section className="referenceHomeHero">
            <div className="referenceBrand"><span className="brandWave">≋</span><div><strong>GeoStorm</strong><small>Weather Criteria Checker</small></div></div>
            <div className="referenceForecast"><b>／ StormGeo</b> Forecast Analyzer</div>
            <div className="vesselScene" aria-label="Offshore support vessel illustration">
              <div className="sceneSun"></div><div className="sceneHorizon"></div>
              <img src="/adnoc-s03.jpg" alt="ADNOC S03 offshore support vessel" className="vesselPhoto" />            </div>
            <div className="homeActionGrid">
              <button type="button" className="homeAction analyzeAction" onClick={() => setActiveTab("analyze")}><span>▤</span><strong>Analyze<br/>Forecast</strong><small>Upload StormGeo PDF</small></button>
              <button type="button" className="homeAction criteriaAction" onClick={() => setActiveTab("settings")}><span>☷</span><strong>Criteria</strong><small>Set Wind &amp; Wave Limits</small></button>
              <button type="button" className="homeAction insightsAction" onClick={() => setActiveTab("insights")}><span>▥</span><strong>Insights</strong><small>Trends &amp; Statistics</small></button>
            </div>
            <div className="homeCriteria" onClick={() => setActiveTab("settings")} role="button" tabIndex={0}>
              <strong>◎ Criteria (Default)　›</strong>
              <div><span>≋ <b>Ws50m</b><em>&lt; {criteria.ws50mMax} kn</em></span><span>≋ <b>Hmax</b><em>≤ {criteria.hmaxMax} ft</em></span><span>◴ <b>Tp</b><em>≤ {criteria.tpMax} s</em></span></div>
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
            <div><span>PEAK PERIOD</span><strong>≤ {criteria.tpMax} <small>SEC</small></strong></div>
          </section>

          <section className="uploadPanel offshoreUpload">
            <div className="uploadCopy"><div className="eyebrow">FORECAST INPUT</div><h2>{file ? "Forecast loaded" : "Analyze a StormGeo forecast"}</h2><p>{file ? file.name : "Import the latest PDF to identify continuous operational periods."}</p></div>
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
            <article className="statCard goodStat"><span className="statLabel">OPERATIONAL DAYS</span><strong>{data ? dailySummary.filter((r) => r.status === "SUITABLE").length : "—"}</strong><small>{data ? Math.round(dailySummary.filter((r) => r.status === "SUITABLE").length / Math.max(dailySummary.length,1) * 100) : 0}% of days</small></article>
            <article className="statCard badStat"><span className="statLabel">NOT WORKABLE</span><strong>{data ? notWorkableCount : "—"}</strong><small>Outside criteria</small></article>
          </section>

          <section className="contentPanel offshorePanel">
            <div className="panelHeading"><div><div className="eyebrow">CONTINUOUS OPERATION</div><h2>Next operational period</h2></div><span className="windowMark">GST · UTC+4</span></div>
            {data?.next_window ? <div className="nextWindow"><div><span>NEXT OPERATIONAL PERIOD</span><strong>{ddmmFromISO(data.next_window.start)} · {hhmmFromISO(data.next_window.start)}</strong></div><div><span>{data.next_window.end ? "UNTIL" : "LAST CONFIRMED"}</span><strong>{ddmmFromISO(data.next_window.end || data.next_window.last_pass_time || data.next_window.start)} · {hhmmFromISO(data.next_window.end || data.next_window.last_pass_time || data.next_window.start)}</strong></div><div><span>VALID PERIODS</span><strong>{data.next_window.count_points}</strong></div></div> : <div className="windowEmpty">{data ? "No continuous operational period was identified in this forecast." : "Your next continuous period meeting all operating criteria will appear here after analysis."}</div>}
            {data?.windows?.length ? <div className="windowList">{data.windows.slice(0,4).map((w,i)=><div className="windowRow" key={i}><span className="windowIndex">0{i+1}</span><div><strong>{ddmmFromISO(w.start)} · {hhmmFromISO(w.start)} — {ddmmFromISO(w.end || w.last_pass_time || w.start)} · {hhmmFromISO(w.end || w.last_pass_time || w.start)}</strong><small>{w.count_points} operational forecast periods</small></div><span className="windowTag">GO</span></div>)}</div> : null}
          </section>

          <section className="contentPanel offshorePanel">
            <div className="panelHeading"><div><div className="eyebrow">DAILY OPERABILITY</div><h2>Daily assessment</h2></div><span>{dailySummary.length} days</span></div>
            {dailySummary.length === 0 ? <div className="emptyState"><strong>Forecast data not loaded</strong><p>Upload a StormGeo PDF to generate daily operational status.</p></div> :
              <div className="dailyCards">{dailySummary.map((r,i)=><article className="dailyCard" key={i}><div className="dailyCardTop"><div><strong>{r.day}</strong><span>{r.date}</span></div><span className={`statusBadge ${r.status === "SUITABLE" ? "statusGood" : "statusBad"}`}>{r.status === "SUITABLE" ? "GO" : "NO-GO"}</span></div><div className="dailyMetrics"><div><span>MAX WIND</span><strong className={r.maxWind !== null && r.maxWind >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.maxWind ?? "—"} <small>KTS</small></strong></div><div><span>MAX SEA</span><strong className={r.maxSea !== null && r.maxSea > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.maxSea ?? "—"} <small>FT</small></strong></div><div><span>MAX TP</span><strong className={r.maxTp !== null && r.maxTp > criteria.tpMax ? "badNum" : "goodNum"}>{r.maxTp ?? "—"} <small>SEC</small></strong></div></div>{r.status !== "SUITABLE" && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}
          </section>
        </>}

        {activeTab === "analyze" && <>
          <section className="subpageHero"><div className="eyebrow">STORMGEO FORECAST ANALYZER</div><h1>Analysis Result</h1><p>{file ? file.name : "Upload a StormGeo forecast PDF to begin analysis."}</p></section>
          <section className="analysisUpload"><label className="primaryUpload"><input type="file" accept="application/pdf" onChange={(e) => onPickFile(e.target.files?.[0] ?? null)} />{busy ? "ANALYZING…" : file ? "REPLACE FORECAST PDF" : "＋ UPLOAD FORECAST PDF"}</label>{error && <pre className="errorBox">{error}</pre>}</section>
          {data && <>
            <section className="resultGaugePanel"><div className="gaugeRing" style={{"--progress": `${Math.round(dailySummary.filter((r) => r.status === "SUITABLE").length / Math.max(dailySummary.length,1) * 100)}%`} as React.CSSProperties}><div><strong>{Math.round(dailySummary.filter((r) => r.status === "SUITABLE").length / Math.max(dailySummary.length,1) * 100)}%</strong><b>Operational days</b><small>{dailySummary.filter((r) => r.status === "SUITABLE").length} of {dailySummary.length} forecast days</small></div></div></section>
            
          </>}
          <div className="resultSegment"><button type="button" className={analysisView === "timeline" ? "selected" : ""} onClick={() => setAnalysisView("timeline")}>▦ Timeline</button><button type="button" className={analysisView === "summary" ? "selected" : ""} onClick={() => setAnalysisView("summary")}>▥ Summary</button><button type="button" className={analysisView === "details" ? "selected" : ""} onClick={() => setAnalysisView("details")}>▤ Details</button></div>
          {analysisView === "summary" ? <section className="contentPanel offshorePanel"><div className="panelHeading"><h2>Daily Summary</h2><span>{dailySummary.length} days</span></div>{dailySummary.map((r,i)=><div className="summaryLine" key={i}><b>{r.day} · {r.date}</b><span>{r.maxWind ?? "—"} kts</span><span>{r.maxSea ?? "—"} ft</span><strong className={r.status === "SUITABLE" ? "goodNum" : "badNum"}>{r.status === "SUITABLE" ? "GO" : "NO-GO"}</strong></div>)}</section> :
          <section className="contentPanel offshorePanel"><div className="panelHeading"><div><div className="eyebrow">DETAILED CONDITIONS</div><h2>{analysisView === "details" ? "Selected forecast events" : "Operational timeline"}</h2></div><span>{timelineRows.length} events · max 5 per day</span></div>{periodRows.length === 0 ? <div className="emptyState"><strong>No forecast loaded</strong><p>Upload a StormGeo PDF to view its weather periods.</p></div> : <div className="periodCards">{timelineRows.map((r,i)=><article className="periodCard" key={i}><div className="periodCardTop"><div><strong>{r.day} · {r.date}</strong><span>{r.time} GST</span></div><span className={`statusBadge ${r.pass ? "statusGood" : "statusBad"}`}>{r.pass ? "GO" : "NO-GO"}</span></div><div className="periodMetrics"><div><span>WIND DIRECTION</span><strong>{r.dir}</strong></div><div><span>Ws50m</span><strong className={r.ws50m !== null && r.ws50m >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.ws50m !== null ? n1(r.ws50m) : "—"} <small>kn</small></strong></div><div><span>Hmax</span><strong className={r.hmax !== null && r.hmax > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.hmax !== null ? n1(r.hmax) : "—"} <small>ft</small></strong></div><div><span>Tp</span><strong className={r.tp !== null && r.tp > criteria.tpMax ? "badNum" : "goodNum"}>{r.tp !== null ? n1(r.tp) : "—"} <small>s</small></strong></div></div>{!r.pass && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}</section>}

        </>}
        {activeTab === "insights" && <>
          <section className="subpageHero"><div className="eyebrow">TRENDS &amp; STATISTICS</div><h1>Insights</h1><p>Weather patterns across the analyzed forecast.</p></section>
          {!data ? <section className="contentPanel offshorePanel"><div className="emptyState"><strong>No analysis available</strong><p>Analyze a StormGeo PDF to view trends and statistics.</p></div></section> : <>
            <section className="mobileStats offshoreStats"><article className="statCard"><span className="statLabel">OPERATIONAL DAYS</span><strong>{dailySummary.filter((r) => r.status === "SUITABLE").length} / {dailySummary.length}</strong></article><article className="statCard"><span className="statLabel">OPERATIONAL RATE</span><strong>{Math.round(dailySummary.filter((r) => r.status === "SUITABLE").length / Math.max(dailySummary.length,1) * 100)}%</strong></article></section>
            <section className="contentPanel offshorePanel"><div className="panelHeading"><h2>Daily operational status</h2><span>{dailySummary.length} days</span></div>{dailySummary.map((r,i)=><div className="insightBar" key={i}><span>{r.day} {r.date}</span><div><i style={{width: `${r.status === "SUITABLE" ? 100 : 0}%`}} /></div><b>{r.status === "SUITABLE" ? "OPERATIONAL" : "NOT OPERATIONAL"}</b></div>)}</section>
            <section className="contentPanel offshorePanel"><div className="panelHeading"><div><div className="eyebrow">EXTREME WEATHER WITHIN THE FORECASTED DURATION</div><h2>Maximum weather conditions</h2></div><span>Full forecast</span></div>
              <div className="maxWeatherGrid">
                <article><span>MAX WIND · WS50M</span><strong>{data.points.some(p => p.ws50m_knots !== undefined) ? n1(Math.max(...data.points.map(p => p.ws50m_knots ?? -Infinity))) : "—"} <small>kn</small></strong><em>Direction: {(() => { const peak = data.points.filter(p => p.ws50m_knots !== undefined).reduce<Point | null>((best,p) => !best || (p.ws50m_knots ?? -Infinity) > (best.ws50m_knots ?? -Infinity) ? p : best, null); return peak?.dir || "Not available"; })()}</em></article>
                <article><span>MAX SEA · HMAX</span><strong>{data.points.some(p => p.hmax_ft !== undefined) ? n1(Math.max(...data.points.map(p => p.hmax_ft ?? -Infinity))) : "—"} <small>ft</small></strong><em>Maximum forecast significant/individual sea height (Hmax)</em></article>
                <article><span>MAX PEAK PERIOD · TP</span><strong>{data.points.some(p => p.tp_s !== undefined) ? n1(Math.max(...data.points.map(p => p.tp_s ?? -Infinity))) : "—"} <small>s</small></strong><em>Peak wave period</em></article>
              </div>
              <p className="insightNote">Wind direction is shown at the forecast period with the highest Ws50m. Wave direction is not currently provided by the PDF data extracted by GeoStorm.</p>
            </section>
          </>}
        </>}
        {activeTab === "settings" && <>
          <section className="subpageHero"><div className="eyebrow">OPERATIONAL LIMITS</div><h1>Work criteria</h1><p>Configure the limits used by the weather assessment engine.</p></section>
          <section className="contentPanel settingsPanel offshorePanel" ref={(el) => (panelRef.current = el)}><div className="panelHeading"><div><div className="eyebrow">THRESHOLD CONTROL</div><h2>Operating limits</h2></div><span className="windowMark">GST · UTC+4</span></div>
            <div className="settingsField"><label htmlFor="wind-limit">Maximum wind speed · Ws50m</label><div className="inputWithUnit"><input id="wind-limit" type="number" min="0" step="0.1" value={draftWs50m} onChange={(e) => setDraftWs50m(Number(e.target.value))}/><span>knots</span></div><small>Workable when wind is strictly below this limit.</small></div>
            <div className="settingsField"><label htmlFor="sea-limit">Maximum sea height · Hmax</label><div className="inputWithUnit"><input id="sea-limit" type="number" min="0" step="0.1" value={draftHmax} onChange={(e) => setDraftHmax(Number(e.target.value))}/><span>ft</span></div><small>Workable when Hmax is at or below this limit.</small></div>
            <div className="criteriaPreview"><div><span>WIND LIMIT</span><strong>&lt; {criteria.ws50mMax} kts</strong></div><div><span>SEA LIMIT</span><strong>≤ {criteria.hmaxMax} ft</strong></div><div><span>PEAK PERIOD</span><strong>≤ {criteria.tpMax} sec</strong></div></div>
            <button className="saveCriteriaBtn" type="button" onClick={applyChanges}>SAVE OPERATING LIMITS{file ? " & RE-ANALYZE" : ""}</button>{error && <pre className="errorBox">{error}</pre>}
          </section>
          <section className="settingsNote"><strong>Assessment engine unchanged</strong><p>Wind, sea and peak-period evaluation retain their existing rules. Only the wind and sea thresholds are editable here.</p></section>
        </>}
      </div>
      <nav className="bottomNav offshoreNav" aria-label="Main navigation">
        <button type="button" className={activeTab === "overview" ? "navItem active" : "navItem"} onClick={() => setActiveTab("overview")}><span>⌂</span><small>Home</small></button>
        <button type="button" className={activeTab === "analyze" ? "navItem active" : "navItem"} onClick={() => setActiveTab("analyze")}><span>▤</span><small>Analyze</small></button>
        <button type="button" className={activeTab === "settings" ? "navItem active" : "navItem"} onClick={() => setActiveTab("settings")}><span>⚙</span><small>Settings</small></button>
      </nav>
    </main>
  );
}
