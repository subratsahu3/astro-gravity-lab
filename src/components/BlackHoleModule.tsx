import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CircleDot,
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  RotateCcw,
} from 'lucide-react';
import {
  accretionDiskIntensity,
  computeKerrLandmarks,
  computeKerrShadowContour,
  frameDraggingOmega,
  gravitationalRedshift,
  integrateEquatorialGeodesic,
  sweepPhotonBundle,
} from '../physics/blackHole';
import { exportCanvasPNG, exportCSV, exportJSON } from '../utils/export';
import { SnapshotDraft } from '../utils/notebook';
import { useCanvasDPR } from '../utils/useCanvasDPR';

interface BlackHoleModuleProps {
  snapshotGetterRef?: React.MutableRefObject<(() => SnapshotDraft) | null>;
}

export const BlackHoleModule: React.FC<BlackHoleModuleProps> = ({
  snapshotGetterRef,
}) => {
  const [spin, setSpin] = useState(0.85);
  const [probeImpactB, setProbeImpactB] = useState(5.25);
  const [particleType, setParticleType] = useState<'photon' | 'massive'>('photon');
  const [massiveEnergy, setMassiveEnergy] = useState(0.966);
  const [showPhotonBundle, setShowPhotonBundle] = useState(true);
  const [inclinationDeg, setInclinationDeg] = useState(78);
  const [probeRadius, setProbeRadius] = useState(3.2);
  const [bundleCount, setBundleCount] = useState(19);
  const [isPlaying, setIsPlaying] = useState(true);
  const [animProgress, setAnimProgress] = useState(0.65);

  const geoWrapRef = useRef<HTMLDivElement | null>(null);
  const shadowWrapRef = useRef<HTMLDivElement | null>(null);
  const geoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shadowCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const shadowOffscreenRef = useRef<HTMLCanvasElement | null>(null);

  const geoDims = useCanvasDPR(geoWrapRef, 1.08);
  const shadowDims = useCanvasDPR(shadowWrapRef, 1.08);

  const landmarks = useMemo(() => computeKerrLandmarks(spin), [spin]);
  const bundle = useMemo(
    () => sweepPhotonBundle(spin, -9.5, 9.5, bundleCount),
    [spin, bundleCount]
  );
  const probeTrace = useMemo(
    () =>
      integrateEquatorialGeodesic({
        spin,
        impactParameter: probeImpactB,
        particleType,
        energy: massiveEnergy,
        rStart: particleType === 'photon' ? 20 : 14,
        rEscape: 23,
        maxSteps: particleType === 'massive' ? 5200 : 1600,
      }),
    [spin, probeImpactB, particleType, massiveEnergy]
  );

  const shadowContour = useMemo(
    () => computeKerrShadowContour(spin, inclinationDeg),
    [spin, inclinationDeg]
  );

  const probeOmega = useMemo(
    () => frameDraggingOmega(Math.max(probeRadius, landmarks.eventHorizon + 0.05), spin),
    [probeRadius, landmarks.eventHorizon, spin]
  );
  const probeRedshift = useMemo(
    () => gravitationalRedshift(Math.max(probeRadius, landmarks.eventHorizon + 0.05), spin),
    [probeRadius, landmarks.eventHorizon, spin]
  );

  useEffect(() => {
    if (!snapshotGetterRef) return;
    snapshotGetterRef.current = () => ({
      module: 'blackhole',
      title: `Kerr a=${spin.toFixed(2)} ${particleType === 'massive' ? 'Massive Orbit' : 'Photon Probe'}`,
      parameters: {
        spin_a_M: spin,
        particleType,
        impact_or_Lz: probeImpactB,
        energy_E: particleType === 'massive' ? massiveEnergy : 1,
        inclination_deg: inclinationDeg,
      },
      metrics: {
        outcome: probeTrace.outcome,
        eventHorizon_M: Number(landmarks.eventHorizon.toFixed(3)),
        iscoPrograde_M: Number(landmarks.iscoPrograde.toFixed(3)),
        minRadius_M: Number(probeTrace.minRadius.toFixed(3)),
        precession_deg_per_orbit: Number(probeTrace.periapsisPrecessionDeg.toFixed(2)),
        radialOrbits: probeTrace.radialOrbitsCompleted,
      },
    });
  }, [
    snapshotGetterRef,
    spin,
    particleType,
    probeImpactB,
    massiveEnergy,
    inclinationDeg,
    probeTrace,
    landmarks,
  ]);

  // Animation loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setAnimProgress((prev) => (prev + dt * 0.24) % 1);
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // 1. Render Equatorial Kerr Geodesic Plane
  useEffect(() => {
    const canvas = geoCanvasRef.current;
    if (!canvas) return;
    canvas.width = Math.round(geoDims.width * geoDims.dpr);
    canvas.height = Math.round(geoDims.height * geoDims.dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rFov = 14.5; // M
    const cx = geoDims.width * 0.5;
    const cy = geoDims.height * 0.5;
    const scale = Math.min(geoDims.width, geoDims.height) / (2 * rFov);
    const toX = (x: number) => cx + x * scale;
    const toY = (y: number) => cy - y * scale;

    ctx.save();
    ctx.scale(geoDims.dpr, geoDims.dpr);

    // Deep space background
    const bgGrad = ctx.createRadialGradient(cx, cy, 8, cx, cy, geoDims.width * 0.65);
    bgGrad.addColorStop(0, '#09142b');
    bgGrad.addColorStop(0.55, '#040814');
    bgGrad.addColorStop(1, '#020409');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, geoDims.width, geoDims.height);

    // Coordinate rings every 4M
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.1)';
    ctx.lineWidth = 1;
    for (let rad = 4; rad <= 12; rad += 4) {
      ctx.beginPath();
      ctx.arc(cx, cy, rad * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Prograde ISCO ring
    ctx.strokeStyle = 'rgba(52, 211, 153, 0.45)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, landmarks.iscoPrograde * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Prograde & retrograde photon spheres
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.arc(cx, cy, landmarks.photonSpherePrograde * scale, 0, Math.PI * 2);
    ctx.stroke();

    if (spin > 0.05) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.arc(cx, cy, landmarks.photonSphereRetrograde * scale, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Ergosphere boundary (equatorial r_ergo = 2M)
    ctx.fillStyle = 'rgba(139, 92, 246, 0.14)';
    ctx.strokeStyle = 'rgba(167, 139, 250, 0.5)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, landmarks.ergosphereEq * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Frame-dragging swirl indicator inside ergosphere
    if (spin > 0.04) {
      const swirlPhase = animProgress * Math.PI * 2 * (0.4 + spin);
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
      ctx.lineWidth = 1.3;
      for (let k = 0; k < 4; k++) {
        const a0 = swirlPhase + (k * Math.PI) / 2;
        ctx.beginPath();
        ctx.arc(
          cx,
          cy,
          ((landmarks.eventHorizon + landmarks.ergosphereEq) * 0.5) * scale,
          a0,
          a0 + 0.55
        );
        ctx.stroke();
      }
    }

    // Event Horizon (r_+)
    ctx.fillStyle = '#000000';
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, landmarks.eventHorizon * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // Draw swept photon bundle
    if (showPhotonBundle) {
      for (const trace of bundle) {
        if (trace.points.length < 2) continue;
        ctx.strokeStyle =
          trace.outcome === 'captured'
            ? 'rgba(251, 113, 133, 0.42)'
            : 'rgba(56, 189, 248, 0.42)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(toX(trace.points[0].x), toY(trace.points[0].y));
        for (let i = 1; i < trace.points.length; i++) {
          ctx.lineTo(toX(trace.points[i].x), toY(trace.points[i].y));
        }
        ctx.stroke();

        // Animated photon pulse along each geodesic
        const idx = Math.min(
          trace.points.length - 1,
          Math.floor(animProgress * (trace.points.length - 1))
        );
        const pt = trace.points[idx];
        if (Math.hypot(pt.x, pt.y) < rFov * 1.15) {
          ctx.fillStyle = trace.outcome === 'captured' ? '#fb7185' : '#7dd3fc';
          ctx.beginPath();
          ctx.arc(toX(pt.x), toY(pt.y), 2.1, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    // Highlighted single probe geodesic
    if (probeTrace.points.length >= 2) {
      ctx.strokeStyle = particleType === 'massive' ? '#34d399' : '#fbbf24';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.moveTo(toX(probeTrace.points[0].x), toY(probeTrace.points[0].y));
      for (let i = 1; i < probeTrace.points.length; i++) {
        ctx.lineTo(toX(probeTrace.points[i].x), toY(probeTrace.points[i].y));
      }
      ctx.stroke();

      // Periapsis markers for massive rosette/zoom-whirl orbits
      if (probeTrace.periapsisPoints.length > 0) {
        ctx.fillStyle = '#f472b6';
        for (const peri of probeTrace.periapsisPoints) {
          ctx.beginPath();
          ctx.arc(toX(peri.x), toY(peri.y), 3.4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      const pIdx = Math.min(
        probeTrace.points.length - 1,
        Math.floor(animProgress * (probeTrace.points.length - 1))
      );
      const pPt = probeTrace.points[pIdx];
      ctx.fillStyle = particleType === 'massive' ? '#6ee7b7' : '#fef08a';
      ctx.beginPath();
      ctx.arc(toX(pPt.x), toY(pPt.y), 4.4, 0, Math.PI * 2);
      ctx.fill();
    }

    // Legend labels
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText(`r+=${landmarks.eventHorizon.toFixed(2)}M`, 10, 18);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText(`r_ph-=${landmarks.photonSpherePrograde.toFixed(2)}M`, 10, 34);
    ctx.fillStyle = '#34d399';
    ctx.fillText(`r_ISCO=${landmarks.iscoPrograde.toFixed(2)}M`, 10, 50);

    ctx.restore();
  }, [geoDims, landmarks, bundle, probeTrace, spin, animProgress, showPhotonBundle, particleType]);

  // 2. Render Relativistic Accretion Disk & Kerr Shadow
  useEffect(() => {
    const canvas = shadowCanvasRef.current;
    if (!canvas) return;
    canvas.width = Math.round(shadowDims.width * shadowDims.dpr);
    canvas.height = Math.round(shadowDims.height * shadowDims.dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const skyHalf = 13.5; // M
    const res = 220;
    if (!shadowOffscreenRef.current) {
      shadowOffscreenRef.current = document.createElement('canvas');
    }
    const off = shadowOffscreenRef.current;
    off.width = res;
    off.height = res;
    const offCtx = off.getContext('2d');
    if (!offCtx) return;

    const imgData = offCtx.createImageData(res, res);
    const data = imgData.data;

    const incRad = (inclinationDeg * Math.PI) / 180;
    const cosInc = Math.max(0.08, Math.cos(incRad));
    const swirlOffset = animProgress * Math.PI * 2;
    const shadowScaleApprox = 3 * Math.sqrt(3) * (1 - 0.08 * spin);

    for (let py = 0; py < res; py++) {
      const sy = skyHalf - ((2 * skyHalf) * py) / (res - 1);
      for (let px = 0; px < res; px++) {
        const sx = -skyHalf + ((2 * skyHalf) * px) / (res - 1);

        // Primary disk plane deprojection (inclined around horizontal axis)
        const diskY = sy / cosInc;
        const rDisk = Math.hypot(sx, diskY);
        let flux = accretionDiskIntensity(rDisk, sx, spin, inclinationDeg);

        // Spiral magnetohydrodynamic turbulence modulation
        if (flux > 0) {
          const phi = Math.atan2(diskY, sx);
          const spiral =
            0.84 +
            0.16 *
              Math.sin(3 * phi + 0.85 * rDisk - swirlOffset * (1 + 2 / Math.max(2, rDisk)));
          flux *= spiral;
        }

        // Lensed secondary photon-ring halo wrapping around the shadow boundary
        const rSky = Math.hypot(sx + 0.95 * spin * Math.sin(incRad), sy);
        const ringDist = Math.abs(rSky - shadowScaleApprox);
        const photonRing = Math.exp(-Math.pow(ringDist / 0.34, 2)) * (0.65 + 0.35 * (-sx / Math.max(1, rSky)));

        const totalFlux = Math.max(flux, Math.max(0, photonRing) * 0.9);
        const insideShadow = rSky < shadowScaleApprox * 0.96 && sy / cosInc < landmarks.iscoPrograde;

        let rCol = 3;
        let gCol = 5;
        let bCol = 12;

        if (!insideShadow || flux > 0.15) {
          const t = Math.min(1.5, Math.pow(totalFlux, 0.72));
          // Blackbody + Doppler shift: blue-white when boosted, amber-crimson when dimmed
          const boostShift = Math.max(0, Math.min(1, -sx / 10));
          rCol = Math.min(255, Math.round(4 + t * (235 + 20 * (1 - boostShift))));
          gCol = Math.min(255, Math.round(6 + t * (135 + 95 * boostShift)));
          bCol = Math.min(255, Math.round(14 + t * (45 + 190 * boostShift)));
        }

        const idx = (py * res + px) * 4;
        data[idx] = rCol;
        data[idx + 1] = gCol;
        data[idx + 2] = bCol;
        data[idx + 3] = 255;
      }
    }
    offCtx.putImageData(imgData, 0, 0);

    ctx.save();
    ctx.scale(shadowDims.dpr, shadowDims.dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, shadowDims.width, shadowDims.height);

    // Overlay exact Bardeen Kerr Shadow contour
    const toPxX = (alpha: number) =>
      ((alpha + skyHalf) / (2 * skyHalf)) * shadowDims.width;
    const toPxY = (beta: number) =>
      ((skyHalf - beta) / (2 * skyHalf)) * shadowDims.height;

    if (shadowContour.length > 2) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.88)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(toPxX(shadowContour[0].alpha), toPxY(shadowContour[0].beta));
      for (let i = 1; i < shadowContour.length; i++) {
        ctx.lineTo(toPxX(shadowContour[i].alpha), toPxY(shadowContour[i].beta));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.font = '11px ui-monospace, monospace';
    ctx.fillStyle = 'rgba(226, 232, 240, 0.85)';
    ctx.fillText(`Doppler Beaming (i=${inclinationDeg}°)`, 10, 18);
    ctx.fillStyle = '#7dd3fc';
    ctx.fillText('Cyan dashed: Exact Kerr Shadow', 10, 34);
    ctx.restore();
  }, [shadowDims, spin, inclinationDeg, animProgress, landmarks.iscoPrograde, shadowContour]);

  const handleExportCSV = () => {
    exportCSV(
      'kerr-geodesic-telemetry.csv',
      ['lambda', 't_M', 'r_M', 'phi_rad', 'x_M', 'y_M', 'dr_dlambda'],
      probeTrace.points.map((pt) => [
        pt.lambda.toFixed(4),
        pt.t.toFixed(4),
        pt.r.toFixed(5),
        pt.phi.toFixed(5),
        pt.x.toFixed(5),
        pt.y.toFixed(5),
        pt.dr.toFixed(5),
      ])
    );
  };

  const handleExportJSON = () => {
    exportJSON('kerr-black-hole-telemetry.json', {
      spin,
      landmarks,
      probeRadius,
      frameDraggingOmega: probeOmega,
      gravitationalRedshift: probeRedshift,
      probeGeodesic: {
        impactParameter: probeTrace.impactParameter,
        particleType: probeTrace.particleType,
        outcome: probeTrace.outcome,
        minRadius: probeTrace.minRadius,
        deflectionAngleRad: probeTrace.deflectionAngleRad,
        sampleCount: probeTrace.points.length,
      },
    });
  };

  return (
    <div className="module-grid">
      {/* Left: Dual Canvases */}
      <div className="controls-stack">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <CircleDot size={17} color="#fbbf24" />
                Equatorial Kerr Geodesics & Shadow
              </h2>
              <p className="card-subtitle">
                RK4 photon bundle capture vs deflection & relativistic Doppler-beamed accretion disk.
              </p>
            </div>
            <div className="toolbar">
              <button
                className="btn btn-primary"
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                className="btn"
                type="button"
                onClick={() => {
                  setSpin(0.85);
                  setProbeImpactB(5.25);
                  setParticleType('photon');
                  setMassiveEnergy(0.966);
                  setShowPhotonBundle(true);
                  setInclinationDeg(78);
                  setProbeRadius(3.2);
                  setAnimProgress(0.65);
                }}
              >
                <RotateCcw size={14} />
                Reset
              </button>
              <button
                className="btn"
                type="button"
                onClick={() => exportCanvasPNG(geoCanvasRef.current, 'kerr-geodesics.png')}
              >
                <Download size={14} />
                PNG (RK4)
              </button>
              <button
                className="btn"
                type="button"
                onClick={() => exportCanvasPNG(shadowCanvasRef.current, 'kerr-shadow-disk.png')}
              >
                <Download size={14} />
                PNG (Disk)
              </button>
            </div>
          </div>

          <div className="dual-canvas-grid">
            <div className="canvas-frame" ref={geoWrapRef}>
              <canvas ref={geoCanvasRef} />
              <div className="canvas-hint">
                Amber: Probe ray • Rose: Captured • Cyan: Escaped
              </div>
            </div>

            <div className="canvas-frame" ref={shadowWrapRef}>
              <canvas ref={shadowCanvasRef} />
              <div className="canvas-hint">
                Left: Blueshifted approaching plasma • Right: Redshifted
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right: Controls & Relativistic Landmarks */}
      <div className="controls-stack">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Spacetime & Geodesic Controls</h3>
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
              <div className="control-label">
                <span>Dimensionless Kerr Spin a/M</span>
                <span className="control-value">{spin.toFixed(3)}</span>
              </div>
              <input
                type="range"
                min={0}
                max={0.998}
                step={0.002}
                value={spin}
                onChange={(e) => setSpin(parseFloat(e.target.value))}
              />
              <div className="toolbar">
                <button className="btn btn-chip" type="button" onClick={() => setSpin(0)}>
                  Schwarzschild (0)
                </button>
                <button className="btn btn-chip" type="button" onClick={() => setSpin(0.7)}>
                  Moderate (0.7)
                </button>
                <button className="btn btn-chip" type="button" onClick={() => setSpin(0.998)}>
                  Near-Extremal (0.998)
                </button>
              </div>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Probe Particle Type</span>
              </div>
              <div className="toolbar">
                <button
                  type="button"
                  className={`btn btn-chip ${particleType === 'photon' ? 'active' : ''}`}
                  onClick={() => {
                    setParticleType('photon');
                    setProbeImpactB(5.25);
                  }}
                >
                  Photon (Null δ=0)
                </button>
                <button
                  type="button"
                  className={`btn btn-chip ${particleType === 'massive' ? 'active' : ''}`}
                  onClick={() => {
                    setParticleType('massive');
                    setSpin(0);
                    setMassiveEnergy(0.966);
                    setProbeImpactB(3.92);
                  }}
                >
                  Massive Particle (Timelike δ=1)
                </button>
              </div>
              {particleType === 'massive' && (
                <div className="toolbar" style={{ marginTop: 4 }}>
                  <button
                    type="button"
                    className="btn btn-chip"
                    onClick={() => {
                      setSpin(0);
                      setMassiveEnergy(0.966);
                      setProbeImpactB(3.92);
                    }}
                  >
                    Preset: Precessing Rosette
                  </button>
                  <button
                    type="button"
                    className="btn btn-chip"
                    onClick={() => {
                      setSpin(0.75);
                      setMassiveEnergy(0.962);
                      setProbeImpactB(3.04);
                    }}
                  >
                    Preset: Kerr Zoom-Whirl
                  </button>
                  <button
                    type="button"
                    className="btn btn-chip"
                    onClick={() => {
                      setSpin(0);
                      setMassiveEnergy(0.972);
                      setProbeImpactB(3.35);
                    }}
                  >
                    Preset: Plunge Capture
                  </button>
                </div>
              )}
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>
                  {particleType === 'photon'
                    ? 'Probe Impact Parameter b / M (+prograde, −retrograde)'
                    : 'Angular Momentum Lz / M'}
                </span>
                <span className="control-value">{probeImpactB.toFixed(2)} M</span>
              </div>
              <input
                type="range"
                min={-10}
                max={10}
                step={particleType === 'massive' ? 0.02 : 0.05}
                value={probeImpactB}
                onChange={(e) => setProbeImpactB(parseFloat(e.target.value))}
              />
            </div>

            {particleType === 'massive' && (
              <div className="control-group">
                <div className="control-label">
                  <span>Particle Specific Energy E</span>
                  <span className="control-value">{massiveEnergy.toFixed(3)}</span>
                </div>
                <input
                  type="range"
                  min={0.90}
                  max={1.15}
                  step={0.002}
                  value={massiveEnergy}
                  onChange={(e) => setMassiveEnergy(parseFloat(e.target.value))}
                />
              </div>
            )}

            <div className="toggle-row">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={showPhotonBundle}
                  onChange={(e) => setShowPhotonBundle(e.target.checked)}
                />
                Show Photon Ray Bundle
              </label>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Photon Beam Count / Observer Inclination</span>
                <span className="control-value">
                  {bundleCount} rays | {inclinationDeg}°
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="range"
                  min={7}
                  max={31}
                  step={2}
                  value={bundleCount}
                  onChange={(e) => setBundleCount(parseInt(e.target.value, 10))}
                />
                <input
                  type="range"
                  min={15}
                  max={86}
                  step={1}
                  value={inclinationDeg}
                  onChange={(e) => setInclinationDeg(parseInt(e.target.value, 10))}
                />
              </div>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Telemetry Probe Radius r / M</span>
                <span className="control-value">{probeRadius.toFixed(2)} M</span>
              </div>
              <input
                type="range"
                min={Number((landmarks.eventHorizon + 0.08).toFixed(2))}
                max={12}
                step={0.05}
                value={Math.max(probeRadius, landmarks.eventHorizon + 0.08)}
                onChange={(e) => setProbeRadius(parseFloat(e.target.value))}
              />
            </div>
          </div>
        </div>

        {/* Exact Relativistic Landmarks */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Relativistic Landmarks & Probe Telemetry</h3>
            <span
              className={`badge ${
                probeTrace.outcome === 'captured' ? 'badge-fail' : 'badge-pass'
              }`}
            >
              Probe: {probeTrace.outcome.toUpperCase()}
            </span>
          </div>

          <div className="stats-grid">
            <div className="stat-box">
              <div className="stat-label">Event Horizon r+</div>
              <div className="stat-val tabular-nums">{landmarks.eventHorizon.toFixed(3)} M</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Prograde ISCO</div>
              <div className="stat-val tabular-nums">{landmarks.iscoPrograde.toFixed(3)} M</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Prograde Photon r_ph−</div>
              <div className="stat-val tabular-nums">
                {landmarks.photonSpherePrograde.toFixed(3)} M
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Retrograde r_ph+</div>
              <div className="stat-val tabular-nums">
                {landmarks.photonSphereRetrograde.toFixed(3)} M
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Frame Dragging ω(r)</div>
              <div className="stat-val tabular-nums">{probeOmega.toFixed(4)} /M</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Redshift 1+z (ZAMO)</div>
              <div className="stat-val tabular-nums">{probeRedshift.zamoFactor.toFixed(3)}</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Probe r_min / r_apo</div>
              <div className="stat-val tabular-nums">
                {probeTrace.minRadius.toFixed(2)} / {probeTrace.apoapsisRadius.toFixed(1)} M
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">
                {particleType === 'massive' ? 'Precession Δφ / Orbit' : 'Deflection Δφ'}
              </div>
              <div className="stat-val tabular-nums" style={{ color: '#34d399' }}>
                {particleType === 'massive'
                  ? probeTrace.radialOrbitsCompleted > 0
                    ? `+${probeTrace.periapsisPrecessionDeg.toFixed(1)}° (${probeTrace.radialOrbitsCompleted} orb)`
                    : 'N/A (unbound)'
                  : `${((probeTrace.deflectionAngleRad * 180) / Math.PI).toFixed(1)}°`}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
