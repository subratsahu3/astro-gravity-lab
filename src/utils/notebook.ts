export type ModuleTab = 'lensing' | 'blackhole' | 'gravitationalwaves' | 'altgravity';

export interface SnapshotDraft {
  module: ModuleTab;
  title: string;
  parameters: Record<string, string | number | boolean>;
  metrics: Record<string, string | number>;
}

export interface LabSnapshot extends SnapshotDraft {
  id: string;
  timestamp: string;
  notes: string;
}

export const MODULE_LABELS: Record<ModuleTab, string> = {
  lensing: 'Gravitational Lensing',
  blackhole: 'Black Hole Dynamics',
  gravitationalwaves: 'Gravitational Waves',
  altgravity: 'Alt Gravity vs GR',
};

const STORAGE_KEY = 'astro-gravity-lab:notebook:v2';

export function loadNotebookSnapshots(): LabSnapshot[] {
  if (typeof window === 'undefined' || !window.localStorage) return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is LabSnapshot =>
        Boolean(item) &&
        typeof item.id === 'string' &&
        typeof item.timestamp === 'string' &&
        typeof item.module === 'string' &&
        typeof item.title === 'string' &&
        typeof item.parameters === 'object' &&
        typeof item.metrics === 'object'
    );
  } catch {
    return [];
  }
}

export function saveNotebookSnapshots(snapshots: LabSnapshot[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshots));
  } catch {
    // Ignore storage quota or private-mode errors safely
  }
}

export function createSnapshotFromDraft(
  draft: SnapshotDraft,
  customTitle?: string,
  notes?: string
): LabSnapshot {
  const now = new Date();
  const id = `run-${now.getTime()}-${Math.random().toString(36).slice(2, 7)}`;
  return {
    ...draft,
    id,
    timestamp: now.toISOString(),
    title: customTitle?.trim() || draft.title,
    notes: notes?.trim() || '',
  };
}

export function formatValue(val: string | number | boolean | undefined): string {
  if (val === undefined) return '—';
  if (typeof val === 'boolean') return val ? 'Enabled' : 'Disabled';
  if (typeof val === 'number') {
    if (!Number.isFinite(val)) return '—';
    if (Math.abs(val) > 0 && (Math.abs(val) < 1e-3 || Math.abs(val) >= 1e5)) {
      return val.toExponential(3);
    }
    return Number.isInteger(val) ? String(val) : Number(val.toFixed(4)).toString();
  }
  return val;
}

export function generateLabReportMarkdown(
  snapshots: LabSnapshot[],
  comparePair?: [LabSnapshot, LabSnapshot] | null
): string {
  const lines: string[] = [];
  lines.push('# Astrophysics & Gravity Lab — Research Report (v2)');
  lines.push('');
  lines.push(`- **Generated:** ${new Date().toISOString()}`);
  lines.push(`- **Total Logged Runs:** ${snapshots.length}`);
  lines.push('- **Suite:** `astro-gravity-lab` (Lensing • Kerr Geodesics • GW Inspiral • Alt Gravity)');
  lines.push('');

  if (comparePair) {
    const [a, b] = comparePair;
    lines.push('## Side-by-Side Run Comparison');
    lines.push('');
    lines.push(`Comparing **Run A**: \`${a.title}\` (${MODULE_LABELS[a.module]}) vs **Run B**: \`${b.title}\` (${MODULE_LABELS[b.module]})`);
    lines.push('');
    lines.push('| Field | Run A | Run B |');
    lines.push('| --- | --- | --- |');
    const allKeys = Array.from(
      new Set([
        ...Object.keys(a.parameters),
        ...Object.keys(b.parameters),
        ...Object.keys(a.metrics),
        ...Object.keys(b.metrics),
      ])
    );
    for (const key of allKeys) {
      const va = a.parameters[key] ?? a.metrics[key];
      const vb = b.parameters[key] ?? b.metrics[key];
      lines.push(`| ${key} | ${formatValue(va)} | ${formatValue(vb)} |`);
    }
    lines.push('');
  }

  lines.push('## Logged Simulation Runs');
  lines.push('');

  if (snapshots.length === 0) {
    lines.push('_No simulation snapshots recorded yet._');
  } else {
    snapshots.forEach((snap, idx) => {
      lines.push(`### ${idx + 1}. ${snap.title}`);
      lines.push('');
      lines.push(`- **Module:** ${MODULE_LABELS[snap.module] ?? snap.module}`);
      lines.push(`- **Timestamp:** ${snap.timestamp}`);
      if (snap.notes) {
        lines.push(`- **Notes:** ${snap.notes}`);
      }
      lines.push('');
      lines.push('**Parameters**');
      lines.push('');
      lines.push('| Parameter | Value |');
      lines.push('| --- | --- |');
      for (const [k, v] of Object.entries(snap.parameters)) {
        lines.push(`| ${k} | ${formatValue(v)} |`);
      }
      lines.push('');
      lines.push('**Measured Telemetry**');
      lines.push('');
      lines.push('| Metric | Value |');
      lines.push('| --- | --- |');
      for (const [k, v] of Object.entries(snap.metrics)) {
        lines.push(`| ${k} | ${formatValue(v)} |`);
      }
      lines.push('');
    });
  }

  return lines.join('\n');
}
