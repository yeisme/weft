import type {
  AssetKind,
  AssetSlot,
  IngestAssetResponse,
  JobDTO,
  RepoGrantDTO,
} from '../api/types.gen'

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

export interface ImportFilesOptions {
  kind?: AssetKind | string
  slot?: AssetSlot | string
  multiple?: boolean
}

export type ImportFilesResult = JobDTO | IngestAssetResponse

export type HostEvent =
  | { type: 'capsule.handoff'; route: string }
  | { type: 'host.state'; online: boolean }

export interface HostAdapter {
  readonly kind: 'browser' | 'mygo'
  readonly caps: HostCaps
  refreshCapabilities?(): Promise<HostCaps>
  pickRepository(): Promise<RepoGrantDTO | null>
  importFiles(opts?: ImportFilesOptions): Promise<ImportFilesResult | null>
  pasteToVault(e?: ClipboardEvent): Promise<IngestAssetResponse | null>
  copyText(text: string): Promise<void>
  copyAsset(assetId: string): Promise<void>
  dragAssetOut?(assetId: string): Promise<void>
  reveal?(target: RevealTarget): Promise<void>
  openExternal(url: string): Promise<void>
  toggleCapsule?(): Promise<boolean>
  openMain?(route: string): Promise<void>
  onHostEvent(cb: (e: HostEvent) => void): () => void
}
