import React, { useState } from 'react';
import { Activity, CircleDot, Orbit, Sparkles } from 'lucide-react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LensingModule } from './components/LensingModule';
import { BlackHoleModule } from './components/BlackHoleModule';
import { AltGravityModule } from './components/AltGravityModule';

type ModuleTab = 'lensing' | 'blackhole' | 'altgravity';

export const App: React.FC = () => {
  const [activeTab, setActiveTab] = useState<ModuleTab>('lensing');
  const [resetKey, setResetKey] = useState(0);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon" aria-hidden="true">
            <Orbit size={22} />
          </div>
          <div>
            <h1>Astrophysics &amp; Gravity Lab</h1>
            <p>
              Real-time Gravitational Lensing • Kerr Geodesic RK4 Integrator • Modified Gravity &amp; PPN Bench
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
            className={`nav-tab ${activeTab === 'altgravity' ? 'active' : ''}`}
            onClick={() => setActiveTab('altgravity')}
          >
            <Activity size={16} />
            Alt Gravity vs GR
          </button>
        </nav>
      </header>

      <main>
        <ErrorBoundary
          key={`${activeTab}-${resetKey}`}
          onReset={() => setResetKey((k) => k + 1)}
        >
          {activeTab === 'lensing' && <LensingModule />}
          {activeTab === 'blackhole' && <BlackHoleModule />}
          {activeTab === 'altgravity' && <AltGravityModule />}
        </ErrorBoundary>
      </main>

      <footer className="footer-note">
        <span>
          Self-contained client-side computational physics engine • Zero external runtime network dependencies
        </span>
        <span className="mono">astro-gravity-lab • G = c = 1 (Kerr) / SI &amp; Galactic kpc</span>
      </footer>
    </div>
  );
};

export default App;
