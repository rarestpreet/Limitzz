import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  /** Shown in the fallback, e.g. "Policy Studio". */
  area: string;
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  error: Error | null;
}

/**
 * Catches render errors in one view so a single bad record shows a readable message
 * instead of unmounting the whole console.
 */
export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error(`[${this.props.area}] render error`, error, info.componentStack);
  }

  private reset = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <section className="w-full max-w-site mx-auto px-4 sm:px-6 py-16" role="alert">
        <div className="border border-[#f43f5e]/40 bg-[#93000a]/15 p-6 max-w-2xl">
          <div className="flex items-center gap-2 text-[#ffdad6]">
            <AlertTriangle className="w-4 h-4 text-[#f43f5e] shrink-0" />
            <h2 className="text-sm font-semibold">{this.props.area} could not be displayed</h2>
          </div>
          <p className="mt-3 text-xs text-[#c9c4bd] leading-relaxed">
            Some data could not be shown. Retry, and if it happens again, send this message to support:
          </p>
          <pre className="mt-3 p-3 bg-black/40 border border-white/10 text-[11px] text-[#ffdad6] font-mono whitespace-pre-wrap break-words">
            {error.message || String(error)}
          </pre>
          <button
            onClick={this.reset}
            className="mt-4 inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium border border-white/15 text-[#f2efe9] hover:bg-white/5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      </section>
    );
  }
}
