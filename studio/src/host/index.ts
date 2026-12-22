import { createBrowserHost } from './browser'
import { createMygoHost, detectMygo } from './mygo'
import type { HostAdapter } from './types'

export { detectMygo }
export type {
  CapsuleMode,
  CapsuleStatePayload,
  CaptureRegionOptions,
  CaptureRegionResult,
  ClipboardContentKind,
  ClipboardInspection,
  DeepLinkCapturePayload,
  HostAdapter,
  HostCaps,
  HostEvent,
  ImportFilesOptions,
  ImportFilesResult,
  RevealTarget,
  ScreenFreezeResult,
} from './types'

export function createHost(scope: unknown = globalThis): HostAdapter {
  return detectMygo(scope) ? createMygoHost(scope) : createBrowserHost()
}

export const host: HostAdapter = createHost()
