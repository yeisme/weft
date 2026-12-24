import { request } from '../client'

export type ImportSource = 'eagle' | 'obsidian' | 'bookmarks' | 'dir'

export interface VaultImportRequest {
  source: ImportSource
  path: string
  dry_run: boolean
  collection_id?: string
  recursive?: boolean
  extra_tags?: string[]
  stage?: string
  max_files?: number
}

export interface VaultImportSampleItem {
  title: string
  kind?: string
  folder?: string
  tags?: string[]
  duplicate?: boolean
}

export interface VaultImportResponse {
  source: ImportSource
  dry_run: boolean
  scanned: number
  imported: number
  deduplicated: number
  skipped: number
  skipped_types?: Record<string, number>
  folders_count: number
  tags_count: number
  sample_folders: string[]
  sample_tags: string[]
  sample_titles: string[]
  samples: VaultImportSampleItem[]
  collection_id?: string
  collection_name?: string
  assigned_count?: number
  errors?: string[]
}

export function runVaultImport(
  body: VaultImportRequest,
  signal?: AbortSignal,
): Promise<VaultImportResponse> {
  return request<VaultImportResponse>('/api/v1/vault/import', {
    method: 'POST',
    body,
    signal,
  })
}
