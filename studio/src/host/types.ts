import type { IngestAssetResponse, JobDTO, RepoGrantDTO } from '../api/types.gen'

export interface HostCaps {
  readonly nativeDialogs: boolean
  readonly clipboardImage: boolean
  readonly dragOut: boolean
  readonly reveal: boolean
  readonly capsule: boolean
}

export type RevealTarget =
  | { kind: 'asset'; assetId: string }
  | { kind: 'repo'; repoId: string }

export type HostEvent =
  | { type: 'capsule.handoff'; route: string }
  | { type: 'host.state'; online: boolean }

export interface HostAdapter {
  readonly kind: 'browser' | 'mygo'
  readonly caps: HostCaps
  pickRepository(): Promise<RepoGrantDTO | null>
  importFiles(): Promise<JobDTO | null>
  pasteToVault(e?: ClipboardEvent): Promise<IngestAssetResponse | null>
  copyText(text: string): Promise<void>
  copyAsset(assetId: string): Promise<void>
  dragAssetOut?(assetId: string): Promise<void>
  reveal?(target: RevealTarget): Promise<void>
  openExternal(url: string): Promise<void>
  onHostEvent(cb: (e: HostEvent) => void): () => void
}
