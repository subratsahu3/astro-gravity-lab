import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Download,
  FileSpreadsheet,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Volume2,
} from 'lucide-react';
import {
  BINARY_PRESETS,
  BinaryInspiralParams,
  BinaryPresetId,
  DEFAULT_GW_PARAMS,
  simulateBinaryInspiral,
} from '../physics/gravitationalWaves';
import { exportCanvasPNG, exportCSV, exportJSON } from '../utils/export';
import { SnapshotDraft } from '../utils/notebook';
import { useCanvasDPR } from '../utils/useCanvasDPR';

interface GravitationalWavesModuleProps {
  snapshotGetterRef?: React.MutableRefObject<(() => SnapshotDraft) | null>;
}

/**
 * Maps normalized spectrogram intensity u in [0, 1] to an inferno-inspired
 * astrophysics colormap (deep obsidian -> violet -> amber -> luminous cyan/white).
 */
function spectrogramColor(u: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, u));
  if (t < 0.25) {
    const s = t / 0.25;
    return [Math.round(4 + s * 38), Math.round(7 + s * 10), Math.round(18 + s * 74)];
  }
  if (t < 0.55) {
    const s = (t - 0.25) / 0.3;
    return [Math.round(42 + s * 165), Math.round(17 + s * 55), Math.round(92 + s * 18)];
  }
  if (t < 0.82) {
    const s = (t - 0.55) / 0.27;
    return [Math.round(207 + s * 46), Math.round(72 + s * 125), Math.round(110 - s * 55)];
  }
  const s = (t - 0.82) / 0.18;
  return [Math.round(253 + s * 2), Math.round(197 + s * 56), Math.round(55 + s * 185)];
}

