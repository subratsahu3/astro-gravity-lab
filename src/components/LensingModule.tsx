import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  analyzeLensing,
  computeFermatContours,
  DEFAULT_LENS_PARAMS,
  LensParams,
  LensProfile,
  rayTrace,
  sersicBrightness,
} from '../physics/lensing';
import { exportCanvasPNG, exportCSV, exportJSON } from '../utils/export';
import { SnapshotDraft } from '../utils/notebook';
import { useCanvasDPR } from '../utils/useCanvasDPR';

const FOV_HALF = 2.6; // arcsec half-width

interface LensingModuleProps {
  snapshotGetterRef?: React.MutableRefObject<(() => SnapshotDraft) | null>;
}

export const LensingModule: React.FC<LensingModuleProps> = ({ snapshotGetterRef }) => {
  const [params, setParams] = useState<LensParams>(DEFAULT_LENS_PARAMS);
  const [isPlaying, setIsPlaying] = useState(false);
  const [showCriticals, setShowCriticals] = useState(true);
  const [showCaustics, setShowCaustics] = useState(true);
  const [showImageMarkers, setShowImageMarkers] = useState(true);
  const [showSourcePlane, setShowSourcePlane] = useState(true);
  const [showFermatContours, setShowFermatContours] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const offscreenRef = useRef<HTMLCanvasElement | null>(null);
  const isDraggingRef = useRef(false);
  const phaseRef = useRef(0);

  const dims = useCanvasDPR(containerRef, 1.0);

  const summary = useMemo(() => analyzeLensing(params, FOV_HALF), [params]);
  const fermatContours = useMemo(
    () =>
      showFermatContours
        ? computeFermatContours(params, summary.images, FOV_HALF, 72)
        : [],
    [showFermatContours, params, summary.images]
  );

  useEffect(() => {
    if (!snapshotGetterRef) return;
    snapshotGetterRef.current = () => ({
      module: 'lensing',
      title: `${params.profile.toUpperCase()} Lens (θE=${params.thetaE.toFixed(2)}")`,
      parameters: {
        profile: params.profile,
        thetaE_arcsec: params.thetaE,
        betaX_arcsec: params.betaX,
        betaY_arcsec: params.betaY,
        ellipticity: params.ellipticity,
        shear: params.shear,
        nfwScaleTheta_arcsec: params.nfwScaleTheta ?? 0.85,
      },
      metrics: {
        imagesSolved: summary.images.length,
        totalMagnification: Number(summary.totalMagnification.toFixed(3)),
        isEinsteinRing: summary.isEinsteinRing ? 'Yes' : 'No',
        nfwKappaS: summary.nfwKappaS !== undefined ? Number(summary.nfwKappaS.toFixed(3)) : 'N/A',
      },
    });
  }, [snapshotGetterRef, params, summary]);

  // Animation loop: orbits source around caustic when playing
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - lastTs) / 1000);
      lastTs = now;
      phaseRef.current += dt * 0.75;
      const t = phaseRef.current;
      // Lissajous sweep passing near caustics and origin
      const rx = 0.55 * Math.cos(t) * Math.cos(0.35 * t);
      const ry = 0.55 * Math.sin(t);
      setParams((prev) => ({
        ...prev,
        betaX: Number(rx.toFixed(3)),
        betaY: Number(ry.toFixed(3)),
      }));
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // Render ray-traced lens plane + critical/caustic vector overlays
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = Math.round(dims.width * dims.dpr);
    canvas.height = Math.round(dims.height * dims.dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rayRes = 240;
    if (!offscreenRef.current) {
      offscreenRef.current = document.createElement('canvas');
    }
    const off = offscreenRef.current;
    off.width = rayRes;
    off.height = rayRes;
    const offCtx = off.getContext('2d');
    if (!offCtx) return;

    const imgData = offCtx.createImageData(rayRes, rayRes);
    const data = imgData.data;

    for (let py = 0; py < rayRes; py++) {
      const thetaY = FOV_HALF - ((2 * FOV_HALF) * py) / (rayRes - 1);
      for (let px = 0; px < rayRes; px++) {
        const thetaX = -FOV_HALF + ((2 * FOV_HALF) * px) / (rayRes - 1);
        const beta = rayTrace(thetaX, thetaY, params);
        const sb = sersicBrightness(beta.x, beta.y, params);

        // Foreground lens galaxy light (subtle amber core)
        const rLens = Math.hypot(thetaX, thetaY);
        const lensCore =
          params.profile === 'point'
            ? Math.exp(-rLens * 14) * 0.65
            : Math.exp(-rLens / (0.28 * params.thetaE)) * 0.42;

        // Unlensed source ghost if enabled
        let srcGhost = 0;
        if (showSourcePlane) {
          const rSrc = Math.hypot(thetaX - params.betaX, thetaY - params.betaY);
          srcGhost = Math.exp(-Math.pow(rSrc / Math.max(0.05, params.sourceRadius * 0.7), 2)) * 0.16;
        }

        // Map surface brightness to luminous sky colors
        const lensedIntensity = Math.pow(sb, 0.68);
        const r = Math.min(255, Math.round(6 + lensedIntensity * 145 + lensCore * 255 + srcGhost * 250));
        const g = Math.min(255, Math.round(10 + lensedIntensity * 228 + lensCore * 185 + srcGhost * 140));
        const b = Math.min(255, Math.round(22 + lensedIntensity * 255 + lensCore * 90 + srcGhost * 80));

        const idx = (py * rayRes + px) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = 255;
      }
    }
    offCtx.putImageData(imgData, 0, 0);

    ctx.save();
    ctx.scale(dims.dpr, dims.dpr);
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, 0, 0, dims.width, dims.height);

    const toPxX = (ax: number) => ((ax + FOV_HALF) / (2 * FOV_HALF)) * dims.width;
    const toPxY = (ay: number) => ((FOV_HALF - ay) / (2 * FOV_HALF)) * dims.height;

    // Subtle astrometric grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let tick = -2; tick <= 2; tick++) {
      const gx = toPxX(tick);
      const gy = toPxY(tick);
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, dims.height);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(dims.width, gy);
      ctx.stroke();
    }

    // Fermat Potential tau(theta) iso-contours
    if (showFermatContours && fermatContours.length > 0) {
      for (const contour of fermatContours) {
        ctx.strokeStyle = contour.isCriticalLevel
          ? 'rgba(232, 121, 249, 0.72)'
          : 'rgba(148, 163, 184, 0.28)';
        ctx.lineWidth = contour.isCriticalLevel ? 1.4 : 0.9;
        for (const seg of contour.segments) {
          if (seg.length < 2) continue;
          ctx.beginPath();
          ctx.moveTo(toPxX(seg[0].x), toPxY(seg[0].y));
          ctx.lineTo(toPxX(seg[1].x), toPxY(seg[1].y));
          ctx.stroke();
        }
      }
    }

    // Critical curves (det A = 0)
    if (showCriticals) {
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.85)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([5, 4]);
      for (const seg of summary.criticalCurves) {
        if (seg.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(toPxX(seg[0].x), toPxY(seg[0].y));
        for (let i = 1; i < seg.length; i++) {
          ctx.lineTo(toPxX(seg[i].x), toPxY(seg[i].y));
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    // Caustics in source plane
    if (showCaustics) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.85)';
      ctx.fillStyle = 'rgba(251, 191, 36, 0.9)';
      ctx.lineWidth = 1.5;
      for (const seg of summary.caustics) {
        if (seg.length === 1) {
          ctx.beginPath();
          ctx.arc(toPxX(seg[0].x), toPxY(seg[0].y), 3.5, 0, Math.PI * 2);
          ctx.fill();
        } else if (seg.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(toPxX(seg[0].x), toPxY(seg[0].y));
          for (let i = 1; i < seg.length; i++) {
            ctx.lineTo(toPxX(seg[i].x), toPxY(seg[i].y));
          }
          ctx.stroke();
        }
      }
    }

    // Image position & parity markers
    if (showImageMarkers && !summary.isEinsteinRing) {
      summary.images.forEach((img, idx) => {
        const ix = toPxX(img.x);
        const iy = toPxY(img.y);
        const color = img.parity > 0 ? '#34d399' : '#fb7185';
        ctx.strokeStyle = color;
        ctx.fillStyle = color;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(ix, iy, 6, 0, Math.PI * 2);
        ctx.stroke();

        ctx.font = '600 11px ui-monospace, monospace';
        ctx.fillText(
          `I${idx + 1}(${img.parity > 0 ? '+' : '−'})`,
          ix + 9,
          iy - 6
        );
      });
    }

    // Interactive Source Position Handle (betaX, betaY)
    const sx = toPxX(params.betaX);
    const sy = toPxY(params.betaY);
    ctx.strokeStyle = '#f472b6';
    ctx.fillStyle = '#f472b6';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(sx, sy, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(sx - 11, sy);
    ctx.lineTo(sx + 11, sy);
    ctx.moveTo(sx, sy - 11);
    ctx.lineTo(sx, sy + 11);
    ctx.stroke();
    ctx.font = '700 11px ui-monospace, monospace';
    ctx.fillText('Source β', sx + 10, sy + 13);

    // Scale legend
    ctx.fillStyle = 'rgba(226, 232, 240, 0.78)';
    ctx.font = '11px ui-monospace, monospace';
    ctx.fillText(`FOV: ±${FOV_HALF.toFixed(1)}"`, 10, 18);
    ctx.restore();
  }, [dims, params, summary, fermatContours, showCriticals, showCaustics, showImageMarkers, showSourcePlane, showFermatContours]);

  // Pointer dragging on sky canvas to move source (betaX, betaY)
  const updateSourceFromPointer = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (clientX - rect.left) / rect.width;
    const ny = (clientY - rect.top) / rect.height;
    const bx = Math.max(-2.3, Math.min(2.3, -FOV_HALF + nx * 2 * FOV_HALF));
    const by = Math.max(-2.3, Math.min(2.3, FOV_HALF - ny * 2 * FOV_HALF));
    setParams((prev) => ({
      ...prev,
      betaX: Number(bx.toFixed(3)),
      betaY: Number(by.toFixed(3)),
    }));
  };

  const handlePreset = (kind: 'ring' | 'cross' | 'arc' | 'nfw') => {
    setIsPlaying(false);
    if (kind === 'ring') {
      setParams({
        ...DEFAULT_LENS_PARAMS,
        profile: 'point',
        thetaE: 1.3,
        betaX: 0,
        betaY: 0,
        sourceRadius: 0.14,
      });
    } else if (kind === 'cross') {
      setParams({
        ...DEFAULT_LENS_PARAMS,
        profile: 'elliptical',
        thetaE: 1.35,
        betaX: 0.03,
        betaY: 0.02,
        ellipticity: 0.3,
        shear: 0.09,
        shearAngleDeg: 18,
        sourceRadius: 0.11,
      });
    } else if (kind === 'nfw') {
      setShowFermatContours(true);
      setParams({
        ...DEFAULT_LENS_PARAMS,
        profile: 'nfw',
        thetaE: 1.35,
        nfwScaleTheta: 0.85,
        betaX: 0.12,
        betaY: 0.04,
        sourceRadius: 0.11,
      });
    } else {
      setParams({
        ...DEFAULT_LENS_PARAMS,
        profile: 'elliptical',
        thetaE: 1.4,
        betaX: 0.28,
        betaY: 0.06,
        ellipticity: 0.38,
        shear: 0.12,
        shearAngleDeg: 0,
        sourceRadius: 0.16,
      });
    }
  };

  const handleExportCSV = () => {
    exportCSV(
      'gravitational-lensing-telemetry.csv',
      ['image_index', 'theta_x_arcsec', 'theta_y_arcsec', 'radius_arcsec', 'magnification_mu', 'parity'],
      summary.images.map((im, i) => [
        i + 1,
        im.x.toFixed(5),
        im.y.toFixed(5),
        im.r.toFixed(5),
        im.mu.toFixed(4),
        im.parity > 0 ? '+1' : '-1',
      ])
    );
  };

  const handleExportJSON = () => {
    exportJSON('gravitational-lensing-telemetry.json', {
      params,
      totalMagnification: summary.totalMagnification,
      isEinsteinRing: summary.isEinsteinRing,
      images: summary.images,
    });
  };

  return (
    <div className="module-grid">
      {/* Left: Interactive Sky Canvas */}
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">
              <Sparkles size={17} color="#38bdf8" />
              Backward Ray-Tracing Sky Plane
            </h2>
            <p className="card-subtitle">
              Drag the pink source crosshair (βx, βy) directly on the sky to deform rings, arcs, and quads.
            </p>
          </div>
          <div className="toolbar">
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => setIsPlaying((p) => !p)}
            >
              {isPlaying ? <Pause size={14} /> : <Play size={14} />}
              {isPlaying ? 'Pause' : 'Orbit Source'}
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => {
                setIsPlaying(false);
                setParams(DEFAULT_LENS_PARAMS);
              }}
            >
              <RotateCcw size={14} />
              Reset
            </button>
            <button
              className="btn"
              type="button"
              onClick={() => exportCanvasPNG(canvasRef.current, 'gravitational-lensing.png')}
            >
              <Download size={14} />
              PNG
            </button>
          </div>
        </div>

        <div className="toolbar" style={{ marginBottom: 10 }}>
          <button
            className="btn btn-chip"
            type="button"
            onClick={() => handlePreset('ring')}
          >
            Preset: Einstein Ring
          </button>
          <button
            className="btn btn-chip"
            type="button"
            onClick={() => handlePreset('cross')}
          >
            Preset: Einstein Cross
          </button>
          <button
            className="btn btn-chip"
            type="button"
            onClick={() => handlePreset('arc')}
          >
            Preset: Giant Tangential Arc
          </button>
          <button
            className="btn btn-chip"
            type="button"
            onClick={() => handlePreset('nfw')}
          >
            Preset: NFW DM Halo + Fermat
          </button>
        </div>

        <div className="canvas-frame" ref={containerRef}>
          <canvas
            ref={canvasRef}
            style={{ cursor: 'crosshair', touchAction: 'none' }}
            onPointerDown={(e) => {
              isDraggingRef.current = true;
              setIsPlaying(false);
              e.currentTarget.setPointerCapture(e.pointerId);
              updateSourceFromPointer(e.clientX, e.clientY);
            }}
            onPointerMove={(e) => {
              if (!isDraggingRef.current) return;
              updateSourceFromPointer(e.clientX, e.clientY);
            }}
            onPointerUp={() => {
              isDraggingRef.current = false;
            }}
          />
          <div className="canvas-hint">
            Cyan dashed: Critical Curves (det A = 0) • Amber: Caustics • Drag pink β crosshair
          </div>
        </div>
      </div>

      {/* Right: Parameters & Telemetry */}
      <div className="controls-stack">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Lens Mass & Source Parameters</h3>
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
              <label className="control-label" htmlFor="lens-profile">
                <span>Deflector Mass Profile</span>
              </label>
              <select
                id="lens-profile"
                className="select-input"
                value={params.profile}
                onChange={(e) =>
                  setParams((prev) => ({
                    ...prev,
                    profile: e.target.value as LensProfile,
                  }))
                }
              >
                <option value="point">Point Mass (Schwarzschild)</option>
                <option value="sis">Singular Isothermal Sphere (SIS)</option>
                <option value="elliptical">Elliptical SIE + Quadrupole Shear</option>
                <option value="nfw">NFW Dark Matter Halo</option>
              </select>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Einstein Radius θE</span>
                <span className="control-value">{params.thetaE.toFixed(2)}&Prime;</span>
              </div>
              <input
                type="range"
                min={0.35}
                max={2.1}
                step={0.05}
                value={params.thetaE}
                onChange={(e) =>
                  setParams((p) => ({ ...p, thetaE: parseFloat(e.target.value) }))
                }
              />
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Source Position (βx, βy)</span>
                <span className="control-value">
                  ({params.betaX.toFixed(2)}&Prime;, {params.betaY.toFixed(2)}&Prime;)
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="range"
                  min={-1.8}
                  max={1.8}
                  step={0.01}
                  value={params.betaX}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, betaX: parseFloat(e.target.value) }))
                  }
                />
                <input
                  type="range"
                  min={-1.8}
                  max={1.8}
                  step={0.01}
                  value={params.betaY}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, betaY: parseFloat(e.target.value) }))
                  }
                />
              </div>
            </div>

            {params.profile === 'nfw' && (
              <div className="control-group">
                <div className="control-label">
                  <span>NFW Scale Radius θ_s (κ_s = {(summary.nfwKappaS ?? 0).toFixed(3)})</span>
                  <span className="control-value">{(params.nfwScaleTheta ?? 0.85).toFixed(2)}&Prime;</span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={2.2}
                  step={0.05}
                  value={params.nfwScaleTheta ?? 0.85}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, nfwScaleTheta: parseFloat(e.target.value) }))
                  }
                />
              </div>
            )}

            {params.profile === 'elliptical' && (
              <>
                <div className="control-group">
                  <div className="control-label">
                    <span>Lens Ellipticity ε (q = {(1 - params.ellipticity).toFixed(2)})</span>
                    <span className="control-value">{params.ellipticity.toFixed(2)}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={0.58}
                    step={0.02}
                    value={params.ellipticity}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, ellipticity: parseFloat(e.target.value) }))
                    }
                  />
                </div>

                <div className="control-group">
                  <div className="control-label">
                    <span>External Shear γ / Angle</span>
                    <span className="control-value">
                      γ={params.shear.toFixed(2)} @ {params.shearAngleDeg}°
                    </span>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <input
                      type="range"
                      min={0}
                      max={0.32}
                      step={0.01}
                      value={params.shear}
                      onChange={(e) =>
                        setParams((p) => ({ ...p, shear: parseFloat(e.target.value) }))
                      }
                    />
                    <input
                      type="range"
                      min={-90}
                      max={90}
                      step={5}
                      value={params.shearAngleDeg}
                      onChange={(e) =>
                        setParams((p) => ({
                          ...p,
                          shearAngleDeg: parseFloat(e.target.value),
                        }))
                      }
                    />
                  </div>
                </div>
              </>
            )}

            <div className="control-group">
              <div className="control-label">
                <span>Source Radius / Sérsic Index n</span>
                <span className="control-value">
                  r={params.sourceRadius.toFixed(2)}&Prime; | n={params.sersicN.toFixed(1)}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="range"
                  min={0.05}
                  max={0.42}
                  step={0.01}
                  value={params.sourceRadius}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, sourceRadius: parseFloat(e.target.value) }))
                  }
                />
                <input
                  type="range"
                  min={0.5}
                  max={4.0}
                  step={0.1}
                  value={params.sersicN}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, sersicN: parseFloat(e.target.value) }))
                  }
                />
              </div>
            </div>

            <div className="toggle-row">
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={showCriticals}
                  onChange={(e) => setShowCriticals(e.target.checked)}
                />
                Critical Curves
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={showCaustics}
                  onChange={(e) => setShowCaustics(e.target.checked)}
                />
                Caustics
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={showImageMarkers}
                  onChange={(e) => setShowImageMarkers(e.target.checked)}
                />
                Image Markers
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={showSourcePlane}
                  onChange={(e) => setShowSourcePlane(e.target.checked)}
                />
                Unlensed Ghost
              </label>
              <label className="toggle-label">
                <input
                  type="checkbox"
                  checked={showFermatContours}
                  onChange={(e) => setShowFermatContours(e.target.checked)}
                />
                Fermat τ(θ) Contours
              </label>
            </div>
          </div>
        </div>

        {/* Magnification & Image Readout */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Lensed Images & Magnification</h3>
            {summary.isEinsteinRing ? (
              <span className="badge badge-info">Exact Einstein Ring</span>
            ) : (
              <span className="badge badge-pass">{summary.images.length} Images Solved</span>
            )}
          </div>

          <div className="stats-grid" style={{ marginBottom: 12 }}>
            <div className="stat-box">
              <div className="stat-label">Total Mag μ_tot</div>
              <div className="stat-val tabular-nums">
                {summary.isEinsteinRing
                  ? 'Ring (≫100×)'
                  : `${summary.totalMagnification.toFixed(2)}×`}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Source Offset |β|</div>
              <div className="stat-val tabular-nums">
                {Math.hypot(params.betaX, params.betaY).toFixed(3)}&Prime;
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Einstein Radius</div>
              <div className="stat-val tabular-nums">{params.thetaE.toFixed(2)}&Prime;</div>
            </div>
          </div>

          <div className="data-table-wrap">
            <table className="data-table tabular-nums">
              <thead>
                <tr>
                  <th>Img</th>
                  <th>Position (θx, θy)</th>
                  <th>|θ|</th>
                  <th>Mag μ</th>
                  <th>Parity</th>
                </tr>
              </thead>
              <tbody>
                {summary.images.map((im, i) => (
                  <tr key={i}>
                    <td className="mono">I{i + 1}</td>
                    <td className="mono">
                      ({im.x.toFixed(3)}, {im.y.toFixed(3)})
                    </td>
                    <td className="mono">{im.r.toFixed(3)}&Prime;</td>
                    <td className="mono">{im.mu.toFixed(2)}×</td>
                    <td>
                      <span
                        className={`badge ${im.parity > 0 ? 'badge-pass' : 'badge-fail'}`}
                      >
                        {im.extremumType === 'max'
                          ? '+1 (Max)'
                          : im.parity > 0
                            ? '+1 (Min)'
                            : '−1 (Saddle)'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
