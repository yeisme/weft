import type { AssetStage, IngestAssetResponse } from '../api/types.gen'

export interface HostCaps {
  readonly nativeDialogs: boolean
  readonly clipboardImage: boolean
  readonly dragOut: boolean
  readonly reveal: boolean
  readonly capsule: boolean
  readonly nativeCapture: boolean
  readonly screenEyedropper: boolean
}

export type RevealTarget = { kind: 'asset'; assetId: string }

export interface ImportFilesOptions {
  stage?: AssetStage | string
  collectionId?: string
  multiple?: boolean
}

export type ImportFilesResult = IngestAssetResponse | { imported?: number; asset_ids?: string[] }

export type CapsuleMode = 'search' | 'drop' | 'recent' | 'close-loupe'

export interface CaptureRegionOptions {
  stage?: AssetStage | string
  collectionId?: string
  tags?: string[]
  title?: string
}

export interface CaptureRegionResult {
  cancelled: boolean
  unsupported?: boolean
  asset?: IngestAssetResponse | null
}

export interface ScreenFreezeResult {
  cancelled: boolean
  unsupported?: boolean
  overlayOpened?: boolean
  dataUrl?: string
  width?: number
  height?: number
  pickedHex?: string
}

export type ClipboardContentKind = 'empty' | 'files' | 'image' | 'color' | 'url' | 'code' | 'text'

export interface ClipboardInspection {
  kind: ClipboardContentKind
  preview?: string
  content?: string
  url?: string
  colorHex?: string
  colorRaw?: string
  language?: string
  fileCount?: number
  byteLength?: number
}

export interface CapsuleStatePayload {
  mode: CapsuleMode
  pinned: boolean
  visible: boolean
}

export interface DeepLinkCapturePayload {
  kind: 'thought' | 'url'
  text?: string
  url?: string
  title?: string
  tags?: string[]
  collectionId?: string
}

export type HostEvent =
  | { type: 'capsule.handoff'; route: string }
  | { type: 'host.state'; online: boolean }
  | { type: 'capsule.state'; state: CapsuleStatePayload }
  | { type: 'capsule.captured'; assetId: string; sourceLabel: string }
  | { type: 'capsule.loupe_ready'; frame: ScreenFreezeResult }
  | { type: 'capsule.deeplink_capture'; capture: DeepLinkCapturePayload }

export interface HostAdapter {
  readonly kind: 'browser' | 'mygo'
  readonly caps: HostCaps
  refreshCapabilities?(): Promise<HostCaps>
  importFiles(opts?: ImportFilesOptions): Promise<ImportFilesResult | null>
  pasteToVault(e?: ClipboardEvent): Promise<IngestAssetResponse | null>
  captureRegion?(opts?: CaptureRegionOptions): Promise<CaptureRegionResult>
  startScreenEyedropper?(): Promise<ScreenFreezeResult>
  inspectClipboard?(): Promise<ClipboardInspection>
  setCapsuleMode?(mode: CapsuleMode): Promise<CapsuleStatePayload>
  setCapsulePinned?(pinned: boolean): Promise<boolean>
  copyText(text: string): Promise<void>
  copyAsset(assetId: string): Promise<void>
  dragAssetOut?(assetId: string): Promise<void>
  reveal?(target: RevealTarget): Promise<void>
  openExternal(url: string): Promise<void>
  toggleCapsule?(): Promise<boolean>
  openMain?(route: string): Promise<void>
  getRuntimeMode?(): Promise<string>
  setServerTarget?(mode: 'embedded' | 'headless', endpoint: string, label: string, token: string): Promise<unknown>
  onHostEvent(cb: (e: HostEvent) => void): () => void
}