export const GravitationalWavesModule: React.FC<GravitationalWavesModuleProps> = ({
  snapshotGetterRef,
}) => {
  const [params, setParams] = useState<BinaryInspiralParams>(DEFAULT_GW_PARAMS);
  const [presetId, setPresetId] = useState<BinaryPresetId>('gw150914');
  const [showGrGhost, setShowGrGhost] = useState(true);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadFrac, setPlayheadFrac] = useState(1.0);
  const [audioStatus, setAudioStatus] = useState<string | null>(null);

  const waveWrapRef = useRef<HTMLDivElement | null>(null);
  const specWrapRef = useRef<HTMLDivElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const specOffscreenRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);

  const waveDims = useCanvasDPR(waveWrapRef, 1.85);
  const specDims = useCanvasDPR(specWrapRef, 1.85);

  const result = useMemo(() => simulateBinaryInspiral(params, 640), [params]);

  // Register live snapshot getter for Lab Notebook
  useEffect(() => {
    if (!snapshotGetterRef) return;
    snapshotGetterRef.current = () => ({
      module: 'gravitationalwaves',
      title: `${params.m1.toFixed(1)} + ${params.m2.toFixed(1)} M☉ Binary Inspiral`,
      parameters: {
        m1_Msun: params.m1,
        m2_Msun: params.m2,
        distance_Mpc: params.distanceMpc,
        inclination_deg: params.inclinationDeg,
        dipole_radiation: params.dipoleEnabled,
        dipole_strength: params.dipoleEnabled ? params.dipoleStrength : 0,
        massive_graviton: params.massiveGravitonEnabled,
        graviton_lambda_km: params.massiveGravitonEnabled ? params.gravitonComptonKm : '∞',
      },
      metrics: {
        chirpMass_Msun: Number(result.chirpMassMsun.toFixed(3)),
        f_ISCO_Hz: Number(result.fIscoHz.toFixed(2)),
        peakStrain: Number(result.peakStrain.toExponential(3)),
        inspiralDuration_s: Number(result.durationSec.toFixed(4)),
        maxPhaseShift_rad: Number(result.maxPhaseShiftRad.toFixed(3)),
        gravitonMass_eV: result.gravitonMassEv,
      },
    });
  }, [snapshotGetterRef, params, result]);

  // Cleanup AudioContext on unmount
  useEffect(() => {
    return () => {
      try {
        if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
          void audioCtxRef.current.close();
        }
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

  // Playback cursor sweep
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setPlayheadFrac((prev) => {
        const next = prev + dt * 0.42;
        if (next >= 1) return 0.02;
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying]);

  // 1. Render Strain Waveforms h_+(t), h_x(t) & Instantaneous f(t)
  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    canvas.width = Math.round(waveDims.width * waveDims.dpr);
    canvas.height = Math.round(waveDims.height * waveDims.dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = waveDims.width;
    const h = waveDims.height;
    const padL = 54;
    const padR = 16;
    const padT = 24;
    const padB = 34;
    const plotW = Math.max(100, w - padL - padR);
    const plotH = Math.max(80, h - padT - padB);

    const samples = result.samples;
    const tEnd = samples[samples.length - 1]?.t ?? 1;
    const maxAmp = Math.max(1e-24, result.peakStrain * 1.12);

    const toX = (t: number) => padL + (t / Math.max(1e-6, tEnd)) * plotW;
    const toY = (strain: number) => padT + plotH * 0.5 - (strain / maxAmp) * (plotH * 0.44);

    ctx.save();
    ctx.scale(waveDims.dpr, waveDims.dpr);

    ctx.fillStyle = '#040812';
    ctx.fillRect(0, 0, w, h);

    // Gridlines
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.12)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const gy = padT + (plotH * i) / 4;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(w - padR, gy);
      ctx.stroke();
    }
    for (let i = 0; i <= 5; i++) {
      const gx = padL + (plotW * i) / 5;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();
    }

    // ISCO merger marker
    const iscoX = toX(result.tIscoSec);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.45)';
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(iscoX, padT);
    ctx.lineTo(iscoX, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);

    const activeLimit = Math.max(
      2,
      Math.round(playheadFrac * (samples.length - 1))
    );

    // Optional GR reference h_+ ghost when modified gravity is enabled
    const isModified = params.dipoleEnabled || params.massiveGravitonEnabled;
    if (showGrGhost && isModified) {
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.48)';
      ctx.lineWidth = 1.3;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.moveTo(toX(samples[0].t), toY(samples[0].hPlusGr));
      for (let i = 1; i <= activeLimit; i++) {
        ctx.lineTo(toX(samples[i].t), toY(samples[i].hPlusGr));
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Cross polarization h_x(t)
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(toX(samples[0].t), toY(samples[0].hCross));
    for (let i = 1; i <= activeLimit; i++) {
      ctx.lineTo(toX(samples[i].t), toY(samples[i].hCross));
    }
    ctx.stroke();

    // Plus polarization h_+(t)
    ctx.strokeStyle = '#38bdf8';
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(toX(samples[0].t), toY(samples[0].hPlus));
    for (let i = 1; i <= activeLimit; i++) {
      ctx.lineTo(toX(samples[i].t), toY(samples[i].hPlus));
    }
    ctx.stroke();

    // Labels
    ctx.font = '10.5px ui-monospace, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`+${result.peakStrain.toExponential(1)}`, 4, padT + 10);
    ctx.fillText('0', 36, padT + plotH * 0.5 + 3);
    ctx.fillText(`-${result.peakStrain.toExponential(1)}`, 4, padT + plotH - 2);
    ctx.fillText('Strain h(t)', 8, 14);
    ctx.fillText(`t_ISCO=${result.tIscoSec.toFixed(3)}s`, Math.min(w - 110, iscoX - 36), padT + 12);
    ctx.fillText(`Time t (0 → ${tEnd.toFixed(3)} s)`, padL + plotW * 0.34, h - 8);

    // Legend
    ctx.fillStyle = '#38bdf8';
    ctx.fillText('— h_+(t)', w - 190, 14);
    ctx.fillStyle = '#fbbf24';
    ctx.fillText('— h_×(t)', w - 125, 14);
    if (isModified && showGrGhost) {
      ctx.fillStyle = '#94a3b8';
      ctx.fillText('-- GR', w - 58, 14);
    }

    ctx.restore();
  }, [waveDims, result, params.dipoleEnabled, params.massiveGravitonEnabled, showGrGhost, playheadFrac]);

  // 2. Render Time-Frequency Spectrogram + f(t) Track
  useEffect(() => {
    const canvas = specCanvasRef.current;
    if (!canvas) return;
    canvas.width = Math.round(specDims.width * specDims.dpr);
    canvas.height = Math.round(specDims.height * specDims.dpr);

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = specDims.width;
    const h = specDims.height;
    const padL = 54;
    const padR = 16;
    const padT = 24;
    const padB = 34;
    const plotW = Math.max(100, w - padL - padR);
    const plotH = Math.max(80, h - padT - padB);

    const spec = result.spectrogram;
    const numT = spec.times.length;
    const numF = spec.freqs.length;

    if (!specOffscreenRef.current) {
      specOffscreenRef.current = document.createElement('canvas');
    }
    const off = specOffscreenRef.current;
    off.width = Math.max(1, numT);
    off.height = Math.max(1, numF);
    const offCtx = off.getContext('2d');
    if (offCtx && numT > 0 && numF > 0) {
      const img = offCtx.createImageData(numT, numF);
      const data = img.data;
      for (let ti = 0; ti < numT; ti++) {
        for (let fi = 0; fi < numF; fi++) {
          // Flip vertically so low frequency is at bottom
          const py = numF - 1 - fi;
          const [r, g, b] = spectrogramColor(spec.power[ti][fi]);
          const idx = (py * numT + ti) * 4;
          data[idx] = r;
          data[idx + 1] = g;
          data[idx + 2] = b;
          data[idx + 3] = 255;
        }
      }
      offCtx.putImageData(img, 0, 0);
    }

    ctx.save();
    ctx.scale(specDims.dpr, specDims.dpr);

    ctx.fillStyle = '#040812';
    ctx.fillRect(0, 0, w, h);

    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(off, padL, padT, plotW, plotH);

    // Overlay exact analytical PN f(t) trajectory
    const tEnd = result.samples[result.samples.length - 1]?.t ?? 1;
    const toX = (t: number) => padL + (t / Math.max(1e-6, tEnd)) * plotW;
    const toY = (f: number) =>
      padT +
      plotH -
      ((f - spec.fMin) / Math.max(1, spec.fMax - spec.fMin)) * plotH;

    ctx.strokeStyle = 'rgba(125, 211, 252, 0.85)';
    ctx.lineWidth = 1.6;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    ctx.moveTo(toX(result.samples[0].t), toY(result.samples[0].fHz));
    for (let i = 1; i < result.samples.length; i++) {
      ctx.lineTo(toX(result.samples[i].t), toY(result.samples[i].fHz));
    }
    ctx.stroke();
    ctx.setLineDash([]);

    // ISCO frequency horizontal marker
    const yIsco = toY(result.fIscoHz);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(padL, yIsco);
    ctx.lineTo(padL + plotW, yIsco);
    ctx.stroke();

    // Playhead indicator
    if (playheadFrac < 0.999) {
      const px = padL + playheadFrac * plotW;
      ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, padT + plotH);
      ctx.stroke();
    }

    // Labels
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.strokeRect(padL, padT, plotW, plotH);

    ctx.font = '10.5px ui-monospace, monospace';
    ctx.fillStyle = '#94a3b8';
    ctx.fillText('Time-Frequency Spectrogram (STFT) & f(t)', padL, 14);
    ctx.fillText(`${Math.round(spec.fMax)} Hz`, 6, padT + 10);
    ctx.fillText(`${Math.round(spec.fMin)} Hz`, 6, padT + plotH);
    ctx.fillStyle = '#fda4af';
    ctx.fillText(`f_ISCO=${result.fIscoHz.toFixed(0)}Hz`, padL + 8, Math.max(padT + 14, yIsco - 5));
    ctx.fillStyle = '#94a3b8';
    ctx.fillText(`Time t (0 → ${tEnd.toFixed(3)} s)`, padL + plotW * 0.34, h - 8);

    ctx.restore();
  }, [specDims, result, playheadFrac]);

  // Safe browser WebAudio Chirp synthesizer (triggered only on user click)
  const handlePlayChirpAudio = () => {
    try {
      const AudioCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) {
        setAudioStatus('Web Audio API unavailable in this browser.');
        return;
      }

      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtor();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume();
      }

      const sampleRate = ctx.sampleRate || 44100;
      const playDurationSec = 1.85;
      const totalFrames = Math.floor(sampleRate * playDurationSec);
      const buffer = ctx.createBuffer(1, totalFrames, sampleRate);
      const channel = buffer.getChannelData(0);

      // Pitch-shift low-frequency massive BBHs into audible 110..650 Hz band if needed
      const pitchShift =
        result.fIscoHz < 220 ? Math.min(6, Math.max(1.5, 280 / result.fIscoHz)) : 1;

      const samples = result.samples;
      const peak = Math.max(1e-26, result.peakStrain);
      let phase = 0;

      for (let i = 0; i < totalFrames; i++) {
        const u = i / Math.max(1, totalFrames - 1);
        const sPos = u * (samples.length - 1);
        const idx = Math.min(samples.length - 2, Math.floor(sPos));
        const frac = sPos - idx;
        const fInst =
          (samples[idx].fHz + frac * (samples[idx + 1].fHz - samples[idx].fHz)) *
          pitchShift;
        const amp =
          (samples[idx].amplitude +
            frac * (samples[idx + 1].amplitude - samples[idx].amplitude)) /
          peak;

        // Smooth edge fade to eliminate click
        const edgeFade =
          u < 0.03 ? u / 0.03 : u > 0.96 ? (1 - u) / 0.04 : 1;
        phase += (2 * Math.PI * Math.min(sampleRate * 0.42, fInst)) / sampleRate;
        channel[i] = 0.34 * amp * edgeFade * Math.sin(phase);
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.connect(ctx.destination);
      src.start();

      // Sync visual sweep with audio
      setPlayheadFrac(0.02);
      setIsPlaying(true);
      setTimeout(() => setIsPlaying(false), playDurationSec * 1000);

      setAudioStatus(
        pitchShift > 1.01
          ? `Playing chirp (${pitchShift.toFixed(1)}× pitch-shifted for speakers)`
          : 'Playing chirp at 1× physical frequency'
      );
    } catch {
      setAudioStatus('Audio playback blocked or unsupported in this environment.');
    }
  };

  const applyPreset = (id: BinaryPresetId) => {
    setPresetId(id);
    setParams({ ...BINARY_PRESETS[id].params });
    setPlayheadFrac(1.0);
    setIsPlaying(false);
  };

  const handleExportCSV = () => {
    exportCSV(
      `gw-inspiral-${params.m1}m-${params.m2}m.csv`,
      ['t_sec', 'tau_sec', 'f_Hz', 'f_GR_Hz', 'phase_rad', 'phase_shift_rad', 'h_plus', 'h_cross'],
      result.samples.map((s) => [
        s.t.toFixed(6),
        s.tau.toFixed(6),
        s.fHz.toFixed(3),
        s.fGrHz.toFixed(3),
        s.phaseRad.toFixed(4),
        s.phaseShiftRad.toFixed(4),
        s.hPlus.toExponential(4),
        s.hCross.toExponential(4),
      ])
    );
  };

  const handleExportJSON = () => {
    exportJSON(`gw-inspiral-${params.m1}m-${params.m2}m.json`, {
      params,
      summary: {
        totalMassMsun: result.totalMassMsun,
        chirpMassMsun: result.chirpMassMsun,
        fStartHz: result.fStartHz,
        fIscoHz: result.fIscoHz,
        durationSec: result.durationSec,
        peakStrain: result.peakStrain,
        maxPhaseShiftRad: result.maxPhaseShiftRad,
        gravitonMassEv: result.gravitonMassEv,
      },
      samples: result.samples,
    });
  };

  return (
    <div className="module-grid">
      {/* Left: Strain Waveform + Time-Frequency Spectrogram */}
      <div className="controls-stack">
        <div className="card">
          <div className="card-header">
            <div>
              <h2 className="card-title">
                <Radio size={17} color="#38bdf8" />
                Binary Inspiral Chirp &amp; Time-Frequency Spectrogram
              </h2>
              <p className="card-subtitle">
                Post-Newtonian inspiral RK4 solver with -1PN dipole radiation &amp; massive graviton dispersion.
              </p>
            </div>
            <div className="toolbar">
              <button
                type="button"
                className="btn btn-primary"
                onClick={handlePlayChirpAudio}
              >
                <Volume2 size={14} />
                Play Chirp Audio
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  if (playheadFrac >= 0.99) setPlayheadFrac(0.02);
                  setIsPlaying((p) => !p);
                }}
              >
                {isPlaying ? <Pause size={14} /> : <Play size={14} />}
                {isPlaying ? 'Pause' : 'Sweep'}
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setIsPlaying(false);
                  setPlayheadFrac(1.0);
                  setPresetId('gw150914');
                  setParams(DEFAULT_GW_PARAMS);
                  setAudioStatus(null);
                }}
              >
                <RotateCcw size={14} />
                Reset
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => exportCanvasPNG(waveCanvasRef.current, 'gw-strain-waveform.png')}
              >
                <Download size={14} />
                PNG
              </button>
            </div>
          </div>

          {audioStatus && (
            <div className="badge badge-info" style={{ marginBottom: 10 }}>
              {audioStatus}
            </div>
          )}

          <div className="controls-stack">
            <div className="canvas-frame" ref={waveWrapRef}>
              <canvas ref={waveCanvasRef} />
            </div>
            <div className="canvas-frame" ref={specWrapRef}>
              <canvas ref={specCanvasRef} />
            </div>
          </div>
        </div>
      </div>

      {/* Right: Binary Parameters, Modified Gravity & Telemetry */}
      <div className="controls-stack">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Binary &amp; Gravity Dispersion Controls</h3>
            <div className="toolbar">
              <button type="button" className="btn btn-chip" onClick={handleExportCSV}>
                <FileSpreadsheet size={13} />
                CSV
              </button>
              <button type="button" className="btn btn-chip" onClick={handleExportJSON}>
                JSON
              </button>
            </div>
          </div>

          <div className="controls-stack">
            <div className="control-group">
              <label className="control-label" htmlFor="gw-preset">
                <span>Astrophysical Binary Preset</span>
              </label>
              <select
                id="gw-preset"
                className="select-input"
                value={presetId}
                onChange={(e) => applyPreset(e.target.value as BinaryPresetId)}
              >
                {Object.values(BINARY_PRESETS).map((preset) => (
                  <option key={preset.id} value={preset.id}>
                    {preset.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Component Masses (m₁, m₂)</span>
                <span className="control-value">
                  {params.m1.toFixed(1)} + {params.m2.toFixed(1)} M☉
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="range"
                  min={1.0}
                  max={80}
                  step={0.2}
                  value={params.m1}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, m1: parseFloat(e.target.value) }))
                  }
                />
                <input
                  type="range"
                  min={1.0}
                  max={80}
                  step={0.2}
                  value={params.m2}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, m2: parseFloat(e.target.value) }))
                  }
                />
              </div>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Luminosity Distance d_L / Inclination ι</span>
                <span className="control-value">
                  {params.distanceMpc.toFixed(0)} Mpc | ι={params.inclinationDeg.toFixed(0)}°
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <input
                  type="range"
                  min={20}
                  max={2000}
                  step={10}
                  value={params.distanceMpc}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, distanceMpc: parseFloat(e.target.value) }))
                  }
                />
                <input
                  type="range"
                  min={0}
                  max={90}
                  step={1}
                  value={params.inclinationDeg}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, inclinationDeg: parseFloat(e.target.value) }))
                  }
                />
              </div>
            </div>

            <div className="control-group">
              <div className="control-label">
                <span>Modified-Gravity Propagation &amp; Radiation</span>
              </div>
              <div className="toggle-row">
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={params.dipoleEnabled}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, dipoleEnabled: e.target.checked }))
                    }
                  />
                  -1PN Dipole Radiation
                </label>
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={params.massiveGravitonEnabled}
                    onChange={(e) =>
                      setParams((p) => ({ ...p, massiveGravitonEnabled: e.target.checked }))
                    }
                  />
                  Massive Graviton Dispersion
                </label>
                <label className="toggle-label">
                  <input
                    type="checkbox"
                    checked={showGrGhost}
                    onChange={(e) => setShowGrGhost(e.target.checked)}
                  />
                  GR Reference Overlay
                </label>
              </div>
            </div>

            {params.dipoleEnabled && (
              <div className="control-group">
                <div className="control-label">
                  <span>Dipole Radiation Coupling κ_D</span>
                  <span className="control-value">{params.dipoleStrength.toFixed(3)}</span>
                </div>
                <input
                  type="range"
                  min={0.01}
                  max={0.25}
                  step={0.005}
                  value={params.dipoleStrength}
                  onChange={(e) =>
                    setParams((p) => ({ ...p, dipoleStrength: parseFloat(e.target.value) }))
                  }
                />
              </div>
            )}

            {params.massiveGravitonEnabled && (
              <div className="control-group">
                <div className="control-label">
                  <span>Graviton Compton Wavelength λ_g (log₁₀ km)</span>
                  <span className="control-value">
                    {params.gravitonComptonKm.toExponential(1)} km
                  </span>
                </div>
                <input
                  type="range"
                  min={11.8}
                  max={14.0}
                  step={0.05}
                  value={Math.log10(params.gravitonComptonKm)}
                  onChange={(e) =>
                    setParams((p) => ({
                      ...p,
                      gravitonComptonKm: Math.pow(10, parseFloat(e.target.value)),
                    }))
                  }
                />
              </div>
            )}
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Chirp &amp; Phase-Shift Telemetry</h3>
            <span
              className={`badge ${
                params.dipoleEnabled || params.massiveGravitonEnabled
                  ? 'badge-info'
                  : 'badge-pass'
              }`}
            >
              {params.dipoleEnabled || params.massiveGravitonEnabled
                ? 'Modified Gravity Active'
                : 'General Relativity'}
            </span>
          </div>

          <div className="stats-grid">
            <div className="stat-box">
              <div className="stat-label">Chirp Mass 𝓜_c</div>
              <div className="stat-val tabular-nums">
                {result.chirpMassMsun.toFixed(2)} M☉
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">f_ISCO Merger</div>
              <div className="stat-val tabular-nums">{result.fIscoHz.toFixed(1)} Hz</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Peak Strain h₀</div>
              <div className="stat-val tabular-nums">
                {result.peakStrain.toExponential(2)}
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Inspiral Δt</div>
              <div className="stat-val tabular-nums">{result.durationSec.toFixed(3)} s</div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Max Phase Shift |ΔΦ|</div>
              <div className="stat-val tabular-nums" style={{ color: '#fbbf24' }}>
                {result.maxPhaseShiftRad.toFixed(2)} rad
              </div>
            </div>
            <div className="stat-box">
              <div className="stat-label">Graviton Mass m_g</div>
              <div className="stat-val tabular-nums">
                {params.massiveGravitonEnabled
                  ? `${result.gravitonMassEv.toExponential(1)} eV`
                  : '0 (Massless)'}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
