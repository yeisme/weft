import { Component, type ErrorInfo, type ReactNode } from 'react'
import { TriangleAlert } from 'lucide-react'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { translate } from '../i18n'

interface ErrorBoundaryProps {
  children: ReactNode
  /** Another value means another place: what broke there does not concern it. */
  resetKey?: string
  /** What stands there instead, when this would be too much. */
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
      <div role="alert" className="flex h-full min-h-[320px] items-center justify-center p-6">
        <EmptyState variant="error" icon={<TriangleAlert size={26} strokeWidth={1.6} />} title={translate('errorBoundary.title')} body={translate('errorBoundary.body')}
          action={<Button variant="primary" onClick={() => window.location.reload()}>{translate('errorBoundary.reload')}</Button>}
          secondaryAction={<Button onClick={this.handleReset}>{translate('errorBoundary.retry')}</Button>} />
      </div>
    )
  }
}
