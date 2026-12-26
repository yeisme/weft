import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { translate } from '../i18n'

interface ErrorBoundaryProps {
  children: ReactNode
  /** Another value means another place: what broke there does not concern it. */
  resetKey?: string
  /** What stands there instead, when a whole card would be too much. */
  fallback?: (again: () => void) => ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, _info: ErrorInfo): void {
    // Preact says nothing about errors it hands over. The page itself shows no details: they can hold paths.
    if (import.meta.env.DEV) console.error(error)
  }

  componentDidUpdate(before: ErrorBoundaryProps): void {
    if (this.state.error && before.resetKey !== this.props.resetKey) this.handleReset()
  }

  private handleReset = () => {
    this.setState({ error: null })
  }

  render() {
    if (!this.state.error) return this.props.children
    if (this.props.fallback) return this.props.fallback(this.handleReset)
    return (
      <div className="flex h-full min-h-[320px] items-center justify-center bg-[var(--bg-canvas)] p-6">
        <div className="at-card w-full max-w-md border-[var(--danger-border)] p-5">
          <div className="flex items-center gap-2 text-[var(--danger)]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <h1 className="at-title text-sm font-semibold">{translate('errorBoundary.title')}</h1>
          </div>
          <p className="mt-1.5 text-xs leading-relaxed text-[var(--ink-2)]">
            {translate('errorBoundary.body')}
          </p>
          <div className="mt-4 flex items-center justify-end gap-2">
            <Button variant="secondary" onClick={this.handleReset}>
              <RotateCcw className="h-3.5 w-3.5" />
              {translate('errorBoundary.retry')}
            </Button>
            <Button variant="primary" onClick={() => window.location.reload()}>
              {translate('errorBoundary.reload')}
            </Button>
          </div>
        </div>
      </div>
    )
  }
}
