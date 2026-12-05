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
    // Error details are captured in state and displayed safely without host paths.
  }

  private handleReset = () => {
    this.setState({ error: null })
  }

  render() {
    if (!this.state.error) {
      return this.props.children
    }
    return (
      <div className="flex h-full min-h-[320px] items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="w-full max-w-md rounded-xl border border-[var(--danger-border)] bg-[var(--bg-panel)] p-6 shadow-xl">
          <div className="flex items-center gap-2.5 text-[var(--danger)]">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <h1 className="text-sm font-semibold">Studio encountered an unexpected view error</h1>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">
            Unsaved prompt drafts remain preserved in local storage. You can reset this view or reload the studio.
          </p>
          <pre className="mt-3 max-h-28 overflow-auto rounded-md border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-2.5 text-[11px] text-[var(--text-muted)]">
            {this.state.error.message}
          </pre>
          <div className="mt-4 flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={this.handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              Try again
            </Button>
            <Button variant="primary" onClick={() => window.location.reload()}>
              Reload Studio
            </Button>
          </div>
        </div>
      </div>
    )
  }
}
