import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  RotateCcw,
  Wand2,
} from 'lucide-react';
import {
  AltGravityParams,
  autoFitGravityModel,
  computeRotationCurve,
  DEFAULT_ALT_GRAVITY_PARAMS,
  evaluatePpnBenchmarks,
  evaluateRotationAtRadius,
  FitModelKind,
  GALAXY_PRESETS,
  GalaxyPresetId,
  getEffectiveNfwVirial,
  PPN_TARGETS,
} from '../physics/altGravity';
import { exportCanvasPNG, exportCSV, exportJSON } from '../utils/export';
import { SnapshotDraft } from '../utils/notebook';
import { useCanvasDPR } from '../utils/useCanvasDPR';

interface SeriesToggle {
  newton: boolean;
  grNfw: boolean;
  mond: boolean;
  yukawa: boolean;
  bransDicke: boolean;
}

interface AltGravityModuleProps {
  snapshotGetterRef?: React.MutableRefObject<(() => SnapshotDraft) | null>;
}

export const AltGravityModule: React.FC<AltGravityModuleProps> = ({
  snapshotGetterRef,
}) => {
  const [params, setParams] = useState<AltGravityParams>(DEFAULT_ALT_GRAVITY_PARAMS);
  const [ppnTargetId, setPpnTargetId] = useState<string>(PPN_TARGETS[0].id);
  const [visible, setVisible] = useState<SeriesToggle>({
    newton: true,
    grNfw: true,
    mond: true,
    yukawa: true,
    bransDicke: false,
  });
  const [isPlaying, setIsPlaying] = useState(false);
  const [probeRFraction, setProbeRFraction] = useState(0.45);
  const [fitNote, setFitNote] = useState<string | null>(null);

  const chartWrapRef = useRef<HTMLDivElement | null>(null);
  const chartCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dims = useCanvasDPR(chartWrapRef, 1.42);

  const preset = GALAXY_PRESETS[params.presetId];
  const { curve, chi2, bic } = useMemo(() => computeRotationCurve(params, 90), [params]);
  const nfwVirial = useMemo(() => getEffectiveNfwVirial(params), [params]);

  const probeRKpc = useMemo(
    () => 0.4 + probeRFraction * (preset.rMaxKpc - 0.4),
    [probeRFraction, preset.rMaxKpc]
  );
  const probePoint = useMemo(
    () => evaluateRotationAtRadius(probeRKpc, params),
    [probeRKpc, params]
  );

  const ppnTarget = useMemo(
    () => PPN_TARGETS.find((t) => t.id === ppnTargetId) ?? PPN_TARGETS[0],
    [ppnTargetId]
  );
  const ppnResult = useMemo(
    () =>
      evaluatePpnBenchmarks(
        params.omegaBD,
        ppnTarget,
        params.yukawaAlpha,
        params.yukawaLambdaKpc
      ),
    [params.omegaBD, ppnTarget, params.yukawaAlpha, params.yukawaLambdaKpc]
  );

  useEffect(() => {
    if (!snapshotGetterRef) return;
    snapshotGetterRef.current = () => ({
      module: 'altgravity',
      title: `${preset.name} (BIC Best: ${bic[0]?.label ?? 'GR+NFW'})`,
      parameters: {
        galaxyPreset: params.presetId,
        a0_1e10_mps2: Number((params.a0Mps2 * 1e10).toFixed(3)),
        nfw_Mvir_Msun: Number(nfwVirial.mVirMsun.toExponential(2)),
        nfw_concentration: Number(nfwVirial.concentration.toFixed(2)),
        yukawaAlpha: params.yukawaAlpha,
        yukawaLambdaKpc: params.yukawaLambdaKpc,
        omegaBD: params.omegaBD,
      },
      metrics: {
        chi2_grNfw: Number(chi2.grNfw.toFixed(3)),
        chi2_mond: Number(chi2.mond.toFixed(3)),
        chi2_yukawa: Number(chi2.yukawa.toFixed(3)),
        best_BIC_model: bic[0]?.model ?? 'grNfw',
        cassiniPass: ppnResult.cassiniPass ? 'PASS' : 'VIOLATED',
      },
    });
  }, [snapshotGetterRef, params, preset.name, nfwVirial, chi2, bic, ppnResult.cassiniPass]);

  const handleAutoFit = (target: FitModelKind | 'all') => {
    const res = autoFitGravityModel(params, target);
    setParams(res.fittedParams);
    const labelMap: Record<FitModelKind | 'all', string> = {
      nfw: `NFW fit χ²_ν: ${res.beforeChi2.grNfw.toFixed(2)} → ${res.afterChi2.grNfw.toFixed(2)}`,
      mond: `MOND fit χ²_ν: ${res.beforeChi2.mond.toFixed(2)} → ${res.afterChi2.mond.toFixed(2)}`,
      yukawa: `Yukawa fit χ²_ν: ${res.beforeChi2.yukawa.toFixed(2)} → ${res.afterChi2.yukawa.toFixed(2)}`,
      all: `All models fitted • Best BIC: ${res.bicComparison[0].label}`,
    };
    setFitNote(labelMap[target]);
  };

  // Radial probe scan animation
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setProbeRFraction((prev) => (prev + dt * 0.16) % 1);
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // Render Galaxy Rotation Curve Chart (DPR-scaled Canvas)
  useEffect(() => {
    const canvas = chartCanvasRef.current;
    if (!canvas) return;
    canvas.width = Math.round(dims.width * dims.dpr);
    canvas.height = Math.round(dims.height * dims.dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = dims.width;
    const h = dims.height;
    const padL = 56;
    const padR = 20;
    const padT = 24;
    const padB = 42;
    const plotW = Math.max(100, w - padL - padR);
    const plotH = Math.max(100, h - padT - padB);

    // Determine vertical scale cleanly
    let maxV = 100;
    for (const pt of curve) {
      maxV = Math.max(maxV, pt.vGrNfw, pt.vMond, pt.vYukawa, pt.vNewton);
    }
    for (const ob of preset.observations) {
      maxV = Math.max(maxV, ob.vObs + ob.sigmaV);
    }
    const yMax = Math.ceil((maxV * 1.15) / 50) * 50;
    const xMax = preset.rMaxKpc;

    const toPxX = (r: number) => padL + (r / xMax) * plotW;
    const toPxY = (v: number) => padT + plotH - (v / yMax) * plotH;

    ctx.save();
    ctx.scale(dims.dpr, dims.dpr);

    ctx.fillStyle = '#040812';
    ctx.fillRect(0, 0, w, h);

    // Gridlines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = '#64748b';

    const ySteps = 5;
    for (let i = 0; i <= ySteps; i++) {
      const vVal = (yMax * i) / ySteps;
      const py = toPxY(vVal);
      ctx.beginPath();
      ctx.moveTo(padL, py);
      ctx.lineTo(w - padR, py);
      ctx.stroke();
      ctx.fillText(`${Math.round(vVal)}`, 10, py + 4);
    }

    const xTicks = 6;
    for (let i = 0; i <= xTicks; i++) {
      const rVal = (xMax * i) / xTicks;
      const px = toPxX(rVal);
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + plotH);
      ctx.stroke();
      ctx.fillText(`${rVal.toFixed(0)}`, px - 8, h - 18);
    }

    // Axis labels
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('V_circ (km/s)', 8, 14);
    ctx.fillText('Galactocentric Radius r (kpc)', padL + plotW * 0.34, h - 4);

    // Helper for curve drawing
    const drawCurve = (
      getter: (pt: (typeof curve)[number]) => number,
      color: string,
      width: number,
      dash: number[] = []
    ) => {
      if (curve.length < 2) return;
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.setLineDash(dash);
      ctx.beginPath();
      ctx.moveTo(toPxX(curve[0].rKpc), toPxY(getter(curve[0])));
      for (let i = 1; i < curve.length; i++) {
        ctx.lineTo(toPxX(curve[i].rKpc), toPxY(getter(curve[i])));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    };

    if (visible.newton) drawCurve((p) => p.vNewton, '#94a3b8', 1.8, [6, 4]);
    if (visible.bransDicke) drawCurve((p) => p.vBransDicke, '#a78bfa', 1.8, [3, 3]);
    if (visible.yukawa) drawCurve((p) => p.vYukawa, '#fbbf24', 2.2);
    if (visible.mond) drawCurve((p) => p.vMond, '#38bdf8', 2.4);
    if (visible.grNfw) drawCurve((p) => p.vGrNfw, '#34d399', 2.4);

    // Observed data points with error bars
    for (const ob of preset.observations) {
      const ox = toPxX(ob.rKpc);
      const oy = toPxY(ob.vObs);
      const oyTop = toPxY(ob.vObs + ob.sigmaV);
      const oyBot = toPxY(Math.max(0, ob.vObs - ob.sigmaV));

      ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(ox, oyTop);
      ctx.lineTo(ox, oyBot);
      ctx.moveTo(ox - 4, oyTop);
      ctx.lineTo(ox + 4, oyTop);
      ctx.moveTo(ox - 4, oyBot);
      ctx.lineTo(ox + 4, oyBot);
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.beginPath();
      ctx.arc(ox, oy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    // Vertical probe cursor
    const probePx = toPxX(probeRKpc);
    ctx.strokeStyle = 'rgba(244, 114, 182, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(probePx, padT);
    ctx.lineTo(probePx, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    // Legend strip
    const legendItems: Array<{ label: string; color: string }> = [
      { label: 'Obs Data', color: '#f8fafc' },
      { label: 'GR + NFW DM', color: '#34d399' },
      { label: 'MOND', color: '#38bdf8' },
      { label: 'f(R)/Yukawa', color: '#fbbf24' },
      { label: 'Newton Baryons', color: '#94a3b8' },
    ];
    let lx = padL + 8;
    for (const item of legendItems) {
      ctx.fillStyle = item.color;
      ctx.fillRect(lx, padT + 6, 10, 3);
      ctx.font = '10.5px ui-monospace, monospace';
      ctx.fillText(item.label, lx + 14, padT + 11);
      lx += ctx.measureText(item.label).width + 26;
    }

    ctx.restore();
  }, [dims, curve, preset, visible, probeRKpc]);

  const handleExportCSV = () => {
    exportCSV(
      `rotation-curve-${params.presetId}.csv`,
      [
        'r_kpc',
        'v_newton_kms',
        'v_bulge_kms',
        'v_disk_kms',
        'v_gas_kms',
        'v_gr_nfw_kms',
        'v_mond_kms',
        'v_yukawa_kms',
        'v_brans_dicke_kms',
      ],
      curve.map((pt) => [
        pt.rKpc.toFixed(3),
        pt.vNewton.toFixed(3),
        pt.vBulge.toFixed(3),
        pt.vDisk.toFixed(3),
        pt.vGas.toFixed(3),
        pt.vGrNfw.toFixed(3),
        pt.vMond.toFixed(3),
        pt.vYukawa.toFixed(3),
        pt.vBransDicke.toFixed(3),
      ])
    );
  };

  const handleExportJSON = () => {
    exportJSON(`alt-gravity-${params.presetId}.json`, {
      params,
      chiSquaredReduced: chi2,
      ppnTarget: ppnTarget.name,
      ppnBenchmarks: ppnResult,
      curve,
    });
  };

  return (
    <div className="module-grid">
      {/* Left: Galaxy Rotation Curve Chart & Chi2 */}
      <div className="controls-stack">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <Activity size={17} color="#34d399" />
                Galaxy Rotation Curve Lab: {preset.name}
              </h2>
              <p className="card-subtitle">{preset.subtitle}</p>
            </div>
            <div className="toolbar">
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                {isPlaying ? 'Pause' : 'Scan r'}
              </button>
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setIsPlaying(false);
                  setParams(DEFAULT_ALT_GRAVITY_PARAMS);
                  setProbeRFraction(0.45);
                  setFitNote(null);
                }}
              >
                <RotateCcw size={14} />
                Reset
              </button>
              <button
                className="btn"
                type="button"
                onClick={() =>
                  exportCanvasPNG(chartCanvasRef.current, `rotation-curve-${params.presetId}.png`)
                }
              >
                <Download size={14} />
                PNG
              </button>
            </div>
          </div>

          <div className="canvas-frame" ref={chartWrapRef}>
            <canvas ref={chartCanvasRef} />
          </div>

          <div className="stats-grid" style={{ marginTop: 12 }}>
            <div className="stat-box">
              <div className="stat-label">Probe r = {probeRKpc.toFixed(1)} kpc</div>
              <div className="stat-val tabular-nums">
                V_N {probePoint.vNewton.toFixed(1)} km/s
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">GR + NFW χ²_ν</div>
              <div className="stat-val tabular-nums" style={{ color: '#34d399' }}>
                {chi2.grNfw.toFixed(2)}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">MOND χ²_ν</div>
              <div className="stat-val tabular-nums" style={{ color: '#38bdf8' }}>
                {chi2.mond.toFixed(2)}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Yukawa f(R) χ²_ν</div>
              <div className="stat-val tabular-nums" style={{ color: '#fbbf24' }}>
                {chi2.yukawa.toFixed(2)}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Newton Baryon χ²_ν</div>
              <div className="stat-val tabular-nums" style={{ color: '#fda4af' }}>
                {chi2.newton.toFixed(2)}
              </div>
            </div>
          </div>

          {/* One-Click Auto-Fit & BIC Model Selection */}
          <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid var(--border-subtle)' }}>
            <div className="card-header" style={{ marginBottom: 8 }}>
              <h3 className="card-title" style={{ fontSize: '0.88rem' }}>
                <Wand2 size={15} color="#a78bfa" />
                Auto-Fit Optimizer &amp; BIC Model Selection
              </h3>
              <div className="toolbar">
                <button
                  type="button"
                  className="btn btn-primary btn-chip"
                  onClick={() => handleAutoFit('all')}
                >
                  <Wand2 size={12} />
                  Auto-Fit All
                </button>
                <button
                  type="button"
                  className="btn btn-chip"
                  onClick={() => handleAutoFit('nfw')}
                >
                  Fit NFW (M_vir, c)
                </button>
                <button
                  type="button"
                  className="btn btn-chip"
                  onClick={() => handleAutoFit('mond')}
                >
                  Fit MOND a₀
                </button>
                <button
                  type="button"
                  className="btn btn-chip"
                  onClick={() => handleAutoFit('yukawa')}
                >
                  Fit Yukawa (α, λ)
                </button>
              </div>
            </div>

            {fitNote && (
              <div className="badge badge-pass" style={{ marginBottom: 8 }}>
                {fitNote}
              </div>
            )}

            <div className="data-table-wrap">
              <table className="data-table tabular-nums">
                <thead>
                  <tr>
                    <th>Model</th>
                    <th>k</th>
                    <th>χ²_ν</th>
                    <th>BIC = χ² + k ln N</th>
                    <th>ΔBIC</th>
                  </tr>
                </thead>
                <tbody>
                  {bic.map((row, idx) => (
                    <tr key={row.model}>
                      <td>
                        {row.label}
                        {idx === 0 && (
                          <span className="badge badge-pass" style={{ marginLeft: 6 }}>
                            Preferred
                          </span>
                        )}
                      </td>
                      <td className="mono">{row.kParams}</td>
                      <td className="mono">{row.chi2Reduced.toFixed(2)}</td>
                      <td className="mono">{row.bic.toFixed(2)}</td>
                      <td className="mono">
                        {row.deltaBic === 0 ? '0.00' : `+${row.deltaBic.toFixed(2)}`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Solar System & Strong-Field PPN Test Bench */}
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Solar-System & Strong-Field PPN Test Bench</h3>
              <p className="card-subtitle">
                Brans-Dicke γ = (1 + ω_BD)/(2 + ω_BD) & Yukawa fifth-force vs Cassini/VLBI bounds.
              </p>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <span
                className={`badge ${ppnResult.cassiniPass ? 'badge-pass' : 'badge-fail'}`}
              >
                Cassini: {ppnResult.cassiniPass ? 'PASS' : 'VIOLATED'}
              </span>
              <span className={`badge ${ppnResult.vlbiPass ? 'badge-pass' : 'badge-fail'}`}>
                VLBI: {ppnResult.vlbiPass ? 'PASS' : 'VIOLATED'}
              </span>
            </div>
          </div>

          <div className="control-group" style={{ marginBottom: 12 }}>
            <label className="control-label" htmlFor="ppn-target">
              <span>Orbital Precession Target</span>
              <span className="control-value">
                γ_BD = {ppnResult.gammaBD.toFixed(6)} (GR = 1.000000)
              </span>
            </label>
            <select
              id="ppn-target"
              className="select-input"
              value={ppnTargetId}
              onChange={(e) => setPpnTargetId(e.target.value)}
            >
              {PPN_TARGETS.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} (a={t.semiMajorAu} AU, e={t.eccentricity})
                </option>
              ))}
            </select>
          </div>

          <div className="data-table-wrap">
            <table className="data-table tabular-nums">
              <thead>
                <tr>
                  <th>PPN Observable</th>
                  <th>General Relativity</th>
                  <th>Brans-Dicke (ω={params.omegaBD.toLocaleString()})</th>
                  <th>Exp. Bound</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Perihelion Precession Δφ</td>
                  <td className="mono">{ppnResult.precessionGR.toFixed(3)}&Prime;/cy</td>
                  <td className="mono">{ppnResult.precessionBD.toFixed(3)}&Prime;/cy</td>
                  <td className="mono">
                    {ppnTarget.observedPrecessionArcsecPerCentury !== undefined
                      ? `${ppnTarget.observedPrecessionArcsecPerCentury} ± ${ppnTarget.observedUncertainty}"/cy`
                      : 'Strong-field ref'}
                  </td>
                </tr>
                <tr>
                  <td>Cassini Shapiro Delay Δt</td>
                  <td className="mono">{ppnResult.shapiroDelayGRUs.toFixed(3)} μs</td>
                  <td className="mono">{ppnResult.shapiroDelayBDUs.toFixed(3)} μs</td>
                  <td className="mono">|γ−1| &lt; 2.3×10⁻⁵</td>
                </tr>
                <tr>
                  <td>Solar Light Deflection Δθ</td>
                  <td className="mono">{ppnResult.lightDeflectionGRArcsec.toFixed(5)}&Prime;</td>
                  <td className="mono">{ppnResult.lightDeflectionBDArcsec.toFixed(5)}&Prime;</td>
                  <td className="mono">γ = 0.9998 ± 0.0003</td>
                </tr>
                <tr>
                  <td>Yukawa Solar Perturbation (1 AU)</td>
                  <td className="mono">0</td>
                  <td className="mono" colSpan={2}>
                    |ΔΦ/Φ_N| = {ppnResult.yukawaSolarDeviation.toExponential(2)} (requires chameleon screening at r &lt; 1 AU if α ~ O(1))
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Right: Parameters & Model Controls */}
      <div className="controls-stack">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Theory Parameters & Presets</h3>
            <div className="toolbar">
              <button className="btn btn-chip" type="button" onClick={handleExportCSV}>
                <FileSpreadsheet size={13} />
                CSV
              </button>
              <button className="btn btn-chip" type="button" onClick={handleExportJSON}>
                JSON
              </button>
            </div>
          </div>

          <div className="controls-stack">
            <div className="control-group">
              <label className="control-label" htmlFor="galaxy-preset">
                <span>Galaxy Profile & Observed Dataset</span>
              </label>
              <select
                id="galaxy-preset"
                className="select-input"
                value={params.presetId}
                onChange={(e) => {
                  setFitNote(null);
                  setParams((p) => ({
                    ...p,
                    presetId: e.target.value as GalaxyPresetId,
                    nfwMVirMsun: undefined,
                    nfwConcentration: undefined,
                  }));
                }}
              >
                <option value="milky-way">Milky Way-like Sb Spiral</option>
                <option value="dwarf-spiral">Dwarf LSB Spiral (DDO 154-like)</option>
                <option value="massive-elliptical">Massive Super-Spiral (NGC 2841-like)</option>
              </select>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>MOND Acceleration Scale a₀</span>
                <span className="control-value">
                  {(params.a0Mps2 * 1e10).toFixed(2)} × 10⁻¹⁰ m/s²
                </span>
              </div>
              <input
                type="range"
                min={0.4}
                max={2.4}
                step={0.05}
                value={params.a0Mps2 * 1e10}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    a0Mps2: parseFloat(e.target.value) * 1e-10,
                  }))
                }
              />
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Yukawa f(R) Strength α / Length λ</span>
                <span className="control-value">
                  α={params.yukawaAlpha.toFixed(2)} | λ={params.yukawaLambdaKpc.toFixed(1)} kpc
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="range"
                  min={-0.3}
                  max={2.4}
                  step={0.05}
                  value={params.yukawaAlpha}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, yukawaAlpha: parseFloat(e.target.value) }))
                  }
                />
                <input
                  type="range"
                  min={1}
                  max={40}
                  step={0.5}
                  value={params.yukawaLambdaKpc}
                  onChange={(e) =>
                    setParams((p) => ({
                      ...p,
                      yukawaLambdaKpc: parseFloat(e.target.value),
                    }))
                  }
                />
              </div>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>NFW Virial Mass log₁₀(M_vir / M☉) &amp; Concentration c</span>
                <span className="control-value">
                  {nfwVirial.mVirMsun.toExponential(2)} M☉ | c={nfwVirial.concentration.toFixed(1)}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="range"
                  min={9.5}
                  max={13.5}
                  step={0.05}
                  value={Math.log10(Math.max(1e9, nfwVirial.mVirMsun))}
                  onChange={(e) =>
                    setParams((p) => ({
                      ...p,
                      nfwScaleFactor: 1.0,
                      nfwMVirMsun: Math.pow(10, parseFloat(e.target.value)),
                      nfwConcentration: nfwVirial.concentration,
                    }))
                  }
                />
                <input
                  type="range"
                  min={2.5}
                  max={30}
                  step={0.5}
                  value={nfwVirial.concentration}
                  onChange={(e) =>
                    setParams((p) => ({
                      ...p,
                      nfwScaleFactor: 1.0,
                      nfwMVirMsun: Math.max(1e9, nfwVirial.mVirMsun),
                      nfwConcentration: parseFloat(e.target.value),
                    }))
                  }
                />
              </div>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>GR + NFW Halo Scale / Baryon M/L</span>
                <span className="control-value">
                  NFW×{params.nfwScaleFactor.toFixed(2)} | M/L×{params.baryonMassFactor.toFixed(2)}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="range"
                  min={0}
                  max={2.0}
                  step={0.05}
                  value={params.nfwScaleFactor}
                  onChange={(e) =>
                    setParams((p) => ({
                      ...p,
                      nfwScaleFactor: parseFloat(e.target.value),
                    }))
                  }
                />
                <input
                  type="range"
                  min={0.5}
                  max={1.6}
                  step={0.05}
                  value={params.baryonMassFactor}
                  onChange={(e) =>
                    setParams((p) => ({
                      ...p,
                      baryonMassFactor: parseFloat(e.target.value),
                    }))
                  }
                />
              </div>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Brans-Dicke Coupling ω_BD (log scale)</span>
                <span className="control-value">{params.omegaBD.toLocaleString()}</span>
              </div>
              <input
                type="range"
                min={0.5}
                max={5.5}
                step={0.05}
                value={Math.log10(Math.max(3, params.omegaBD))}
                onChange={(e) =>
                  setParams((p) => ({
                    ...p,
                    omegaBD: Math.round(Math.pow(10, parseFloat(e.target.value))),
                  }))
                }
              />
              <div className="toolbar">
                <button
                  type="button"
                  className="btn btn-chip"
                  onClick={() => setParams((p) => ({ ...p, omegaBD: 500 }))}
                >
                  ω=500 (Violates Cassini)
                </button>
                <button
                  type="button"
                  className="btn btn-chip"
                  onClick={() => setParams((p) => ({ ...p, omegaBD: 45000 }))}
                >
                  ω=45,000 (Cassini Bound)
                </button>
              </div>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Visible Model Curves</span>
              </div>
              <div className="toggle-row">
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={visible.grNfw}
                    onChange={(e) =>
                      setVisible((v) => ({ ...v, grNfw: e.target.checked }))
                    }
                  />
                  GR + NFW
                </label>
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={visible.mond}
                    onChange={(e) =>
                      setVisible((v) => ({ ...v, mond: e.target.checked }))
                    }
                  />
                  MOND
                </label>
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={visible.yukawa}
                    onChange={(e) =>
                      setVisible((v) => ({ ...v, yukawa: e.target.checked }))
                    }
                  />
                  f(R)/Yukawa
                </label>
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={visible.newton}
                    onChange={(e) =>
                      setVisible((v) => ({ ...v, newton: e.target.checked }))
                    }
                  />
                  Newtonian
                </label>
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={visible.bransDicke}
                    onChange={(e) =>
                      setVisible((v) => ({ ...v, bransDicke: e.target.checked }))
                    }
                  />
                  Brans-Dicke
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Local Probe Breakdown */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Baryonic & Model Breakdown at r = {probeRKpc.toFixed(1)} kpc</h3>
          </div>
          <div className="stats-grid">
            <div className="stat-box">
              <div className="stat-label">Bulge v_b</div>
              <div className="stat-val tabular-nums">{probePoint.vBulge.toFixed(1)} km/s</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Stellar Disk v_d</div>
              <div className="stat-val tabular-nums">{probePoint.vDisk.toFixed(1)} km/s</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">HI Gas v_g</div>
              <div className="stat-val tabular-nums">{probePoint.vGas.toFixed(1)} km/s</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">GR+NFW v</div>
              <div className="stat-val tabular-nums">{probePoint.vGrNfw.toFixed(1)} km/s</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">MOND v</div>
              <div className="stat-val tabular-nums">{probePoint.vMond.toFixed(1)} km/s</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Yukawa v</div>
              <div className="stat-val tabular-nums">{probePoint.vYukawa.toFixed(1)} km/s</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
