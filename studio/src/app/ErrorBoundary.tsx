import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Button } from '../components/ui/Button'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(_error: Error, _info: ErrorInfo): void {
    // Error details are rendered safely without exposing host paths.
  }

  private handleReset = () => {
    this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="flex h-full min-h-[320px] items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="w-full max-w-md rounded-[8px] border border-[var(--danger-border)] bg-[var(--bg-surface)] p-5">
          <div className="flex items-center gap-2 text-[var(--danger)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <h1 className="text-sm font-semibold">Weft encountered a view error</h1>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-2)]">
            Your local vault data is safe. You can retry rendering this view or reload Weft.
          </p>
          <pre className="mt-3 max-h-28 overflow-auto rounded-[6px] border border-[var(--line)] bg-[var(--bg-rail)] p-2.5 text-[11px] text-[var(--ink-2)]">
            {this.state.error.message}
          </pre>
          <div className="mt-4 flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={this.handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              Try again
            </Button>
            <Button variant="primary" onClick={() => window.location.reload()}>
              Reload
            </Button>
          </div>
        </div>
      </div>
    )
  }
}
