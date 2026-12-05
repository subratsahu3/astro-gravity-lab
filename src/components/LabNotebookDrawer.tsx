import React, { useMemo, useState } from 'react';
import {
  BookOpen,
  Camera,
  FileDown,
  GitCompare,
  Trash2,
  X,
} from 'lucide-react';
import { exportMarkdown } from '../utils/export';
import {
  formatValue,
  generateLabReportMarkdown,
  LabSnapshot,
  MODULE_LABELS,
} from '../utils/notebook';

interface LabNotebookDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  snapshots: LabSnapshot[];
  onCaptureCurrent: (customTitle: string, notes: string) => void;
  onDeleteSnapshot: (id: string) => void;
  onClearAll: () => void;
}

export const LabNotebookDrawer: React.FC<LabNotebookDrawerProps> = ({
  isOpen,
  onClose,
  snapshots,
  onCaptureCurrent,
  onDeleteSnapshot,
  onClearAll,
}) => {
  const [titleInput, setTitleInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [compareIds, setCompareIds] = useState<string[]>([]);

  const selectedPair = useMemo<[LabSnapshot, LabSnapshot] | null>(() => {
    if (compareIds.length !== 2) return null;
    const a = snapshots.find((s) => s.id === compareIds[0]);
    const b = snapshots.find((s) => s.id === compareIds[1]);
    if (!a || !b) return null;
    return [a, b];
  }, [compareIds, snapshots]);

  const compareKeys = useMemo(() => {
    if (!selectedPair) return [];
    const [a, b] = selectedPair;
    return Array.from(
      new Set([
        ...Object.keys(a.parameters),
        ...Object.keys(b.parameters),
        ...Object.keys(a.metrics),
        ...Object.keys(b.metrics),
      ])
    );
  }, [selectedPair]);

  if (!isOpen) return null;

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.filter((item) => item !== id);
      if (prev.length >= 2) return [prev[1], id];
      return [...prev, id];
    });
  };

  const handleCapture = (e: React.FormEvent) => {
    e.preventDefault();
    onCaptureCurrent(titleInput, notesInput);
    setTitleInput('');
    setNotesInput('');
  };

  const handleExportReport = () => {
    const md = generateLabReportMarkdown(snapshots, selectedPair);
    exportMarkdown('astro-gravity-lab-report.md', md);
  };

  return (
    <div className="drawer-backdrop" role="dialog" aria-modal="true" aria-label="Lab Notebook">
      <aside className="notebook-drawer">
        <div className="drawer-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <BookOpen size={18} color="#38bdf8" />
            <div>
              <h2 style={{ margin: 0, fontSize: '1rem' }}>Lab Notebook &amp; Run Comparison</h2>
              <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                Saved locally in browser storage • Compare any 2 runs &amp; export Markdown reports
              </p>
            </div>
          </div>
          <button type="button" className="btn btn-chip" onClick={onClose} aria-label="Close Notebook">
            <X size={15} />
          </button>
        </div>

        <form className="notebook-capture-form" onSubmit={handleCapture}>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 8 }}>
            <input
              type="text"
              className="text-input"
              placeholder="Optional run title (auto-named from module if blank)"
              value={titleInput}
              onChange={(e) => setTitleInput(e.target.value)}
            />
            <textarea
              className="text-input"
              rows={2}
              placeholder="Observation notes (e.g., 'Dipole -1PN shifts phase by 4.2 rad at ISCO')..."
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
            />
          </div>
          <div className="toolbar" style={{ marginTop: 8, justifyContent: 'space-between' }}>
            <button type="submit" className="btn btn-primary">
              <Camera size={14} />
              Capture Current Run
            </button>
            <div className="toolbar">
              <button
                type="button"
                className="btn"
                onClick={handleExportReport}
              >
                <FileDown size={14} />
                Export .md Report
              </button>
              {snapshots.length > 0 && (
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setCompareIds([]);
                    onClearAll();
                  }}
                >
                  <Trash2 size={14} />
                  Clear
                </button>
              )}
            </div>
          </div>
        </form>

        {selectedPair && (
          <div className="notebook-compare-box">
            <div className="card-header" style={{ marginBottom: 8 }}>
              <h3 className="card-title" style={{ fontSize: '0.86rem' }}>
                <GitCompare size={15} color="#a78bfa" />
                Run Comparison (A vs B)
              </h3>
              <button
                type="button"
                className="btn btn-chip"
                onClick={() => setCompareIds([])}
              >
                Clear Selection
              </button>
            </div>
            <div className="data-table-wrap" style={{ maxHeight: 230, overflowY: 'auto' }}>
              <table className="data-table tabular-nums">
                <thead>
                  <tr>
                    <th>Parameter / Metric</th>
                    <th>A: {selectedPair[0].title.slice(0, 18)}</th>
                    <th>B: {selectedPair[1].title.slice(0, 18)}</th>
                  </tr>
                </thead>
                <tbody>
                  {compareKeys.map((key) => {
                    const va =
                      selectedPair[0].parameters[key] ?? selectedPair[0].metrics[key];
                    const vb =
                      selectedPair[1].parameters[key] ?? selectedPair[1].metrics[key];
                    const fa = formatValue(va);
                    const fb = formatValue(vb);
                    const changed = fa !== fb;
                    return (
                      <tr key={key}>
                        <td className="mono">{key}</td>
                        <td className="mono">{fa}</td>
                        <td
                          className="mono"
                          style={{ color: changed ? '#fbbf24' : 'var(--text-secondary)' }}
                        >
                          {fb}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="notebook-list">
          {snapshots.length === 0 ? (
            <div className="notebook-empty">
              No snapshots saved yet. Configure any simulation and click{' '}
              <strong>Capture Current Run</strong> to log parameters, telemetry, and notes.
            </div>
          ) : (
            snapshots.map((snap) => {
              const isSelected = compareIds.includes(snap.id);
              const metricEntries = Object.entries(snap.metrics).slice(0, 4);
              return (
                <div
                  key={snap.id}
                  className={`notebook-item ${isSelected ? 'selected' : ''}`}
                >
                  <div className="notebook-item-top">
                    <div>
                      <span className="badge badge-info" style={{ marginRight: 6 }}>
                        {MODULE_LABELS[snap.module] ?? snap.module}
                      </span>
                      <strong style={{ fontSize: '0.86rem' }}>{snap.title}</strong>
                      <div className="mono" style={{ fontSize: '0.68rem', color: 'var(--text-muted)', marginTop: 2 }}>
                        {new Date(snap.timestamp).toLocaleString()}
                      </div>
                    </div>
                    <div className="toolbar">
                      <button
                        type="button"
                        className={`btn btn-chip ${isSelected ? 'active' : ''}`}
                        onClick={() => toggleCompare(snap.id)}
                      >
                        <GitCompare size={12} />
                        {isSelected ? 'Selected' : 'Compare'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-chip"
                        onClick={() => {
                          setCompareIds((prev) => prev.filter((id) => id !== snap.id));
                          onDeleteSnapshot(snap.id);
                        }}
                        aria-label={`Delete ${snap.title}`}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  </div>
                  {snap.notes && (
                    <p style={{ margin: '6px 0 4px', fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {snap.notes}
                    </p>
                  )}
                  <div className="notebook-metrics-row">
                    {metricEntries.map(([k, v]) => (
                      <span key={k} className="notebook-metric-pill mono">
                        {k}: {formatValue(v)}
                      </span>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>
    </div>
  );
};
