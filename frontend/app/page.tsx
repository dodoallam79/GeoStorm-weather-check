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

function formatReason(criteria: Criteria, v: { ws50m?: number; hmax?: number; tp?: number }, lang: "en" | "ar" = "en") {
  const parts: string[] = [];
  if (v.hmax !== undefined && Number.isFinite(v.hmax) && v.hmax > criteria.hmaxMax) {
    parts.push(lang === "ar" ? `البحر ${n1(v.hmax)}>${criteria.hmaxMax} قدم` : `Sea ${n1(v.hmax)}>${criteria.hmaxMax}ft`);
  }
  if (v.tp !== undefined && Number.isFinite(v.tp) && v.tp > criteria.tpMax) {
    parts.push(lang === "ar" ? `زمن الموج ${n1(v.tp)}>${criteria.tpMax} ث` : `Tp ${n1(v.tp)}>${criteria.tpMax}s`);
  }
  if (v.ws50m !== undefined && Number.isFinite(v.ws50m) && v.ws50m >= criteria.ws50mMax) {
    parts.push(lang === "ar" ? `الرياح ${n1(v.ws50m)}≥${criteria.ws50mMax} عقدة` : `Wind ${n1(v.ws50m)}≥${criteria.ws50mMax}kts`);
  }
  return parts.length ? parts.join(lang === "ar" ? "، " : ", ") : lang === "ar" ? "ضمن الحدود" : "Within limits";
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
  const [lang, setLang] = useState<"en" | "ar">("en");
  const t = (en: string, ar: string) => lang === "ar" ? ar : en;

  useEffect(() => {
    try {
      const saved = localStorage.getItem("geoStormLanguage");
      if (saved === "ar" || saved === "en") setLang(saved);
    } catch {}
  }, []);

  function changeLanguage(next: "en" | "ar") {
    setLang(next);
    try { localStorage.setItem("geoStormLanguage", next); } catch {}
  }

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
        ? (lang === "ar" ? "ضمن الحدود" : "Within limits")
        : formatReason(criteria, {
            ws50m: Number.isFinite(maxWind) ? maxWind : undefined,
            hmax: Number.isFinite(maxSea) ? maxSea : undefined,
            tp: Number.isFinite(maxTp) ? maxTp : undefined,
          }, lang);

      return {
        day: dayNameFromISO(arr[0].time, lang === "ar" ? "ar-AE" : "en-GB"),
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
  }, [data, criteria, lang]);

  const periodRows = useMemo(() => {
    const pts = data?.points || [];
    return pts.map((p) => {
      const reason = p.pass
        ? (lang === "ar" ? "ضمن الحدود" : "Within limits")
        : formatReason(criteria, {
            ws50m: p.ws50m_knots,
            hmax: p.hmax_ft,
            tp: p.tp_s,
          }, lang);

      const withinCriteria =
        (p.ws50m_knots === undefined || p.ws50m_knots < criteria.ws50mMax) &&
        (p.hmax_ft === undefined || p.hmax_ft <= criteria.hmaxMax) &&
        (p.tp_s === undefined || p.tp_s <= criteria.tpMax);
      return {
        date: ddmmFromISO(p.time),
        time: hhmmFromISO(p.time),
        day: dayNameFromISO(p.time, lang === "ar" ? "ar-AE" : "en-GB"),
        dir: p.dir || "—",
        ws50m: p.ws50m_knots ?? null,
        hmax: p.hmax_ft ?? null,
        tp: p.tp_s ?? null,
        pass: withinCriteria,
        reason: withinCriteria ? "Within limits" : formatReason(criteria, {
          ws50m: p.ws50m_knots, hmax: p.hmax_ft, tp: p.tp_s,
        }, lang),
      };
    });
  }, [data, criteria, lang]);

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

  if (showSplash) {
    return (
      <main className="geoSplash" lang={lang} dir={lang === "ar" ? "rtl" : "ltr"} aria-label={t("GeoStorm starting screen","شاشة بدء جيوستورم")}>
        <div className="geoSplashLogo" aria-hidden="true">≋</div>
        <div className="geoSplashName"><strong>GeoStorm</strong><span>{t("OFFSHORE INTELLIGENCE","ذكاء العمليات البحرية")}</span></div>
        <div className="geoSplashStatus"><i /> {t("WEATHER CRITERIA ANALYSIS","تحليل معايير الطقس")}</div>
      </main>
    );
  }

  return (
    <main className="appShell offshoreShell" dir={lang === "ar" ? "rtl" : "ltr"} lang={lang}>
      <header className="appTopbar offshoreTopbar">
        <div className="appBrand"><div className="appLogo">≋</div><div><div className="appName">{t("GeoStorm criteria analysis","جيوستورم لتحليل المعايير")}</div><div className="appSubtitle">{t("OFFSHORE INTELLIGENCE","ذكاء العمليات البحرية")}</div></div></div>
        <div className="topbarActions"><button type="button" className="languageToggle" onClick={() => changeLanguage(lang === "en" ? "ar" : "en")}>{lang === "en" ? "العربية" : "English"}</button><div className={busy ? "connectionState isBusy" : "connectionState"}><span className="connectionDot" />{busy ? t("ANALYZING","جارٍ التحليل") : t("SYSTEM READY","النظام جاهز")}</div></div>
      </header>

      <div className="appContent offshoreContent">
        {activeTab === "overview" && <>
          <section className="proHero">
            <div className="proHeroEyebrow"><span className="proEyebrowMark"/> {t("OFFSHORE WEATHER OPERATIONS","عمليات الطقس البحرية")} <span className="proEyebrowDivider"/> GST · UTC+4</div>
            <div className="proHeroGrid">
              <div className="proHeroCopy">
                <h1>{t("Weather intelligence.","ذكاء الطقس.")}<br/><span>{t("Operational clarity.","وضوح تشغيلي.")}</span></h1>
                <p>{t("Assess forecast conditions against your operating limits and identify workable weather windows.","قيّم ظروف التوقعات الجوية وفق حدود التشغيل وحدد الفترات المناسبة للعمل.")}</p>
                <button type="button" className="proPrimaryButton" onClick={() => setActiveTab("analyze")}><span className="proButtonGlyph">＋</span><span><strong>{t("Analyze a forecast","حلّل توقعات الطقس")}</strong><small>{t("Upload StormGeo PDF","ارفع تقرير StormGeo بصيغة PDF")}</small></span><b>↗</b></button>
                <button type="button" className="proTextButton" onClick={() => setActiveTab("settings")}>{t("Operating criteria","معايير التشغيل")} <span>→</span></button>
              </div>
              <div className="proHeroAside">
                <div className="proAsideTop"><span>GEOSTORM</span><span>{t("01 / OPERATIONS","01 / العمليات")}</span></div>
                <div className="proAsideGraphic">
                  <div className="proWaveLine proWaveOne"/><div className="proWaveLine proWaveTwo"/><div className="proWaveLine proWaveThree"/>
                  <div className="proCompass"><span>N</span><i/><b/></div>
                </div>
                <div className="proAsideFoot"><span>{t("FORECAST ANALYSIS","تحليل التوقعات")}</span><strong>{t("WIND","الرياح")} <i/> {t("SEA STATE","حالة البحر")} <i/> {t("WORKABILITY","قابلية التشغيل")}</strong></div>
              </div>
            </div>
            <div className="proVesselPhoto"><img src="/adnoc-s03.webp" alt={t("Offshore support vessel at sea","سفينة دعم بحري في عرض البحر")} /><div><span>{t("OFFSHORE OPERATIONS","العمليات البحرية")}</span><strong>{t("Weather. Vessel. Workability.","الطقس. السفينة. قابلية التشغيل.")}</strong></div></div>
          </section>
          <section className="proSection">
            <div className="proSectionHead"><div><span className="proSectionKicker">{t("OPERATIONS SNAPSHOT","ملخص العمليات")}</span><h2>{data ? t("Forecast assessment","تقييم التوقعات") : t("Your workspace","مساحة العمل")}</h2></div><span className={data ? "proStatus proStatusReady" : "proStatus"}><i/>{data ? t("ANALYSIS READY","التحليل جاهز") : t("AWAITING REPORT","في انتظار التقرير")}</span></div>
            {data ? (
              <div className="proMetricGrid">
                <article className="proMetric"><span>{t("FORECAST POINTS","نقاط التوقعات")}</span><strong>{data.count_points}</strong><small>{t("Evaluated time periods","الفترات الزمنية التي تم تقييمها")}</small></article>
                <article className="proMetric"><span>{t("WORKABLE PERIODS","فترات صالحة للعمل")}</span><strong>{workableCount}</strong><small>{t("Within configured limits","ضمن الحدود المحددة")}</small></article>
                <article className="proMetric"><span>{t("RESTRICTED PERIODS","فترات مقيّدة")}</span><strong>{notWorkableCount}</strong><small>{t("Outside configured limits","خارج الحدود المحددة")}</small></article>
              </div>
            ) : (
              <div className="proMetricEmpty" role="status" dir="rtl">مفيش تقرير مرفوع</div>
            )}
          </section>
          {data ? <section className="proReportCard">
            <div className="proReportTop"><div><span className="proSectionKicker">{t("MOST RECENT REPORT","أحدث تقرير")}</span><h2>{t("Forecast assessment","تقييم التوقعات")}</h2></div><span className="proReportReady">{t("READY","جاهز")}</span></div>
            <p>{file?.name || t("StormGeo forecast","توقعات StormGeo")}</p>
            <div className="proReportActions"><button type="button" onClick={() => setActiveTab("analyze")}>{t("Open assessment","فتح التقييم")} <b>↗</b></button><button type="button" onClick={() => setActiveTab("insights")}>{t("Explore insights","عرض التحليلات")} <b>↗</b></button></div>
          </section> : <section className="proProcess">
            <div className="proSectionKicker">{t("HOW GEOSTORM WORKS","كيف يعمل جيوستورم")}</div>
            <div className="proProcessGrid"><div><span>01</span><strong>{t("Upload","رفع التقرير")}</strong><small>{t("Add a StormGeo forecast PDF.","أضف تقرير توقعات StormGeo بصيغة PDF.")}</small></div><div><span>02</span><strong>{t("Assess","التقييم")}</strong><small>{t("Compare conditions with your limits.","قارن الظروف بحدود التشغيل.")}</small></div><div><span>03</span><strong>{t("Act","اتخاذ القرار")}</strong><small>{t("Review workable weather windows.","راجع فترات الطقس المناسبة للعمل.")}</small></div></div>
          </section>}
          <div className="proFooterNote"><span>GEOSTORM</span> {t("Decision support for offshore weather operations","دعم اتخاذ القرار لعمليات الطقس البحرية")}</div>
        </>}
        {activeTab === "analyze" && <>
          <section className="subpageHero"><div className="eyebrow">{t("STORMGEO FORECAST ANALYZER","محلل توقعات STORMGEO")}</div><h1>{t("Analysis Result","نتيجة التحليل")}</h1><p>{file ? file.name : t("Upload a StormGeo forecast PDF to begin analysis.","ارفع تقرير توقعات StormGeo بصيغة PDF لبدء التحليل.")}</p></section>
          <section className="analysisUpload"><label className="primaryUpload"><input type="file" accept="application/pdf" onChange={(e) => onPickFile(e.target.files?.[0] ?? null)} />{busy ? t("ANALYZING…","جارٍ التحليل…") : file ? t("REPLACE FORECAST PDF","استبدال تقرير التوقعات") : t("＋ UPLOAD FORECAST PDF","＋ رفع تقرير التوقعات")}</label>{error && <pre className="errorBox">{error}</pre>}</section>
          {data && <>
            <section className="resultGaugePanel"><div className="gaugeRing" style={{"--progress": `${Math.round(dailySummary.filter((r) => r.status === "SUITABLE").length / Math.max(dailySummary.length,1) * 100)}%`} as React.CSSProperties}><div><strong>{Math.round(dailySummary.filter((r) => r.status === "SUITABLE").length / Math.max(dailySummary.length,1) * 100)}%</strong><b>{t("Operational days","أيام التشغيل")}</b><small>{dailySummary.filter((r) => r.status === "SUITABLE").length} of {dailySummary.length} {t("forecast days","يومًا في التوقعات")}</small></div></div></section>
            
          </>}
          <div className="resultSegment"><button type="button" className={analysisView === "timeline" ? "selected" : ""} onClick={() => setAnalysisView("timeline")}>{t("▦ Timeline","▦ الخط الزمني")}</button><button type="button" className={analysisView === "summary" ? "selected" : ""} onClick={() => setAnalysisView("summary")}>{t("▥ Summary","▥ الملخص")}</button><button type="button" className={analysisView === "details" ? "selected" : ""} onClick={() => setAnalysisView("details")}>{t("▤ Details","▤ التفاصيل")}</button></div>
          {analysisView === "summary" ? <section className="contentPanel offshorePanel"><div className="panelHeading"><h2>{t("Daily Summary","الملخص اليومي")}</h2><span>{dailySummary.length} {t("days","أيام")}</span></div>{dailySummary.map((r,i)=><div className="summaryLine" key={i}><b>{r.day} · {r.date}</b><span>{r.maxWind ?? "—"} kts</span><span>{r.maxSea ?? "—"} ft</span><strong className={r.status === "SUITABLE" ? "goodNum" : "badNum"}>{r.status === "SUITABLE" ? t("GO","مناسب") : t("NO-GO","غير مناسب")}</strong></div>)}</section> :
          <section className="contentPanel offshorePanel"><div className="panelHeading"><div><div className="eyebrow">{t("DETAILED CONDITIONS","تفاصيل الظروف الجوية")}</div><h2>{analysisView === "details" ? t("Selected forecast events","أحداث التوقعات المحددة") : t("Operational timeline","الجدول الزمني للتشغيل")}</h2></div><span>{timelineRows.length} {t("events · max 5 per day","أحداث · بحد أقصى 5 يوميًا")}</span></div>{periodRows.length === 0 ? <div className="emptyState"><strong>{t("No forecast loaded","لم يتم تحميل توقعات")}</strong><p>{t("Upload a StormGeo PDF to view its weather periods.","ارفع تقرير StormGeo لعرض فترات الطقس.")}</p></div> : <div className="periodCards">{timelineRows.map((r,i)=><article className="periodCard" key={i}><div className="periodCardTop"><div><strong>{r.day} · {r.date}</strong><span>{r.time} GST</span></div><span className={`statusBadge ${r.pass ? "statusGood" : "statusBad"}`}>{r.pass ? t("GO","مناسب") : t("NO-GO","غير مناسب")}</span></div><div className="periodMetrics"><div><span>{t("WIND DIRECTION","اتجاه الرياح")}</span><strong>{r.dir}</strong></div><div><span>Ws50m</span><strong className={r.ws50m !== null && r.ws50m >= criteria.ws50mMax ? "badNum" : "goodNum"}>{r.ws50m !== null ? n1(r.ws50m) : "—"} <small>{t("kn","عقدة")}</small></strong></div><div><span>Hmax</span><strong className={r.hmax !== null && r.hmax > criteria.hmaxMax ? "badNum" : "goodNum"}>{r.hmax !== null ? n1(r.hmax) : "—"} <small>قدم</small></strong></div><div><span>Tp</span><strong className={r.tp !== null && r.tp > criteria.tpMax ? "badNum" : "goodNum"}>{r.tp !== null ? n1(r.tp) : "—"} <small>ث</small></strong></div></div>{!r.pass && <p className="dailyReason">{r.reason}</p>}</article>)}</div>}</section>}

        </>}
        {activeTab === "insights" && <>
          <section className="subpageHero"><div className="eyebrow">{t("TRENDS &amp; STATISTICS","الاتجاهات والإحصاءات")}</div><h1>{t("Insights","التحليلات")}</h1><p>{t("Weather patterns across the analyzed forecast.","أنماط الطقس خلال فترة التوقعات التي تم تحليلها.")}</p></section>
          {!data ? <section className="contentPanel offshorePanel"><div className="emptyState"><strong>{t("No analysis available","لا يوجد تحليل متاح")}</strong><p>{t("Analyze a StormGeo PDF to view trends and statistics.","حلّل تقرير StormGeo لعرض الاتجاهات والإحصاءات.")}</p></div></section> : <>
            <section className="mobileStats offshoreStats"><article className="statCard"><span className="statLabel">{t("OPERATIONAL DAYS","أيام التشغيل")}</span><strong>{dailySummary.filter((r) => r.status === "SUITABLE").length} / {dailySummary.length}</strong></article><article className="statCard"><span className="statLabel">{t("OPERATIONAL RATE","معدل التشغيل")}</span><strong>{Math.round(dailySummary.filter((r) => r.status === "SUITABLE").length / Math.max(dailySummary.length,1) * 100)}%</strong></article></section>
            <section className="contentPanel offshorePanel"><div className="panelHeading"><h2>{t("Daily operational status","حالة التشغيل اليومية")}</h2><span>{dailySummary.length} {t("days","أيام")}</span></div>{dailySummary.map((r,i)=><div className="insightBar" key={i}><span>{r.day} {r.date}</span><div><i style={{width: `${r.status === "SUITABLE" ? 100 : 0}%`}} /></div><b>{r.status === "SUITABLE" ? t("OPERATIONAL","قابل للتشغيل") : t("NOT OPERATIONAL","غير قابل للتشغيل")}</b></div>)}</section>
            <section className="contentPanel offshorePanel"><div className="panelHeading"><div><div className="eyebrow">{t("EXTREME WEATHER WITHIN THE FORECASTED DURATION","الظروف الجوية القصوى خلال فترة التوقعات")}</div><h2>{t("Maximum weather conditions","أقصى ظروف الطقس")}</h2></div><span>{t("Full forecast","كامل التوقعات")}</span></div>
              <div className="maxWeatherGrid">
                <article><span>{t("MAX WIND · WS50M","أقصى سرعة رياح · WS50M")}</span><strong>{data.points.some(p => p.ws50m_knots !== undefined) ? n1(Math.max(...data.points.map(p => p.ws50m_knots ?? -Infinity))) : "—"} <small>{t("kn","عقدة")}</small></strong><em>{t("Direction:","الاتجاه:")} {(() => { const peak = data.points.filter(p => p.ws50m_knots !== undefined).reduce<Point | null>((best,p) => !best || (p.ws50m_knots ?? -Infinity) > (best.ws50m_knots ?? -Infinity) ? p : best, null); return peak?.dir || t("Not available","غير متاح"); })()}</em></article>
                <article><span>{t("MAX SEA · HMAX","أقصى ارتفاع للموج · HMAX")}</span><strong>{data.points.some(p => p.hmax_ft !== undefined) ? n1(Math.max(...data.points.map(p => p.hmax_ft ?? -Infinity))) : "—"} <small>قدم</small></strong><em>{t("Maximum forecast significant/individual sea height (Hmax)","أقصى ارتفاع متوقع للموج (Hmax)")}</em></article>
                <article><span>{t("MAX PEAK PERIOD · TP","أقصى زمن دوري للموج · TP")}</span><strong>{data.points.some(p => p.tp_s !== undefined) ? n1(Math.max(...data.points.map(p => p.tp_s ?? -Infinity))) : "—"} <small>ث</small></strong><em>{t("Peak wave period","زمن دورة الموج")}</em></article>
              </div>
              <p className="insightNote">{t("Wind direction is shown at the forecast period with the highest Ws50m. Wave direction is not currently provided by the PDF data extracted by GeoStorm.","يُعرض اتجاه الرياح عند الفترة ذات أعلى سرعة Ws50m. ولا تتوفر حاليًا بيانات اتجاه الموج ضمن البيانات المستخرجة من ملف PDF.")}</p>
            </section>
          </>}
        </>}
        {activeTab === "settings" && <>
          <section className="subpageHero"><div className="eyebrow">{t("OPERATIONAL LIMITS","حدود التشغيل")}</div><h1>{t("Work criteria","معايير العمل")}</h1><p>{t("Configure the limits used by the weather assessment engine.","اضبط الحدود التي يستخدمها محرك تقييم الطقس.")}</p></section>
          <section className="contentPanel settingsPanel offshorePanel" ref={(el) => (panelRef.current = el)}><div className="panelHeading"><div><div className="eyebrow">{t("THRESHOLD CONTROL","التحكم في الحدود")}</div><h2>{t("Operating limits","حدود التشغيل")}</h2></div><span className="windowMark">GST · UTC+4</span></div>
            <div className="settingsField"><label htmlFor="wind-limit">{t("Maximum wind speed · Ws50m","الحد الأقصى لسرعة الرياح · Ws50m")}</label><div className="inputWithUnit"><input id="wind-limit" type="number" min="0" step="0.1" value={draftWs50m} onChange={(e) => setDraftWs50m(Number(e.target.value))}/><span>{t("knots","عقدة")}</span></div><small>{t("Workable when wind is strictly below this limit.","تكون الظروف مناسبة عندما تقل سرعة الرياح عن هذا الحد.")}</small></div>
            <div className="settingsField"><label htmlFor="sea-limit">{t("Maximum sea height · Hmax","الحد الأقصى لارتفاع الموج · Hmax")}</label><div className="inputWithUnit"><input id="sea-limit" type="number" min="0" step="0.1" value={draftHmax} onChange={(e) => setDraftHmax(Number(e.target.value))}/><span>ft</span></div><small>{t("Workable when Hmax is at or below this limit.","تكون الظروف مناسبة عندما يكون Hmax عند هذا الحد أو أقل.")}</small></div>
            <div className="criteriaPreview"><div><span>{t("WIND LIMIT","حد الرياح")}</span><strong>&lt; {criteria.ws50mMax} kts</strong></div><div><span>{t("SEA LIMIT","حد البحر")}</span><strong>≤ {criteria.hmaxMax} ft</strong></div><div><span>{t("PEAK PERIOD","زمن دورة الموج")}</span><strong>≤ {criteria.tpMax} sec</strong></div></div>
            <button className="saveCriteriaBtn" type="button" onClick={applyChanges}>{t("SAVE OPERATING LIMITS","حفظ حدود التشغيل")}{file ? t(" & RE-ANALYZE"," وإعادة التحليل") : ""}</button>{error && <pre className="errorBox">{error}</pre>}
          </section>
          <section className="settingsNote"><strong>{t("Assessment engine unchanged","لم يتغير محرك التقييم")}</strong><p>{t("Wind, sea and peak-period evaluation retain their existing rules. Only the wind and sea thresholds are editable here.","تظل قواعد تقييم الرياح والبحر والزمن الدوري كما هي. يمكن تعديل حدود الرياح والبحر فقط من هنا.")}</p></section>
        </>}
      </div>
      <nav className="bottomNav offshoreNav" aria-label={t("Main navigation","التنقل الرئيسي")}>
        <button type="button" className={activeTab === "overview" ? "navItem active" : "navItem"} onClick={() => setActiveTab("overview")}><span>⌂</span><small>{t("Home","الرئيسية")}</small></button>
        <button type="button" className={activeTab === "analyze" ? "navItem active" : "navItem"} onClick={() => setActiveTab("analyze")}><span>▤</span><small>{t("Analyze","تحليل")}</small></button>
        <button type="button" className={activeTab === "insights" ? "navItem active" : "navItem"} onClick={() => setActiveTab("insights")}><span>▥</span><small>{t("Insights","التحليلات")}</small></button>
        <button type="button" className={activeTab === "settings" ? "navItem active" : "navItem"} onClick={() => setActiveTab("settings")}><span>⚙</span><small>{t("Settings","الإعدادات")}</small></button>
      </nav>
    </main>
  );
}
