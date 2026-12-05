import { createBrowserHost } from './browser'
import { createMygoHost, detectMygo } from './mygo'
import type { HostAdapter } from './types'

export { detectMygo }
export type {
  HostAdapter,
  HostCaps,
  HostEvent,
  ImportFilesOptions,
  ImportFilesResult,
  RevealTarget,
} from './types'

export function createHost(scope: unknown = globalThis): HostAdapter {
  return detectMygo(scope) ? createMygoHost(scope) : createBrowserHost()
}

export const host: HostAdapter = createHost()
