import { useState, useEffect, useRef } from "react";
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  RadarChart, Radar, PolarGrid, PolarAngleAxis, PolarRadiusAxis,
  ScatterChart, Scatter, Cell, Legend, ReferenceLine
} from "recharts";

const API = "http://localhost:8000/api/v1";

const DEBT_COLOR = { High: "#ff3b3b", Medium: "#ffa500", Low: "#00c896" };
const RISK_GRADIENT = (v) => {
  if (v > 70) return "#ff3b3b";
  if (v > 40) return "#ffa500";
  return "#00c896";
};

function useInterval(fn, ms) {
  const ref = useRef();
  useEffect(() => { ref.current = fn; });
  useEffect(() => {
    const id = setInterval(() => ref.current(), ms);
    return () => clearInterval(id);
  }, [ms]);
}

export default function App() {
  const [url, setUrl] = useState("");
  const [branch, setBranch] = useState("main");
  const [repoId, setRepoId] = useState(null);
  const [status, setStatus] = useState("idle"); // idle | loading | processing | done | error
  const [report, setReport] = useState(null);
  const [featureImportance, setFeatureImportance] = useState([]);
  const [selectedFile, setSelectedFile] = useState(null);
  const [error, setError] = useState("");
  const [activeTab, setActiveTab] = useState("overview");

  const poll = async () => {
    if (!repoId || status !== "processing") return;
    try {
      const r = await fetch(`${API}/report/${repoId}`);
      const d = await r.json();
      if (d.status === "completed") {
        setReport(d);
        setStatus("done");
        // Fetch feature importance
        const fi = await fetch(`${API}/feature-importance/${repoId}`);
        const fd = await fi.json();
        const sorted = Object.entries(fd.feature_importance || {})
          .map(([k, v]) => ({ name: k, value: v }))
          .sort((a, b) => b.value - a.value)
          .slice(0, 10);
        setFeatureImportance(sorted);
      } else if (d.status === "failed") {
        setError(d.error || "Analysis failed");
        setStatus("error");
      }
    } catch (e) {}
  };

  useInterval(poll, 3000);

  const handleAnalyze = async () => {
    if (!url.trim()) return;
    setError("");
    setReport(null);
    setRepoId(null);
    setStatus("loading");
    try {
      const r = await fetch(`${API}/analyze`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ repo_url: url, branch, max_files: 150 })
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.detail || "Request failed");
      setRepoId(d.repo_id);
      setStatus("processing");
    } catch (e) {
      setError(e.message);
      setStatus("error");
    }
  };

  const predictions = report?.predictions || [];
  const summary = report?.summary || {};

  return (
    <div style={styles.root}>
      {/* Background mesh */}
      <div style={styles.mesh} />

      {/* Header */}
      <header style={styles.header}>
        <div style={styles.logo}>
          <span style={styles.logoIcon}>⬡</span>
          <div>
            <div style={styles.logoTitle}>CODEBASE INTEL</div>
            <div style={styles.logoSub}>AI-Powered Repository Analysis</div>
          </div>
        </div>
        <div style={styles.badge}>ML ENGINE v1.0</div>
      </header>

      {/* Input Panel */}
      <section style={styles.inputSection}>
        <div style={styles.inputCard}>
          <label style={styles.inputLabel}>GitHub Repository URL</label>
          <div style={styles.inputRow}>
            <input
              style={styles.input}
              value={url}
              onChange={e => setUrl(e.target.value)}
              placeholder="https://github.com/owner/repo"
              onKeyDown={e => e.key === "Enter" && handleAnalyze()}
            />
            <input
              style={{ ...styles.input, width: 120, flexShrink: 0 }}
              value={branch}
              onChange={e => setBranch(e.target.value)}
              placeholder="branch"
            />
            <button
              style={{
                ...styles.button,
                opacity: status === "loading" || status === "processing" ? 0.6 : 1
              }}
              onClick={handleAnalyze}
              disabled={status === "loading" || status === "processing"}
            >
              {status === "loading" ? "STARTING..." :
               status === "processing" ? "ANALYSING..." : "ANALYSE →"}
            </button>
          </div>
          {status === "processing" && (
            <div style={styles.progressBar}>
              <div style={styles.progressFill} />
            </div>
          )}
          {error && <div style={styles.errorMsg}>⚠ {error}</div>}
        </div>
      </section>

      {/* Results */}
      {status === "done" && report && (
        <main style={styles.main}>
          {/* Summary Cards */}
          <div style={styles.summaryGrid}>
            <SummaryCard label="Total Files" value={summary.total_files} color="#00c896" icon="📁" />
            <SummaryCard label="Avg Risk Score" value={`${summary.avg_risk_score}/100`}
              color={RISK_GRADIENT(summary.avg_risk_score)} icon="⚡" />
            <SummaryCard label="Avg Maintainability" value={`${summary.avg_maintainability}/100`}
              color="#4fc3f7" icon="🔧" />
            <SummaryCard label="High Risk Files" value={summary.high_risk_files}
              color="#ff3b3b" icon="🔴" />
            <SummaryCard label="Overall Health" value={summary.overall_health}
              color={summary.overall_health === "Good" ? "#00c896" :
                     summary.overall_health === "Fair" ? "#ffa500" : "#ff3b3b"}
              icon="💊" />
          </div>

          {/* Debt Distribution */}
          <div style={styles.row}>
            <div style={styles.panel}>
              <div style={styles.panelTitle}>Technical Debt Distribution</div>
              <div style={styles.debtBars}>
                {Object.entries(summary.debt_distribution || {}).map(([k, v]) => (
                  <div key={k} style={styles.debtItem}>
                    <div style={styles.debtLabel}>
                      <span style={{ color: DEBT_COLOR[k] }}>● {k}</span>
                      <span>{v} files</span>
                    </div>
                    <div style={styles.debtTrack}>
                      <div style={{
                        ...styles.debtFill,
                        width: `${(v / summary.total_files) * 100}%`,
                        background: DEBT_COLOR[k]
                      }} />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Feature Importance */}
            <div style={styles.panel}>
              <div style={styles.panelTitle}>ML Feature Importance</div>
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={featureImportance} layout="vertical">
                  <CartesianGrid strokeDasharray="3 3" stroke="#1a2a3a" />
                  <XAxis type="number" tick={{ fill: "#8899aa", fontSize: 11 }} />
                  <YAxis dataKey="name" type="category" width={140}
                    tick={{ fill: "#8899aa", fontSize: 11 }} />
                  <Tooltip
                    contentStyle={{ background: "#0d1f2d", border: "1px solid #1e3a4a", color: "#c8dde8" }}
                  />
                  <Bar dataKey="value" radius={[0, 4, 4, 0]}>
                    {featureImportance.map((_, i) => (
                      <Cell key={i} fill={`hsl(${190 + i * 8}, 70%, ${55 - i * 3}%)`} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Risk Heatmap */}
          <div style={styles.panel}>
            <div style={styles.panelTitle}>
              Risk Heatmap — Top 30 Files by Risk Score
            </div>
            <div style={styles.heatmapGrid}>
              {predictions.slice(0, 30).map((p, i) => (
                <div
                  key={i}
                  style={{
                    ...styles.heatCell,
                    background: hexToRgba(RISK_GRADIENT(p.risk_score), 0.15 + (p.risk_score / 100) * 0.7),
                    borderColor: RISK_GRADIENT(p.risk_score),
                    cursor: "pointer"
                  }}
                  onClick={() => setSelectedFile(p)}
                  title={`${p.file_name} — Risk: ${p.risk_score}`}
                >
                  <div style={styles.heatScore}>{p.risk_score}</div>
                  <div style={styles.heatFile}>{p.file_name.split("/").pop()}</div>
                  <div style={{
                    ...styles.heatDebt,
                    color: DEBT_COLOR[p.technical_debt]
                  }}>{p.technical_debt}</div>
                </div>
              ))}
            </div>
          </div>

          {/* High Risk Modules Bar Chart */}
          <div style={styles.panel}>
            <div style={styles.panelTitle}>High-Risk Modules (Top 15)</div>
            <ResponsiveContainer width="100%" height={280}>
              <BarChart data={predictions.slice(0, 15).map(p => ({
                name: p.file_name.split("/").pop().replace(/\.[^.]+$/, ""),
                risk: p.risk_score,
                maintainability: p.maintainability_score,
                debt: p.technical_debt
              }))}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1a2a3a" />
                <XAxis dataKey="name" tick={{ fill: "#8899aa", fontSize: 10 }}
                  angle={-30} textAnchor="end" height={60} />
                <YAxis tick={{ fill: "#8899aa", fontSize: 11 }} domain={[0, 100]} />
                <Tooltip
                  contentStyle={{ background: "#0d1f2d", border: "1px solid #1e3a4a", color: "#c8dde8" }}
                />
                <Legend />
                <Bar dataKey="risk" name="Risk Score" radius={[4, 4, 0, 0]}>
                  {predictions.slice(0, 15).map((p, i) => (
                    <Cell key={i} fill={RISK_GRADIENT(p.risk_score)} />
                  ))}
                </Bar>
                <Bar dataKey="maintainability" name="Maintainability" fill="#4fc3f7"
                  radius={[4, 4, 0, 0]} opacity={0.7} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* File Table */}
          <div style={styles.panel}>
            <div style={styles.panelTitle}>All Files — Risk Analysis</div>
            <div style={{ overflowX: "auto" }}>
              <table style={styles.table}>
                <thead>
                  <tr>
                    {["File", "Language", "Risk", "Failure Prob.", "Maintainability", "Debt", "LOC", "Complexity", "Anomaly"].map(h => (
                      <th key={h} style={styles.th}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {predictions.map((p, i) => (
                    <tr key={i} style={i % 2 === 0 ? styles.tr : styles.trAlt}
                      onClick={() => setSelectedFile(p)}
                      onMouseEnter={e => e.currentTarget.style.background = "#162535"}
                      onMouseLeave={e => e.currentTarget.style.background = i % 2 === 0 ? "#0d1f2d" : "#0a1922"}>
                      <td style={styles.td}>
                        <span style={{ color: "#c8dde8", fontSize: 12 }}>{p.file_name}</span>
                      </td>
                      <td style={styles.td}>
                        <span style={styles.langBadge}>{p.language}</span>
                      </td>
                      <td style={styles.td}>
                        <div style={styles.riskBar}>
                          <div style={{
                            ...styles.riskFill,
                            width: `${p.risk_score}%`,
                            background: RISK_GRADIENT(p.risk_score)
                          }} />
                          <span style={{ color: RISK_GRADIENT(p.risk_score), fontWeight: 700 }}>
                            {p.risk_score}
                          </span>
                        </div>
                      </td>
                      <td style={{ ...styles.td, color: RISK_GRADIENT(p.failure_probability * 100) }}>
                        {(p.failure_probability * 100).toFixed(1)}%
                      </td>
                      <td style={{ ...styles.td, color: "#4fc3f7" }}>
                        {p.maintainability_score}
                      </td>
                      <td style={styles.td}>
                        <span style={{ ...styles.debtBadge, background: hexToRgba(DEBT_COLOR[p.technical_debt], 0.15),
                          borderColor: DEBT_COLOR[p.technical_debt], color: DEBT_COLOR[p.technical_debt] }}>
                          {p.technical_debt}
                        </span>
                      </td>
                      <td style={styles.td}>{p.metrics?.loc ?? "—"}</td>
                      <td style={styles.td}>{p.metrics?.complexity ?? "—"}</td>
                      <td style={styles.td}>
                        {p.is_anomaly ? <span style={{ color: "#ff3b3b" }}>⚠ Yes</span> : "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </main>
      )}

      {/* File Detail Modal */}
      {selectedFile && (
        <div style={styles.modal} onClick={() => setSelectedFile(null)}>
          <div style={styles.modalCard} onClick={e => e.stopPropagation()}>
            <div style={styles.modalHeader}>
              <div>
                <div style={styles.modalTitle}>{selectedFile.file_name}</div>
                <div style={{ color: "#8899aa", fontSize: 13 }}>Detailed Metrics</div>
              </div>
              <button style={styles.closeBtn} onClick={() => setSelectedFile(null)}>✕</button>
            </div>
            <div style={styles.modalGrid}>
              <MetricRow label="Risk Score" value={selectedFile.risk_score}
                color={RISK_GRADIENT(selectedFile.risk_score)} />
              <MetricRow label="Failure Probability"
                value={`${(selectedFile.failure_probability * 100).toFixed(1)}%`}
                color={RISK_GRADIENT(selectedFile.failure_probability * 100)} />
              <MetricRow label="Maintainability" value={selectedFile.maintainability_score} color="#4fc3f7" />
              <MetricRow label="Technical Debt" value={selectedFile.technical_debt}
                color={DEBT_COLOR[selectedFile.technical_debt]} />
              <MetricRow label="Anomaly Detected" value={selectedFile.is_anomaly ? "Yes ⚠" : "No"}
                color={selectedFile.is_anomaly ? "#ff3b3b" : "#00c896"} />
              <MetricRow label="Model" value={selectedFile.model} color="#8899aa" />
            </div>
            <div style={styles.metricsSection}>
              <div style={styles.panelTitle}>Raw Metrics</div>
              <div style={styles.metricsGrid}>
                {Object.entries(selectedFile.metrics || {}).map(([k, v]) => (
                  <div key={k} style={styles.metricTile}>
                    <div style={styles.metricVal}>{typeof v === "number" ? v.toFixed(2) : v}</div>
                    <div style={styles.metricKey}>{k}</div>
                  </div>
                ))}
              </div>
            </div>
            {/* Radar chart for selected file */}
            <ResponsiveContainer width="100%" height={220}>
              <RadarChart data={[
                { m: "Complexity", v: Math.min(100, (selectedFile.metrics?.complexity || 0) * 5) },
                { m: "Churn", v: Math.min(100, (selectedFile.metrics?.churn || 0) * 10) },
                { m: "LOC", v: Math.min(100, (selectedFile.metrics?.loc || 0) / 10) },
                { m: "Nesting", v: Math.min(100, (selectedFile.metrics?.nesting_depth || 0) * 15) },
                { m: "Imports", v: Math.min(100, (selectedFile.metrics?.imports_count || 0) * 5) },
                { m: "Comment", v: Math.min(100, (selectedFile.metrics?.comment_ratio || 0) * 200) },
              ]}>
                <PolarGrid stroke="#1a2a3a" />
                <PolarAngleAxis dataKey="m" tick={{ fill: "#8899aa", fontSize: 11 }} />
                <PolarRadiusAxis domain={[0, 100]} tick={{ fill: "#8899aa", fontSize: 9 }} />
                <Radar dataKey="v" stroke="#00c896" fill="#00c896" fillOpacity={0.2} />
              </RadarChart>
            </ResponsiveContainer>
          </div>
        </div>
      )}

      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Space+Mono:wght@400;700&family=Syne:wght@400;600;700;800&display=swap');
        * { box-sizing: border-box; margin: 0; padding: 0; }
        body { background: #060d14; font-family: 'Syne', sans-serif; color: #c8dde8; }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: #0a1922; }
        ::-webkit-scrollbar-thumb { background: #1e3a4a; border-radius: 3px; }
        @keyframes progress {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(400%); }
        }
        @keyframes pulse { 0%,100% { opacity:1; } 50% { opacity:0.5; } }
      `}</style>
    </div>
  );
}

function SummaryCard({ label, value, color, icon }) {
  return (
    <div style={{
      background: "linear-gradient(135deg, #0d1f2d 0%, #0a1922 100%)",
      border: `1px solid ${hexToRgba(color, 0.3)}`,
      borderRadius: 12, padding: "20px 24px",
      display: "flex", alignItems: "center", gap: 16,
      boxShadow: `0 0 20px ${hexToRgba(color, 0.08)}`
    }}>
      <div style={{ fontSize: 28 }}>{icon}</div>
      <div>
        <div style={{ color, fontSize: 26, fontWeight: 800, fontFamily: "'Space Mono', monospace" }}>
          {value}
        </div>
        <div style={{ color: "#8899aa", fontSize: 12, textTransform: "uppercase", letterSpacing: 1 }}>
          {label}
        </div>
      </div>
    </div>
  );
}

function MetricRow({ label, value, color }) {
  return (
    <div style={{ display: "flex", justifyContent: "space-between", padding: "8px 0",
      borderBottom: "1px solid #1a2a3a" }}>
      <span style={{ color: "#8899aa", fontSize: 13 }}>{label}</span>
      <span style={{ color, fontWeight: 700, fontFamily: "'Space Mono', monospace" }}>{value}</span>
    </div>
  );
}

function hexToRgba(hex, alpha) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

const styles = {
  root: {
    minHeight: "100vh", background: "#060d14", padding: "0 0 60px",
    fontFamily: "'Syne', sans-serif", position: "relative", overflow: "hidden"
  },
  mesh: {
    position: "fixed", inset: 0, pointerEvents: "none", zIndex: 0,
    background: `
      radial-gradient(ellipse at 20% 10%, rgba(0,200,150,0.06) 0%, transparent 50%),
      radial-gradient(ellipse at 80% 90%, rgba(79,195,247,0.05) 0%, transparent 50%),
      radial-gradient(ellipse at 50% 50%, rgba(255,59,59,0.03) 0%, transparent 60%)
    `
  },
  header: {
    display: "flex", alignItems: "center", justifyContent: "space-between",
    padding: "24px 40px", borderBottom: "1px solid #1a2a3a",
    background: "rgba(6,13,20,0.8)", backdropFilter: "blur(10px)",
    position: "sticky", top: 0, zIndex: 100
  },
  logo: { display: "flex", alignItems: "center", gap: 14 },
  logoIcon: { fontSize: 32, color: "#00c896", lineHeight: 1 },
  logoTitle: {
    fontFamily: "'Space Mono', monospace", fontSize: 18, fontWeight: 700,
    color: "#c8dde8", letterSpacing: 3
  },
  logoSub: { fontSize: 11, color: "#8899aa", letterSpacing: 2, textTransform: "uppercase" },
  badge: {
    fontFamily: "'Space Mono', monospace", fontSize: 11, padding: "6px 14px",
    border: "1px solid #1e3a4a", borderRadius: 20, color: "#00c896",
    letterSpacing: 2, background: "rgba(0,200,150,0.05)"
  },
  inputSection: { padding: "40px 40px 24px", position: "relative", zIndex: 1 },
  inputCard: {
    background: "linear-gradient(135deg, #0d1f2d 0%, #0a1922 100%)",
    border: "1px solid #1e3a4a", borderRadius: 16, padding: "28px 32px",
    boxShadow: "0 4px 40px rgba(0,0,0,0.3)"
  },
  inputLabel: {
    display: "block", fontSize: 12, color: "#8899aa",
    textTransform: "uppercase", letterSpacing: 2, marginBottom: 12
  },
  inputRow: { display: "flex", gap: 12, alignItems: "center" },
  input: {
    flex: 1, background: "#060d14", border: "1px solid #1e3a4a",
    borderRadius: 10, padding: "12px 16px", color: "#c8dde8",
    fontSize: 14, fontFamily: "'Space Mono', monospace",
    outline: "none", transition: "border-color 0.2s"
  },
  button: {
    background: "linear-gradient(135deg, #00c896 0%, #00a07a 100%)",
    border: "none", borderRadius: 10, padding: "12px 28px",
    color: "#060d14", fontSize: 13, fontWeight: 700,
    fontFamily: "'Space Mono', monospace", letterSpacing: 1,
    cursor: "pointer", whiteSpace: "nowrap", transition: "opacity 0.2s"
  },
  progressBar: {
    height: 3, background: "#1a2a3a", borderRadius: 2, overflow: "hidden", marginTop: 16
  },
  progressFill: {
    height: "100%", width: "30%",
    background: "linear-gradient(90deg, transparent, #00c896, transparent)",
    animation: "progress 1.5s ease-in-out infinite"
  },
  errorMsg: {
    marginTop: 12, color: "#ff3b3b", fontSize: 13, fontFamily: "'Space Mono', monospace"
  },
  main: { padding: "0 40px", position: "relative", zIndex: 1, display: "flex", flexDirection: "column", gap: 24 },
  summaryGrid: {
    display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 16
  },
  row: { display: "grid", gridTemplateColumns: "1fr 1fr", gap: 24 },
  panel: {
    background: "linear-gradient(135deg, #0d1f2d 0%, #0a1922 100%)",
    border: "1px solid #1e3a4a", borderRadius: 16, padding: "24px"
  },
  panelTitle: {
    fontFamily: "'Space Mono', monospace", fontSize: 13, color: "#00c896",
    letterSpacing: 2, textTransform: "uppercase", marginBottom: 18
  },
  debtBars: { display: "flex", flexDirection: "column", gap: 16 },
  debtItem: { display: "flex", flexDirection: "column", gap: 6 },
  debtLabel: { display: "flex", justifyContent: "space-between", fontSize: 13 },
  debtTrack: { height: 8, background: "#1a2a3a", borderRadius: 4, overflow: "hidden" },
  debtFill: { height: "100%", borderRadius: 4, transition: "width 1s ease" },
  heatmapGrid: {
    display: "grid",
    gridTemplateColumns: "repeat(auto-fill, minmax(140px, 1fr))", gap: 8
  },
  heatCell: {
    border: "1px solid", borderRadius: 10, padding: "12px",
    display: "flex", flexDirection: "column", gap: 4, transition: "transform 0.15s"
  },
  heatScore: {
    fontFamily: "'Space Mono', monospace", fontSize: 20, fontWeight: 700, color: "#fff"
  },
  heatFile: { fontSize: 11, color: "#8899aa", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
  heatDebt: { fontSize: 11, fontWeight: 700, textTransform: "uppercase" },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  th: {
    padding: "10px 12px", textAlign: "left", color: "#8899aa",
    fontSize: 11, textTransform: "uppercase", letterSpacing: 1,
    borderBottom: "1px solid #1e3a4a", fontFamily: "'Space Mono', monospace"
  },
  tr: { background: "#0d1f2d", cursor: "pointer", transition: "background 0.15s" },
  trAlt: { background: "#0a1922", cursor: "pointer", transition: "background 0.15s" },
  td: { padding: "10px 12px", borderBottom: "1px solid #0d1f2d", verticalAlign: "middle" },
  langBadge: {
    fontSize: 11, padding: "2px 8px", borderRadius: 20,
    background: "rgba(79,195,247,0.1)", border: "1px solid rgba(79,195,247,0.3)",
    color: "#4fc3f7"
  },
  debtBadge: {
    fontSize: 11, padding: "2px 10px", borderRadius: 20,
    border: "1px solid", fontWeight: 700
  },
  riskBar: {
    display: "flex", alignItems: "center", gap: 8,
    background: "#1a2a3a", borderRadius: 4, height: 20, position: "relative",
    overflow: "hidden", minWidth: 80
  },
  riskFill: { position: "absolute", left: 0, top: 0, height: "100%", opacity: 0.3, transition: "width 0.5s" },
  modal: {
    position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)",
    backdropFilter: "blur(4px)", display: "flex", alignItems: "center",
    justifyContent: "center", zIndex: 1000, padding: 20
  },
  modalCard: {
    background: "#0d1f2d", border: "1px solid #1e3a4a", borderRadius: 20,
    padding: 32, width: "100%", maxWidth: 640, maxHeight: "85vh",
    overflow: "auto", boxShadow: "0 20px 60px rgba(0,0,0,0.5)"
  },
  modalHeader: {
    display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 24
  },
  modalTitle: { fontSize: 16, fontWeight: 700, color: "#c8dde8", wordBreak: "break-all" },
  closeBtn: {
    background: "none", border: "1px solid #1e3a4a", color: "#8899aa",
    width: 32, height: 32, borderRadius: 8, cursor: "pointer", fontSize: 14, flexShrink: 0
  },
  modalGrid: { display: "flex", flexDirection: "column", gap: 2, marginBottom: 24 },
  metricsSection: { marginTop: 24 },
  metricsGrid: {
    display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 12
  },
  metricTile: {
    background: "#060d14", border: "1px solid #1a2a3a", borderRadius: 10,
    padding: "12px", textAlign: "center"
  },
  metricVal: {
    fontFamily: "'Space Mono', monospace", fontSize: 16, fontWeight: 700,
    color: "#c8dde8", marginBottom: 4
  },
  metricKey: { fontSize: 10, color: "#8899aa", textTransform: "uppercase", letterSpacing: 1 },
};
