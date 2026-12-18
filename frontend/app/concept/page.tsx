"use client";

import { useMemo, useState } from "react";
import styles from "./concept.module.css";

const demo = [
  { day: "TUE", date: "15 DEC", wind: 10, sea: 1.3, tp: 4.4, ok: true },
  { day: "WED", date: "16 DEC", wind: 9, sea: 1.3, tp: 4.9, ok: true },
  { day: "THU", date: "17 DEC", wind: 10, sea: 1.6, tp: 4.8, ok: true },
  { day: "FRI", date: "18 DEC", wind: 24, sea: 9.2, tp: 6.1, ok: false },
  { day: "SAT", date: "19 DEC", wind: 28, sea: 12.1, tp: 6.3, ok: false },
  { day: "SUN", date: "20 DEC", wind: 33, sea: 15.4, tp: 7.9, ok: false },
  { day: "MON", date: "21 DEC", wind: 15, sea: 6.6, tp: 5.4, ok: false },
];

export default function ConceptPage() {
  const [section, setSection] = useState("Overview");
  const [wind, setWind] = useState(22);
  const [sea, setSea] = useState(5);
  const [file, setFile] = useState("");
  const [showCriteria, setShowCriteria] = useState(false);
  const stats = useMemo(() => demo.map(d => ({...d, ok: d.wind < wind && d.sea <= sea && d.tp < 5})), [wind, sea]);
  const workable = stats.filter(d => d.ok).length;
  return <main className={styles.shell}>
    <aside className={styles.sidebar}>
      <div className={styles.brand}><span className={styles.mark}>≋</span><div><b>Geo<span>Storm</span></b><small>OFFSHORE OPERATIONS</small></div></div>
      <nav>{["Overview","Analysis","History","Criteria","Reports"].map((s,i)=><button key={s} className={section===s?styles.active:""} onClick={()=>{setSection(s);if(s==="Criteria")setShowCriteria(!showCriteria)}}><i>{["◫","⌁","◷","⚙","▤"][i]}</i>{s}</button>)}</nav>
      <div className={styles.sidebarFoot}><span className={styles.liveDot}/> SYSTEM ONLINE<small>GeoStorm Pro · Concept</small></div>
    </aside>
    <section className={styles.main}>
      <header className={styles.top}><div><div className={styles.eyebrow}>OFFSHORE WEATHER INTELLIGENCE / {section.toUpperCase()}</div><h1>Weather operations <em>overview</em></h1><p>Turn forecast data into confident operational decisions.</p></div><div className={styles.topRight}><span className={styles.live}><i/> DEMO PREVIEW</span><button className={styles.iconBtn} onClick={()=>setShowCriteria(!showCriteria)}>⚙</button><div className={styles.avatar}>GS</div></div></header>
      <div className={styles.hero}><div className={styles.heroText}><span className={styles.kicker}>FIELD MONITORING</span><h2>NPCC · Umm Shaif Field</h2><p>25.19° N / 53.22° E <span>•</span> Forecast issued 15 Dec 2026 · 02:41 GST</p></div><div className={styles.heroState}><span className={styles.stateIcon}>⌁</span><div><small>OPERATIONAL OUTLOOK</small><b>Weather window detected</b></div></div></div>
      <div className={styles.gridStats}>
        <article className={styles.stat}><small>WORKABLE PERIODS</small><strong className={styles.green}>{workable}<sup>/7</sup></strong><span>{Math.round(workable/7*100)}% of forecast periods</span><div className={styles.miniBar}><i style={{width:(workable/7*100)+"%"}}/></div></article>
        <article className={styles.stat}><small>NOT WORKABLE</small><strong className={styles.red}>{7-workable}<sup>/7</sup></strong><span>Periods outside criteria</span><div className={styles.miniBar}><i className={styles.redBar} style={{width:((7-workable)/7*100)+"%"}}/></div></article>
        <article className={styles.stat}><small>FIRST WORKING WINDOW</small><strong>80 <sup>hrs</sup></strong><span>15 Dec 02:00 → 18 Dec 10:00 GST</span><div className={styles.windowLine}><i/></div></article>
        <article className={styles.stat}><small>FORECAST COVERAGE</small><strong>7 <sup>days</sup></strong><span>15–21 December 2026</span><div className={styles.coverage}>● ● ● ● ● ● ●</div></article>
      </div>
      {showCriteria && <section className={styles.criteria}><div><b>Operation criteria</b><small>Adjust the limits for this concept preview</small></div><label>Wind limit (kts)<input type="number" value={wind} onChange={e=>setWind(Number(e.target.value))}/></label><label>Hmax limit (ft)<input type="number" value={sea} onChange={e=>setSea(Number(e.target.value))}/><button onClick={()=>setShowCriteria(false)}>Apply</button></label><p>Fixed rule: Tp &lt; 5.0 seconds</p></section>}
      <div className={styles.contentGrid}>
        <section className={styles.panel}><div className={styles.panelHead}><div><span className={styles.panelTag}>01 / FORECAST</span><h3>Marine conditions</h3></div><span className={styles.legend}><i/> Wind <i/> Hmax</span></div><div className={styles.chart}><div className={styles.axis}><span>35</span><span>25</span><span>15</span><span>5</span><span>0</span></div><svg viewBox="0 0 700 230" preserveAspectRatio="none"><defs><linearGradient id="fillWind" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#26d7e8" stopOpacity=".28"/><stop offset="1" stopColor="#26d7e8" stopOpacity="0"/></linearGradient></defs>{[30,75,120,165,210].map(y=><line key={y} x1="0" x2="700" y1={y} y2={y} stroke="#24425d" strokeDasharray="4 6"/>)}<path d="M0 174 L116 180 L233 174 L350 120 L466 76 L583 42 L700 132 L700 220 L0 220Z" fill="url(#fillWind)"/><polyline points="0,174 116,180 233,174 350,120 466,76 583,42 700,132" fill="none" stroke="#28d7e8" strokeWidth="3"/><polyline points="0,204 116,204 233,201 350,183 466,154 583,126 700,172" fill="none" stroke="#8c7bff" strokeWidth="3"/>{[0,116,233,350,466,583,700].map((x,i)=><g key={x}><circle cx={x} cy={[174,180,174,120,76,42,132][i]} r="5" fill="#28d7e8"/><circle cx={x} cy={[204,204,201,183,154,126,172][i]} r="4" fill="#8c7bff"/></g>)}</svg><div className={styles.chartLabels}>{demo.map(d=><span key={d.day}>{d.day}<small>{d.date}</small></span>)}</div></div><div className={styles.chartFoot}><span><i className={styles.cyan}/> Ws50m (kts)</span><span><i className={styles.purple}/> Hmax (ft)</span><small>Illustrative data · replace with uploaded forecast</small></div></section>
        <section className={styles.panel + " " + styles.uploadPanel}><div className={styles.panelHead}><div><span className={styles.panelTag}>02 / DATA INPUT</span><h3>Forecast source</h3></div><span className={styles.pdfIcon}>PDF</span></div><label className={styles.drop}><input type="file" accept="application/pdf" onChange={e=>setFile(e.target.files?.[0]?.name||"")}/><span className={styles.uploadGlyph}>↑</span><b>{file||"Drop StormGeo PDF here"}</b><small>or click to browse · PDF up to 20 MB</small><span className={styles.choose}>Choose forecast</span></label><div className={styles.uploadNote}><span>◎</span> Secure processing · GST normalized</div></section>
      </div>
      <section className={styles.panel + " " + styles.summary}><div className={styles.panelHead}><div><span className={styles.panelTag}>03 / DAILY BREAKDOWN</span><h3>Operational outlook</h3></div><span className={styles.tableHint}>7 forecast days · GST</span></div><div className={styles.tableWrap}><table><thead><tr><th>DAY / DATE</th><th>WS50M</th><th>HMAX</th><th>TP</th><th>STATUS</th></tr></thead><tbody>{stats.map(d=><tr key={d.day}><td><b>{d.day}</b><small>{d.date}</small></td><td>{d.wind} <small>kts</small></td><td>{d.sea.toFixed(1)} <small>ft</small></td><td>{d.tp.toFixed(1)} <small>s</small></td><td><span className={d.ok?styles.ok:styles.no}>{d.ok?"● SUITABLE":"● NOT SUITABLE"}</span></td></tr>)}</tbody></table></div></section>
      <footer className={styles.footer}>GEOSTORM PRO <span>DESIGN CONCEPT · SAMPLE VALUES ONLY</span></footer>
    </section>
  </main>;
}
