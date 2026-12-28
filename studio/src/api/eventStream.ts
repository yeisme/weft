import type { QueryClient } from '@tanstack/react-query'
import { useUIStore } from '../state/ui'
import { handleSSEPayload } from './sse'

const ENDPOINT = '/api/v1/events'
const MAX_BACKOFF_MS = 15_000
/** How long a hidden page keeps its connection when another hidden page already listens. */
const HIDDEN_FOR_MS = 2_000
const HIDDEN_TURN = 'weft-hidden-events'

const EVENTS = [
  'stream.open',
  'vault.asset',
  'vault.collection',
  'creator.project',
  'creator.tags',
  'creator.change',
  'creator.task',
  'creator.topic',
  'deploy.progress',
  'share.progress',
  'agent.chunk',
  'agent.status',
  'engine.run',
  'translation.updated',
  'research.digest',
  'research.run',
  'canvas.updated',
  'acp.remote.node',
  'audio.updated',
  'prototype.updated',
  'design_system.updated',
  'playbook.updated',
  'sync.status',
  'sync.conflict',
  'companion.pair_requested',
  'companion.client',
  'companion.clients',
  'vault.region',
  'daemon.state',
  'resync',
]

/**
 * The live events of the daemon.
 *
 * A browser keeps at most six connections to one address, and an open stream takes one of them for as long as it lasts.
 * So a page nobody looks at gives its own back: a page that was left stays in the back/forward cache with everything
 * still open, and with six tabs the seventh would never load. Nothing is lost by that. Whoever opens the stream again
 * says which event it saw last, and the daemon sends what came after it.
 *
 * Of all hidden pages one goes on listening, because a daemon that nobody listens to stops after a while.
 */
export class WeftEventStream {
  private source: EventSource | null = null
  private retry: ReturnType<typeof setTimeout> | null = null
  private attempt = 0
  private last = ''
  private left = false
  private hidden: AbortController | null = null
  private readonly qc: QueryClient

  constructor(qc: QueryClient) {
    this.qc = qc
  }

  start(): void {
    if (typeof EventSource === 'undefined') return
    document.addEventListener('visibilitychange', this.look)
    window.addEventListener('pagehide', this.leave)
    window.addEventListener('pageshow', this.comeBack)
    this.comeBack()
  }

  stop(): void {
    document.removeEventListener('visibilitychange', this.look)
    window.removeEventListener('pagehide', this.leave)
    window.removeEventListener('pageshow', this.comeBack)
    this.leave()
    useUIStore.getState().setSseConnected(false)
  }

  private readonly comeBack = () => {
    this.left = false
    this.look()
  }

  private readonly leave = () => {
    this.left = true
    this.endHiding()
    this.disconnect()
  }

  // A page that is left is told that it is hidden after it was told that it is left.
  private readonly look = () => {
    if (this.left) return
    if (document.hidden) {
      this.hide()
    } else {
      this.endHiding()
      this.connect()
    }
  }

  private hide(): void {
    if (this.hidden) return
    const hidden = new AbortController()
    this.hidden = hidden
    let listens = false
    // On an address the browser does not trust there are no locks. There every hidden page gives its connection back.
    const locks = navigator.locks as LockManager | undefined
    locks?.request(HIDDEN_TURN, { signal: hidden.signal }, () => {
      if (hidden.signal.aborted) return
      listens = true
      this.connect()
      return new Promise<void>((done) => hidden.signal.addEventListener('abort', () => done()))
    }).catch(() => undefined)
    setTimeout(() => {
      if (!listens && this.hidden === hidden) this.disconnect()
    }, HIDDEN_FOR_MS)
  }

  private endHiding(): void {
    this.hidden?.abort()
    this.hidden = null
  }

  private connect(): void {
    if (this.source) return
    this.disconnect()
    const source = new EventSource(this.last ? `${ENDPOINT}?since=${this.last}` : ENDPOINT)
    this.source = source
    source.onopen = () => {
      this.attempt = 0
      useUIStore.getState().setSseConnected(true)
    }
    const take = (event: Event) => {
      const { type, data, lastEventId } = event as MessageEvent<string>
      if (lastEventId) this.last = lastEventId
      handleSSEPayload(type, data, this.qc)
    }
    for (const type of EVENTS) source.addEventListener(type, take)
    source.onerror = () => {
      useUIStore.getState().setSseConnected(false)
      this.disconnect()
      this.retry = setTimeout(() => {
        this.retry = null
        this.connect()
      }, Math.min(1000 * 2 ** this.attempt, MAX_BACKOFF_MS))
      this.attempt += 1
    }
  }

  private disconnect(): void {
    if (this.retry !== null) clearTimeout(this.retry)
    this.retry = null
    this.source?.close()
    this.source = null
  }
}
