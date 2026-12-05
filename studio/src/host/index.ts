import { createBrowserHost } from './browser'
import type { HostAdapter } from './types'

export type { HostAdapter, HostCaps, HostEvent, RevealTarget } from './types'

interface MygoGlobal {
  mygo?: Record<string, unknown>
}

/**
 * Detects whether the studio is hosted inside the MyGo desktop WebView.
 * This is the ONLY module in studio/ permitted to inspect globalThis.mygo.
 */
export function detectMygo(scope: unknown = globalThis): boolean {
  if (!scope || typeof scope !== 'object') {
    return false
  }
  const candidate = (scope as MygoGlobal).mygo
  return typeof candidate === 'object' && candidate !== null
}

/**
 * M1 stub for MyGo host adapter (wired to generated Bind facade in M2 mygo.ts).
 * Never exposes onFileDrop or raw host filesystem paths.
 */
function createMygoHostStub(): HostAdapter {
  const fallback = createBrowserHost()
  return {
    ...fallback,
    kind: 'mygo',
  }
}

export function createHost(scope: unknown = globalThis): HostAdapter {
  return detectMygo(scope) ? createMygoHostStub() : createBrowserHost()
}

export const host: HostAdapter = createHost()
