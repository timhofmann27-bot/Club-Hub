import React, { Component, ErrorInfo, ReactNode } from 'react';
import { AlertTriangle, RefreshCw, Home } from 'lucide-react';
import { hapticFeedback } from '../lib/utils';

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  hasError: boolean;
  error: Error | null;
  errorInfo: ErrorInfo | null;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    error: null,
    errorInfo: null,
  };

  public static getDerivedStateFromError(error: Error): Partial<State> {
    return { hasError: true, error };
  }

  public componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('Uncaught error:', error, errorInfo);
    this.setState({ errorInfo });
    
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      hapticFeedback('error');
    }
  }

  private handleReload = () => {
    hapticFeedback('medium');
    window.location.reload();
  };

  private handleGoHome = () => {
    hapticFeedback('light');
    window.location.href = '/';
  };

  public render() {
    const { hasError, error } = this.state;
    const { children, fallback } = this.props;

    if (hasError) {
      if (fallback) {
        return fallback;
      }

      return (
        <div className="flex min-h-dvh items-center justify-center bg-surface p-6 text-text">
          <div className="bc-panel bc-accent-bar w-full max-w-md space-y-6 p-8 text-center [--bc-bar:var(--color-danger)]">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-md border border-danger/30 bg-danger/12">
              <AlertTriangle className="h-8 w-8 text-danger" />
            </div>

            <div className="space-y-2">
              <p className="bc-label justify-center">Störung</p>
              <h1 className="bc-headline text-[2rem] text-text">Da ist was schiefgelaufen</h1>
              <p className="text-sm text-text-muted">
                Bitte lade die Seite neu. Wenn der Fehler bleibt, sag der Orga Bescheid.
              </p>
            </div>

            {error && (
              <details className="rounded-md border border-border bg-surface p-4 text-left">
                <summary className="min-h-11 cursor-pointer content-center text-sm text-text-dim">
                  Fehlerdetails anzeigen
                </summary>
                <pre className="mt-2 whitespace-pre-wrap font-mono text-xs text-danger">
                  {error.toString()}
                </pre>
              </details>
            )}

            <div className="flex flex-col gap-3 pt-4">
              <button
                onClick={this.handleReload}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-md bg-accent py-3 font-display text-sm font-bold uppercase tracking-[0.06em] text-accent-foreground transition-colors hover:bg-accent-hover active:scale-[0.98]"
              >
                <RefreshCw className="w-5 h-5" />
                Seite neu laden
              </button>
              <button
                onClick={this.handleGoHome}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-md border border-border-strong bg-surface-elevated py-3 font-display text-sm font-bold uppercase tracking-[0.06em] text-text transition-colors hover:bg-surface active:scale-[0.98]"
              >
                <Home className="w-5 h-5" />
                Zur Startseite
              </button>
            </div>
          </div>
        </div>
      );
    }

    return children;
  }
}

export default ErrorBoundary;
