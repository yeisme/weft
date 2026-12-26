import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '../state/ui'
import { WeftEventStream } from './eventStream'

class FakeSource extends EventTarget {
  static all: FakeSource[] = []
  static open = () => FakeSource.all.filter((source) => !source.closed)
  closed = false
  onopen: (() => void) | null = null
  onerror: (() => void) | null = null
  readonly url: string
  constructor(url: string) {
    super()
    this.url = url
    FakeSource.all.push(this)
  }
  close() { this.closed = true }
  send(type: string, id: string) { this.dispatchEvent(new MessageEvent(type, { data: '{}', lastEventId: id })) }
}

/** What `navigator.locks` does for one name: one holder, the others wait in line. */
function fakeLocks() {
  const line: Array<() => Promise<void>> = []
  let busy = false
  const next = () => {
    const turn = busy ? undefined : line.shift()
    if (!turn) return
    busy = true
    void turn().finally(() => { busy = false; next() })
  }
  return {
    request: (_name: string, { signal }: { signal: AbortSignal }, take: () => Promise<void> | undefined) => new Promise<void>((done, fail) => {
      const turn = async () => { await take(); done() }
      line.push(turn)
      signal.addEventListener('abort', () => {
        const at = line.indexOf(turn)
        if (at >= 0) { line.splice(at, 1); fail(new Error('aborted')) }
      })
      void Promise.resolve().then(next)
    }),
  }
}

let hidden = false
const look = (seen: boolean) => {
  hidden = !seen
  document.dispatchEvent(new Event('visibilitychange'))
}
const streams: WeftEventStream[] = []
const page = () => {
  const stream = new WeftEventStream(new QueryClient())
  streams.push(stream)
  stream.start()
  return stream
}
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms)

beforeEach(() => {
  vi.useFakeTimers()
  FakeSource.all = []
  hidden = false
  vi.stubGlobal('EventSource', FakeSource)
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden })
  Object.defineProperty(navigator, 'locks', { configurable: true, value: fakeLocks() })
})
afterEach(() => {
  for (const stream of streams.splice(0)) stream.stop()
  Reflect.deleteProperty(document, 'hidden')
  Reflect.deleteProperty(navigator, 'locks')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('the live events of the daemon', () => {
  it('go on after the last event when the connection breaks', async () => {
    page()
    expect(FakeSource.all.map((source) => source.url)).toEqual(['/api/v1/events'])
    FakeSource.all[0]!.onopen?.()
    expect(useUIStore.getState().sseConnected).toBe(true)
    // Nothing has happened yet, but the stream has said where it stands.
    FakeSource.all[0]!.send('stream.open', '41')
    FakeSource.all[0]!.onerror?.()
    expect(useUIStore.getState().sseConnected).toBe(false)
    expect(FakeSource.open()).toHaveLength(0)
    await pass(1_000)
    expect(FakeSource.all[1]!.url).toBe('/api/v1/events?since=41')
    FakeSource.all[1]!.send('vault.asset', '44')
    FakeSource.all[1]!.onerror?.()
    await pass(1_000)
    expect(FakeSource.all).toHaveLength(2) // it waits longer the second time
    await pass(1_000)
    expect(FakeSource.all[2]!.url).toBe('/api/v1/events?since=44')
  })

  it('end with a page that is left, and go on when it comes back', async () => {
    page()
    FakeSource.all[0]!.send('stream.open', '7')
    window.dispatchEvent(new Event('pagehide'))
    expect(FakeSource.open()).toHaveLength(0)
    look(false) // the browser says so after the page was left
    await pass(60_000)
    expect(FakeSource.all).toHaveLength(1)
    hidden = false
    window.dispatchEvent(new Event('pageshow'))
    expect(FakeSource.open().map((source) => source.url)).toEqual(['/api/v1/events?since=7'])
  })

  it('come to one of the hidden pages only', async () => {
    for (let i = 0; i < 7; i++) page()
    expect(FakeSource.open()).toHaveLength(7)
    look(false)
    await pass(1_000)
    expect(FakeSource.open()).toHaveLength(7) // looking away for a moment changes nothing
    await pass(1_000)
    expect(FakeSource.open()).toHaveLength(1)
    // The one that listens is closed: another takes over, so that the daemon is not left alone.
    const listening = streams.findIndex((_, i) => !FakeSource.all[i]!.closed)
    streams[listening]!.stop()
    await pass(0)
    expect(FakeSource.open()).toHaveLength(1)
    look(true)
    expect(FakeSource.open()).toHaveLength(6)
  })

  it('wait with a page that was opened behind others until somebody looks at it', async () => {
    void navigator.locks.request('weft-hidden-events', { signal: new AbortController().signal }, () => new Promise<void>(() => undefined))
    hidden = true
    page()
    await pass(60_000)
    expect(FakeSource.all).toHaveLength(0)
    look(true)
    expect(FakeSource.open()).toHaveLength(1)
  })

  it('stop for every hidden page where pages cannot agree on one', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
    page()
    look(false)
    await pass(2_000)
    expect(FakeSource.open()).toHaveLength(0)
    look(true)
    expect(FakeSource.open()).toHaveLength(1)
  })

  it('do not come back to a hidden page that was just waiting to try again', async () => {
    Object.defineProperty(navigator, 'locks', { configurable: true, value: undefined })
    page()
    for (let i = 0; i < 5; i++) { FakeSource.all.at(-1)!.onerror?.(); await pass(15_000) }
    FakeSource.all.at(-1)!.onerror?.()
    const tried = FakeSource.all.length
    look(false)
    await pass(60_000)
    expect(FakeSource.all.length).toBe(tried)
    look(true)
    expect(FakeSource.all.length).toBe(tried + 1)
  })
})
