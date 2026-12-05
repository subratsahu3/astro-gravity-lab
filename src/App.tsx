import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BookOpen,
  CircleDot,
  ExternalLink,
  Orbit,
  Radio,
  Sparkles,
} from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LensingModule } from './components/LensingModule';
import { BlackHoleModule } from './components/BlackHoleModule';
import { GravitationalWavesModule } from './components/GravitationalWavesModule';
import { AltGravityModule } from './components/AltGravityModule';
import { LabNotebookDrawer } from './components/LabNotebookDrawer';
import {
  createSnapshotFromDraft,
  LabSnapshot,
  loadNotebookSnapshots,
  ModuleTab,
  saveNotebookSnapshots,
  SnapshotDraft,
} from './utils/notebook';

const SISTER_LABS = [
  {
    id: 'quantum',
    label: 'Quantum',
    url: 'https://subratsahu3.github.io/quantum-matter-lab/',
    active: false,
  },
  {
    id: 'astro',
    label: 'Astro',
    url: 'https://subratsahu3.github.io/astro-gravity-lab/',
    active: true,
  },
  {
    id: 'applied',
    label: 'Applied',
    url: 'https://subratsahu3.github.io/applied-physics-lab/',
    active: false,
  },
  {
    id: 'comp',
    label: 'Computational',
    url: 'https://subratsahu3.github.io/comp-physics-lab/',
    active: false,
  },
];

function parseModuleFromUrl(): ModuleTab {
  if (typeof window === 'undefined') return 'lensing';
  try {
    const raw = new URLSearchParams(window.location.search).get('module')?.toLowerCase();
    if (!raw) return 'lensing';
    if (raw === 'lensing' || raw === 'lens') return 'lensing';
    if (raw === 'blackhole' || raw === 'bh' || raw === 'kerr') return 'blackhole';
    if (
      raw === 'gravitationalwaves' ||
      raw === 'gw' ||
      raw === 'waves' ||
      raw === 'chirp'
    ) {
      return 'gravitationalwaves';
    }
    if (raw === 'altgravity' || raw === 'alt' || raw === 'mond') return 'altgravity';
  } catch {
    // Ignore malformed query strings
  }
  return 'lensing';
}

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ModuleTab>(() => parseModuleFromUrl());
  const [resetKey, setResetKey] = useState(0);
  const [notebookOpen, setNotebookOpen] = useState(false);
  const [snapshots, setSnapshots] = useState<LabSnapshot[]>(() =>
    loadNotebookSnapshots()
  );

  const snapshotGetterRef = useRef<(() => SnapshotDraft) | null>(null);

  // Persist URL ?module= deep-link without full page reload
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('module') !== activeTab) {
        url.searchParams.set('module', activeTab);
        window.history.replaceState(null, '', url.toString());
      }
    } catch {
      // Ignore history API restrictions
    }
  }, [activeTab]);

  // Persist Lab Notebook snapshots to localStorage
  useEffect(() => {
    saveNotebookSnapshots(snapshots);
  }, [snapshots]);

  const handleCaptureSnapshot = useCallback((customTitle: string, notes: string) => {
    const draft = snapshotGetterRef.current
      ? snapshotGetterRef.current()
      : {
          module: activeTab,
          title: `${activeTab} run`,
          parameters: {},
          metrics: {},
        };
    const snap = createSnapshotFromDraft(draft, customTitle, notes);
    setSnapshots((prev) => [snap, ...prev]);
  }, [activeTab]);

  const handleDeleteSnapshot = useCallback((id: string) => {
    setSnapshots((prev) => prev.filter((s) => s.id !== id));
  }, []);

  const handleClearSnapshots = useCallback(() => {
    setSnapshots([]);
  }, []);

  return (
    <div className="app-shell">
      {/* Cross-Lab Suite Switcher Bar */}
      <nav className="suite-bar" aria-label="Physics Lab Suite">
        <span className="suite-label mono">PHYSICS SUITE</span>
        <div className="suite-links">
          {SISTER_LABS.map((lab) =>
            lab.active ? (
              <span key={lab.id} className="suite-link active" aria-current="page">
                {lab.label}
              </span>
            ) : (
              <a
                key={lab.id}
                className="suite-link"
                href={lab.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {lab.label}
                <ExternalLink size={11} aria-hidden="true" />
              </a>
            )
          )}
        </div>
        <span className="suite-version mono">v2.0</span>
      </nav>

      <header className="topbar">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">
            <Orbit size={22} />
          </div>
          <div>
            <h1>Astrophysics &amp; Gravity Lab</h1>
            <p>
              NFW &amp; Fermat Lensing • Kerr Rosette Geodesics • GW Binary Chirp • Alt Gravity &amp; BIC Bench
            </p>
          </div>
        </div>

        <nav className="nav-tabs" aria-label="Physics Simulation Modules">
          <button
            type="button"
            className={`nav-tab ${activeTab === 'lensing' ? 'active' : ''}`}
            onClick={() => setActiveTab('lensing')}
          >
            <Sparkles size={16} />
            Gravitational Lensing
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'blackhole' ? 'active' : ''}`}
            onClick={() => setActiveTab('blackhole')}
          >
            <CircleDot size={16} />
            Black Hole Dynamics
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'gravitationalwaves' ? 'active' : ''}`}
            onClick={() => setActiveTab('gravitationalwaves')}
          >
            <Radio size={16} />
            Gravitational Waves
          </button>
          <button
            type="button"
            className={`nav-tab ${activeTab === 'altgravity' ? 'active' : ''}`}
            onClick={() => setActiveTab('altgravity')}
          >
            <Activity size={16} />
            Alt Gravity vs GR
          </button>
          <button
            type="button"
            className="nav-tab notebook-trigger"
            onClick={() => setNotebookOpen(true)}
          >
            <BookOpen size={16} />
            Lab Notebook
            <span className="badge badge-info">{snapshots.length}</span>
          </button>
        </nav>
      </header>

      <main>
        <ErrorBoundary
          key={`${activeTab}-${resetKey}`}
          onReset={() => setResetKey((k) => k + 1)}
        >
          {activeTab === 'lensing' && (
            <LensingModule snapshotGetterRef={snapshotGetterRef} />
          )}
          {activeTab === 'blackhole' && (
            <BlackHoleModule snapshotGetterRef={snapshotGetterRef} />
          )}
          {activeTab === 'gravitationalwaves' && (
            <GravitationalWavesModule snapshotGetterRef={snapshotGetterRef} />
          )}
          {activeTab === 'altgravity' && (
            <AltGravityModule snapshotGetterRef={snapshotGetterRef} />
          )}
        </ErrorBoundary>
      </main>

      <LabNotebookDrawer
        isOpen={notebookOpen}
        onClose={() => setNotebookOpen(false)}
        snapshots={snapshots}
        onCaptureCurrent={handleCaptureSnapshot}
        onDeleteSnapshot={handleDeleteSnapshot}
        onClearAll={handleClearSnapshots}
      />

      <footer className="footer-note">
        <span>
          Self-contained client-side computational physics engine • Zero external runtime dependencies
        </span>
        <span className="mono">astro-gravity-lab v2 • G = c = 1 (Kerr) / SI &amp; Galactic kpc</span>
      </footer>
    </div>
  );
};

export default App;
