import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Unexpected numerical or rendering error.',
    };
  }

  override componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Astrophysics & Gravity Lab caught an error:', error, info);
  }

  handleReset = (): void => {
    this.setState({ hasError: false, errorMessage: '' });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  override render(): React.ReactNode {
    if (this.state.hasError) {
      return (
        <div className="card" style={{ maxWidth: 640, margin: '48px auto', padding: 28 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 12 }}>
            <AlertTriangle size={24} color="#fb7185" />
            <h2 style={{ margin: 0, fontSize: '1.15rem' }}>
              Numerical Solver Recovery Mode
            </h2>
          </div>
          <p style={{ color: 'var(--text-secondary)', fontSize: '0.9rem' }}>
            The simulation encountered an unexpected state and was safely isolated by the
            crash-proof boundary:
          </p>
          <pre
            className="mono"
            style={{
              background: 'var(--bg-input)',
              padding: 12,
              borderRadius: 8,
              border: '1px solid var(--border-subtle)',
              fontSize: '0.78rem',
              overflowX: 'auto',
              color: '#fda4af',
            }}
          >
            {this.state.errorMessage}
          </pre>
          <button className="btn btn-primary" onClick={this.handleReset} type="button">
            <RotateCcw size={15} />
            Reset Simulation State
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
