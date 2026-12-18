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
function dayNameFromISO(iso: string, locale = "en-GB") {
  return new Intl.DateTimeFormat(locale, { timeZone: "Asia/Dubai", weekday: "short" }).format(new Date(iso)).toUpperCase();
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
  const [showSplash, setShowSplash] = useState(true);
    useEffect(() => {
    const splashTimer = window.setTimeout(() => setShowSplash(false), 3200);
    return () => window.clearTimeout(splashTimer);
  }, []);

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
    setActiveTab("analyze");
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
      // A day is partially operational when at least one forecast event passes
      // but another event on the same day exceeds an operating limit.
      const operationalEvents = arr.filter((x) =>
        (x.ws50m_knots === undefined || x.ws50m_knots < criteria.ws50mMax) &&
        (x.hmax_ft === undefined || x.hmax_ft <= criteria.hmaxMax) &&
        (x.tp_s === undefined || x.tp_s <= criteria.tpMax)
      ).length;
      const status = operationalEvents === arr.length
        ? "SUITABLE"
        : operationalEvents > 0
          ? "PARTIALLY SUITABLE"
          : "NOT SUITABLE";

      const reason = operationalEvents === arr.length
        ? "Within limits"
        : formatReason(criteria, {
            ws50m: Number.isFinite(maxWind) ? maxWind : undefined,
            hmax: Number.isFinite(maxSea) ? maxSea : undefined,
            tp: Number.isFinite(maxTp) ? maxTp : undefined,
          });

      return {
        day: dayNameFromISO(arr[0].time, "en-GB"),
        date: ddmm,
        maxWind: Number.isFinite(maxWind) ? n1(maxWind) : null,
        maxSea: Number.isFinite(maxSea) ? n1(maxSea) : null,
        maxTp: Number.isFinite(maxTp) ? n1(maxTp) : null,
        status,
        operationalEvents,
        totalEvents: arr.length,
        operationalRate: arr.length ? operationalEvents / arr.length : 0,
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
        ? ("Within limits")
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
        day: dayNameFromISO(p.time, "en-GB"),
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
      // Preserve every forecast event when there are five or fewer in a day.
      if (rows.length <= 5) {
        selected.push(...rows);
        continue;
      }
      const atHour = (target: number) => rows.reduce((best, row) => {
        const hour = Number(row.time.slice(0, 2));
        const bestHour = Number(best.time.slice(0, 2));
        return Math.abs(hour - target) < Math.abs(bestHour - target) ? row : best;
      }, rows[0]);
      const chosen = new Map<string, typeof rows[number]>();
      chosen.set(atHour(6).time, atHour(6));
      chosen.set(atHour(18).time, atHour(18));
      // Include the first operational-status transition, without exceeding five events.
      for (let i = 1; i < rows.length; i++) {
        if (rows[i].pass !== rows[i - 1].pass) {
          chosen.set(rows[i - 1].time, rows[i - 1]);
          chosen.set(rows[i].time, rows[i]);
          break;
        }
      }
      selected.push(...Array.from(chosen.values()).sort((a,b) => a.time.localeCompare(b.time)).slice(0, 5));
    }
    return selected;
  }, [periodRows]);

  if (showSplash) {
    return (
      <main className="geoSplash" lang="en" dir="ltr" aria-label={"GeoStorm starting screen"}>
        <div className="geoSplashLogo" aria-hidden="true"><img src="/geostorm-blue-app-icon.svg" alt="" /></div>
        <div className="geoSplashName"><strong>GeoStorm</strong><span>{"OFFSHORE INTELLIGENCE"}</span></div>
        <div className="geoSplashStatus"><i /> {"WEATHER CRITERIA ANALYSIS"}</div>
      </main>
    );
  }

  return (
    <main className="appShell offshoreShell" dir="ltr" lang="en">
      <header className="appTopbar offshoreTopbar">
        <div className="appBrand"><div className="appLogo"><img src="/geostorm-blue-app-icon.svg" alt="" /></div><div><div className="appName">{"GeoStorm criteria analysis"}</div><div className="appSubtitle">{"OFFSHORE INTELLIGENCE"}</div></div></div>
        <div className="topbarActions"><div className={busy ? "connectionState isBusy" : "connectionState"}><span className="connectionDot" />{busy ? "ANALYZING" : "SYSTEM READY"}</div></div>
      </header>

      <div className="appContent offshoreContent">
        {activeTab === "overview" && <>
          <section className="proHero">
            <div className="proHeroEyebrow"><span className="proEyebrowMark"/> {"OFFSHORE WEATHER OPERATIONS"} <span className="proEyebrowDivider"/> GST · UTC+4</div>
            <div className="proHeroGrid">
              <div className="proHeroCopy">
                <h1>{"Weather intelligence."}<br/><span>{"Operational clarity."}</span></h1>
                <p>{"Assess forecast conditions against your operating limits and identify workable weather windows."}</p>
                <button type="button" className="proPrimaryButton" onClick={() => setActiveTab("analyze")}><span className="proButtonGlyph">＋</span><span><strong>{"Analyze a forecast"}</strong><small>{"Upload StormGeo PDF"}</small></span><b>↗</b></button>
                <button type="button" className="proTextButton" onClick={() => setActiveTab("settings")}>{"Operating criteria"} <span>→</span></button>
              </div>
              <div className="proHeroAside">
                <div className="proAsideTop"><span>GEOSTORM</span><span>{"01 / OPERATIONS"}</span></div>
                <div className="proAsideGraphic">
                  <div className="proWaveLine proWaveOne"/><div className="proWaveLine proWaveTwo"/><div className="proWaveLine proWaveThree"/>
                  <div className="proCompass"><span>N</span><i/><b/></div>
                </div>
                <div className="proAsideFoot"><span>{"FORECAST ANALYSIS"}</span><strong>{"WIND"} <i/> {"SEA STATE"} <i/> {"WORKABILITY"}</strong></div>
              </div>
            </div>
            <div className="proVesselPhoto"><img src="/adnoc-s03.webp" alt={"Offshore support vessel at sea"} /><div><span>{"OFFSHORE OPERATIONS"}</span><strong>{"Weather. Vessel. Workability."}</strong></div></div>
          </section>
          <section className="proSection">
            <div className="proSectionHead"><div><span className="proSectionKicker">{"OPERATIONS SNAPSHOT"}</span><h2>{data ? "Forecast assessment" : "Your workspace"}</h2></div><span className={data ? "proStatus proStatusReady" : "proStatus"}><i/>{data ? "ANALYSIS READY" : "AWAITING REPORT"}</span></div>
            {data ? (
              <div className="proMetricGrid">
                <article className="proMetric"><span>{"FORECAST POINTS"}</span><strong>{data.count_points}</strong><small>{"Evaluated time periods"}</small></article>
                <article className="proMetric"><span>{"WORKABLE PERIODS"}</span><strong>{workableCount}</strong><small>{"Within configured limits"}</small></article>
                <article className="proMetric"><span>{"RESTRICTED PERIODS"}</span><strong>{notWorkableCount}</strong><small>{"Outside configured limits"}</small></article>
              </div>
            ) : (
              <div className="proMetricEmpty" role="status">No report uploaded</div>
            )}
          </section>
          {data ? <section className="proReportCard">
            <div className="proReportTop"><div><span className="proSectionKicker">{"MOST RECENT REPORT"}</span><h2>{"Forecast assessment"}</h2></div><span className="proReportReady">{"READY"}</span></div>
            <p>{file?.name || "StormGeo forecast"}</p>
            <div className="proReportActions"><button type="button" onClick={() => setActiveTab("analyze")}>{"Open assessment"} <b>↗</b></button><button type="button" onClick={() => setActiveTab("insights")}>{"Explore insights"} <b>↗</b></button></div>
          </section> : <section className="proProcess">
            <div className="proSectionKicker">{"HOW GEOSTORM WORKS"}</div>
            <div className="proProcessGrid"><div><span>01</span><strong>{"Upload"}</strong><small>{"Add a StormGeo forecast PDF."}</small></div><div><span>02</span><strong>{"Assess"}</strong><small>{"Compare conditions with your limits."}</small></div><div><span>03</span><strong>{"Act"}</strong><small>{"Review workable weather windows."}</small></div></div>
          </section>}
          <div className="proFooterNote"><span>GEOSTORM</span> {"Decision support for offshore weather operations"}</div>
        </>}
        {activeTab === "analyze" && <>
          <section className="subpageHero"><div className="eyebrow">{"STORMGEO FORECAST ANALYZER"}</div><h1>{"Analysis Result"}</h1><p>{file ? file.name : "Upload a StormGeo forecast PDF to begin analysis."}</p></section>
          <section className="analysisUpload"><label className="primaryUpload"><input type="file" accept="application/pdf" onChange={(e) => onPickFile(e.target.files?.[0] ?? null)} />{busy ? "ANALYZING…" : file ? "REPLACE FORECAST PDF" : "＋ UPLOAD FORECAST PDF"}</label>{error && <pre className="errorBox">{error}</pre>}</section>
          {data && <>
            <section className="resultGaugePanel"><div className="gaugeRing" style={{"--progress": `${Math.round(dailySummary.filter((r) => r.status !== "NOT SUITABLE").length / Math.max(dailySummary.length,1) * 100)}%`} as React.CSSProperties}><div><strong>{Math.round(dailySummary.filter((r) => r.status !== "NOT SUITABLE").length / Math.max(dailySummary.length,1) * 100)}%</strong><b>{"Operational days"}</b><small>{dailySummary.filter((r) => r.status !== "NOT SUITABLE").length} of {dailySummary.length} {"forecast days"}</small></div></div></section>
            
          </>}
          <div className="resultSegment"><button type="button" className={analysisView === "timeline" ? "selected" : ""} onClick={() => setAnalysisView("timeline")}>{"▦ Timeline"}</button><button type="button" className={analysisView === "summary" ? "selected" : ""} onClick={() => setAnalysisView("summary")}>{"▥ Summary"}</button><button type="button" className={analysisView === "details" ? "selected" : ""} onClick={() => setAnalysisView("details")}>{"▤ Details"}</button></div>
          {analysisView === "summary" ? <section className="contentPanel offshorePanel"><div className="panelHeading"><h2>{"Daily Summary"}</h2><span>{dailySummary.length} {"days"}</span></div>{dailySummary.map((r,i)=><div className="summaryLine" key={i}><b>{r.day} · {r.date}</b><span>{r.maxWind ?? "—"} kts</span><span>{r.maxSea ?? "—"} ft</span><strong className={r.status !== "NOT SUITABLE" ? "goodNum" : "badNum"}>{r.status === "SUITABLE" ? "GO" : r.status === "PARTIALLY SUITABLE" ? "PARTIAL" : "NO-GO"}</strong></div>)}</section> :
          <section className="contentPanel offshorePanel"><div className="panelHeading"><div><div className="eyebrow">{"DETAILED CONDITIONS"}</div><h2>{analysisView === "details" ? "Selected forecast events" : "Operational timeline"}</h2></div><span>{timelineRows.length} {"events · max 5 per day"}</span></div>{periodRows.length === 0 ? <div className="emptyState"><strong>{"No forecast loaded"}</strong><p>{"Upload a StormGeo PDF to view its weather periods."}</p></div> : <div className="periodCards">{timelineRows.map((r,i)=><article className="periodCard" key={i}><div className="periodCardTop"><div><strong>{r.day} · {r.date}</strong><span>{r.time} GST</span></div><span className={`statusBadge ${r.pass ? "statusGood" : "statusBad"}`}>{r.pass ? "GO" : "NO-GO"}</span></div><div className="periodMetrics"><div><span>{"WIND DIRECTION"}</span><strong>{r.dir}</strong></div><div><span>Ws50m</span><strong className={r.ws50m !== null && r.ws50m >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.ws50m !== null ? n1(r.ws50m) : "—"} <small>{"kn"}</small></strong></div><div><span>Hmax</span><strong className={r.hmax !== null && r.hmax > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.hmax !== null ? n1(r.hmax) : "—"} <small>ft</small></strong></div><div><span>Tp</span><strong className={r.tp !== null && r.tp > criteria.tpMax ? "badNum" : "goodNum"}>{r.tp !== null ? n1(r.tp) : "—"} <small>s</small></strong></div></div>{!r.pass && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}</section>}

        </>}
        {activeTab === "insights" && <>
          <section className="subpageHero"><div className="eyebrow">{"TRENDS &amp; STATISTICS"}</div><h1>{"Insights"}</h1><p>{"Weather patterns across the analyzed forecast."}</p></section>
          {!data ? <section className="contentPanel offshorePanel"><div className="emptyState"><strong>{"No analysis available"}</strong><p>{"Analyze a StormGeo PDF to view trends and statistics."}</p></div></section> : <>
            <section className="mobileStats offshoreStats"><article className="statCard"><span className="statLabel">{"OPERATIONAL DAYS"}</span><strong>{dailySummary.filter((r) => r.status !== "NOT SUITABLE").length} / {dailySummary.length}</strong></article><article className="statCard"><span className="statLabel">{"OPERATIONAL RATE"}</span><strong>{Math.round(periodRows.filter((r) => r.pass).length / Math.max(periodRows.length,1) * 100)}%</strong></article></section>
            <section className="contentPanel offshorePanel"><div className="panelHeading"><h2>{"Daily operational status"}</h2><span>{dailySummary.length} {"days"}</span></div>{dailySummary.map((r,i)=><div className="insightBar" key={i}><span>{r.day} {r.date}</span><div><i style={{width: `${r.operationalRate * 100}%`}} /></div><b>{r.status === "SUITABLE" ? "OPERATIONAL" : r.status === "PARTIALLY SUITABLE" ? "PARTIALLY OPERATIONAL" : "NOT OPERATIONAL"}</b></div>)}</section>
            <section className="contentPanel offshorePanel"><div className="panelHeading"><div><div className="eyebrow">{"EXTREME WEATHER WITHIN THE FORECASTED DURATION"}</div><h2>{"Maximum weather conditions"}</h2></div><span>{"Full forecast"}</span></div>
              <div className="maxWeatherGrid">
                <article><span>{"MAX WIND · WS50M"}</span><strong>{data.points.some(p => p.ws50m_knots !== undefined) ? n1(Math.max(...data.points.map(p => p.ws50m_knots ?? -Infinity))) : "—"} <small>{"kn"}</small></strong><em>{"Direction:"} {(() => { const peak = data.points.filter(p => p.ws50m_knots !== undefined).reduce<Point | null>((best,p) => !best || (p.ws50m_knots ?? -Infinity) > (best.ws50m_knots ?? -Infinity) ? p : best, null); return peak?.dir || "Not available"; })()}</em></article>
                <article><span>{"MAX SEA · HMAX"}</span><strong>{data.points.some(p => p.hmax_ft !== undefined) ? n1(Math.max(...data.points.map(p => p.hmax_ft ?? -Infinity))) : "—"} <small>ft</small></strong><em>{"Maximum forecast significant/individual sea height (Hmax)"}</em></article>
                <article><span>{"MAX PEAK PERIOD · TP"}</span><strong>{data.points.some(p => p.tp_s !== undefined) ? n1(Math.max(...data.points.map(p => p.tp_s ?? -Infinity))) : "—"} <small>s</small></strong><em>{"Peak wave period"}</em></article>
              </div>
              <p className="insightNote">{"Wind direction is shown at the forecast period with the highest Ws50m. Wave direction is not currently provided by the PDF data extracted by GeoStorm."}</p>
            </section>
          </>}
        </>}
        {activeTab === "settings" && <>
          <section className="subpageHero"><div className="eyebrow">{"OPERATIONAL LIMITS"}</div><h1>{"Work criteria"}</h1><p>{"Configure the limits used by the weather assessment engine."}</p></section>
          <section className="contentPanel settingsPanel offshorePanel" ref={(el) => (panelRef.current = el)}><div className="panelHeading"><div><div className="eyebrow">{"THRESHOLD CONTROL"}</div><h2>{"Operating limits"}</h2></div><span className="windowMark">GST · UTC+4</span></div>
            <div className="settingsField"><label htmlFor="wind-limit">{"Maximum wind speed · Ws50m"}</label><div className="inputWithUnit"><input id="wind-limit" type="number" min="0" step="0.1" value={draftWs50m} onChange={(e) => setDraftWs50m(Number(e.target.value))}/><span>{"knots"}</span></div><small>{"Workable when wind is strictly below this limit."}</small></div>
            <div className="settingsField"><label htmlFor="sea-limit">{"Maximum sea height · Hmax"}</label><div className="inputWithUnit"><input id="sea-limit" type="number" min="0" step="0.1" value={draftHmax} onChange={(e) => setDraftHmax(Number(e.target.value))}/><span>ft</span></div><small>{"Workable when Hmax is at or below this limit."}</small></div>
            <div className="criteriaPreview"><div><span>{"WIND LIMIT"}</span><strong>&lt; {criteria.ws50mMax} kts</strong></div><div><span>{"SEA LIMIT"}</span><strong>≤ {criteria.hmaxMax} ft</strong></div><div><span>{"PEAK PERIOD"}</span><strong>≤ {criteria.tpMax} sec</strong></div></div>
            <button className="saveCriteriaBtn" type="button" onClick={applyChanges}>{"SAVE OPERATING LIMITS"}{file ? " & RE-ANALYZE" : ""}</button>{error && <pre className="errorBox">{error}</pre>}
          </section>
          <section className="settingsNote"><strong>{"Assessment engine unchanged"}</strong><p>{"Wind, sea and peak-period evaluation retain their existing rules. Only the wind and sea thresholds are editable here."}</p></section>
        </>}
      </div>
      <nav className="bottomNav offshoreNav" aria-label={"Main navigation"}>
        <button type="button" className={activeTab === "overview" ? "navItem active" : "navItem"} onClick={() => setActiveTab("overview")}><span>⌂</span><small>{"Home"}</small></button>
        <button type="button" className={activeTab === "analyze" ? "navItem active" : "navItem"} onClick={() => setActiveTab("analyze")}><span>▤</span><small>{"Analyze"}</small></button>
        <button type="button" className={activeTab === "insights" ? "navItem active" : "navItem"} onClick={() => setActiveTab("insights")}><span>▥</span><small>{"Insights"}</small></button>
        <button type="button" className={activeTab === "settings" ? "navItem active" : "navItem"} onClick={() => setActiveTab("settings")}><span>⚙</span><small>{"Settings"}</small></button>
      </nav>
    </main>
  );
}
